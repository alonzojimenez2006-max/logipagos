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

  const usuarioLog = acceso.sesion.username || 'Sistema';

  try {
    // ==================== CONSULTAR CUENTAS DE CRÉDITO POR PROVEEDOR ====================
    if (req.method === 'GET') {
      const [proveedores, segmentosCred, abonos] = await Promise.all([
        sql`
          SELECT id AS db_id, codigo, nombre, telefono, categoria, notas
          FROM proveedores_credito
          ORDER BY nombre ASC
        `,
        sql`
          SELECT
            s.id AS seg_id,
            s.proveedor_credito_id,
            s.tipo,
            COALESCE(s.dia_numero, 1)::int AS dia_numero,
            s.detalle,
            s.chofer,
            s.costo::float AS costo,
            COALESCE(s.monto_abonado, 0)::float AS monto_abonado,
            s.estatus,
            e.codigo AS expediente_codigo,
            TO_CHAR(e.fecha_asignacion, 'YYYY-MM-DD') AS fecha_asignacion,
            e.lugar,
            f.nombre AS facilitador,
            c.nombre AS cliente
          FROM expediente_segmentos s
          JOIN expedientes e ON e.id = s.expediente_id
          JOIN facilitadores f ON f.id = e.facilitador_id
          JOIN clientes c ON c.id = e.cliente_id
          WHERE COALESCE(s.es_credito, FALSE) = TRUE
            AND s.proveedor_credito_id IS NOT NULL
          ORDER BY e.fecha_asignacion ASC, s.dia_numero ASC, s.id ASC
        `,
        sql`
          SELECT
            id,
            proveedor_id,
            monto_usd::float AS monto_usd,
            TO_CHAR(fecha, 'YYYY-MM-DD') AS fecha,
            tipo_pago,
            COALESCE(comprobante_nombre, '') AS comprobante_nombre,
            COALESCE(comprobante_url, '') AS comprobante_url,
            COALESCE(usuario, 'Sistema') AS usuario,
            COALESCE(observacion, '') AS observacion,
            TO_CHAR(creado_en AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') AS creado_en
          FROM abonos_credito
          ORDER BY fecha DESC, id DESC
        `
      ]);

      const segsPorProv = new Map();
      segmentosCred.forEach(s => {
        if (!segsPorProv.has(s.proveedor_credito_id)) segsPorProv.set(s.proveedor_credito_id, []);
        const costo = Number(s.costo) || 0;
        const abonado = s.estatus === 'Pagado' ? costo : Math.min(costo, Number(s.monto_abonado) || 0);
        const saldo = Math.max(0, Number((costo - abonado).toFixed(2)));

        segsPorProv.get(s.proveedor_credito_id).push({
          segId: s.seg_id,
          expedienteCodigo: s.expediente_codigo,
          fechaAsignacion: s.fecha_asignacion,
          facilitador: s.facilitador,
          cliente: s.cliente,
          lugar: s.lugar,
          tipo: s.tipo,
          diaNumero: s.dia_numero || 1,
          detalle: s.detalle || '',
          chofer: s.chofer || '',
          costo,
          montoAbonado: abonado,
          saldoPendiente: saldo,
          estatus: s.estatus
        });
      });

      const abonosPorProv = new Map();
      abonos.forEach(a => {
        if (!abonosPorProv.has(a.proveedor_id)) abonosPorProv.set(a.proveedor_id, []);
        abonosPorProv.get(a.proveedor_id).push({
          id: a.id,
          montoUsd: Number(a.monto_usd) || 0,
          fecha: a.fecha,
          tipoPago: a.tipo_pago,
          comprobanteNombre: a.comprobante_nombre || '',
          comprobanteUrl: a.comprobante_url || null,
          usuario: a.usuario || 'Sistema',
          observacion: a.observacion || '',
          creadoEn: a.creado_en
        });
      });

      const cuentas = proveedores.map(p => {
        const apartados = segsPorProv.get(p.db_id) || [];
        const historialAbonos = abonosPorProv.get(p.db_id) || [];
        const deudaTotal = Number(apartados.reduce((acc, s) => acc + s.costo, 0).toFixed(2));
        const totalAbonado = Number(apartados.reduce((acc, s) => acc + s.montoAbonado, 0).toFixed(2));
        const saldoPendiente = Number(Math.max(0, deudaTotal - totalAbonado).toFixed(2));

        return {
          db_id: p.db_id,
          codigo: p.codigo,
          nombre: p.nombre,
          telefono: p.telefono,
          categoria: p.categoria || 'General',
          notas: p.notas || '',
          deudaTotal,
          totalAbonado,
          saldoPendiente,
          apartados,
          abonos: historialAbonos
        };
      });

      return res.status(200).json({ cuentas });
    }

    // ==================== REGISTRAR PAGO ÚNICO O ABONO CON DESCUENTO AUTOMÁTICO ====================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const proveedorId = Number(body.proveedorId);
      const tipoPago = body.tipoPago === 'pago_unico' ? 'pago_unico' : 'abono';
      const fecha = String(body.fecha || new Date().toISOString().split('T')[0]).trim();
      const observacion = String(body.observacion || '').trim();
      const comprobanteNombre = String(body.comprobanteNombre || '').trim();
      const comprobanteUrl = String(body.comprobanteUrl || '').trim();

      if (!proveedorId) {
        return res.status(400).json({ error: 'Indique el proveedor de crédito.' });
      }

      const [prov] = await sql`
        SELECT id, codigo, nombre
        FROM proveedores_credito
        WHERE id = ${proveedorId}
        LIMIT 1
      `;

      if (!prov) {
        return res.status(404).json({ error: 'Proveedor de crédito no encontrado.' });
      }

      // Buscar apartados con saldo pendiente del proveedor (del más antiguo al más nuevo)
      const pendientes = await sql`
        SELECT
          s.id AS seg_id,
          s.tipo,
          COALESCE(s.dia_numero, 1)::int AS dia_numero,
          s.costo::float AS costo,
          COALESCE(s.monto_abonado, 0)::float AS monto_abonado,
          s.estatus,
          COALESCE(s.comprobante_url, '') AS comprobante_url,
          e.codigo AS expediente_codigo
        FROM expediente_segmentos s
        JOIN expedientes e ON e.id = s.expediente_id
        WHERE COALESCE(s.es_credito, FALSE) = TRUE
          AND s.proveedor_credito_id = ${proveedorId}
          AND s.estatus <> 'Pagado'
        ORDER BY e.fecha_asignacion ASC, s.dia_numero ASC, s.id ASC
      `;

      const saldoTotalPendiente = Number(
        pendientes.reduce((acc, s) => acc + Math.max(0, (Number(s.costo) || 0) - (Number(s.monto_abonado) || 0)), 0).toFixed(2)
      );

      if (saldoTotalPendiente <= 0) {
        return res.status(400).json({ error: `El proveedor "${prov.nombre}" no tiene saldo pendiente por pagar.` });
      }

      let montoAplicar = tipoPago === 'pago_unico'
        ? saldoTotalPendiente
        : Number(body.montoUsd);

      if (!Number.isFinite(montoAplicar) || montoAplicar <= 0) {
        return res.status(400).json({ error: 'Ingrese un monto de abono válido mayor a 0.' });
      }

      if (montoAplicar > saldoTotalPendiente + 0.01) {
        return res.status(400).json({
          error: `El monto ($${montoAplicar.toFixed(2)}) supera el saldo pendiente de ${prov.nombre} ($${saldoTotalPendiente.toFixed(2)}).`
        });
      }

      montoAplicar = Number(Math.min(montoAplicar, saldoTotalPendiente).toFixed(2));

      // 1. Registrar el abono / pago único en abonos_credito
      const [abonoInsertado] = await sql`
        INSERT INTO abonos_credito (
          proveedor_id, monto_usd, fecha, tipo_pago, comprobante_nombre, comprobante_url, usuario, observacion
        )
        VALUES (
          ${proveedorId}, ${montoAplicar}, ${fecha}, ${tipoPago}, ${comprobanteNombre}, ${comprobanteUrl}, ${usuarioLog}, ${observacion}
        )
        RETURNING id
      `;

      // 2. Descontar automáticamente en los apartados logísticos (del más antiguo al más nuevo)
      let restante = montoAplicar;
      let apartadosSaldados = 0;
      let apartadosAbonados = 0;

      for (const seg of pendientes) {
        if (restante <= 0.004) break;
        const costo = Number(seg.costo) || 0;
        const abonadoPrev = Number(seg.monto_abonado) || 0;
        const faltaSeg = Math.max(0, Number((costo - abonadoPrev).toFixed(2)));
        if (faltaSeg <= 0) continue;

        const cuota = Number(Math.min(restante, faltaSeg).toFixed(2));
        const nuevoAbonado = Number((abonadoPrev + cuota).toFixed(2));
        const saldado = nuevoAbonado >= costo - 0.005;
        const nuevoEstatus = saldado ? 'Pagado' : 'En Proceso';
        const abonadoFinal = saldado ? costo : nuevoAbonado;

        if (comprobanteUrl && !seg.comprobante_url) {
          await sql`
            UPDATE expediente_segmentos
            SET monto_abonado = ${abonadoFinal},
                estatus = ${nuevoEstatus},
                comprobante_nombre = ${comprobanteNombre},
                comprobante_url = ${comprobanteUrl}
            WHERE id = ${seg.seg_id}
          `;
        } else {
          await sql`
            UPDATE expediente_segmentos
            SET monto_abonado = ${abonadoFinal},
                estatus = ${nuevoEstatus}
            WHERE id = ${seg.seg_id}
          `;
        }

        restante = Number(Math.max(0, restante - cuota).toFixed(2));
        if (saldado) apartadosSaldados += 1;
        else apartadosAbonados += 1;
      }

      // 3. Auditar en movimientos
      const etiquetaTipo = tipoPago === 'pago_unico' ? 'Pago único de crédito' : 'Abono a crédito';
      const detalleRes = `${apartadosSaldados} apartado(s) saldado(s)${apartadosAbonados > 0 ? `, ${apartadosAbonados} en proceso` : ''}`;
      const accionLog = `${etiquetaTipo} a ${prov.nombre} (${detalleRes})${observacion ? ` — ${observacion}` : ''}`;

      const [mov] = await sql`
        INSERT INTO movimientos (usuario, facilitador, cliente, segmento, accion, monto)
        VALUES (${usuarioLog}, ${prov.nombre}, 'Cuenta de Crédito', 'Crédito', ${accionLog}, ${montoAplicar})
        RETURNING id
      `;

      return res.status(201).json({
        abonoId: abonoInsertado.id,
        montoAplicado: montoAplicar,
        apartadosSaldados,
        apartadosAbonados,
        movimiento: {
          id: mov.id,
          usuario: usuarioLog,
          fecha: formatearFechaHora(),
          facilitador: prov.nombre,
          cliente: 'Cuenta de Crédito',
          segmento: 'Crédito',
          accion: accionLog,
          monto: montoAplicar
        }
      });
    }

    res.setHeader('Allow', ['GET', 'POST']);
    return res.status(405).json({ error: `Método ${req.method} no permitido.` });
  } catch (error) {
    console.error('Error en /api/creditos:', error);
    return res.status(500).json({ error: 'Error interno al procesar cuentas de crédito.', detalle: error.message });
  }
}
