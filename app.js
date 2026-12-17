// ============================================================================
// LogiPagos | Lógica de Interfaz Modular (Producción Completa - Guardia Estricta)
// ============================================================================

const API_ENDPOINTS = {
  auth: '/api/auth',
  catalogos: '/api/catalogos',
  expedientes: '/api/expedientes',
  upload: '/api/upload',
  tasas: '/api/tasas',
  creditos: '/api/creditos'
};

let cuentasCredito = [];
let abonoModalSaldoMax = 0;

let usuarioActual = null;
let tasasHistorial = [];
let tasaVigente = null;
let expedienteEditandoId = null;
let modalCreditoTarget = null; // { seg, dia }
let creditoSeleccionadoPorTarjeta = {}; // { "traslado_1": { db_id, id, nombre, categoria } }

function obtenerSegmentosActivos(exp) {
  if (Array.isArray(exp.segmentosLista) && exp.segmentosLista.length > 0) {
    return exp.segmentosLista.filter(s => s && s.activo !== false);
  }
  const res = [];
  const s = exp.segmentos || {};
  ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].forEach(tipo => {
    if (s[tipo] && s[tipo].activo) {
      res.push({ ...s[tipo], tipo, diaNumero: s[tipo].diaNumero || 1 });
    }
  });
  return res;
}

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
  try {
    const autorizado = await verificarAutenticacion();
    if (!autorizado) return;

    inicializarFechasPorDefecto();
    inicializarControlesPeriodo();
    await sincronizarDesdeServidor();
    sincronizarSelectoresCatalogos();
    renderCatalogos();
    renderizarBloquesPorDia();
    renderDashboard();
    renderControlFacilitadores();
    renderMovimientos();
  } catch (err) {
    console.error('Error inicializando LogiPagos:', err);
    document.body.classList.remove('hidden');
    if (typeof showToast === 'function') {
      showToast('Error al inicializar la interfaz: ' + (err?.message || 'Revise la consola'), 'error');
    }
  }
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
  const elTasa = document.getElementById('tasa-fecha');
  if (elTasa) elTasa.value = hoy;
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

function construirOpcionesFacilitadores(seleccionado = '') {
  return '<option value="">Seleccione...</option>' + facilitadoresCatalogo.map(f =>
    `<option value="${escaparHtmlAttr(f.nombre)}" data-db-id="${f.db_id || ''}" data-tel="${escaparHtmlAttr(f.telefono)}" data-origen="${escaparHtmlAttr(f.origen)}" ${f.nombre === seleccionado ? 'selected' : ''}>${f.nombre} (${f.origen})</option>`
  ).join('');
}

function construirOpcionesClientes(seleccionado = '') {
  return '<option value="">Seleccione...</option>' + clientesCatalogo.map(c =>
    `<option value="${escaparHtmlAttr(c.nombre)}" data-db-id="${c.db_id || ''}" ${c.nombre === seleccionado ? 'selected' : ''}>${c.nombre} — ${c.zona}</option>`
  ).join('');
}

function construirOpcionesAcciones(seleccionado = '') {
  return '<option value="">Seleccione...</option>' + accionesCatalogo.map(a =>
    `<option value="${escaparHtmlAttr(a.nombre)}" data-db-id="${a.db_id || ''}" ${a.nombre === seleccionado ? 'selected' : ''}>${a.nombre} (${a.duracion})</option>`
  ).join('');
}

function sincronizarSelectoresCatalogos() {
  const selFilFac = document.getElementById('filtro-facilitador');
  if (selFilFac) {
    const prevFilFac = selFilFac.value;
    selFilFac.innerHTML = '<option value="TODOS">Todos los facilitadores</option>' +
      facilitadoresCatalogo.map(f => `<option value="${escaparHtmlAttr(f.nombre)}">${f.nombre}</option>`).join('');
    if (prevFilFac) selFilFac.value = prevFilFac;
  }

  const selFilCli = document.getElementById('filtro-cliente');
  if (selFilCli) {
    const prevFilCli = selFilCli.value;
    selFilCli.innerHTML = '<option value="TODOS">Todos los clientes</option>' +
      clientesCatalogo.map(c => `<option value="${escaparHtmlAttr(c.nombre)}">${c.nombre}</option>`).join('');
    if (prevFilCli) selFilCli.value = prevFilCli;
  }

  document.querySelectorAll('.dia-bloque-dinamico').forEach(bloque => {
    const dia = bloque.getAttribute('data-dia');
    const selF = document.getElementById(`dia-facilitador-${dia}`);
    if (selF) {
      const prev = selF.value;
      selF.innerHTML = construirOpcionesFacilitadores(prev);
    }
    const selC = document.getElementById(`dia-cliente-${dia}`);
    if (selC) {
      const prev = selC.value;
      selC.innerHTML = construirOpcionesClientes(prev);
    }
    const selA = document.getElementById(`dia-accion-${dia}`);
    if (selA) {
      const prev = selA.value;
      selA.innerHTML = construirOpcionesAcciones(prev);
    }
  });
}

function mostrarTelefonoFacilitadorDia(dia) {
  const sel = document.getElementById(`dia-facilitador-${dia}`);
  const telEl = document.getElementById(`dia-facilitador-tel-${dia}`);
  if (!sel || !telEl) return;
  const option = sel.options[sel.selectedIndex];
  const tel = option ? option.getAttribute('data-tel') : '';
  const origen = option ? option.getAttribute('data-origen') : '';
  if (tel || origen) {
    telEl.textContent = `Tel: ${tel} • Origen: ${origen}`;
    telEl.classList.remove('hidden');
    const contCards = document.getElementById(`cards-dia-${dia}`);
    if (contCards && origen) {
      contCards.querySelectorAll('.seg-traslado-origen').forEach(inp => {
        if (!inp.value.trim()) inp.value = origen;
      });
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
  ['dashboard', 'registro', 'control', 'creditos', 'catalogos', 'movimientos'].forEach(t => {
    const v = document.getElementById(`view-${t}`);
    if (v) v.classList.add('hidden');
    const btn = document.getElementById(`nav-${t}`);
    if (btn) {
      btn.classList.remove('tab-active');
      btn.classList.add('tab-inactive');
    }
  });
  const activeView = document.getElementById(`view-${tab}`);
  if (activeView) activeView.classList.remove('hidden');
  const activeBtn = document.getElementById(`nav-${tab}`);
  if (activeBtn) {
    activeBtn.classList.remove('tab-inactive');
    activeBtn.classList.add('tab-active');
  }

  if (tab === 'dashboard') renderDashboard();
  if (tab === 'control') renderControlFacilitadores();
  if (tab === 'creditos') cargarYRenderizarCreditos();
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

// ==================== REGISTRO MULTI-DÍA POR BLOQUES, COMPROBANTES Y SWITCH DE CRÉDITO ====================
function obtenerTipoComprobanteForm() {
  const checked = document.querySelector('input[name="reg-tipo-comprobante"]:checked');
  return checked ? checked.value : 'general';
}

function cambiarTipoComprobanteForm() {
  const modo = obtenerTipoComprobanteForm();
  const wrapGen = document.getElementById('wrap-comprobante-general');
  if (wrapGen) wrapGen.classList.toggle('hidden', modo === 'apartado');

  document.querySelectorAll('.wrap-comp-seg').forEach(el => {
    el.classList.toggle('hidden', modo !== 'apartado');
  });
  document.querySelectorAll('.seg-estatus').forEach(sel => {
    validarCambioEstatusCard(sel);
  });
}

function validarArchivoOperacion() {
  const fileInput = document.getElementById('reg-comprobante-file');
  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');

  if (fileInput && fileInput.files && fileInput.files.length > 0) {
    estadoEl.textContent = `Soporte adjunto: "${fileInput.files[0].name}" — Ya puede marcar apartados como "Pagado".`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium mt-0.5';
    if (btnQuitar) btnQuitar.classList.remove('hidden');
    showToast(`Comprobante general "${fileInput.files[0].name}" adjuntado. Estatus "Pagado" habilitado.`);
  } else {
    quitarArchivoOperacion();
  }
}

function quitarArchivoOperacion() {
  const fileInput = document.getElementById('reg-comprobante-file');
  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');
  if (fileInput) fileInput.value = '';
  if (estadoEl) {
    estadoEl.textContent = 'Sin comprobante — Puede usar "Pendiente" o "En Proceso". Para "Pagado" requiere comprobante.';
    estadoEl.className = 'text-[11px] text-amber-300 mt-0.5';
  }
  if (btnQuitar) btnQuitar.classList.add('hidden');

  document.querySelectorAll('.seg-estatus').forEach(sel => {
    if (sel.value === 'Pagado') sel.value = 'Pendiente';
  });
}

function validarArchivoCard(seg, dia) {
  const key = `${seg}_${dia}`;
  const fileInput = document.getElementById(`comp-file-${key}`);
  const estadoEl = document.getElementById(`comp-estado-${key}`);
  const sel = document.getElementById(`estatus-${key}`);
  if (!fileInput || !estadoEl) return;

  if (fileInput.files && fileInput.files.length > 0) {
    estadoEl.textContent = `Soporte adjunto: "${fileInput.files[0].name}" — Estatus "Pagado" habilitado.`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium';
  } else {
    estadoEl.textContent = 'Sin comprobante — Puede usar "Pendiente" o "En Proceso". Para "Pagado" requiere comprobante.';
    estadoEl.className = 'text-[11px] text-amber-300';
    if (sel && sel.value === 'Pagado') sel.value = 'Pendiente';
  }
}

function validarCambioEstatusCard(selectEl) {
  if (!selectEl || selectEl.value !== 'Pagado') return;
  const modo = obtenerTipoComprobanteForm();
  const seg = selectEl.getAttribute('data-seg');
  const dia = parseInt(selectEl.getAttribute('data-dia'), 10) || 1;
  const key = `${seg}_${dia}`;
  const expEdit = expedienteEditandoId ? expedientes.find(e => e.id === expedienteEditandoId) : null;

  if (modo === 'apartado') {
    const segInput = document.getElementById(`comp-file-${key}`);
    const tieneNuevoSeg = Boolean(segInput && segInput.files && segInput.files.length > 0);
    const segPrev = expEdit ? obtenerSegmentosActivos(expEdit).find(x => x.tipo === seg && (x.diaNumero || 1) === dia) : null;
    const tienePrevioSeg = Boolean(segPrev && segPrev.comprobanteUrl);
    if (!tieneNuevoSeg && !tienePrevioSeg) {
      selectEl.value = 'En Proceso';
      showToast(`Para marcar como "Pagado", adjunte primero el comprobante de ${seg} (Día ${dia}). Puede dejarlo en "En Proceso".`, 'error');
    }
  } else {
    const fileInput = document.getElementById('reg-comprobante-file');
    const tieneNuevo = Boolean(fileInput && fileInput.files && fileInput.files.length > 0);
    const tienePrevio = Boolean(expEdit && expEdit.comprobanteUrl);
    if (!tieneNuevo && !tienePrevio) {
      selectEl.value = 'En Proceso';
      showToast('Para marcar como "Pagado", adjunte primero el Comprobante General. Puede dejarlo en "En Proceso".', 'error');
    }
  }
}

function sumarDiasISO(fechaStr, diasASumar) {
  const base = fechaStr || new Date().toISOString().split('T')[0];
  const d = new Date(`${base}T00:00:00Z`);
  if (isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
  d.setUTCDate(d.getUTCDate() + diasASumar);
  return d.toISOString().split('T')[0];
}

function sumarUnDiaISO(fechaStr) {
  return sumarDiasISO(fechaStr, 1);
}

// ==================== SWITCH DE CRÉDITO Y MODAL FLOTANTE ====================
function renderBloqueSwitchCredito(seg, dia) {
  const key = `${seg}_${dia}`;
  const prov = creditoSeleccionadoPorTarjeta[key] || null;
  const checked = Boolean(prov);

  return `
    <div class="pt-3 border-t border-[#1e3a6e] flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0b172a]/70 -mx-5 -mb-5 px-5 py-3 rounded-b-xl">
      <label class="inline-flex items-center gap-2.5 cursor-pointer select-none">
        <div class="relative">
          <input type="checkbox" id="switch-credito-${key}" ${checked ? 'checked' : ''} onchange="onToggleSwitchCredito('${seg}', ${dia}, this.checked)" class="sr-only peer" />
          <div class="w-9 h-5 bg-[#1e3a6e] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500"></div>
        </div>
        <span class="text-xs font-bold ${checked ? 'text-emerald-300' : 'text-blue-200'}">Crédito</span>
      </label>

      <div id="info-credito-${key}" class="flex items-center gap-2 ${checked ? '' : 'hidden'}">
        <span class="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/40 truncate max-w-[200px]" id="label-credito-${key}">
          ${prov ? `A crédito: ${prov.nombre}` : ''}
        </span>
        <button type="button" onclick="abrirModalCredito('${seg}', ${dia})" class="text-[11px] font-semibold text-yellow-300 hover:text-yellow-200 underline shrink-0">
          Cambiar
        </button>
      </div>
    </div>
  `;
}

function onToggleSwitchCredito(seg, dia, encendido) {
  const key = `${seg}_${dia}`;
  if (encendido) {
    abrirModalCredito(seg, dia);
  } else {
    delete creditoSeleccionadoPorTarjeta[key];
    actualizarBadgeCreditoTarjeta(seg, dia);
  }
}

function actualizarBadgeCreditoTarjeta(seg, dia) {
  const key = `${seg}_${dia}`;
  const prov = creditoSeleccionadoPorTarjeta[key] || null;
  const sw = document.getElementById(`switch-credito-${key}`);
  const info = document.getElementById(`info-credito-${key}`);
  const lbl = document.getElementById(`label-credito-${key}`);
  if (sw) sw.checked = Boolean(prov);
  if (info) info.classList.toggle('hidden', !prov);
  if (lbl) lbl.textContent = prov ? `A crédito: ${prov.nombre}` : '';
}

function abrirModalCredito(seg, dia) {
  modalCreditoTarget = { seg, dia };
  const modal = document.getElementById('modal-credito');
  const sub = document.getElementById('modal-credito-subtitulo');
  const busc = document.getElementById('modal-credito-buscar');
  const nombresSeg = { traslado: 'Traslado', hospedaje: 'Hospedaje', viaticos: 'Viáticos', alimentacion: 'Alimentación' };
  if (sub) sub.textContent = `Seleccione el proveedor de crédito para ${nombresSeg[seg] || seg} (Día ${dia}).`;
  if (busc) busc.value = '';
  filtrarModalCredito();
  if (modal) modal.classList.remove('hidden');
  if (busc) setTimeout(() => busc.focus(), 50);
}

function filtrarModalCredito() {
  const cont = document.getElementById('modal-credito-lista');
  const q = norm(document.getElementById('modal-credito-buscar')?.value.trim() || '');
  if (!cont) return;

  const filtrados = creditosCatalogo.filter(c => {
    if (!q) return true;
    return norm(`${c.nombre} ${c.telefono} ${c.categoria} ${c.notas}`).includes(q);
  });

  if (filtrados.length === 0) {
    cont.innerHTML = `
      <div class="p-5 text-center rounded-lg bg-[#0b172a] border border-[#1e3a6e] space-y-1">
        <p class="text-xs font-semibold text-white">No hay proveedores de crédito disponibles</p>
        <p class="text-[11px] text-blue-200">Registre primero las personas o empresas en Catálogos → Crédito (Proveedores).</p>
      </div>
    `;
    return;
  }

  cont.innerHTML = filtrados.map(cr => `
    <button type="button" onclick="seleccionarProveedorCredito(${cr.db_id || 0})" class="w-full text-left p-3 rounded-lg bg-[#0b172a] hover:bg-[#172e54] border border-[#1e3a6e] hover:border-emerald-400/60 transition flex items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-sm font-bold text-white truncate">${cr.nombre}</span>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">${cr.categoria || 'General'}</span>
        </div>
        <p class="text-xs text-blue-200 mt-0.5">Tel: ${cr.telefono}${cr.notas ? ` • ${cr.notas}` : ''}</p>
      </div>
      <span class="text-xs font-bold text-emerald-300 shrink-0">Elegir →</span>
    </button>
  `).join('');
}

function seleccionarProveedorCredito(dbId) {
  if (!modalCreditoTarget) return;
  const prov = creditosCatalogo.find(c => Number(c.db_id) === Number(dbId));
  if (!prov) {
    showToast('No se encontró el proveedor seleccionado.', 'error');
    return;
  }
  const { seg, dia } = modalCreditoTarget;
  const key = `${seg}_${dia}`;
  creditoSeleccionadoPorTarjeta[key] = {
    db_id: prov.db_id,
    id: prov.id,
    nombre: prov.nombre,
    categoria: prov.categoria || 'General'
  };
  actualizarBadgeCreditoTarjeta(seg, dia);
  cerrarModalCredito(false);
  showToast(`Crédito asignado a "${prov.nombre}" para ${seg} (Día ${dia}).`);
}

function cerrarModalCredito(cancelado = false) {
  const modal = document.getElementById('modal-credito');
  if (modal) modal.classList.add('hidden');
  if (cancelado && modalCreditoTarget) {
    const { seg, dia } = modalCreditoTarget;
    const key = `${seg}_${dia}`;
    if (!creditoSeleccionadoPorTarjeta[key]) {
      const sw = document.getElementById(`switch-credito-${key}`);
      if (sw) sw.checked = false;
    }
  }
  modalCreditoTarget = null;
}

// ==================== RENDERIZADOR DINÁMICO DE BLOQUES COMPLETOS POR DÍA ====================
function capturarEstadoBloquesActuales() {
  const diasMap = {};
  const cardsMap = {};

  document.querySelectorAll('.dia-bloque-dinamico').forEach(bloque => {
    const dia = parseInt(bloque.getAttribute('data-dia'), 10) || 1;
    diasMap[dia] = {
      fecha: document.getElementById(`dia-fecha-${dia}`)?.value || '',
      facilitador: document.getElementById(`dia-facilitador-${dia}`)?.value || '',
      accion: document.getElementById(`dia-accion-${dia}`)?.value || '',
      cliente: document.getElementById(`dia-cliente-${dia}`)?.value || '',
      lugar: document.getElementById(`dia-lugar-${dia}`)?.value || '',
      checks: {
        traslado: Boolean(document.getElementById(`chk-dia-${dia}-traslado`)?.checked),
        hospedaje: Boolean(document.getElementById(`chk-dia-${dia}-hospedaje`)?.checked),
        viaticos: Boolean(document.getElementById(`chk-dia-${dia}-viaticos`)?.checked),
        alimentacion: Boolean(document.getElementById(`chk-dia-${dia}-alimentacion`)?.checked)
      }
    };
  });

  document.querySelectorAll('.seg-card-dinamica').forEach(card => {
    const seg = card.getAttribute('data-seg');
    const dia = parseInt(card.getAttribute('data-dia'), 10) || 1;
    const key = `${seg}_${dia}`;
    const estatus = card.querySelector('.seg-estatus')?.value || 'Pendiente';

    if (seg === 'traslado') {
      cardsMap[key] = {
        origen: card.querySelector('.seg-traslado-origen')?.value || '',
        destino: card.querySelector('.seg-traslado-destino')?.value || '',
        chofer: card.querySelector('.seg-traslado-chofer')?.value || '',
        fechaInicio: card.querySelector('.seg-traslado-f-ini')?.value || '',
        fechaFin: card.querySelector('.seg-traslado-f-fin')?.value || '',
        costo: card.querySelector('.seg-costo-input')?.value || '',
        estatus
      };
    } else if (seg === 'hospedaje') {
      cardsMap[key] = {
        lugar: card.querySelector('.seg-hospedaje-lugar')?.value || '',
        fechaInicio: card.querySelector('.seg-hospedaje-f-ini')?.value || '',
        fechaFin: card.querySelector('.seg-hospedaje-f-fin')?.value || '',
        costo: card.querySelector('.seg-costo-input')?.value || '',
        estatus
      };
    } else if (seg === 'viaticos') {
      const items = [];
      card.querySelectorAll('.viatico-row').forEach(row => {
        items.push({
          concepto: row.querySelector('.v-concepto')?.value || '',
          costo: row.querySelector('.v-costo')?.value || ''
        });
      });
      cardsMap[key] = {
        fechaInicio: card.querySelector('.seg-viaticos-f-ini')?.value || '',
        fechaFin: card.querySelector('.seg-viaticos-f-fin')?.value || '',
        items,
        estatus
      };
    } else if (seg === 'alimentacion') {
      const dias = [];
      card.querySelectorAll('.alim-day-row').forEach(row => {
        dias.push({
          fecha: row.querySelector('.alim-fecha')?.value || '',
          desayuno: row.querySelector('.alim-des')?.value || '',
          almuerzo: row.querySelector('.alim-alm')?.value || '',
          cena: row.querySelector('.alim-cen')?.value || ''
        });
      });
      cardsMap[key] = { dias, estatus };
    }
  });

  return { diasMap, cardsMap };
}

function construirHtmlCardSegmento(seg, dia, d, fechaDia, origenFac, modoComp, cantDias) {
  const key = `${seg}_${dia}`;
  const etiquetaDia = cantDias > 1 ? ` — Día ${dia}` : '';
  const badgeDia = cantDias > 1
    ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-yellow-400 text-slate-950">Día ${dia} de ${cantDias}</span>`
    : `<span class="text-xs font-medium px-2.5 py-0.5 rounded-full bg-yellow-400/15 text-yellow-300 border border-yellow-400/30">Área Independiente</span>`;

  const bloqueCompSeg = `
    <div class="wrap-comp-seg ${modoComp === 'apartado' ? '' : 'hidden'} pt-2 border-t border-[#1e3a6e] space-y-1.5">
      <label class="block text-xs font-semibold text-yellow-300">Comprobante de ${seg.charAt(0).toUpperCase() + seg.slice(1)}${etiquetaDia} (PDF / Imagen)</label>
      <input type="file" id="comp-file-${key}" accept=".pdf,.png,.jpg,.jpeg" onchange="validarArchivoCard('${seg}', ${dia})" class="block w-full text-xs text-blue-200 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-yellow-400 file:text-slate-950 hover:file:bg-yellow-300 cursor-pointer">
      <p id="comp-estado-${key}" class="text-[11px] ${d.comprobanteNombre ? 'text-emerald-300 font-medium' : 'text-amber-300'}">${d.comprobanteNombre ? `Soporte actual: "${d.comprobanteNombre}" (suba otro para reemplazar).` : 'Sin comprobante — Puede usar "Pendiente" o "En Proceso". Para "Pagado" requiere comprobante.'}</p>
    </div>`;

  const selectEstatus = `
    <select id="estatus-${key}" data-seg="${seg}" data-dia="${dia}" onchange="validarCambioEstatusCard(this)" class="seg-estatus w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
      <option value="Pendiente" ${(d.estatus || 'Pendiente') === 'Pendiente' ? 'selected' : ''}>Pendiente</option>
      <option value="En Proceso" ${d.estatus === 'En Proceso' ? 'selected' : ''}>En Proceso</option>
      <option value="Pagado" ${d.estatus === 'Pagado' ? 'selected' : ''}>Pagado</option>
    </select>`;

  if (seg === 'traslado') {
    return `
      <div class="card p-5 space-y-4 border-t-4 border-t-yellow-400 seg-card-dinamica" data-seg="traslado" data-dia="${dia}">
        <div class="flex items-center justify-between gap-2">
          <h4 class="font-bold text-white">Traslado${etiquetaDia}</h4>
          ${badgeDia}
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Punto de Origen *</label>
            <input type="text" value="${escaparHtmlAttr(d.origen !== undefined ? d.origen : origenFac)}" placeholder="Ej. El Tigre" class="seg-traslado-origen w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Punto de Llegada *</label>
            <input type="text" value="${escaparHtmlAttr(d.destino || '')}" placeholder="Ej. Anaco" class="seg-traslado-destino w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
        </div>
        <div>
          <label class="block text-xs font-medium text-blue-100 mb-1">Nombre del Chofer *</label>
          <input type="text" value="${escaparHtmlAttr(d.chofer || '')}" placeholder="Ej. Sr. José Gregorio Pérez" class="seg-traslado-chofer w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha de Salida *</label>
            <input type="date" value="${d.fechaInicio || fechaDia}" class="seg-traslado-f-ini w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha de Llegada *</label>
            <input type="date" value="${d.fechaFin || fechaDia}" class="seg-traslado-f-fin w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
        </div>
        <div class="pt-2 border-t border-[#1e3a6e] grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Costo Traslado ($) *</label>
            <input type="number" step="0.01" min="0" value="${d.costo !== undefined ? d.costo : ''}" placeholder="0.00" oninput="actualizarTotalFormulario()" class="seg-costo-input w-full rounded-lg border border-[#234580] bg-[#0b172a] text-yellow-300 placeholder-blue-300/40 px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Estatus</label>
            ${selectEstatus}
          </div>
        </div>
        ${bloqueCompSeg}
        ${renderBloqueSwitchCredito('traslado', dia)}
      </div>`;
  }

  if (seg === 'hospedaje') {
    return `
      <div class="card p-5 space-y-4 border-t-4 border-t-yellow-400 seg-card-dinamica" data-seg="hospedaje" data-dia="${dia}">
        <div class="flex items-center justify-between gap-2">
          <h4 class="font-bold text-white">Hospedaje${etiquetaDia}</h4>
          ${badgeDia}
        </div>
        <div>
          <label class="block text-xs font-medium text-blue-100 mb-1">Lugar de Hospedaje *</label>
          <input type="text" value="${escaparHtmlAttr(d.lugar || '')}" placeholder="Ej. Hotel Eurobuilding / Posada Ejecutiva" class="seg-hospedaje-lugar w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha de Ingreso *</label>
            <input type="date" value="${d.fechaInicio || fechaDia}" class="seg-hospedaje-f-ini w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha de Egreso *</label>
            <input type="date" value="${d.fechaFin || fechaDia}" class="seg-hospedaje-f-fin w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
        </div>
        <div class="pt-2 border-t border-[#1e3a6e] grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Costo Hospedaje ($) *</label>
            <input type="number" step="0.01" min="0" value="${d.costo !== undefined ? d.costo : ''}" placeholder="0.00" oninput="actualizarTotalFormulario()" class="seg-costo-input w-full rounded-lg border border-[#234580] bg-[#0b172a] text-yellow-300 placeholder-blue-300/40 px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Estatus</label>
            ${selectEstatus}
          </div>
        </div>
        ${bloqueCompSeg}
        ${renderBloqueSwitchCredito('hospedaje', dia)}
      </div>`;
  }

  if (seg === 'viaticos') {
    const itemsInit = (Array.isArray(d.items) && d.items.length > 0) ? d.items : [{ concepto: 'Peajes / Movilidad local', costo: '' }];
    const rowsHtml = itemsInit.map(it => `
      <div class="flex items-center gap-2 viatico-row">
        <input type="text" placeholder="Concepto (ej. Peaje, Taxi, Material)" value="${escaparHtmlAttr(it.concepto || '')}" class="v-concepto flex-1 rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-yellow-400">
        <input type="number" step="0.01" min="0" placeholder="0.00" value="${it.costo !== undefined ? it.costo : ''}" oninput="actualizarTotalFormulario()" class="v-costo w-24 rounded-lg border border-[#234580] bg-[#0b172a] text-yellow-300 placeholder-blue-300/40 px-2.5 py-1.5 text-xs text-right font-bold focus:outline-none focus:ring-2 focus:ring-yellow-400">
        <button type="button" onclick="this.parentElement.remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1.5 py-1 text-xs font-bold" title="Eliminar fila">✕</button>
      </div>`).join('');

    return `
      <div class="card p-5 space-y-4 border-t-4 border-t-yellow-400 seg-card-dinamica" data-seg="viaticos" data-dia="${dia}">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h4 class="font-bold text-white">Viáticos${etiquetaDia}</h4>
            <p class="text-xs text-blue-200">Conceptos variables y fechas de cobertura</p>
          </div>
          <button type="button" onclick="agregarFilaViaticoEn('viaticos-lista-${dia}')" class="text-xs font-bold bg-yellow-400/15 text-yellow-300 hover:bg-yellow-400/25 px-2.5 py-1.5 rounded-lg border border-yellow-400/40 transition shrink-0">
            + Concepto
          </button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha Inicio *</label>
            <input type="date" value="${d.fechaInicio || fechaDia}" class="seg-viaticos-f-ini w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Fecha Final *</label>
            <input type="date" value="${d.fechaFin || fechaDia}" class="seg-viaticos-f-fin w-full rounded-lg border border-[#234580] bg-[#0b172a] text-white px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-yellow-400">
          </div>
        </div>
        <div id="viaticos-lista-${dia}" class="space-y-2">${rowsHtml}</div>
        <div class="pt-2 border-t border-[#1e3a6e] grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div class="flex justify-between items-center bg-[#0b172a] border border-[#1e3a6e] px-3 py-2 rounded-lg text-xs font-semibold text-white">
            <span>Subtotal:</span>
            <span class="seg-viaticos-subtotal text-sm text-yellow-400 font-bold">$0.00</span>
          </div>
          <div>
            <label class="block text-xs font-medium text-blue-100 mb-1">Estatus</label>
            ${selectEstatus}
          </div>
        </div>
        ${bloqueCompSeg}
        ${renderBloqueSwitchCredito('viaticos', dia)}
      </div>`;
  }

  const diasInit = (Array.isArray(d.dias) && d.dias.length > 0) ? d.dias : [{ fecha: fechaDia, desayuno: '', almuerzo: '', cena: '' }];
  const rowsAlimHtml = diasInit.map(rowD => `
    <div class="grid grid-cols-12 gap-1.5 items-center bg-[#0b172a]/70 p-2 rounded-lg border border-[#1e3a6e] alim-day-row">
      <div class="col-span-12 sm:col-span-4">
        <input type="date" value="${rowD.fecha || fechaDia}" class="alim-fecha w-full rounded border border-[#234580] bg-[#0b172a] text-white px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-yellow-400">
      </div>
      <div class="col-span-3 sm:col-span-2">
        <input type="number" step="0.01" min="0" placeholder="Des." title="Desayuno ($)" value="${rowD.desayuno || ''}" oninput="actualizarTotalFormulario()" class="alim-des w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
      </div>
      <div class="col-span-3 sm:col-span-2">
        <input type="number" step="0.01" min="0" placeholder="Alm." title="Almuerzo ($)" value="${rowD.almuerzo || ''}" oninput="actualizarTotalFormulario()" class="alim-alm w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
      </div>
      <div class="col-span-3 sm:col-span-2">
        <input type="number" step="0.01" min="0" placeholder="Cen." title="Cena ($)" value="${rowD.cena || ''}" oninput="actualizarTotalFormulario()" class="alim-cen w-full rounded border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-1.5 py-1 text-xs text-right focus:outline-none focus:ring-1 focus:ring-yellow-400">
      </div>
      <div class="col-span-3 sm:col-span-2 flex items-center justify-end gap-1">
        <span class="alim-row-total text-[11px] font-bold text-yellow-300">$0.00</span>
        <button type="button" onclick="this.closest('.alim-day-row').remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1 text-xs font-bold" title="Eliminar fila">✕</button>
      </div>
    </div>`).join('');

  return `
    <div class="card p-5 space-y-4 border-t-4 border-t-yellow-400 seg-card-dinamica" data-seg="alimentacion" data-dia="${dia}">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h4 class="font-bold text-white">Alimentación${etiquetaDia}</h4>
          <p class="text-xs text-blue-200">Cargue desayuno, almuerzo o cena según corresponda</p>
        </div>
        <button type="button" onclick="agregarFilaAlimentacionEn('alim-lista-${dia}', ${dia})" class="text-xs font-bold bg-yellow-400/15 text-yellow-300 hover:bg-yellow-400/25 px-2.5 py-1.5 rounded-lg border border-yellow-400/40 transition shrink-0">
          + Fila
        </button>
      </div>
      <div class="hidden sm:grid sm:grid-cols-12 gap-2 px-1 text-[11px] font-semibold text-blue-200 uppercase">
        <div class="col-span-4">Fecha</div>
        <div class="col-span-2 text-right">Des.</div>
        <div class="col-span-2 text-right">Alm.</div>
        <div class="col-span-2 text-right">Cen.</div>
        <div class="col-span-2 text-right">Total</div>
      </div>
      <div id="alim-lista-${dia}" class="space-y-2">${rowsAlimHtml}</div>
      <div class="pt-2 border-t border-[#1e3a6e] grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
        <div class="flex justify-between items-center bg-[#0b172a] border border-[#1e3a6e] px-3 py-2 rounded-lg text-xs font-semibold text-white">
          <span>Subtotal:</span>
          <span class="seg-alim-subtotal text-sm text-yellow-400 font-bold">$0.00</span>
        </div>
        <div>
          <label class="block text-xs font-medium text-blue-100 mb-1">Estatus</label>
          ${selectEstatus}
        </div>
      </div>
      ${bloqueCompSeg}
      ${renderBloqueSwitchCredito('alimentacion', dia)}
    </div>`;
}

function renderizarCardsDeDia(dia, cardsPrevio = null) {
  const contCards = document.getElementById(`cards-dia-${dia}`);
  if (!contCards) return;

  const estadoCards = cardsPrevio || capturarEstadoBloquesActuales().cardsMap;
  const cantDias = Math.max(1, Math.min(30, parseInt(document.getElementById('reg-cantidad-dias')?.value, 10) || 1));
  const fechaDia = document.getElementById(`dia-fecha-${dia}`)?.value || new Date().toISOString().split('T')[0];
  const modoComp = obtenerTipoComprobanteForm();
  const selFac = document.getElementById(`dia-facilitador-${dia}`);
  const origenFac = selFac && selFac.options[selFac.selectedIndex]
    ? (selFac.options[selFac.selectedIndex].getAttribute('data-origen') || '')
    : '';

  const activos = ['traslado', 'hospedaje', 'viaticos', 'alimentacion'].filter(seg => {
    const chk = document.getElementById(`chk-dia-${dia}-${seg}`);
    return chk && chk.checked;
  });

  if (activos.length === 0) {
    contCards.innerHTML = `<div class="lg:col-span-2 card p-5 text-center text-xs text-blue-200">Sin apartados marcados para el Día ${dia}.</div>`;
    actualizarTotalFormulario();
    return;
  }

  contCards.innerHTML = activos
    .map(seg => construirHtmlCardSegmento(seg, dia, estadoCards[`${seg}_${dia}`] || {}, fechaDia, origenFac, modoComp, cantDias))
    .join('');

  actualizarTotalFormulario();
}

function renderizarBloquesPorDia(datosIniciales = null) {
  const cont = document.getElementById('contenedor-bloques-dias');
  if (!cont) return;

  const capturado = datosIniciales || capturarEstadoBloquesActuales();
  const diasMap = capturado.diasMap || {};
  const cardsMap = capturado.cardsMap || {};

  const cantDias = Math.max(1, Math.min(30, parseInt(document.getElementById('reg-cantidad-dias')?.value, 10) || 1));
  const hoy = new Date().toISOString().split('T')[0];
  const fechaDia1 = diasMap[1]?.fecha || hoy;
  const facDia1 = diasMap[1]?.facilitador || '';
  const cliDia1 = diasMap[1]?.cliente || '';
  const lugDia1 = diasMap[1]?.lugar || '';

  let htmlBloques = '';

  for (let dia = 1; dia <= cantDias; dia++) {
    const info = diasMap[dia] || {};
    const fechaVal = info.fecha || sumarDiasISO(fechaDia1, dia - 1);
    const facVal = info.facilitador !== undefined ? info.facilitador : (dia > 1 ? facDia1 : '');
    const accVal = info.accion || '';
    const cliVal = info.cliente !== undefined ? info.cliente : (dia > 1 ? cliDia1 : '');
    const lugVal = info.lugar !== undefined ? info.lugar : (dia > 1 ? lugDia1 : '');
    const chks = info.checks || { traslado: true, hospedaje: true, viaticos: true, alimentacion: true };

    const tituloDia = cantDias > 1
      ? `Día ${dia} de ${cantDias} — Datos de la Asignación`
      : '1. Datos de la Asignación';

    htmlBloques += `
      <div class="space-y-5 dia-bloque-dinamico ${dia > 1 ? 'pt-6 border-t-2 border-dashed border-yellow-400/40' : ''}" data-dia="${dia}">
        <div class="card p-6 space-y-4 border-t-4 ${dia === 1 ? 'border-t-yellow-400' : 'border-t-sky-400'}">
          <div class="flex items-center justify-between gap-2">
            <h3 class="text-sm font-bold ${dia === 1 ? 'text-yellow-400' : 'text-sky-300'} uppercase tracking-wider">${tituloDia}</h3>
            ${cantDias > 1 ? `<span class="text-xs font-bold px-2.5 py-0.5 rounded-full bg-yellow-400 text-slate-950">Día ${dia}</span>` : ''}
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div>
              <label class="block text-xs font-semibold text-white mb-1">Fecha *</label>
              <input type="date" id="dia-fecha-${dia}" value="${fechaVal}" required class="w-full rounded-lg border-[#234580] border px-3 py-2 text-sm bg-[#0b172a] text-white focus:outline-none focus:ring-2 focus:ring-yellow-400" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-white mb-1">Facilitador (Precargado) *</label>
              <select id="dia-facilitador-${dia}" required onchange="mostrarTelefonoFacilitadorDia(${dia})" class="w-full rounded-lg border-[#234580] border px-3 py-2 text-sm bg-[#0b172a] text-white focus:outline-none focus:ring-2 focus:ring-yellow-400">
                ${construirOpcionesFacilitadores(facVal)}
              </select>
              <p id="dia-facilitador-tel-${dia}" class="text-[11px] text-yellow-300 font-medium mt-1 hidden"></p>
            </div>
            <div>
              <label class="block text-xs font-semibold text-white mb-1">Acción de Formación *</label>
              <select id="dia-accion-${dia}" required class="w-full rounded-lg border-[#234580] border px-3 py-2 text-sm bg-[#0b172a] text-white focus:outline-none focus:ring-2 focus:ring-yellow-400">
                ${construirOpcionesAcciones(accVal)}
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-white mb-1">Cliente *</label>
              <select id="dia-cliente-${dia}" required class="w-full rounded-lg border-[#234580] border px-3 py-2 text-sm bg-[#0b172a] text-white focus:outline-none focus:ring-2 focus:ring-yellow-400">
                ${construirOpcionesClientes(cliVal)}
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-white mb-1">Lugar *</label>
              <input type="text" id="dia-lugar-${dia}" value="${escaparHtmlAttr(lugVal)}" required placeholder="Ej. Anaco / Macolla 7" class="w-full rounded-lg border-[#234580] border px-3 py-2 text-sm bg-[#0b172a] text-white placeholder-blue-300/40 focus:outline-none focus:ring-2 focus:ring-yellow-400" />
            </div>
          </div>

          <div class="pt-3 border-t border-[#1e3a6e]">
            <span class="block text-xs font-semibold text-white mb-2">Apartados que aplican para el Día ${dia}:</span>
            <div class="flex flex-wrap gap-3">
              <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#234580] bg-[#0b172a] cursor-pointer text-sm text-white">
                <input type="checkbox" id="chk-dia-${dia}-traslado" ${chks.traslado ? 'checked' : ''} onchange="renderizarCardsDeDia(${dia})" class="rounded accent-yellow-400">
                <span>Traslado</span>
              </label>
              <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#234580] bg-[#0b172a] cursor-pointer text-sm text-white">
                <input type="checkbox" id="chk-dia-${dia}-hospedaje" ${chks.hospedaje ? 'checked' : ''} onchange="renderizarCardsDeDia(${dia})" class="rounded accent-yellow-400">
                <span>Hospedaje</span>
              </label>
              <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#234580] bg-[#0b172a] cursor-pointer text-sm text-white">
                <input type="checkbox" id="chk-dia-${dia}-viaticos" ${chks.viaticos ? 'checked' : ''} onchange="renderizarCardsDeDia(${dia})" class="rounded accent-yellow-400">
                <span>Viáticos</span>
              </label>
              <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#234580] bg-[#0b172a] cursor-pointer text-sm text-white">
                <input type="checkbox" id="chk-dia-${dia}-alimentacion" ${chks.alimentacion ? 'checked' : ''} onchange="renderizarCardsDeDia(${dia})" class="rounded accent-yellow-400">
                <span>Alimentación</span>
              </label>
            </div>
          </div>
        </div>

        <div id="cards-dia-${dia}" class="grid grid-cols-1 lg:grid-cols-2 gap-6"></div>
      </div>
    `;
  }

  cont.innerHTML = htmlBloques;

  for (let dia = 1; dia <= cantDias; dia++) {
    mostrarTelefonoFacilitadorDia(dia);
    renderizarCardsDeDia(dia, cardsMap);
  }
}

function agregarFilaViaticoEn(listaId, concepto = '', costo = '') {
  const lista = document.getElementById(listaId);
  if (!lista) return;
  const row = document.createElement('div');
  row.className = 'flex items-center gap-2 viatico-row';
  row.innerHTML = `
    <input type="text" placeholder="Concepto (ej. Peaje, Taxi, Material)" value="${escaparHtmlAttr(concepto)}" class="v-concepto flex-1 rounded-lg border border-[#234580] bg-[#0b172a] text-white placeholder-blue-300/40 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-yellow-400">
    <input type="number" step="0.01" min="0" placeholder="0.00" value="${costo}" oninput="actualizarTotalFormulario()" class="v-costo w-24 rounded-lg border border-[#234580] bg-[#0b172a] text-yellow-300 placeholder-blue-300/40 px-2.5 py-1.5 text-xs text-right font-bold focus:outline-none focus:ring-2 focus:ring-yellow-400">
    <button type="button" onclick="this.parentElement.remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1.5 py-1 text-xs font-bold" title="Eliminar fila">✕</button>
  `;
  lista.appendChild(row);
}

function agregarFilaAlimentacionEn(listaId, diaNum = 1, fecha = '', des = '', alm = '', cen = '') {
  const lista = document.getElementById(listaId);
  if (!lista) return;
  let fechaSugerida = fecha;
  if (!fechaSugerida) {
    const prevFechas = lista.querySelectorAll('.alim-fecha');
    if (prevFechas.length > 0 && prevFechas[prevFechas.length - 1].value) {
      fechaSugerida = sumarUnDiaISO(prevFechas[prevFechas.length - 1].value);
    } else {
      fechaSugerida = document.getElementById(`dia-fecha-${diaNum}`)?.value || new Date().toISOString().split('T')[0];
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
      <button type="button" onclick="this.closest('.alim-day-row').remove(); actualizarTotalFormulario();" class="text-blue-200 hover:text-yellow-400 px-1 text-xs font-bold" title="Eliminar fila">✕</button>
    </div>
  `;
  lista.appendChild(row);
  actualizarTotalFormulario();
}

function actualizarTotalFormulario() {
  let total = 0;
  document.querySelectorAll('.seg-card-dinamica').forEach(card => {
    const seg = card.getAttribute('data-seg');
    if (seg === 'traslado' || seg === 'hospedaje') {
      total += parseFloat(card.querySelector('.seg-costo-input')?.value) || 0;
    } else if (seg === 'viaticos') {
      let subV = 0;
      card.querySelectorAll('.v-costo').forEach(inp => subV += parseFloat(inp.value) || 0);
      const elSub = card.querySelector('.seg-viaticos-subtotal');
      if (elSub) elSub.textContent = `$${subV.toFixed(2)}`;
      total += subV;
    } else if (seg === 'alimentacion') {
      let subA = 0;
      card.querySelectorAll('.alim-day-row').forEach(row => {
        const d = parseFloat(row.querySelector('.alim-des')?.value) || 0;
        const a = parseFloat(row.querySelector('.alim-alm')?.value) || 0;
        const c = parseFloat(row.querySelector('.alim-cen')?.value) || 0;
        const rowSum = d + a + c;
        const elRow = row.querySelector('.alim-row-total');
        if (elRow) elRow.textContent = `$${rowSum.toFixed(2)}`;
        subA += rowSum;
      });
      const elSubA = card.querySelector('.seg-alim-subtotal');
      if (elSubA) elSubA.textContent = `$${subA.toFixed(2)}`;
      total += subA;
    }
  });
  const totalEl = document.getElementById('form-total-general');
  if (totalEl) totalEl.textContent = `$${total.toFixed(2)}`;
}

function obtenerFechaHoraActual() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function editarExpediente(expId) {
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;

  expedienteEditandoId = exp.id;
  creditoSeleccionadoPorTarjeta = {};

  document.getElementById('edicion-codigo-label').textContent = exp.id;
  document.getElementById('banner-edicion').classList.remove('hidden');
  document.getElementById('btn-submit-registro').textContent = `Guardar Cambios (${exp.id})`;

  const cantDias = Math.max(1, parseInt(exp.cantidadDias, 10) || 1);
  document.getElementById('reg-cantidad-dias').value = cantDias;
  document.getElementById('reg-tasa-dolar').value = exp.tasaDolar > 0 ? Number(exp.tasaDolar).toFixed(2) : '';

  const modoExp = exp.tipoComprobante === 'apartado' ? 'apartado' : 'general';
  const radioModo = document.querySelector(`input[name="reg-tipo-comprobante"][value="${modoExp}"]`);
  if (radioModo) radioModo.checked = true;

  const estadoEl = document.getElementById('reg-comprobante-estado');
  const btnQuitar = document.getElementById('btn-quitar-comprobante');
  document.getElementById('reg-comprobante-file').value = '';
  if (exp.comprobanteNombre && exp.comprobanteUrl) {
    estadoEl.textContent = `Soporte actual: "${exp.comprobanteNombre}" (suba otro solo si desea reemplazarlo).`;
    estadoEl.className = 'text-[11px] text-emerald-300 font-medium mt-0.5';
    btnQuitar.classList.add('hidden');
  } else {
    estadoEl.textContent = 'Sin comprobante — Puede usar "Pendiente" o "En Proceso". Para "Pagado" requiere comprobante.';
    estadoEl.className = 'text-[11px] text-amber-300 mt-0.5';
    btnQuitar.classList.add('hidden');
  }

  const segsActivos = obtenerSegmentosActivos(exp);
  const diasMap = {};
  const cardsMap = {};

  for (let dia = 1; dia <= cantDias; dia++) {
    const segsDia = segsActivos.filter(s => (s.diaNumero || 1) === dia);
    const ref = segsDia[0] || {};
    diasMap[dia] = {
      fecha: ref.fechaDia || sumarDiasISO(exp.fechaAsignacion, dia - 1),
      facilitador: ref.facilitadorDia || exp.facilitador || '',
      accion: ref.accionDia || exp.accion || '',
      cliente: ref.clienteDia || exp.cliente || '',
      lugar: ref.lugarDia || exp.lugar || '',
      checks: {
        traslado: segsDia.some(s => s.tipo === 'traslado'),
        hospedaje: segsDia.some(s => s.tipo === 'hospedaje'),
        viaticos: segsDia.some(s => s.tipo === 'viaticos'),
        alimentacion: segsDia.some(s => s.tipo === 'alimentacion')
      }
    };
  }

  segsActivos.forEach(s => {
    const dia = s.diaNumero || 1;
    const key = `${s.tipo}_${dia}`;
    if (s.esCredito && s.proveedorCreditoId) {
      creditoSeleccionadoPorTarjeta[key] = {
        db_id: s.proveedorCreditoId,
        nombre: s.proveedorCreditoNombre || 'Proveedor'
      };
    }
    if (s.tipo === 'traslado') {
      const partes = (s.detalle || '').split('→').map(x => x.trim());
      cardsMap[key] = {
        origen: partes[0] || '',
        destino: partes[1] || '',
        chofer: s.chofer || '',
        fechaInicio: s.fechaInicio || exp.fechaAsignacion,
        fechaFin: s.fechaFin || exp.fechaAsignacion,
        costo: s.costo,
        estatus: s.estatus,
        comprobanteNombre: s.comprobanteNombre || ''
      };
    } else if (s.tipo === 'hospedaje') {
      cardsMap[key] = {
        lugar: s.detalle || '',
        fechaInicio: s.fechaInicio || exp.fechaAsignacion,
        fechaFin: s.fechaFin || exp.fechaAsignacion,
        costo: s.costo,
        estatus: s.estatus,
        comprobanteNombre: s.comprobanteNombre || ''
      };
    } else if (s.tipo === 'viaticos') {
      cardsMap[key] = {
        fechaInicio: s.fechaInicio || exp.fechaAsignacion,
        fechaFin: s.fechaFin || exp.fechaAsignacion,
        items: Array.isArray(s.items) ? s.items : [],
        estatus: s.estatus,
        comprobanteNombre: s.comprobanteNombre || ''
      };
    } else if (s.tipo === 'alimentacion') {
      cardsMap[key] = {
        dias: Array.isArray(s.dias) ? s.dias : [],
        estatus: s.estatus,
        comprobanteNombre: s.comprobanteNombre || ''
      };
    }
  });

  renderizarBloquesPorDia({ diasMap, cardsMap });
  cambiarTipoComprobanteForm();
  switchTab('registro');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function cancelarEdicion() {
  expedienteEditandoId = null;
  creditoSeleccionadoPorTarjeta = {};
  document.getElementById('banner-edicion').classList.add('hidden');
  document.getElementById('btn-submit-registro').textContent = 'Guardar Registro Logístico';
  document.getElementById('form-registro').reset();
  document.getElementById('reg-cantidad-dias').value = '1';
  const radioGen = document.querySelector('input[name="reg-tipo-comprobante"][value="general"]');
  if (radioGen) radioGen.checked = true;
  quitarArchivoOperacion();
  inicializarFechasPorDefecto();
  actualizarUITasa();
  renderizarBloquesPorDia({ diasMap: {}, cardsMap: {} });
  cambiarTipoComprobanteForm();
}

async function guardarRegistro(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-registro');
  const esEdicion = Boolean(expedienteEditandoId);
  const codigoEditando = expedienteEditandoId;

  const cantidadDias = Math.max(1, parseInt(document.getElementById('reg-cantidad-dias').value, 10) || 1);
  const tasaDolar = parseFloat(document.getElementById('reg-tasa-dolar').value) || 0;

  const datosPorDia = {};
  for (let dia = 1; dia <= cantidadDias; dia++) {
    const fechaDia = document.getElementById(`dia-fecha-${dia}`)?.value || '';
    const facilitadorDia = document.getElementById(`dia-facilitador-${dia}`)?.value || '';
    const accionDia = document.getElementById(`dia-accion-${dia}`)?.value || '';
    const clienteDia = document.getElementById(`dia-cliente-${dia}`)?.value || '';
    const lugarDia = document.getElementById(`dia-lugar-${dia}`)?.value.trim() || '';

    if (!fechaDia || !facilitadorDia || !accionDia || !clienteDia || !lugarDia) {
      showToast(`Complete todos los datos de la asignación del Día ${dia}.`, 'error');
      return;
    }
    datosPorDia[dia] = { fechaDia, facilitadorDia, accionDia, clienteDia, lugarDia };
  }

  const cards = Array.from(document.querySelectorAll('.seg-card-dinamica'));
  if (cards.length === 0) {
    showToast('Seleccione al menos un apartado logístico en alguno de los días.', 'error');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = esEdicion ? 'Actualizando expediente...' : 'Guardando operación...';

  try {
    const tipoComprobante = obtenerTipoComprobanteForm();
    const compInp = document.getElementById('reg-comprobante-file');
    let compInfo = null;
    if (tipoComprobante === 'general' && compInp && compInp.files && compInp.files[0]) {
      compInfo = await subirArchivoComprobante(compInp.files[0]);
    }

    const segmentosLista = [];

    for (const card of cards) {
      const seg = card.getAttribute('data-seg');
      const diaNumero = parseInt(card.getAttribute('data-dia'), 10) || 1;
      const key = `${seg}_${diaNumero}`;
      const estatus = card.querySelector('.seg-estatus')?.value || 'Pendiente';
      const metaDia = datosPorDia[diaNumero] || datosPorDia[1];

      const provCred = creditoSeleccionadoPorTarjeta[key] || null;
      const esCredito = Boolean(provCred && provCred.db_id);

      let compSegObj = {};
      if (tipoComprobante === 'apartado') {
        const inpSeg = document.getElementById(`comp-file-${key}`);
        if (inpSeg && inpSeg.files && inpSeg.files[0]) {
          const uploaded = await subirArchivoComprobante(inpSeg.files[0]);
          compSegObj = {
            comprobanteNombre: uploaded.comprobanteNombre,
            comprobanteUrl: uploaded.comprobanteUrl
          };
        }
      }

      if (seg === 'traslado') {
        const origen = card.querySelector('.seg-traslado-origen')?.value.trim() || 'Origen';
        const destino = card.querySelector('.seg-traslado-destino')?.value.trim() || 'Destino';
        const chofer = card.querySelector('.seg-traslado-chofer')?.value.trim() || 'No especificado';
        const fechaInicio = card.querySelector('.seg-traslado-f-ini')?.value || metaDia.fechaDia;
        const fechaFin = card.querySelector('.seg-traslado-f-fin')?.value || metaDia.fechaDia;
        const costo = parseFloat(card.querySelector('.seg-costo-input')?.value) || 0;
        segmentosLista.push({
          tipo: 'traslado',
          diaNumero,
          ...metaDia,
          detalle: `${origen} → ${destino}`,
          chofer,
          fechaInicio,
          fechaFin,
          costo,
          estatus,
          esCredito,
          proveedorCreditoId: esCredito ? provCred.db_id : null,
          ...compSegObj
        });
      } else if (seg === 'hospedaje') {
        const detalle = card.querySelector('.seg-hospedaje-lugar')?.value.trim() || 'Hospedaje asignado';
        const fechaInicio = card.querySelector('.seg-hospedaje-f-ini')?.value || metaDia.fechaDia;
        const fechaFin = card.querySelector('.seg-hospedaje-f-fin')?.value || metaDia.fechaDia;
        const costo = parseFloat(card.querySelector('.seg-costo-input')?.value) || 0;
        segmentosLista.push({
          tipo: 'hospedaje',
          diaNumero,
          ...metaDia,
          detalle,
          fechaInicio,
          fechaFin,
          costo,
          estatus,
          esCredito,
          proveedorCreditoId: esCredito ? provCred.db_id : null,
          ...compSegObj
        });
      } else if (seg === 'viaticos') {
        const fechaInicio = card.querySelector('.seg-viaticos-f-ini')?.value || metaDia.fechaDia;
        const fechaFin = card.querySelector('.seg-viaticos-f-fin')?.value || metaDia.fechaDia;
        const items = [];
        let vTotal = 0;
        card.querySelectorAll('.viatico-row').forEach(row => {
          const con = row.querySelector('.v-concepto')?.value.trim() || 'Viático general';
          const cos = parseFloat(row.querySelector('.v-costo')?.value) || 0;
          if (cos > 0) {
            items.push({ concepto: con, costo: cos });
            vTotal += cos;
          }
        });
        segmentosLista.push({
          tipo: 'viaticos',
          diaNumero,
          ...metaDia,
          fechaInicio,
          fechaFin,
          items,
          costo: vTotal,
          estatus,
          esCredito,
          proveedorCreditoId: esCredito ? provCred.db_id : null,
          ...compSegObj
        });
      } else if (seg === 'alimentacion') {
        const dias = [];
        let alimTotal = 0;
        card.querySelectorAll('.alim-day-row').forEach(row => {
          const f = row.querySelector('.alim-fecha')?.value || metaDia.fechaDia;
          const d = parseFloat(row.querySelector('.alim-des')?.value) || 0;
          const a = parseFloat(row.querySelector('.alim-alm')?.value) || 0;
          const c = parseFloat(row.querySelector('.alim-cen')?.value) || 0;
          const sumaDia = d + a + c;
          if (sumaDia > 0 || dias.length === 0) {
            dias.push({ fecha: f, desayuno: d, almuerzo: a, cena: c });
            alimTotal += sumaDia;
          }
        });
        segmentosLista.push({
          tipo: 'alimentacion',
          diaNumero,
          ...metaDia,
          dias,
          costo: alimTotal,
          estatus,
          esCredito,
          proveedorCreditoId: esCredito ? provCred.db_id : null,
          ...compSegObj
        });
      }
    }

    const d1 = datosPorDia[1];
    const payloadEnvio = {
      fechaAsignacion: d1.fechaDia,
      cantidadDias,
      facilitador: d1.facilitadorDia,
      accion: d1.accionDia,
      cliente: d1.clienteDia,
      lugar: d1.lugarDia,
      tasaDolar,
      tipoComprobante,
      segmentosLista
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

  const segs = obtenerSegmentosActivos(exp);
  for (const seg of segs) {
    if (seg.fechaDia && seg.fechaDia >= periodo.inicio && seg.fechaDia <= periodo.fin) return true;
    if (seg.tipo === 'alimentacion' && Array.isArray(seg.dias)) {
      if (seg.dias.some(d => d.fecha && d.fecha >= periodo.inicio && d.fecha <= periodo.fin)) return true;
    } else {
      const sIni = seg.fechaInicio || seg.fechaFin;
      const sFin = seg.fechaFin || seg.fechaInicio;
      if (sIni && sFin && sIni <= periodo.fin && sFin >= periodo.inicio) return true;
    }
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
    obtenerSegmentosActivos(exp).forEach(seg => {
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

    const segsExp = obtenerSegmentosActivos(exp);

    if (qLugar) {
      const lugaresSegs = segsExp.map(sg => `${sg.lugarDia || ''} ${sg.detalle || ''}`).join(' ');
      const lugaresTexto = norm(`${exp.lugar} ${lugaresSegs}`);
      if (!lugaresTexto.includes(qLugar)) return false;
    }

    if (qBusq) {
      const segsTexto = segsExp.map(sg => {
        const itemsTxt = Array.isArray(sg.items) ? sg.items.map(i => i.concepto || '').join(' ') : '';
        return `${sg.detalle || ''} ${sg.chofer || ''} ${sg.estatus || ''} ${sg.accionDia || ''} ${sg.facilitadorDia || ''} ${sg.clienteDia || ''} ${sg.lugarDia || ''} ${sg.proveedorCreditoNombre || ''} ${itemsTxt}`;
      }).join(' ');
      const blob = norm(`${exp.id} ${exp.facilitador} ${exp.telefonoFacilitador} ${exp.accion} ${exp.cliente} ${exp.lugar} ${exp.comprobanteNombre} ${segsTexto}`);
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
    const segsActivos = obtenerSegmentosActivos(exp);
    const totalExp = segsActivos.reduce((acc, seg) => acc + (Number(seg.costo) || 0), 0);
    const estaSeleccionado = !expedientesDeseleccionados.has(exp.id);
    const tieneComprobante = Boolean(exp.comprobanteNombre && exp.comprobanteUrl);
    const cantDias = exp.cantidadDias || 1;
    const nombresSeg = { traslado: 'Traslado', hospedaje: 'Hospedaje', viaticos: 'Viáticos', alimentacion: 'Alimentación' };

    const filasHtml = segsActivos.map(seg => {
      const labelDia = cantDias > 1 ? ` (Día ${seg.diaNumero || 1})` : '';
      const nombreCol = `${nombresSeg[seg.tipo] || seg.tipo}${labelDia}`;
      let detalle = '';
      let rangoFechas = '';

      if (seg.tipo === 'traslado') {
        detalle = `${seg.detalle}${seg.chofer ? ` • Chofer: ${seg.chofer}` : ''}`;
        rangoFechas = `Salida: ${seg.fechaInicio || 'N/A'} | Llegada: ${seg.fechaFin || 'N/A'}`;
      } else if (seg.tipo === 'hospedaje') {
        detalle = seg.detalle || 'Hospedaje';
        rangoFechas = `Ingreso: ${seg.fechaInicio || 'N/A'} | Egreso: ${seg.fechaFin || 'N/A'}`;
      } else if (seg.tipo === 'viaticos') {
        detalle = (seg.items || []).map(i => `${i.concepto} ($${Number(i.costo || 0).toFixed(2)})`).join(', ') || 'Sin desglose';
        rangoFechas = `Cobertura: ${seg.fechaInicio || 'N/A'} al ${seg.fechaFin || 'N/A'}`;
      } else if (seg.tipo === 'alimentacion') {
        const alimInfo = formatearDetalleAlimentacion(seg);
        detalle = alimInfo.titulo;
        rangoFechas = alimInfo.sub;
      }

      return renderFilaSegmento(exp, seg, nombreCol, detalle, rangoFechas);
    }).join('');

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

function renderFilaSegmento(exp, seg, nombre, detalle, rangoFechas) {
  const badgeClass = seg.estatus === 'Pagado' ? 'badge-pagado' : (seg.estatus === 'En Proceso' ? 'badge-proceso' : 'badge-pendiente');
  const esPorApartado = exp.tipoComprobante === 'apartado';
  const tieneCompSeg = Boolean(seg.comprobanteNombre && seg.comprobanteUrl);
  const segIdArg = seg.segId || 'null';
  const diaNum = seg.diaNumero || 1;

  const badgeCredito = seg.esCredito
    ? `<span class="inline-flex items-center gap-1 mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
        A crédito: ${seg.proveedorCreditoNombre || 'Proveedor'}${seg.montoAbonado > 0 ? ` • Abonado: $${Number(seg.montoAbonado).toFixed(2)}` : ''}
       </span>`
    : '';

  const compCeldaHtml = esPorApartado
    ? `<td class="px-5 py-3 whitespace-nowrap">
        ${tieneCompSeg
          ? `<div class="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40">
              <a href="${seg.comprobanteUrl}" target="_blank" class="text-[11px] text-emerald-300 hover:underline font-semibold truncate max-w-[130px]" title="${seg.comprobanteNombre}">${seg.comprobanteNombre}</a>
              <label class="text-[10px] text-yellow-300 hover:text-yellow-200 cursor-pointer underline">
                Cambiar
                <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteSegmento('${exp.id}', ${segIdArg}, '${seg.tipo}', ${diaNum}, this)">
              </label>
            </div>`
          : `<label class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-yellow-400 hover:bg-yellow-300 text-slate-950 cursor-pointer transition">
              <span>Subir</span>
              <input type="file" class="hidden" accept=".pdf,.png,.jpg,.jpeg" onchange="subirComprobanteSegmento('${exp.id}', ${segIdArg}, '${seg.tipo}', ${diaNum}, this)">
            </label>`
        }
      </td>`
    : '';

  return `
    <tr class="hover:bg-[#172e54]/60">
      <td class="px-5 py-3 font-semibold text-white whitespace-nowrap">
        <div>${nombre}</div>
        ${badgeCredito}
      </td>
      <td class="px-5 py-3">
        ${(exp.cantidadDias > 1 && seg.accionDia) ? `<p class="text-[11px] font-bold text-yellow-300 mb-0.5">Formación: ${seg.accionDia}${seg.lugarDia && seg.lugarDia !== exp.lugar ? ` • ${seg.lugarDia}` : ''}</p>` : ''}
        <p class="text-white text-xs font-medium">${detalle}</p>
        ${rangoFechas ? `<p class="text-[11px] text-blue-200 mt-0.5">${rangoFechas}</p>` : ''}
      </td>
      ${compCeldaHtml}
      <td class="px-5 py-3 text-right whitespace-nowrap">
        <p class="font-bold text-yellow-300">$${Number(seg.costo || 0).toFixed(2)}</p>
        <p class="text-[11px] text-blue-200">${exp.tasaDolar > 0 ? formatearBs(seg.costo * exp.tasaDolar) : '—'}</p>
      </td>
      <td class="px-5 py-3 whitespace-nowrap">
        <select onchange="cambiarEstatusExpediente('${exp.id}', ${segIdArg}, '${seg.tipo}', ${diaNum}, this)" class="text-xs font-semibold rounded-full px-3 py-1 cursor-pointer focus:outline-none ${badgeClass}">
          <option value="Pendiente" ${seg.estatus === 'Pendiente' ? 'selected' : ''}>Pendiente</option>
          <option value="En Proceso" ${seg.estatus === 'En Proceso' ? 'selected' : ''}>En Proceso</option>
          <option value="Pagado" ${seg.estatus === 'Pagado' ? 'selected' : ''}>Pagado</option>
        </select>
      </td>
    </tr>
  `;
}

async function subirComprobanteSegmento(expId, segId, segKey, diaNumero, input) {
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
        segId,
        segKey,
        diaNumero,
        comprobanteNombre: uploadRes.comprobanteNombre,
        comprobanteUrl: uploadRes.comprobanteUrl
      })
    });

    if (manejarRespuestaSeguridad(patchRes)) return;

    const data = await patchRes.json();
    if (!patchRes.ok) {
      throw new Error(data.error || 'No se pudo vincular el comprobante del apartado.');
    }

    const segObj = obtenerSegmentosActivos(exp).find(s => (segId && s.segId === segId) || (s.tipo === segKey && (s.diaNumero || 1) === diaNumero));
    if (segObj) {
      segObj.comprobanteNombre = uploadRes.comprobanteNombre;
      segObj.comprobanteUrl = uploadRes.comprobanteUrl;
    }
    if (data.movimiento) movimientos.unshift(data.movimiento);

    showToast(`Comprobante de ${segKey} (Día ${diaNumero}) cargado en ${exp.id}.`);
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

async function cambiarEstatusExpediente(expId, segId, segKey, diaNumero, selectEl) {
  const exp = expedientes.find(e => e.id === expId);
  if (!exp) return;
  const seg = obtenerSegmentosActivos(exp).find(s => (segId && s.segId === segId) || (s.tipo === segKey && (s.diaNumero || 1) === diaNumero));
  if (!seg) return;
  const anterior = seg.estatus;
  const nuevoEstatus = selectEl.value;

  if (nuevoEstatus === 'Pagado') {
    if (exp.tipoComprobante === 'apartado' && !seg.comprobanteUrl) {
      selectEl.value = anterior;
      showToast(`Acción denegada: Suba primero el comprobante de ${segKey} (Día ${diaNumero}) en ${exp.id} para marcarlo como Pagado.`, 'error');
      return;
    }
    if (exp.tipoComprobante !== 'apartado' && !exp.comprobanteUrl) {
      selectEl.value = anterior;
      showToast(`Acción denegada: Suba primero el Comprobante General de la operación ${exp.id} para marcarlo como Pagado.`, 'error');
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
        segId,
        segKey,
        diaNumero,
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
    const cantDias = exp.cantidadDias || 1;
    obtenerSegmentosActivos(exp).forEach(seg => {
      const k = seg.tipo;
      if (!statsSeg[k]) return;
      statsSeg[k][seg.estatus] += Number(seg.costo) || 0;
      const compTexto = exp.tipoComprobante === 'apartado'
        ? (seg.comprobanteNombre ? `Apartado: ${seg.comprobanteNombre}` : 'Sin comprobante')
        : (exp.comprobanteNombre ? `General: ${exp.comprobanteNombre}` : 'Sin comprobante');

      const areaTxt = cantDias > 1
        ? `${etiquetasSeg[k]}\n(Día ${seg.diaNumero || 1})`
        : etiquetasSeg[k];

      let detalleTxt = '';
      if (k === 'traslado') {
        const choferTxt = seg.chofer && seg.chofer !== 'No especificado' ? `Chofer: ${seg.chofer}` : '';
        const fechasTxt = `${seg.fechaInicio || '-'} / ${seg.fechaFin || '-'}`;
        detalleTxt = [seg.detalle, choferTxt, fechasTxt].filter(Boolean).join('\n');
      } else if (k === 'hospedaje') {
        detalleTxt = `${seg.detalle}\n${seg.fechaInicio || '-'} al ${seg.fechaFin || '-'}`;
      } else if (k === 'viaticos') {
        const itemsTxt = (seg.items || []).map(i => `${i.concepto} ($${Number(i.costo || 0).toFixed(2)})`).join(', ') || 'Viáticos';
        detalleTxt = `${itemsTxt}\n${seg.fechaInicio || '-'} al ${seg.fechaFin || '-'}`;
      } else {
        detalleTxt = (seg.dias || []).map(d => {
          const c = [];
          if (d.desayuno > 0) c.push(`D:$${Number(d.desayuno).toFixed(2)}`);
          if (d.almuerzo > 0) c.push(`A:$${Number(d.almuerzo).toFixed(2)}`);
          if (d.cena > 0) c.push(`C:$${Number(d.cena).toFixed(2)}`);
          return `${d.fecha} [${c.join(' ') || '$0'}]`;
        }).join('\n');
      }

      filasDetalle.push([
        `${exp.id}\n${seg.fechaDia || exp.fechaAsignacion}`,
        `${seg.facilitadorDia || exp.facilitador}\n${exp.telefonoFacilitador || ''}`,
        `${seg.clienteDia || exp.cliente}\n${seg.lugarDia || exp.lugar}`,
        seg.accionDia || exp.accion || 'Sin formación',
        areaTxt,
        detalleTxt,
        compTexto,
        seg.estatus,
        `$${Number(seg.costo || 0).toFixed(2)}`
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
    head: [['Expediente', 'Facilitador', 'Cliente / Lugar', 'Formación', 'Área', 'Detalle', 'Comprobante', 'Estatus', 'Costo']],
    body: filasDetalle,
    theme: 'striped',
    styles: { fontSize: 7.2, cellPadding: 2.1, valign: 'middle' },
    headStyles: { fillColor: [10, 22, 40], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 21 },
      1: { cellWidth: 30 },
      2: { cellWidth: 29 },
      3: { cellWidth: 40, fontStyle: 'bold', textColor: [17, 34, 64], fillColor: [254, 249, 195] },
      4: { cellWidth: 20, fontStyle: 'bold' },
      5: { cellWidth: 'auto' },
      6: { cellWidth: 30 },
      7: { cellWidth: 19, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 19, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.section === 'head' && data.column.index === 3) {
        data.cell.styles.textColor = [250, 204, 21];
      }
      if (data.section === 'body' && data.column.index === 7) {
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
    obtenerSegmentosActivos(exp).forEach(seg => {
      if (stats[seg.tipo]) stats[seg.tipo][seg.estatus] += Number(seg.costo) || 0;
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

// ==================== MÓDULO PRINCIPAL: CRÉDITO (CUENTAS Y ABONOS) ====================
async function cargarYRenderizarCreditos(mostrarAviso = false) {
  try {
    const res = await fetch(API_ENDPOINTS.creditos, { cache: 'no-store' });
    if (manejarRespuestaSeguridad(res)) return;
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'No se pudieron cargar las cuentas de crédito.');
    }
    const data = await res.json();
    cuentasCredito = Array.isArray(data.cuentas) ? data.cuentas : [];
    renderCreditos();
    if (mostrarAviso) showToast('Cuentas de crédito actualizadas.');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderCreditos() {
  const totalDeuda = cuentasCredito.reduce((acc, c) => acc + (Number(c.deudaTotal) || 0), 0);
  const totalAbonado = cuentasCredito.reduce((acc, c) => acc + (Number(c.totalAbonado) || 0), 0);
  const totalPendiente = cuentasCredito.reduce((acc, c) => acc + (Number(c.saldoPendiente) || 0), 0);
  const provConDeuda = cuentasCredito.filter(c => (Number(c.saldoPendiente) || 0) > 0).length;

  const elTot = document.getElementById('cred-kpi-total');
  const elAbo = document.getElementById('cred-kpi-abonado');
  const elPen = document.getElementById('cred-kpi-pendiente');
  const elPrv = document.getElementById('cred-kpi-proveedores');
  if (elTot) elTot.textContent = `$${totalDeuda.toFixed(2)}`;
  if (elAbo) elAbo.textContent = `$${totalAbonado.toFixed(2)}`;
  if (elPen) elPen.textContent = `$${totalPendiente.toFixed(2)}`;
  if (elPrv) elPrv.textContent = String(provConDeuda);

  const q = norm(document.getElementById('filtro-cred-busqueda')?.value.trim() || '');
  const filtroEstado = document.getElementById('filtro-cred-estado')?.value || 'CON_DEUDA';

  const filtradas = cuentasCredito.filter(c => {
    if (filtroEstado === 'CON_DEUDA' && c.saldoPendiente <= 0) return false;
    if (filtroEstado === 'SALDADOS' && (c.deudaTotal <= 0 || c.saldoPendiente > 0)) return false;

    if (q) {
      const textoApartados = (c.apartados || []).map(a => `${a.expedienteCodigo} ${a.facilitador} ${a.cliente} ${a.lugar} ${a.tipo} ${a.detalle}`).join(' ');
      const blob = norm(`${c.codigo} ${c.nombre} ${c.telefono} ${c.categoria} ${c.notas} ${textoApartados}`);
      if (!blob.includes(q)) return false;
    }
    return true;
  });

  const cont = document.getElementById('contenedor-cuentas-credito');
  if (!cont) return;

  if (filtradas.length === 0) {
    cont.innerHTML = `
      <div class="card p-8 text-center space-y-2">
        <p class="text-sm font-semibold text-white">No hay cuentas de crédito para mostrar con este filtro</p>
        <p class="text-xs text-blue-200">Active el switch "Crédito" en cualquier apartado al crear un registro para acumular cuentas aquí.</p>
      </div>
    `;
    return;
  }

  const nombresSeg = { traslado: 'Traslado', hospedaje: 'Hospedaje', viaticos: 'Viáticos', alimentacion: 'Alimentación' };

  cont.innerHTML = filtradas.map(c => {
    const tieneSaldo = c.saldoPendiente > 0;
    const filasApartados = (c.apartados || []).length === 0
      ? `<tr><td colspan="7" class="px-5 py-4 text-center text-xs text-blue-200">Sin apartados logísticos a crédito registrados aún.</td></tr>`
      : c.apartados.map(a => {
          const badgeClass = a.estatus === 'Pagado' ? 'badge-pagado' : (a.estatus === 'En Proceso' ? 'badge-proceso' : 'badge-pendiente');
          return `
            <tr class="hover:bg-[#172e54]/50">
              <td class="px-5 py-3 text-xs whitespace-nowrap">
                <span class="font-bold text-yellow-300">${a.expedienteCodigo}</span>
                <p class="text-[11px] text-blue-200">${a.fechaAsignacion}</p>
              </td>
              <td class="px-5 py-3 text-xs text-white">
                <p class="font-semibold">${a.facilitador}</p>
                <p class="text-[11px] text-blue-200">${a.cliente} • ${a.lugar}</p>
              </td>
              <td class="px-5 py-3 text-xs whitespace-nowrap">
                <span class="font-semibold text-white">${nombresSeg[a.tipo] || a.tipo}</span>
                <span class="text-[11px] text-blue-200"> (Día ${a.diaNumero})</span>
              </td>
              <td class="px-5 py-3 text-right text-xs font-bold text-white whitespace-nowrap">$${a.costo.toFixed(2)}</td>
              <td class="px-5 py-3 text-right text-xs font-semibold text-emerald-300 whitespace-nowrap">$${a.montoAbonado.toFixed(2)}</td>
              <td class="px-5 py-3 text-right text-xs font-bold ${a.saldoPendiente > 0 ? 'text-amber-300' : 'text-emerald-300'} whitespace-nowrap">$${a.saldoPendiente.toFixed(2)}</td>
              <td class="px-5 py-3 whitespace-nowrap">
                <span class="text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${badgeClass}">${a.estatus}</span>
              </td>
            </tr>
          `;
        }).join('');

    const historialAbonosHtml = (c.abonos || []).length === 0
      ? ''
      : `
        <div class="px-5 py-3 bg-[#091324]/70 border-t border-[#1e3a6e] space-y-2">
          <p class="text-[11px] font-bold text-yellow-300 uppercase tracking-wider">Historial de Pagos y Abonos (${c.abonos.length})</p>
          <div class="flex flex-wrap gap-2">
            ${c.abonos.map(ab => `
              <div class="text-xs px-3 py-1.5 rounded-lg bg-[#0d1d36] border border-[#234580] flex items-center gap-2">
                <span class="font-bold text-emerald-300">$${ab.montoUsd.toFixed(2)}</span>
                <span class="text-blue-200">${ab.fecha}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-yellow-400/15 text-yellow-300">${ab.tipoPago === 'pago_unico' ? 'Pago Único' : 'Abono'}</span>
                <span class="text-[11px] text-blue-200">por @${ab.usuario}</span>
                ${ab.observacion ? `<span class="text-[11px] text-white/80">• ${ab.observacion}</span>` : ''}
                ${ab.comprobanteUrl ? `<a href="${ab.comprobanteUrl}" target="_blank" class="text-[11px] text-emerald-300 underline font-semibold">Soporte</a>` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      `;

    return `
      <div class="card overflow-hidden border-t-4 ${tieneSaldo ? 'border-t-amber-400' : 'border-t-emerald-400'}">
        <div class="bg-[#0d1d36] px-5 py-4 border-b border-[#1e3a6e] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-bold px-2 py-0.5 rounded bg-yellow-400 text-slate-950">${c.codigo}</span>
              <h3 class="text-base font-bold text-white">${c.nombre}</h3>
              <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">${c.categoria}</span>
              <span class="text-xs text-blue-200">Tel: ${c.telefono}</span>
            </div>
            ${c.notas ? `<p class="text-xs text-blue-200 mt-1">${c.notas}</p>` : ''}
          </div>

          <div class="flex flex-wrap items-center gap-4">
            <div class="text-left sm:text-right">
              <span class="text-[10px] text-blue-200 uppercase block">Deuda Total</span>
              <span class="text-sm font-bold text-white">$${c.deudaTotal.toFixed(2)}</span>
            </div>
            <div class="text-left sm:text-right">
              <span class="text-[10px] text-blue-200 uppercase block">Abonado</span>
              <span class="text-sm font-bold text-emerald-300">$${c.totalAbonado.toFixed(2)}</span>
            </div>
            <div class="text-left sm:text-right">
              <span class="text-[10px] text-blue-200 uppercase block">Saldo Pendiente</span>
              <span class="text-lg font-bold ${tieneSaldo ? 'text-amber-300' : 'text-emerald-400'}">$${c.saldoPendiente.toFixed(2)}</span>
            </div>
            ${tieneSaldo
              ? `<button type="button" onclick="abrirModalAbonoCredito(${c.db_id})" class="px-4 py-2 rounded-lg text-xs font-bold bg-yellow-400 hover:bg-yellow-300 text-slate-950 transition shadow">
                  Registrar Pago / Abono
                </button>`
              : `<span class="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/40">Cuenta Saldada</span>`
            }
          </div>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-sm text-left">
            <thead class="text-xs text-yellow-300 uppercase bg-[#0b172a] border-b border-[#1e3a6e]">
              <tr>
                <th class="px-5 py-2.5">Expediente</th>
                <th class="px-5 py-2.5">Facilitador / Cliente</th>
                <th class="px-5 py-2.5">Apartado</th>
                <th class="px-5 py-2.5 text-right">Costo</th>
                <th class="px-5 py-2.5 text-right">Abonado</th>
                <th class="px-5 py-2.5 text-right">Saldo</th>
                <th class="px-5 py-2.5">Estatus</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-[#1e3a6e] text-white">${filasApartados}</tbody>
          </table>
        </div>

        ${historialAbonosHtml}
      </div>
    `;
  }).join('');
}

function abrirModalAbonoCredito(proveedorId) {
  const cuenta = cuentasCredito.find(c => Number(c.db_id) === Number(proveedorId));
  if (!cuenta || cuenta.saldoPendiente <= 0) return;

  abonoModalSaldoMax = Number(cuenta.saldoPendiente) || 0;
  document.getElementById('form-abono-credito').reset();
  document.getElementById('abono-proveedor-id').value = cuenta.db_id;
  document.getElementById('abono-proveedor-nombre').textContent = `${cuenta.nombre} (${cuenta.categoria})`;
  document.getElementById('abono-saldo-pendiente').textContent = `$${abonoModalSaldoMax.toFixed(2)}`;
  document.getElementById('abono-fecha').value = new Date().toISOString().split('T')[0];

  const radioUnico = document.querySelector('input[name="abono-tipo-pago"][value="pago_unico"]');
  if (radioUnico) radioUnico.checked = true;
  actualizarModoPagoCredito();

  document.getElementById('modal-abono-credito').classList.remove('hidden');
}

function cerrarModalAbonoCredito() {
  document.getElementById('modal-abono-credito').classList.add('hidden');
}

function actualizarModoPagoCredito() {
  const tipo = document.querySelector('input[name="abono-tipo-pago"]:checked')?.value || 'pago_unico';
  const inpMonto = document.getElementById('abono-monto');
  if (!inpMonto) return;

  if (tipo === 'pago_unico') {
    inpMonto.value = abonoModalSaldoMax.toFixed(2);
    inpMonto.readOnly = true;
    inpMonto.max = abonoModalSaldoMax.toFixed(2);
  } else {
    inpMonto.readOnly = false;
    inpMonto.value = '';
    inpMonto.max = abonoModalSaldoMax.toFixed(2);
    inpMonto.placeholder = `Máx. ${abonoModalSaldoMax.toFixed(2)}`;
    inpMonto.focus();
  }
}

async function guardarAbonoCredito(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-guardar-abono');
  const proveedorId = Number(document.getElementById('abono-proveedor-id').value);
  const tipoPago = document.querySelector('input[name="abono-tipo-pago"]:checked')?.value || 'pago_unico';
  const montoUsd = parseFloat(document.getElementById('abono-monto').value);
  const fecha = document.getElementById('abono-fecha').value;
  const observacion = document.getElementById('abono-observacion').value.trim();
  const fileInp = document.getElementById('abono-comprobante-file');

  if (!proveedorId || !montoUsd || montoUsd <= 0) {
    showToast('Ingrese un monto válido para el pago o abono.', 'error');
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Aplicando pago...';

  try {
    let compNombre = '';
    let compUrl = '';
    if (fileInp && fileInp.files && fileInp.files[0]) {
      const uploaded = await subirArchivoComprobante(fileInp.files[0]);
      compNombre = uploaded.comprobanteNombre;
      compUrl = uploaded.comprobanteUrl;
    }

    const res = await fetch(API_ENDPOINTS.creditos, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        proveedorId,
        tipoPago,
        montoUsd,
        fecha,
        observacion,
        comprobanteNombre: compNombre,
        comprobanteUrl: compUrl
      })
    });

    if (manejarRespuestaSeguridad(res)) return;

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo registrar el pago de crédito.');
    }

    cerrarModalAbonoCredito();
    await Promise.all([sincronizarDesdeServidor(), cargarYRenderizarCreditos()]);
    renderDashboard();
    renderControlFacilitadores();
    renderMovimientos();

    showToast(`Pago de $${Number(data.montoAplicado).toFixed(2)} aplicado (${data.apartadosSaldados} apartado(s) saldado(s)).`);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Aplicar Pago y Descontar';
  }
}
```[cite: 22]
