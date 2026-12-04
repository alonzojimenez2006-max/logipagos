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
    // ==================== CONSULTAR TASA VIGENTE E HISTORIAL ====================
    if (req.method === 'GET') {
      const tasas = await sql`
        SELECT
          id,
          TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
          tasa::float AS tasa,
          TO_CHAR(actualizado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS actualizado_en
        FROM tasas_cambio
        ORDER BY fecha DESC
        LIMIT 60
      `;

      const tasaActual = tasas.length > 0 ? tasas[0] : null;
      return res.status(200).json({ tasaActual, tasas });
    }

    // ==================== REGISTRAR TASA POR DÍA ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const fecha = String(body.fecha || '').trim();
      const tasa = Number(body.tasa);

      if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        return res.status(400).json({ error: 'Indique una fecha válida (YYYY-MM-DD).' });
      }
      if (!Number.isFinite(tasa) || tasa <= 0) {
        return res.status(400).json({ error: 'Ingrese una tasa del dólar mayor a 0.' });
      }

      const [guardada] = await sql`
        INSERT INTO tasas_cambio (fecha, tasa, actualizado_en)
        VALUES (${fecha}, ${tasa}, NOW())
        ON CONFLICT (fecha)
        DO UPDATE SET tasa = EXCLUDED.tasa, actualizado_en = NOW()
        RETURNING
          id,
          TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
          tasa::float AS tasa,
          TO_CHAR(actualizado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS actualizado_en
      `;

      const accionLog = `Tasa del dólar registrada para ${fecha}: Bs ${tasa.toFixed(2)} / $`;
      await sql`
        INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
        VALUES (${acceso.sesion.username || 'Sistema'}, 'Tasa de Cambio', 'Tasa USD', ${accionLog}, 0)
      `;

      return res.status(201).json({
        tasa: guardada,
        movimiento: {
          fecha: new Date().toISOString().slice(0, 16).replace('T', ' '),
          facilitador: acceso.sesion.username || 'Sistema',
          cliente: 'Tasa de Cambio',
          segmento: 'Tasa USD',
          accion: accionLog,
          monto: 0
        }
      });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    console.error('Error en /api/tasas:', error);
    return res.status(500).json({ error: 'Error interno al procesar la tasa del dólar.', detalle: error.message });
  }
}