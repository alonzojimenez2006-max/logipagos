// ============================================================================
// LogiPagos | Lógica de Interfaz Modular (Producción Completa - Guardia Estricta)
// ============================================================================

const API_ENDPOINTS = {
  auth: '/api/auth',
  catalogos: '/api/catalogos',
  expedientes: '/api/expedientes',
  upload: '/api/upload',
  tasas: '/api/tasas'
};

let usuarioActual = null;
let tasasHistorial = [];
let tasaVigente = null;
let expedienteEditandoId = null;

function formatearBs(montoBs) {
  const val = Number(montoBs) || 0;
  return 'Bs ' + val.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function esUsuarioAdmin() {
  return Boolean(usuarioActual && (usuarioActual.rol === 'superadmin' || usuarioActual.rol === 'admin'));
}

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

let creditosCatalogo = [];

let expedientes = [];
let movimientos = [];

let ultimosExpedientesFiltrados = [];
let expedientesDeseleccionados = new Set();
let chartSegmentosInstance = null;
let chartProporcionInstance = null;

// ==================== AUTENTICACIÓN Y SEGURIDAD ESTRICTA ====================
async function verificarAutenticacion() {
  try {
    const res = await fetch(API_ENDPOINTS.auth, { cache: 'no-store' });
    if (res.status === 503) {
      window.location.replace('/login.html?apagado=1');
      return false;
    }
    if (res.status === 500) {
      window.location.replace('/login.html?error=config');
      return false;
    }
    if (!res.ok) {
      window.location.replace('/login.html');
      return false;
    }

    const data = await res.json();
    usuarioActual = data.user || null;
    if (usuarioActual && (usuarioActual.rol === 'superadmin' || usuarioActual.rol === 'admin')) {
      const navAdmin = document.getElementById('nav-admin');
      if (navAdmin) navAdmin.classList.remove('hidden');
    }

    document.body.classList.remove('hidden');
    return true;
  } catch (_) {
    window.location.replace('/login.html');
    return false;
  }
}

async function cerrarSesion() {
  try {
    await fetch(API_ENDPOINTS.auth, { method: 'DELETE' });
  } catch (_) {}
  window.location.replace('/login.html');
}

function manejarRespuestaSeguridad(res) {
  if (res.status === 503) {
    window.location.replace('/login.html?apagado=1');
    return true;
  }
  if (res.status === 401 || res.status === 403) {
    window.location.replace('/login.html');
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
    const resCat = await fetch(API_ENDPOINTS.catalogos, { cache: 'no-store' });
    if (manejarRespuestaSeguridad(resCat)) return;
    if (resCat.ok) {
      const dataCat = await resCat.json();
      if (Array.isArray(dataCat.facilitadores)) facilitadoresCatalogo = dataCat.facilitadores;
      if (Array.isArray(dataCat.clientes)) clientesCatalogo = dataCat.clientes;
      if (Array.isArray(dataCat.acciones)) accionesCatalogo = dataCat.acciones;
      if (Array.isArray(dataCat.creditos)) creditosCatalogo = dataCat.creditos;
    }
  } catch (_) {}

  try {
    const resExp = await fetch(API_ENDPOINTS.expedientes, { cache: 'no-store' });
    if (manejarRespuestaSeguridad(resExp)) return;
    if (resExp.ok) {
      const dataExp = await resExp.json();
      if (Array.isArray(dataExp.expedientes)) expedientes = dataExp.expedientes;
      if (Array.isArray(dataExp.movimientos)) movimientos = dataExp.movimientos;
      actualizarOpcionesAnio();
    }
  } catch (_) {}

  try {
    const resTasas = await fetch(API_ENDPOINTS.tasas, { cache: 'no-store' });
    if (manejarRespuestaSeguridad(resTasas)) return;
    if (resTasas.ok) {
      const dataTasas = await resTasas.json();
      tasasHistorial = Array.isArray(dataTasas.tasas) ? dataTasas.tasas : [];
      tasaVigente = dataTasas.tasaActual || null;
      actualizarUITasa();
    }
  } catch (_) {}
}

function actualizarUITasa() {
  const badge = document.getElementById('badge-tasa-activa');
  const inpRegTasa = document.getElementById('reg-tasa-dolar');
  const inpTasaVal = document.getElementById('tasa-valor');

  if (tasaVigente && tasaVigente.tasa > 0) {
    if (badge) {
      badge.textContent = `Vigente (${tasaVigente.fecha}): Bs ${Number(tasaVigente.tasa).toFixed(2)} / $`;
    }
    if (inpRegTasa && !expedienteEditandoId) {
      inpRegTasa.value = Number(tasaVigente.tasa).toFixed(2);
    }
    if (inpTasaVal && !inpTasaVal.value) {
      inpTasaVal.placeholder = Number(tasaVigente.tasa).toFixed(2);
    }
  } else if (badge) {
    badge.textContent = 'Sin tasa registrada';
  }
}

async function registrarTasaDiaria(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-guardar-tasa');
  const fecha = document.getElementById('tasa-fecha').value;
  const tasa = parseFloat(document.getElementById('tasa-valor').value);

  if (!fecha || !tasa || tasa <= 0) {
    showToast('Ingrese una fecha y una tasa válida mayor a 0.', 'error');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const res = await fetch(API_ENDPOINTS.tasas, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fecha, tasa })
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo guardar la tasa del día.');
    }

    const idx = tasasHistorial.findIndex(t => t.fecha === data.tasa.fecha);
    if (idx >= 0) tasasHistorial[idx] = data.tasa;
    else tasasHistorial.unshift(data.tasa);
    tasasHistorial.sort((a, b) => b.fecha.localeCompare(a.fecha));
    tasaVigente = tasasHistorial[0] || data.tasa;

    if (data.movimiento) movimientos.unshift(data.movimiento);

    document.getElementById('tasa-valor').value = '';
    actualizarUITasa();
    showToast(`Tasa para ${data.tasa.fecha} guardada: Bs ${Number(data.tasa.tasa).toFixed(2)} / $. Los registros anteriores conservan su tasa.`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Tasa';
  }
}

function inicializarFechasPorDefecto() {
  const hoy = new Date().toISOString().split('T')[0];
  [
    'reg-fecha',
    'tasa-fecha',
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

// ==================== CATÁLOGOS ====================
async function guardarEnCatalogoAPI(payload) {
  const res = await fetch(API_ENDPOINTS.catalogos, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (manejarRespuestaSeguridad(res)) return null;

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo guardar en el catálogo.');
  }
  return data;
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
    const data = await guardarEnCatalogoAPI({ tipo: 'facilitador', nombre, telefono, origen });
    if (!data) return;

    facilitadoresCatalogo.push(data.item);
    movimientos.unshift(data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(`Facilitador "${nombre}" guardado correctamente.`);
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
    const data = await guardarEnCatalogoAPI({ tipo: 'cliente', nombre, zona });
    if (!data) return;

    clientesCatalogo.push(data.item);
    movimientos.unshift(data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(`Cliente "${nombre}" guardado correctamente.`);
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
    const data = await guardarEnCatalogoAPI({ tipo: 'accion', nombre, duracion });
    if (!data) return;

    accionesCatalogo.push(data.item);
    movimientos.unshift(data.movimiento);
    e.target.reset();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    showToast(`Formación "${nombre}" guardada correctamente.`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function registrarProveedorCredito(e) {
  e.preventDefault();
  const btn = e.target.querySelector('button[type="submit"]');
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  const nombre = document.getElementById('cat-cred-nombre').value.trim();
  const telefono = document.getElementById('cat-cred-tel').value.trim();
  const categoria = document.getElementById('cat-cred-categoria').value;
  const notas = document.getElementById('cat-cred-notas').value.trim();

  try {
    const data = await guardarEnCatalogoAPI({ tipo: 'credito', nombre, telefono, categoria, notas });
    if (!data) return;

    creditosCatalogo.push(data.item);
    if (data.movimiento) movimientos.unshift(data.movimiento);
    e.target.reset();
    renderCatalogos();
    renderMovimientos();
    showToast(`Proveedor de crédito "${nombre}" guardado correctamente.`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

function escaparHtmlAttr(str) {
  return String(str || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

async function borrarItemCatalogo(tipo, codigo, nombre) {
  if (!esUsuarioAdmin()) {
    showToast('Solo el administrador puede borrar registros de catálogos.', 'error');
    return;
  }

  if (!confirm(`¿Seguro que desea eliminar "${nombre}" (${codigo})?`)) {
    return;
  }

  try {
    const res = await fetch(`${API_ENDPOINTS.catalogos}?tipo=${encodeURIComponent(tipo)}&codigo=${encodeURIComponent(codigo)}`, {
      method: 'DELETE'
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo eliminar el registro del catálogo.');
    }

    if (tipo === 'facilitador') {
      facilitadoresCatalogo = facilitadoresCatalogo.filter(f => f.id !== codigo);
    } else if (tipo === 'cliente') {
      clientesCatalogo = clientesCatalogo.filter(c => c.id !== codigo);
    } else if (tipo === 'accion') {
      accionesCatalogo = accionesCatalogo.filter(a => a.id !== codigo);
    } else if (tipo === 'credito') {
      creditosCatalogo = creditosCatalogo.filter(cr => cr.id !== codigo);
    }

    if (data.movimiento) movimientos.unshift(data.movimiento);

    sincronizarSelectoresCatalogos();
    renderCatalogos();
    renderMovimientos();
    showToast(`Registro "${nombre}" eliminado del catálogo.`);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderCatalogos() {
  const admin = esUsuarioAdmin();

  document.getElementById('lista-cat-facilitadores').innerHTML = facilitadoresCatalogo.map(f => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${f.nombre}</p>
        <p class="text-xs text-blue-200">Origen: ${f.origen}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-xs font-semibold px-2.5 py-1 rounded-md bg-yellow-400/15 text-yellow-300 border border-yellow-400/30 whitespace-nowrap">${f.telefono}</span>
        ${admin ? `<button type="button" onclick="borrarItemCatalogo('facilitador', '${escaparHtmlAttr(f.id)}', '${escaparHtmlAttr(f.nombre)}')" class="text-[11px] font-bold px-2 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 transition" title="Solo administrador">Borrar</button>` : ''}
      </div>
    </div>
  `).join('');

  document.getElementById('lista-cat-clientes').innerHTML = clientesCatalogo.map(c => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${c.nombre}</p>
        <p class="text-xs text-blue-200">${c.zona}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${c.id}</span>
        ${admin ? `<button type="button" onclick="borrarItemCatalogo('cliente', '${escaparHtmlAttr(c.id)}', '${escaparHtmlAttr(c.nombre)}')" class="text-[11px] font-bold px-2 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 transition" title="Solo administrador">Borrar</button>` : ''}
      </div>
    </div>
  `).join('');

  document.getElementById('lista-cat-acciones').innerHTML = accionesCatalogo.map(a => `
    <div class="py-2.5 flex items-center justify-between gap-2">
      <div>
        <p class="text-sm font-semibold text-white">${a.nombre}</p>
        <p class="text-xs text-blue-200">Duración: ${a.duracion}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${a.id}</span>
        ${admin ? `<button type="button" onclick="borrarItemCatalogo('accion', '${escaparHtmlAttr(a.id)}', '${escaparHtmlAttr(a.nombre)}')" class="text-[11px] font-bold px-2 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 transition" title="Solo administrador">Borrar</button>` : ''}
      </div>
    </div>
  `).join('');

  const contCred = document.getElementById('lista-cat-creditos');
  if (contCred) {
    if (creditosCatalogo.length === 0) {
      contCred.innerHTML = `<p class="py-4 text-center text-xs text-blue-200/80">Aún no hay proveedores de crédito registrados.</p>`;
    } else {
      contCred.innerHTML = creditosCatalogo.map(cr => `
        <div class="py-2.5 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <p class="text-sm font-semibold text-white truncate">${cr.nombre}</p>
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">${cr.categoria || 'General'}</span>
            </div>
            <p class="text-xs text-blue-200">Tel: ${cr.telefono}${cr.notas ? ` • ${cr.notas}` : ''}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-[11px] font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${cr.id}</span>
            ${admin ? `<button type="button" onclick="borrarItemCatalogo('credito', '${escaparHtmlAttr(cr.id)}', '${escaparHtmlAttr(cr.nombre)}')" class="text-[11px] font-bold px-2 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 transition" title="Solo administrador">Borrar</button>` : ''}
          </div>
        </div>
      `).join('');
    }
  }
}

// ==================== SUBIDA DE COMPROBANTE ÚNICO A VERCEL BLOB ====================
async function subirArchivoComprobante(file) {
  const res = await fetch(`${API_ENDPOINTS.upload}?filename=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file
  });

  if (manejarRespuestaSeguridad(res)) {
    throw new Error('Redirigiendo por sesión o estado del sistema.');
  }

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'No se pudo subir el comprobante.');
  }

  return {
    comprobanteNombre: data.comprobanteNombre,
    comprobanteUrl: data.comprobanteUrl
  };
}

// ==================== REGISTRO Y COMPROBANTE ÚNICO ====================
function obtenerTipoComprobanteForm() {
  const checked = document.querySelector('input[name="reg-tipo-comprobante"]:checked');
  return checked ? checked.value : 'general';
}

function cambiarTipoComprobanteForm() {
  const modo = obtenerTipoComprobanteForm();
  const wrapGen = document.getElementById('wrap-comprobante-general');
  if (wrapGen) wrapGen.classList.toggle('hidden', modo === 'apartado');

  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
    const wrapSeg = document.getElementById(`wrap-comp-${seg}`);
    if (wrapSeg) wrapSeg.classList.toggle('hidden', modo !== 'apartado');
    validarCambioEstatusForm(seg);
  });
}

function validarArchivoSegmento(seg) {
  const fileInput = document.getElementById(`${seg}-comprobante-file`);
  const estadoEl = document.getElementById(`${seg}-comprobante-estado`);
  if (!fileInput || !estadoEl) return;

  if (fileInput.files && fileInput.files.length > 0) {
    estadoEl.textContent = `Soporte adjunto: "${fileInput.files[0].name}" — Estatus desbloqueado.`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium';
  } else {
    estadoEl.textContent = 'Sin comprobante adjunto — Estatus en "Pendiente".';
    estadoEl.className = 'text-[11px] text-amber-300';
    const sel = document.getElementById(`${seg}-estatus`);
    if (sel) sel.value = 'Pendiente';
  }
}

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
  const modo = obtenerTipoComprobanteForm();
  const select = document.getElementById(`${seg}-estatus`);
  if (!select || select.value === 'Pendiente') return;

  const expEdit = expedienteEditandoId ? expedientes.find(e => e.id === expedienteEditandoId) : null;

  if (modo === 'apartado') {
    const segInput = document.getElementById(`${seg}-comprobante-file`);
    const tieneNuevoSeg = Boolean(segInput && segInput.files && segInput.files.length > 0);
    const tienePrevioSeg = Boolean(expEdit && expEdit.segmentos?.[seg]?.comprobanteUrl);
    if (!tieneNuevoSeg && !tienePrevioSeg) {
      select.value = 'Pendiente';
      showToast(`Bloqueado: Adjunte primero el comprobante del apartado ${seg}.`, 'error');
    }
  } else {
    const fileInput = document.getElementById('reg-comprobante-file');
    const tieneNuevo = Boolean(fileInput && fileInput.files && fileInput.files.length > 0);
    const tienePrevio = Boolean(expEdit && expEdit.comprobanteUrl);
    if (!tieneNuevo && !tienePrevio) {
      select.value = 'Pendiente';
      showToast('Bloqueado: Adjunte primero el Comprobante General de la operación.', 'error');
    }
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

function editarExpediente(expId) {
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;

  expedienteEditandoId = exp.id;
  document.getElementById('edicion-codigo-label').textContent = exp.id;
  document.getElementById('banner-edicion').classList.remove('hidden');
  document.getElementById('btn-submit-registro').textContent = `Guardar Cambios (${exp.id})`;

  document.getElementById('reg-fecha').value = exp.fechaAsignacion || '';
  document.getElementById('reg-facilitador').value = exp.facilitador || '';
  mostrarTelefonoFacilitador();
  document.getElementById('reg-accion').value = exp.accion || '';
  document.getElementById('reg-cliente').value = exp.cliente || '';
  document.getElementById('reg-lugar').value = exp.lugar || '';
  document.getElementById('reg-tasa-dolar').value = exp.tasaDolar > 0 ? Number(exp.tasaDolar).toFixed(2) : '';

  const modoExp = exp.tipoComprobante === 'apartado' ? 'apartado' : 'general';
  const radioModo = document.querySelector(`input[name="reg-tipo-comprobante"][value="${modoExp}"]`);
  if (radioModo) radioModo.checked = true;
  cambiarTipoComprobanteForm();

  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');
  document.getElementById('reg-comprobante-file').value = '';
  if (exp.comprobanteNombre && exp.comprobanteUrl) {
    estadoEl.textContent = `Soporte actual: "${exp.comprobanteNombre}" (suba otro solo si desea reemplazarlo).`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium mt-0.5';
    btnQuitar.classList.add('hidden');
  } else {
    estadoEl.textContent = 'Sin comprobante adjunto — Todos los apartados permanecerán en "Pendiente".';
    estadoEl.className = 'text-[11px] text-amber-300 mt-0.5';
    btnQuitar.classList.add('hidden');
  }

  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
    const fInp = document.getElementById(`${seg}-comprobante-file`);
    const estSeg = document.getElementById(`${seg}-comprobante-estado`);
    if (fInp) fInp.value = '';
    const segData = exp.segmentos?.[seg];
    if (estSeg) {
      if (segData && segData.comprobanteNombre && segData.comprobanteUrl) {
        estSeg.textContent = `Soporte actual: "${segData.comprobanteNombre}" (suba otro para reemplazar).`;
        estSeg.className = 'text-[11px] text-emerald-300 font-medium';
      } else {
        estSeg.textContent = 'Sin comprobante adjunto — Estatus en "Pendiente".';
        estSeg.className = 'text-[11px] text-amber-300';
      }
    }
  });

  const s = exp.segmentos;

  // Traslado
  document.getElementById('chk-traslado').checked = Boolean(s.traslado?.activo);
  toggleSegmentCard('traslado');
  const partesRuta = (s.traslado?.detalle || '').split('→').map(x => x.trim());
  document.getElementById('traslado-origen').value = partesRuta[0] || '';
  document.getElementById('traslado-destino').value = partesRuta[1] || '';
  document.getElementById('traslado-chofer').value = s.traslado?.chofer || '';
  document.getElementById('traslado-fecha-salida').value = s.traslado?.fechaInicio || exp.fechaAsignacion;
  document.getElementById('traslado-fecha-llegada').value = s.traslado?.fechaFin || exp.fechaAsignacion;
  document.getElementById('traslado-costo').value = s.traslado?.activo ? s.traslado.costo : '';
  document.getElementById('traslado-estatus').value = s.traslado?.estatus || 'Pendiente';

  // Hospedaje
  document.getElementById('chk-hospedaje').checked = Boolean(s.hospedaje?.activo);
  toggleSegmentCard('hospedaje');
  document.getElementById('hospedaje-lugar').value = s.hospedaje?.detalle || '';
  document.getElementById('hospedaje-fecha-ingreso').value = s.hospedaje?.fechaInicio || exp.fechaAsignacion;
  document.getElementById('hospedaje-fecha-egreso').value = s.hospedaje?.fechaFin || exp.fechaAsignacion;
  document.getElementById('hospedaje-costo').value = s.hospedaje?.activo ? s.hospedaje.costo : '';
  document.getElementById('hospedaje-estatus').value = s.hospedaje?.estatus || 'Pendiente';

  // Viáticos
  document.getElementById('chk-viaticos').checked = Boolean(s.viaticos?.activo);
  toggleSegmentCard('viaticos');
  document.getElementById('viaticos-fecha-inicio').value = s.viaticos?.fechaInicio || exp.fechaAsignacion;
  document.getElementById('viaticos-fecha-fin').value = s.viaticos?.fechaFin || exp.fechaAsignacion;
  document.getElementById('viaticos-lista').innerHTML = '';
  if (s.viaticos?.activo && Array.isArray(s.viaticos.items) && s.viaticos.items.length > 0) {
    s.viaticos.items.forEach(item => agregarFilaViatico(item.concepto, item.costo));
  } else {
    agregarFilaViatico();
  }
  document.getElementById('viaticos-estatus').value = s.viaticos?.estatus || 'Pendiente';

  // Alimentación
  document.getElementById('chk-alimentacion').checked = Boolean(s.alimentacion?.activo);
  toggleSegmentCard('alimentacion');
  document.getElementById('alimentacion-dias-lista').innerHTML = '';
  if (s.alimentacion?.activo && Array.isArray(s.alimentacion.dias) && s.alimentacion.dias.length > 0) {
    s.alimentacion.dias.forEach(d => agregarFilaAlimentacion(d.fecha, d.desayuno || '', d.almuerzo || '', d.cena || ''));
  } else {
    agregarFilaAlimentacion(exp.fechaAsignacion);
  }
  document.getElementById('alimentacion-estatus').value = s.alimentacion?.estatus || 'Pendiente';

  actualizarTotalFormulario();
  switchTab('registro');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelarEdicion() {
  expedienteEditandoId = null;
  document.getElementById('banner-edicion').classList.add('hidden');
  document.getElementById('btn-submit-registro').textContent = 'Guardar Registro Logístico';
  document.getElementById('form-registro').reset();
  const radioGen = document.querySelector('input[name="reg-tipo-comprobante"][value="general"]');
  if (radioGen) radioGen.checked = true;
  cambiarTipoComprobanteForm();
  quitarArchivoOperacion();
  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
    const fInp = document.getElementById(`${seg}-comprobante-file`);
    const estSeg = document.getElementById(`${seg}-comprobante-estado`);
    if (fInp) fInp.value = '';
    if (estSeg) {
      estSeg.textContent = 'Sin comprobante adjunto — Estatus en "Pendiente".';
      estSeg.className = 'text-[11px] text-amber-300';
    }
  });
  document.getElementById('reg-facilitador-tel').classList.add('hidden');
  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
    document.getElementById(`chk-${seg}`).checked = true;
    document.getElementById(`card-${seg}`).style.display = 'block';
  });
  inicializarFechasPorDefecto();
  actualizarUITasa();
  document.getElementById('viaticos-lista').innerHTML = '';
  agregarFilaViatico('Peajes / Movilidad local', '');
  document.getElementById('alimentacion-dias-lista').innerHTML = '';
  agregarFilaAlimentacion();
  actualizarTotalFormulario();
}

async function guardarRegistro(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-registro');
  const esEdicion = Boolean(expedienteEditandoId);
  const codigoEditando = expedienteEditandoId;

  const fechaAsignacion = document.getElementById('reg-fecha').value;
  const facilitador = document.getElementById('reg-facilitador').value;
  const accion = document.getElementById('reg-accion').value;
  const cliente = document.getElementById('reg-cliente').value;
  const lugar = document.getElementById('reg-lugar').value.trim();
  const tasaDolar = parseFloat(document.getElementById('reg-tasa-dolar').value) || 0;

  const actT = document.getElementById('chk-traslado').checked;
  const actH = document.getElementById('chk-hospedaje').checked;
  const actV = document.getElementById('chk-viaticos').checked;
  const actA = document.getElementById('chk-alimentacion').checked;

  if (!actT && !actH && !actV && !actA) {
    showToast('Seleccione al menos un apartado logístico.', 'error');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = esEdicion ? 'Actualizando expediente...' : 'Guardando operación...';

  try {
    const tipoComprobante = obtenerTipoComprobanteForm();
    const compInp = document.getElementById('reg-comprobante-file');
    let compInfo = null;
    if (tipoComprobante === 'general' && compInp.files && compInp.files[0]) {
      compInfo = await subirArchivoComprobante(compInp.files[0]);
    }

    const compSegs = {};
    if (tipoComprobante === 'apartado') {
      for (const seg of ['traslado', 'hospedaje', 'viaticos', 'alimentacion']) {
        const inpSeg = document.getElementById(`${seg}-comprobante-file`);
        if (inpSeg && inpSeg.files && inpSeg.files[0]) {
          compSegs[seg] = await subirArchivoComprobante(inpSeg.files[0]);
        }
      }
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

    if (tipoComprobante === 'apartado') {
      ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(seg => {
        if (compSegs[seg]) {
          segmentosPayload[seg].comprobanteNombre = compSegs[seg].comprobanteNombre;
          segmentosPayload[seg].comprobanteUrl = compSegs[seg].comprobanteUrl;
        }
      });
    }

    const payloadEnvio = {
      fechaAsignacion,
      facilitador,
      accion,
      cliente,
      lugar,
      tasaDolar,
      tipoComprobante,
      segmentos: segmentosPayload
    };

    if (esEdicion) {
      payloadEnvio.codigo = codigoEditando;
      if (compInfo) {
        payloadEnvio.comprobanteNombre = compInfo.comprobanteNombre;
        payloadEnvio.comprobanteUrl = compInfo.comprobanteUrl || '';
      }
    } else {
      payloadEnvio.comprobanteNombre = compInfo ? compInfo.comprobanteNombre : '';
      payloadEnvio.comprobanteUrl = compInfo ? (compInfo.comprobanteUrl || '') : '';
    }

    const res = await fetch(API_ENDPOINTS.expedientes, {
      method: esEdicion ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadEnvio)
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Error al guardar el expediente.');
    }

    if (esEdicion) {
      const idx = expedientes.findIndex(e => e.id === codigoEditando);
      if (idx >= 0) expedientes[idx] = data.expediente;
    } else {
      expedientes.unshift(data.expediente);
    }
    if (data.movimiento) movimientos.unshift(data.movimiento);
    actualizarOpcionesAnio();

    cancelarEdicion();
    showToast(esEdicion ? `Expediente ${data.expediente.id} actualizado correctamente.` : `Registro ${data.expediente.id} guardado correctamente.`);
    switchTab('control');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = expedienteEditandoId ? `Guardar Cambios (${expedienteEditandoId})` : 'Guardar Registro Logístico';
  }
}

// ==================== CONTROL POR FACILITADOR, FILTROS Y SELECCIÓN ====================
function norm(str) {
  return (str || '').toString().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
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
  let sumPagadoBs = 0, sumProcesoBs = 0, sumPendienteBs = 0;

  seleccionados.forEach(exp => {
    const tasa = Number(exp.tasaDolar) || 0;
    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
      const seg = exp.segmentos[k];
      if (!seg.activo) return;
      const montoBs = seg.costo * tasa;
      if (seg.estatus === 'Pagado') {
        sumPagado += seg.costo;
        sumPagadoBs += montoBs;
      } else if (seg.estatus === 'En Proceso') {
        sumProceso += seg.costo;
        sumProcesoBs += montoBs;
      } else {
        sumPendiente += seg.costo;
        sumPendienteBs += montoBs;
      }
    });
  });

  const sumTotal = sumPagado + sumProceso + sumPendiente;
  const sumTotalBs = sumPagadoBs + sumProcesoBs + sumPendienteBs;

  document.getElementById('ctrl-sum-total').textContent = `$${sumTotal.toFixed(2)}`;
  document.getElementById('ctrl-sum-pagado').textContent = `$${sumPagado.toFixed(2)}`;
  document.getElementById('ctrl-sum-proceso').textContent = `$${sumProceso.toFixed(2)}`;
  document.getElementById('ctrl-sum-pendiente').textContent = `$${sumPendiente.toFixed(2)}`;

  document.getElementById('ctrl-sum-total-bs').textContent = formatearBs(sumTotalBs);
  document.getElementById('ctrl-sum-pagado-bs').textContent = formatearBs(sumPagadoBs);
  document.getElementById('ctrl-sum-proceso-bs').textContent = formatearBs(sumProcesoBs);
  document.getElementById('ctrl-sum-pendiente-bs').textContent = formatearBs(sumPendienteBs);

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
        <p class="text-xs text-blue-200">Pruebe cambiando el día, semana, mes o año seleccionado, o registre una nueva asignación.</p>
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
    const tieneComprobante = Boolean(exp.comprobanteNombre && exp.comprobanteUrl);
    const detalleTraslado = `${s.traslado.detalle}${s.traslado.chofer ? ` • Chofer: ${s.traslado.chofer}` : ''}`;

    const filasHtml = [
      renderFilaSegmento(exp, 'traslado', 'Traslado', detalleTraslado, `Salida: ${s.traslado.fechaInicio || 'N/A'} | Llegada: ${s.traslado.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'hospedaje', 'Hospedaje', s.hospedaje.detalle, `Ingreso: ${s.hospedaje.fechaInicio || 'N/A'} | Egreso: ${s.hospedaje.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'viaticos', 'Viáticos', s.viaticos.items.map(i => `${i.concepto} ($${i.costo.toFixed(2)})`).join(', ') || 'Sin desglose', `Cobertura: ${s.viaticos.fechaInicio || 'N/A'} al ${s.viaticos.fechaFin || 'N/A'}`),
      renderFilaSegmento(exp, 'alimentacion', 'Alimentación', alimInfo.titulo, alimInfo.sub)
    ].join('');

    const esPorApartado = exp.tipoComprobante === 'apartado';
    const comprobanteHeaderHtml = esPorApartado
      ? `<span class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-400/40">
          Comprobante por Apartado
        </span>`
      : (tieneComprobante
        ? `<div class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40">
            <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
            <a href="${exp.comprobanteUrl}" target="_blank" class="text-xs text-emerald-300 hover:underline font-semibold truncate max-w-[190px]" title="${exp.comprobanteNombre}">
              ${exp.comprobanteNombre}
            </a>
            <label class="text-[11px] text-yellow-300 hover:text-yellow-200 cursor-pointer underline ml-1">
              Cambiar
              <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteOperacion('${exp.id}', this)">
            </label>
          </div>`
        : `<label class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-yellow-400 hover:bg-yellow-300 text-slate-950 cursor-pointer transition shadow-sm">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
            <span>Subir Comprobante General</span>
            <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteOperacion('${exp.id}', this)">
          </label>`);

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
                <span class="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">Tasa: ${exp.tasaDolar > 0 ? 'Bs ' + Number(exp.tasaDolar).toFixed(2) : 'N/A'}</span>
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
              <span class="text-lg font-bold text-yellow-400 leading-tight block">$${totalExp.toFixed(2)}</span>
              <span class="text-xs font-semibold text-blue-200 block">${exp.tasaDolar > 0 ? formatearBs(totalExp * exp.tasaDolar) : 'Sin tasa'}</span>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" onclick="editarExpediente('${exp.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold border border-yellow-400/50 bg-yellow-400/10 hover:bg-yellow-400 hover:text-slate-950 text-yellow-300 transition">
                Editar
              </button>
              ${(usuarioActual && (usuarioActual.rol === 'superadmin' || usuarioActual.rol === 'admin'))
                ? `<button type="button" onclick="borrarExpediente('${exp.id}')" class="px-3 py-1.5 rounded-lg text-xs font-bold border border-red-500/40 bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white transition" title="Solo administrador">
                    Borrar
                  </button>`
                : ''
              }
            </div>
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="text-xs text-yellow-300 uppercase bg-[#0b172a] border-b border-[#1e3a6e]">
              <tr>
                <th class="px-5 py-2.5">Segmento</th>
                <th class="px-5 py-2.5">Detalle y Fechas</th>
                ${esPorApartado ? '<th class="px-5 py-2.5">Comprobante</th>' : ''}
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
  const esPorApartado = exp.tipoComprobante === 'apartado';
  const tieneCompSeg = Boolean(seg.comprobanteNombre && seg.comprobanteUrl);

  const compCeldaHtml = esPorApartado
    ? `<td class="px-5 py-3 whitespace-nowrap">
        ${tieneCompSeg
          ? `<div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40">
              <a href="${seg.comprobanteUrl}" target="_blank" class="text-[11px] text-emerald-300 hover:underline font-semibold truncate max-w-[130px]" title="${seg.comprobanteNombre}">${seg.comprobanteNombre}</a>
              <label class="text-[10px] text-yellow-300 hover:text-yellow-200 cursor-pointer underline">
                Cambiar
                <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteSegmento('${exp.id}', '${key}', this)">
              </label>
            </div>`
          : `<label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-yellow-400 hover:bg-yellow-300 text-slate-950 cursor-pointer transition">
              <span>Subir</span>
              <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteSegmento('${exp.id}', '${key}', this)">
            </label>`
        }
      </td>`
    : '';

  return `
    <tr class="hover:bg-[#172e54]/60">
      <td class="px-5 py-3 font-semibold text-white whitespace-nowrap">${nombre}</td>
      <td class="px-5 py-3">
        <p class="text-white text-xs font-medium">${detalle}</p>
        ${rangoFechas ? `<p class="text-[11px] text-blue-200 mt-0.5">${rangoFechas}</p>` : ''}
      </td>
      ${compCeldaHtml}
      <td class="px-5 py-3 text-right whitespace-nowrap">
        <p class="font-bold text-yellow-300">$${seg.costo.toFixed(2)}</p>
        <p class="text-[11px] text-blue-200">${exp.tasaDolar > 0 ? formatearBs(seg.costo * exp.tasaDolar) : '—'}</p>
      </td>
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

async function subirComprobanteSegmento(expId, segKey, input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;

  showToast(`Subiendo comprobante de ${segKey} ("${file.name}")...`);

  try {
    const uploadRes = await subirArchivoComprobante(file);
    const patchRes = await fetch(API_ENDPOINTS.expedientes, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        codigo: expId,
        operacion: 'comprobante_segmento',
        segKey,
        comprobanteNombre: uploadRes.comprobanteNombre,
        comprobanteUrl: uploadRes.comprobanteUrl
      })
    });

    if (manejarRespuestaSeguridad(patchRes)) return;

    const data = await patchRes.json();
    if (!patchRes.ok) {
      throw new Error(data.error || 'No se pudo vincular el comprobante del apartado.');
    }

    exp.segmentos[segKey].comprobanteNombre = uploadRes.comprobanteNombre;
    exp.segmentos[segKey].comprobanteUrl = uploadRes.comprobanteUrl;
    if (data.movimiento) movimientos.unshift(data.movimiento);

    showToast(`Comprobante de ${segKey} cargado en ${exp.id}.`);
    renderControlFacilitadores();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function subirComprobanteOperacion(expId, input) {
  if (!input.files || !input.files[0]) return;
  const file = input.files[0];
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;

  showToast(`Subiendo comprobante "${file.name}"...`);

  try {
    const uploadRes = await subirArchivoComprobante(file);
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

    const data = await patchRes.json();
    if (!patchRes.ok) {
      throw new Error(data.error || 'No se pudo vincular el comprobante.');
    }

    exp.comprobanteNombre = uploadRes.comprobanteNombre;
    exp.comprobanteUrl = uploadRes.comprobanteUrl;
    if (data.movimiento) movimientos.unshift(data.movimiento);

    showToast(`Comprobante único cargado en ${exp.id}. Estatus desbloqueados en todos sus apartados.`);
    renderControlFacilitadores();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function borrarExpediente(expId) {
  if (!usuarioActual || (usuarioActual.rol !== 'superadmin' && usuarioActual.rol !== 'admin')) {
    showToast('Solo el administrador puede borrar controles por facilitador.', 'error');
    return;
  }

  if (!confirm(`¿Seguro que desea eliminar permanentemente el expediente ${expId}? Esta acción no se puede deshacer.`)) {
    return;
  }

  try {
    const res = await fetch(`${API_ENDPOINTS.expedientes}?codigo=${encodeURIComponent(expId)}`, {
      method: 'DELETE'
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo eliminar el expediente.');
    }

    expedientes = expedientes.filter(e => e.id !== expId);
    expedientesDeseleccionados.delete(expId);
    if (data.movimiento) movimientos.unshift(data.movimiento);

    showToast(`Expediente ${expId} eliminado correctamente.`);
    renderControlFacilitadores();
    renderDashboard();
    renderMovimientos();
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

  if (nuevoEstatus !== 'Pendiente') {
    if (exp.tipoComprobante === 'apartado' && !seg.comprobanteUrl) {
      selectEl.value = anterior;
      showToast(`Acción denegada: Suba primero el comprobante del apartado ${segKey} en ${exp.id}.`, 'error');
      return;
    }
    if (exp.tipoComprobante !== 'apartado' && !exp.comprobanteUrl) {
      selectEl.value = anterior;
      showToast(`Acción denegada: Suba primero el Comprobante General de la operación ${exp.id}.`, 'error');
      return;
    }
  }

  selectEl.disabled = true;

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

    const data = await patchRes.json();
    if (!patchRes.ok) {
      throw new Error(data.error || 'Cambio de estatus bloqueado por el servidor.');
    }

    seg.estatus = nuevoEstatus;
    if (data.movimiento) movimientos.unshift(data.movimiento);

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
    ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(k => {
      const seg = exp.segmentos[k];
      if (!seg.activo) return;
      statsSeg[k][seg.estatus] += seg.costo;
      const compTexto = exp.tipoComprobante === 'apartado'
        ? (seg.comprobanteNombre ? `Apartado: ${seg.comprobanteNombre}` : 'Sin comprobante')
        : (exp.comprobanteNombre ? `General: ${exp.comprobanteNombre}` : 'Sin comprobante');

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

// ==================== DASHBOARD Y GRÁFICAS ====================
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
async function borrarMovimiento(id) {
  if (!esUsuarioAdmin()) {
    showToast('Solo el administrador puede borrar registros de movimientos.', 'error');
    return;
  }

  if (!id) {
    showToast('Recargue la página para sincronizar el ID de este movimiento antes de borrarlo.', 'error');
    return;
  }

  if (!confirm('¿Seguro que desea eliminar este registro de la bitácora de movimientos?')) {
    return;
  }

  try {
    const res = await fetch(`${API_ENDPOINTS.expedientes}?tipo=movimiento&id=${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo eliminar el movimiento.');
    }

    movimientos = movimientos.filter(m => m.id !== id);
    renderMovimientos();
    showToast('Movimiento eliminado correctamente.');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function seleccionarUsuarioMovimientos(usuario) {
  const sel = document.getElementById('filtro-mov-usuario');
  if (!sel) return;
  sel.value = (sel.value === usuario) ? 'TODOS' : usuario;
  renderMovimientos();
}

function renderMovimientos() {
  const admin = esUsuarioAdmin();
  const thAcciones = document.getElementById('th-mov-acciones');
  if (thAcciones) {
    thAcciones.classList.toggle('hidden', !admin);
  }

  // Agrupar actividad por usuario responsable
  const mapaUsuarios = new Map();
  movimientos.forEach(m => {
    const usr = (m.usuario || 'Sistema').trim() || 'Sistema';
    if (!mapaUsuarios.has(usr)) {
      mapaUsuarios.set(usr, {
        usuario: usr,
        total: 0,
        ultimaFecha: m.fecha || '-',
        ultimaAccion: m.accion || ''
      });
    }
    mapaUsuarios.get(usr).total += 1;
  });

  const listaUsuarios = Array.from(mapaUsuarios.values()).sort((a, b) => b.total - a.total);

  // Sincronizar selector de filtro por usuario
  const selUsr = document.getElementById('filtro-mov-usuario');
  const filtroActual = selUsr ? selUsr.value : 'TODOS';
  if (selUsr) {
    selUsr.innerHTML = '<option value="TODOS">Todos los usuarios</option>' +
      listaUsuarios.map(u => `<option value="${escaparHtmlAttr(u.usuario)}">${u.usuario} (${u.total})</option>`).join('');
    if (filtroActual !== 'TODOS' && mapaUsuarios.has(filtroActual)) {
      selUsr.value = filtroActual;
    } else {
      selUsr.value = 'TODOS';
    }
  }

  const usuarioFiltrado = selUsr ? selUsr.value : 'TODOS';

  // Renderizar apartado de responsables
  const badgeContUsr = document.getElementById('contador-mov-usuarios');
  if (badgeContUsr) {
    badgeContUsr.textContent = `${listaUsuarios.length} ${listaUsuarios.length === 1 ? 'usuario registrado' : 'usuarios registrados'}`;
  }

  const panelResp = document.getElementById('panel-responsables-movimientos');
  if (panelResp) {
    if (listaUsuarios.length === 0) {
      panelResp.innerHTML = `
        <div class="col-span-full text-center py-4 text-xs text-blue-200 bg-[#0b172a]/70 rounded-lg border border-[#1e3a6e]">
          Aún no hay actividad registrada por usuarios.
        </div>
      `;
    } else {
      panelResp.innerHTML = listaUsuarios.map(u => {
        const activo = usuarioFiltrado === u.usuario;
        return `
          <button type="button" onclick="seleccionarUsuarioMovimientos('${escaparHtmlAttr(u.usuario)}')" class="text-left p-3.5 rounded-xl border transition ${activo ? 'bg-yellow-400/15 border-yellow-400 ring-1 ring-yellow-400/60' : 'bg-[#0b172a] border-[#1e3a6e] hover:border-yellow-400/50'}">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-bold text-yellow-300 truncate">@${u.usuario}</span>
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-yellow-400/20 text-yellow-200 whitespace-nowrap">${u.total} mov.</span>
            </div>
            <p class="text-[11px] text-white mt-2 line-clamp-1" title="${escaparHtmlAttr(u.ultimaAccion)}">${u.ultimaAccion}</p>
            <p class="text-[10px] text-blue-200 mt-1">Último: ${u.ultimaFecha}</p>
          </button>
        `;
      }).join('');
    }
  }

  const movsVisibles = usuarioFiltrado === 'TODOS'
    ? movimientos
    : movimientos.filter(m => ((m.usuario || 'Sistema').trim() || 'Sistema') === usuarioFiltrado);

  const contTotal = document.getElementById('contador-mov-total');
  if (contTotal) {
    contTotal.textContent = `${movsVisibles.length} ${movsVisibles.length === 1 ? 'registro' : 'registros'}`;
  }

  const tbody = document.getElementById('tabla-movimientos');
  if (movsVisibles.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${admin ? 8 : 7}" class="px-5 py-8 text-center text-xs text-blue-200">
          No hay movimientos registrados para este criterio.
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = movsVisibles.map(m => `
    <tr class="hover:bg-[#172e54]/50">
      <td class="px-5 py-3 text-xs text-blue-200 whitespace-nowrap">${m.fecha}</td>
      <td class="px-5 py-3 whitespace-nowrap">
        <span class="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full bg-yellow-400/15 text-yellow-300 border border-yellow-400/40">
          <svg class="w-3 h-3 shrink-0" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
          ${m.usuario || 'Sistema'}
        </span>
      </td>
      <td class="px-5 py-3 font-medium text-white">${m.facilitador}</td>
      <td class="px-5 py-3 text-blue-100 text-xs">${m.cliente}</td>
      <td class="px-5 py-3"><span class="text-xs font-semibold px-2 py-0.5 rounded bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">${m.segmento}</span></td>
      <td class="px-5 py-3 text-white">${m.accion}</td>
      <td class="px-5 py-3 text-right font-bold text-yellow-400 whitespace-nowrap">$${Number(m.monto || 0).toFixed(2)}</td>
      ${admin ? `
        <td class="px-5 py-3 text-right whitespace-nowrap">
          <button type="button" onclick="borrarMovimiento(${m.id || 'null'})" class="text-[11px] font-bold px-2.5 py-1 rounded bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white border border-red-500/40 transition" title="Solo administrador">
            Borrar
          </button>
        </td>
      ` : ''}
    </tr>
  `).join('');
}
