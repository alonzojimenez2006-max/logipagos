import { neon } from '@neondatabase/serverless';
import { verificarAcceso } from './auth.js';

function formatearFechaHora(date = new Date()) {
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

export default async function handler(req, res) {
  if (!process.env.DATABASE_URL) {
    return res.status(500).json({ error: 'Falta configurar la variable DATABASE_URL.' });
  }

  const sql = neon(process.env.DATABASE_URL);
  const acceso = await verificarAcceso(req, sql);
  if (!acceso.ok) {
    return res.status(acceso.status).json({ error: acceso.error, sistemaApagado: Boolean(acceso.sistemaApagado) });
  }

  try {
    // ==================== CONSULTAR CATÁLOGOS ====================
    if (req.method === 'GET') {
      const [facilitadores, clientes, acciones, creditos] = await Promise.all([
        sql`
          SELECT id AS db_id, codigo AS id, nombre, telefono, origen
          FROM facilitadores
          ORDER BY id ASC
        `,
        sql`
          SELECT id AS db_id, codigo AS id, nombre, zona
          FROM clientes
          ORDER BY id ASC
        `,
        sql`
          SELECT id AS db_id, codigo AS id, nombre, duracion
          FROM acciones_formacion
          ORDER BY id ASC
        `,
        sql`
          SELECT id AS db_id, codigo AS id, nombre, telefono, categoria, notas
          FROM proveedores_credito
          ORDER BY id ASC
        `
      ]);

      return res.status(200).json({ facilitadores, clientes, acciones, creditos });
    }

    // ==================== REGISTRAR EN CATÁLOGOS ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const { tipo } = body;

      if (tipo === 'facilitador') {
        const nombre = (body.nombre || '').trim();
        const telefono = (body.telefono || '').trim();
        const origen = (body.origen || '').trim();

        if (!nombre || !telefono || !origen) {
          return res.status(400).json({ error: 'Nombre, teléfono y ubicación/origen son obligatorios.' });
        }

        const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1 AS next_num FROM facilitadores`;
        const codigo = `FAC-${String(next_num).padStart(2, '0')}`;

        const [nuevo] = await sql`
          INSERT INTO facilitadores (codigo, nombre, telefono, origen)
          VALUES (${codigo}, ${nombre}, ${telefono}, ${origen})
          RETURNING id AS db_id, codigo AS id, nombre, telefono, origen
        `;

        const usuarioLog = acceso.sesion.username || 'Sistema';
        const accionLog = `Facilitador registrado (Tel: ${telefono} — Origen: ${origen})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${nombre}, 'Catálogo Maestro', 'Facilitadores', ${accionLog}, 0)
          RETURNING id
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: nombre,
            cliente: 'Catálogo Maestro',
            segmento: 'Facilitadores',
            accion: accionLog,
            monto: 0
          }
        });
      }

      if (tipo === 'cliente') {
        const nombre = (body.nombre || '').trim();
        const zona = (body.zona || '').trim();

        if (!nombre || !zona) {
          return res.status(400).json({ error: 'Nombre del cliente y zona operacional son obligatorios.' });
        }

        const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1 AS next_num FROM clientes`;
        const codigo = `CLI-${String(next_num).padStart(2, '0')}`;

        const [nuevo] = await sql`
          INSERT INTO clientes (codigo, nombre, zona)
          VALUES (${codigo}, ${nombre}, ${zona})
          RETURNING id AS db_id, codigo AS id, nombre, zona
        `;

        const usuarioLog = acceso.sesion.username || 'Sistema';
        const accionLog = `Cliente registrado (${zona})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, 'Sistema', ${nombre}, 'Clientes', ${accionLog}, 0)
          RETURNING id
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: 'Sistema',
            cliente: nombre,
            segmento: 'Clientes',
            accion: accionLog,
            monto: 0
          }
        });
      }

      if (tipo === 'accion') {
        const nombre = (body.nombre || '').trim();
        const duracion = (body.duracion || '').trim();

        if (!nombre || !duracion) {
          return res.status(400).json({ error: 'Nombre de la formación y duración son obligatorios.' });
        }

        const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1 AS next_num FROM acciones_formacion`;
        const codigo = `ACC-${String(next_num).padStart(2, '0')}`;

        const [nuevo] = await sql`
          INSERT INTO acciones_formacion (codigo, nombre, duracion)
          VALUES (${codigo}, ${nombre}, ${duracion})
          RETURNING id AS db_id, codigo AS id, nombre, duracion
        `;

        const usuarioLog = acceso.sesion.username || 'Sistema';
        const accionLog = `Acción registrada: ${nombre} (${duracion})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, 'Sistema', 'Catálogo Maestro', 'Formación', ${accionLog}, 0)
          RETURNING id
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: 'Sistema',
            cliente: 'Catálogo Maestro',
            segmento: 'Formación',
            accion: accionLog,
            monto: 0
          }
        });
      }

      if (tipo === 'credito') {
        const nombre = (body.nombre || '').trim();
        const telefono = (body.telefono || '').trim();
        const categoriaRaw = (body.categoria || 'General').trim();
        const categoriasPermitidas = new Set(['General', 'Traslado', 'Hospedaje', 'Alimentación', 'Viáticos']);
        const categoria = categoriasPermitidas.has(categoriaRaw) ? categoriaRaw : 'General';
        const notas = (body.notas || '').trim();

        if (!nombre || !telefono) {
          return res.status(400).json({ error: 'El nombre y el teléfono del proveedor de crédito son obligatorios.' });
        }

        const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1 AS next_num FROM proveedores_credito`;
        const codigo = `CRD-${String(next_num).padStart(2, '0')}`;

        const [nuevo] = await sql`
          INSERT INTO proveedores_credito (codigo, nombre, telefono, categoria, notas)
          VALUES (${codigo}, ${nombre}, ${telefono}, ${categoria}, ${notas})
          RETURNING id AS db_id, codigo AS id, nombre, telefono, categoria, notas
        `;

        const usuarioLog = acceso.sesion.username || 'Sistema';
        const accionLog = `Proveedor de crédito registrado: ${nombre} (${categoria} — Tel: ${telefono})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${nombre}, 'Catálogo Crédito', 'Crédito', ${accionLog}, 0)
          RETURNING id
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: nombre,
            cliente: 'Catálogo Crédito',
            segmento: 'Crédito',
            accion: accionLog,
            monto: 0
          }
        });
      }

      return res.status(400).json({ error: 'Tipo de catálogo no válido.' });
    }

    // ==================== BORRAR DE CATÁLOGOS (SOLO ADMIN) ====================
    if (req.method === 'DELETE') {
      const esAdmin = acceso.sesion.rol === 'superadmin' || acceso.sesion.rol === 'admin';
      if (!esAdmin) {
        return res.status(403).json({ error: 'Acceso denegado. Solo el administrador puede borrar registros de catálogos.' });
      }

      const urlObj = new URL(req.url, 'http://localhost');
      const body = typeof req.body === 'string' && req.body ? JSON.parse(req.body) : (req.body || {});
      const tipo = String(urlObj.searchParams.get('tipo') || body.tipo || '').trim();
      const codigo = String(urlObj.searchParams.get('codigo') || body.codigo || '').trim();

      if (!tipo || !codigo) {
        return res.status(400).json({ error: 'Indique el tipo y código del elemento a eliminar.' });
      }

      let eliminado = null;
      let segmentoLog = '';
      let clienteLog = 'Catálogo Maestro';
      let accionLog = '';
      const usuarioAdmin = acceso.sesion.username || 'admin';

      if (tipo === 'facilitador') {
        const rows = await sql`
          DELETE FROM facilitadores
          WHERE codigo = ${codigo}
          RETURNING codigo, nombre
        `;
        eliminado = rows[0] || null;
        segmentoLog = 'Facilitadores';
        if (eliminado) accionLog = `Facilitador eliminado por ${usuarioAdmin}: ${eliminado.nombre} (${eliminado.codigo})`;
      } else if (tipo === 'cliente') {
        const rows = await sql`
          DELETE FROM clientes
          WHERE codigo = ${codigo}
          RETURNING codigo, nombre
        `;
        eliminado = rows[0] || null;
        segmentoLog = 'Clientes';
        if (eliminado) {
          clienteLog = eliminado.nombre;
          accionLog = `Cliente eliminado por ${usuarioAdmin}: ${eliminado.nombre} (${eliminado.codigo})`;
        }
      } else if (tipo === 'accion') {
        const rows = await sql`
          DELETE FROM acciones_formacion
          WHERE codigo = ${codigo}
          RETURNING codigo, nombre
        `;
        eliminado = rows[0] || null;
        segmentoLog = 'Formación';
        if (eliminado) accionLog = `Acción de formación eliminada por ${usuarioAdmin}: ${eliminado.nombre} (${eliminado.codigo})`;
      } else if (tipo === 'credito') {
        const [prov] = await sql`
          SELECT id, codigo, nombre
          FROM proveedores_credito
          WHERE codigo = ${codigo}
          LIMIT 1
        `;
        if (prov) {
          const [{ cnt }] = await sql`
            SELECT COUNT(*)::int AS cnt
            FROM expediente_segmentos
            WHERE proveedor_credito_id = ${prov.id}
          `;
          if (cnt > 0) {
            return res.status(409).json({
              error: 'No se puede eliminar este proveedor de crédito porque tiene apartados logísticos asociados.'
            });
          }
          const rows = await sql`
            DELETE FROM proveedores_credito
            WHERE id = ${prov.id}
            RETURNING codigo, nombre
          `;
          eliminado = rows[0] || null;
          segmentoLog = 'Crédito';
          clienteLog = 'Catálogo Crédito';
          if (eliminado) accionLog = `Proveedor de crédito eliminado por ${usuarioAdmin}: ${eliminado.nombre} (${eliminado.codigo})`;
        }
      } else {
        return res.status(400).json({ error: 'Tipo de catálogo no válido.' });
      }

      if (!eliminado) {
        return res.status(404).json({ error: `El elemento ${codigo} no existe.` });
      }

      const [mov] = await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${usuarioAdmin}, ${usuarioAdmin}, ${clienteLog}, ${segmentoLog}, ${accionLog}, 0)
        RETURNING id
      `;

      return res.status(200).json({
        deletedCodigo: eliminado.codigo,
        tipo,
        movimiento: {
          id: mov.id,
          usuario: usuarioAdmin,
          fecha: formatearFechaHora(),
          facilitador: usuarioAdmin,
          cliente: clienteLog,
          segmento: segmentoLog,
          accion: accionLog,
          monto: 0
        }
      });
    }

    res.setHeader('Allow', ['GET', 'POST', 'DELETE']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    if (error && error.code === '23503') {
      return res.status(409).json({
        error: 'No se puede eliminar este registro porque está asociado a uno o más expedientes existentes.'
      });
    }
    console.error('Error en /api/catalogos:', error);
    return res.status(500).json({ error: 'Error interno al procesar catálogos.', detalle: error.message });
  }
}
