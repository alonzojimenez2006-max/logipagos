// ============================================================================
// LogiPagos | Lógica de Interfaz Modular (Producción Completa - Fase 4)
// ============================================================================

const API_ENDPOINTS = {
  auth: '/api/auth',
  catalogos: '/api/catalogos',
  expedientes: '/api/expedientes',
  upload: '/api/upload'
};

let usuarioActual = null;

// Catálogos iniciales (se sincronizan con Neon PostgreSQL vía /api/catalogos)
let facilitadoresCatalogo = [
  { id: 'FAC-01', nombre: 'Ing. Carlos Mendoza', telefono: '0414-8421590', origen: 'El Tigre' },
  { id: 'FAC-02', nombre: 'Lcda. Mariana Rojas', telefono: '0424-9183402', origen: 'Maturín' },
  { id: 'FAC-03', nombre: 'Ing. Roberto Salazar', telefono: '0412-6507741', origen: 'Anaco' },
  { id: 'FAC-04', nombre: 'Ing. Patricia Gómez', telefono: '0416-7832194', origen: 'Puerto Ordaz' }
];

let clientesCatalogo = [
  { id: 'CLI-01', nombre: 'Weatherford', zona: 'Anaco / El Tigre' },
  { id: 'CLI-02', nombre: 'ENI', zona: 'San José de Guanipa' },
  { id: 'CLI-03', nombre: 'Cecainca', zona: 'El Tigre' },
  { id: 'CLI-04', nombre: 'Ingonca', zona: 'Puerto Ordaz / Maturín' }
];

let accionesCatalogo = [
  { id: 'ACC-01', nombre: 'Certificación en Seguridad de Taladros', duracion: '24 horas' },
  { id: 'ACC-02', nombre: 'Liderazgo y Supervisión de Cuadrillas', duracion: '16 horas' },
  { id: 'ACC-03', nombre: 'Permisos de Trabajo y Análisis de Riesgos (ART)', duracion: '16 horas' },
  { id: 'ACC-04', nombre: 'Operaciones Seguras con Montacargas', duracion: '20 horas' }
];

// Expedientes iniciales (se sincronizan con Neon PostgreSQL vía /api/expedientes)
let expedientes = [
  {
    id: 'EXP-1001',
    fechaAsignacion: '2026-11-22',
    facilitador: 'Ing. Carlos Mendoza',
    telefonoFacilitador: '0414-8421590',
    accion: 'Certificación en Seguridad de Taladros',
    cliente: 'Weatherford',
    lugar: 'Anaco, Anzoátegui',
    comprobanteNombre: 'soporte_operacion_EXP1001.pdf',
    comprobanteUrl: null,
    segmentos: {
      traslado: {
        activo: true,
        detalle: 'El Tigre → Anaco',
        chofer: 'Sr. José Gregorio Pérez',
        fechaInicio: '2026-11-22',
        fechaFin: '2026-11-24',
        costo: 85.00,
        estatus: 'Pagado'
      },
      hospedaje: {
        activo: true,
        detalle: 'Hotel Punta Palma',
        fechaInicio: '2026-11-22',
        fechaFin: '2026-11-24',
        costo: 160.00,
        estatus: 'En Proceso'
      },
      viaticos: {
        activo: true,
        fechaInicio: '2026-11-22',
        fechaFin: '2026-11-24',
        items: [
          { concepto: 'Peajes y estacionamiento', costo: 15.00 },
          { concepto: 'Material impreso de campo', costo: 25.00 }
        ],
        costo: 40.00,
        estatus: 'Pendiente'
      },
      alimentacion: {
        activo: true,
        dias: [
          { fecha: '2026-11-22', desayuno: 10.00, almuerzo: 18.00, cena: 14.00 },
          { fecha: '2026-11-23', desayuno: 10.00, almuerzo: 18.00, cena: 14.00 },
          { fecha: '2026-11-24', desayuno: 10.00, almuerzo: 0.00, cena: 0.00 }
        ],
        costo: 94.00,
        estatus: 'Pendiente'
      }
    }
  },
  {
    id: 'EXP-1002',
    fechaAsignacion: '2026-11-23',
    facilitador: 'Lcda. Mariana Rojas',
    telefonoFacilitador: '0424-9183402',
    accion: 'Liderazgo y Supervisión de Cuadrillas',
    cliente: 'ENI',
    lugar: 'Macolla 7, San José de Guanipa',
    comprobanteNombre: '',
    comprobanteUrl: null,
    segmentos: {
      traslado: {
        activo: true,
        detalle: 'Maturín → San José de Guanipa',
        chofer: 'Sr. Rafael Antonio Díaz',
        fechaInicio: '2026-11-23',
        fechaFin: '2026-11-23',
        costo: 110.00,
        estatus: 'Pendiente'
      },
      hospedaje: {
        activo: false,
        detalle: '',
        fechaInicio: '',
        fechaFin: '',
        costo: 0,
        estatus: 'Pendiente'
      },
      viaticos: {
        activo: true,
        fechaInicio: '2026-11-23',
        fechaFin: '2026-11-23',
        items: [{ concepto: 'Bono traslado interno', costo: 30.00 }],
        costo: 30.00,
        estatus: 'Pendiente'
      },
      alimentacion: {
        activo: true,
        dias: [
          { fecha: '2026-11-23', desayuno: 12.00, almuerzo: 22.00, cena: 0.00 }
        ],
        costo: 34.00,
        estatus: 'Pendiente'
      }
    }
  }
];

let movimientos = [
  { fecha: '2026-11-22 09:15', facilitador: 'Ing. Carlos Mendoza', cliente: 'Weatherford', segmento: 'Operación', accion: 'Creación de expediente EXP-1001 (Lugar: Anaco, Anzoátegui)', monto: 379.00 },
  { fecha: '2026-11-22 10:05', facilitador: 'Ing. Carlos Mendoza', cliente: 'Weatherford', segmento: 'Operación', accion: 'Comprobante único adjuntado (soporte_operacion_EXP1001.pdf)', monto: 379.00 },
  { fecha: '2026-11-22 11:40', facilitador: 'Ing. Carlos Mendoza', cliente: 'Weatherford', segmento: 'Traslado', accion: 'Cambio de estatus: Pendiente → Pagado', monto: 85.00 },
  { fecha: '2026-11-23 14:30', facilitador: 'Lcda. Mariana Rojas', cliente: 'ENI', segmento: 'Operación', accion: 'Creación de expediente EXP-1002 (Lugar: Macolla 7, San José de Guanipa)', monto: 174.00 }
];

let ultimosExpedientesFiltrados = [];
let expedientesDeseleccionados = new Set();
let chartSegmentosInstance = null;
let chartProporcionInstance = null;

// ==================== AUTENTICACIÓN Y SEGURIDAD ====================
async function verificarAutenticacion() {
  try {
    const res = await fetch(API_ENDPOINTS.auth);
    if (res.status === 503) {
      window.location.href = '/login.html?apagado=1';
      return false;
    }
    if (res.status === 401) {
      window.location.href = '/login.html';
      return false;
    }
    if (res.ok) {
      const data = await res.json();
      usuarioActual = data.user || null;
      if (usuarioActual && (usuarioActual.rol === 'superadmin' || usuarioActual.rol === 'admin')) {
        const navAdmin = document.getElementById('nav-admin');
        if (navAdmin) navAdmin.classList.remove('hidden');
      }
    }
  } catch (_) {
    // Permite vista previa local si se abre sin servidor antes de desplegar
    const navAdmin = document.getElementById('nav-admin');
    if (navAdmin) navAdmin.classList.remove('hidden');
  }
  return true;
}

async function cerrarSesion() {
  try {
    await fetch(API_ENDPOINTS.auth, { method: 'DELETE' });
  } catch (_) {}
  window.location.href = '/login.html';
}

function manejarRespuestaSeguridad(res) {
  if (res.status === 503) {
    window.location.href = '/login.html?apagado=1';
    return true;
  }
  if (res.status === 401) {
    window.location.href = '/login.html';
    return true;
  }
  return false;
}

// ==================== INICIALIZACIÓN Y SINCRONIZACIÓN ====================
window.addEventListener('DOMContentLoaded', async () => {
  const autorizado = await verificarAutenticacion();
  if (!autorizado) return;

  inicializarFechasPorDefecto();
  inicializarControlesPeriodo();
  await sincronizarDesdeServidor();
  sincronizarSelectoresCatalogos();
  renderCatalogos();
  agregarFilaViatico('Peajes / Movilidad local', '');
  agregarFilaAlimentacion();
  renderDashboard();
  renderControlFacilitadores();
  renderMovimientos();
});

async function sincronizarDesdeServidor() {
  try {
    const resCat = await fetch(API_ENDPOINTS.catalogos);
    if (manejarRespuestaSeguridad(resCat)) return;
    if (resCat.ok) {
      const dataCat = await resCat.json();
      if (Array.isArray(dataCat.facilitadores)) facilitadoresCatalogo = dataCat.facilitadores;
      if (Array.isArray(dataCat.clientes)) clientesCatalogo = dataCat.clientes;
      if (Array.isArray(dataCat.acciones)) accionesCatalogo = dataCat.acciones;
    }
  } catch (_) {
    // Respaldo local automático en entorno sin servidor
  }

  try {
    const resExp = await fetch(API_ENDPOINTS.expedientes);
    if (manejarRespuestaSeguridad(resExp)) return;
    if (resExp.ok) {
      const dataExp = await resExp.json();
      if (Array.isArray(dataExp.expedientes)) expedientes = dataExp.expedientes;
      if (Array.isArray(dataExp.movimientos)) movimientos = dataExp.movimientos;
      actualizarOpcionesAnio();
    }
  } catch (_) {
    // Respaldo local automático en entorno sin servidor
  }
}

function inicializarFechasPorDefecto() {
  const hoy = new Date().toISOString().split('T')[0];
  [
    'reg-fecha',
    'traslado-fecha-salida', 'traslado-fecha-llegada',
    'hospedaje-fecha-ingreso', 'hospedaje-fecha-egreso',
    'viaticos-fecha-inicio', 'viaticos-fecha-fin'
  ].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = hoy;
  });
}

function obtenerSemanaISOActual(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function obtenerRangoSemanaISO(weekStr) {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekStr || '');
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const week = parseInt(match[2], 10);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dayOfWeek = jan4.getUTCDay() || 7;
  const mondayWeek1 = new Date(jan4);
  mondayWeek1.setUTCDate(jan4.getUTCDate() - dayOfWeek + 1);
  const start = new Date(mondayWeek1);
  start.setUTCDate(mondayWeek1.getUTCDate() + (week - 1) * 7);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return {
    inicio: start.toISOString().split('T')[0],
    fin: end.toISOString().split('T')[0]
  };
}

function inicializarControlesPeriodo() {
  const ahora = new Date();
  const hoy = ahora.toISOString().split('T')[0];
  document.getElementById('filtro-valor-dia').value = hoy;
  document.getElementById('filtro-valor-semana').value = obtenerSemanaISOActual(ahora);
  document.getElementById('filtro-valor-mes').value = hoy.slice(0, 7);
  actualizarOpcionesAnio(ahora.getFullYear());
}

function actualizarOpcionesAnio(anioSeleccionado) {
  const selAnio = document.getElementById('filtro-valor-anio');
  if (!selAnio) return;
  const actual = new Date().getFullYear();
  const aniosSet = new Set([actual - 1, actual, actual + 1]);
  expedientes.forEach(exp => {
    if (exp.fechaAsignacion) aniosSet.add(parseInt(exp.fechaAsignacion.slice(0, 4), 10));
  });
  const anios = Array.from(aniosSet).sort((a, b) => b - a);
  const prev = anioSeleccionado || parseInt(selAnio.value, 10) || actual;
  selAnio.innerHTML = anios.map(y => `<option value="${y}" ${y === prev ? 'selected' : ''}>Año ${y}</option>`).join('');
}

function cambiarTipoPeriodo() {
  const tipo = document.getElementById('filtro-tipo-periodo').value;
  const label = document.getElementById('label-valor-periodo');
  const wrapTodos = document.getElementById('wrap-periodo-todos');
  const inpDia = document.getElementById('filtro-valor-dia');
  const inpSem = document.getElementById('filtro-valor-semana');
  const inpMes = document.getElementById('filtro-valor-mes');
  const selAnio = document.getElementById('filtro-valor-anio');

  [wrapTodos, inpDia, inpSem, inpMes, selAnio].forEach(el => el.classList.add('hidden'));

  if (tipo === 'DIA') {
    label.textContent = 'Seleccionar Día';
    inpDia.classList.remove('hidden');
  } else if (tipo === 'SEMANA') {
    label.textContent = 'Seleccionar Semana';
    inpSem.classList.remove('hidden');
  } else if (tipo === 'MES') {
    label.textContent = 'Seleccionar Mes';
    inpMes.classList.remove('hidden');
  } else if (tipo === 'ANIO') {
    label.textContent = 'Seleccionar Año';
    actualizarOpcionesAnio();
    selAnio.classList.remove('hidden');
  } else {
    label.textContent = 'Período Activo';
    wrapTodos.classList.remove('hidden');
  }

  renderControlFacilitadores();
}

function obtenerPeriodoSeleccionado() {
  const tipo = document.getElementById('filtro-tipo-periodo').value;
  if (tipo === 'DIA') {
    const val = document.getElementById('filtro-valor-dia').value;
    if (!val) return null;
    return { tipo: 'DIA', inicio: val, fin: val, etiqueta: `Día: ${val}`, slug: `Dia_${val}` };
  }
  if (tipo === 'SEMANA') {
    const val = document.getElementById('filtro-valor-semana').value;
    const rango = obtenerRangoSemanaISO(val);
    if (!rango) return null;
    return { tipo: 'SEMANA', inicio: rango.inicio, fin: rango.fin, etiqueta: `Semana ${val} (${rango.inicio} al ${rango.fin})`, slug: `Semana_${val}` };
  }
  if (tipo === 'MES') {
    const val = document.getElementById('filtro-valor-mes').value;
    if (!val) return null;
    const [y, m] = val.split('-').map(Number);
    const ultimoDia = new Date(Date.UTC(y, m, 0)).toISOString().split('T')[0];
    return { tipo: 'MES', inicio: `${val}-01`, fin: ultimoDia, etiqueta: `Mes: ${val} (${val}-01 al ${ultimoDia})`, slug: `Mes_${val}` };
  }
  if (tipo === 'ANIO') {
    const val = document.getElementById('filtro-valor-anio').value;
    if (!val) return null;
    return { tipo: 'ANIO', inicio: `${val}-01-01`, fin: `${val}-12-31`, etiqueta: `Año ${val} (${val}-01-01 al ${val}-12-31)`, slug: `Anio_${val}` };
  }
  return { tipo: 'TODOS', inicio: null, fin: null, etiqueta: 'Todo el historial', slug: 'Historico_Completo' };
}

function sincronizarSelectoresCatalogos() {
  const selRegFac = document.getElementById('reg-facilitador');
  const selFilFac = document.getElementById('filtro-facilitador');
  const prevFilFac = selFilFac.value;

  selRegFac.innerHTML = '<option value="">Seleccione...</option>';
  selFilFac.innerHTML = '<option value="TODOS">Todos los facilitadores</option>';
  facilitadoresCatalogo.forEach(f => {
    selRegFac.innerHTML += `<option value="${f.nombre}" data-db-id="${f.db_id || ''}" data-tel="${f.telefono}" data-origen="${f.origen}">${f.nombre} (${f.origen})</option>`;
    selFilFac.innerHTML += `<option value="${f.nombre}">${f.nombre}</option>`;
  });
  if (prevFilFac) selFilFac.value = prevFilFac;

  const selRegCli = document.getElementById('reg-cliente');
  const selFilCli = document.getElementById('filtro-cliente');
  const prevFilCli = selFilCli.value;

  selRegCli.innerHTML = '<option value="">Seleccione...</option>';
  selFilCli.innerHTML = '<option value="TODOS">Todos los clientes</option>';
  clientesCatalogo.forEach(c => {
    selRegCli.innerHTML += `<option value="${c.nombre}" data-db-id="${c.db_id || ''}">${c.nombre} — ${c.zona}</option>`;
    selFilCli.innerHTML += `<option value="${c.nombre}">${c.nombre}</option>`;
  });
  if (prevFilCli) selFilCli.value = prevFilCli;

  const selAcc = document.getElementById('reg-accion');
  selAcc.innerHTML = '<option value="">Seleccione...</option>';
  accionesCatalogo.forEach(a => {
    selAcc.innerHTML += `<option value="${a.nombre}" data-db-id="${a.db_id || ''}">${a.nombre} (${a.duracion})</option>`;
  });
}

function mostrarTelefonoFacilitador() {
  const sel = document.getElementById('reg-facilitador');
  const telEl = document.getElementById('reg-facilitador-tel');
  const option = sel.options[sel.selectedIndex];
  const tel = option ? option.getAttribute('data-tel') : '';
  const origen = option ? option.getAttribute('data-origen') : '';
  if (tel || origen) {
    telEl.textContent = `Tel: ${tel} • Origen: ${origen}`;
    telEl.classList.remove('hidden');
    const inputOrigen = document.getElementById('traslado-origen');
    if (inputOrigen && !inputOrigen.value.trim() && origen) {
      inputOrigen.value = origen;
    }
  } else {
    telEl.classList.add('hidden');
  }
}

function showToast(msg, tipo = 'info') {
  const toast = document.getElementById('toast');
  const icon = document.getElementById('toast-icon');
  document.getElementById('toast-msg').textContent = msg;
  icon.className = `w-2.5 h-2.5 rounded-full shrink-0 ${tipo === 'error' ? 'bg-amber-400' : 'bg-yellow-400'}`;
  toast.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toast.classList.add('hidden'), 4200);
}

function switchTab(tab) {
  ['dashboard', 'registro', 'control', 'catalogos', 'movimientos'].forEach(t => {
    document.getElementById(`view-${t}`).classList.add('hidden');
    const btn = document.getElementById(`nav-${t}`);
    btn.classList.remove('tab-active');
    btn.classList.add('tab-inactive');
  });
  document.getElementById(`view-${tab}`).classList.remove('hidden');
  const activeBtn = document.getElementById(`nav-${tab}`);
  activeBtn.classList.remove('tab-inactive');
  activeBtn.classList.add('tab-active');

  if (tab === 'dashboard') renderDashboard();
  if (tab === 'control') renderControlFacilitadores();
  if (tab === 'catalogos') renderCatalogos();
  if (tab === 'movimientos') renderMovimientos();
}

// ==================== CATÁLOGOS (PERSISTENCIA API + RESPALDO LOCAL) ====================
async function guardarEnCatalogoAPI(payload, onLocalFallback) {
  try {
    const res = await fetch(API_ENDPOINTS.catalogos, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (manejarRespuestaSeguridad(res)) return null;

    if (res.ok) {
      return { modo: 'api', data: await res.json() };
    }

    if (res.status === 400) {
      const errData = await res.json();
      throw new Error(errData.error || 'Datos inválidos.');
    }
  } catch (err) {
    if (err.message && err.message !== 'Failed to fetch' && !err.message.includes('NetworkError')) {
      throw err;
    }
  }

  return { modo: 'local', data: onLocalFallback() };
}

async function registrarFacilitador(e) {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  const nombre = document.getElementById('cat-fac-nombre').value.trim();
  const telefono = document.getElementById('cat-fac-tel').value.trim();
  const origen = document.getElementById('cat-fac-origen').value.trim();

  try {
    const resultado = await guardarEnCatalogoAPI(
      { tipo: 'facilitador', nombre, telefono, origen },
      () => ({
        item: { id: `FAC-${String(facilitadoresCatalogo.length + 1).padStart(2, '0')}`, nombre, telefono, origen },
        movimiento: {
          fecha: obtenerFechaHoraActual(),
          facilitador: nombre,
          cliente: 'Catálogo Maestro',
          segmento: 'Facilitadores',
          accion: `Facilitador registrado (Tel: ${telefono} — Origen: ${origen})`,
          monto: 0
        }
      })
    );
    if (!resultado) return;

    facilitadoresCatalogo.push(resultado.data.item);
    movimientos.unshift(resultado.data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(
      resultado.modo === 'api'
        ? `Facilitador "${nombre}" guardado en PostgreSQL.`
        : `Facilitador "${nombre}" registrado en memoria local.`
    );
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function registrarCliente(e) {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  const nombre = document.getElementById('cat-cli-nombre').value.trim();
  const zona = document.getElementById('cat-cli-zona').value.trim();

  try {
    const resultado = await guardarEnCatalogoAPI(
      { tipo: 'cliente', nombre, zona },
      () => ({
        item: { id: `CLI-${String(clientesCatalogo.length + 1).padStart(2, '0')}`, nombre, zona },
        movimiento: {
          fecha: obtenerFechaHoraActual(),
          facilitador: 'Sistema',
          cliente: nombre,
          segmento: 'Clientes',
          accion: `Cliente registrado (${zona})`,
          monto: 0
        }
      })
    );
    if (!resultado) return;

    clientesCatalogo.push(resultado.data.item);
    movimientos.unshift(resultado.data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(
      resultado.modo === 'api'
        ? `Cliente "${nombre}" guardado en PostgreSQL.`
        : `Cliente "${nombre}" registrado en memoria local.`
    );
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function registrarAccionFormacion(e) {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  const nombre = document.getElementById('cat-acc-nombre').value.trim();
  const duracion = document.getElementById('cat-acc-duracion').value.trim();

  try {
    const resultado = await guardarEnCatalogoAPI(
      { tipo: 'accion', nombre, duracion },
      () => ({
        item: { id: `ACC-${String(accionesCatalogo.length + 1).padStart(2, '0')}`, nombre, duracion },
        movimiento: {
          fecha: obtenerFechaHoraActual(),
          facilitador: 'Sistema',
          cliente: 'Catálogo Maestro',
          segmento: 'Formación',
          accion: `Acción registrada: ${nombre} (${duracion})`,
          monto: 0
        }
      })
    );
    if (!resultado) return;

    accionesCatalogo.push(resultado.data.item);
    movimientos.unshift(resultado.data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(
      resultado.modo === 'api'
        ? `Formación "${nombre}" guardada en PostgreSQL.`
        : `Formación "${nombre}" registrada en memoria local.`
    );
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

function renderCatalogos() {
  document.getElementById('lista-cat-facilitadores').innerHTML = facilitadoresCatalogo.map(f => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${f.nombre}</p>
        <p class="text-xs text-blue-200">Origen: ${f.origen}</p>
      </div>
      <span class="text-xs font-semibold px-2.5 py-1 rounded-md bg-yellow-400/15 text-yellow-300 border border-yellow-400/30 whitespace-nowrap">${f.telefono}</span>
    </div>
  `).join('');

  document.getElementById('lista-cat-clientes').innerHTML = clientesCatalogo.map(c => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${c.nombre}</p>
        <p class="text-xs text-blue-200">${c.zona}</p>
      </div>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${c.id}</span>
    </div>
  `).join('');

  document.getElementById('lista-cat-acciones').innerHTML = accionesCatalogo.map(a => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${a.nombre}</p>
        <p class="text-xs text-blue-200">Duración: ${a.duracion}</p>
      </div>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${a.id}</span>
    </div>
  `).join('');
}

// ==================== SUBIDA DE COMPROBANTE ÚNICO A VERCEL BLOB ====================
async function subirArchivoComprobante(file) {
  try {
    const res = await fetch(`${API_ENDPOINTS.upload}?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file
    });

    if (manejarRespuestaSeguridad(res)) {
      throw new Error('Redirigiendo por sesión o estado del sistema.');
    }

    if (res.ok) {
      const data = await res.json();
      return {
        modo: 'api',
        comprobanteNombre: data.comprobanteNombre,
        comprobanteUrl: data.comprobanteUrl
      };
    }

    if (res.status === 400 || res.status === 413) {
      const errData = await res.json();
      throw new Error(errData.error || 'El archivo de comprobante no es válido.');
    }
  } catch (err) {
    if (err.message && err.message !== 'Failed to fetch' && !err.message.includes('NetworkError')) {
      throw err;
    }
  }

  return {
    modo: 'local',
    comprobanteNombre: file.name,
    comprobanteUrl: URL.createObjectURL(file)
  };
}

// ==================== REGISTRO Y COMPROBANTE ÚNICO ====================
function toggleSegmentCard(seg) {
  const checked = document.getElementById(`chk-${seg}`).checked;
  document.getElementById(`card-${seg}`).style.display = checked ? 'block' : 'none';
  actualizarTotalFormulario();
}

function validarArchivoOperacion() {
  const fileInput = document.getElementById('reg-comprobante-file');
  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');

  if (fileInput.files && fileInput.files.length > 0) {
    estadoEl.textContent = `Soporte adjunto: "${fileInput.files[0].name}" — Estatus desbloqueados en todos los apartados.`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium mt-0.5';
    btnQuitar.classList.remove('hidden');
    showToast(`Comprobante único "${fileInput.files[0].name}" adjuntado. Ya puede asignar estatus.`);
  } else {
    quitarArchivoOperacion();
  }
}

function quitarArchivoOperacion() {
  const fileInput = document.getElementById('reg-comprobante-file');
  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');
  fileInput.value = '';
  estadoEl.textContent = 'Sin comprobante adjunto — Todos los apartados permanecerán en "Pendiente".';
  estadoEl.className = 'text-[11px] text-amber-300 mt-0.5';
  btnQuitar.classList.add('hidden');

  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
    const sel = document.getElementById(`${seg}-estatus`);
    if (sel) sel.value = 'Pendiente';
  });
}

function validarCambioEstatusForm(seg) {
  const fileInput = document.getElementById('reg-comprobante-file');
  const select = document.getElementById(`${seg}-estatus`);
  if (select.value !== 'Pendiente' && (!fileInput.files || fileInput.files.length === 0)) {
    select.value = 'Pendiente';
    showToast('Bloqueado: Adjunte primero el Comprobante Único de la operación en Datos de la Asignación.', 'error');
  }
}

function agregarFilaViatico(concepto = '', costo = '') {
  const lista = document.getElementById('viaticos-lista');
  const row = document.createElement('div');
  row.className = 'flex items-center gap-2 viatico-row';
  row.innerHTML = `
    <input type="text" placeholder="Concepto (ej. Peaje, Taxi, Material)" value="${concepto}" class="v-concepto flex-1 rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-yellow-400">
    <input type="number" step="0.01" min="0" placeholder="0.00" value="${costo}" oninput="actualizarTotalFormulario()" class="v-costo w-24 rounded-lg border border-[#234580] bg-[#0b172a] text-yellow-300 placeholder-blue-300/40 px-2.5 py-1.5 text-xs text-right font-bold focus:outline-none focus:ring-2 focus:ring-yellow-400">
    <button type="button" onclick="this.parentElement.remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1.5 py-1 text-xs font-bold" title="Eliminar fila">✕</button>
  `;
  lista.appendChild(row);
}

function sumarUnDiaISO(fechaStr) {
  const d = new Date(`${fechaStr}T00:00:00Z`);
  if (isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().split('T')[0];
}

function agregarFilaAlimentacion(fecha = '', des = '', alm = '', cen = '') {
  const lista = document.getElementById('alimentacion-dias-lista');
  let fechaSugerida = fecha;
  if (!fechaSugerida) {
    const prevFechas = lista.querySelectorAll('.alim-fecha');
    if (prevFechas.length > 0 && prevFechas[prevFechas.length - 1].value) {
      fechaSugerida = sumarUnDiaISO(prevFechas[prevFechas.length - 1].value);
    } else {
      fechaSugerida = document.getElementById('reg-fecha')?.value || new Date().toISOString().split('T')[0];
    }
  }

  const row = document.createElement('div');
  row.className = 'grid grid-cols-12 gap-1.5 items-center bg-[#0b172a]/70 p-2 rounded-lg border border-[#1e3a6e] alim-day-row';
  row.innerHTML = `
    <div class="col-span-12 sm:col-span-4">
      <input type="date" value="${fechaSugerida}" class="alim-fecha w-full rounded border border-[#234580] bg-[#0b172a] text-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-400">
    </div>
    <div class="col-span-3 sm:col-span-2">
      <input type="number" step="0.01" min="0" placeholder="Des." title="Desayuno ($)" value="${des}" oninput="actualizarTotalFormulario()" class="alim-des w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
    </div>
    <div class="col-span-3 sm:col-span-2">
      <input type="number" step="0.01" min="0" placeholder="Alm." title="Almuerzo ($)" value="${alm}" oninput="actualizarTotalFormulario()" class="alim-alm w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
    </div>
    <div class="col-span-3 sm:col-span-2">
      <input type="number" step="0.01" min="0" placeholder="Cen." title="Cena ($)" value="${cen}" oninput="actualizarTotalFormulario()" class="alim-cen w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
    </div>
    <div class="col-span-3 sm:col-span-2 flex items-center justify-end gap-1">
      <span class="alim-row-total text-[11px] font-bold text-yellow-300">$0.00</span>
      <button type="button" onclick="this.closest('.alim-day-row').remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1 text-xs font-bold" title="Eliminar día">✕</button>
    </div>
  `;
  lista.appendChild(row);
  actualizarTotalFormulario();
}

function actualizarTotalFormulario() {
  let total = 0;
  if (document.getElementById('chk-traslado').checked) {
    total += parseFloat(document.getElementById('traslado-costo').value) || 0;
  }
  if (document.getElementById('chk-hospedaje').checked) {
    total += parseFloat(document.getElementById('hospedaje-costo').value) || 0;
  }
  if (document.getElementById('chk-viaticos').checked) {
    let subV = 0;
    document.querySelectorAll('.v-costo').forEach(inp => subV += parseFloat(inp.value) || 0);
    document.getElementById('viaticos-subtotal').textContent = `$${subV.toFixed(2)}`;
    total += subV;
  }
  if (document.getElementById('chk-alimentacion').checked) {
    let subA = 0;
    document.querySelectorAll('.alim-day-row').forEach(row => {
      const d = parseFloat(row.querySelector('.alim-des').value) || 0;
      const a = parseFloat(row.querySelector('.alim-alm').value) || 0;
      const c = parseFloat(row.querySelector('.alim-cen').value) || 0;
      const rowSum = d + a + c;
      row.querySelector('.alim-row-total').textContent = `$${rowSum.toFixed(2)}`;
      subA += rowSum;
    });
    document.getElementById('alim-subtotal').textContent = `$${subA.toFixed(2)}`;
    total += subA;
  }
  document.getElementById('form-total-general').textContent = `$${total.toFixed(2)}`;
}

function obtenerFechaHoraActual() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

async function guardarRegistro(e) {
  e.preventDefault();
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const textoBtn = submitBtn.textContent;

  const fechaAsignacion = document.getElementById('reg-fecha').value;
  const facilitador = document.getElementById('reg-facilitador').value;
  const facObj = facilitadoresCatalogo.find(f => f.nombre === facilitador);
  const telefonoFacilitador = facObj ? facObj.telefono : '';
  const accion = document.getElementById('reg-accion').value;
  const cliente = document.getElementById('reg-cliente').value;
  const lugar = document.getElementById('reg-lugar').value.trim();

  const actT = document.getElementById('chk-traslado').checked;
  const actH = document.getElementById('chk-hospedaje').checked;
  const actV = document.getElementById('chk-viaticos').checked;
  const actA = document.getElementById('chk-alimentacion').checked;

  if (!actT && !actH && !actV && !actA) {
    showToast('Seleccione al menos un apartado logístico.', 'error');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Guardando operación...';

  try {
    const compInp = document.getElementById('reg-comprobante-file');
    let compInfo = { comprobanteNombre: '', comprobanteUrl: null };
    if (compInp.files && compInp.files[0]) {
      compInfo = await subirArchivoComprobante(compInp.files[0]);
    }

    const vItems = [];
    let vTotal = 0;
    if (actV) {
      document.querySelectorAll('.viatico-row').forEach(row => {
        const con = row.querySelector('.v-concepto').value.trim() || 'Viático general';
        const cos = parseFloat(row.querySelector('.v-costo').value) || 0;
        if (cos > 0) { vItems.push({ concepto: con, costo: cos }); vTotal += cos; }
      });
    }

    const alimDias = [];
    let alimTotal = 0;
    if (actA) {
      document.querySelectorAll('.alim-day-row').forEach(row => {
        const f = row.querySelector('.alim-fecha').value || fechaAsignacion;
        const d = parseFloat(row.querySelector('.alim-des').value) || 0;
        const a = parseFloat(row.querySelector('.alim-alm').value) || 0;
        const c = parseFloat(row.querySelector('.alim-cen').value) || 0;
        const sumaDia = d + a + c;
        if (sumaDia > 0 || alimDias.length === 0) {
          alimDias.push({ fecha: f, desayuno: d, almuerzo: a, cena: c });
          alimTotal += sumaDia;
        }
      });
    }

    const segmentosPayload = {
      traslado: {
        activo: actT,
        detalle: `${document.getElementById('traslado-origen').value || 'Origen'} → ${document.getElementById('traslado-destino').value || 'Destino'}`,
        chofer: document.getElementById('traslado-chofer').value.trim() || 'No especificado',
        fechaInicio: document.getElementById('traslado-fecha-salida').value,
        fechaFin: document.getElementById('traslado-fecha-llegada').value,
        costo: actT ? (parseFloat(document.getElementById('traslado-costo').value) || 0) : 0,
        estatus: actT ? document.getElementById('traslado-estatus').value : 'Pendiente'
      },
      hospedaje: {
        activo: actH,
        detalle: document.getElementById('hospedaje-lugar').value || 'Hospedaje asignado',
        fechaInicio: document.getElementById('hospedaje-fecha-ingreso').value,
        fechaFin: document.getElementById('hospedaje-fecha-egreso').value,
        costo: actH ? (parseFloat(document.getElementById('hospedaje-costo').value) || 0) : 0,
        estatus: actH ? document.getElementById('hospedaje-estatus').value : 'Pendiente'
      },
      viaticos: {
        activo: actV,
        fechaInicio: document.getElementById('viaticos-fecha-inicio').value,
        fechaFin: document.getElementById('viaticos-fecha-fin').value,
        items: vItems,
        costo: actV ? vTotal : 0,
        estatus: actV ? document.getElementById('viaticos-estatus').value : 'Pendiente'
      },
      alimentacion: {
        activo: actA,
        dias: alimDias,
        costo: actA ? alimTotal : 0,
        estatus: actA ? document.getElementById('alimentacion-estatus').value : 'Pendiente'
      }
    };

    let nuevoExp = null;
    let nuevoMov = null;
    let guardadoEnNube = false;

    try {
      const res = await fetch(API_ENDPOINTS.expedientes, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fechaAsignacion,
          facilitador,
          accion,
          cliente,
          lugar,
          comprobanteNombre: compInfo.comprobanteNombre,
          comprobanteUrl: compInfo.comprobanteUrl || '',
          segmentos: segmentosPayload
        })
      });

      if (manejarRespuestaSeguridad(res)) return;

      if (res.ok) {
        const data = await res.json();
        nuevoExp = data.expediente;
        nuevoMov = data.movimiento;
        guardadoEnNube = true;
      } else if (res.status === 400) {
        const errData = await res.json();
        throw new Error(errData.error || 'Error al validar el expediente.');
      }
    } catch (apiErr) {
      if (apiErr.message && apiErr.message !== 'Failed to fetch' && !apiErr.message.includes('NetworkError')) {
        throw apiErr;
      }
    }

    if (!guardadoEnNube) {
      const montoTotal = segmentosPayload.traslado.costo + segmentosPayload.hospedaje.costo + segmentosPayload.viaticos.costo + segmentosPayload.alimentacion.costo;
      nuevoExp = {
        id: `EXP-${1000 + expedientes.length + 1}`,
        fechaAsignacion,
        facilitador,
        telefonoFacilitador,
        accion,
        cliente,
        lugar,
        comprobanteNombre: compInfo.comprobanteNombre,
        comprobanteUrl: compInfo.comprobanteUrl,
        segmentos: segmentosPayload
      };
      nuevoMov = {
        fecha: obtenerFechaHoraActual(),
        facilitador,
        cliente,
        segmento: 'Operación',
        accion: `Registro creado (${nuevoExp.id} | Lugar: ${lugar}${compInfo.comprobanteNombre ? ' | Con comprobante único' : ''}) — ${accion}`,
        monto: montoTotal
      };
    }

    expedientes.unshift(nuevoExp);
    movimientos.unshift(nuevoMov);
    actualizarOpcionesAnio();

    document.getElementById('form-registro').reset();
    quitarArchivoOperacion();
    document.getElementById('reg-facilitador-tel').classList.add('hidden');
    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
      document.getElementById(`chk-${seg}`).checked = true;
      document.getElementById(`card-${seg}`).style.display = 'block';
    });
    inicializarFechasPorDefecto();
    document.getElementById('viaticos-lista').innerHTML = '';
    agregarFilaViatico();
    document.getElementById('alimentacion-dias-lista').innerHTML = '';
    agregarFilaAlimentacion();
    actualizarTotalFormulario();

    showToast(
      guardadoEnNube
        ? `Registro ${nuevoExp.id} guardado en PostgreSQL.`
        : `Registro ${nuevoExp.id} guardado correctamente en memoria local.`
    );
    switchTab('control');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = textoBtn;
  }
}

// ==================== CONTROL POR FACILITADOR, FILTROS Y SELECCIÓN ====================
function norm(str) {
  return (str || '').toString().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function limpiarFiltrosControl() {
  document.getElementById('filtro-busqueda').value = '';
  document.getElementById('filtro-tipo-periodo').value = 'TODOS';
  document.getElementById('filtro-facilitador').value = 'TODOS';
  document.getElementById('filtro-lugar').value = '';
  document.getElementById('filtro-cliente').value = 'TODOS';
  expedientesDeseleccionados.clear();
  cambiarTipoPeriodo();
}

function coincideRangoExpediente(exp, periodo) {
  if (!periodo || periodo.tipo === 'TODOS' || !periodo.inicio || !periodo.fin) return true;
  if (exp.fechaAsignacion >= periodo.inicio && exp.fechaAsignacion <= periodo.fin) return true;

  for (const k of ['traslado', 'hospedaje', 'viaticos']) {
    const seg = exp.segmentos[k];
    if (!seg.activo) continue;
    const sIni = seg.fechaInicio || seg.fechaFin;
    const sFin = seg.fechaFin || seg.fechaInicio;
    if (sIni && sFin && sIni <= periodo.fin && sFin >= periodo.inicio) return true;
  }

  const alim = exp.segmentos.alimentacion;
  if (alim.activo && Array.isArray(alim.dias)) {
    if (alim.dias.some(d => d.fecha && d.fecha >= periodo.inicio && d.fecha <= periodo.fin)) return true;
  }
  return false;
}

function toggleSeleccionExpediente(expId, marcado) {
  if (marcado) expedientesDeseleccionados.delete(expId);
  else expedientesDeseleccionados.add(expId);
  actualizarResumenSeleccion();
}

function toggleSeleccionarTodos(marcarTodos) {
  ultimosExpedientesFiltrados.forEach(exp => {
    if (marcarTodos) expedientesDeseleccionados.delete(exp.id);
    else expedientesDeseleccionados.add(exp.id);
  });
  renderControlFacilitadores();
}

function obtenerExpedientesSeleccionados() {
  return ultimosExpedientesFiltrados.filter(exp => !expedientesDeseleccionados.has(exp.id));
}

function actualizarResumenSeleccion() {
  const seleccionados = obtenerExpedientesSeleccionados();
  let sumPagado = 0, sumProceso = 0, sumPendiente = 0;

  seleccionados.forEach(exp => {
    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
      const seg = exp.segmentos[k];
      if (!seg.activo) return;
      if (seg.estatus === 'Pagado') sumPagado += seg.costo;
      else if (seg.estatus === 'En Proceso') sumProceso += seg.costo;
      else sumPendiente += seg.costo;
    });
  });

  const sumTotal = sumPagado + sumProceso + sumPendiente;
  document.getElementById('ctrl-sum-total').textContent = `$${sumTotal.toFixed(2)}`;
  document.getElementById('ctrl-sum-pagado').textContent = `$${sumPagado.toFixed(2)}`;
  document.getElementById('ctrl-sum-proceso').textContent = `$${sumProceso.toFixed(2)}`;
  document.getElementById('ctrl-sum-pendiente').textContent = `$${sumPendiente.toFixed(2)}`;

  document.getElementById('contador-resultados').textContent =
    `${seleccionados.length} seleccionados de ${ultimosExpedientesFiltrados.length}`;

  const chkAll = document.getElementById('chk-seleccionar-todos');
  if (chkAll) {
    chkAll.checked = ultimosExpedientesFiltrados.length > 0 && seleccionados.length === ultimosExpedientesFiltrados.length;
  }
}

function formatearDetalleAlimentacion(alim) {
  if (!Array.isArray(alim.dias) || alim.dias.length === 0) {
    return { titulo: 'Sin días registrados', sub: '' };
  }
  const lineas = alim.dias.map(d => {
    const partes = [];
    if (d.desayuno > 0) partes.push(`Des: $${d.desayuno.toFixed(2)}`);
    if (d.almuerzo > 0) partes.push(`Alm: $${d.almuerzo.toFixed(2)}`);
    if (d.cena > 0) partes.push(`Cen: $${d.cena.toFixed(2)}`);
    const resumenComidas = partes.length > 0 ? partes.join(' | ') : 'Sin consumo';
    return `${d.fecha}: ${resumenComidas}`;
  });
  const fechasOrdenadas = alim.dias.map(d => d.fecha).filter(Boolean).sort();
  const rango = fechasOrdenadas.length > 1
    ? `Cobertura: ${fechasOrdenadas[0]} al ${fechasOrdenadas[fechasOrdenadas.length - 1]} (${alim.dias.length} días)`
    : `Fecha: ${fechasOrdenadas[0] || 'N/A'} (1 día)`;

  return {
    titulo: lineas.join(' • '),
    sub: rango
  };
}

function renderControlFacilitadores() {
  const qBusq = norm(document.getElementById('filtro-busqueda').value.trim());
  const periodo = obtenerPeriodoSeleccionado();
  const fFac = document.getElementById('filtro-facilitador').value;
  const qLugar = norm(document.getElementById('filtro-lugar').value.trim());
  const fCli = document.getElementById('filtro-cliente').value;

  const txtRango = document.getElementById('texto-rango-periodo');
  if (periodo && periodo.tipo !== 'TODOS') {
    txtRango.innerHTML = `Período: <span class="text-yellow-300 font-semibold">${periodo.etiqueta}</span>`;
  } else {
    txtRango.textContent = 'Visualizando todos los registros históricos.';
  }

  const filtrados = expedientes.filter(exp => {
    if (fFac !== 'TODOS' && exp.facilitador !== fFac) return false;
    if (fCli !== 'TODOS' && exp.cliente !== fCli) return false;
    if (!coincideRangoExpediente(exp, periodo)) return false;

    if (qLugar) {
      const lugaresTexto = norm(`${exp.lugar} ${exp.segmentos.traslado.detalle} ${exp.segmentos.hospedaje.detalle}`);
      if (!lugaresTexto.includes(qLugar)) return false;
    }

    if (qBusq) {
      const s = exp.segmentos;
      const vConceptos = s.viaticos.items.map(i => i.concepto).join(' ');
      const estatusTextos = [s.traslado, s.hospedaje, s.viaticos, s.alimentacion]
        .filter(seg => seg.activo).map(seg => seg.estatus).join(' ');
      const blob = norm(`${exp.id} ${exp.facilitador} ${exp.telefonoFacilitador} ${exp.accion} ${exp.cliente} ${exp.lugar} ${exp.comprobanteNombre} ${s.traslado.detalle} ${s.traslado.chofer || ''} ${s.hospedaje.detalle} ${vConceptos} ${estatusTextos}`);
      if (!blob.includes(qBusq)) return false;
    }

    return true;
  });

  ultimosExpedientesFiltrados = filtrados;
  actualizarResumenSeleccion();

  const contenedor = document.getElementById('contenedor-expedientes');
  contenedor.innerHTML = '';

  if (filtrados.length === 0) {
    contenedor.innerHTML = `
      <div class="card p-8 text-center space-y-2">
        <p class="text-sm font-semibold text-white">No se encontraron expedientes en el período o filtros aplicados</p>
        <p class="text-xs text-blue-200">Pruebe cambiando el día, semana, mes o año seleccionado, o limpie los filtros.</p>
      </div>
    `;
    return;
  }

  filtrados.forEach(exp => {
    const s = exp.segmentos;
    const totalExp = (s.traslado.activo ? s.traslado.costo : 0) +
                     (s.hospedaje.activo ? s.hospedaje.costo : 0) +
                     (s.viaticos.activo ? s.viaticos.costo : 0) +
                     (s.alimentacion.activo ? s.alimentacion.costo : 0);

    const alimInfo = formatearDetalleAlimentacion(s.alimentacion);
    const estaSeleccionado = !expedientesDeseleccionados.has(exp.id);
    const tieneComprobante = Boolean(exp.comprobanteNombre);
    const detalleTraslado = `${s.traslado.detalle}${s.traslado.chofer ? ` • Chofer: ${s.traslado.chofer}` : ''}`;

    const filasHtml = [
      renderFilaSegmento(exp, 'traslado', 'Traslado', detalleTraslado, `Salida: ${s.traslado.fechaInicio || 'N/A'} | Llegada: ${s.traslado.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'hospedaje', 'Hospedaje', s.hospedaje.detalle, `Ingreso: ${s.hospedaje.fechaInicio || 'N/A'} | Egreso: ${s.hospedaje.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'viaticos', 'Viáticos', s.viaticos.items.map(i => `${i.concepto} ($${i.costo.toFixed(2)})`).join(', ') || 'Sin desglose', `Cobertura: ${s.viaticos.fechaInicio || 'N/A'} al ${s.viaticos.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'alimentacion', 'Alimentación', alimInfo.titulo, alimInfo.sub)
    ].join('');

    const comprobanteHeaderHtml = tieneComprobante
      ? `<div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40">
          <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
          <a href="${exp.comprobanteUrl || '#'}" target="_blank" onclick="${exp.comprobanteUrl ? '' : 'event.preventDefault(); showToast(\'Comprobante único de demostración precargado.\');'}" class="text-xs text-emerald-300 hover:underline font-semibold truncate max-w-[190px]" title="${exp.comprobanteNombre}">
            ${exp.comprobanteNombre}
          </a>
          <label class="text-[11px] text-yellow-300 hover:text-yellow-200 cursor-pointer underline ml-1">
            Cambiar
            <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteOperacion('${exp.id}', this)">
          </label>
        </div>`
      : `<label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-yellow-400 hover:bg-yellow-300 text-slate-950 cursor-pointer transition shadow-sm">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
          <span>Subir Comprobante Único</span>
          <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteOperacion('${exp.id}', this)">
        </label>`;

    contenedor.innerHTML += `
      <div class="card overflow-hidden ${estaSeleccionado ? 'ring-1 ring-yellow-400/50' : 'opacity-80'}">
        <div class="bg-[#0d1d36] px-5 py-4 border-b border-[#1e3a6e] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex items-start gap-3">
            <input type="checkbox" ${estaSeleccionado ? 'checked' : ''} onchange="toggleSeleccionExpediente('${exp.id}', this.checked)" title="Incluir en reporte PDF" class="mt-1 rounded accent-yellow-400 w-4 h-4 cursor-pointer shrink-0">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-bold px-2 py-0.5 rounded bg-yellow-400 text-slate-950">${exp.id}</span>
                <h3 class="font-bold text-white">${exp.facilitador}</h3>
                ${exp.telefonoFacilitador ? `<span class="text-xs font-medium px-2 py-0.5 rounded bg-[#112240] border border-[#234580] text-blue-100">Tel: ${exp.telefonoFacilitador}</span>` : ''}
                <span class="text-xs font-medium px-2 py-0.5 rounded bg-[#112240] border border-[#234580] text-blue-100">Asig: ${exp.fechaAsignacion}</span>
                <span class="text-xs font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">Lugar: ${exp.lugar}</span>
              </div>
              <p class="text-xs text-blue-200 mt-1.5">
                <span class="font-semibold text-white">Cliente:</span> ${exp.cliente} &bull;
                <span class="font-semibold text-white">Formación:</span> ${exp.accion}
              </p>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between lg:justify-end gap-4 pl-7 lg:pl-0">
            <div>
              <span class="text-[10px] text-blue-200 uppercase block mb-0.5">Comprobante Único</span>
              ${comprobanteHeaderHtml}
            </div>
            <div class="text-left sm:text-right">
              <span class="text-xs text-blue-200 block">Total Operación</span>
              <span class="text-lg font-bold text-yellow-400">$${totalExp.toFixed(2)}</span>
            </div>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="text-xs text-yellow-300 uppercase bg-[#0b172a] border-b border-[#1e3a6e]">
              <tr>
                <th class="px-5 py-2.5">Segmento</th>
                <th class="px-5 py-2.5">Detalle y Fechas</th>
                <th class="px-5 py-2.5 text-right">Costo</th>
                <th class="px-5 py-2.5">Estatus Independiente</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1e3a6e] text-white">${filasHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  });
}

function renderFilaSegmento(exp, key, nombre, detalle, rangoFechas) {
  const seg = exp.segmentos[key];
  if (!seg.activo) return '';
  const badgeClass = seg.estatus === 'Pagado' ? 'badge-pagado' : (seg.estatus === 'En Proceso' ? 'badge-proceso' : 'badge-pendiente');

  return `
    <tr class="hover:bg-[#172e54]/60">
      <td class="px-5 py-3 font-semibold text-white whitespace-nowrap">${nombre}</td>
      <td class="px-5 py-3">
        <p class="text-white text-xs font-medium">${detalle}</p>
        ${rangoFechas ? `<p class="text-[11px] text-blue-200 mt-0.5">${rangoFechas}</p>` : ''}
      </td>
      <td class="px-5 py-3 text-right font-bold text-yellow-300 whitespace-nowrap">$${seg.costo.toFixed(2)}</td>
      <td class="px-5 py-3 whitespace-nowrap">
        <select onchange="cambiarEstatusExpediente('${exp.id}', '${key}', this)" class="text-xs font-semibold rounded-full px-3 py-1 cursor-pointer focus:outline-none ${badgeClass}">
          <option value="Pendiente" ${seg.estatus === 'Pendiente' ? 'selected' : ''}>Pendiente</option>
          <option value="En Proceso" ${seg.estatus === 'En Proceso' ? 'selected' : ''}>En Proceso</option>
          <option value="Pagado" ${seg.estatus === 'Pagado' ? 'selected' : ''}>Pagado</option>
        </select>
      </td>
    </tr>
  `;
}

async function subirComprobanteOperacion(expId, input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;

  showToast(`Subiendo comprobante "${file.name}"...`);

  try {
    const uploadRes = await subirArchivoComprobante(file);
    let movRegistrado = null;

    try {
      const patchRes = await fetch(API_ENDPOINTS.expedientes, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: expId,
          operacion: 'comprobante',
          comprobanteNombre: uploadRes.comprobanteNombre,
          comprobanteUrl: uploadRes.comprobanteUrl
        })
      });

      if (manejarRespuestaSeguridad(patchRes)) return;

      if (patchRes.ok) {
        const data = await patchRes.json();
        movRegistrado = data.movimiento;
      } else if (patchRes.status === 400) {
        const errData = await patchRes.json();
        throw new Error(errData.error || 'No se pudo vincular el comprobante.');
      }
    } catch (apiErr) {
      if (apiErr.message && apiErr.message !== 'Failed to fetch' && !apiErr.message.includes('NetworkError')) {
        throw apiErr;
      }
    }

    exp.comprobanteNombre = uploadRes.comprobanteNombre;
    exp.comprobanteUrl = uploadRes.comprobanteUrl;

    if (movRegistrado) {
      movimientos.unshift(movRegistrado);
    } else {
      const s = exp.segmentos;
      const montoTotal = (s.traslado.activo ? s.traslado.costo : 0) +
                         (s.hospedaje.activo ? s.hospedaje.costo : 0) +
                         (s.viaticos.activo ? s.viaticos.costo : 0) +
                         (s.alimentacion.activo ? s.alimentacion.costo : 0);

      movimientos.unshift({
        fecha: obtenerFechaHoraActual(),
        facilitador: exp.facilitador,
        cliente: exp.cliente,
        segmento: 'Operación',
        accion: `Comprobante único adjuntado en ${exp.id} (${file.name})`,
        monto: montoTotal
      });
    }

    showToast(`Comprobante único cargado en ${exp.id}. Estatus desbloqueados en todos sus apartados.`);
    renderControlFacilitadores();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function cambiarEstatusExpediente(expId, segKey, selectEl) {
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;
  const seg = exp.segmentos[segKey];
  const anterior = seg.estatus;
  const nuevoEstatus = selectEl.value;

  if (nuevoEstatus !== 'Pendiente' && !exp.comprobanteNombre) {
    selectEl.value = anterior;
    showToast(`Acción denegada: Suba primero el Comprobante Único de la operación ${exp.id}.`, 'error');
    return;
  }

  selectEl.disabled = true;

  try {
    let movRegistrado = null;

    try {
      const patchRes = await fetch(API_ENDPOINTS.expedientes, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          codigo: expId,
          operacion: 'estatus',
          segKey,
          nuevoEstatus
        })
      });

      if (manejarRespuestaSeguridad(patchRes)) return;

      if (patchRes.ok) {
        const data = await patchRes.json();
        movRegistrado = data.movimiento;
      } else if (patchRes.status === 400) {
        const errData = await patchRes.json();
        throw new Error(errData.error || 'Cambio de estatus bloqueado por el servidor.');
      }
    } catch (apiErr) {
      if (apiErr.message && apiErr.message !== 'Failed to fetch' && !apiErr.message.includes('NetworkError')) {
        throw apiErr;
      }
    }

    seg.estatus = nuevoEstatus;

    if (movRegistrado) {
      movimientos.unshift(movRegistrado);
    } else {
      movimientos.unshift({
        fecha: obtenerFechaHoraActual(),
        facilitador: exp.facilitador,
        cliente: exp.cliente,
        segmento: segKey.charAt(0).toUpperCase() + segKey.slice(1),
        accion: `Cambio de estatus (${exp.id}): ${anterior} → ${nuevoEstatus}`,
        monto: seg.costo
      });
    }

    showToast(`Estatus de ${segKey} actualizado a "${nuevoEstatus}".`);
    renderControlFacilitadores();
    renderDashboard();
  } catch (err) {
    selectEl.value = anterior;
    showToast(err.message, 'error');
  } finally {
    selectEl.disabled = false;
  }
}

// ==================== EXPORTACIÓN DE REPORTE PDF DE LA SELECCIÓN ====================
function exportarReportePDF() {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast('No se pudo cargar el generador PDF. Verifique su conexión.', 'error');
    return;
  }

  const seleccionados = obtenerExpedientesSeleccionados();
  if (seleccionados.length === 0) {
    showToast('Seleccione al menos un expediente para exportar en PDF.', 'error');
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const periodo = obtenerPeriodoSeleccionado();
  const fFac = document.getElementById('filtro-facilitador').value;
  const fCli = document.getElementById('filtro-cliente').value;
  const qLugar = document.getElementById('filtro-lugar').value.trim();

  doc.setFillColor(10, 22, 40);
  doc.rect(0, 0, pageWidth, 26, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect(0, 26, pageWidth, 1.8, 'F');

  doc.setTextColor(250, 204, 21);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('LOGIPAGOS', 14, 12);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text('REPORTE DE CONTROL LOGÍSTICO — SELECCIÓN DE OPERACIONES', 14, 19);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(191, 219, 254);
  doc.text(`Emitido: ${obtenerFechaHoraActual()}`, pageWidth - 14, 12, { align: 'right' });
  doc.text(`Expedientes seleccionados: ${seleccionados.length}`, pageWidth - 14, 19, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Período: ${periodo.etiqueta}`, 14, 35);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  const filtrosTexto = [
    `Facilitador: ${fFac === 'TODOS' ? 'Todos / Selección manual' : fFac}`,
    `Cliente: ${fCli === 'TODOS' ? 'Todos' : fCli}`,
    `Lugar: ${qLugar || 'Todos'}`
  ].join('   |   ');
  doc.text(filtrosTexto, 14, 40.5);

  const statsSeg = {
    traslado: { nombre: 'Traslado', Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    hospedaje: { nombre: 'Hospedaje', Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    viaticos: { nombre: 'Viáticos', Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    alimentacion: { nombre: 'Alimentación', Pendiente: 0, 'En Proceso': 0, Pagado: 0 }
  };

  const filasDetalle = [];
  const etiquetasSeg = { traslado: 'Traslado', hospedaje: 'Hospedaje', viaticos: 'Viáticos', alimentacion: 'Alimentación' };

  seleccionados.forEach(exp => {
    const compTexto = exp.comprobanteNombre ? `Único: ${exp.comprobanteNombre}` : 'Sin comprobante';

    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
      const seg = exp.segmentos[k];
      if (!seg.activo) return;
      statsSeg[k][seg.estatus] += seg.costo;

      let detalleTxt = '';
      if (k === 'traslado') {
        const choferTxt = seg.chofer ? ` | Chofer: ${seg.chofer}` : '';
        detalleTxt = `${seg.detalle}${choferTxt} (Sal: ${seg.fechaInicio || '-'} / Lleg: ${seg.fechaFin || '-'})`;
      } else if (k === 'hospedaje') {
        detalleTxt = `${seg.detalle} (Ing: ${seg.fechaInicio || '-'} / Egr: ${seg.fechaFin || '-'})`;
      } else if (k === 'viaticos') {
        const itemsTxt = seg.items.map(i => `${i.concepto} ($${i.costo.toFixed(2)})`).join(', ') || 'Viáticos';
        detalleTxt = `${itemsTxt} (${seg.fechaInicio || '-'} al ${seg.fechaFin || '-'})`;
      } else {
        detalleTxt = (seg.dias || []).map(d => {
          const c = [];
          if (d.desayuno > 0) c.push(`D:$${d.desayuno.toFixed(2)}`);
          if (d.almuerzo > 0) c.push(`A:$${d.almuerzo.toFixed(2)}`);
          if (d.cena > 0) c.push(`C:$${d.cena.toFixed(2)}`);
          return `${d.fecha} [${c.join(' ') || '$0'}]`;
        }).join('\n');
      }

      filasDetalle.push([
        `${exp.id}\nAsig: ${exp.fechaAsignacion}`,
        `${exp.facilitador}\n${exp.telefonoFacilitador || ''}`,
        `${exp.cliente}\n${exp.lugar}`,
        etiquetasSeg[k],
        detalleTxt,
        compTexto,
        seg.estatus,
        `$${seg.costo.toFixed(2)}`
      ]);
    });
  });

  let totPend = 0, totProc = 0, totPag = 0;
  Object.values(statsSeg).forEach(s => {
    totPend += s.Pendiente; totProc += s['En Proceso']; totPag += s.Pagado;
  });
  const granTotal = totPend + totProc + totPag;

  const kpis = [
    { label: 'TOTAL SELECCIÓN', val: `$${granTotal.toFixed(2)}`, bg: [241, 245, 249], border: [15, 23, 42], text: [15, 23, 42] },
    { label: 'TOTAL PAGADO', val: `$${totPag.toFixed(2)}`, bg: [236, 253, 245], border: [16, 185, 129], text: [6, 95, 70] },
    { label: 'EN PROCESO', val: `$${totProc.toFixed(2)}`, bg: [239, 246, 255], border: [59, 130, 246], text: [30, 64, 175] },
    { label: 'PENDIENTE POR PAGAR', val: `$${totPend.toFixed(2)}`, bg: [255, 251, 235], border: [245, 158, 11], text: [146, 64, 14] }
  ];

  const boxW = (pageWidth - 28 - 12) / 4;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 4);
    doc.setFillColor(...k.bg);
    doc.setDrawColor(...k.border);
    doc.roundedRect(x, 45, boxW, 15, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...k.text);
    doc.text(k.label, x + 4, 50.5);
    doc.setFontSize(11);
    doc.text(k.val, x + 4, 57);
  });

  const bodyResumen = Object.values(statsSeg).map(s => {
    const sub = s.Pendiente + s['En Proceso'] + s.Pagado;
    return [
      s.nombre,
      `$${s.Pendiente.toFixed(2)}`,
      `$${s['En Proceso'].toFixed(2)}`,
      `$${s.Pagado.toFixed(2)}`,
      `$${sub.toFixed(2)}`
    ];
  });
  bodyResumen.push([
    'TOTAL CONSOLIDADO',
    `$${totPend.toFixed(2)}`,
    `$${totProc.toFixed(2)}`,
    `$${totPag.toFixed(2)}`,
    `$${granTotal.toFixed(2)}`
  ]);

  doc.autoTable({
    startY: 65,
    head: [['Segmento Logístico', 'Pendiente', 'En Proceso', 'Pagado', 'Total Área']],
    body: bodyResumen,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.3 },
    headStyles: { fillColor: [17, 34, 64], textColor: [250, 204, 21], fontStyle: 'bold' },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.row.index === bodyResumen.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = 'bold';
      }
    }
  });

  doc.autoTable({
    startY: doc.lastAutoTable.finalY + 7,
    head: [['Expediente', 'Facilitador', 'Cliente / Lugar', 'Área', 'Detalle y Desglose Diario', 'Comprobante Operación', 'Estatus', 'Costo']],
    body: filasDetalle,
    theme: 'striped',
    styles: { fontSize: 7.4, cellPadding: 2.3, valign: 'middle' },
    headStyles: { fillColor: [10, 22, 40], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 23 },
      1: { cellWidth: 34 },
      2: { cellWidth: 35 },
      3: { cellWidth: 22, fontStyle: 'bold' },
      4: { cellWidth: 'auto' },
      5: { cellWidth: 34 },
      6: { cellWidth: 21, halign: 'center', fontStyle: 'bold' },
      7: { cellWidth: 21, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 6) {
        const val = data.cell.raw;
        if (val === 'Pagado') data.cell.styles.textColor = [5, 150, 105];
        else if (val === 'En Proceso') data.cell.styles.textColor = [29, 78, 216];
        else data.cell.styles.textColor = [180, 83, 9];
      }
    }
  });

  const totalPages = doc.internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('LogiPagos — Sistema de Control Logístico y Estatus de Pagos', 14, doc.internal.pageSize.getHeight() - 7);
    doc.text(`Página ${i} de ${totalPages}`, pageWidth - 14, doc.internal.pageSize.getHeight() - 7, { align: 'right' });
  }

  const nombreArchivo = `Reporte_Seleccion_LogiPagos_${periodo.slug}.pdf`;
  doc.save(nombreArchivo);
  showToast(`Reporte "${nombreArchivo}" exportado (${seleccionados.length} expedientes).`);
}

// ==================== DASHBOARD Y GRÁFICAS (COLORES DE DATOS INTACTOS) ====================
function renderDashboard() {
  const stats = {
    traslado: { Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    hospedaje: { Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    viaticos: { Pendiente: 0, 'En Proceso': 0, Pagado: 0 },
    alimentacion: { Pendiente: 0, 'En Proceso': 0, Pagado: 0 }
  };

  expedientes.forEach(exp => {
    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
      const seg = exp.segmentos[k];
      if (seg.activo) stats[k][seg.estatus] += seg.costo;
    });
  });

  let totPendiente = 0, totProceso = 0, totPagado = 0;
  Object.values(stats).forEach(s => {
    totPendiente += s.Pendiente; totProceso += s['En Proceso']; totPagado += s.Pagado;
  });
  const granTotal = totPendiente + totProceso + totPagado;

  document.getElementById('kpi-total').textContent = `$${granTotal.toFixed(2)}`;
  document.getElementById('kpi-count').textContent = `${expedientes.length} expedientes activos`;
  document.getElementById('kpi-pagado').textContent = `$${totPagado.toFixed(2)}`;
  document.getElementById('kpi-proceso').textContent = `$${totProceso.toFixed(2)}`;
  document.getElementById('kpi-pendiente').textContent = `$${totPendiente.toFixed(2)}`;

  const nombres = { traslado: 'Traslado', hospedaje: 'Hospedaje', viaticos: 'Viáticos', alimentacion: 'Alimentación' };
  const tbody = document.getElementById('dashboard-segment-table');
  tbody.innerHTML = '';
  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
    const s = stats[k];
    const sum = s.Pendiente + s['En Proceso'] + s.Pagado;
    tbody.innerHTML += `
      <tr class="hover:bg-[#172e54]/50">
        <td class="px-5 py-3 font-semibold text-white">${nombres[k]}</td>
        <td class="px-5 py-3 text-right text-amber-300">$${s.Pendiente.toFixed(2)}</td>
        <td class="px-5 py-3 text-right text-sky-300">$${s['En Proceso'].toFixed(2)}</td>
        <td class="px-5 py-3 text-right text-emerald-300">$${s.Pagado.toFixed(2)}</td>
        <td class="px-5 py-3 text-right font-bold text-yellow-400">$${sum.toFixed(2)}</td>
      </tr>
    `;
  });

  const ctx1 = document.getElementById('chartSegmentos').getContext('2d');
  if (chartSegmentosInstance) chartSegmentosInstance.destroy();
  chartSegmentosInstance = new Chart(ctx1, {
    type: 'bar',
    data: {
      labels: ['Traslado', 'Hospedaje', 'Viáticos', 'Alimentación'],
      datasets: [
        { label: 'Pagado', data: [stats.traslado.Pagado, stats.hospedaje.Pagado, stats.viaticos.Pagado, stats.alimentacion.Pagado], backgroundColor: '#10b981', borderRadius: 4 },
        { label: 'En Proceso', data: [stats.traslado['En Proceso'], stats.hospedaje['En Proceso'], stats.viaticos['En Proceso'], stats.alimentacion['En Proceso']], backgroundColor: '#3b82f6', borderRadius: 4 },
        { label: 'Pendiente', data: [stats.traslado.Pendiente, stats.hospedaje.Pendiente, stats.viaticos.Pendiente, stats.alimentacion.Pendiente], backgroundColor: '#f59e0b', borderRadius: 4 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#ffffff' } }
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { color: '#ffffff' } },
        y: { stacked: true, beginAtZero: true, grid: { color: 'rgba(255, 255, 255, 0.12)' }, ticks: { color: '#ffffff' } }
      }
    }
  });

  const ctx2 = document.getElementById('chartProporcion').getContext('2d');
  if (chartProporcionInstance) chartProporcionInstance.destroy();
  chartProporcionInstance = new Chart(ctx2, {
    type: 'doughnut',
    data: {
      labels: ['Traslado', 'Hospedaje', 'Viáticos', 'Alimentación'],
      datasets: [{
        data: [
          stats.traslado.Pendiente + stats.traslado['En Proceso'] + stats.traslado.Pagado,
          stats.hospedaje.Pendiente + stats.hospedaje['En Proceso'] + stats.hospedaje.Pagado,
          stats.viaticos.Pendiente + stats.viaticos['En Proceso'] + stats.viaticos.Pagado,
          stats.alimentacion.Pendiente + stats.alimentacion['En Proceso'] + stats.alimentacion.Pagado
        ],
        backgroundColor: ['#0284c7', '#4f46e5', '#0d9488', '#f59e0b'],
        borderWidth: 2,
        borderColor: '#112240'
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '65%',
      plugins: { legend: { position: 'bottom', labels: { color: '#ffffff' } } }
    }
  });
}

// ==================== MOVIMIENTOS ====================
function renderMovimientos() {
  document.getElementById('tabla-movimientos').innerHTML = movimientos.map(m => `
    <tr class="hover:bg-[#172e54]/50">
      <td class="px-5 py-3 text-xs text-blue-200 whitespace-nowrap">${m.fecha}</td>
      <td class="px-5 py-3 font-medium text-white">${m.facilitador}</td>
      <td class="px-5 py-3 text-blue-100 text-xs">${m.cliente}</td>
      <td class="px-5 py-3"><span class="text-xs font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${m.segmento}</span></td>
      <td class="px-5 py-3 text-white">${m.accion}</td>
      <td class="px-5 py-3 text-right font-bold text-yellow-400">$${m.monto.toFixed(2)}</td>
    </tr>
  `).join('');
}