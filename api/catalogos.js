import { neon } from '@neondatabase/serverless';
import { verificarAcceso } from './auth.js';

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
      const [facilitadores, clientes, acciones] = await Promise.all([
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
        `
      ]);

      return res.status(200).json({ facilitadores, clientes, acciones });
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

        const accionLog = `Facilitador registrado (Tel: ${telefono} — Origen: ${origen})`;
        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES (${nombre}, 'Catálogo Maestro', 'Facilitadores', ${accionLog}, 0)
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            fecha: new Date().toISOString().slice(0, 16).replace('T', ' '),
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

        const accionLog = `Cliente registrado (${zona})`;
        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES ('Sistema', ${nombre}, 'Clientes', ${accionLog}, 0)
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            fecha: new Date().toISOString().slice(0, 16).replace('T', ' '),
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

        const accionLog = `Acción registrada: ${nombre} (${duracion})`;
        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES ('Sistema', 'Catálogo Maestro', 'Formación', ${accionLog}, 0)
        `;

        return res.status(201).json({
          item: nuevo,
          movimiento: {
            fecha: new Date().toISOString().slice(0, 16).replace('T', ' '),
            facilitador: 'Sistema',
            cliente: 'Catálogo Maestro',
            segmento: 'Formación',
            accion: accionLog,
            monto: 0
          }
        });
      }

      return res.status(400).json({ error: 'Tipo de catálogo no válido.' });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    console.error('Error en /api/catalogos:', error);
    return res.status(500).json({ error: 'Error interno al procesar catálogos.', detalle: error.message });
  }
}