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

function normalizarListaSegmentos(body) {
  if (Array.isArray(body.segmentosLista) && body.segmentosLista.length > 0) {
    return body.segmentosLista
      .filter(s => s && SEGMENTOS_VALIDOS.has(s.tipo))
      .map(s => ({
        tipo: s.tipo,
        diaNumero: Math.max(1, parseInt(s.diaNumero, 10) || 1),
        detalle: s.detalle || '',
        chofer: s.chofer || '',
        fechaInicio: s.fechaInicio || null,
        fechaFin: s.fechaFin || null,
        items: Array.isArray(s.items) ? s.items : [],
        dias: Array.isArray(s.dias) ? s.dias : [],
        costo: Number(s.costo) || 0,
        estatus: s.estatus || 'Pendiente',
        comprobanteNombre: s.comprobanteNombre,
        comprobanteUrl: s.comprobanteUrl,
        esCredito: Boolean(s.esCredito),
        proveedorCreditoId: s.esCredito && s.proveedorCreditoId ? Number(s.proveedorCreditoId) : null,
        montoAbonado: Number(s.montoAbonado) || 0,
        fechaDia: s.fechaDia || '',
        facilitadorDia: s.facilitadorDia || '',
        accionDia: s.accionDia || '',
        clienteDia: s.clienteDia || '',
        lugarDia: s.lugarDia || ''
      }));
  }

  // Fallback formato legado (objeto segmentos de 1 día)
  const segs = body.segmentos || {};
  const lista = [];
  for (const tipo of ['traslado', 'hospedaje', 'viaticos', 'alimentacion']) {
    const s = segs[tipo];
    if (s && s.activo) {
      lista.push({
        tipo,
        diaNumero: 1,
        detalle: s.detalle || '',
        chofer: s.chofer || '',
        fechaInicio: s.fechaInicio || null,
        fechaFin: s.fechaFin || null,
        items: Array.isArray(s.items) ? s.items : [],
        dias: Array.isArray(s.dias) ? s.dias : [],
        costo: Number(s.costo) || 0,
        estatus: s.estatus || 'Pendiente',
        comprobanteNombre: s.comprobanteNombre,
        comprobanteUrl: s.comprobanteUrl,
        esCredito: Boolean(s.esCredito),
        proveedorCreditoId: s.esCredito && s.proveedorCreditoId ? Number(s.proveedorCreditoId) : null,
        montoAbonado: Number(s.montoAbonado) || 0,
        fechaDia: s.fechaDia || '',
        facilitadorDia: s.facilitadorDia || '',
        accionDia: s.accionDia || '',
        clienteDia: s.clienteDia || '',
        lugarDia: s.lugarDia || ''
      });
    }
  }
  return lista;
}

function construirObjetoSegmentosLegado(lista) {
  const base = {
    traslado: { activo: false, detalle: '', chofer: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null, esCredito: false, proveedorCreditoId: null, proveedorCreditoNombre: '', montoAbonado: 0 },
    hospedaje: { activo: false, detalle: '', fechaInicio: '', fechaFin: '', costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null, esCredito: false, proveedorCreditoId: null, proveedorCreditoNombre: '', montoAbonado: 0 },
    viaticos: { activo: false, fechaInicio: '', fechaFin: '', items: [], costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null, esCredito: false, proveedorCreditoId: null, proveedorCreditoNombre: '', montoAbonado: 0 },
    alimentacion: { activo: false, dias: [], costo: 0, estatus: 'Pendiente', comprobanteNombre: '', comprobanteUrl: null, esCredito: false, proveedorCreditoId: null, proveedorCreditoNombre: '', montoAbonado: 0 }
  };
  for (const s of lista) {
    if (!base[s.tipo].activo) {
      base[s.tipo] = { ...base[s.tipo], ...s, activo: true };
    }
  }
  return base;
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
            COALESCE(e.cantidad_dias, 1)::int AS cantidad_dias,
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
            s.id AS seg_id,
            s.expediente_id,
            s.tipo,
            COALESCE(s.dia_numero, 1)::int AS dia_numero,
            s.detalle,
            s.chofer,
            TO_CHAR(s.fecha_inicio, 'YYYY-MM-DD') AS fecha_inicio,
            TO_CHAR(s.fecha_fin, 'YYYY-MM-DD') AS fecha_fin,
            s.datos_extra,
            s.costo::float AS costo,
            s.estatus,
            COALESCE(s.comprobante_nombre, '') AS comprobante_nombre,
            COALESCE(s.comprobante_url, '') AS comprobante_url,
            COALESCE(s.es_credito, FALSE) AS es_credito,
            s.proveedor_credito_id,
            COALESCE(pc.nombre, '') AS proveedor_credito_nombre,
            COALESCE(s.monto_abonado, 0)::float AS monto_abonado
          FROM expediente_segmentos s
          LEFT JOIN proveedores_credito pc ON pc.id = s.proveedor_credito_id
          ORDER BY s.dia_numero ASC, s.id ASC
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

      const listaPorExp = new Map();
      rowsSeg.forEach(s => {
        if (!listaPorExp.has(s.expediente_id)) listaPorExp.set(s.expediente_id, []);
        const extra = s.datos_extra || {};
        listaPorExp.get(s.expediente_id).push({
          segId: s.seg_id,
          tipo: s.tipo,
          diaNumero: s.dia_numero || 1,
          activo: true,
          detalle: s.detalle || '',
          chofer: s.chofer || '',
          fechaInicio: s.fecha_inicio || '',
          fechaFin: s.fecha_fin || '',
          items: Array.isArray(extra.items) ? extra.items : [],
          dias: Array.isArray(extra.dias) ? extra.dias : [],
          costo: Number(s.costo) || 0,
          estatus: s.estatus,
          comprobanteNombre: s.comprobante_nombre || '',
          comprobanteUrl: s.comprobante_url || null,
          esCredito: Boolean(s.es_credito),
          proveedorCreditoId: s.proveedor_credito_id || null,
          proveedorCreditoNombre: s.proveedor_credito_nombre || '',
          montoAbonado: Number(s.monto_abonado) || 0,
          fechaDia: extra.fechaDia || '',
          facilitadorDia: extra.facilitadorDia || '',
          accionDia: extra.accionDia || '',
          clienteDia: extra.clienteDia || '',
          lugarDia: extra.lugarDia || ''
        });
      });

      const expedientes = rowsExp.map(e => {
        const segLista = listaPorExp.get(e.db_id) || [];
        return {
          db_id: e.db_id,
          id: e.codigo,
          fechaAsignacion: e.fecha_asignacion,
          cantidadDias: e.cantidad_dias || 1,
          facilitador: e.facilitador,
          telefonoFacilitador: e.telefono_facilitador || '',
          accion: e.accion,
          cliente: e.cliente,
          lugar: e.lugar,
          tasaDolar: Number(e.tasa_dolar) || 0,
          tipoComprobante: e.tipo_comprobante === 'apartado' ? 'apartado' : 'general',
          comprobanteNombre: e.comprobante_nombre || '',
          comprobanteUrl: e.comprobante_url || null,
          segmentosLista: segLista,
          segmentos: construirObjetoSegmentosLegado(segLista)
        };
      });

      return res.status(200).json({ expedientes, movimientos: rowsMov });
    }

    // ==================== REGISTRAR NUEVA OPERACIÓN ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const {
        fechaAsignacion,
        cantidadDias = 1,
        facilitador,
        accion,
        cliente,
        lugar,
        tasaDolar,
        tipoComprobante = 'general',
        comprobanteNombre = '',
        comprobanteUrl = ''
      } = body;

      const cantDias = Math.max(1, parseInt(cantidadDias, 10) || 1);
      const modoComp = tipoComprobante === 'apartado' ? 'apartado' : 'general';
      const listaSegmentos = normalizarListaSegmentos(body);

      if (!fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios de la asignación.' });
      }
      if (listaSegmentos.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un apartado logístico.' });
      }

      const [facRow] = await sql`SELECT id, nombre, telefono FROM facilitadores WHERE nombre = ${facilitador} LIMIT 1`;
      const [accRow] = await sql`SELECT id, nombre FROM acciones_formacion WHERE nombre = ${accion} LIMIT 1`;
      const [cliRow] = await sql`SELECT id, nombre FROM clientes WHERE nombre = ${cliente} LIMIT 1`;

      if (!facRow || !accRow || !cliRow) {
        return res.status(400).json({ error: 'El facilitador, cliente o acción de formación no existe en PostgreSQL.' });
      }

      const tieneGeneral = Boolean(comprobanteUrl && comprobanteNombre);
      for (const seg of listaSegmentos) {
        if (!ESTATUS_VALIDOS.has(seg.estatus)) {
          return res.status(400).json({ error: `Estatus no válido en ${seg.tipo} (Día ${seg.diaNumero}).` });
        }
        if (seg.esCredito && !seg.proveedorCreditoId) {
          return res.status(400).json({ error: `Seleccione el proveedor de crédito para ${seg.tipo} (Día ${seg.diaNumero}).` });
        }
        const tieneSeg = Boolean(seg.comprobanteUrl && seg.comprobanteNombre);
        if (seg.estatus === 'Pagado') {
          if (modoComp === 'general' && !tieneGeneral) {
            return res.status(400).json({ error: 'Bloqueado en servidor: Adjunte el Comprobante General para marcar un apartado como Pagado.' });
          }
          if (modoComp === 'apartado' && !tieneSeg) {
            return res.status(400).json({ error: `Bloqueado en servidor: Adjunte el comprobante de ${seg.tipo} (Día ${seg.diaNumero}) para marcarlo como Pagado.` });
          }
        }
      }

      const tasaFijada = await obtenerTasaParaFecha(sql, fechaAsignacion, tasaDolar);
      const [{ next_num }] = await sql`SELECT COALESCE(MAX(id), 0) + 1001 AS next_num FROM expedientes`;
      const codigo = `EXP-${next_num}`;

      const [expInsertado] = await sql`
        INSERT INTO expedientes (
          codigo, fecha_asignacion, cantidad_dias, facilitador_id, accion_id, cliente_id, lugar, tasa_dolar, tipo_comprobante, comprobante_nombre, comprobante_url
        )
        VALUES (
          ${codigo}, ${fechaAsignacion}, ${cantDias}, ${facRow.id}, ${accRow.id}, ${cliRow.id}, ${lugar.trim()},
          ${tasaFijada}, ${modoComp}, ${modoComp === 'general' ? comprobanteNombre : ''}, ${modoComp === 'general' ? (comprobanteUrl || '') : ''}
        )
        RETURNING id
      `;

      const provRows = await sql`SELECT id, nombre FROM proveedores_credito`;
      const provMap = new Map(provRows.map(p => [p.id, p.nombre]));

      let montoTotal = 0;
      const segmentosGuardados = [];

      for (const seg of listaSegmentos) {
        const costo = Number(seg.costo) || 0;
        montoTotal += costo;
        const extraObj = {
          fechaDia: seg.fechaDia || fechaAsignacion || '',
          facilitadorDia: seg.facilitadorDia || facRow.nombre || '',
          accionDia: seg.accionDia || accRow.nombre || '',
          clienteDia: seg.clienteDia || cliRow.nombre || '',
          lugarDia: seg.lugarDia || lugar.trim() || ''
        };
        if (seg.tipo === 'viaticos') extraObj.items = seg.items || [];
        if (seg.tipo === 'alimentacion') extraObj.dias = seg.dias || [];
        const extraJson = JSON.stringify(extraObj);

        const compNom = modoComp === 'apartado' ? (seg.comprobanteNombre || '') : '';
        const compUrl = modoComp === 'apartado' ? (seg.comprobanteUrl || '') : '';

        const [insSeg] = await sql`
          INSERT INTO expediente_segmentos (
            expediente_id, tipo, dia_numero, detalle, chofer, fecha_inicio, fecha_fin,
            datos_extra, costo, estatus, comprobante_nombre, comprobante_url,
            es_credito, proveedor_credito_id, monto_abonado
          )
          VALUES (
            ${expInsertado.id}, ${seg.tipo}, ${seg.diaNumero}, ${seg.detalle || ''}, ${seg.chofer || ''},
            ${seg.fechaInicio || null}, ${seg.fechaFin || null}, ${extraJson}::jsonb,
            ${costo}, ${seg.estatus || 'Pendiente'}, ${compNom}, ${compUrl},
            ${seg.esCredito}, ${seg.proveedorCreditoId}, ${seg.montoAbonado || 0}
          )
          RETURNING id
        `;

        segmentosGuardados.push({
          ...seg,
          segId: insSeg.id,
          activo: true,
          comprobanteNombre: compNom,
          comprobanteUrl: compUrl || null,
          proveedorCreditoNombre: seg.proveedorCreditoId ? (provMap.get(seg.proveedorCreditoId) || '') : ''
        });
      }

      const tasaTxt = tasaFijada > 0 ? ` | Tasa: Bs ${tasaFijada.toFixed(2)}` : '';
      const diasTxt = cantDias > 1 ? ` | ${cantDias} días` : '';
      const credCount = segmentosGuardados.filter(s => s.esCredito).length;
      const credTxt = credCount > 0 ? ` | ${credCount} a crédito` : '';
      const accionLog = `Registro creado (${codigo} | Lugar: ${lugar.trim()}${diasTxt}${tasaTxt}${credTxt}) — ${accRow.nombre}`;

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
          cantidadDias: cantDias,
          facilitador: facRow.nombre,
          telefonoFacilitador: facRow.telefono || '',
          accion: accRow.nombre,
          cliente: cliRow.nombre,
          lugar: lugar.trim(),
          tasaDolar: tasaFijada,
          tipoComprobante: modoComp,
          comprobanteNombre: modoComp === 'general' ? comprobanteNombre : '',
          comprobanteUrl: modoComp === 'general' ? (comprobanteUrl || null) : null,
          segmentosLista: segmentosGuardados,
          segmentos: construirObjetoSegmentosLegado(segmentosGuardados)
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
        cantidadDias = 1,
        facilitador,
        accion,
        cliente,
        lugar,
        tasaDolar,
        tipoComprobante,
        comprobanteNombre,
        comprobanteUrl
      } = body;

      const cantDias = Math.max(1, parseInt(cantidadDias, 10) || 1);
      const listaSegmentos = normalizarListaSegmentos(body);

      if (!codigo || !fechaAsignacion || !facilitador || !accion || !cliente || !lugar) {
        return res.status(400).json({ error: 'Complete todos los campos obligatorios para editar el expediente.' });
      }
      if (listaSegmentos.length === 0) {
        return res.status(400).json({ error: 'Seleccione al menos un apartado logístico.' });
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

      const segsPrevios = await sql`
        SELECT tipo, COALESCE(dia_numero, 1)::int AS dia_numero,
               COALESCE(comprobante_nombre, '') AS comprobante_nombre,
               COALESCE(comprobante_url, '') AS comprobante_url,
               COALESCE(monto_abonado, 0)::float AS monto_abonado
        FROM expediente_segmentos
        WHERE expediente_id = ${expActual.id}
      `;
      const mapPrev = new Map(segsPrevios.map(s => [`${s.tipo}_${s.dia_numero}`, s]));

      for (const seg of listaSegmentos) {
        const prev = mapPrev.get(`${seg.tipo}_${seg.diaNumero}`);
        if (seg.comprobanteNombre === undefined) seg.comprobanteNombre = prev ? prev.comprobante_nombre : '';
        if (seg.comprobanteUrl === undefined) seg.comprobanteUrl = prev ? prev.comprobante_url : '';
        if (!seg.montoAbonado && prev) seg.montoAbonado = Number(prev.monto_abonado) || 0;

        if (!ESTATUS_VALIDOS.has(seg.estatus)) {
          return res.status(400).json({ error: `Estatus no válido en ${seg.tipo} (Día ${seg.diaNumero}).` });
        }
        if (seg.esCredito && !seg.proveedorCreditoId) {
          return res.status(400).json({ error: `Seleccione el proveedor de crédito para ${seg.tipo} (Día ${seg.diaNumero}).` });
        }
        if (seg.estatus === 'Pagado') {
          if (modoComp === 'general' && !tieneGeneral) {
            return res.status(400).json({ error: 'Bloqueado en servidor: Adjunte el Comprobante General para marcar como Pagado.' });
          }
          if (modoComp === 'apartado' && !(seg.comprobanteUrl && seg.comprobanteNombre)) {
            return res.status(400).json({ error: `Bloqueado en servidor: Adjunte el comprobante de ${seg.tipo} (Día ${seg.diaNumero}) para marcarlo como Pagado.` });
          }
        }
      }

      const numTasa = Number(tasaDolar);
      const tasaFinal = (Number.isFinite(numTasa) && numTasa > 0) ? numTasa : Number(expActual.tasa_dolar || 0);

      await sql`
        UPDATE expedientes
        SET
          fecha_asignacion = ${fechaAsignacion},
          cantidad_dias = ${cantDias},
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

      const provRows = await sql`SELECT id, nombre FROM proveedores_credito`;
      const provMap = new Map(provRows.map(p => [p.id, p.nombre]));

      let montoTotal = 0;
      const segmentosGuardados = [];

      for (const seg of listaSegmentos) {
        const costo = Number(seg.costo) || 0;
        montoTotal += costo;
        const extraObj = {
          fechaDia: seg.fechaDia || fechaAsignacion || '',
          facilitadorDia: seg.facilitadorDia || facRow.nombre || '',
          accionDia: seg.accionDia || accRow.nombre || '',
          clienteDia: seg.clienteDia || cliRow.nombre || '',
          lugarDia: seg.lugarDia || lugar.trim() || ''
        };
        if (seg.tipo === 'viaticos') extraObj.items = seg.items || [];
        if (seg.tipo === 'alimentacion') extraObj.dias = seg.dias || [];
        const extraJson = JSON.stringify(extraObj);

        const [insSeg] = await sql`
          INSERT INTO expediente_segmentos (
            expediente_id, tipo, dia_numero, detalle, chofer, fecha_inicio, fecha_fin,
            datos_extra, costo, estatus, comprobante_nombre, comprobante_url,
            es_credito, proveedor_credito_id, monto_abonado
          )
          VALUES (
            ${expActual.id}, ${seg.tipo}, ${seg.diaNumero}, ${seg.detalle || ''}, ${seg.chofer || ''},
            ${seg.fechaInicio || null}, ${seg.fechaFin || null}, ${extraJson}::jsonb,
            ${costo}, ${seg.estatus || 'Pendiente'}, ${seg.comprobanteNombre || ''}, ${seg.comprobanteUrl || ''},
            ${seg.esCredito}, ${seg.proveedorCreditoId}, ${seg.montoAbonado || 0}
          )
          RETURNING id
        `;

        segmentosGuardados.push({
          ...seg,
          segId: insSeg.id,
          activo: true,
          comprobanteUrl: seg.comprobanteUrl || null,
          proveedorCreditoNombre: seg.proveedorCreditoId ? (provMap.get(seg.proveedorCreditoId) || '') : ''
        });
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
          cantidadDias: cantDias,
          facilitador: facRow.nombre,
          telefonoFacilitador: facRow.telefono || '',
          accion: accRow.nombre,
          cliente: cliRow.nombre,
          lugar: lugar.trim(),
          tasaDolar: tasaFinal,
          tipoComprobante: modoComp,
          comprobanteNombre: finalCompNombre || '',
          comprobanteUrl: finalCompUrl || null,
          segmentosLista: segmentosGuardados,
          segmentos: construirObjetoSegmentosLegado(segmentosGuardados)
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

      if (operacion === 'comprobante_segmento') {
        const { segId, segKey, diaNumero = 1, comprobanteNombre, comprobanteUrl } = body;
        if (!comprobanteNombre || !comprobanteUrl) {
          return res.status(400).json({ error: 'Datos de comprobante incompletos.' });
        }

        let segActual = null;
        if (segId) {
          const rows = await sql`
            SELECT id, tipo, COALESCE(dia_numero, 1)::int AS dia_numero, costo::float AS costo
            FROM expediente_segmentos
            WHERE id = ${Number(segId)} AND expediente_id = ${exp.id}
            LIMIT 1
          `;
          segActual = rows[0] || null;
        } else if (SEGMENTOS_VALIDOS.has(segKey)) {
          const rows = await sql`
            SELECT id, tipo, COALESCE(dia_numero, 1)::int AS dia_numero, costo::float AS costo
            FROM expediente_segmentos
            WHERE expediente_id = ${exp.id} AND tipo = ${segKey} AND COALESCE(dia_numero, 1) = ${Number(diaNumero) || 1}
            LIMIT 1
          `;
          segActual = rows[0] || null;
        }

        if (!segActual) {
          return res.status(404).json({ error: `El apartado solicitado no existe en ${exp.codigo}.` });
        }

        await sql`
          UPDATE expediente_segmentos
          SET comprobante_nombre = ${comprobanteNombre}, comprobante_url = ${comprobanteUrl}
          WHERE id = ${segActual.id}
        `;

        const nombreSeg = segActual.tipo.charAt(0).toUpperCase() + segActual.tipo.slice(1);
        const accionLog = `Comprobante de ${nombreSeg} (Día ${segActual.dia_numero}) adjuntado en ${exp.codigo} (${comprobanteNombre})`;
        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, ${nombreSeg}, ${accionLog}, ${segActual.costo})
          RETURNING id
        `;

        return res.status(200).json({
          segId: segActual.id,
          segKey: segActual.tipo,
          diaNumero: segActual.dia_numero,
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

      if (operacion === 'estatus') {
        const { segId, segKey, diaNumero = 1, nuevoEstatus } = body;

        if (!ESTATUS_VALIDOS.has(nuevoEstatus)) {
          return res.status(400).json({ error: 'Estatus no válido.' });
        }

        let segActual = null;
        if (segId) {
          const rows = await sql`
            SELECT id, tipo, COALESCE(dia_numero, 1)::int AS dia_numero, estatus, costo::float AS costo, COALESCE(comprobante_url, '') AS comprobante_url
            FROM expediente_segmentos
            WHERE id = ${Number(segId)} AND expediente_id = ${exp.id}
            LIMIT 1
          `;
          segActual = rows[0] || null;
        } else if (SEGMENTOS_VALIDOS.has(segKey)) {
          const rows = await sql`
            SELECT id, tipo, COALESCE(dia_numero, 1)::int AS dia_numero, estatus, costo::float AS costo, COALESCE(comprobante_url, '') AS comprobante_url
            FROM expediente_segmentos
            WHERE expediente_id = ${exp.id} AND tipo = ${segKey} AND COALESCE(dia_numero, 1) = ${Number(diaNumero) || 1}
            LIMIT 1
          `;
          segActual = rows[0] || null;
        }

        if (!segActual) {
          return res.status(404).json({ error: `El apartado solicitado no está activo en ${exp.codigo}.` });
        }

        if (nuevoEstatus === 'Pagado') {
          if (exp.tipo_comprobante === 'apartado' && !segActual.comprobante_url) {
            return res.status(400).json({
              error: `Acción denegada en servidor: Suba primero el comprobante de ${segActual.tipo} (Día ${segActual.dia_numero}) en ${exp.codigo} para marcarlo como Pagado.`
            });
          }
          if (exp.tipo_comprobante !== 'apartado' && !exp.comprobante_url) {
            return res.status(400).json({
              error: `Acción denegada en servidor: Suba primero el Comprobante General de la operación ${exp.codigo} para marcarlo como Pagado.`
            });
          }
        }

        await sql`
          UPDATE expediente_segmentos
          SET estatus = ${nuevoEstatus}
          WHERE id = ${segActual.id}
        `;

        const nombreSeg = segActual.tipo.charAt(0).toUpperCase() + segActual.tipo.slice(1);
        const accionLog = `Cambio de estatus (${exp.codigo} — Día ${segActual.dia_numero}): ${segActual.estatus} → ${nuevoEstatus}`;

        const [mov] = await sql`
          INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
          VALUES (${usuarioLog}, ${exp.facilitador}, ${exp.cliente}, ${nombreSeg}, ${accionLog}, ${segActual.costo})
          RETURNING id
        `;

        return res.status(200).json({
          segId: segActual.id,
          segKey: segActual.tipo,
          diaNumero: segActual.dia_numero,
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
