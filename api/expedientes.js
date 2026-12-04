import { neon } from '@neondatabase/serverless';
import { verificarAcceso } from './auth.js';

const SEGMENTOS_VALIDOS = new Set(['traslado', 'hospedaje', 'viaticos', 'alimentacion']);
const ESTATUS_VALIDOS = new Set(['Pendiente', 'En Proceso', 'Pagado']);

function formatearFechaHora(date = new Date()) {
  return date.toISOString().slice(0, 16).replace('T', ' ');
}

async function obtenerTasaParaFecha(sql, fechaAsignacion, tasaEnviada) {
  const numEnviada = Number(tasaEnviada);
  if (Number.isFinite(numEnviada) && numEnviada > 0) {
    return numEnviada;
  }
  const [tasaDia] = await sql`
    SELECT tasa::float AS tasa
    FROM tasas_cambio
    WHERE fecha <= ${fechaAsignacion}
    ORDER BY fecha DESC
    LIMIT 1
  `;
  if (tasaDia) return Number(tasaDia.tasa);

  const [tasaUltima] = await sql`
    SELECT tasa::float AS tasa
    FROM tasas_cambio
    ORDER BY fecha DESC
    LIMIT 1
  `;
  return tasaUltima ? Number(tasaUltima.tasa) : 0;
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
    // ==================== CONSULTAR EXPEDIENTES Y MOVIMIENTOS ====================
    if (req.method === 'GET') {
      const [rowsExp, rowsSeg, rowsMov] = await Promise.all([
        sql`
          SELECT
            e.id AS db_id,
            e.codigo,
            TO_CHAR(e.fecha_asignacion, 'YYYY-MM-DD') AS fecha_asignacion,
            e.lugar,
            e.comprobante_nombre,
            e.comprobante_url,
            COALESCE(e.tasa_dolar, 0)::float AS tasa_dolar,
            f.nombre AS facilitador,
            f.telefono AS telefono_facilitador,
            a.nombre AS accion,
            c.nombre AS cliente
          FROM expedientes e
          JOIN facilitadores f ON f.id = e.facilitador_id
          JOIN acciones_formacion a ON a.id = e.accion_id
          JOIN clientes c ON c.id = e.cliente_id
          ORDER BY e.fecha_asignacion DESC, e.id DESC
        `,
        sql`
          SELECT
            expediente_id,
            tipo,
            detalle,
            chofer,
            TO_CHAR(fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
            TO_CHAR(fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
            datos_extra,
            costo::float AS costo,
            estatus
          FROM expediente_segmentos
        `,
        sql`
          SELECT
            TO_CHAR(fecha_hora AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS fecha,
            facilitador,
            cliente,
            segmento,
            accion,
            monto::float AS monto
          FROM movimientos
          ORDER BY fecha_hora DESC, id DESC
          LIMIT 250
        `
      ]);

      const segPorExp = new Map();
      rowsSeg.forEach(s => {
        if (!segPorExp.has(s.expediente_id)) segPorExp.set(s.expediente_id, {});
        const extra = s.datos_extra || {};

        if (s.tipo === 'traslado') {
          segPorExp.get(s.expediente_id).traslado = {
            activo: true,
            detalle: s.detalle || '',
            chofer: s.chofer || '',
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            costo: Number(s.costo) || 0,
            estatus: s.estatus
          };
        } else if (s.tipo === 'hospedaje') {
          segPorExp.get(s.expediente_id).hospedaje = {
            activo: true,
            detalle: s.detalle || '',
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            costo: Number(s.costo) || 0,
            estatus: s.estatus
          };
        } else if (s.tipo === 'viaticos') {
          segPorExp.get(s.expediente_id).viaticos = {
            activo: true,
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            items: Array.isArray(extra.items) ? extra.items : [],
            costo: Number(s.costo) || 0,
            estatus: s.estatus
          };
        } else if (s.tipo === 'alimentacion') {
          segPorExp.get(s.expediente_id).alimentacion = {
            activo: true,
            dias: Array.isArray(extra.dias) ? extra.dias : [],
            costo: Number(s.costo) || 0,
            estatus: s.estatus
          };
        }
      });

      const expedientes = rowsExp.map(e => {
        const sm = segPorExp.get(e.db_id) || {};
        return {
          db_id: e.db_id,
          id: e.codigo,
          fechaAsignacion: e.fecha_asignacion,
          facilitador: e.facilitador,
          telefonoFacilitador: e.telefono_facilitador || '',
          accion: e.accion,
          cliente: e.cliente,
          lugar: e.lugar,
          tasaDolar: Number(e.tasa_dolar) || 0,
          comprobanteNombre: e.comprobante_nombre || '',
          comprobanteUrl: e.comprobante_url || null,
          segmentos: {
            traslado: sm.traslado || { activo: false, detalle: '', chofer: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente' },
            hospedaje: sm.hospedaje || { activo: false, detalle: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente' },
            viaticos: sm.viaticos || { activo: false, fechaInicio: '', fechaFin: '', items: [], costo: 0, estatus: 'Pendiente' },
            alimentacion: sm.alimentacion || { activo: false, dias: [], costo: 0, estatus: 'Pendiente' }
          }
        };
      });

      return res.status(200).json({ expedientes, movimientos: rowsMov });
    }

    // ==================== REGISTRAR NUEVA OPERACIÓN ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const {
        fechaAsignacion,
        facilitador,
        accion,
        cliente,
        lugar,
        tasaDolar,
        comprobanteNombre = '',
        comprobanteUrl = '',
        segmentos = {}
      } = body;

      if (!fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios de la asignación.' });
      }

      const [facRow] = await sql`SELECT id, nombre, telefono FROM facilitadores WHERE nombre = ${facilitador} LIMIT 1`;
      const [accRow] = await sql`SELECT id, nombre FROM acciones_formacion WHERE nombre = ${accion} LIMIT 1`;
      const [cliRow] = await sql`SELECT id, nombre FROM clientes WHERE nombre = ${cliente} LIMIT 1`;

      if (!facRow || !accRow || !cliRow) {
        return res.status(400).json({ error: 'El facilitador, cliente o acción de formación no existe en PostgreSQL.' });
      }

      const tieneComprobante = Boolean(comprobanteUrl && comprobanteNombre);
      for (const key of SEGMENTOS_VALIDOS) {
        const seg = segmentos[key];
        if (seg && seg.activo) {
          const est = seg.estatus || 'Pendiente';
          if (!ESTATUS_VALIDOS.has(est)) {
            return res.status(400).json({ error: `Estatus no válido en ${key}.` });
          }
          if (est !== 'Pendiente' && !tieneComprobante) {
            return res.status(400).json({ error: 'Bloqueado en servidor: No se permite asignar estatus distinto a Pendiente sin Comprobante Único.' });
          }
        }
      }

      const tasaFijada = await obtenerTasaParaFecha(sql, fechaAsignacion, tasaDolar);
      const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM expedientes`;
      const codigo = `EXP-${next_num}`;

      const [expInsertado] = await sql`
        INSERT INTO expedientes (
          codigo, fecha_asignacion, facilitador_id, accion_id, cliente_id, lugar, tasa_dolar, comprobante_nombre, comprobante_url
        )
        VALUES (
          ${codigo}, ${fechaAsignacion}, ${facRow.id}, ${accRow.id}, ${cliRow.id}, ${lugar.trim()},
          ${tasaFijada}, ${comprobanteNombre}, ${comprobanteUrl || ''}
        )
        RETURNING id
      `;

      let montoTotal = 0;

      if (segmentos.traslado?.activo) {
        const t = segmentos.traslado;
        const costo = Number(t.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, chofer, fecha_inicio, fecha_fin, costo, estatus)
          VALUES (${expInsertado.id}, 'traslado', ${t.detalle || ''}, ${t.chofer || ''}, ${t.fechaInicio || null}, ${t.fechaFin || null}, ${costo}, ${t.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.hospedaje?.activo) {
        const h = segmentos.hospedaje;
        const costo = Number(h.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, fecha_inicio, fecha_fin, costo, estatus)
          VALUES (${expInsertado.id}, 'hospedaje', ${h.detalle || ''}, ${h.fechaInicio || null}, ${h.fechaFin || null}, ${costo}, ${h.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.viaticos?.activo) {
        const v = segmentos.viaticos;
        const costo = Number(v.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ items: Array.isArray(v.items) ? v.items : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, fecha_inicio, fecha_fin, datos_extra, costo, estatus)
          VALUES (${expInsertado.id}, 'viaticos', ${v.fechaInicio || null}, ${v.fechaFin || null}, ${extraJson}::jsonb, ${costo}, ${v.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.alimentacion?.activo) {
        const a = segmentos.alimentacion;
        const costo = Number(a.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ dias: Array.isArray(a.dias) ? a.dias : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, datos_extra, costo, estatus)
          VALUES (${expInsertado.id}, 'alimentacion', ${extraJson}::jsonb, ${costo}, ${a.estatus || 'Pendiente'})
        `;
      }

      const tasaTxt = tasaFijada > 0 ? ` | Tasa: Bs ${tasaFijada.toFixed(2)}` : '';
      const accionLog = `Registro creado (${codigo} | Lugar: ${lugar.trim()}${tasaTxt}${comprobanteNombre ? ' | Con comprobante único' : ''}) — ${accRow.nombre}`;
      await sql`
        INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
        VALUES (${facRow.nombre}, ${cliRow.nombre}, 'Operación', ${accionLog}, ${montoTotal})
      `;

      return res.status(201).json({
        expediente: {
          db_id: expInsertado.id,
          id: codigo,
          fechaAsignacion,
          facilitador: facRow.nombre,
          telefonoFacilitador: facRow.telefono || '',
          accion: accRow.nombre,
          cliente: cliRow.nombre,
          lugar: lugar.trim(),
          tasaDolar: tasaFijada,
          comprobanteNombre,
          comprobanteUrl: comprobanteUrl || null,
          segmentos
        },
        movimiento: {
          fecha: formatearFechaHora(),
          facilitador: facRow.nombre,
          cliente: cliRow.nombre,
          segmento: 'Operación',
          accion: accionLog,
          monto: montoTotal
        }
      });
    }

    // ==================== EDITAR EXPEDIENTE COMPLETO ====================
    if (req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const {
        codigo,
        fechaAsignacion,
        facilitador,
        accion,
        cliente,
        lugar,
        tasaDolar,
        comprobanteNombre,
        comprobanteUrl,
        segmentos = {}
      } = body;

      if (!codigo || !fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios para editar el expediente.' });
      }

      const [expActual] = await sql`
        SELECT id, codigo, tasa_dolar::float AS tasa_dolar, comprobante_nombre, comprobante_url
        FROM expedientes
        WHERE codigo = ${codigo}
        LIMIT 1
      `;

      if (!expActual) {
        return res.status(404).json({ error: `Expediente ${codigo} no encontrado.` });
      }

      const [facRow] = await sql`SELECT id, nombre, telefono FROM facilitadores WHERE nombre = ${facilitador} LIMIT 1`;
      const [accRow] = await sql`SELECT id, nombre FROM acciones_formacion WHERE nombre = ${accion} LIMIT 1`;
      const [cliRow] = await sql`SELECT id, nombre FROM clientes WHERE nombre = ${cliente} LIMIT 1`;

      if (!facRow || !accRow || !cliRow) {
        return res.status(400).json({ error: 'El facilitador, cliente o acción de formación no existe en PostgreSQL.' });
      }

      const finalCompNombre = comprobanteNombre !== undefined ? comprobanteNombre : expActual.comprobante_nombre;
      const finalCompUrl = comprobanteUrl !== undefined ? comprobanteUrl : expActual.comprobante_url;
      const tieneComprobante = Boolean(finalCompUrl && finalCompNombre);

      for (const key of SEGMENTOS_VALIDOS) {
        const seg = segmentos[key];
        if (seg && seg.activo) {
          const est = seg.estatus || 'Pendiente';
          if (!ESTATUS_VALIDOS.has(est)) {
            return res.status(400).json({ error: `Estatus no válido en ${key}.` });
          }
          if (est !== 'Pendiente' && !tieneComprobante) {
            return res.status(400).json({ error: 'Bloqueado en servidor: No se permite asignar estatus distinto a Pendiente sin Comprobante Único.' });
          }
        }
      }

      // Conserva la tasa original del expediente salvo que se haya especificado una nueva explícitamente
      const numTasa = Number(tasaDolar);
      const tasaFinal = (Number.isFinite(numTasa) && numTasa > 0) ? numTasa : Number(expActual.tasa_dolar || 0);

      await sql`
        UPDATE expedientes
        SET
          fecha_asignacion = ${fechaAsignacion},
          facilitador_id = ${facRow.id},
          accion_id = ${accRow.id},
          cliente_id = ${cliRow.id},
          lugar = ${lugar.trim()},
          tasa_dolar = ${tasaFinal},
          comprobante_nombre = ${finalCompNombre || ''},
          comprobante_url = ${finalCompUrl || ''}
        WHERE id = ${expActual.id}
      `;

      await sql`DELETE FROM expediente_segmentos WHERE expediente_id = ${expActual.id}`;

      let montoTotal = 0;

      if (segmentos.traslado?.activo) {
        const t = segmentos.traslado;
        const costo = Number(t.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, chofer, fecha_inicio, fecha_fin, costo, estatus)
          VALUES (${expActual.id}, 'traslado', ${t.detalle || ''}, ${t.chofer || ''}, ${t.fechaInicio || null}, ${t.fechaFin || null}, ${costo}, ${t.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.hospedaje?.activo) {
        const h = segmentos.hospedaje;
        const costo = Number(h.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, fecha_inicio, fecha_fin, costo, estatus)
          VALUES (${expActual.id}, 'hospedaje', ${h.detalle || ''}, ${h.fechaInicio || null}, ${h.fechaFin || null}, ${costo}, ${h.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.viaticos?.activo) {
        const v = segmentos.viaticos;
        const costo = Number(v.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ items: Array.isArray(v.items) ? v.items : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, fecha_inicio, fecha_fin, datos_extra, costo, estatus)
          VALUES (${expActual.id}, 'viaticos', ${v.fechaInicio || null}, ${v.fechaFin || null}, ${extraJson}::jsonb, ${costo}, ${v.estatus || 'Pendiente'})
        `;
      }

      if (segmentos.alimentacion?.activo) {
        const a = segmentos.alimentacion;
        const costo = Number(a.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ dias: Array.isArray(a.dias) ? a.dias : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, datos_extra, costo, estatus)
          VALUES (${expActual.id}, 'alimentacion', ${extraJson}::jsonb, ${costo}, ${a.estatus || 'Pendiente'})
        `;
      }

      const accionLog = `Expediente editado (${codigo} | Lugar: ${lugar.trim()}) — ${accRow.nombre}`;
      await sql`
        INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
        VALUES (${facRow.nombre}, ${cliRow.nombre}, 'Edición', ${accionLog}, ${montoTotal})
      `;

      return res.status(200).json({
        expediente: {
          db_id: expActual.id,
          id: codigo,
          fechaAsignacion,
          facilitador: facRow.nombre,
          telefonoFacilitador: facRow.telefono || '',
          accion: accRow.nombre,
          cliente: cliRow.nombre,
          lugar: lugar.trim(),
          tasaDolar: tasaFinal,
          comprobanteNombre: finalCompNombre || '',
          comprobanteUrl: finalCompUrl || null,
          segmentos
        },
        movimiento: {
          fecha: formatearFechaHora(),
          facilitador: facRow.nombre,
          cliente: cliRow.nombre,
          segmento: 'Edición',
          accion: accionLog,
          monto: montoTotal
        }
      });
    }

    // ==================== ACTUALIZAR COMPROBANTE ÚNICO O ESTATUS ====================
    if (req.method === 'PATCH') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const { codigo, operacion } = body;

      if (!codigo) {
        return res.status(400).json({ error: 'Código de expediente obligatorio.' });
      }

      const [exp] = await sql`
        SELECT
          e.id,
          e.codigo,
          e.comprobante_nombre,
          e.comprobante_url,
          f.nombre AS facilitador,
          c.nombre AS cliente
        FROM expedientes e
        JOIN facilitadores f ON f.id = e.facilitador_id
        JOIN clientes c ON c.id = e.cliente_id
        WHERE e.codigo = ${codigo}
        LIMIT 1
      `;

      if (!exp) {
        return res.status(404).json({ error: `Expediente ${codigo} no encontrado.` });
      }

      if (operacion === 'comprobante') {
        const { comprobanteNombre, comprobanteUrl } = body;
        if (!comprobanteNombre || !comprobanteUrl) {
          return res.status(400).json({ error: 'Datos de comprobante incompletos.' });
        }

        await sql`
          UPDATE expedientes
          SET comprobante_nombre = ${comprobanteNombre}, comprobante_url = ${comprobanteUrl}
          WHERE id = ${exp.id}
        `;

        const [{ total_op }] = await sql`
          SELECT COALESCE(SUM(costo), 0)::float AS total_op
          FROM expediente_segmentos
          WHERE expediente_id = ${exp.id}
        `;

        const accionLog = `Comprobante único adjuntado en ${exp.codigo} (${comprobanteNombre})`;
        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES (${exp.facilitador}, ${exp.cliente}, 'Operación', ${accionLog}, ${total_op})
        `;

        return res.status(200).json({
          comprobanteNombre,
          comprobanteUrl,
          movimiento: {
            fecha: formatearFechaHora(),
            facilitador: exp.facilitador,
            cliente: exp.cliente,
            segmento: 'Operación',
            accion: accionLog,
            monto: total_op
          }
        });
      }

      if (operacion === 'estatus') {
        const { segKey, nuevoEstatus } = body;

        if (!SEGMENTOS_VALIDOS.has(segKey) || !ESTATUS_VALIDOS.has(nuevoEstatus)) {
          return res.status(400).json({ error: 'Segmento o estatus no válido.' });
        }

        if (nuevoEstatus !== 'Pendiente' && !exp.comprobante_url) {
          return res.status(400).json({
            error: `Acción denegada en servidor: Suba primero el Comprobante Único de la operación ${exp.codigo}.`
          });
        }

        const [segActual] = await sql`
          SELECT id, estatus, costo::float AS costo
          FROM expediente_segmentos
          WHERE expediente_id = ${exp.id} AND tipo = ${segKey}
          LIMIT 1
        `;

        if (!segActual) {
          return res.status(404).json({ error: `El apartado ${segKey} no está activo en ${exp.codigo}.` });
        }

        await sql`
          UPDATE expediente_segmentos
          SET estatus = ${nuevoEstatus}
          WHERE id = ${segActual.id}
        `;

        const nombreSeg = segKey.charAt(0).toUpperCase() + segKey.slice(1);
        const accionLog = `Cambio de estatus (${exp.codigo}): ${segActual.estatus} → ${nuevoEstatus}`;

        await sql`
          INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
          VALUES (${exp.facilitador}, ${exp.cliente}, ${nombreSeg}, ${accionLog}, ${segActual.costo})
        `;

        return res.status(200).json({
          segKey,
          estatus: nuevoEstatus,
          movimiento: {
            fecha: formatearFechaHora(),
            facilitador: exp.facilitador,
            cliente: exp.cliente,
            segmento: nombreSeg,
            accion: accionLog,
            monto: segActual.costo
          }
        });
      }

      return res.status(400).json({ error: 'Operación PATCH no reconocida.' });
    }

    // ==================== BORRAR EXPEDIENTE (SOLO ADMIN) ====================
    if (req.method === 'DELETE') {
      const esAdmin = acceso.sesion.rol === 'superadmin' || acceso.sesion.rol === 'admin';
      if (!esAdmin) {
        return res.status(403).json({ error: 'Acceso denegado. Solo el administrador puede borrar controles por facilitador.' });
      }

      const urlObj = new URL(req.url, 'http://localhost');
      const body = typeof req.body === 'string' && req.body ? JSON.parse(req.body) : (req.body || {});
      const codigo = String(urlObj.searchParams.get('codigo') || body.codigo || '').trim();

      if (!codigo) {
        return res.status(400).json({ error: 'Indique el código del expediente a eliminar.' });
      }

      const [exp] = await sql`
        SELECT
          e.id,
          e.codigo,
          e.lugar,
          f.nombre AS facilitador,
          c.nombre AS cliente
        FROM expedientes e
        JOIN facilitadores f ON f.id = e.facilitador_id
        JOIN clientes c ON c.id = e.cliente_id
        WHERE e.codigo = ${codigo}
        LIMIT 1
      `;

      if (!exp) {
        return res.status(404).json({ error: `Expediente ${codigo} no encontrado.` });
      }

      const [{ total_op }] = await sql`
        SELECT COALESCE(SUM(costo), 0)::float AS total_op
        FROM expediente_segmentos
        WHERE expediente_id = ${exp.id}
      `;

      await sql`DELETE FROM expedientes WHERE id = ${exp.id}`;

      const accionLog = `Expediente eliminado por ${acceso.sesion.username || 'admin'} (${exp.codigo} | Lugar: ${exp.lugar})`;
      await sql`
        INSERT INTO movimientos (facilitador, cliente, segmento, accion, monto)
        VALUES (${exp.facilitador}, ${exp.cliente}, 'Eliminación', ${accionLog}, ${total_op})
      `;

      return res.status(200).json({
        deletedCodigo: exp.codigo,
        movimiento: {
          fecha: formatearFechaHora(),
          facilitador: exp.facilitador,
          cliente: exp.cliente,
          segmento: 'Eliminación',
          accion: accionLog,
          monto: total_op
        }
      });
    }

    res.setHeader('Allow', ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    console.error('Error en /api/expedientes:', error);
    return res.status(500).json({ error: 'Error interno al procesar expedientes.', detalle: error.message });
  }
}
