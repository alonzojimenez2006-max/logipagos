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

  const usuarioLog = acceso.sesion.username || 'Sistema';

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
            COALESCE(e.tipo_comprobante, 'general') AS tipo_comprobante,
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
            estatus,
            COALESCE(comprobante_nombre, '') AS comprobante_nombre,
            COALESCE(comprobante_url, '') AS comprobante_url
          FROM expediente_segmentos
        `,
        sql`
          SELECT
            id,
            COALESCE(usuario, 'Sistema') AS usuario,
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
        const compBase = {
          comprobanteNombre: s.comprobante_nombre || '',
          comprobanteUrl: s.comprobante_url || null
        };

        if (s.tipo === 'traslado') {
          segPorExp.get(s.expediente_id).traslado = {
            activo: true,
            detalle: s.detalle || '',
            chofer: s.chofer || '',
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            costo: Number(s.costo) || 0,
            estatus: s.estatus,
            ...compBase
          };
        } else if (s.tipo === 'hospedaje') {
          segPorExp.get(s.expediente_id).hospedaje = {
            activo: true,
            detalle: s.detalle || '',
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            costo: Number(s.costo) || 0,
            estatus: s.estatus,
            ...compBase
          };
        } else if (s.tipo === 'viaticos') {
          segPorExp.get(s.expediente_id).viaticos = {
            activo: true,
            fechaInicio: s.fecha_inicio || '',
            fechaFin: s.fecha_fin || '',
            items: Array.isArray(extra.items) ? extra.items : [],
            costo: Number(s.costo) || 0,
            estatus: s.estatus,
            ...compBase
          };
        } else if (s.tipo === 'alimentacion') {
          segPorExp.get(s.expediente_id).alimentacion = {
            activo: true,
            dias: Array.isArray(extra.dias) ? extra.dias : [],
            costo: Number(s.costo) || 0,
            estatus: s.estatus,
            ...compBase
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
          tipoComprobante: e.tipo_comprobante === 'apartado' ? 'apartado' : 'general',
          comprobanteNombre: e.comprobante_nombre || '',
          comprobanteUrl: e.comprobante_url || null,
          segmentos: {
            traslado: sm.traslado || { activo: false, detalle: '', chofer: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null },
            hospedaje: sm.hospedaje || { activo: false, detalle: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null },
            viaticos: sm.viaticos || { activo: false, fechaInicio: '', fechaFin: '', items: [], costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null },
            alimentacion: sm.alimentacion || { activo: false, dias: [], costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null }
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
        tipoComprobante = 'general',
        comprobanteNombre = '',
        comprobanteUrl = '',
        segmentos = {}
      } = body;

      const modoComp = tipoComprobante === 'apartado' ? 'apartado' : 'general';

      if (!fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios de la asignación.' });
      }

      const [facRow] = await sql`SELECT id, nombre, telefono FROM facilitadores WHERE nombre = ${facilitador} LIMIT 1`;
      const [accRow] = await sql`SELECT id, nombre FROM acciones_formacion WHERE nombre = ${accion} LIMIT 1`;
      const [cliRow] = await sql`SELECT id, nombre FROM clientes WHERE nombre = ${cliente} LIMIT 1`;

      if (!facRow || !accRow || !cliRow) {
        return res.status(400).json({ error: 'El facilitador, cliente o acción de formación no existe en PostgreSQL.' });
      }

      const tieneGeneral = Boolean(comprobanteUrl && comprobanteNombre);
      for (const key of SEGMENTOS_VALIDOS) {
        const seg = segmentos[key];
        if (seg && seg.activo) {
          const est = seg.estatus || 'Pendiente';
          if (!ESTATUS_VALIDOS.has(est)) {
            return res.status(400).json({ error: `Estatus no válido en ${key}.` });
          }
          const tieneSeg = Boolean(seg.comprobanteUrl && seg.comprobanteNombre);
          if (est !== 'Pendiente') {
            if (modoComp === 'general' && !tieneGeneral) {
              return res.status(400).json({ error: 'Bloqueado en servidor: Adjunte el Comprobante General para asignar un estatus distinto a Pendiente.' });
            }
            if (modoComp === 'apartado' && !tieneSeg) {
              return res.status(400).json({ error: `Bloqueado en servidor: Adjunte el comprobante del apartado ${key} para cambiar su estatus.` });
            }
          }
        }
      }

      const tasaFijada = await obtenerTasaParaFecha(sql, fechaAsignacion, tasaDolar);
      const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM expedientes`;
      const codigo = `EXP-${next_num}`;

      const [expInsertado] = await sql`
        INSERT INTO expedientes (
          codigo, fecha_asignacion, facilitador_id, accion_id, cliente_id, lugar, tasa_dolar, tipo_comprobante, comprobante_nombre, comprobante_url
        )
        VALUES (
          ${codigo}, ${fechaAsignacion}, ${facRow.id}, ${accRow.id}, ${cliRow.id}, ${lugar.trim()},
          ${tasaFijada}, ${modoComp}, ${modoComp === 'general' ? comprobanteNombre : ''}, ${modoComp === 'general' ? (comprobanteUrl || '') : ''}
        )
        RETURNING id
      `;

      let montoTotal = 0;

      if (segmentos.traslado?.activo) {
        const t = segmentos.traslado;
        const costo = Number(t.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, chofer, fecha_inicio, fecha_fin, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expInsertado.id}, 'traslado', ${t.detalle || ''}, ${t.chofer || ''}, ${t.fechaInicio || null}, ${t.fechaFin || null}, ${costo}, ${t.estatus || 'Pendiente'}, ${modoComp === 'apartado' ? (t.comprobanteNombre || '') : ''}, ${modoComp === 'apartado' ? (t.comprobanteUrl || '') : ''})
        `;
      }

      if (segmentos.hospedaje?.activo) {
        const h = segmentos.hospedaje;
        const costo = Number(h.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, fecha_inicio, fecha_fin, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expInsertado.id}, 'hospedaje', ${h.detalle || ''}, ${h.fechaInicio || null}, ${h.fechaFin || null}, ${costo}, ${h.estatus || 'Pendiente'}, ${modoComp === 'apartado' ? (h.comprobanteNombre || '') : ''}, ${modoComp === 'apartado' ? (h.comprobanteUrl || '') : ''})
        `;
      }

      if (segmentos.viaticos?.activo) {
        const v = segmentos.viaticos;
        const costo = Number(v.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ items: Array.isArray(v.items) ? v.items : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, fecha_inicio, fecha_fin, datos_extra, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expInsertado.id}, 'viaticos', ${v.fechaInicio || null}, ${v.fechaFin || null}, ${extraJson}::jsonb, ${costo}, ${v.estatus || 'Pendiente'}, ${modoComp === 'apartado' ? (v.comprobanteNombre || '') : ''}, ${modoComp === 'apartado' ? (v.comprobanteUrl || '') : ''})
        `;
      }

      if (segmentos.alimentacion?.activo) {
        const a = segmentos.alimentacion;
        const costo = Number(a.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ dias: Array.isArray(a.dias) ? a.dias : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, datos_extra, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expInsertado.id}, 'alimentacion', ${extraJson}::jsonb, ${costo}, ${a.estatus || 'Pendiente'}, ${modoComp === 'apartado' ? (a.comprobanteNombre || '') : ''}, ${modoComp === 'apartado' ? (a.comprobanteUrl || '') : ''})
        `;
      }

      const tasaTxt = tasaFijada > 0 ? ` | Tasa: Bs ${tasaFijada.toFixed(2)}` : '';
      const modoTxt = modoComp === 'apartado' ? ' | Comp: Por Apartado' : ' | Comp: General';
      const accionLog = `Registro creado (${codigo} | Lugar: ${lugar.trim()}${tasaTxt}${modoTxt}) — ${accRow.nombre}`;
      const [mov] = await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${usuarioLog}, ${facRow.nombre}, ${cliRow.nombre}, 'Operación', ${accionLog}, ${montoTotal})
        RETURNING id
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
          tipoComprobante: modoComp,
          comprobanteNombre: modoComp === 'general' ? comprobanteNombre : '',
          comprobanteUrl: modoComp === 'general' ? (comprobanteUrl || null) : null,
          segmentos
        },
        movimiento: {
          id: mov.id,
          usuario: usuarioLog,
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
        tipoComprobante,
        comprobanteNombre,
        comprobanteUrl,
        segmentos = {}
      } = body;

      if (!codigo || !fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios para editar el expediente.' });
      }

      const [expActual] = await sql`
        SELECT id, codigo, tasa_dolar::float AS tasa_dolar, COALESCE(tipo_comprobante, 'general') AS tipo_comprobante, comprobante_nombre, comprobante_url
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

      const modoComp = tipoComprobante === 'apartado' ? 'apartado' : (tipoComprobante === 'general' ? 'general' : expActual.tipo_comprobante);
      const finalCompNombre = comprobanteNombre !== undefined ? comprobanteNombre : expActual.comprobante_nombre;
      const finalCompUrl = comprobanteUrl !== undefined ? comprobanteUrl : expActual.comprobante_url;
      const tieneGeneral = Boolean(finalCompUrl && finalCompNombre);

      // Cargar comprobantes actuales de segmentos para preservarlos si no se reemplazan
      const segsPrevios = await sql`
        SELECT tipo, COALESCE(comprobante_nombre, '') AS comprobante_nombre, COALESCE(comprobante_url, '') AS comprobante_url
        FROM expediente_segmentos
        WHERE expediente_id = ${expActual.id}
      `;
      const mapPrevComp = new Map(segsPrevios.map(s => [s.tipo, { nombre: s.comprobante_nombre, url: s.comprobante_url }]));

      for (const key of SEGMENTOS_VALIDOS) {
        const seg = segmentos[key];
        if (seg && seg.activo) {
          const prevC = mapPrevComp.get(key) || { nombre: '', url: '' };
          if (seg.comprobanteNombre === undefined) seg.comprobanteNombre = prevC.nombre;
          if (seg.comprobanteUrl === undefined) seg.comprobanteUrl = prevC.url;

          const est = seg.estatus || 'Pendiente';
          if (!ESTATUS_VALIDOS.has(est)) {
            return res.status(400).json({ error: `Estatus no válido en ${key}.` });
          }
          if (est !== 'Pendiente') {
            if (modoComp === 'general' && !tieneGeneral) {
              return res.status(400).json({ error: 'Bloqueado en servidor: Adjunte el Comprobante General.' });
            }
            if (modoComp === 'apartado' && !(seg.comprobanteUrl && seg.comprobanteNombre)) {
              return res.status(400).json({ error: `Bloqueado en servidor: Adjunte el comprobante del apartado ${key}.` });
            }
          }
        }
      }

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
          tipo_comprobante = ${modoComp},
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
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, chofer, fecha_inicio, fecha_fin, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expActual.id}, 'traslado', ${t.detalle || ''}, ${t.chofer || ''}, ${t.fechaInicio || null}, ${t.fechaFin || null}, ${costo}, ${t.estatus || 'Pendiente'}, ${t.comprobanteNombre || ''}, ${t.comprobanteUrl || ''})
        `;
      }

      if (segmentos.hospedaje?.activo) {
        const h = segmentos.hospedaje;
        const costo = Number(h.costo) || 0;
        montoTotal += costo;
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, detalle, fecha_inicio, fecha_fin, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expActual.id}, 'hospedaje', ${h.detalle || ''}, ${h.fechaInicio || null}, ${h.fechaFin || null}, ${costo}, ${h.estatus || 'Pendiente'}, ${h.comprobanteNombre || ''}, ${h.comprobanteUrl || ''})
        `;
      }

      if (segmentos.viaticos?.activo) {
        const v = segmentos.viaticos;
        const costo = Number(v.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ items: Array.isArray(v.items) ? v.items : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, fecha_inicio, fecha_fin, datos_extra, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expActual.id}, 'viaticos', ${v.fechaInicio || null}, ${v.fechaFin || null}, ${extraJson}::jsonb, ${costo}, ${v.estatus || 'Pendiente'}, ${v.comprobanteNombre || ''}, ${v.comprobanteUrl || ''})
        `;
      }

      if (segmentos.alimentacion?.activo) {
        const a = segmentos.alimentacion;
        const costo = Number(a.costo) || 0;
        montoTotal += costo;
        const extraJson = JSON.stringify({ dias: Array.isArray(a.dias) ? a.dias : [] });
        await sql`
          INSERT INTO expediente_segmentos (expediente_id, tipo, datos_extra, costo, estatus, comprobante_nombre, comprobante_url)
          VALUES (${expActual.id}, 'alimentacion', ${extraJson}::jsonb, ${costo}, ${a.estatus || 'Pendiente'}, ${a.comprobanteNombre || ''}, ${a.comprobanteUrl || ''})
        `;
      }

      const accionLog = `Expediente editado (${codigo} | Lugar: ${lugar.trim()}) — ${accRow.nombre}`;
      const [mov] = await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${usuarioLog}, ${facRow.nombre}, ${cliRow.nombre}, 'Edición', ${accionLog}, ${montoTotal})
        RETURNING id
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
          tipoComprobante: modoComp,
          comprobanteNombre: finalCompNombre || '',
          comprobanteUrl: finalCompUrl || null,
          segmentos
        },
        movimiento: {
          id: mov.id,
          usuario: usuarioLog,
          fecha: formatearFechaHora(),
          facilitador: facRow.nombre,
          cliente: cliRow.nombre,
          segmento: 'Edición',
          accion: accionLog,
          monto: montoTotal
        }
      });
    }

    // ==================== ACTUALIZAR COMPROBANTE (GENERAL O POR APARTADO) O ESTATUS ====================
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
          COALESCE(e.tipo_comprobante, 'general') AS tipo_comprobante,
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

      // 1. Subir Comprobante General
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

        const accionLog = `Comprobante general adjuntado en ${exp.codigo} (${comprobanteNombre})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, 'Operación', ${accionLog}, ${total_op})
          RETURNING id
        `;

        return res.status(200).json({
          comprobanteNombre,
          comprobanteUrl,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: exp.facilitador,
            cliente: exp.cliente,
            segmento: 'Operación',
            accion: accionLog,
            monto: total_op
          }
        });
      }

      // 2. Subir Comprobante por Apartado
      if (operacion === 'comprobante_segmento') {
        const { segKey, comprobanteNombre, comprobanteUrl } = body;
        if (!SEGMENTOS_VALIDOS.has(segKey) || !comprobanteNombre || !comprobanteUrl) {
          return res.status(400).json({ error: 'Segmento o datos de comprobante incompletos.' });
        }

        const [segActual] = await sql`
          SELECT id, costo::float AS costo
          FROM expediente_segmentos
          WHERE expediente_id = ${exp.id} AND tipo = ${segKey}
          LIMIT 1
        `;

        if (!segActual) {
          return res.status(404).json({ error: `El apartado ${segKey} no está activo en ${exp.codigo}.` });
        }

        await sql`
          UPDATE expediente_segmentos
          SET comprobante_nombre = ${comprobanteNombre}, comprobante_url = ${comprobanteUrl}
          WHERE id = ${segActual.id}
        `;

        const nombreSeg = segKey.charAt(0).toUpperCase() + segKey.slice(1);
        const accionLog = `Comprobante de ${nombreSeg} adjuntado en ${exp.codigo} (${comprobanteNombre})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, ${nombreSeg}, ${accionLog}, ${segActual.costo})
          RETURNING id
        `;

        return res.status(200).json({
          segKey,
          comprobanteNombre,
          comprobanteUrl,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
            fecha: formatearFechaHora(),
            facilitador: exp.facilitador,
            cliente: exp.cliente,
            segmento: nombreSeg,
            accion: accionLog,
            monto: segActual.costo
          }
        });
      }

      // 3. Cambiar estatus de segmento
      if (operacion === 'estatus') {
        const { segKey, nuevoEstatus } = body;

        if (!SEGMENTOS_VALIDOS.has(segKey) || !ESTATUS_VALIDOS.has(nuevoEstatus)) {
          return res.status(400).json({ error: 'Segmento o estatus no válido.' });
        }

        const [segActual] = await sql`
          SELECT id, estatus, costo::float AS costo, COALESCE(comprobante_url, '') AS comprobante_url
          FROM expediente_segmentos
          WHERE expediente_id = ${exp.id} AND tipo = ${segKey}
          LIMIT 1
        `;

        if (!segActual) {
          return res.status(404).json({ error: `El apartado ${segKey} no está activo en ${exp.codigo}.` });
        }

        if (nuevoEstatus !== 'Pendiente') {
          if (exp.tipo_comprobante === 'apartado' && !segActual.comprobante_url) {
            return res.status(400).json({
              error: `Acción denegada en servidor: Suba primero el comprobante del apartado ${segKey} en ${exp.codigo}.`
            });
          }
          if (exp.tipo_comprobante !== 'apartado' && !exp.comprobante_url) {
            return res.status(400).json({
              error: `Acción denegada en servidor: Suba primero el Comprobante General de la operación ${exp.codigo}.`
            });
          }
        }

        await sql`
          UPDATE expediente_segmentos
          SET estatus = ${nuevoEstatus}
          WHERE id = ${segActual.id}
        `;

        const nombreSeg = segKey.charAt(0).toUpperCase() + segKey.slice(1);
        const accionLog = `Cambio de estatus (${exp.codigo}): ${segActual.estatus} → ${nuevoEstatus}`;

        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, ${nombreSeg}, ${accionLog}, ${segActual.costo})
          RETURNING id
        `;

        return res.status(200).json({
          segKey,
          estatus: nuevoEstatus,
          movimiento: {
            id: mov.id,
            usuario: usuarioLog,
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

    // ==================== BORRAR EXPEDIENTE O MOVIMIENTO (SOLO ADMIN) ====================
    if (req.method === 'DELETE') {
      const esAdmin = acceso.sesion.rol === 'superadmin' || acceso.sesion.rol === 'admin';
      if (!esAdmin) {
        return res.status(403).json({ error: 'Acceso denegado. Solo el administrador puede eliminar registros.' });
      }

      const urlObj = new URL(req.url, 'http://localhost');
      const body = typeof req.body === 'string' && req.body ? JSON.parse(req.body) : (req.body || {});
      const tipo = String(urlObj.searchParams.get('tipo') || body.tipo || 'expediente').trim();

      if (tipo === 'movimiento') {
        const movId = Number(urlObj.searchParams.get('id') || body.id);
        if (!movId) {
          return res.status(400).json({ error: 'Indique el ID del movimiento a eliminar.' });
        }

        const [eliminado] = await sql`
          DELETE FROM movimientos
          WHERE id = ${movId}
          RETURNING id
        `;

        if (!eliminado) {
          return res.status(404).json({ error: 'El movimiento indicado no existe.' });
        }

        return res.status(200).json({ deletedId: eliminado.id });
      }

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

      const accionLog = `Expediente eliminado por ${usuarioLog} (${exp.codigo} | Lugar: ${exp.lugar})`;
      const [mov] = await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, 'Eliminación', ${accionLog}, ${total_op})
        RETURNING id
      `;

      return res.status(200).json({
        deletedCodigo: exp.codigo,
        movimiento: {
          id: mov.id,
          usuario: usuarioLog,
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
