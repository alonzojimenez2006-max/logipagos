import { neon } from '@neondatabase/serverless';
import { verificarAcceso, crearPasswordHash } from './auth.js';

export default async function handler(req, res) {
  if (!process.env.DATABASE_URL) {
    return res.status(500).json({ error: 'Falta configurar la variable DATABASE_URL.' });
  }

  const sql = neon(process.env.DATABASE_URL);
  const acceso = await verificarAcceso(req, sql, { soloAdmin: true });
  if (!acceso.ok) {
    return res.status(acceso.status).json({ error: acceso.error });
  }

  const { sesion } = acceso;

  try {
    // ==================== CONSULTAR USUARIOS Y ESTADO DEL SISTEMA ====================
    if (req.method === 'GET') {
      const [usuarios, cfgRows] = await Promise.all([
        sql`
          SELECT
            id,
            username,
            nombre_completo,
            rol,
            activo,
            TO_CHAR(creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS creado_en
          FROM usuarios
          ORDER BY id ASC
        `,
        sql`
          SELECT valor
          FROM configuracion_sistema
          WHERE clave = 'sistema_activo'
          LIMIT 1
        `
      ]);

      const sistemaActivo = cfgRows.length === 0 ? true : cfgRows[0].valor !== 'false';
      return res.status(200).json({
        usuarios,
        sistemaActivo,
        adminActual: sesion
      });
    }

    // ==================== CREAR NUEVO USUARIO ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const username = String(body.username || '').trim().toLowerCase();
      const nombreCompleto = String(body.nombreCompleto || '').trim();
      const password = String(body.password || '');
      const rol = body.rol === 'admin' ? 'admin' : 'operador';

      if (!username || !nombreCompleto || !password) {
        return res.status(400).json({ error: 'Usuario, nombre completo y contraseña son obligatorios.' });
      }

      if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
        return res.status(400).json({ error: 'El usuario debe tener entre 3 y 40 caracteres (letras minúsculas, números, punto o guion).' });
      }

      if (username === 'admin') {
        return res.status(400).json({ error: 'El nombre "admin" está reservado para el Administrador Principal.' });
      }

      if (password.length < 4) {
        return res.status(400).json({ error: 'La contraseña debe tener al menos 4 caracteres.' });
      }

      const existente = await sql`
        SELECT id FROM usuarios WHERE LOWER(username) = ${username} LIMIT 1
      `;
      if (existente.length > 0) {
        return res.status(409).json({ error: `El usuario "${username}" ya se encuentra registrado.` });
      }

      const passwordHash = crearPasswordHash(password);
      const [nuevo] = await sql`
        INSERT INTO usuarios (username, nombre_completo, password_hash, rol, activo)
        VALUES (${username}, ${nombreCompleto}, ${passwordHash}, ${rol}, TRUE)
        RETURNING
          id,
          username,
          nombre_completo,
          rol,
          activo,
          TO_CHAR(creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS creado_en
      `;

      await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${sesion.username}, ${sesion.username}, 'Administración', 'Usuarios', ${`Usuario creado: ${username} (${nombreCompleto} — Rol: ${rol})`}, 0)
      `;

      return res.status(201).json({ usuario: nuevo });
    }

    // ==================== APAGAR/ENCENDER SISTEMA O CAMBIAR ESTADO DE USUARIO ====================
    if (req.method === 'PATCH') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

      if (body.accion === 'estado_sistema') {
        const activo = Boolean(body.sistemaActivo);
        const valorTexto = activo ? 'true' : 'false';

        await sql`
          INSERT INTO configuracion_sistema (clave, valor, actualizado_en)
          VALUES ('sistema_activo', ${valorTexto}, NOW())
          ON CONFLICT (clave)
          DO UPDATE SET valor = EXCLUDED.valor, actualizado_en = NOW()
        `;

        const textoLog = activo
          ? `Sistema ENCENDIDO (Operativo) por ${sesion.username}`
          : `Sistema APAGADO (Acceso operativo cerrado) por ${sesion.username}`;

        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES (${sesion.username}, 'Administración', 'Sistema', ${textoLog}, 0)
        `;

        return res.status(200).json({ sistemaActivo: activo });
      }

      if (body.accion === 'estado_usuario') {
        const id = Number(body.id);
        const activo = Boolean(body.activo);

        if (!id) {
          return res.status(400).json({ error: 'ID de usuario no válido.' });
        }
        if (id === sesion.id) {
          return res.status(400).json({ error: 'No puede desactivar su propio usuario en sesión.' });
        }

        const [actualizado] = await sql`
          UPDATE usuarios
          SET activo = ${activo}
          WHERE id = ${id}
          RETURNING id, username, nombre_completo, rol, activo
        `;

        if (!actualizado) {
          return res.status(404).json({ error: 'Usuario no encontrado.' });
        }

        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES (${sesion.username}, 'Administración', 'Usuarios', ${`Usuario ${actualizado.username} ${activo ? 'activado' : 'suspendido'}`}, 0)
        `;

        return res.status(200).json({ usuario: actualizado });
      }

      return res.status(400).json({ error: 'Acción PATCH no reconocida en /api/admin.' });
    }

    // ==================== BORRAR USUARIO UNO POR UNO ====================
    if (req.method === 'DELETE') {
      const urlObj = new URL(req.url, 'http://localhost');
      const body = typeof req.body === 'string' && req.body ? JSON.parse(req.body) : (req.body || {});
      const id = Number(urlObj.searchParams.get('id') || body.id);

      if (!id) {
        return res.status(400).json({ error: 'Indique el ID del usuario a eliminar.' });
      }

      if (id === sesion.id) {
        return res.status(400).json({ error: 'No puede eliminar su propio usuario mientras tiene sesión abierta.' });
      }

      const [eliminado] = await sql`
        DELETE FROM usuarios
        WHERE id = ${id}
        RETURNING id, username, nombre_completo
      `;

      if (!eliminado) {
        return res.status(404).json({ error: 'El usuario indicado no existe.' });
      }

      await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${sesion.username}, ${sesion.username}, 'Administración', 'Usuarios', ${`Usuario eliminado: ${eliminado.username} (${eliminado.nombre_completo})`}, 0)
      `;

      return res.status(200).json({ deletedId: eliminado.id, username: eliminado.username });
    }

    res.setHeader('Allow', ['GET', 'POST', 'PATCH', 'DELETE']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    console.error('Error en /api/admin:', error);
    return res.status(500).json({ error: 'Error interno en el panel de administración.', detalle: error.message });
  }
}
