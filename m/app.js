'use strict';
/* =========================================================================
   Fallas Alumbrado — La Florida · App móvil (PWA)
   - Misma base de datos y mismos permisos (RLS) que la página web.
   - Solo reporta fallas (punto / circuito) y registra reparaciones.
   - Estadísticas y análisis siguen en la web. La gestión de usuarios (solo admin) también está aquí.
   ========================================================================= */

const SUPABASE_URL = 'https://rcwtqvhssgtufgypnobn.supabase.co';
const SUPABASE_KEY = 'sb_publishable_7DTKNsCtPUlaQVDhiwVtoA_o5A_dIcu';
const VERSION_APP = '2.14.26';

/* --- Tema: Automático (sigue al teléfono) / Claro / Oscuro --- */
function temaGuardado() { try { return localStorage.getItem('fm_tema') || 'auto'; } catch (e) { return 'auto'; } }
function aplicarTema() {
  const t = temaGuardado();
  const osc = t === 'oscuro' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-tema', osc ? 'oscuro' : 'claro');
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', osc ? '#12261f' : '#1f4d3d');
}
function fijarTema(t) { try { localStorage.setItem('fm_tema', t); } catch (e) { /* */ } aplicarTema(); }
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', aplicarTema); } catch (e) { /* */ }
aplicarTema();

const LS_SESION = 'fm_sesion_v1';
const LS_PERFIL = 'fm_perfil_v1';

const ZOOM_EMPALMES = 19;     // desde este zoom se dibujan los empalmes (igual que en el escritorio)
const ZOOM_DATOS = 17;          // desde este zoom se cargan y se pueden tocar puntos y circuitos
const REFRESCO_MS = 60000;      // actualización automática de fallas
const DIAS_MAX_INSPECCION = 7;  // misma regla que la base (admin sin límite)

const LS_MODO = 'fm_modo_v1';
const LS_FUNC = 'fm_funciones_v1';

const CAT_PUNTO = [
  { c: 'F01', d: 'Luminaria vial apagada' },
  { c: 'F04', d: 'Luminaria vial encendida de día' },
  { c: 'F05', d: 'Luminaria vial intermitente' },
  { c: 'F22', d: 'Luminaria agotada o tenue' },
  { c: 'F23', d: 'Luminaria virada - gancho virado' },
  { c: 'F29', d: 'Luminaria peatonal apagada' },
  { c: 'F32', d: 'Luminaria peatonal encendida de día' },
  { c: 'F33', d: 'Luminaria peatonal intermitente' },
  { c: 'F35', d: 'Aplomar poste' },
  { c: 'F38', d: 'Luminaria faltante' },
  { c: 'F43', d: 'Dos luminarias apagadas' },
  { c: 'OTRO', d: 'Otro (describe la falla)' },
];
const CAT_MONOPOSTE = [
  { c: 'F01', d: 'Proyector apagado' },
  { c: 'F02', d: 'Monoposte apagado' },
  { c: 'F03', d: 'Monoposte encendido de día' },
  { c: 'OTRO', d: 'Otro (describe la falla)' },
];
const CAT_CIRCUITO = [
  { c: 'F02', d: 'Circuito vial apagado' },
  { c: 'F03', d: 'Circuito vial encendido de día' },
  { c: 'F30', d: 'Circuito peatonal apagado' },
  { c: 'F31', d: 'Circuito peatonal encendido de día' },
  { c: 'F45', d: 'Circuito vial intermitente' },
  { c: 'F46', d: 'Circuito peatonal intermitente' },
  { c: 'OTRO', d: 'Otro (describe la falla)' },
];
const CAT_CIERRES = [
  { c: '001', d: 'Cambio de lámpara quemada' },
  { c: '009', d: 'Luminaria en funcionamiento normal' },
  { c: '011', d: 'Cambio de Ballast o Driver' },
  { c: '012', d: 'Cambio de CFE dañada' },
  { c: '013', d: 'Cambio de CFE averiada' },
  { c: '026', d: 'Reparación de conexión' },
  { c: '037', d: 'Cambio de contactor dañado' },
  { c: '041', d: 'Circuito en funcionamiento normal' },
  { c: '047', d: 'Cambio de porta CFE' },
  { c: '052', d: 'Cambio de Ignitor' },
  { c: '054', d: 'Falla subterránea' },
  { c: '072', d: 'Normalización de luminaria o gancho virado' },
  { c: '126', d: 'Cambio de lámpara agotada' },
  { c: '129', d: 'Apriete CFE suelta' },
  { c: '130', d: 'Automático operado' },
  { c: '131', d: 'Automático operado por 3eros' },
  { c: '999', d: 'Otros' },
];
const DESC_CODIGO = {};
[...CAT_PUNTO, ...CAT_MONOPOSTE, ...CAT_CIRCUITO].forEach((x) => { DESC_CODIGO[x.c] = x.d; });
// ---- Librería de códigos (tablas codigos_falla / codigos_cierre), con las listas fijas de arriba como respaldo ----
const LIBRERIA = { solo: {},  falla: { punto: null, monoposte: null, circuito: null }, cierre: null, desc: { punto: {}, monoposte: {}, circuito: {}, cierre: {} }, frec: null };
const LS_LIBRERIA = 'fm_libreria_v1';
function libreriaAplicar(d) {
  ['punto', 'monoposte', 'circuito'].forEach((cat) => {
    const filas = (d.falla || []).filter((f) => f.categoria === cat);
    LIBRERIA.desc[cat] = Object.fromEntries(filas.map((f) => [f.codigo, f.descripcion]));
    LIBRERIA.falla[cat] = filas.filter((f) => f.activo).sort((a, b) => (a.orden - b.orden) || a.codigo.localeCompare(b.codigo)).map((f) => ({ c: f.codigo, d: f.descripcion }));
    filas.forEach((f) => { DESC_CODIGO[f.codigo] = f.descripcion; if (f.solo_cierres && f.solo_cierres.length) LIBRERIA.solo[f.codigo] = f.solo_cierres; else delete LIBRERIA.solo[f.codigo]; });
  });
  const ci = d.cierre || [];
  LIBRERIA.desc.cierre = Object.fromEntries(ci.map((f) => [f.codigo, f.descripcion]));
  LIBRERIA.cierre = ci.filter((f) => f.activo).sort((a, b) => (a.orden - b.orden) || a.codigo.localeCompare(b.codigo)).map((f) => ({ c: f.codigo, d: f.descripcion, corte: !!f.corte }));
  LIBRERIA.frec = d.frec || null;
}
async function cargarLibreria() {
  try {
    const [falla, cierre] = await Promise.all([select('codigos_falla', 'select=categoria,codigo,descripcion,orden,activo,solo_cierres'), select('codigos_cierre', 'select=codigo,descripcion,orden,activo,corte')]);
    let frec = null; try { frec = await rpc('codigos_frecuentes', { p_dias: 90 }); } catch (e) { /* sin frecuentes */ }
    const d = { falla, cierre, frec };
    libreriaAplicar(d);
    try { localStorage.setItem(LS_LIBRERIA, JSON.stringify(d)); } catch (e) { /* sin almacenamiento */ }
  } catch (e) {
    try { const c = localStorage.getItem(LS_LIBRERIA); if (c) libreriaAplicar(JSON.parse(c)); } catch (e2) { /* se usan las listas fijas */ }
  }
}
// Códigos activos de una lista (punto, monoposte, circuito o cierre). Con "incluir", ese código aparece aunque esté desactivado.
function catalogoActivo(cat, incluir) {
  const lib = cat === 'cierre' ? LIBRERIA.cierre : LIBRERIA.falla[cat];
  const fijo = cat === 'cierre' ? CAT_CIERRES : cat === 'circuito' ? CAT_CIRCUITO : cat === 'monoposte' ? CAT_MONOPOSTE : CAT_PUNTO;
  const lista = (lib && lib.length ? lib : fijo).slice();
  if (incluir && !lista.some((x) => x.c === incluir)) {
    const d = LIBRERIA.desc[cat] && LIBRERIA.desc[cat][incluir];
    if (d) lista.push({ c: incluir, d });
  }
  return lista;
}
// Categoría de código de una falla: circuito, monoposte o punto (un código como F01, F02 o F03 se llama distinto en cada una)
function catFalla(f) {
  if (f.cascada || f.tipo === 'linea' || f.tipo === 'circuito') return 'circuito';
  return (String(f.simb_poste || '').toUpperCase().trim() === 'MONOPOSTE' || ['F02', 'F03'].includes(f.tipo_falla)) ? 'monoposte' : 'punto';
}
// Nombre del código según el tipo de poste (monoposte / punto / circuito)
function descFalla(f) {
  const cat = catFalla(f), cod = f.tipo_falla;
  for (const c of [cat, 'punto']) {
    const d = LIBRERIA.desc[c] && LIBRERIA.desc[c][cod];
    if (d) return d;
    const it = (c === 'circuito' ? CAT_CIRCUITO : c === 'monoposte' ? CAT_MONOPOSTE : CAT_PUNTO).find((x) => x.c === cod);
    if (it) return it.d;
    if (cat === 'circuito') break;
  }
  return DESC_CODIGO[cod] || '';
}
// Con más de 6 códigos: los 6 más usados primero y luego el resto (OTRO / 999 al final)
function htmlCodigosGrupo(cat, items, fila) {
  const esOtro = (x) => x.c === 'OTRO' || (cat === 'cierre' && x.c === '999');
  const norm = items.filter((x) => !esOtro(x)), otros = items.filter(esOtro);
  const frec = (LIBRERIA.frec && LIBRERIA.frec[cat]) || [];
  const top = frec.map((c) => norm.find((x) => x.c === c)).filter(Boolean).slice(0, 6).sort((x, y) => x.c.localeCompare(y.c, 'es', { numeric: true }));
  if (norm.length <= 6 || top.length < 3) return items.map(fila).join('');
  const resto = norm.filter((x) => !top.includes(x)).concat(otros);
  const sec = (t) => `<div class="codigos-sec">${t}</div>`;
  return sec('Más frecuentes') + top.map(fila).join('') + sec('Otros códigos') + resto.map(fila).join('');
}
const filaCierre = (x) => `<button type="button" class="codigo${x.corte ? ' corte' : ''}" data-t="${esc(x.c + ' ' + x.d)}"><b>${x.corte ? '⚡' : esc(x.c)}</b><span>${esc(x.d)}</span></button>`;
// "Cortado Suministro Distribución" va siempre primero y destacado
const htmlCierres = (codFalla) => { const solo = codFalla && LIBRERIA.solo[codFalla]; const it = catalogoActivo('cierre').filter((x) => !solo || solo.includes(x.c)); return `<div class="codigos">${it.filter((x) => x.corte).map(filaCierre).join('')}${htmlCodigosGrupo('cierre', it.filter((x) => !x.corte), filaCierre)}</div>`; };
const ETIQUETA_ESTADO = { reportada: 'Reportada', pendiente: 'Pendiente', reiterada: 'Reiterada', reparada: 'Reparada' };
const COLOR_ESTADO = { reportada: '#f2b705', pendiente: '#2fa8d8', reiterada: '#7b3fe4', reparada: '#2e9e57', vencida: '#d33a2c' };
// Amarillo reportada, morado reiterada, celeste pendiente; pasan a rojo con más de 48 h (reportada/reiterada,
// desde que se informó) o más de 7 días (pendiente, también desde que se informó).
// Modo mantenedor (camiones y contratistas por mantenedor): nunca rojo; la falla atrasada parpadea en su color.
// Reportada/reiterada se atrasan desde las 48 h (1 día de atraso) y las pendientes desde las 120 h, contadas desde que se informó.
let MODO_MANT = false;
// Fecha de ingreso «efectiva»: corrida el tiempo que la falla estuvo pausada (la pausa no cuenta para el atraso ni el color)
function fInfEf(p) {
  const b = p.fecha_falla_real || p.fecha_falla;
  return b && p.pausa_acumulada_seg ? new Date(Date.parse(b) + p.pausa_acumulada_seg * 1000).toISOString() : b;
}
function diasAtraso(p) {
  if (p.estado === 'reparada') return 0;
  const f = p.estado === 'pendiente' ? (fInfEf(p) || p.fecha_pendiente) : fInfEf(p);
  const t = f ? Date.parse(f) : NaN;
  if (isNaN(t)) return 0;
  const h = (Date.now() - t) / 3600000;
  if (p.estado === 'pendiente') return h >= 120 ? Math.floor(h / 24) - 4 : 0;
  return h >= 48 ? Math.floor(h / 24) - 1 : 0;
}
function claveColor(p) {
  if (p.estado === 'reparada') return 'reparada';
  if (MODO_MANT) return p.estado === 'pendiente' ? 'pendiente' : (p.estado === 'reiterada' ? 'reiterada' : 'reportada');
  const ms = (d) => { const t = d ? Date.parse(d) : NaN; return isNaN(t) ? null : Date.now() - t; };
  if (p.estado === 'pendiente') { const t = ms(fInfEf(p) || p.fecha_pendiente); return t !== null && t > 120 * 3600000 ? 'vencida' : 'pendiente'; }
  const t = ms(fInfEf(p));
  if (t !== null && t > 48 * 3600000) return 'vencida';
  return p.estado === 'reiterada' ? 'reiterada' : 'reportada';
}

/* ---------------------------- utilidades ---------------------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// Texto seguro con los teléfonos de 9 dígitos (móvil 9… o fijo 2…) convertidos en botón de llamada
function escTel(v) {
  return esc(v).replace(/(?<![\d+])(?<![A-Za-z]-)((?:\+?56[ ]?)?[29](?:[ .\-]?\d){8})(?!\d)/g, (m) => {
    const d = m.replace(/\D/g, '');
    return `<a class="tel-btn" href="tel:+${d.length > 9 ? d : '56' + d}">📞 ${m}</a>`;
  });
}

/* Fechas en hora de Chile (misma lógica que la página web) */
const ZONA_CHILE = 'America/Santiago';
const FMT_PARTES_CHILE = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONA_CHILE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const FMT_VISTA = new Intl.DateTimeFormat('es-CL', {
  timeZone: ZONA_CHILE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
function fechaChileLocal(fechaStr, hh = 0, mm = 0, ss = 0) {
  const [y, m, d] = fechaStr.split('-').map(Number);
  const suponiendoUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  const desfase = (t) => {
    const p = Object.fromEntries(FMT_PARTES_CHILE.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - t;
  };
  const DIA = 24 * 3600 * 1000;
  const candidatos = [...new Set([desfase(suponiendoUtc - DIA), desfase(suponiendoUtc + DIA)])].map((off) => suponiendoUtc - off);
  const validos = candidatos.filter((t) => desfase(t) === suponiendoUtc - t);
  return new Date(validos.length ? Math.min(...validos) : Math.max(...candidatos));
}
function hoyChileStr() {
  const p = Object.fromEntries(FMT_PARTES_CHILE.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function horaChileStr() {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
}
function sumarDiasStr(fechaStr, dias) {
  const [y, m, d] = fechaStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}
function fmtFecha(iso) { return iso ? FMT_VISTA.format(new Date(iso)) : '—'; }
// Fecha corta y hora en horario de Chile (dd/mm, hh:mm). Vacía si no hay fecha.
function fmtFechaHoraCorta(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}, ${p.hour}:${p.minute}`;
}
// Duración desde que se informó la falla (mismo criterio que la web de escritorio); si ya se reparó, se detiene en la fecha de reparación.
function fmtDuracion(iso, finIso, descontarSeg) {
  if (!iso) return '—';
  const ms = (finIso ? new Date(finIso).getTime() : Date.now()) - new Date(iso).getTime() - (descontarSeg || 0) * 1000;
  if (isNaN(ms) || ms < 0) return '0 min';
  const total = Math.floor(ms / 60000);
  const dias = Math.floor(total / 1440), horas = Math.floor((total % 1440) / 60), min = total % 60;
  const partes = [];
  if (dias > 0) partes.push(`${dias} día${dias !== 1 ? 's' : ''}`);
  if (horas > 0) partes.push(`${horas} h`);
  if (dias === 0 && min > 0) partes.push(`${min} min`);
  return partes.length ? partes.join(' ') : '0 min';
}
function fmtFechaCorta(fechaStr) { const [y, m, d] = fechaStr.split('-'); return `${d}-${m}-${y}`; }
function hace(iso) {
  if (!iso) return '';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}
function distanciaM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function fmtDist(m) { return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`; }
// La ficha de la falla tapa la parte baja del mapa: se corre el mapa para que el punto quede visible,
// en el centro de lo que se ve sobre la ficha (antes quedaba justo detrás y parecía que no se centraba).
function verSobreFicha(ll) {
  if (!map || !ll) return;
  let aplicado = 0;   // cuánto se corrió ya (la ficha puede crecer cuando termina de cargar y hay que corregir)
  const sf = S.sobreFicha = { aplicado: 0, movido: false };   // al cerrar la ficha se devuelve el mapa, salvo que lo hayas movido tú
  if (!S._sfEscucha) { S._sfEscucha = true; map.on('dragstart zoomstart', () => { if (S.sobreFicha) S.sobreFicha.movido = true; }); }
  const ajustar = () => {
    if (!hojaAbierta) return;
    const m = $('#map').getBoundingClientRect();
    // la ficha sube desde abajo con una animación: se usa su alto final, no su posición del momento
    const tapado = Math.min(Math.max(0, $('#hoja').offsetHeight - (window.innerHeight - m.bottom)), m.height * 0.7) / 2;
    if (Math.abs(tapado - aplicado) > 1) { map.panBy([0, tapado - aplicado], { animate: false }); aplicado = tapado; sf.aplicado = tapado; }
  };
  setTimeout(ajustar, 150); setTimeout(ajustar, 900);
}
function centroGeom(g) {
  const pts = [];
  (function rec(c) { if (typeof c[0] === 'number') pts.push(c); else c.forEach(rec); })(g.coordinates);
  let mnLa = 90, mxLa = -90, mnLo = 180, mxLo = -180;
  pts.forEach(([lo, la]) => { mnLa = Math.min(mnLa, la); mxLa = Math.max(mxLa, la); mnLo = Math.min(mnLo, lo); mxLo = Math.max(mxLo, lo); });
  return [(mnLa + mxLa) / 2, (mnLo + mxLo) / 2];
}

let toastT = null;
function toast(msg, tipo = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = tipo;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, tipo === 'error' ? 6000 : 3500);
}

/* ------------------------- sesión y API (REST) ------------------------- */
class SesionExpirada extends Error { constructor() { super('Tu sesión expiró. Vuelve a iniciar sesión.'); this.name = 'SesionExpirada'; } }
let sesion = null;
function cargarSesion() { try { sesion = JSON.parse(localStorage.getItem(LS_SESION)); } catch (e) { sesion = null; } }
function guardarSesion(s) {
  sesion = s;
  try { s ? localStorage.setItem(LS_SESION, JSON.stringify(s)) : localStorage.removeItem(LS_SESION); } catch (e) { /* sin almacenamiento */ }
}
function sesionDesde(d) {
  return {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
    user_id: (d.user && d.user.id) || (sesion && sesion.user_id) || null,
  };
}
async function authPost(path, body) {
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch (e) { throw new Error('Sin conexión. Revisa tu señal e intenta de nuevo.'); }
  const data = await res.json().catch(() => ({}));
  return { res, data };
}
async function iniciarSesion(email, password) {
  const { res, data } = await authPost('/auth/v1/token?grant_type=password', { email, password });
  if (!res.ok) {
    const m = String(data.error_description || data.msg || data.message || '');
    throw new Error(/invalid login/i.test(m) ? 'Correo o contraseña incorrectos.' : (m || 'No se pudo iniciar sesión.'));
  }
  guardarSesion(sesionDesde(data));
}
let refrescando = null;
function refrescarSesion() {
  if (refrescando) return refrescando;
  refrescando = (async () => {
    try {
      if (!sesion || !sesion.refresh_token) throw new SesionExpirada();
      const { res, data } = await authPost('/auth/v1/token?grant_type=refresh_token', { refresh_token: sesion.refresh_token });
      if (!res.ok) {
        if (res.status >= 400 && res.status < 500) { guardarSesion(null); throw new SesionExpirada(); }
        throw new Error('No se pudo renovar la sesión. Intenta de nuevo.');
      }
      guardarSesion(sesionDesde(data));
    } finally { refrescando = null; }
  })();
  return refrescando;
}
async function tokenVigente() {
  if (!sesion) throw new SesionExpirada();
  if (sesion.expires_at - Date.now() / 1000 < 60) await refrescarSesion();
  return sesion.access_token;
}
async function api(path, { method = 'GET', body, prefer } = {}, reintento = false) {
  const token = await tokenVigente();
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method,
      headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) { throw new Error('Sin conexión. Revisa tu señal e intenta de nuevo.'); }
  if (res.status === 401 && !reintento) { await refrescarSesion(); return api(path, { method, body, prefer }, true); }
  const txt = await res.text();
  let data = null;
  try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
  if (!res.ok) throw new Error((data && (data.message || data.hint || data.error_description)) || `Error ${res.status}`);
  return data;
}
const select = (tabla, q) => api(`/rest/v1/${tabla}?${q}`);
const rpc = (fn, args) => api(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args || {} });

/* ------------------------------ fotos de reparación ------------------------------ */
// Cada foto se reduce en el teléfono antes de subirla: lado mayor 1280 px, JPEG ~70 % (unos 150–250 KB en vez de 3–6 MB).
const MAX_FOTOS = 4, FOTO_LADO = 1280, FOTO_CALIDAD = 0.7, FOTO_MAX_BYTES = 400 * 1024;
async function comprimirFoto(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch (e) {
    img = await new Promise((ok, mal) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => mal(new Error('No se pudo leer la foto.')); im.src = URL.createObjectURL(file); });
  }
  const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
  const k = Math.min(1, FOTO_LADO / Math.max(w0, h0));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w0 * k)); cv.height = Math.max(1, Math.round(h0 * k));
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  if (img.close) img.close();
  let q = FOTO_CALIDAD, blob;
  for (;;) {
    blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', q));
    if (!blob) throw new Error('No se pudo procesar la foto.');
    if (blob.size <= FOTO_MAX_BYTES || q <= 0.4) break;
    q = Math.round((q - 0.1) * 10) / 10;
  }
  return blob;
}
async function subirFoto(fallaId, blob, soloSubir, rpcRegistro) {
  const ruta = `${fallaId}/${(crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2))}.jpg`;
  const token = await tokenVigente();
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/storage/v1/object/fotos-reparacion/${ruta}`, {
      method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob,
    });
  } catch (e) { throw new Error('Sin conexión al subir la foto. Intenta de nuevo.'); }
  if (!res.ok) throw new Error('No se pudo subir la foto (' + res.status + ').');
  if (soloSubir) return ruta;   // aporte: la falla aún no existe; la foto se registra dentro de registrar_aporte
  await rpc(rpcRegistro || 'registrar_foto_falla', { p_falla_id: fallaId, p_ruta: ruta, p_bytes: blob.size });
}
// Foto opcional al REPORTAR una falla (1 por falla, aparte de las fotos de la reparación)
function htmlFotoReporte() {
  return `<h3>Foto (opcional)</h3>
    <div id="fpVista" class="fotos"></div>
    <div class="fila-btns">
      <button type="button" id="fpCam" class="btn btn-secundario" aria-label="Tomar foto" title="Tomar foto">📷</button>
      <button type="button" id="fpGal" class="btn btn-secundario" aria-label="Elegir de la galería" title="Galería">🖼</button>
    </div>
    <input id="fpInCam" type="file" accept="image/*" capture="environment" hidden>
    <input id="fpInGal" type="file" accept="image/*" hidden>`;
}
// Devuelve () => blob|null con la foto elegida
function activarFotoReporte(h) {
  let foto = null;   // { blob, url }
  const pintar = () => {
    $('#fpVista', h).innerHTML = foto ? `<div class="foto"><img src="${foto.url}" alt="Foto del reporte"><button type="button" aria-label="Quitar foto">✕</button></div>` : '';
    const q = $('#fpVista button', h);
    if (q) q.addEventListener('click', () => { URL.revokeObjectURL(foto.url); foto = null; pintar(); });
    $('#fpCam', h).disabled = $('#fpGal', h).disabled = !!foto;
  };
  const poner = async (files) => {
    const f = files && files[0]; if (!f) return;
    try { const blob = await comprimirFoto(f); foto = { blob, url: URL.createObjectURL(blob) }; } catch (e) { toast(e.message, 'error'); }
    pintar();
  };
  $('#fpCam', h).addEventListener('click', () => $('#fpInCam', h).click());
  $('#fpGal', h).addEventListener('click', () => $('#fpInGal', h).click());
  ['fpInCam', 'fpInGal'].forEach((id) => $('#' + id, h).addEventListener('change', (e) => { poner(e.target.files); e.target.value = ''; }));
  return () => (foto ? foto.blob : null);
}
async function subirFotoReporte(fallaId, blob) {
  if (!blob) return;
  try { await subirFoto(fallaId, blob, false, 'registrar_foto_reporte'); }
  catch (e) { toast('La falla quedó registrada, pero la foto no se pudo subir: ' + e.message, 'error'); }
}
async function urlFoto(ruta) {
  const r = await api(`/storage/v1/object/sign/fotos-reparacion/${ruta}`, { method: 'POST', body: { expiresIn: 3600 } });
  return r && r.signedURL ? SUPABASE_URL + '/storage/v1' + r.signedURL : null;
}

/* Borrador de la reparación: si Android cierra la app mientras se usa la cámara, el formulario se recupera solo */
function idbAbrir() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open('fm_borrador', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('b');
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
async function bdGet(k) {
  try { const d = await idbAbrir(); return await new Promise((ok, mal) => { const q = d.transaction('b').objectStore('b').get(k); q.onsuccess = () => ok(q.result); q.onerror = () => mal(q.error); }); }
  catch (e) { return null; }
}
async function bdSet(k, v) {
  try { const d = await idbAbrir(); await new Promise((ok, mal) => { const t = d.transaction('b', 'readwrite'); t.objectStore('b').put(v, k); t.oncomplete = ok; t.onerror = () => mal(t.error); }); }
  catch (e) { /* sin borrador */ }
}
async function bdDel(k) {
  try { const d = await idbAbrir(); await new Promise((ok, mal) => { const t = d.transaction('b', 'readwrite'); t.objectStore('b').delete(k); t.oncomplete = ok; t.onerror = () => mal(t.error); }); }
  catch (e) { /* */ }
}
async function restaurarBorrador() {
  const b = await bdGet('cierre');
  if (!b) return;
  const f = S.features.find((x) => x.properties.id === b.id);
  if (Date.now() - b.ts > 2 * 3600e3 || !f || f.properties.estado === 'reparada' || !puedeCerrar()) { bdDel('cierre'); return; }
  formCierre(f.properties, b);
  toast('Recuperamos la reparación que estabas haciendo', 'ok');
}

// Cámara dentro de la app (así Android no la deja en segundo plano). Devuelve la foto, null si se cancela
// o undefined si la cámara no está disponible (entonces se usa la cámara del sistema).
async function abrirCamara() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return undefined;
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
  catch (e) { return undefined; }
  return new Promise((ok) => {
    const ov = document.createElement('div');
    ov.id = 'camOv';
    ov.innerHTML = '<video playsinline muted autoplay></video><div class="cam-barra"><button type="button" id="camCancel">Cancelar</button><button type="button" id="camShot" aria-label="Capturar"></button><span></span></div>';
    document.body.appendChild(ov);
    const v = ov.querySelector('video'); v.srcObject = stream;
    const fin = (r) => { stream.getTracks().forEach((t) => t.stop()); ov.remove(); ok(r); };
    ov.querySelector('#camCancel').onclick = () => fin(null);
    ov.querySelector('#camShot').onclick = () => {
      if (!v.videoWidth) return;
      const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
      cv.getContext('2d').drawImage(v, 0, 0);
      cv.toBlob((b) => fin(b || null), 'image/jpeg', 0.92);
    };
  });
}

// Visor a pantalla completa: se abre al tocar una miniatura

// Descarga la foto que se está viendo: el enlace firmado lleva ?download= y el servidor la entrega como archivo (no se abre otra pestaña)
function descargarFotoVisor(url, nombre) {
  const a = document.createElement('a');
  a.href = /^(blob|data):/.test(url) ? url : url + (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(nombre);
  if (/^(blob|data):/.test(url)) a.download = nombre;
  a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
}
// base: prefijo del nombre del archivo al descargar, p. ej. «OS26-1423_r» → OS26-1423_r_1.jpg (r = reparación, f = foto del reporte)
function abrirFotoGrande(urls, i, base) {
  cerrarFotoGrande();
  let k = i || 0;
  const lb = document.createElement('div');
  lb.id = 'lbFoto';
  lb.innerHTML = `<button class="lb-x" aria-label="Cerrar">✕</button><button class="lb-dl" id="lbDesc" aria-label="Descargar foto" title="Descargar"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg></button><img alt="Foto de la reparación">
    <div class="lb-barra"><button id="lbAnt" aria-label="Anterior">‹</button><span id="lbPos"></span><button id="lbSig" aria-label="Siguiente">›</button></div>
    <button class="lb-cerrar" aria-label="Cerrar">Cerrar</button>`;
  document.body.appendChild(lb);
  // Zoom con los dedos (pellizcar), arrastrar al ampliar y doble toque para acercar/alejar
  const img = lb.querySelector('img');
  let z = 1, tx = 0, ty = 0;
  const ptrs = new Map();
  let pin = null, arr = null, ultimoToque = 0;
  const aplicar = () => {
    if (z <= 1.001) { z = 1; tx = 0; ty = 0; }
    else {
      const mx = (img.clientWidth * z - window.innerWidth) / 2, my = (img.clientHeight * z - window.innerHeight) / 2;
      tx = Math.max(-Math.max(mx, 0) - 60, Math.min(Math.max(mx, 0) + 60, tx));
      ty = Math.max(-Math.max(my, 0) - 60, Math.min(Math.max(my, 0) + 60, ty));
    }
    img.style.transform = `translate(${tx}px,${ty}px) scale(${z})`;
    lb.classList.toggle('lb-zoom', z > 1.001);
  };
  const reiniciarZoom = () => { z = 1; tx = 0; ty = 0; aplicar(); };
  const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  img.addEventListener('pointerdown', (e) => {
    try { img.setPointerCapture(e.pointerId); } catch (x) { /* */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { pin = { d: dist(), z }; arr = null; }
    else if (ptrs.size === 1) arr = { x: e.clientX, y: e.clientY, tx, ty, t: Date.now(), mov: false };
  });
  img.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2 && pin) { z = Math.max(1, Math.min(6, pin.z * dist() / pin.d)); aplicar(); }
    else if (ptrs.size === 1 && arr) {
      const dx = e.clientX - arr.x, dy = e.clientY - arr.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) arr.mov = true;
      if (z > 1.001) { tx = arr.tx + dx; ty = arr.ty + dy; aplicar(); }
    }
  });
  const soltar = (e) => {
    const era = arr;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pin = null;
    if (ptrs.size === 1) { const [r] = [...ptrs.values()]; arr = { x: r.x, y: r.y, tx, ty, t: Date.now(), mov: true }; }
    else if (ptrs.size === 0) {
      arr = null;
      if (e.type === 'pointerup' && era && !era.mov) {   // un toque simple: dos seguidos = zoom
        const ahora = Date.now();
        if (ahora - ultimoToque < 320) { z = z > 1.001 ? 1 : 2.5; if (z > 1) { const r = img.getBoundingClientRect(); tx = (r.left + r.width / 2 - e.clientX) * 1.5; ty = (r.top + r.height / 2 - e.clientY) * 1.5; } aplicar(); ultimoToque = 0; }
        else ultimoToque = ahora;
      }
    }
  };
  img.addEventListener('pointerup', soltar); img.addEventListener('pointercancel', soltar);
  img.addEventListener('wheel', (e) => { e.preventDefault(); z = Math.max(1, Math.min(6, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))); aplicar(); }, { passive: false });
  const pintar = () => {
    reiniciarZoom();
    lb.querySelector('img').src = urls[k];
    lb.querySelector('#lbPos').textContent = `${k + 1} / ${urls.length}`;
    lb.querySelector('#lbAnt').style.visibility = lb.querySelector('#lbSig').style.visibility = urls.length > 1 ? 'visible' : 'hidden';
  };
  lb.querySelector('#lbAnt').onclick = (e) => { e.stopPropagation(); k = (k - 1 + urls.length) % urls.length; pintar(); };
  lb.querySelector('#lbSig').onclick = (e) => { e.stopPropagation(); k = (k + 1) % urls.length; pintar(); };
  lb.querySelector('#lbDesc').onclick = (e) => { e.stopPropagation(); descargarFotoVisor(urls[k], `${base || 'foto'}_${k + 1}.jpg`); };
  lb.querySelector('.lb-x').onclick = cerrarFotoGrande;
  lb.querySelector('.lb-cerrar').onclick = cerrarFotoGrande;
  lb.onclick = (e) => { if (e.target === lb) cerrarFotoGrande(); };
  // El botón "atrás" del teléfono también cierra el visor
  try { history.pushState({ lbFoto: 1 }, ''); lb._hist = true; } catch (e) { /* */ }
  pintar();
}
function cerrarFotoGrande() {
  const lb = document.getElementById('lbFoto');
  if (!lb) return;
  lb.remove();
  if (lb._hist && history.state && history.state.lbFoto) { lbVolviendo = true; try { history.back(); } catch (e) { lbVolviendo = false; } }
}
// El "atrás" del visor no debe cerrar también la ficha que hay debajo (esa también usa el historial)
let lbVolviendo = false;
window.addEventListener('popstate', (e) => {
  const lb = document.getElementById('lbFoto');
  if (lbVolviendo) { lbVolviendo = false; e.stopImmediatePropagation(); return; }
  if (lb) { lb._hist = false; lb.remove(); e.stopImmediatePropagation(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarFotoGrande(); });

/* ------------------------------ estado ------------------------------ */
const S = {
  modo: { tipo: 'agregar', fecha: null, inspId: null },
  perfil: null,
  funciones: null,
  features: [],       // fallas_geojson (todas las que devuelve la base)
  activas: [],        // no reparadas
  pos: null,          // {lat, lng, prec}
  watchId: null,
  centrarAlFijar: false,
  vista: 'mapa',
  filtro: 'todas',
  estadosOff: {},
  pausadas: [], verPausadas: false,
  busqueda: '',
  instalar: null,
};
const rol = () => (S.perfil ? S.perfil.rol : null);

/* ---- Funciones por perfil: lo que cada usuario puede hacer lo define la grilla (Perfiles y permisos). tiene(f) = perfil + excepciones individuales ---- */
const ORDEN_ROLES_LEGADO = ['admin', 'ito', 'ito2', 'contratista', 'contratista2', 'contratista3', 'camion', 'observador'];
// Valores de fábrica (admin, ito, ito2, c1, c2, c3, camion, observador). Solo se usan si la base aún no tiene la grilla o no hay señal ni copia guardada.
const FUNCIONES_LEGADO = {
  mapa_ver: '11111111', suministro_indicador: '11111111', suministro_avisos: '11100000', filtro_asignacion: '10011100', modo_historial: '10000000', ver_fecha_real: '10000000',
  informar_falla: '11101100', notificador_externo: '00000000', informar_inspeccion: '11100000',
  inspecciones_propias: '11100000', inspecciones_todas: '10100100', inspeccion_editar: '10000000', inspeccion_asignar_lote: '10000100', operativo_activar: '10000000',
  falla_editar_propia: '11101100', falla_editar_cualquiera: '10000000', falla_cambiar_contrato: '11101100', falla_comentar: '11111110', pasar_a_masivo: '00000000', asignacion_quitar: '10000000',
  reparacion_asignar_camion: '10011100', reparacion_cerrar: '10011110', reparacion_editar_propia: '10011110', foto_obligatoria: '00000000', aporte_registrar: '00000010', maestros: '10011100', ubicacion_gps_compartir: '00000010',
  todas_fallas: '11111100', columnas_asignacion: '10011100', exportar_csv: '11111100', estadisticas: '11100000', estadisticas_inspecciones: '11100000', analisis: '10100000',
  rendimiento_cuadrillas: '10000000', fiscalizacion: '00000000', ubicacion_camiones: '10000000',
  push_falla_informada: '00011100', push_falla_asignada: '00000010', push_falla_reparada: '11111100',
  admin_usuarios: '10000000', admin_contratos: '10000000', admin_catalogos: '10000000', admin_perfiles: '10000000', ver_como: '10000000',
};
function tiene(f) {
  if (S.funciones) return S.funciones.has(f);
  const u = S.perfil || {};
  const i = ORDEN_ROLES_LEGADO.indexOf(u.rol), bits = FUNCIONES_LEGADO[f];
  const casilla = { pasar_a_masivo: u.puede_pasar_a_masivo, foto_obligatoria: u.foto_obligatoria, rendimiento_cuadrillas: u.ver_cuadrillas, ubicacion_camiones: u.ubic_col ? u.ver_ubicacion : u.ver_cuadrillas }[f];
  return (!!bits && i >= 0 && bits[i] === '1') || !!casilla;
}
let ULT_CONEXION = 0;
function registrarConexion() {   // avisa a la base que esta persona usa la app (como máximo cada 5 min)
  if (Date.now() - ULT_CONEXION < 300000) return;
  ULT_CONEXION = Date.now();
  rpc('registrar_conexion').catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.perfil) registrarConexion(); });
async function cargarFunciones() {
  registrarConexion();
  S.funciones = null;
  try {
    const r = await rpc('mis_funciones');
    if (Array.isArray(r)) {
      S.funciones = new Set(r);
      try { localStorage.setItem(LS_FUNC, JSON.stringify({ uid: S.perfil.id, f: r })); } catch (e) { /* */ }
      return;
    }
  } catch (e) { if (e.name === 'SesionExpirada') throw e; }
  // Sin señal o sin la grilla en la base: última copia guardada de este mismo usuario
  try { const c = JSON.parse(localStorage.getItem(LS_FUNC)); if (c && c.uid === S.perfil.id && Array.isArray(c.f)) S.funciones = new Set(c.f); } catch (e) { /* */ }
}
const rolVisible = () => (rol() === 'contratista2' || rol() === 'contratista3' ? 'contratista' : rol());
const puedeReportar = () => tiene('informar_falla');
const puedeAsignar = () => tiene('reparacion_asignar_camion');
const puedeCerrar = () => tiene('reparacion_cerrar');

function ocupar(btn, fn) {
  return async (ev) => {
    if (btn.disabled) return;
    btn.disabled = true;
    const txt = btn.textContent;
    try { await fn(ev); } catch (e) { if (e.name === 'SesionExpirada') { salir(e.message); } else { toast(e.message || 'Ocurrió un error', 'error'); } }
    finally { if (document.body.contains(btn)) { btn.disabled = false; btn.textContent = txt; } }
  };
}

/* ------------------------- hoja inferior ------------------------- */
let hojaAbierta = false, hojaVolviendo = false;
function abrirHoja(html) {
  bajarHoja(0);
  $('#hojaContenido').innerHTML = html;
  $('#hoja').classList.remove('hoja-menu', 'hoja-form');
  $('#hoja').hidden = false;
  $('#velo').hidden = false;
  $('#hoja').scrollTop = 0;
  if (!hojaAbierta) { hojaAbierta = true; try { history.pushState({ hoja: 1 }, ''); } catch (e) { /* */ } }
  return $('#hojaContenido');
}
// Formulario en dos columnas: la confirmación queda fija abajo y solo se desplaza el listado
/* La alita de las ventanas inferiores se puede arrastrar hacia abajo para ver mejor el mapa; arrastrándola hacia arriba (o tocándola) vuelve a su lugar */
let hojaBajada = 0;
function bajarHoja(dy) {
  const hoja = $('#hoja'); if (!hoja) return 0;
  const tope = Math.max(0, hoja.offsetHeight - 120);   // siempre queda a la vista la alita y el título
  hojaBajada = Math.min(Math.max(0, dy), tope);
  hoja.style.transform = hojaBajada ? `translateY(${hojaBajada}px)` : '';
  hoja.style.animation = hojaBajada ? 'none' : '';
  hoja.classList.toggle('bajada', hojaBajada > 8);
  $('#velo').classList.toggle('bajada', hojaBajada > 8);
  return hojaBajada;
}
{
  const asa = $('.hoja-asa');
  let y0 = null, base = 0, movio = false;
  asa.addEventListener('pointerdown', (e) => { y0 = e.clientY; base = hojaBajada; movio = false; try { asa.setPointerCapture(e.pointerId); } catch (er) { /* */ } });
  asa.addEventListener('pointermove', (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    if (Math.abs(dy) > 4) movio = true;
    if (movio) bajarHoja(base + dy);
  });
  const fin = () => {
    if (y0 == null) return;
    y0 = null;
    if (!movio) bajarHoja(hojaBajada ? 0 : Math.round($('#hoja').offsetHeight * 0.55));   // un toque alterna
    else if (hojaBajada < 40) bajarHoja(0);
  };
  asa.addEventListener('pointerup', fin); asa.addEventListener('pointercancel', fin);
}
function abrirHojaForm(html) { const h = abrirHoja(html); $('#hoja').classList.add('hoja-form'); return h; }
function cerrarHoja(desdePop) {
  if (!hojaAbierta) return;
  hojaAbierta = false;
  bajarHoja(0);
  // Se había corrido el mapa para ver la falla sobre la ficha: al cerrarla vuelve a quedar en el centro
  if (typeof quitarMarcaCuaderno === 'function') quitarMarcaCuaderno();
  if (S.cqVolver) { S.cqVolver = false; setTimeout(() => { cambiarVista('cuaderno'); cargarCuaderno(false); }, 0); }
  const sf = S.sobreFicha; S.sobreFicha = null;
  if (sf && sf.aplicado > 1 && !sf.movido && map) map.panBy([0, -sf.aplicado], { animate: true, duration: 0.25 });
  $('#hoja').hidden = true;
  $('#velo').hidden = true;
  $('#hojaContenido').innerHTML = '';
  if (S.borradorId) { S.borradorId = null; bdDel('cierre'); }
  if (!desdePop && history.state && history.state.hoja) { hojaVolviendo = true; try { history.back(); } catch (e) { hojaVolviendo = false; } }
}
// Si la ficha se abrió desde una lista de la cuadrilla, al cerrarla a mano se vuelve a esa lista
function cuVolverLista() {
  if (!CU.retorno) return;
  CU.retorno = false; $('#cuVolverBtn').hidden = true;
  if (hojaAbierta) cerrarHoja(true);
  $('#pantallaCuad').hidden = false;
  const k = CU.lista; CU.lista = null;
  if (k) setTimeout(() => cuAbrirDetalle(k), 0);
}
$('#cuVolverBtn').addEventListener('click', cuVolverLista);
window.addEventListener('popstate', () => { if (hojaVolviendo) { hojaVolviendo = false; return; } if (hojaAbierta) { cerrarHoja(true); return; } if (window._cuPop && !$('#pantallaCuad').hidden) { window._cuPop(); return; } if (window._usrPop) window._usrPop(); });
$('#velo').addEventListener('click', () => cerrarHoja());
$('#hojaCerrar').addEventListener('click', () => cerrarHoja());

/* ----------------------------- login ----------------------------- */
function mostrarLogin(msg) {
  $('#pantallaApp').hidden = true;
  $('#pantallaLogin').hidden = false;
  const e = $('#loginError');
  e.hidden = !msg;
  e.textContent = msg || '';
}
$('#formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const btn = $('#loginBtn');
  btn.disabled = true; btn.textContent = 'Entrando…';
  $('#loginError').hidden = true;
  try {
    await iniciarSesion($('#loginEmail').value.trim(), $('#loginPass').value);
    $('#loginPass').value = '';
    await entrarApp();
  } catch (e) {
    mostrarLogin(e.message);
  } finally { btn.disabled = false; btn.textContent = 'Entrar'; }
});
$('#loginOlvido').addEventListener('click', async () => {
  const email = $('#loginEmail').value.trim();
  if (!email) { mostrarLogin('Escribe tu correo arriba y vuelve a tocar "Olvidé mi contraseña".'); return; }
  try {
    const { res } = await authPost('/auth/v1/recover', { email });
    mostrarLogin(res.ok ? 'Si el correo está registrado, recibirás un mensaje para crear una nueva contraseña.' : 'No se pudo enviar el correo. Intenta más tarde.');
  } catch (e) { mostrarLogin(e.message); }
});
function salir(msg) {
  guardarSesion(null);
  try { localStorage.removeItem(LS_PERFIL); localStorage.removeItem(LS_MODO); localStorage.removeItem(LS_FUNC); } catch (e) { /* */ }
  S.modo = { tipo: 'agregar', fecha: null, inspId: null };
  S.modoHist = false;
  S.recOn = false; if (capaRec) capaRec.clearLayers(); if (recLin) recLin.poner([]); $('#btnRecMapa').classList.remove('activo');
  detenerGPS();
  clearInterval(S.timer);
  cerrarHoja();
  S.perfil = null; MODO_MANT = false; S.funciones = null; S.features = []; S.activas = [];
  mostrarLogin(msg);
}

async function cargarPerfil() {
  try {
    const f = await select('usuarios', `id=eq.${sesion.user_id}&select=id,nombre,rol,foto_obligatoria`);
    if (!f || !f.length) { guardarSesion(null); throw new Error('Tu cuenta no tiene un perfil asignado en el sistema. Consulta con el administrador.'); }
    S.perfil = f[0];
    try { MODO_MANT = !!(await rpc('es_usuario_mantenedor', {})); } catch (e) { MODO_MANT = false; }   // sin el SQL: colores de siempre
    // Permiso para ver Cuadrillas (el admin siempre; los demás solo si el admin se lo habilitó)
    S.perfil.ver_cuadrillas = false; S.perfil.ver_ubicacion = false; S.perfil.ubic_col = false;
    try { const w = await select('usuarios', `id=eq.${sesion.user_id}&select=ver_ubicacion`); if (w && w[0]) { S.perfil.ver_ubicacion = !!w[0].ver_ubicacion; S.perfil.ubic_col = true; } } catch (e) { /* sin columna: sigue a Cuadrillas */ }
    S.perfil.puede_pasar_a_masivo = false;
    try { const m = await select('usuarios', `id=eq.${sesion.user_id}&select=puede_pasar_a_masivo`); if (m && m[0]) S.perfil.puede_pasar_a_masivo = !!m[0].puede_pasar_a_masivo; } catch (e) { /* sin columna: no se muestra el botón */ }
    try { const v = await select('usuarios', `id=eq.${sesion.user_id}&select=ver_cuadrillas`); if (v && v[0]) S.perfil.ver_cuadrillas = !!v[0].ver_cuadrillas; } catch (e) { /* sin columna */ }
    // Pauta de días de inspección (solo rol ito). Si la columna aún no existe, queda sin restricción.
    S.perfil.dias_inspeccion = null;
    if (S.perfil.rol === 'ito') {
      try { const d = await select('usuarios', `id=eq.${sesion.user_id}&select=dias_inspeccion`); if (d && d[0] && Array.isArray(d[0].dias_inspeccion)) S.perfil.dias_inspeccion = d[0].dias_inspeccion; } catch (e) { /* sin columna */ }
    }
    try { localStorage.setItem(LS_PERFIL, JSON.stringify(S.perfil)); } catch (e) { /* */ }
  } catch (e) {
    if (e.name === 'SesionExpirada') throw e;
    // Sin señal al abrir: se usa el último perfil guardado
    let p = null;
    try { p = JSON.parse(localStorage.getItem(LS_PERFIL)); } catch (e2) { /* */ }
    if (p && p.id === sesion.user_id) S.perfil = p; else throw e;
  }
  await cargarFunciones();
}

/* ------------------------------ mapa ------------------------------ */
let map, rend, rendSvg, capaCircuitos, capaPuntos, capaFallas, capaEmpalmes, marcadorPos, circuloPos;
let cacheBbox = null, cacheEmp = null;

/* ---------------- símbolo del punto según el tipo de poste (igual que en el escritorio) ---------------- */
// Dibuja la forma centrada en (x,y) con "radio" r en un canvas 2D.
function trazarForma(ctx, forma, x, y, r) {
  ctx.beginPath();
  const poli = (pts) => { pts.forEach(([a, b], i) => (i ? ctx.lineTo(x + a * r, y + b * r) : ctx.moveTo(x + a * r, y + b * r))); ctx.closePath(); };
  switch (forma) {
    case 'HORMIGON': poli([[-.9, -.9], [.9, -.9], [.9, .9], [-.9, .9]]); break;                                  // cuadrado
    case 'ACERO': poli([[0, -1.05], [1.05, .85], [-1.05, .85]]); break;                                            // triángulo
    case 'MONOPOSTE': poli([[0, -1.1], [.95, -.55], [.95, .55], [0, 1.1], [-.95, .55], [-.95, -.55]]); break;      // hexágono
    case 'ORNAMENTAL': poli([[0, -1.05], [1, -.32], [.62, .85], [-.62, .85], [-1, -.32]]); break;                 // pentágono
    case 'EMPALME': poli([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? .65 : 1.2; return [Math.cos(a) * k, Math.sin(a) * k]; })); break; // estrella (gorda: asoma como halo bajo el poste)
    case 'FACHADA': ctx.arc(x, y + r * .45, r * 1.05, Math.PI, 0); ctx.closePath(); break;                        // semicírculo
    default: ctx.arc(x, y, r, 0, Math.PI * 2);                                                                     // círculo
  }
}
const formaPoste = (simb) => String(simb || '').toUpperCase().trim();
let MarcadorForma = null;
function definirMarcadorForma() {
  if (MarcadorForma) return;
  MarcadorForma = L.CircleMarker.extend({
    options: { forma: '' },
    _updatePath() { this._renderer._updateForma(this); },
  });
  L.Canvas.include({
    _updateForma(layer) {
      if (!this._drawing || layer._empty()) return;
      const p = layer._point, r = Math.max(Math.round(layer._radius), 1);
      trazarForma(this._ctx, layer.options.forma, p.x, p.y, r);
      this._fillStroke(this._ctx, layer);
    },
  });
}

// Contorno aproximado de la comuna de La Florida (unión de las 7 zonas de inspección) ampliado 60 m hacia afuera para no ocultar
// puntos que quedan justo en el borde (los más alejados están a 28 m), [lon, lat].
const COMUNA_CONTORNO = [[-70.61562,-33.54644],[-70.61561,-33.54617],[-70.61545,-33.54593],[-70.61518,-33.54579],[-70.61485,-33.54578],[-70.61347,-33.54603],[-70.61167,-33.54608],[-70.61158,-33.54605],[-70.61151,-33.54597],[-70.61146,-33.54576],[-70.61142,-33.53893],[-70.61089,-33.53717],[-70.61061,-33.52621],[-70.611,-33.52173],[-70.61131,-33.52065],[-70.61246,-33.51077],[-70.6126,-33.51051],[-70.61438,-33.5087],[-70.61452,-33.50831],[-70.6145,-33.50812],[-70.61439,-33.50786],[-70.61414,-33.50768],[-70.61381,-33.50763],[-70.58318,-33.50965],[-70.56586,-33.51108],[-70.56575,-33.51107],[-70.56537,-33.51093],[-70.56509,-33.51088],[-70.56276,-33.51094],[-70.5605,-33.51113],[-70.54187,-33.51171],[-70.54153,-33.5118],[-70.5413,-33.51203],[-70.54103,-33.51255],[-70.54091,-33.51258],[-70.53861,-33.51246],[-70.53493,-33.51097],[-70.53221,-33.51016],[-70.52954,-33.50965],[-70.52745,-33.50858],[-70.52714,-33.5085],[-70.52366,-33.50838],[-70.52035,-33.50714],[-70.52005,-33.50709],[-70.51976,-33.50717],[-70.51954,-33.50734],[-70.51945,-33.50759],[-70.51917,-33.5104],[-70.51921,-33.51064],[-70.51996,-33.5122],[-70.51987,-33.51568],[-70.51995,-33.51594],[-70.52201,-33.5192],[-70.52361,-33.52115],[-70.52376,-33.52129],[-70.52604,-33.52267],[-70.52649,-33.52277],[-70.53144,-33.52235],[-70.53542,-33.52128],[-70.53554,-33.5213],[-70.5371,-33.52194],[-70.53745,-33.522],[-70.54258,-33.52158],[-70.54271,-33.52162],[-70.54276,-33.52168],[-70.54342,-33.52557],[-70.54338,-33.52568],[-70.54326,-33.52577],[-70.54176,-33.52604],[-70.54148,-33.52616],[-70.5413,-33.52638],[-70.54126,-33.52664],[-70.54159,-33.52876],[-70.54155,-33.52893],[-70.54136,-33.52916],[-70.54125,-33.52951],[-70.54154,-33.53251],[-70.54149,-33.53276],[-70.54139,-33.53284],[-70.54069,-33.53275],[-70.53548,-33.53315],[-70.53522,-33.53322],[-70.53502,-33.53337],[-70.53391,-33.53463],[-70.53379,-33.53487],[-70.53382,-33.53512],[-70.53398,-33.53534],[-70.53465,-33.53587],[-70.5349,-33.53599],[-70.53564,-33.53619],[-70.53714,-33.53698],[-70.5374,-33.53706],[-70.53912,-33.53725],[-70.53918,-33.5373],[-70.53934,-33.53757],[-70.5395,-33.53774],[-70.54055,-33.53848],[-70.5412,-33.5393],[-70.5416,-33.5402],[-70.54192,-33.54049],[-70.54518,-33.54184],[-70.54542,-33.5419],[-70.54745,-33.54202],[-70.55119,-33.54245],[-70.5513,-33.5425],[-70.55137,-33.54257],[-70.55141,-33.54277],[-70.55066,-33.54548],[-70.55066,-33.54573],[-70.5508,-33.54596],[-70.55105,-33.5461],[-70.55135,-33.54614],[-70.55264,-33.54602],[-70.55708,-33.54465],[-70.55813,-33.54452],[-70.56626,-33.5442],[-70.56855,-33.54416],[-70.56867,-33.54419],[-70.56874,-33.54426],[-70.56878,-33.54434],[-70.56876,-33.54455],[-70.56751,-33.5473],[-70.55682,-33.56037],[-70.55671,-33.56061],[-70.55675,-33.56087],[-70.55693,-33.56108],[-70.55721,-33.5612],[-70.58338,-33.56594],[-70.58353,-33.56603],[-70.58359,-33.5662],[-70.58314,-33.56889],[-70.58318,-33.56916],[-70.58338,-33.56938],[-70.58368,-33.56949],[-70.5922,-33.57062],[-70.59261,-33.57056],[-70.59873,-33.56782],[-70.59892,-33.56779],[-70.60003,-33.56789],[-70.6013,-33.56831],[-70.61134,-33.57095],[-70.61171,-33.57096],[-70.61203,-33.57078],[-70.61217,-33.5705],[-70.6132,-33.56223],[-70.61315,-33.56195],[-70.61295,-33.56174],[-70.61264,-33.56164],[-70.61161,-33.56152],[-70.61149,-33.56149],[-70.61143,-33.56141],[-70.6114,-33.56115]];

function iniciarMapa() {
  definirMarcadorForma();
  if (map) { map.invalidateSize(); return; }
  map = L.map('map', { zoomControl: false, attributionControl: true, maxZoom: 21 }).setView([-33.52, -70.58], 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
  rend = L.canvas({ padding: 0.5, tolerance: 12 });
  rendSvg = L.svg({ padding: 0.5 });
  capaCircuitos = L.geoJSON(null, { renderer: rend });
  capaPuntos = L.geoJSON(null, { renderer: rend });
  capaFallas = L.geoJSON(null, { renderer: rend });
  capaEmpalmes = L.geoJSON(null, { renderer: rend });
  // Espera a que el mapa se quede quieto antes de pedir datos (menos llamadas a la base mientras se arrastra)
  let _areaTimer = null;
  map.on('moveend', () => { clearTimeout(_areaTimer); _areaTimer = setTimeout(cargarArea, 300); });
  map.on('dragstart', () => { if (S.seguir) { detenerSeguir(); } });
  map.on('zoomend', () => { ajustarRadios(); dibujarFallas(); quitarEmpalmesLejos(); });
  map.on('click', (e) => { if (rqIngresando()) rqPreguntarIngreso({ lat: e.latlng.lat, lng: e.latlng.lng }); /* fuera de ese modo, un toque en el vacío no hace nada */ });
  // Atenuar lo que queda fuera de la comuna (botón en el mapa, se recuerda la elección). No bloquea toques.
  // El círculo de precisión del GPS va BAJO las fallas: encima teñía de azul los puntos morados/rojos
  map.createPane('precisionPane');
  map.getPane('precisionPane').style.zIndex = 300;
  map.getPane('precisionPane').style.pointerEvents = 'none';
  map.createPane('atenuadoPane');
  map.getPane('atenuadoPane').style.zIndex = 250;             // sobre el fondo, bajo líneas y puntos
  map.getPane('atenuadoPane').style.pointerEvents = 'none';
  const contornoLL = COMUNA_CONTORNO.map((c) => [c[1], c[0]]);
  const capaAtenuado = L.layerGroup([
    L.polygon([[[-85, -180], [-85, 180], [85, 180], [85, -180]], contornoLL],
      { pane: 'atenuadoPane', interactive: false, stroke: false, fillColor: '#f4f6f3', fillOpacity: 0.85 }),
    L.polyline(contornoLL.concat([contornoLL[0]]),
      { pane: 'atenuadoPane', interactive: false, color: '#1f4d3d', weight: 2.5, opacity: 0.85 }),
  ]);
  iniciarBuscador();
  // Botón para atenuar (o no) lo que está fuera de la comuna; la preferencia queda guardada en el dispositivo
  let atenuar = true;
  try { if (localStorage.getItem('fa_atenuar_comuna') === '0') atenuar = false; } catch (e) { /* sin almacenamiento */ }
  const aplicarAtenuado = () => {
    if (atenuar) capaAtenuado.addTo(map); else map.removeLayer(capaAtenuado);
    const b = $('#btnComuna');
    if (!b) return;
    b.classList.toggle('activo', atenuar);
    b.setAttribute('aria-pressed', atenuar ? 'true' : 'false');
    b.title = atenuar ? 'Mostrar también fuera de la comuna' : 'Atenuar fuera de la comuna';
  };
  const bCom = $('#btnComuna');
  if (bCom) bCom.addEventListener('click', () => {
    atenuar = !atenuar;
    try { localStorage.setItem('fa_atenuar_comuna', atenuar ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
    aplicarAtenuado();
  });
  aplicarAtenuado();
}

/* Buscador de direcciones (mismo que la web: funciones sugerir_direcciones / buscar_direccion de la base) */
function iniciarBuscador() {
  const btn = $('#btnBuscar'), barra = $('#barraBuscar'), inp = $('#buscarDir'), sug = $('#buscarSug'), msg = $('#buscarMsg'), lim = $('#buscarLimpiar');
  const capa = L.layerGroup().addTo(map);
  let timer = null, seq = 0;
  const ocultarSug = () => { sug.hidden = true; sug.innerHTML = ''; };
  const mostrarMsg = (html, color) => { msg.hidden = !html; msg.innerHTML = html || ''; msg.style.color = color || 'var(--tinta-2)'; };
  const abrir = () => { barra.hidden = false; btn.classList.add('activo'); setTimeout(() => inp.focus(), 50); };
  const cerrar = () => { barra.hidden = true; btn.classList.remove('activo'); ocultarSug(); inp.blur(); };
  const limpiar = () => { inp.value = ''; lim.hidden = true; ocultarSug(); mostrarMsg(''); capa.clearLayers(); };
  btn.addEventListener('click', () => { if (barra.hidden) abrir(); else cerrar(); });
  lim.addEventListener('click', () => { limpiar(); inp.focus(); });
  inp.addEventListener('input', () => {
    clearTimeout(timer);
    const texto = inp.value.trim();
    lim.hidden = !inp.value;
    mostrarMsg('');
    if (texto.length < 2) { ocultarSug(); return; }
    const mi = ++seq;
    timer = setTimeout(async () => {
      try {
        const items = await rpc('sugerir_direcciones', { p_texto: texto });
        if (mi !== seq) return;
        if (!Array.isArray(items) || !items.length) { ocultarSug(); return; }
        sug.innerHTML = items.map((it, i) => `<div data-i="${i}">${esc(it.texto)}${it.tipo === 'calle' ? ' …' : ''}</div>`).join('');
        sug.hidden = false;
        $$('div', sug).forEach((el) => el.addEventListener('click', () => {
          const it = items[+el.dataset.i];
          ocultarSug();
          if (it.tipo === 'calle') { inp.value = it.texto + ' '; inp.focus(); }
          else { inp.value = it.texto; buscar(); }
        }));
      } catch (e) { /* sin conexión: sin sugerencias */ }
    }, 220);
  });
  async function buscar() {
    clearTimeout(timer); seq++;
    ocultarSug();
    const texto = inp.value.trim();
    if (!texto) { mostrarMsg('Escribe una dirección, ej: <b>Las Nalcas 7905</b> o <b>Calle A con Calle B</b>.', '#b45309'); return; }
    mostrarMsg('Buscando…');
    inp.blur();
    try {
      const r = await rpc('buscar_direccion', { p_texto: texto });
      capa.clearLayers();
      if (!r || r.tipo === 'sin_resultado' || !r.geojson) {
        let h = esc((r && r.mensaje) || 'No encontré esa dirección.');
        const alt = (r && r.alternativas) || [];
        if (alt.length) h += '<br>¿Quisiste decir? ' + alt.map((x, i) => `<a href="#" data-alt="${i}">${esc(x)}</a>`).join(' · ');
        mostrarMsg(h, '#d33a2c');
        $$('a[data-alt]', msg).forEach((a) => a.addEventListener('click', (ev) => {
          ev.preventDefault();
          const num = (texto.match(/\d+\s*$/) || [''])[0].trim();
          inp.value = alt[+a.dataset.alt] + (num ? ' ' + num : '');
          buscar();
        }));
        return;
      }
      const g = L.geoJSON(r.geojson, {
        interactive: false,
        style: { color: '#2563a8', weight: 4, fillColor: '#2563a8', fillOpacity: 0.35 },
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#2563a8', fillOpacity: 1, interactive: false }),
      }).addTo(capa);
      map.fitBounds(g.getBounds(), { padding: [60, 60], maxZoom: 19 });
      mostrarMsg(esc(r.mensaje || ''), r.tipo === 'cercana' ? '#b45309' : 'var(--verde-2)');
    } catch (e) {
      mostrarMsg('Error buscando la dirección: ' + esc(e.message || 'sin conexión'), '#d33a2c');
    }
  }
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar(); } });
}
const radioPunto = () => { const z = map.getZoom(); return z >= 19 ? 11 : z >= 18 ? 9 : 7; };
function ajustarRadios() { const r = radioPunto(); capaPuntos.eachLayer((l) => l.setRadius && l.setRadius(r)); }

function expandir(b, f) {
  const dx = (b[2] - b[0]) * f, dy = (b[3] - b[1]) * f;
  return [b[0] - dx, b[1] - dy, b[2] + dx, b[3] + dy];
}
const contenido = (c, b) => c && b[0] >= c[0] && b[1] >= c[1] && b[2] <= c[2] && b[3] <= c[3];

// Reintenta una vez una consulta de capa (red móvil inestable)
const rpcReint = async (fn, args) => { try { return await rpc(fn, args); } catch (e) { if (e.name === 'SesionExpirada') throw e; await new Promise((r) => setTimeout(r, 600)); return rpc(fn, args); } };
let _areaSeq = 0;
/* ---------- Circuitos con corte de suministro (cierre "Cortado Suministro Distribución") ---------- */
let capaCortes = null, _cortesClave = '', _cortesSig = '';
S.cortes = { clientes: new Set(), gids: new Set(), info: {}, fallas: new Set() };
S.corteFallas = new Set();
const tagCorte = (id) => (S.corteFallas.has(id) ? ' <span class="tag-corte" title="Falla de un circuito cortado por falta de pago/suministro">⚡ #EnCorte</span>' : '');
const textoCorte = (p, q) => { const t = q.replace(/^#/, ''); return S.corteFallas.has(p.id) && t.length >= 3 && 'encorte'.startsWith(t); };
// Activas = no reparadas + las cerradas con 900 cuyo circuito sigue cortado (se mantienen hasta restablecer el suministro)
const calcActivas = () => S.features.filter((f) => f.properties.estado !== 'reparada' || S.cortes.fallas.has(f.properties.id));
async function cargarCortes() {
  try {
    rpc('cortes_fallas').then((l) => { S.corteFallas = new Set(l || []); }).catch(() => {});
    const l = await rpc('cortes_activos');
    const c = { clientes: new Set(), gids: new Set(), info: {}, fallas: new Set() };
    (l || []).forEach((x) => { if (x.falla_id) c.fallas.add(x.falla_id); (x.fallas_900 || []).forEach((id) => c.fallas.add(id)); const k = String(x.n_cliente).trim(); c.clientes.add(k); if (x.circuito_gid != null) c.gids.add(x.circuito_gid); c.info[k] = x; });
    const clave = [...c.clientes].sort().join('|');
    const sig = [...c.fallas].sort().join(',');
    S.cortes = c;
    try { S.cortesGeo = c.clientes.size ? await rpc('cortes_geojson') : null; } catch (e) { S.cortesGeo = null; }   // geometría de los circuitos cortados: se dibuja a cualquier zoom
    if (map) pintarCortes();
    if (sig !== _cortesSig) { _cortesSig = sig; try { S.activas = calcActivas(); actualizarFiltrosOtrosUI(); dibujarFallas(); if (S.vista === 'lista') renderLista(); } catch (e) { /* aún sin mapa */ } }   // las verdes cerradas con 900 dejan de pintarse
    if (clave !== _cortesClave) { _cortesClave = clave; if (map) { cacheBbox = null; cargarArea(true); } }
  } catch (e) { if (e.name === 'SesionExpirada') throw e; /* sin la función: no hay cortes */ }
}
const clienteCorte = (cli, gid) => { const k = cli == null ? '' : String(cli).trim(); if (k && S.cortes.clientes.has(k)) return k; if (gid != null && S.cortes.gids.has(gid)) { const x = Object.values(S.cortes.info).find((i) => i.circuito_gid === gid); return x ? String(x.n_cliente).trim() : null; } return null; };
function clienteDePunto(gid) { let cli = null; if (capaPuntos) capaPuntos.eachLayer((l) => { if (l.feature && l.feature.properties.gid === gid) cli = l.feature.properties.n_cliente; }); return cli; }
function avisoCorteHtml(cli, gid) {
  const k = clienteCorte(cli, gid); if (!k) return '';
  const i = S.cortes.info[k] || {};
  return `<div class="corte-aviso" role="alert"><b>⚡ Circuito sin suministro por corte</b><small>Desde ${esc(i.desde ? fmtFecha(i.desde) : '—')}${i.por ? ' · marcado por ' + esc(i.por) : ''}</small>${rol() === 'admin' ? `<button type="button" class="btn corte-rest" data-k="${esc(k)}">Restablecer suministro</button>` : ''}</div>`;
}
function ligarCorte(h) {
  const b = $('.corte-rest', h); if (!b) return;
  b.addEventListener('click', ocupar(b, async () => {
    if (!confirm('¿Restablecer el suministro de este circuito? Se quitará la marca azul.')) return;
    await rpc('corte_restablecer', { p_n_cliente: b.dataset.k, p_nota: null });
    cerrarHoja(); toast('Suministro restablecido', 'ok'); cargarCortes();
  }));
}
// Dibuja en azul eléctrico (con animación) los circuitos marcados; va en un panel SVG propio porque el canvas no anima
function pintarCortes() {
  if (!map) return;
  if (!capaCortes) { map.createPane('cortes'); map.getPane('cortes').style.zIndex = 405; map.getPane('cortes').style.pointerEvents = 'none'; capaCortes = L.layerGroup().addTo(map); }
  capaCortes.clearLayers();
  if (!pintarCortes._z) { pintarCortes._z = true; map.on('zoomend', () => { if (S.cortes.clientes.size) pintarCortes(); }); }
  const z = map.getZoom(), w = z <= 17 ? 6 : 5;   // línea fina; el halo la destaca
  const svg = pintarCortes._svg || (pintarCortes._svg = L.svg({ pane: 'cortes', padding: 0.5 }));
  ((S.cortesGeo && S.cortesGeo.features) || []).forEach((feature) => {
    const l = { feature };
    // halo hecho con líneas anchas translúcidas (el filtro CSS no se dibuja en todos los teléfonos) + línea azul fuerte animada
    L.geoJSON(l.feature, { renderer: svg, interactive: false, style: { color: '#2f6bff', weight: w + 8, opacity: 0.2, lineCap: 'round' } }).addTo(capaCortes);
    L.geoJSON(l.feature, { renderer: svg, interactive: false, style: { color: '#2f6bff', weight: w + 3, opacity: 0.25, lineCap: 'round' } }).addTo(capaCortes);
    L.geoJSON(l.feature, { renderer: svg, interactive: false, style: { className: 'corte-lin', color: '#0b3de0', weight: w, opacity: 1 } }).addTo(capaCortes);
  });
}
async function cargarArea(forzar) {
  if (!map) return true;
  const z = map.getZoom();
  const visible = z >= ZOOM_DATOS;
  $('#zoomAviso').hidden = visible || S.vista !== 'mapa';
  [capaCircuitos, capaPuntos].forEach((c) => {
    if (visible && !map.hasLayer(c)) c.addTo(map);
    if (!visible && map.hasLayer(c)) map.removeLayer(c);
  });
  quitarEmpalmesLejos();
  if (!map.hasLayer(capaFallas)) capaFallas.addTo(map);
  capaFallas.bringToFront && capaFallas.bringToFront();
  if (!visible) return;
  const b = map.getBounds();
  const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
  let ok = true;
  const pEmp = z >= ZOOM_EMPALMES ? cargarEmpalmes(bbox, forzar === true) : (map.hasLayer(capaEmpalmes) && map.removeLayer(capaEmpalmes), true);
  if (forzar !== true && contenido(cacheBbox, bbox)) return pEmp;
  const grande = expandir(bbox, 0.4);
  const seq = ++_areaSeq;
  try {
    const args = { min_lon: grande[0], min_lat: grande[1], max_lon: grande[2], max_lat: grande[3] };
    // Cada capa por separado: si una falla, la otra igual se dibuja
    const [rc, rp] = await Promise.allSettled([rpcReint('circuitos_en_area', args), rpcReint('puntos_en_area', args)]);
    if (seq !== _areaSeq) return true;   // llegó otra carga más nueva
    [rc, rp].forEach((r) => { if (r.status === 'rejected' && r.reason && r.reason.name === 'SesionExpirada') throw r.reason; });
    const circ = rc.status === 'fulfilled' ? rc.value : null, pts = rp.status === 'fulfilled' ? rp.value : null;
    if (rc.status === 'fulfilled') capaCircuitos.clearLayers();
    if (rp.status === 'fulfilled') capaPuntos.clearLayers();
    if (rc.status === 'rejected' || rp.status === 'rejected') { ok = false; cacheBbox = null; if (forzar === true) toast('Algunas capas no cargaron. Toca actualizar de nuevo.', 'error'); }
    if (circ) {
      L.geoJSON(circ, {
        renderer: rend,
        style: { color: '#2563a8', weight: 4, opacity: 0.75 },
        onEachFeature: (f, l) => l.on('click', (e) => { L.DomEvent.stopPropagation(e); if (rqIngresando()) return rqPreguntarIngreso({ lat: e.latlng.lat, lng: e.latlng.lng }); abrirCircuito(f.properties, f.geometry); }),
      }).eachLayer((l) => capaCircuitos.addLayer(l));
    }
    if (pts) {
      L.geoJSON(pts, {
        pointToLayer: (f, ll) => new MarcadorForma(ll, { renderer: rend, forma: formaPoste(f.properties.simb_poste), radius: radioPunto(), weight: 2, color: clienteCorte(f.properties.n_cliente, null) ? '#061f8a' : '#1f4d3d', fillColor: clienteCorte(f.properties.n_cliente, null) ? '#0b3de0' : '#ffd54a', fillOpacity: 0.9 }),
        onEachFeature: (f, l) => l.on('click', (e) => { L.DomEvent.stopPropagation(e); abrirPunto(f.properties, f.geometry); }),
      }).eachLayer((l) => capaPuntos.addLayer(l));
    }
    pintarCortes();
    if (ok) cacheBbox = grande;
    capaFallas.bringToFront && capaFallas.bringToFront();
  } catch (e) {
    if (e.name === 'SesionExpirada') salir(e.message); else toast(e.message, 'error');
    return false;
  }
  return (await pEmp) && ok;
}

// Empalmes (medidores): estrella roja bajo los puntos, solo con mucho zoom; al tocarla muestra medidor y cliente.
// Las estrellas tienen tamaño fijo en pantalla: si se quedan al alejarse tapan todo el mapa (pasaba al alejarse de golpe bajo el zoom de datos)
function quitarEmpalmesLejos() {
  if (map && map.getZoom() < ZOOM_EMPALMES && map.hasLayer(capaEmpalmes)) map.removeLayer(capaEmpalmes);
}
async function cargarEmpalmes(bbox, forzar) {
  if (map.getZoom() < ZOOM_EMPALMES) return true;
  if (!map.hasLayer(capaEmpalmes)) capaEmpalmes.addTo(map);
  if (!forzar && contenido(cacheEmp, bbox)) return true;
  const grande = expandir(bbox, 0.4);
  try {
    const emp = await rpcReint('empalmes_en_area', { min_lon: grande[0], min_lat: grande[1], max_lon: grande[2], max_lat: grande[3] });
    if (map.getZoom() < ZOOM_EMPALMES) { quitarEmpalmesLejos(); return true; }   // se alejó mientras cargaba: no se dibujan
    capaEmpalmes.clearLayers();
    if (emp) {
      L.geoJSON(emp, {
        pointToLayer: (f, ll) => new MarcadorForma(ll, { renderer: rend, forma: 'EMPALME', radius: 20, weight: 1, color: '#7a232f', fillColor: '#b23a48', fillOpacity: 1 }),
        onEachFeature: (f, l) => l.on('click', (e) => { L.DomEvent.stopPropagation(e); abrirEmpalme(f.properties); }),
      }).eachLayer((l) => capaEmpalmes.addLayer(l));
    }
    capaEmpalmes.eachLayer((l) => l.bringToBack && l.bringToBack());
    cacheEmp = grande;
    return true;
  } catch (e) {
    cacheEmp = null;
    if (e.name === 'SesionExpirada') salir(e.message); else if (forzar) toast(e.message, 'error');
    return false;
  }
}
// Número de cliente de un empalme: «número-DV» si hay DV; solo el número si no hay DV; null si no hay cliente (el archivo guarda 0 o vacío)
const clienteEmpalme = (p) => { const f = String(p.cliente_full ?? '').trim(); if (f) return f; const n = parseFloat(p.cliente_1); return n > 0 ? String(Math.round(n)) + (String(p.cliente_dv ?? '').trim() ? '-' + String(p.cliente_dv).trim() : '') : null; };
function abrirEmpalme(p) {
  abrirHoja(`
    <h2>Empalme</h2>
    <dl class="kv">
      <dt>N.° de medidor</dt><dd>${esc(p.n_empalmes ?? '—')}</dd>
      <dt>Cliente</dt><dd>${clienteEmpalme(p) ? esc(clienteEmpalme(p)) : '<i>No hay número de cliente</i>'}</dd>
    </dl>
    ${infoSoloLectura()}`);
}

/* Filtros "Asignación" (admin, contratista y contratista2) y "Subcontrato": afectan a la lista y al mapa.
   No se guardan: se reinician al abrir la app. Los contadores muestran el estado actual de la comuna,
   sin importar los filtros puestos. */
try { localStorage.removeItem('fa_sin_asignar'); localStorage.removeItem('fa_solo_masivo'); } catch (e) { /* */ }
const puedeFiltrarSinAsignar = () => tiene('filtro_asignacion');
const FO = { asig: 'todas', sub: 'todas', con: 'todos', mant: 'todos', cod: new Set() };   // asig: todas | sin | asignadas · sub: todas | masivo | normal (TAG) · con/mant: todos | sin | id · cod: códigos marcados (vacío = todos)
// Qué filtros ve cada perfil: ITO no ve Asignación, Contrato ni Mantenedor; quien trabaja por mantenedor (camiones y contratistas de
// un mantenedor) ve Contrato; el contratista de un contrato ve Mantenedor; el admin ve ambos.
const ROLES_CONTRATISTA = ['contratista', 'contratista2', 'contratista3'];
const veFiltroAsig = () => puedeFiltrarSinAsignar() && rol() !== 'ito' && rol() !== 'ito2';
const veFiltroContrato = () => rol() === 'admin' || MODO_MANT;
const veFiltroMant = () => rol() === 'admin' || (!MODO_MANT && ROLES_CONTRATISTA.includes(rol()));
const asigActiva = () => (veFiltroAsig() ? FO.asig : 'todas');
const conActivo = () => (veFiltroContrato() ? FO.con : 'todos');
const mantActivo = () => (veFiltroMant() ? FO.mant : 'todos');
const cuentaFiltrosOtros = () => (asigActiva() !== 'todas' ? 1 : 0) + (FO.sub !== 'todas' ? 1 : 0) + (conActivo() !== 'todos' ? 1 : 0) + (mantActivo() !== 'todos' ? 1 : 0) + (FO.cod.size ? 1 : 0);
// «omitir» deja fuera un grupo ('asig' | 'tag' | 'con' | 'mant' | 'cod') para contar cuántas fallas daría cada opción de ese grupo
// TAG: 'masivo' | 'encorte' (circuito cortado por suministro) | 'normal' (sin ningún TAG) | 'todas'
const pasaTag = (sub, masivo, corte) => (sub === 'masivo' ? !!masivo : sub === 'encorte' ? !!corte : sub === 'normal' ? !masivo && !corte : true);
function pasaFiltrosOtros(masivo, asignadoId, tipoFalla, contratoId, mantenedorId, omitir, enCorte) {
  const a = asigActiva(), c = conActivo(), m = mantActivo();
  if (omitir !== 'cod' && FO.cod.size && !FO.cod.has(tipoFalla)) return false;
  if (omitir !== 'asig') { if (a === 'sin' && asignadoId) return false; if (a === 'asignadas' && !asignadoId) return false; }
  if (omitir !== 'tag' && !pasaTag(FO.sub, masivo, enCorte)) return false;
  if (omitir !== 'con') { if (c === 'sin' && contratoId) return false; if (c !== 'todos' && c !== 'sin' && contratoId !== c) return false; }
  if (omitir !== 'mant') { if (m === 'sin' && mantenedorId) return false; if (m !== 'todos' && m !== 'sin' && mantenedorId !== m) return false; }
  return true;
}
const refrescarFiltros = () => { actualizarFiltrosOtrosUI(); dibujarFallas(); if (S.vista === 'lista') renderLista(); };
/* Grupos Contrato y Mantenedor: se crean aquí (así funcionan aunque el teléfono tenga un index.html antiguo en caché) */
function grupoFiltro(id, titulo) {
  let g = $('#' + id);
  if (!g) {
    const pie = $('#filtrosListaPanel .lf-pie'); if (!pie) return null;
    g = document.createElement('div'); g.id = id;
    g.innerHTML = `<div class="lf-t" style="margin-top:12px">${titulo}</div><div class="lf-chips"></div>`;
    pie.parentNode.insertBefore(g, pie);
  }
  return g;
}
function pintarGrupoChips(id, titulo, clave, ver, opciones, cuentaTodos) {
  const g = grupoFiltro(id, titulo); if (!g) return;
  g.hidden = !ver || !opciones.length;
  if (g.hidden) return;
  const chip = (v, nombre, n) => `<button type="button" class="fchip fchip-sel${FO[clave] === v ? ' on' : ''}" data-v="${esc(v)}">${esc(nombre)} <span class="n">${n}</span></button>`;
  g.querySelector('.lf-chips').innerHTML = chip('todos', 'Todos', cuentaTodos) + opciones.map((o) => chip(o.id, o.nombre, o.n)).join('');
  if (!g._ok) {
    g._ok = true;
    g.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (!b) return; FO[clave] = b.dataset.v; refrescarFiltros(); });
  }
}
/* Código de falla: lista desplegable con buscador y selección múltiple (solo los códigos presentes, con su cantidad) */
function pintarCodigos(codigos, cuenta) {
  let g = $('#listaCodGrupo');
  if (!g) {
    const pie = $('#filtrosListaPanel .lf-pie'); if (!pie) return;
    g = document.createElement('div'); g.id = 'listaCodGrupo';
    g.innerHTML = '<div class="lf-t" style="margin-top:12px">Código de falla</div>'
      + '<button type="button" id="listaCodBtn" class="cod-btn" aria-expanded="false"><span id="listaCodVal"></span><span class="cod-fl">▾</span></button>'
      + '<div id="listaCodPop" class="cod-pop" hidden><input id="listaCodQ" type="search" placeholder="Buscar código o nombre…" autocomplete="off"><div id="listaCodLista" class="cod-lista"></div>'
      + '<div class="cod-pie"><button type="button" id="listaCodBorrar" class="btn-link">Borrar</button><button type="button" id="listaCodListo" class="cod-listo">Listo</button></div></div>';
    pie.parentNode.insertBefore(g, pie);
    $('#listaCodBtn').addEventListener('click', () => { const pop = $('#listaCodPop'); pop.hidden = !pop.hidden; $('#listaCodBtn').setAttribute('aria-expanded', String(!pop.hidden)); });
    $('#listaCodListo').addEventListener('click', () => { $('#listaCodPop').hidden = true; $('#listaCodBtn').setAttribute('aria-expanded', 'false'); });
    $('#listaCodBorrar').addEventListener('click', () => { FO.cod.clear(); refrescarFiltros(); });
    $('#listaCodQ').addEventListener('input', () => pintarCodigos(g._cods, g._cuenta));
    $('#listaCodLista').addEventListener('change', (e) => {
      const c = e.target.dataset && e.target.dataset.cod; if (!c) return;
      if (e.target.checked) FO.cod.add(c); else FO.cod.delete(c);
      refrescarFiltros();
    });
  }
  g._cods = codigos; g._cuenta = cuenta;
  g.hidden = !codigos.length;
  const sel = [...FO.cod];
  $('#listaCodVal').innerHTML = sel.length ? sel.slice(0, 4).map((c) => `<span class="tg">${esc(c)}</span>`).join('') + (sel.length > 4 ? ` <span class="hint">+${sel.length - 4}</span>` : '') : '<span class="hint">Todos los códigos</span>';
  const q = ($('#listaCodQ').value || '').trim().toLowerCase();
  const vis = codigos.filter((c) => !q || (c + ' ' + (DESC_CODIGO[c] || '')).toLowerCase().includes(q));
  $('#listaCodLista').innerHTML = vis.length ? vis.map((c) => `<label class="cod-it${FO.cod.has(c) ? ' s' : ''}"><input type="checkbox" data-cod="${esc(c)}"${FO.cod.has(c) ? ' checked' : ''}><b>${esc(c)}</b><span class="cod-t">${esc(DESC_CODIGO[c] || '')}</span><span class="n">${cuenta[c]}</span></label>`).join('') : '<div class="hint" style="padding:8px">Sin resultados.</div>';
}
function actualizarFiltrosOtrosUI() {
  const grupo = $('#listaAsigGrupo'); if (!grupo) return;
  // Los números de cada opción son las fallas que quedarían al elegirla, con los demás filtros (y los estados) ya puestos:
  // así las opciones de un grupo siempre suman «Todas» y calzan con lo que muestra la lista.
  const base = S.activas.filter((f) => !f.properties.cascada && !S.estadosOff[f.properties.estado]);
  const cuenta = (omitir, extra) => base.filter((f) => { const p = f.properties; return pasaFiltrosOtros(!!p.masivo, p.asignado_camion_id, p.tipo_falla, p.contrato_id || null, p.mantenedor_id || null, omitir, S.corteFallas.has(p.id)) && (!extra || extra(p)); }).length;
  const poner = (id, n) => { const el = $(id); if (el) el.textContent = n; };
  grupo.hidden = !veFiltroAsig();
  const nSin = cuenta('asig', (p) => !p.asignado_camion_id), nAsigTodas = cuenta('asig');
  poner('#listaSinAsignarN', nSin); poner('#listaAsignadasN', nAsigTodas - nSin); poner('#listaAsigTodasN', nAsigTodas);
  const nTagTodas = cuenta('tag'), nMas = cuenta('tag', (p) => !!p.masivo), nCorte = cuenta('tag', (p) => S.corteFallas.has(p.id)), nNormal = cuenta('tag', (p) => !p.masivo && !S.corteFallas.has(p.id));
  poner('#listaTagTodasN', nTagTodas); poner('#listaMasivoN', nMas); poner('#listaCorteN', nCorte); poner('#listaNormalN', nNormal);
  $$('#listaAsig .fchip').forEach((c) => c.classList.toggle('on', c.dataset.asig === FO.asig));
  $$('#listaSub .fchip').forEach((c) => c.classList.toggle('on', c.dataset.sub === FO.sub));
  // Contrato (perfiles de mantenedor y admin)
  const nomCon = Object.entries(CONTR).map(([id, c]) => ({ id, nombre: c.nombre }));
  const opCon = nomCon.map((c) => ({ ...c, n: cuenta('con', (p) => p.contrato_id === c.id) })).filter((o) => o.n > 0 || FO.con === o.id);
  const nSinC = cuenta('con', (p) => !p.contrato_id); if (nSinC || FO.con === 'sin') opCon.push({ id: 'sin', nombre: 'Sin contrato', n: nSinC });
  pintarGrupoChips('listaConGrupo', 'Contrato', 'con', veFiltroContrato() && nomCon.length > 1, opCon, cuenta('con'));
  // Mantenedor (perfiles de contrato y admin)
  const nomMan = Object.entries(MANT).map(([id, nombre]) => ({ id, nombre }));
  const opMan = nomMan.map((m) => ({ ...m, n: cuenta('mant', (p) => p.mantenedor_id === m.id) })).filter((o) => o.n > 0 || FO.mant === o.id).sort((x, y) => y.n - x.n);
  const nSinM = cuenta('mant', (p) => !p.mantenedor_id); if (nSinM || FO.mant === 'sin') opMan.push({ id: 'sin', nombre: 'Sin mantenedor', n: nSinM });
  pintarGrupoChips('listaMantGrupo', 'Mantenedor', 'mant', veFiltroMant() && nomMan.length > 0, opMan, cuenta('mant'));
  // Código de falla
  const cu = {};
  base.filter((f) => { const p = f.properties; return pasaFiltrosOtros(!!p.masivo, p.asignado_camion_id, p.tipo_falla, p.contrato_id || null, p.mantenedor_id || null, 'cod', S.corteFallas.has(p.id)); }).forEach((f) => { const c = f.properties.tipo_falla; if (c) cu[c] = (cu[c] || 0) + 1; });
  FO.cod.forEach((c) => { if (!(c in cu)) cu[c] = 0; });
  pintarCodigos(Object.keys(cu).sort((a, b) => cu[b] - cu[a] || a.localeCompare(b)), cu);
  // Aviso sobre el mapa mientras haya filtros puestos
  const partes = [];
  if (asigActiva() === 'sin') partes.push('sin asignar'); else if (asigActiva() === 'asignadas') partes.push('asignadas');
  if (FO.sub === 'masivo') partes.push('TAG masivo'); else if (FO.sub === 'encorte') partes.push('TAG EnCorte'); else if (FO.sub === 'normal') partes.push('sin TAG');
  if (conActivo() !== 'todos') partes.push(conActivo() === 'sin' ? 'sin contrato' : ((CONTR[FO.con] || {}).nombre || 'contrato'));
  if (mantActivo() !== 'todos') partes.push(mantActivo() === 'sin' ? 'sin mantenedor' : (MANT[FO.mant] || 'mantenedor'));
  if (FO.cod.size) partes.push([...FO.cod].join(', '));
  const b = $('#badgeSinAsignar');
  b.hidden = !partes.length;
  b.textContent = 'Solo ' + partes.join(' · ') + ' ✕';
}
function ordenLista() { try { const o = localStorage.getItem('fm_orden_lista'); return (o === 'recientes' || o === 'antiguas') ? o : 'cerca'; } catch (e) { return 'cerca'; } }
// Si el teléfono tiene un index.html antiguo en caché, el selector se crea aquí (así la lista nunca se rompe).
function asegurarOrdenUI() {
  if ($('#listaOrdenGrupo')) return;
  const g = document.createElement('div');
  g.id = 'listaOrdenGrupo'; g.hidden = true;
  g.innerHTML = '<div class="lf-t">Ordenar por</div><div class="lf-chips" id="listaOrden">'
    + '<button type="button" class="fchip fchip-sel on" data-orden="cerca">Cercanía</button>'
    + '<button type="button" class="fchip fchip-sel" data-orden="recientes">Más recientes</button>'
    + '<button type="button" class="fchip fchip-sel" data-orden="antiguas">Más antiguas</button></div>';
  const panel = $('#filtrosListaPanel');
  panel.insertBefore(g, panel.querySelector('.lf-t'));
}
document.addEventListener('click', (e) => {
  const c = e.target.closest && e.target.closest('#listaOrden .fchip');
  if (!c) return;
  try { localStorage.setItem('fm_orden_lista', c.dataset.orden); } catch (err) { /* sin almacenamiento */ }
  renderLista();
});
function fijarFiltroOtros(k, v) {
  FO[k] = v;
  actualizarFiltrosOtrosUI(); dibujarFallas(); if (S.vista === 'lista') renderLista();
}

// Parpadeo de los puntos reiterados (puntos y circuitos): se alterna la opacidad por JS cada 0,55 s, sin depender de animaciones CSS
let _parpadeoTimer = null, _parpadeoOn = true;
function iniciarParpadeo() {
  if (_parpadeoTimer) return;
  _parpadeoTimer = setInterval(() => {
    if (document.hidden || !S.parpadeo || !S.parpadeo.length) return;
    _parpadeoOn = !_parpadeoOn;
    S.parpadeo.forEach((l) => {
      if (l._rojoDe) {   // falla atrasada (modo mantenedor): alterna su color con rojo
        const c = _parpadeoOn ? l._rojoDe : '#d33a2c';
        l.setStyle(l.options.forma !== undefined ? { fillColor: c, fillOpacity: 0.95, opacity: 1 } : { color: c, opacity: 0.9 });
        return;
      }
      l.setStyle(l.options.forma !== undefined ? { fillOpacity: _parpadeoOn ? 0.95 : 0.25, opacity: _parpadeoOn ? 1 : 0.35 } : { opacity: _parpadeoOn ? 0.9 : 0.2 });
    });
  }, 550);
}

/* ---- Fallas pausadas (solo administrador) ---- */
function pausadasVisibles() { return S.pausadas.filter((f) => !f.properties.cascada); }
function actualizarChipPausadas() {
  const chip = $('#chipPausadas'); if (!chip) return;
  const n = pausadasVisibles().length;
  chip.hidden = !(rol() === 'admin' && (n > 0 || S.verPausadas));
  chip.classList.toggle('on', S.verPausadas);
  $('#cntPausadas').textContent = '· ' + n;
}
function dibujarPausadas() {
  if (!S.verPausadas) return;
  pausadasVisibles().forEach((f) => {
    const p = f.properties;
    let capa;
    if (f.geometry.type === 'Point') {
      const [lng, lat] = f.geometry.coordinates;
      capa = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="pausa-pin">⏸</div>', iconSize: [26, 26], iconAnchor: [13, 13] }), keyboard: false });
    } else {
      capa = L.geoJSON(f.geometry, { renderer: rendSvg, style: { color: '#6b5b95', weight: 7, opacity: 0.85, dashArray: '3,9' }, interactive: true });
    }
    capa.on('click', (e) => { L.DomEvent.stopPropagation(e); abrirFalla(p, f.geometry); });
    capaFallas.addLayer(capa);
  });
}
async function pausarFallaApp(p) {
  if (!confirm('¿Pausar esta falla?\n\nSe detiene su contador y deja de verse para todos, menos para el administrador. Puedes reanudarla desde «⏸ Pausadas».')) return;
  try { await rpc('pausar_falla', { p_id: p.id }); } catch (e) { toast(e.message, 'error'); return; }
  cerrarHoja(); toast('Falla pausada', 'ok'); cargarFallas(true);
}
async function reanudarFallaApp(p) {
  try { await rpc('reanudar_falla', { p_id: p.id }); } catch (e) { toast(e.message, 'error'); return; }
  cerrarHoja(); toast('Falla reanudada', 'ok'); cargarFallas(true);
}
function dibujarFallas() {
  iniciarParpadeo();
  if (!map || !capaFallas) return;
  const z = map.getZoom();
  capaFallas.clearLayers();
  S.parpadeo = [];
  const asigF = asigActiva(), subF = FO.sub;
  // Una falla reparada (verde, visible unas horas) no se dibuja si ese punto/circuito ya tiene una falla activa nueva
  // (reiterada, reportada...): si no, el verde semitransparente tapa el morado y se ve azulado.
  const activasEn = new Set();
  S.features.forEach((f) => {
    const q = f.properties;
    if (q.estado === 'reparada') return;
    if (q.ref_punto_gid != null) activasEn.add('p' + q.ref_punto_gid);
    if (q.ref_circuito_gid != null && !q.cascada) activasEn.add('c' + q.ref_circuito_gid);
  });
  S.features.forEach((f) => {
    const p = f.properties;
    if (p.estado === 'reparada' && rol() === 'camion' && p.fecha_reparacion && Date.now() - new Date(p.fecha_reparacion).getTime() > 10 * 60000) return;   // cuadrilla: las verdes solo se ven 10 minutos
    if (p.estado === 'reparada' && S.cortes.fallas && (S.cortes.fallas.has(p.id) || (p.circuito_origen_id && S.cortes.fallas.has(p.circuito_origen_id)))) return;   // cerrada con 900: no se pinta verde, queda solo el marcador azul del corte
    if (p.estado === 'reparada' && ((p.ref_punto_gid != null && activasEn.has('p' + p.ref_punto_gid)) || (p.ref_circuito_gid != null && !p.cascada && activasEn.has('c' + p.ref_circuito_gid)))) return;
    // Subcontrato: los puntos de cascada se ocultan (manda el circuito); las reparadas recientes se siguen viendo
    if (subF !== 'todas') { if (p.cascada) return; if (!pasaTag(subF, p.masivo, S.corteFallas.has(p.id))) return; }
    // Contrato y Mantenedor: igual, manda el circuito
    const conF = conActivo(), mantF = mantActivo();
    if (conF !== 'todos') { if (p.cascada) return; const cid = p.contrato_id || null; if (conF === 'sin' ? cid : cid !== conF) return; }
    if (mantF !== 'todos') { if (p.cascada) return; const mid = p.mantenedor_id || null; if (mantF === 'sin' ? mid : mid !== mantF) return; }
    // Código de falla: igual que Subcontrato, manda el circuito
    if (FO.cod.size) { if (p.cascada) return; if (!FO.cod.has(p.tipo_falla)) return; }
    // Asignación: solo fallas activas (los puntos de cascada se ocultan; manda el circuito)
    if (asigF !== 'todas') { if (p.estado === 'reparada' || p.cascada) return; if (asigF === 'sin' ? p.asignado_camion_id : !p.asignado_camion_id) return; }
    if (S.estadosOff[p.estado]) return;
    const reparada = p.estado === 'reparada';
    if (p.cascada && z < ZOOM_DATOS) return;
    // Pendiente de un circuito cortado (⚡): se pinta con el azul fuerte del corte, no con el celeste de las pendientes
    const color = (p.estado === 'pendiente' && clienteCorte(p.n_cliente, p.ref_circuito_gid)) ? '#0b3de0' : (COLOR_ESTADO[claveColor(p)] || '#d33a2c');
    let capa;
    if (f.geometry.type === 'Point') {
      const [lng, lat] = f.geometry.coordinates;
      const r = p.cascada ? (z >= 18 ? 7 : 5) : (z >= 18 ? 13 : z >= 16 ? 11 : 8);
      capa = new MarcadorForma([lat, lng], { renderer: rend, forma: formaPoste(p.simb_poste), radius: r, weight: 3, color: '#fff', fillColor: color, fillOpacity: reparada ? 0.55 : 0.95, interactive: true });
      if (!p.cascada && MODO_MANT && diasAtraso(p) > 0) { capa._rojoDe = color; S.parpadeo.push(capa); }   // atrasado en modo mantenedor: color, rojo, color, rojo…
      else if (!p.cascada && !MODO_MANT && p.estado === 'reiterada') S.parpadeo.push(capa);               // punto reiterado: parpadea como los circuitos
    } else {
      if (p.estado === 'reportada' || p.estado === 'reiterada' || (MODO_MANT && diasAtraso(p) > 0)) {
        // Circuito reportado o reiterado: parpadea (como en el escritorio). El parpadeo es CSS sobre SVG;
        // debajo va una línea ancha invisible para que sea fácil tocarla con el dedo.
        const atrasada = MODO_MANT && diasAtraso(p) > 0;
        const base = L.geoJSON(f.geometry, { renderer: rendSvg, style: { color, weight: 7, opacity: 0.9, className: atrasada ? '' : 'falla-reportada' }, interactive: false });
        if (atrasada) base._rojoDe = color;
        S.parpadeo.push(base); // el parpadeo se hace por JS (en iPhone la animación CSS sobre SVG no siempre corre)
        capaFallas.addLayer(base);
        capa = L.geoJSON(f.geometry, { renderer: rendSvg, style: { color: '#000', weight: 20, opacity: 0, className: 'falla-toque' }, interactive: true });
      } else {
        capa = L.geoJSON(f.geometry, { renderer: rend, style: { color, weight: 7, opacity: reparada ? 0.45 : 0.9 }, interactive: true });
      }
    }
    capa.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      if (rqIngresando()) { const ab = elementoBajoFalla(p, e.latlng); return ab && ab.tipo === 'punto' ? abrirPunto(ab.f.properties, ab.f.geometry) : rqPreguntarIngreso({ lat: e.latlng.lat, lng: e.latlng.lng }); }
      if (S.modoHist && p.ref_punto_gid != null) return abrirHistorial('punto', p.ref_punto_gid, 'Punto lumínico', f.geometry);
      if (S.modoHist && p.ref_circuito_gid != null) return abrirHistorial('linea', p.ref_circuito_gid, 'Circuito', f.geometry);
      const abajo = elementoBajoFalla(p, e.latlng);
      if (abajo) return abajo.tipo === 'punto' ? abrirPunto(abajo.f.properties, abajo.f.geometry) : abrirCircuito(abajo.f.properties, abajo.f.geometry);
      abrirFalla(p, f.geometry);
    });
    capaFallas.addLayer(capa);
  });
  dibujarPausadas();
}

/* ------------------------------ GPS ------------------------------ */
function iniciarGPS() {
  if (!navigator.geolocation) { toast('Este dispositivo no tiene GPS disponible.', 'error'); return; }
  if (S.watchId != null) return;
  // Si el permiso ya fue bloqueado no se insiste: se avisa una vez con instrucciones.
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((st) => {
      if (st.state === 'denied') { toast('La ubicación está bloqueada. Actívala en los permisos del sitio (candado junto a la dirección) y recarga.', 'error'); return; }
      comenzarGPS();
    }).catch(() => comenzarGPS());
    return;
  }
  comenzarGPS();
}
function comenzarGPS() {
  if (S.watchId != null) return;
  S.watchId = navigator.geolocation.watchPosition(onPos, onPosError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 25000 });
}
/* Seguimiento: el mapa acompaña al GPS; si lo mueves para mirar algo, a los pocos segundos vuelve a centrarse solo. */
let movProg = false;
// Estilo Google Maps: al tocar el botón se centra y el mapa te sigue; si mueves el mapa, el seguimiento se apaga hasta volver a tocar el botón.
function puedeAutoCentrar() { return S.seguir && !!map && !!S.pos && S.vista === 'mapa' && !hojaAbierta; }
function centrarSeguir(zoomMin) {
  if (!map || !S.pos) return;
  movProg = true;
  map.setView([S.pos.lat, S.pos.lng], Math.max(map.getZoom(), zoomMin || 17), { animate: true });
  setTimeout(() => { movProg = false; }, 800);
}
function marcarSeguir() { $('#btnUbicacion').classList.toggle('sigue', !!S.seguir); }
function activarSeguir() { S.sinAutoSeguir = false; S.seguir = true; marcarSeguir(); centrarSeguir(18); }
function detenerSeguir() { S.seguir = false; marcarSeguir(); }
function detenerGPS() {
  detenerSeguir();
  if (S.watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(S.watchId);
  S.watchId = null; S.pos = null;
  if (map) { [marcadorPos, circuloPos].forEach((l) => l && map.removeLayer(l)); }
  marcadorPos = circuloPos = null;
  $('#btnUbicacion').classList.remove('activo');
}
function onPos(p) {
  S.pos = { lat: p.coords.latitude, lng: p.coords.longitude, prec: p.coords.accuracy };
  $('#btnUbicacion').classList.add('activo');
  if (map) {
    const ll = [S.pos.lat, S.pos.lng];
    if (!marcadorPos) {
      circuloPos = L.circle(ll, { radius: S.pos.prec, weight: 1, color: '#2563a8', fillColor: '#2563a8', fillOpacity: 0.12, interactive: false, pane: 'precisionPane' }).addTo(map);
      marcadorPos = L.circleMarker(ll, { radius: 9, weight: 3, color: '#fff', fillColor: '#2563a8', fillOpacity: 1, interactive: false, className: 'punto-ubicacion' }).addTo(map);
    } else {
      marcadorPos.setLatLng(ll); circuloPos.setLatLng(ll); circuloPos.setRadius(S.pos.prec);
    }
    // Primer GPS tras abrir: centra y sigue, salvo que ya haya una falla abierta o se venga de un aviso (ahí el mapa se queda en la falla)
    if (S.centrarAlFijar) { S.centrarAlFijar = false; if (!hojaAbierta && !S.sinAutoSeguir) activarSeguir(); }
    else if (puedeAutoCentrar()) { movProg = true; map.panTo(ll, { animate: true }); setTimeout(() => { movProg = false; }, 800); }
  }
  if (S.vista === 'lista') renderLista();
}
function onPosError(e) {
  S.centrarAlFijar = false;
  if (e.code === 1) { toast('Permiso de ubicación denegado. Actívalo en la configuración del navegador.', 'error'); S.watchId = null; }
  else toast('No se pudo obtener tu ubicación. ¿GPS activado?', 'error');
}
$('#btnUbicacion').addEventListener('click', () => {
  if (S.pos && map) {
    // Cada toque centra en tu ubicación y reactiva el seguimiento (se apaga solo al mover el mapa)
    activarSeguir();
    return;
  }
  S.centrarAlFijar = true;
  toast('Buscando tu ubicación…');
  iniciarGPS();
});

/* ------------------------- datos de fallas ------------------------- */
const MANT = {};   // id -> nombre del mantenedor (etiqueta morada junto al contrato)
const CONTR = {};   // id -> {nombre, masivo} para la etiqueta de contrato en la lista
async function cargarContratosEtiqueta() {
  try { (await select('contratos', 'select=id,nombre,defecto_para')).forEach((c) => { CONTR[c.id] = { nombre: c.nombre, masivo: c.defecto_para === 'masivo' }; }); if (S.vista === 'lista') renderLista(); } catch (e) { /* sin etiqueta */ }
  try { (await select('mantenedores', 'select=id,nombre')).forEach((m) => { MANT[m.id] = m.nombre; }); if (S.vista === 'lista') renderLista(); } catch (e) { /* sin etiqueta */ }
}
const tagDerivacion = (p) => (p.contrato_id ? '' : p.derivacion === 'sin_mantencion' ? ' <span class="tag-sinmant">Sin mantenimiento</span>' : p.derivacion === 'pendiente' ? ' <span class="tag-pend">Pendiente</span>' : '');
const tagMantenedor = (id) => (id && MANT[id] ? ` <span class="tag-mant">${esc(MANT[id])}</span>` : '');
const tagMasivo = (m) => (m ? ' <span class="tag-masivo">#Masivo</span>' : '');
const tagContrato = (id) => (id && CONTR[id] ? ` <span class="tag-ctr ${CONTR[id].masivo ? 'm' : 'n'}">${esc(CONTR[id].nombre)}</span>` : '');

/* ---------- Suministro eléctrico (Enel): indicador + transformadores sin suministro ----------
   Lee las tablas suministro_enel / suministro_trafos, que llena el servidor cada 10 min
   (sql/2026-10-suministro-enel.sql). Si las tablas no existen o no hay dato, no se muestra nada. */
let suminDato = null, suminTrafos = [], suminVer = true, suminLayer = null, suminCtl = null, suminAbierto = false;
const suminEsc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const suminNum = (n) => Number(n || 0).toLocaleString('es-CL');
function suminEstado(){
  if(!suminDato) return null;
  const min = (Date.now() - new Date(suminDato.actualizado_en).getTime()) / 60000;
  const pct = Number(suminDato.porcentaje || 0), n = Number(suminDato.clientes_afectados || 0);
  const viejo = min > 90;
  const nivel = viejo ? 'gris' : (pct <= 5 ? 'verde' : pct <= 10 ? 'ambar' : 'rojo');   // verde hasta 5%, amarillo hasta 10%, rojo sobre 10%
  return { nivel, n, pct, viejo, min };
}
function suminHora(iso){ try{ return new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }); }catch(e){ return ''; } }
// Botón flotante del mapa: oculta o muestra las fallas de distribución (transformadores y avisos) en este teléfono
function suminVisibleAhora(){ return suminVer || (suminPuedeAvisos() && suminAvisosVer); }
function actualizarBotonDistrib(){
  const b = document.getElementById('btnDistrib'); if(!b) return;
  b.hidden = !suminDato;
  const on = suminVisibleAhora();
  b.classList.toggle('activo', on);
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.title = on ? 'Ocultar fallas de distribución' : 'Mostrar fallas de distribución';
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('#btnDistrib'); if(!b) return;
  const nuevo = !suminVisibleAhora();
  suminVer = nuevo; if(suminPuedeAvisos()) suminAvisosVer = nuevo;
  try{ localStorage.setItem('fa_sum_trafos', suminVer ? '1' : '0'); if(suminPuedeAvisos()) localStorage.setItem('fa_sum_avisos', suminAvisosVer ? '1' : '0'); }catch(e){}
  pintarTrafosSuministro(); pintarAvisosSuministro(); actualizarBotonDistrib();
  toast(nuevo ? 'Fallas de distribución visibles' : 'Fallas de distribución ocultas');
});
function pintarSuministro(){
  const est = suminEstado();
  actualizarBotonDistrib();
  if(!suminCtl) return;
  const cont = suminCtl.getContainer();
  if(!est){ cont.style.display = 'none'; if(suminLayer) suminLayer.clearLayers(); if(suminAvisosLayer) suminAvisosLayer.clearLayers(); return; }
  cont.style.display = '';
  const etq = est.n === 0 ? 'Clientes sin suministro: 0' : `Clientes sin suministro: ${suminNum(est.n)} · ${String(est.pct).replace('.', ',')}%`;
  const d = suminDato;
  cont.innerHTML = `<button type="button" class="sum-chip sum-${est.nivel}" aria-expanded="${suminAbierto}"><span class="sum-d"></span>⚡ ${suminEsc(etq)}${est.viejo ? ' · sin dato reciente' : ''}</button>
    <div class="sum-card" ${suminAbierto ? '' : 'hidden'}>
      <h4>⚡ Suministro eléctrico · ${suminEsc(d.comuna || 'La Florida')}</h4>
      <div class="sum-k"><span>Clientes sin suministro</span><b>${suminNum(est.n)}</b></div>
      <div class="sum-k"><span>Clientes de la comuna</span><span>${suminNum(d.clientes_total)}</span></div>
      <div class="sum-k"><span>Porcentaje afectado</span><b>${suminEsc(String(est.pct).replace('.', ','))}%</b></div>
      <div class="sum-k"><span>Transformadores sin suministro</span><b>${suminTrafos.length}</b></div>
      ${suminPuedeAvisos() ? `<div class="sum-k"><span>Avisos de clientes</span><b>${suminAvisos.length}</b></div>` : ''}
      <label class="sum-sw"><input type="checkbox" id="sumVer" ${suminVer ? 'checked' : ''}> Mostrar transformadores en el mapa</label>
      ${suminPuedeAvisos() ? `<label class="sum-sw"><input type="checkbox" id="sumAv" ${suminAvisosVer ? 'checked' : ''}> Mostrar avisos de clientes en el mapa</label>
      <button type="button" id="sumLista" class="sum-btn" ${suminAvisos.length ? '' : 'disabled'}>Ver listado de avisos (caso, cliente, dirección)</button>` : ''}
      <div class="sum-f">Fuente: Mapa de Emergencia de Enel · actualizado ${suminEsc(suminHora(d.actualizado_en))}${est.viejo ? ' (dato antiguo)' : ''}</div>
    </div>`;
  const chip = cont.querySelector('.sum-chip');
  chip.addEventListener('click', () => { suminAbierto = !suminAbierto; pintarSuministro(); });
  const sw = cont.querySelector('#sumVer');
  if(sw) sw.addEventListener('change', () => { suminVer = sw.checked; try{ localStorage.setItem('fa_sum_trafos', suminVer ? '1' : '0'); }catch(e){} pintarTrafosSuministro(); });
  const sa = cont.querySelector('#sumAv');
  if(sa) sa.addEventListener('change', () => { suminAvisosVer = sa.checked; try{ localStorage.setItem('fa_sum_avisos', suminAvisosVer ? '1' : '0'); }catch(e){} pintarAvisosSuministro(); });
  const sl = cont.querySelector('#sumLista');
  if(sl) sl.addEventListener('click', () => abrirListadoAvisos());
  pintarTrafosSuministro();
  pintarAvisosSuministro();
}

function suminAvisosAgrupados(){
  const g = new Map();
  suminAvisos.forEach((a) => { const k = a.lat.toFixed(6) + ',' + a.lon.toFixed(6); if(!g.has(k)) g.set(k, { lat: a.lat, lon: a.lon, items: [] }); g.get(k).items.push(a); });
  return [...g.values()];
}
function pintarAvisosSuministro(){
  if(!map) return;
  if(!suminAvisosLayer) suminAvisosLayer = L.layerGroup();
  suminAvisosLayer.clearLayers();
  if(!suminAvisosVer || !suminDato || !suminPuedeAvisos() || !suminAvisos.length){ if(map.hasLayer(suminAvisosLayer)) map.removeLayer(suminAvisosLayer); return; }
  suminAvisosAgrupados().forEach((g) => {
    const lista = g.items.map((a) => `<div style="margin-top:5px;border-top:1px solid #eee;padding-top:4px"><b>Caso ${suminEsc(a.incidencia || '—')}</b> · Aviso ${suminEsc(a.cod_aviso)}<br>Cliente N.° <b>${suminEsc(a.numero_cliente || '—')}</b><br>${suminEsc(a.direccion || '')}${a.reposicion ? '<br>Reposición est.: ' + suminEsc(a.reposicion) : ''}</div>`).join('');
    const mas = '';
    L.marker([g.lat, g.lon], { icon: L.divIcon({ className: '', iconSize: [19, 19], iconAnchor: [9.5, 9.5], html: '<div class="sum-ad"><i></i></div>' }) })
      .bindPopup(`<b>${g.items.length} aviso${g.items.length === 1 ? '' : 's'} de clientes</b><div style="max-height:190px;overflow-y:auto;padding-right:4px">${lista}</div>${mas}<div style="margin-top:5px"><small>Fuente: Enel</small></div>`).addTo(suminAvisosLayer);
  });
  if(!map.hasLayer(suminAvisosLayer)) suminAvisosLayer.addTo(map);
}
function suminTextoAvisos(){
  return ['Caso\tAviso\tN° cliente\tDirección\tReposición estimada']
    .concat(suminAvisos.map((a) => [a.incidencia, a.cod_aviso, a.numero_cliente, a.direccion, a.reposicion].map((v) => String(v ?? '').replace(/[\t\n]/g, ' ')).join('\t'))).join('\n');
}
async function suminCopiarAvisos(btn){
  const txt = suminTextoAvisos();
  try{ await navigator.clipboard.writeText(txt); if(btn){ const t = btn.textContent; btn.textContent = '✓ Copiado'; setTimeout(() => { btn.textContent = t; }, 1600); } }
  catch(e){ window.prompt('Copia el listado (Ctrl+C):', txt); }
}


function abrirListadoAvisos(){
  const filas = suminAvisos.map((a) => `<div class="sum-av"><b>Caso ${suminEsc(a.incidencia || '—')}</b> · Aviso ${suminEsc(a.cod_aviso)}<br>Cliente N.° <b>${suminEsc(a.numero_cliente || '—')}</b><br>${suminEsc(a.direccion || '')}${a.reposicion ? '<br><small>Reposición est.: ' + suminEsc(a.reposicion) + '</small>' : ''}</div>`).join('');
  const h = abrirHoja(`<h2>Avisos de clientes (${suminAvisos.length})</h2><div class="hint">La Florida · uso interno para pedir priorización a Enel.</div>
    <div class="acciones"><button type="button" id="sumCopiar" class="btn btn-secundario">Copiar listado</button></div>
    <div class="sum-av-l">${filas || '<div class="hint">Sin avisos.</div>'}</div>`);
  const b = $('#sumCopiar', h); if (b) b.addEventListener('click', () => suminCopiarAvisos(b));
}

function pintarTrafosSuministro(){
  if(!map) return;
  if(!suminLayer) suminLayer = L.layerGroup();
  suminLayer.clearLayers();
  if(!suminVer || !suminDato){ if(map.hasLayer(suminLayer)) map.removeLayer(suminLayer); return; }
  suminTrafos.forEach((t) => {
    const ic = L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<div class="sum-tr"><b>⚡</b></div>' });
    L.marker([t.lat, t.lon], { icon: ic, zIndexOffset: -500 }).bindPopup(
      `<b>⚡ Transformador ${suminEsc(t.numpos)}</b><br>Clientes sin suministro: <b>${suminEsc(t.clientes ?? '—')}</b>${t.avisos ? '<br>Cantidad de avisos: <b>' + suminEsc(t.avisos) + '</b>' : ''}` +
      `${t.inicio ? '<br>Corte desde: ' + suminEsc(t.inicio) : ''}${t.reposicion ? '<br>Reposición estimada: ' + suminEsc(t.reposicion) : ''}` +
      `${t.incidencia ? '<br>Incidencia: ' + suminEsc(t.incidencia) : ''}<br><small>Fuente: Enel</small>`).addTo(suminLayer);
  });
  if(!map.hasLayer(suminLayer)) suminLayer.addTo(map);
}
let suminAvisos = [], suminAvisosVer = true, suminAvisosLayer = null;
const suminPuedeAvisos = () => tiene('suministro_avisos');   // datos de clientes: solo admin e ITO (la base también lo exige)
let suminActivo = true;   // interruptor del admin (si la tabla aún no existe, se considera encendido)
async function cargarSuministro(){
  try{ const c = await select('suministro_config', 'select=activo&id=eq.1'); suminActivo = !(c && c[0] && c[0].activo === false); }catch(err){ suminActivo = true; }
  if(!suminActivo){ suminDato = null; suminTrafos = []; pintarSuministro(); return; }
  try{
    const [e, t] = await Promise.all([ select('suministro_enel', 'select=*&id=eq.1'), select('suministro_trafos', 'select=numpos,incidencia,clientes,avisos,inicio,reposicion,lat,lon') ]);
    suminDato = (e && e[0]) || null; suminTrafos = t || [];
  }catch(err){ suminDato = null; suminTrafos = []; }
  suminAvisos = [];
  if(suminDato && suminPuedeAvisos()){
    try{ suminAvisos = (await select('suministro_avisos', 'select=cod_aviso,incidencia,direccion,numero_cliente,falla,inicio,reposicion,lat,lon&order=incidencia.asc,cod_aviso.asc&limit=2000')) || []; }catch(err){ suminAvisos = []; }
  }
  pintarSuministro();
}
function iniciarSuministro(){
  if(suminCtl || !map) return;
  try{ suminVer = localStorage.getItem('fa_sum_trafos') !== '0'; suminAvisosVer = localStorage.getItem('fa_sum_avisos') !== '0'; }catch(e){}
  const Ctl = L.Control.extend({ options: { position: 'bottomleft' }, onAdd(){ const d = L.DomUtil.create('div', 'sum-ctl'); d.style.display = 'none'; L.DomEvent.disableClickPropagation(d); return d; } });
  suminCtl = new Ctl().addTo(map);
  cargarSuministro();
}


/* ---- Reparadas: solo se buscan desde el buscador de Activas (admin), hasta 10 días atrás ---- */
const REP_BUSQ_HORAS = 240;
const repBusq = { ts: 0, features: [], cargando: false };
async function cargarRepBusq() {
  if (repBusq.cargando || Date.now() - repBusq.ts < 5 * 60e3) return;
  repBusq.cargando = true;
  try {
    const rep = await rpc('fallas_geojson_reparadas', { p_horas: REP_BUSQ_HORAS });
    repBusq.features = ((rep && rep.features) || []).map((f) => { f._c = centroGeom(f.geometry); return f; });
    repBusq.ts = Date.now();
  } catch (e) {
    if (e.name === 'SesionExpirada') { salir(e.message); return; }
    toast('No se pudieron cargar las reparadas.', 'error');
  } finally { repBusq.cargando = false; }
  if (S.vista === 'lista' && S.busqueda.trim()) renderLista();
}

async function cargarFallas(manual) {
  // Suministro y cortes cambian poco: no se piden en cada ciclo de 60 s sino cada 3 min (o al actualizar a mano)
  if (manual || !S.ultCatalogos || Date.now() - S.ultCatalogos > 180000) { S.ultCatalogos = Date.now(); cargarSuministro(); cargarCortes(); cqMapaIniciar(); cqMapaCargar(); }
  if (!Object.keys(CONTR).length) cargarContratosEtiqueta();
  const btn = $('#btnActualizar');
  if (manual) btn.classList.add('girando');
  try {
    const geo = await rpc('fallas_geojson', {});
    if (rol() === 'admin') {
      try { const gp = await rpc('fallas_geojson_pausadas', {}); S.pausadas = ((gp && gp.features) || []).map((f) => { f._c = centroGeom(f.geometry); return f; }); } catch (e) { S.pausadas = []; }
    } else S.pausadas = [];
    actualizarChipPausadas();
    // Si nada cambió desde la carga anterior no se repinta todo el mapa (salvo al actualizar a mano)
    const firma = JSON.stringify((geo && geo.features) || []) + '|' + S.pausadas.map((f) => f.properties.id).join(',');
    if (!manual && S.firmaFallas === firma && S.features && S.features.length) return;
    S.firmaFallas = firma;
    S.features = ((geo && geo.features) || []).map((f) => { f._c = centroGeom(f.geometry); return f; });
    S.activas = calcActivas();
    actualizarFiltrosOtrosUI();
    dibujarFallas();
    const n = S.activas.filter((f) => !f.properties.cascada).length;
    const c = $('#navCuenta');
    c.hidden = n === 0; c.textContent = n > 99 ? '99+' : String(n);
    if (S.vista === 'lista') renderLista();
  } catch (e) {
    if (e.name === 'SesionExpirada') { salir(e.message); return; }
    if (manual) toast(e.message, 'error');
  } finally { btn.classList.remove('girando'); }
}
$('#btnActualizar').addEventListener('click', () => {
  const btn = $('#btnActualizar');
  cacheEmp = null; cacheBbox = null;
  cargarFallas(true);
  btn.classList.add('girando');
  rqRefrescar();
  Promise.resolve(cargarArea(true)).finally(() => setTimeout(() => btn.classList.remove('girando'), 400));
  if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
});

/* ----------------------- hojas: punto y circuito ----------------------- */
function infoSoloLectura() {
  if (puedeReportar()) return '';
  return `<div class="aviso">Con tu perfil (${esc(rolVisible())}) puedes ver el mapa${puedeCerrar() ? ' y registrar reparaciones desde las fallas activas' : ''}. Reportar fallas lo hacen los ITO.</div>`;
}
function modoTexto() {
  if (CQ.abierto) return 'Se <b>anotará en el Cuaderno</b> compartido. Todavía no se informa: no tiene número hasta que alguien la informe desde ahí.';
  if (S.modo.tipo !== 'inspeccion') return 'Se guardará como falla informada <b>ahora</b>.';
  return `Se guardará dentro de tu <b>inspección del ${esc(fmtFechaCorta(S.modo.fecha))}</b>, con la fecha y hora exactas de este momento.`;
}
// Datos extra del reporte según el modo. En inspección la falla lleva la hora real del reporte
// (no se envía fecha: la base usa "ahora"); la inspección conserva la fecha en que se inició.
async function contextoReporte() {
  if (S.modo.tipo !== 'inspeccion' || !S.modo.fecha) return {};
  if (vencioModo()) { cerrarPorTiempo(); throw new Error('La inspección se cerró por superar las 4 horas.'); }
  if (!S.modo.inspId || S.modo.inspFecha !== S.modo.fecha) {
    S.modo.inspId = await rpc('obtener_o_crear_inspeccion', { p_fecha: S.modo.fecha, p_ito: null });
    S.modo.inspFecha = S.modo.fecha;
  }
  return { p_inspeccion_id: S.modo.inspId };
}

// Acciones de la ventana de un punto o circuito: reportar (solo quien puede) + «Cómo llegar» para todos
function accionesReporte(textoReportar, geom, bloqueado) {
  const c = geom ? centroGeom(geom) : null;
  return `<div class="acciones acc-grid" id="accFalla">
    <div class="acc-prim">
      ${puedeReportar() && !bloqueado ? `<button id="bReportar" class="btn btn-primario" style="margin-top:0">${ICO_ACC.alerta}<span>${esc(textoReportar)}</span></button>` : ''}
      ${tiene('aporte_registrar') && !bloqueado ? `<button id="bAporte" class="btn btn-primario" style="margin-top:0">${ICO_ACC.alerta}<span>Registrar aporte</span></button>` : ''}
    </div>
    <div class="acc-sec">
      ${c ? `<a class="acc-t" target="_blank" rel="noopener" href="${esc(urlComoLlegar(c))}">${ICO_ACC.ir}<span>Cómo llegar</span></a>` : ''}
    </div>
  </div>`;
}
// Una falla ya reparada (verde) se dibuja sobre su punto o circuito y se llevaba el toque: quien reporta quería el punto o el circuito de abajo.
// Desde esa ficha, «Ver la reparación reciente» abre la falla reparada.
function elementoBajoFalla(p, ll) {
  if (!map || !ll || p.estado !== 'reparada' || !puedeReportar() || S.modoHist) return null;
  let punto = null;
  if (p.ref_punto_gid != null) {
    capaPuntos.eachLayer((l) => { if (l.feature && l.feature.properties.gid === p.ref_punto_gid) punto = l.feature; });
  } else {
    const tocado = map.latLngToContainerPoint(ll); let mejor = 26;   // el punto más cercano al dedo, si hay uno muy cerca
    capaPuntos.eachLayer((l) => {
      if (!l.feature || !l.getLatLng) return;
      const d = tocado.distanceTo(map.latLngToContainerPoint(l.getLatLng()));
      if (d < mejor) { mejor = d; punto = l.feature; }
    });
  }
  if (punto) return { tipo: 'punto', f: punto };
  if (p.ref_circuito_gid != null && !p.cascada) {
    let circ = null;
    capaCircuitos.eachLayer((l) => { if (l.feature && l.feature.properties.gid === p.ref_circuito_gid) circ = l.feature; });
    if (circ) return { tipo: 'circuito', f: circ };
  }
  return null;
}
// Falla activa (no reparada) de un punto o circuito, según lo cargado en el mapa
function fallaActivaCargada(tipo, gid) {
  return S.features.find((x) => { const q = x.properties; return q.estado !== 'reparada' && (tipo === 'punto' ? q.ref_punto_gid === gid : (q.ref_circuito_gid === gid && !q.cascada)); });
}
const nombreUso = (u) => u === 'VIAL' ? 'Vial' : u === 'PEATONAL' ? 'Peatonal' : (u || 'Punto');
// Fallas activas del punto (según la base): hay una por luminaria/uso. Con más de una, la ficha muestra una pestaña por falla.
async function fallasActivasPunto(gid) {
  try { return await select('fallas', `ref_punto_gid=eq.${gid}&tipo=eq.punto&cascada=eq.false&estado=neq.reparada&select=id,tipo_falla,uso_grupo,estado&order=fecha_falla.asc`) || []; }
  catch (e) { return []; }
}
function fallaReparadaCargada(tipo, gid) {
  return S.features.find((x) => { const q = x.properties; return q.estado === 'reparada' && (tipo === 'punto' ? q.ref_punto_gid === gid : (q.ref_circuito_gid === gid && !q.cascada)); });
}
function botonVerReparada(h, tipo, gid) {
  const f = fallaReparadaCargada(tipo, gid);
  if (!f || !puedeReportar()) return;
  const acc = $('#accFalla', h);
  const sec = acc && acc.querySelector('.acc-sec');
  if (sec) sec.insertAdjacentHTML('beforeend', `<button id="bVerRep" type="button" class="acc-t">${ICO_ACC.historial}<span>Última reparación</span></button>`);
  const b = $('#bVerRep', h);
  if (b) b.addEventListener('click', () => abrirFalla(f.properties, f.geometry));
}
function abrirPunto(p, geom) {
  if (rqIngresando()) return rqPreguntarIngreso(p);
  if (S.modoHist) return abrirHistorial('punto', p.gid, 'Punto lumínico ' + (p.llave ?? ''), geom);
  // Si ya tiene una falla activa, se muestra esa en vez de ofrecer reportar otra
  const act = fallaActivaCargada('punto', p.gid); if (act) return abrirFalla(act.properties, act.geometry);
  const h = abrirHoja(`
    <h2>Punto lumínico · Llave ${esc(p.llave ?? '—')}</h2>
    ${avisoCorteHtml(p.n_cliente, null)}
    <div class="hint">${esc([p.calle_1, p.direccion].filter((x) => x != null && x !== '').join(' ') || '')}</div>
    <dl class="kv info-card">
      <dt>N.° de llave</dt><dd>${esc(p.llave ?? '—')}</dd>
      <dt>N.° municipal</dt><dd>${esc(p.nro_mun ?? '—')}</dd>
      <dt>Dirección</dt><dd>${esc([p.calle_1, p.direccion].filter((x) => x != null && x !== '').join(' ') || '—')}</dd>
      <dt>Poste</dt><dd>${esc(p.simb_poste || '—')}</dd>
    </dl>
    <h3>Luminarias del punto</h3><div id="lumsPunto" class="hint">Cargando…</div>
    <h3>Estado</h3><div id="estPunto" class="hint">Cargando…</div>
    ${infoSoloLectura()}
    ${accionesReporte('Reportar falla', geom, !!clienteCorte(p.n_cliente, null))}`);
  ligarCorte(h);
  botonVerReparada(h, 'punto', p.gid);
  rpc('luminarias_punto', { p_gid: p.gid }).then((ls) => {
    const b = $('#lumsPunto', h); if (!b || !document.body.contains(b)) return;
    b.className = '';
    b.innerHTML = ls && ls.length ? ls.map((l) => `<div class="lum-it"><b>${esc([l.modelo, l.potencia ? l.potencia + ' W' : '', l.uso].filter(Boolean).join(' - '))}${l.n > 1 ? ' ×' + l.n : ''}</b><div>${l.contrato ? `<span class="tag-ctr n">${esc(l.contrato)}</span>` : ''}${l.mantenedor ? `<span class="tag-mant">${esc(l.mantenedor)}</span>` : ''}</div></div>`).join('') : '<div class="hint">Sin luminarias registradas.</div>';
  }).catch(() => { const b = $('#lumsPunto', h); if (b) b.textContent = '—'; });
  select('fallas', `ref_punto_gid=eq.${p.gid}&tipo=eq.punto&cascada=eq.false&select=tipo_falla,estado,fecha_reparacion&order=fecha_falla.desc&limit=1`).then((fs) => {
    const b = $('#estPunto', h); if (!b || !document.body.contains(b)) return;
    const f = fs && fs[0];
    b.className = 'info-ok';
    b.innerHTML = f && f.fecha_reparacion ? `Sin fallas activas · última reparación ${esc(fmtFecha(f.fecha_reparacion))} (${esc(f.tipo_falla)})` : 'Sin fallas activas';
  }).catch(() => { const b = $('#estPunto', h); if (b) b.textContent = '—'; });
  const b = $('#bReportar', h);
  if (b) b.addEventListener('click', ocupar(b, async () => {
    b.textContent = 'Revisando…';
    const dup = await hayFallaActiva('ref_punto_gid', p.gid);
    if (dup) return avisoDuplicado(dup);
    formReportePunto(p);
  }));
  const ba = $('#bAporte', h);
  if (ba) ba.addEventListener('click', ocupar(ba, async () => {
    ba.textContent = 'Revisando…';
    const dup = await hayFallaActiva('ref_punto_gid', p.gid);
    if (dup) return avisoDuplicado(dup);
    await formAporte('punto', p);
  }));
}
function abrirCircuito(p, geom) {
  if (S.modoHist) return abrirHistorial('linea', p.gid, 'Circuito ' + (p.id ?? ''), geom);
  const act = fallaActivaCargada('circuito', p.gid); if (act) return abrirFalla(act.properties, act.geometry);
  const h = abrirHoja(`
    <h2>Circuito ${esc(p.id ?? '')}</h2>
    ${avisoCorteHtml(p.n_cliente, p.gid)}
    <dl class="kv">
      <dt>Luminarias</dt><dd>${esc(p.cantidad_luminarias_cliente ?? '—')}</dd>
      <dt>N.° de cliente</dt><dd>${esc(p.n_cliente ?? '—')}</dd>
    </dl>
    ${infoSoloLectura()}
    ${accionesReporte('Reportar falla de circuito', geom, !!clienteCorte(p.n_cliente, p.gid))}`);
  ligarCorte(h);
  botonVerReparada(h, 'circuito', p.gid);
  const b = $('#bReportar', h);
  if (b) b.addEventListener('click', ocupar(b, async () => {
    b.textContent = 'Revisando…';
    const dup = await hayFallaActiva('ref_circuito_gid', p.gid);
    if (dup) return avisoDuplicado(dup);
    formReporteCircuito(p);
  }));
  const ba = $('#bAporte', h);
  if (ba) ba.addEventListener('click', ocupar(ba, async () => {
    ba.textContent = 'Revisando…';
    const dup = await hayFallaActiva('ref_circuito_gid', p.gid);
    if (dup) return avisoDuplicado(dup);
    await formAporte('circuito', p);
  }));
}

/* ------------------------- modo historial (admin) ------------------------- */
// Con el modo activo, tocar un punto, un circuito o una falla muestra su historial en vez de la ficha normal.
async function abrirHistorial(tipo, gid, titulo, geom) {
  const h = abrirHoja(`<h2>Historial · ${esc(titulo)}</h2><div id="histEnt" class="hint">Cargando…</div>
    <div class="acciones"><button id="bHistSalir" class="btn" style="margin-top:0">Salir del modo historial</button></div>`);
  $('#bHistSalir', h).addEventListener('click', () => { cerrarHoja(); alternarModoHist(false); });
  const caja = $('#histEnt', h);
  try {
    const filas = await rpc('historial_entidad', { tipo_entidad: tipo, entidad_gid: gid });
    if (!filas || !filas.length) { caja.innerHTML = 'Sin fallas registradas para este elemento todavía.'; return; }
    const ids = filas.map((f) => f.falla_id).filter((x) => x != null);
    let coms = [], desc = [];
    try { coms = await select('fallas_comentarios', `falla_id=in.(${ids.join(',')})&tipo=eq.asignacion&select=falla_id,comentario,autor_nombre,creado_en&order=creado_en.asc`) || []; } catch (e) { /* sin comentarios */ }
    try { desc = await select('fallas', `id=in.(${ids.join(',')})&select=id,descripcion_otro`) || []; } catch (e) { /* sin descripción */ }
    const dRep = {}; desc.forEach((r) => { if (r.descripcion_otro) dRep[r.id] = r.descripcion_otro; });
    const colPunto = { rep: '#d98e2f', pen: '#17708f', ok: '#3a8a5c', asi: '#2563a8' };
    const claseEst = (e) => e === 'reparada' ? 'ok' : e === 'pendiente' ? 'pen' : e === 'reiterada' ? 'reit' : 'rep';
    const descCod = (f) => {
      const cat = catFalla({ ...f, tipo });
      const it = catalogoActivo(cat, f.tipo_falla).find((x) => x.c === f.tipo_falla);
      return it ? it.d : '';
    };
    // una tarjeta por falla; dentro, su línea de tiempo (lo más nuevo arriba)
    caja.outerHTML = `<div class="hx">${filas.map((f) => {
      const ev = [{ t: f.fecha_falla, k: 'Reportada', c: 'rep', q: f.nombre_creador, d: dRep[f.falla_id] }];
      if (f.pendiente_por_nombre) ev.push({ t: f.fecha_pendiente, k: 'Pendiente', c: 'pen', q: f.pendiente_por_nombre, d: f.motivo_pendiente });
      if (f.reparado_por_nombre) ev.push({ t: f.fecha_reparacion, k: 'Reparada', c: 'ok', q: f.reparado_por_nombre, d: f.descripcion_reparacion });
      coms.filter((c) => c.falla_id === f.falla_id).forEach((c) => ev.push({ t: c.creado_en, k: 'Asignación', c: 'asi', q: c.autor_nombre, d: c.comentario }));
      ev.sort((x, y) => new Date(y.t) - new Date(x.t));
      return `<div class="hx-card">
        <div class="hx-cab">
          <span class="hx-os ${claseEst(f.estado)}">${esc(f.ot || '—')}</span><b class="hx-cod">${esc(f.tipo_falla || '')}</b>
          <span class="hx-desc">${esc(descCod(f))}${f.cascada ? ' (por circuito)' : ''}</span>
          <button type="button" class="hx-abrir" data-id="${esc(f.falla_id)}">Abrir falla →</button>
        </div>
        <div class="hx-tl">${ev.map((e) => `<div class="hx-ev" style="--c:${colPunto[e.c]}"><span class="hx-pt"></span>
          <div class="hx-q"><div class="hx-l1"><span class="hx-b ${e.c}">${e.k}</span><span class="hx-quien">${esc(e.q || '—')}</span><span class="hx-fh">${esc(fmtFechaHoraCorta(e.t))}</span></div>${e.d ? `<div class="hx-det">${escTel(e.d)}</div>` : ''}</div></div>`).join('')}</div>
      </div>`;
    }).join('')}</div>`;
    h.querySelectorAll('.hx-abrir').forEach((b) => b.addEventListener('click', () => { cerrarHoja(); abrirFallaPorId(b.dataset.id); }));
  } catch (e) { caja.textContent = 'No se pudo cargar el historial: ' + e.message; }
}
function alternarModoHist(on) {
  S.modoHist = typeof on === 'boolean' ? on : !S.modoHist;
  $('#navHist').classList.toggle('sel', !!S.modoHist);
  if (S.modoHist) toast('Modo historial: toca un punto, circuito o falla para ver su historial.');
}
$('#navHist').addEventListener('click', () => { if (hojaAbierta) cerrarHoja(); alternarModoHist(); });

/* --- Fallas recientes: anillo azul tenue sobre lo ingresado en los últimos 12 días (opcional, por usuario; solo app) --- */
const REC_DIAS = 12, AZUL_REC = '#2563a8';
let capaRec = null, recCache = { t: 0, feats: [] };
// Circuitos recientes: una sola mancha azul con borde solo por fuera del conjunto (no por cada línea). Se dibuja en un canvas propio:
// borde = franja de las líneas ensanchadas menos las líneas mismas; relleno = un único trazo (sin sumar transparencias al cruzarse).
const RecLineas = L.Layer.extend({
  initialize() { this._lineas = []; },
  onAdd(m) {
    this._c = L.DomUtil.create('canvas', '', m.getPane('recPane')); this._c.style.position = 'absolute'; this._c.style.pointerEvents = 'none';
    this._b = document.createElement('canvas');
    m.on('moveend zoomend resize', this._dibujar, this); m.on('zoomstart', this._ocultar, this);
    this._dibujar();
  },
  onRemove(m) { m.off('moveend zoomend resize', this._dibujar, this); m.off('zoomstart', this._ocultar, this); L.DomUtil.remove(this._c); },
  poner(lineas) { this._lineas = lineas; if (this._map) this._dibujar(); },
  _ocultar() { if (this._c) this._c.style.visibility = 'hidden'; },
  _dibujar() {
    const m = this._map, c = this._c; if (!m || !c) return;
    const s = m.getSize(), pad = s.multiplyBy(0.5).round(), w = s.x + pad.x * 2, h = s.y + pad.y * 2, k = Math.min(window.devicePixelRatio || 1, 2);
    L.DomUtil.setPosition(c, m.containerPointToLayerPoint(pad.multiplyBy(-1)));
    const b = this._b; c.width = b.width = Math.round(w * k); c.height = b.height = Math.round(h * k); c.style.width = w + 'px'; c.style.height = h + 'px';
    const x = c.getContext('2d'), xb = b.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); xb.setTransform(k, 0, 0, k, 0, 0);
    c.style.visibility = 'visible';
    if (!this._lineas.length) return;
    const pts = this._lineas.map((l) => l.map((ll) => m.latLngToContainerPoint(ll).add(pad)));
    const trazar = (ctx) => { ctx.beginPath(); pts.forEach((l) => l.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))); };
    const W = 14, B = 1.8;
    xb.lineCap = xb.lineJoin = x.lineCap = x.lineJoin = 'round';
    // Borde punteado: la franja exterior se traza en tramos (cada línea con su propio ritmo) y en los extremos queda un arco continuo
    xb.strokeStyle = xb.fillStyle = AZUL_REC; xb.lineWidth = W + 2 * B; xb.lineCap = 'butt'; xb.setLineDash([8, 6]); trazar(xb); xb.stroke(); xb.setLineDash([]); xb.lineCap = 'round';
    pts.forEach((l) => { if (l.length) [l[0], l[l.length - 1]].forEach((p) => { xb.beginPath(); xb.arc(p.x, p.y, W / 2 + B, 0, 6.2832); xb.fill(); }); });
    xb.globalCompositeOperation = 'destination-out'; xb.lineWidth = W; xb.stroke(); xb.globalCompositeOperation = 'source-over';
    x.globalAlpha = 0.7; x.drawImage(b, 0, 0, w, h); x.globalAlpha = 1;
    x.strokeStyle = 'rgba(37,99,168,0.32)'; x.lineWidth = W; trazar(x); x.stroke();
  }
});
let recLin = null;
async function pintarRecientes() {
  if (!map) return;
  if (!capaRec) {
    map.createPane('recPane'); map.getPane('recPane').style.zIndex = 390; map.getPane('recPane').style.pointerEvents = 'none';   // bajo las fallas y sin tapar toques
    capaRec = L.layerGroup().addTo(map); recLin = new RecLineas().addTo(map);
    map.on('zoomend', () => { if (S.recOn) pintarRecientes().catch(() => {}); });
  }
  if (!S.recOn) { capaRec.clearLayers(); recLin.poner([]); return; }
  if (Date.now() - recCache.t > 5 * 60000) {
    const g = await rpc('fallas_geojson_periodo', { fecha_inicio: new Date(Date.now() - REC_DIAS * 86400000).toISOString(), fecha_fin: new Date(Date.now() + 86400000).toISOString() });
    recCache = { t: Date.now(), feats: (g && g.features) || [] };
  }
  if (!S.recOn) return;   // se apagó mientras cargaba
  capaRec.clearLayers();
  const lineas = [], aLL = (cs) => cs.map(([lng, lat]) => [lat, lng]);
  const z = map.getZoom(), r = z >= 18 ? 18 : z >= 16 ? 14 : 10, vistos = new Set();
  recCache.feats.forEach((f) => {
    if (!f.geometry || (f.properties && f.properties.cascada)) return;
    if (f.geometry.type === 'Point') {
      const [lng, lat] = f.geometry.coordinates, k = lat + ',' + lng;
      if (vistos.has(k)) return; vistos.add(k);
      L.circleMarker([lat, lng], { pane: 'recPane', interactive: false, radius: r, color: AZUL_REC, weight: 1.8, opacity: 0.7, fillColor: AZUL_REC, fillOpacity: 0.16 }).addTo(capaRec);
    } else {
      const g = f.geometry;
      if (g.type === 'LineString') lineas.push(aLL(g.coordinates)); else if (g.type === 'MultiLineString') g.coordinates.forEach((cs) => lineas.push(aLL(cs)));
    }
  });
  recLin.poner(lineas);
}
function alternarRecientes(on) {
  S.recOn = typeof on === 'boolean' ? on : !S.recOn;
  const b = $('#btnRecMapa'); b.classList.toggle('activo', !!S.recOn); b.setAttribute('aria-pressed', S.recOn ? 'true' : 'false');
  pintarRecientes().catch((e) => { S.recOn = false; $('#btnRecMapa').classList.remove('activo'); $('#btnRecMapa').setAttribute('aria-pressed', 'false'); if (capaRec) capaRec.clearLayers(); if (recLin) recLin.poner([]); toast('No se pudieron cargar las fallas recientes: ' + e.message, 'error'); });
  if (S.recOn) toast('Anillo azul: fallas ingresadas en los últimos ' + REC_DIAS + ' días.');
}
$('#btnRecMapa').addEventListener('click', () => { if (hojaAbierta) cerrarHoja(); alternarRecientes(); });
async function hayFallaActiva(campo, gid) {
  // No se confía solo en "estado": también se revisa si ya existe una reparación registrada.
  const ex = await select('fallas', `${campo}=eq.${gid}&select=id,tipo_falla,estado,reparaciones(id)`);
  return (ex || []).find((f) => f.estado !== 'reparada' && !(f.reparaciones && f.reparaciones.length));
}

/* ------------------------------ aportes ------------------------------ */
// El camión marca un punto o circuito, indica la falla y registra de inmediato la reparación (antes + después + maestro).
async function cargarMisContratos() {
  let ids;
  try { ids = ((await rpc('mis_contratos_efectivos', {})) || []).map((x) => (x && typeof x === 'object' ? Object.values(x)[0] : x)); }   // incluye los contratos que le llegan por su mantenedor
  catch (e) { const uc = await select('usuario_contratos', `usuario_id=eq.${sesion.user_id}&select=contrato_id`); ids = (uc || []).map((x) => x.contrato_id); }
  if (!ids.length) return [];
  const cs = await select('contratos', `id=in.(${ids.join(',')})&activo=eq.true&select=id,nombre&order=nombre.asc`);
  return cs || [];
}
async function formAporte(tipo, p) {
  let contratos = [], maestros = [], mants = [];
  try {
    contratos = await cargarMisContratos();
    maestros = await select('maestros', 'activo=eq.true&select=id,nombre,contrato_id,mantenedor_id&order=nombre.asc');
    try { mants = (await rpc('mis_mantenedores_lista', {})) || []; } catch (e) { mants = []; }   // sin el SQL nuevo: se filtra por contrato como antes
  }
  catch (e) { toast('No se pudo cargar tu contrato o los maestros.', 'error'); return; }
  if (!contratos.length) { toast('Tu usuario no tiene un contrato asignado. Avisa al administrador.', 'error'); return; }
  // El contrato sale del catastro (la luminaria o el circuito), no lo elige la cuadrilla. Si el catastro no lo define con certeza, se elige entre los de la cuadrilla.
  let contratoCat = false;
  try {
    let ids = [];
    if (tipo === 'punto') { const ops = await rpc('opciones_punto', { p_gid: p.gid }); ids = [...new Set((ops || []).filter((o) => o.estado === 'ok' && o.contrato_id).map((o) => o.contrato_id))]; }
    else { const cs = await select('circuitos', `gid=eq.${p.gid}&select=contrato_id`); ids = [...new Set((cs || []).map((c) => c.contrato_id).filter(Boolean))]; }
    if (ids.length === 1) {
      const mio = contratos.find((c) => c.id === ids[0]);
      if (!mio) {
        let nom = 'otro contrato'; try { const r = await select('contratos', `id=eq.${ids[0]}&select=nombre`); if (r && r[0]) nom = r[0].nombre; } catch (e) { /* sin nombre */ }
        toast(`Este ${tipo === 'circuito' ? 'circuito' : 'punto'} es del contrato ${nom}, que tu cuadrilla no tiene asignado. Avisa al administrador.`, 'error'); return;
      }
      contratos = [mio]; contratoCat = true;
    }
  } catch (e) { /* sin datos del catastro: se elige entre los contratos de la cuadrilla */ }
  const mono = tipo === 'punto' && String(p.simb_poste || '').toUpperCase().trim() === 'MONOPOSTE';
  const nomCat = tipo === 'circuito' ? 'circuito' : (mono ? 'monoposte' : 'punto');
  const cat = catalogoActivo(nomCat);
  const fallaId = crypto.randomUUID();
  let codigo = null, card = null, trabajos = [];
  const fotos = { antes: [], despues: [] };   // listas de { blob, url, ruta }; hasta MAX_FOTOS en total, al menos 1 de cada momento
  const h = abrirHoja(`
    <h2>Registrar aporte</h2>
    <div class="hint">${tipo === 'punto' ? `Punto lumínico · llave ${esc(p.llave ?? '—')} · N.° municipal ${esc(p.nro_mun ?? '—')}` : `Circuito ${esc(p.id ?? '')} · ${esc(p.cantidad_luminarias_cliente ?? '—')} luminarias`}</div>
    <div class="aviso">Se registra la falla y su reparación juntas. Quedará como aporte de tu cuadrilla y del maestro que elijas.</div>
    ${contratoCat ? `<div class="mant-box">Contrato: <b>${esc(contratos[0].nombre)}</b> · según el catastro</div>` : ''}
    ${contratos.length > 1 ? `<h3>Contrato</h3><select id="aContrato" class="campo">${contratos.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')}</select>` : ''}
    ${mants.length > 1 ? `<h3>Mantenedor</h3><select id="aMant" class="campo">${mants.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)}</option>`).join('')}</select>` : ''}
    <h3>Maestro</h3>
    <select id="aMaestro" class="campo"></select>
    <div id="aSinMaestro" class="hint" hidden>No hay maestros${mants.length ? ' de tu mantenedor' : ' en este contrato'}. Pide a tu contratista que los agregue desde el menú.</div>
    <h3>Código de falla</h3>${htmlCodigos(cat, nomCat)}
    ${tipo === 'punto' ? `<h3>Cardinalidad (opcional)</h3>
    <div class="rosca" id="aCard"><button type="button" data-r="N">N</button><button type="button" data-r="S">S</button><button type="button" data-r="O">O</button><button type="button" data-r="P">P</button></div>` : ''}
    <h3>Comentario de la falla</h3>
    <textarea id="aDesc" class="campo" placeholder="Opcional (obligatorio si eliges OTRO)"></textarea>
    <h3>Trabajo realizado</h3>
    ${htmlCierres()}
    <textarea id="aRep" class="campo" placeholder="Detalle de lo realizado (opcional si marcaste un trabajo)"></textarea>
    <h3>Fotografías <span class="req">obligatorias</span> <span class="hint">(al menos 1 de antes y 1 de después; hasta ${MAX_FOTOS} en total)</span></h3>
    <div class="fotos" id="aFotos">
      ${['antes', 'despues'].map((m) => `<div class="foto-slot" data-m="${m}"><div class="hint" style="font-weight:600">${m === 'antes' ? 'ANTES' : 'DESPUÉS'}</div><div class="vista"></div><div class="fila-btns"><button type="button" class="btn btn-secundario" data-cam="${m}" aria-label="Tomar foto" title="Tomar foto">📷</button><button type="button" class="btn btn-secundario" data-gal="${m}" aria-label="Elegir de la galería" title="Galería">🖼</button></div><input type="file" accept="image/*" hidden data-in="${m}"></div>`).join('')}
    </div>
    <div class="acciones fija"><button id="aOk" class="btn btn-primario">Registrar aporte</button></div>`);
  const selM = $('#aMaestro', h);
  const pintarMaestros = () => {
    const cid = contratos.length > 1 ? $('#aContrato', h).value : contratos[0].id;
    const mid = mants.length > 1 ? $('#aMant', h).value : (mants[0] && mants[0].id);
    const ms = mants.length ? maestros.filter((m) => m.mantenedor_id === mid) : maestros.filter((m) => m.contrato_id === cid);   // los maestros son del mantenedor
    selM.innerHTML = ms.length ? `<option value="">Elige el maestro…</option>` + ms.map((m) => `<option value="${esc(m.id)}">${esc(m.nombre)}</option>`).join('') : '<option value="">—</option>';
    $('#aSinMaestro', h).hidden = !!ms.length;
  };
  pintarMaestros();
  if (contratos.length > 1) $('#aContrato', h).addEventListener('change', pintarMaestros);
  if (mants.length > 1) $('#aMant', h).addEventListener('change', pintarMaestros);
  const codigosFalla = $$('.codigos', h)[0], codigosTrab = $$('.codigos', h)[1];
  $$('.codigo', codigosFalla).forEach((b) => b.addEventListener('click', () => {
    $$('.codigo', codigosFalla).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); codigo = b.dataset.c;
  }));
  $$('.codigo', codigosTrab).forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.t, i = trabajos.indexOf(t);
    if (i >= 0) { trabajos.splice(i, 1); b.classList.remove('sel'); } else { trabajos.push(t); b.classList.add('sel'); }
  }));
  $$('#aCard button', h).forEach((b) => b.addEventListener('click', () => {
    const on = b.classList.contains('sel');
    $$('#aCard button', h).forEach((x) => x.classList.remove('sel'));
    card = on ? null : b.dataset.r; if (!on) b.classList.add('sel');
  }));
  const totalFotos = () => fotos.antes.length + fotos.despues.length;
  const pintarSlot = (m) => {
    const sl = $(`.foto-slot[data-m="${m}"]`, h);
    $('.vista', sl).innerHTML = fotos[m].length
      ? fotos[m].map((f, i) => `<div class="foto"><img src="${f.url}" alt="Foto ${m}"><button type="button" data-q="${i}" aria-label="Quitar foto">✕</button></div>`).join('')
      : '<div class="hint">Sin foto</div>';
    $$('.vista button', sl).forEach((q) => q.addEventListener('click', () => { const f = fotos[m].splice(+q.dataset.q, 1)[0]; URL.revokeObjectURL(f.url); pintarTodo(); }));
  };
  const pintarTodo = () => {
    ['antes', 'despues'].forEach(pintarSlot);
    $$('[data-cam],[data-gal]', h).forEach((b) => { b.disabled = totalFotos() >= MAX_FOTOS; });
  };
  const poner = async (m, file) => {
    if (totalFotos() >= MAX_FOTOS) { toast(`Máximo ${MAX_FOTOS} fotos.`, 'error'); return; }
    try { const blob = await comprimirFoto(file); fotos[m].push({ blob, url: URL.createObjectURL(blob), ruta: null }); pintarTodo(); }
    catch (e) { toast(e.message, 'error'); }
  };
  pintarTodo();
  ['antes', 'despues'].forEach((m) => {
    const inp = $(`input[data-in="${m}"]`, h);
    $(`[data-cam="${m}"]`, h).addEventListener('click', async () => {
      const r = await abrirCamara();
      if (r === undefined) { inp.setAttribute('capture', 'environment'); inp.click(); } else if (r) poner(m, r);
    });
    $(`[data-gal="${m}"]`, h).addEventListener('click', () => { inp.removeAttribute('capture'); inp.click(); });
    inp.addEventListener('change', (e) => { if (e.target.files[0]) poner(m, e.target.files[0]); e.target.value = ''; });
  });
  const ok = $('#aOk', h);
  ok.addEventListener('click', ocupar(ok, async () => {
    const cid = contratos.length > 1 ? $('#aContrato', h).value : contratos[0].id;
    const maestro = selM.value;
    const desc = $('#aDesc', h).value.trim();
    const libre = $('#aRep', h).value.trim();
    const rep = [...trabajos, ...(libre ? [libre] : [])].join('\n');
    if (!maestro) { toast('Elige el maestro que realizó el trabajo.', 'error'); return; }
    if (!codigo) { toast('Selecciona un código de falla.', 'error'); return; }
    if (codigo === 'OTRO' && !desc) { toast('Describe la falla.', 'error'); return; }
    if (!rep) { toast('Elige o describe el trabajo realizado.', 'error'); return; }
    if (!fotos.antes.length || !fotos.despues.length) { toast('Faltan las fotos de antes y de después.', 'error'); return; }
    const lista = [];
    let n = 0;
    for (const m of ['antes', 'despues']) {
      for (const f of fotos[m]) {
        ok.textContent = `Subiendo foto ${++n} de ${totalFotos()}…`;
        if (!f.ruta) f.ruta = await subirFoto(fallaId, f.blob, true);
        lista.push({ ruta: f.ruta, bytes: f.blob.size, momento: m });
      }
    }
    ok.textContent = 'Guardando…';
    const r = await rpc('registrar_aporte', {
      p_falla_id: fallaId, p_contrato_id: cid, p_tipo: tipo, p_gid: p.gid, p_tipo_falla: codigo,
      p_cardinalidad: card, p_comentario: desc || null, p_maestro_id: maestro, p_reparacion: rep, p_fotos: lista,
    });
    cerrarHoja();
    toast(`Aporte registrado · OS ${r.ot}`, 'ok');
    cargarFallas();
  }));
}

// Maestros del contrato (los mantiene el contratista; el admin ve todos). No se borran: se desactivan.
/* ------------------------- operativos (admin) ------------------------- */
// Un operativo habilita una fecha para que TODOS los ITO inspeccionen, aunque no sea su día de la pauta. Solo lo activa el admin (la base lo exige).
async function abrirOperativos() {
  const h = abrirHoja('<h2>🚨 Operativo</h2><div class="hint">Cargando…</div>');
  const fmt = (f) => { const d = new Date(String(f).slice(0, 10) + 'T12:00:00'); return d.toLocaleDateString('es-CL', { weekday: 'long', day: '2-digit', month: '2-digit' }); };
  const pintar = async () => {
    let lista;
    try { lista = await select('operativos_inspeccion', `fecha=gte.${sumarDiasStr(hoyChileStr(), -DIAS_MAX_INSPECCION)}&select=fecha,motivo&order=fecha.desc`) || []; }
    catch (e) { h.innerHTML = '<h2>🚨 Operativo</h2><div class="aviso peligro">No se pudo cargar los operativos.</div>'; return; }
    h.innerHTML = `<h2>🚨 Operativo</h2>
      <div class="hint">Al activarlo, <b>todos los ITO</b> pueden ingresar inspecciones esa fecha aunque no sea uno de sus días (siguen valiendo las 4 horas y el límite de 7 días atrás).</div>
      <h3>Activar un operativo</h3>
      <input type="date" id="opFecha" class="campo" value="${hoyChileStr()}">
      <input type="text" id="opMotivo" class="campo" placeholder="Motivo (ej. temporal, emergencia)" maxlength="80" style="margin-top:8px">
      <div class="acciones"><button id="opActivar" class="btn btn-primario" style="margin-top:8px">Activar operativo</button></div>
      <h3>Operativos de los últimos 7 días</h3>
      ${lista.length ? lista.map((o) => `<div class="tarjeta" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px"><span><b>${esc(fmt(o.fecha))}</b>${o.motivo ? '<br><span class="hint">' + esc(o.motivo) + '</span>' : ''}</span><button type="button" class="btn btn-secundario" data-q="${esc(String(o.fecha).slice(0, 10))}" style="width:auto;margin:0">Quitar</button></div>`).join('') : '<div class="hint">No hay operativos activos.</div>'}`;
    const ba = $('#opActivar', h);
    ba.addEventListener('click', ocupar(ba, async () => {
      const fecha = $('#opFecha', h).value;
      if (!fecha) { toast('Elige la fecha del operativo.', 'error'); return; }
      if (fecha > sumarDiasStr(hoyChileStr(), 30)) { toast('La fecha es demasiado lejana.', 'error'); return; }
      ba.textContent = 'Activando…';
      await rpc('activar_operativo', { p_fecha: fecha, p_motivo: $('#opMotivo', h).value });
      toast('Operativo activado', 'ok');
      await pintar();
    }));
    $$('[data-q]', h).forEach((b) => b.addEventListener('click', ocupar(b, async () => {
      if (!confirm('¿Quitar el operativo del ' + fmtFechaCorta(b.dataset.q) + '?')) return;
      await rpc('quitar_operativo', { p_fecha: b.dataset.q });
      toast('Operativo quitado', 'ok');
      await pintar();
    })));
  };
  await pintar();
}
// Lista de maestros dentro de un contenedor (hoja inferior o pestaña «Maestros» de Usuarios y permisos)
async function montarMaestros(h) {
  let grupos = [], ms = [], porMant = true;
  try {
    ms = await select('maestros', 'select=id,nombre,contrato_id,mantenedor_id,activo&order=nombre.asc');
    try { grupos = (await rpc('mis_mantenedores_lista', {})) || []; } catch (e) { grupos = []; }
    if (!grupos.length) { porMant = false; grupos = rol() === 'admin' ? await select('contratos', 'activo=eq.true&select=id,nombre&order=nombre.asc') : await cargarMisContratos(); }   // sin el SQL nuevo: por contrato, como antes
  } catch (e) { h.innerHTML = '<h2>Maestros</h2><div class="aviso peligro">No se pudo cargar. ¿Ya se ejecutó el SQL de aportes?</div>'; return; }
  const de = (m, g) => (porMant ? m.mantenedor_id : m.contrato_id) === g.id;
  const pintar = () => {
    h.innerHTML = `<h2>Maestros</h2><div class="hint">Personal que realiza las reparaciones. Pertenecen a un mantenedor: los camiones de ese mantenedor eligen de esta lista al registrar un aporte.</div>
      ${grupos.map((c) => `<h3>${esc(c.nombre)}</h3>
        ${ms.filter((m) => de(m, c)).map((m) => `<div class="tarjeta" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;${m.activo ? '' : 'opacity:.55'}"><b>${esc(m.nombre)}</b><button type="button" class="btn btn-secundario" data-t="${esc(m.id)}" style="width:auto;margin:0">${m.activo ? 'Desactivar' : 'Activar'}</button></div>`).join('') || '<div class="hint">Sin maestros todavía.</div>'}
        <div class="fila" style="margin-top:8px"><input class="campo" data-n="${esc(c.id)}" placeholder="Nombre del maestro" maxlength="60"><button type="button" class="btn btn-primario" data-a="${esc(c.id)}" style="width:auto;margin:0">Agregar</button></div>`).join('')}`;
    $$('[data-t]', h).forEach((b) => b.addEventListener('click', ocupar(b, async () => {
      const m = ms.find((x) => x.id === b.dataset.t);
      await api(`/rest/v1/maestros?id=eq.${m.id}`, { method: 'PATCH', body: { activo: !m.activo } });
      m.activo = !m.activo; pintar();
    })));
    $$('[data-a]', h).forEach((b) => b.addEventListener('click', ocupar(b, async () => {
      const gid = b.dataset.a, inp = $(`[data-n="${gid}"]`, h), nombre = inp.value.trim().replace(/\s+/g, ' ');
      if (nombre.length < 2) { toast('Escribe el nombre del maestro.', 'error'); return; }
      try {
        const r = await api('/rest/v1/maestros', { method: 'POST', body: porMant ? { mantenedor_id: gid, nombre } : { contrato_id: gid, nombre }, prefer: 'return=representation' });
        ms.push(r[0]); ms.sort((a, b2) => a.nombre.localeCompare(b2.nombre)); pintar();
      } catch (e) { toast(/duplicate|unique/i.test(e.message) ? 'Ese maestro ya está en la lista.' : e.message, 'error'); }
    })));
  };
  pintar();
}
function avisoDuplicado(f) {
  abrirHoja(`
    <h2>Ya existe una falla activa aquí</h2>
    <div class="aviso peligro">Código ${esc(f.tipo_falla)} · estado: ${esc(ETIQUETA_ESTADO[f.estado] || f.estado)}.<br>No se puede duplicar el reporte. Si crees que es un error, avisa al administrador.</div>
    <div class="acciones"><button class="btn btn-secundario" id="bOk">Entendido</button></div>`);
  $('#bOk').addEventListener('click', () => cerrarHoja());
}

function htmlCodigos(cat, nombreCat) {
  const fila = (x) => `<button type="button" class="codigo" data-c="${esc(x.c)}"><b>${esc(x.c)}</b><span>${esc(x.d)}</span></button>`;
  return `<div class="codigos">${nombreCat ? htmlCodigosGrupo(nombreCat, cat, fila) : cat.map(fila).join('')}</div>`;
}
// ---------- Notificador externo: reportar a nombre de otra persona (permiso notificador_externo; no en inspecciones ni Cuaderno) ----------
let NOTIF_LISTA = null;   // { notificadores, usuarios }
function puedeNotificadorApp() { return !CQ.abierto && S.modo.tipo !== 'inspeccion' && tiene('notificador_externo') && tiene('informar_falla'); }
function htmlNotificadorApp(forzar) {
  if (!forzar && !puedeNotificadorApp()) return '';
  return `<h3>Informa</h3>
    <select id="fNotif" class="campo" aria-label="Notificador"><option value="">Yo mismo</option></select>
    <input id="fNotifOtro" class="campo" maxlength="60" autocomplete="off" placeholder="Escribe el nombre del notificador" hidden>`;
}
async function activarNotificadorApp(h) {
  const sel = $('#fNotif', h); if (!sel) return;
  const otro = $('#fNotifOtro', h);
  sel.addEventListener('change', () => { otro.hidden = sel.value !== '__otro__'; if (!otro.hidden) otro.focus(); });
  try {
    if (!NOTIF_LISTA) {
      const [nots, usrs] = await Promise.all([
        select('notificadores', 'select=id,nombre,validado,usuario_id&activo=eq.true&order=nombre.asc').catch(() => []),
        rpc('usuarios_notificables', {}).catch(() => []),
      ]);
      let perm = null;   // si el admin le asignó notificadores, solo puede informar a nombre de ellos
      try { const r = await select('usuarios', `id=eq.${S.perfil.id}&select=notificadores_permitidos`); perm = (r && r[0] && r[0].notificadores_permitidos) || null; } catch (e) { /* sin restricción */ }
      NOTIF_LISTA = { notificadores: nots || [], usuarios: usrs || [], perm };
    }
  } catch (e) { return; }
  if (!document.body.contains(sel)) return;
  const { perm } = NOTIF_LISTA;
  const notificadores = perm ? NOTIF_LISTA.notificadores.filter((n) => perm.includes(n.id)) : NOTIF_LISTA.notificadores;
  const usuarios = perm ? [] : NOTIF_LISTA.usuarios;
  const idsUsr = new Set(usuarios.map((u) => u.id));
  const opt = (v, n, x) => `<option value="${esc(v)}" data-n="${esc(n)}">${esc(n)}${x || ''}</option>`;
  const libres = notificadores.filter((n) => !(n.usuario_id && idsUsr.has(n.usuario_id)));
  const rolTxt = { ito: 'ITO', contratista: 'Contratista', contratista2: 'Contratista', contratista3: 'Contratista', admin: 'Admin' };
  sel.innerHTML = '<option value="">Yo mismo</option>'
    + (libres.length ? `<optgroup label="Notificadores">${libres.map((n) => opt(n.id, n.nombre)).join('')}</optgroup>` : '')
    + (usuarios.length ? `<optgroup label="ITO y contratistas">${usuarios.map((u) => opt('u:' + u.id, u.nombre, ' (' + (rolTxt[u.rol] || u.rol) + ')')).join('')}</optgroup>` : '')
    + (perm ? '' : '<option value="__otro__">➕ Otro (escribir nombre)…</option>');
}
// Devuelve { id } (null = yo mismo) o { error }
async function leerNotificadorApp(h) {
  const sel = $('#fNotif', h);
  if (!sel || !sel.value) return { id: null };
  try {
    if (sel.value === '__otro__') {
      const nombre = $('#fNotifOtro', h).value.trim().replace(/\s+/g, ' ');
      if (nombre.length < 2) return { error: 'Escribe el nombre del notificador (mínimo 2 letras).' };
      return { id: await rpc('obtener_o_crear_notificador', { p_nombre: nombre }) };
    }
    if (sel.value.startsWith('u:')) return { id: await rpc('notificador_de_usuario', { p_usuario: sel.value.slice(2) }) };
    return { id: sel.value };
  } catch (e) { return { error: 'No se pudo registrar al notificador: ' + e.message }; }
}

function htmlOrdenExterna() {
  return `<div class="fila">
    <input id="fOeNum" class="campo" data-p="S" inputmode="numeric" placeholder="N.° (mín. 4 dígitos)" autocomplete="off" oninput="this.value=this.value.replace(/\D/g,'')">
  </div>`;
}
// Solo se escribe el número: la empresa es siempre Sinec (se guarda como S-123). Las órdenes antiguas conservan su letra.
function leerOrdenExterna(h) {
  const el = $('#fOeNum', h);
  const d = el.value.replace(/\D/g, '');
  const num = d ? d.padStart(4, '0') : '';   // 13 → 0013; con más de 4 dígitos se respeta (124531)
  if (!num) return { valor: null };
  if (num.length > 38) return { error: 'El número de la orden externa es demasiado largo.' };
  return { valor: `${el.dataset.p || 'S'}-${num}` };
}

/* ---------- Contrato y mantenedor del reporte (selector celeste y aviso "Sin Mantenimiento") ---------- */
// El uso (vial o peatonal) lo define el código de falla; con los códigos ambiguos no se pregunta: se exige el comentario.
// Fallas del poste o la tapa (no de una luminaria): van al contrato de la luminaria vial; si el punto no tiene vial se elige el contrato.
// F43 (dos luminarias): una sola falla; si hay más de un contrato o mantenedor se elige a cuál va.
const CODIGOS_POSTE = ['F20', 'F35', 'F42'];
const CODIGOS_ELEGIR_CONTRATO = [...CODIGOS_POSTE, 'F43'];
const USO_POR_CODIGO = { F01: 'VIAL', F04: 'VIAL', F05: 'VIAL', F29: 'PEATONAL', F32: 'PEATONAL', F33: 'PEATONAL' };
// Luminarias del punto (modelo, potencia, uso, contrato y mantenedor) para elegir cuál falla cuando hay opciones distintas.
function listaLuminarias(lums, uso) {
  return (lums || []).filter((l) => !uso || l.uso_grupo === uso)
    .map((l) => ({ ...l, key: [l.uso_grupo, l.modelo, l.potencia, l.uso, l.contrato_id || '-', l.mantenedor_id || '-', l.masivo ? 'M' : '-'].join('|') }));
}
// Si el punto solo tiene luminarias viales (o solo peatonales) no se ofrecen los códigos del otro uso; los «más frecuentes» se recalculan con lo que queda
function filtrarCodigosPorUsos(items, usos, nLum) {
  if (nLum != null && nLum < 2) items = items.filter((x) => x.c !== 'F43');   // «Dos luminarias apagadas» no aplica si el punto tiene una sola
  if (!usos || !usos.size || usos.has('OTRO') || usos.size > 1) return items;
  return items.filter((x) => !USO_POR_CODIGO[x.c] || usos.has(USO_POR_CODIGO[x.c]));
}
function evaluarMantencion(ops, codigo, mono, lums) {
  if (!ops) return { tipo: 'nada' };
  const todas = listaLuminarias(lums, mono ? 'VIAL' : null);           // si el punto tiene opciones distintas: primero se elige la luminaria
  const distintasLum = new Set(todas.map((l) => [l.uso_grupo, l.contrato_id, l.mantenedor_id, l.estado, !!l.masivo].join('/')));
  // Si lo único que cambia es el uso (una luminaria vial y otra peatonal, cada una con un solo contrato/mantenedor), decide el código de falla
  const porUso = new Map(); todas.forEach((l) => { if (!porUso.has(l.uso_grupo)) porUso.set(l.uso_grupo, new Set()); porUso.get(l.uso_grupo).add([l.contrato_id, l.mantenedor_id, l.estado, !!l.masivo].join('/')); });
  const decideCodigo = porUso.size > 1 && [...porUso.values()].every((x) => x.size === 1);
  if (distintasLum.size > 1 && !decideCodigo) return { tipo: 'luminarias', uso: null, items: todas };
  if (!codigo) return { tipo: 'nada' };
  // «Luminaria faltante»: si el punto tiene luminarias distintas (modelo o potencia), se indica cuál falta aunque todas las mantenga el mismo contrato
  if (codigo === 'F38' && new Set(todas.map((l) => [l.uso_grupo, l.modelo, l.potencia].join('/'))).size > 1) return { tipo: 'luminarias', uso: null, items: todas, trasCodigo: true, faltante: true };
  let uso = mono ? 'VIAL' : (USO_POR_CODIGO[codigo] || null);
  if (uso && !ops.some((o) => o.uso_grupo === uso)) uso = null;       // el punto no tiene ese uso
  const poste = !mono && CODIGOS_ELEGIR_CONTRATO.includes(codigo);
  if (poste && CODIGOS_POSTE.includes(codigo) && ops.some((o) => o.uso_grupo === 'VIAL')) uso = 'VIAL';   // poste/tapa: contrato de la luminaria vial
  if (decideCodigo && !uso && !poste && distintasLum.size > 1) return { tipo: 'luminarias', uso: null, items: todas, trasCodigo: true };   // código genérico (pintar poste, otro…): ahí sí se elige la luminaria
  const filas = uso ? ops.filter((o) => o.uso_grupo === uso) : ops;
  if (!filas.length) return { tipo: 'sin', uso: null };
  const distintas = [...new Map(filas.map((o) => [`${o.contrato_id || '-'}/${o.mantenedor_id || '-'}/${o.estado}`, o])).values()];
  const usos = [...new Set(filas.map((o) => o.uso_grupo))];
  if (!uso && usos.length === 1) uso = usos[0];
  const ok = distintas.filter((o) => o.estado === 'ok');
  if (!ok.length) return { tipo: 'sin', uso, recepcion: filas.every((o) => o.mantenedor === 'EN RECEPCION') };
  if (distintas.length === 1 || ok.length === 1) return { tipo: 'info', uso, texto: `${ok[0].contrato} · ${ok[0].mantenedor}` };
  const items = listaLuminarias(lums, uso);
  if (items.length > 1 && !poste) return { tipo: 'luminarias', uso, items };      // se elige la luminaria: de ella salen uso, contrato y mantenedor
  if (!uso && !poste) return { tipo: 'comentario', uso: null };                  // vial y peatonal con distinto mantenedor
  const mismoContrato = new Set(ok.map((o) => o.contrato_id)).size < ok.length;
  const variosMant = new Set(ok.map((o) => o.mantenedor_id)).size > 1;
  return {
    tipo: 'elegir', uso, comentarioObligatorio: mismoContrato,
    opciones: ok.map((o) => ({ contrato_id: o.contrato_id, mantenedor_id: o.mantenedor_id, etiqueta: (mismoContrato || variosMant) ? `${o.contrato} · ${o.mantenedor}` : o.contrato })),
  };
}
// recepcion: 'Luminaria' | 'Circuito' cuando la capa lo marca «EN RECEPCION»
const htmlSinMantenimiento = (que, recepcion) => `<div class="aviso"><b>${recepcion ? `Sin Mantenimiento - ${recepcion} en recepción` : 'Sin Mantenimiento'}</b><br>${recepcion ? `${que} está en recepción y aún no tiene contrato de mantención.` : `${que} no tiene contrato de mantención.`} Puedes reportar igual: la falla la verá la administración / ITO.</div>`;
function htmlMantencion(ev, sel) {
  if (ev.tipo === 'info') return `<div class="mant-box">Mantiene: <b>${esc(ev.texto)}</b></div>`;
  if (ev.tipo === 'sin') return htmlSinMantenimiento('Este punto', ev.recepcion ? 'Luminaria' : null);
  if (ev.tipo === 'comentario') return '<div class="mant-box">Este punto tiene luminarias vial y peatonal con distinto mantenedor. <b>Escribe en el comentario cuál es.</b></div>';
  if (ev.tipo === 'luminarias') {
    const filas = ev.items.map((l) => `<button type="button" class="lum-op${l.key === sel ? ' sel' : ''}" data-k="${esc(l.key)}">
      <span class="lum-t">${esc(l.modelo)} - ${l.potencia == null ? 's/d' : l.potencia + ' W'} - ${esc(l.uso)}${l.n > 1 ? ' (×' + l.n + ')' : ''}</span>
      <span class="lum-s">${l.estado === 'ok' ? `<span class="tag-ctr n" style="margin-left:0">${esc(l.contrato)}</span><span class="tag-mant">${esc(l.mantenedor)}</span>${l.masivo ? '<span class="tag-masivo">#Masivo</span>' : ''}` : `<span class="tag-sinmant">Sin Mantenimiento${l.mantenedor === 'EN RECEPCION' ? ' - en recepción' : ''}</span>`}</span></button>`).join('');
    return `<div class="mant-box"><b>¿Qué luminaria está fallando?</b> ${ev.faltante ? 'Indica cuál luminaria falta.' : ev.trasCodigo ? 'Esta falla no distingue entre vial y peatonal.' : 'Este punto tiene luminarias con distinto mantenimiento.'} Elige la que reportas.<div class="lum-lista">${filas}</div></div>`;
  }
  if (ev.tipo === 'elegir') {
    const ops = ev.opciones.map((o, i) => `<option value="${i}"${String(i) === String(sel) ? ' selected' : ''}>${esc(o.etiqueta)}</option>`).join('');
    return `<div class="mant-box"><b>Contrato</b> · ¿quién mantiene esta luminaria?
      <select id="fMantSel" class="campo" aria-label="Contrato"><option value="">Elige el contrato…</option>${ops}</select>
      ${ev.comentarioObligatorio ? '<div style="margin-top:6px"><b>Comentario obligatorio:</b> indica cuál luminaria falló.</div>' : ''}</div>`;
  }
  return '';
}
function activarMantencionPunto(h, gid, mono, alUsos, excluirUsos) {
  const sinExcluidos = (lista) => excluirUsos && excluirUsos.size ? (lista || []).filter((x) => !excluirUsos.has(x.uso_grupo)) : (lista || []);   // segunda falla en el punto: solo las luminarias sin falla activa
  const est = { ops: null, lums: null, codigo: null, sel: '', lum: '', ev: { tipo: 'nada' }, cargado: { o: false, l: false } };
  const caja = $('#fMant', h);
  const cuerpo0 = $('#fCuerpo', h);
  if (cuerpo0) cuerpo0.style.display = 'none';   // las opciones de falla no se muestran hasta saber si hay que elegir luminaria o contrato (evita ingresar una falla antes de elegir)
  const listo = () => { est.cargado.o = est.cargado.l = true; pintar(); };
  setTimeout(listo, 8000);                         // sin conexión: pasado un rato se reporta como siempre
  const pintar = () => {
    if (!est.usosAvisados && est.cargado.o && est.cargado.l && alUsos) {
      est.usosAvisados = true;
      alUsos(new Set((est.lums && est.lums.length ? est.lums : (est.ops || [])).map((x) => x.uso_grupo).filter(Boolean)),
        est.lums && est.lums.length ? est.lums.reduce((n, l) => n + (l.n || 1), 0) : null);
    }
    est.ev = evaluarMantencion(est.ops, est.codigo, mono, est.lums);
    const lista = est.ev.tipo === 'luminarias', top = $('#fMantTop', h), cuerpo = $('#fCuerpo', h);
    if (top) top.innerHTML = lista ? htmlMantencion(est.ev, est.lum) : '';
    caja.innerHTML = lista ? '' : htmlMantencion(est.ev, est.sel);
    const s = $('#fMantSel', caja);
    if (s) s.addEventListener('change', () => { est.sel = s.value; });
    if (top) top.querySelectorAll('.lum-op').forEach((b) => b.addEventListener('click', () => { est.lum = b.dataset.k; pintar(); }));
    // con opciones distintas, las opciones de falla aparecen recién después de elegir la luminaria
    if (cuerpo) cuerpo.style.display = (!(est.cargado.o && est.cargado.l) || (lista && !est.ev.trasCodigo && !est.ev.items.some((l) => l.key === est.lum))) ? 'none' : '';
  };
  rpc('opciones_punto', { p_gid: gid }).then((r) => { est.ops = sinExcluidos(r); est.cargado.o = true; pintar(); }).catch(() => { est.cargado.o = true; pintar(); /* sin datos: se reporta como siempre */ });
  rpc('luminarias_punto', { p_gid: gid }).then((r) => { est.lums = sinExcluidos(r); est.cargado.l = true; pintar(); }).catch(() => { est.cargado.l = true; pintar(); /* sin el SQL: se usa el selector de contrato */ });
  return {
    elegirCodigo(c) { est.codigo = c; pintar(); },
    // devuelve { error } o { args } con los parámetros extra de crear_falla_punto
    validar(desc) {
      const ev = est.ev, args = {};
      if (ev.tipo === 'luminarias') {
        const l = ev.items.find((x) => x.key === est.lum);
        if (!l) return { error: 'Elige la luminaria que está fallando.' };
        args.p_uso_grupo = l.uso_grupo;
        args.p_lum_modelo = l.modelo; args.p_lum_potencia = l.potencia;   // la ficha muestra la luminaria que falló
        if (l.estado === 'ok') args.p_lum_masivo = !!l.masivo;   // el tag Masivo sale de la luminaria elegida
        if (l.estado === 'ok') { args.p_contrato_id = l.contrato_id; args.p_mantenedor_id = l.mantenedor_id; }
        return { args };
      }
      if (ev.tipo === 'elegir') {
        if (est.sel === '') return { error: 'Elige el contrato que mantiene esta luminaria.' };
        const o = ev.opciones[Number(est.sel)];
        args.p_contrato_id = o.contrato_id; args.p_mantenedor_id = o.mantenedor_id;
        if (ev.comentarioObligatorio && !desc) return { error: 'Escribe un comentario: indica cuál luminaria falló.' };
      }
      if (ev.tipo === 'comentario' && !desc) return { error: 'Escribe un comentario: indica si es la luminaria vial o la peatonal.' };
      if (ev.uso) args.p_uso_grupo = ev.uso;
      return { args };
    },
  };
}
async function avisoMantencionCircuito(h, gid) {
  try {
    const e = await rpc('estado_mantencion_circuito', { p_gid: gid });
    if (e !== 'ok') $('#fMant', h).innerHTML = htmlSinMantenimiento('Este circuito', e === 'recepcion' ? 'Circuito' : null);
  } catch (err) { /* sin datos: se reporta como siempre */ }
}

function formReportePunto(p, excluirUsos) {
  const mono = String(p.simb_poste || '').toUpperCase().trim() === 'MONOPOSTE';
  const nomCat = mono ? 'monoposte' : 'punto';
  const cat = catalogoActivo(nomCat);
  let codigo = null, card = null;
  const h = abrirHojaForm(`
    <h2>${excluirUsos && excluirUsos.size ? 'Reportar otra falla de este punto' : 'Reportar falla'}</h2>
    <div class="hint">Punto lumínico · llave ${esc(p.llave ?? '—')} · N.° municipal ${esc(p.nro_mun ?? '—')}${mono ? ' · monoposte' : ''}</div>
    ${excluirUsos && excluirUsos.size ? `<div class="aviso">Este punto ya tiene una falla activa (${esc([...excluirUsos].map(nombreUso).join(', '))}). Aquí reportas otra luminaria.</div>` : ''}
    <div id="fMantTop"></div>
    <div id="fCuerpo">
      <div class="dos-col">
        <div class="col-izq">
          <div id="fMant"></div>
          ${htmlNotificadorApp()}
          ${htmlFotoReporte()}
          ${CQ.abierto ? '' : '<h3>Orden externa (opcional)</h3>' + htmlOrdenExterna()}
          <h3>Comentario</h3>
          <textarea id="fDesc" class="campo" placeholder="Opcional (obligatorio si eliges OTRO)"></textarea>
          <div class="hint" style="margin-top:10px">${modoTexto()}</div>
        </div>
        <div class="col-der">
          <h3>Código de falla</h3>${htmlCodigos(cat, nomCat)}
        </div>
      </div>
      <div class="acciones fija"><button id="fEnviar" class="btn btn-primario">${CQ.abierto ? 'Anotar en el Cuaderno' : 'Confirmar reporte'}</button></div>
    </div>`);
  const ligarCodigos = () => $$('.codigo', h).forEach((b) => b.addEventListener('click', () => {
    $$('.codigo', h).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); codigo = b.dataset.c;
    mant.elegirCodigo(codigo);
  }));
  ligarCodigos();
  const mant = activarMantencionPunto(h, p.gid, mono, (usos, nLum) => {
    if (mono) return;
    const items = filtrarCodigosPorUsos(cat, usos, nLum);
    if (items.length === cat.length) return;
    $('.codigos', h).outerHTML = htmlCodigos(items, nomCat);
    if (codigo && !items.some((x) => x.c === codigo)) { codigo = null; mant.elegirCodigo(null); }
    ligarCodigos();
  }, excluirUsos);
  const leerFoto = activarFotoReporte(h);
  activarNotificadorApp(h);
  const env = $('#fEnviar', h);
  env.addEventListener('click', ocupar(env, async () => {
    if (!codigo) { toast('Selecciona un código de falla.', 'error'); return; }
    const desc = $('#fDesc', h).value.trim();
    if (codigo === 'OTRO' && !desc) { toast('Describe la falla.', 'error'); return; }
    const mv = mant.validar(desc);
    if (mv.error) { toast(mv.error, 'error'); return; }
    const oe = CQ.abierto ? { valor: null } : leerOrdenExterna(h);
    if (oe.error) { toast(oe.error, 'error'); return; }
    const nt = await leerNotificadorApp(h);
    if (nt.error) { toast(nt.error, 'error'); return; }
    env.textContent = 'Enviando…';
    if (CQ.abierto) return anotarEnCuaderno('punto', p.gid, codigo, desc, mv.args, leerFoto());
    const ctx = await contextoReporte();
    const r = await rpc('crear_falla_punto', { p_punto_gid: p.gid, p_tipo_falla: codigo, p_cardinalidad: card, p_descripcion: desc || null, p_orden_externa: oe.valor, ...(nt.id ? { p_notificador_id: nt.id } : {}), ...ctx, ...mv.args });
    if (leerFoto()) { env.textContent = 'Subiendo foto…'; await subirFotoReporte(r.id, leerFoto()); }
    cerrarHoja();
    toast(`Falla registrada · OS ${r.ot}${r.estado === 'reiterada' ? ' (reiterada)' : ''}`, 'ok');
    cargarFallas();
  }));
}

function formReporteCircuito(p) {
  let codigo = null;
  const h = abrirHojaForm(`
    <h2>Reportar falla de circuito</h2>
    <div class="hint">Circuito ${esc(p.id ?? '')} · ${esc(p.cantidad_luminarias_cliente ?? '—')} luminarias</div>
    <div class="aviso">Se crea una falla por cada punto del circuito. Al reparar el circuito se cierran todas juntas.</div>
    <div id="fMant"></div>
    <div id="fCuerpo">
      <div class="dos-col">
        <div class="col-izq">
          ${htmlNotificadorApp()}
          ${htmlFotoReporte()}
          ${CQ.abierto ? '' : '<h3>Orden externa (opcional)</h3>' + htmlOrdenExterna()}
          <h3>Comentario</h3>
          <textarea id="fDesc" class="campo" placeholder="Opcional (obligatorio si eliges OTRO)"></textarea>
          <div class="hint" style="margin-top:10px">${modoTexto()}</div>
        </div>
        <div class="col-der">
          <h3>Código de falla</h3>${htmlCodigos(catalogoActivo('circuito'), 'circuito')}
        </div>
      </div>
      <div class="acciones fija"><button id="fEnviar" class="btn btn-primario">${CQ.abierto ? 'Anotar en el Cuaderno' : 'Confirmar reporte'}</button></div>
    </div>`);
  $$('.codigo', h).forEach((b) => b.addEventListener('click', () => {
    $$('.codigo', h).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); codigo = b.dataset.c;
  }));
  avisoMantencionCircuito(h, p.gid);
  const leerFoto = activarFotoReporte(h);
  activarNotificadorApp(h);
  const env = $('#fEnviar', h);
  env.addEventListener('click', ocupar(env, async () => {
    if (!codigo) { toast('Selecciona un código de falla.', 'error'); return; }
    const desc = $('#fDesc', h).value.trim();
    if (codigo === 'OTRO' && !desc) { toast('Describe la falla.', 'error'); return; }
    const oe = CQ.abierto ? { valor: null } : leerOrdenExterna(h);
    if (oe.error) { toast(oe.error, 'error'); return; }
    const nt = await leerNotificadorApp(h);
    if (nt.error) { toast(nt.error, 'error'); return; }
    env.textContent = 'Enviando…';
    if (CQ.abierto) return anotarEnCuaderno('circuito', p.gid, codigo, desc, {}, leerFoto());
    const ctx = await contextoReporte();
    const r = await rpc('crear_falla_circuito', { p_circuito_gid: p.gid, p_tipo_falla: codigo, p_descripcion: desc || null, p_orden_externa: oe.valor, ...(nt.id ? { p_notificador_id: nt.id } : {}), ...ctx });
    if (leerFoto()) { env.textContent = 'Subiendo foto…'; await subirFotoReporte(r.id, leerFoto()); }
    cerrarHoja();
    toast(`Falla registrada · OS ${r.ot} · ${r.puntos_afectados} puntos afectados`, 'ok');
    cargarFallas();
  }));
}

/* ------------------------ hoja: detalle de falla ------------------------ */
function tipoLabel(p) { return p.tipo === 'punto' ? (p.cascada ? 'Punto (por circuito)' : 'Punto lumínico') : 'Circuito'; }
function urlComoLlegar(c) { return `https://www.google.com/maps/dir/?api=1&destination=${c[0]},${c[1]}&travelmode=driving`; }

// Desde la ventana de una falla ya reparada: ofrecer reportar una falla nueva en el mismo punto o circuito.
async function reportarNuevaSobre(p) {
  if (p.tipo === 'linea') {
    const gid = p.ref_circuito_gid;
    const dup = await hayFallaActiva('ref_circuito_gid', gid);
    if (dup) return avisoDuplicado(dup);
    const capa = capaCircuitos.getLayers().find((l) => l.feature && l.feature.properties.gid === gid);
    return formReporteCircuito(capa ? capa.feature.properties : { gid, id: '', cantidad_luminarias_cliente: '—' });
  }
  const gid = p.ref_punto_gid;
  const dup = await hayFallaActiva('ref_punto_gid', gid);
  if (dup) return avisoDuplicado(dup);
  formReportePunto({ gid, llave: p.llave, nro_mun: p.nro_mun, simb_poste: p.simb_poste });
}

// Ficha de una falla de punto: pestañas si el punto tiene más de una falla activa y botón para reportar otra luminaria
async function ofrecerSegundaFalla(p, h) {
  const act = await fallasActivasPunto(p.ref_punto_gid);
  if (!document.body.contains(h) || !act.length) return;
  const tit = h.querySelector('h2');
  if (act.length > 1 && tit && !h.querySelector('.tabs-fallas')) {
    tit.insertAdjacentHTML('beforebegin', `<div class="tabs-fallas">${act.map((f) => `<button type="button" class="tab-falla${f.id === p.id ? ' on' : ''}" data-id="${esc(f.id)}">${esc(f.uso_grupo ? nombreUso(f.uso_grupo) + ' · ' : '')}${esc(f.tipo_falla)}</button>`).join('')}</div>`);
    h.querySelectorAll('.tab-falla').forEach((b) => b.addEventListener('click', () => { if (b.dataset.id !== p.id) abrirFallaPorId(b.dataset.id); }));
  }
  if (!puedeReportar()) return;
  const cubiertos = new Set(act.map((f) => f.uso_grupo));
  if (cubiertos.has(null)) return;   // una falla antigua sin uso cubre todo el punto
  let lums = [];
  try { lums = await rpc('luminarias_punto', { p_gid: p.ref_punto_gid }) || []; } catch (e) { return; }
  if (!document.body.contains(h) || !lums.some((l) => !cubiertos.has(l.uso_grupo))) return;
  const acc = h.querySelector('#accFalla');
  if (!acc || h.querySelector('#bOtra')) return;
  acc.insertAdjacentHTML('afterend', '<div style="margin-top:8px"><button id="bOtra" class="btn btn-secundario">➕ Reportar otra falla de este punto</button></div>');
  const bo = h.querySelector('#bOtra');
  bo.addEventListener('click', () => formReportePunto({ gid: p.ref_punto_gid, llave: p.llave, nro_mun: p.nro_mun, simb_poste: p.simb_poste }, cubiertos));
}

// Edita una falla recién ingresada (dentro de 15 min) o cualquiera si eres admin. La base valida el permiso (editar_falla).
// Agrega un comentario a una falla ya creada (sin editarla ni cerrarla); aparece en la ficha, igual que en la web.
function comentarFallaApp(p) {
  const h = abrirHoja(`
    <h2>Comentar · OS ${esc(p.ot || '—')}</h2>
    <div class="hint">${esc(p.tipo_falla)} · ${esc(tipoLabel(p))}. El comentario queda en la ficha de la falla.</div>
    <h3>Comentario</h3>
    <textarea id="cmTx" class="campo" placeholder="Escribe un comentario sobre esta falla"></textarea>
    <div class="acciones fija"><button id="cmOk" class="btn btn-primario">Guardar comentario</button></div>`);
  const ok = $('#cmOk', h);
  ok.addEventListener('click', ocupar(ok, async () => {
    const tx = $('#cmTx', h).value.trim();
    if (!tx) { toast('Escribe el comentario.', 'error'); return; }
    ok.textContent = 'Guardando…';
    await api('/rest/v1/fallas_comentarios', { method: 'POST', body: { falla_id: p.id, tipo: 'comentario', comentario: tx, autor_id: S.perfil.id, autor_nombre: S.perfil.nombre } });
    cerrarHoja();
    toast('Comentario guardado', 'ok');
    const f = S.features.find((x) => x.properties.id === p.id);
    if (f) abrirFalla(f.properties, f.geometry);
  }));
}

// Editar falla: mismo formulario que al informar (dos columnas: informa, foto, orden externa y comentario | código).
// La ubicación no: si está mal, se elimina y se vuelve a informar.
async function editarFallaApp(p) {
  let fila, fotoRep = null;
  try {
    const r = await select('fallas', `id=eq.${p.id}&select=tipo,tipo_falla,descripcion_otro,orden_externa,masivo,estado,creado_por,inspeccion_id,notificador_id,puntos_luminarios(simb_poste)`); fila = r && r[0];
    const fr = await select('fallas_foto_reporte', `falla_id=eq.${p.id}&select=ruta`).catch(() => []); fotoRep = fr && fr[0];
  } catch (e) { toast('No se pudo cargar la falla: ' + e.message, 'error'); return; }
  if (!fila) { toast('No se encontró la falla.', 'error'); return; }
  const esCircuito = fila.tipo === 'linea';
  const nomCat = catFalla({ tipo: fila.tipo, tipo_falla: fila.tipo_falla, simb_poste: fila.puntos_luminarios && fila.puntos_luminarios.simb_poste });
  const cat = catalogoActivo(nomCat, fila.tipo_falla);
  let codigo = fila.tipo_falla;
  const conNotif = tiene('notificador_externo') && !fila.inspeccion_id;     // la web tampoco deja cambiar el notificador en fallas de una inspección
  const esCreador = fila.creado_por === S.perfil.id;
  const sinFotoYPuede = !fotoRep && esCreador && tiene('informar_falla');
  const h = abrirHojaForm(`
    <h2>Editar falla · OS ${esc(p.ot || '—')}</h2>
    <div class="hint">${esc(tipoLabel(p))}${p.tipo === 'punto' ? ` · llave ${esc(p.llave ?? '—')}` : ''}. La ubicación no se puede cambiar: si está mal, elimina la falla y vuelve a informarla.${esCircuito ? ' Los cambios también se aplican a todos los puntos del circuito.' : ''}</div>
    <div id="fCuerpo">
      <div class="dos-col">
        <div class="col-izq">
          ${conNotif ? htmlNotificadorApp(true) : ''}
          ${fotoRep ? '<h3>Foto del reporte</h3><div id="fpActual" class="fotos"></div>' : (sinFotoYPuede ? htmlFotoReporte() : '')}
          <h3>Orden externa (opcional)</h3>${htmlOrdenExterna()}
          <h3>Comentario</h3>
          <textarea id="fDesc" class="campo" placeholder="Opcional (obligatorio si eliges OTRO)"></textarea>
        </div>
        <div class="col-der">
          <h3>Código de falla</h3>${htmlCodigos(cat, nomCat)}
        </div>
      </div>
      <div class="acciones fija"><button id="fGuardar" class="btn btn-primario">Guardar cambios</button></div>
    </div>`);
  $$('.codigo', h).forEach((b) => {
    if (b.dataset.c === codigo) b.classList.add('sel');
    b.addEventListener('click', () => { $$('.codigo', h).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); codigo = b.dataset.c; });
  });
  $('#fDesc', h).value = fila.descripcion_otro || '';
  const m = /^([SET])-(.*)$/.exec(fila.orden_externa || '');
  if (m) { $('#fOeNum', h).dataset.p = m[1]; $('#fOeNum', h).value = m[2]; }
  if (fotoRep) urlFoto(fotoRep.ruta).then((u) => {
    const box = $('#fpActual', h); if (!u || !box) return;
    box.innerHTML = `<button type="button" class="foto" aria-label="Ampliar foto"><img src="${esc(u)}" alt="Foto del reporte"></button>`;
    $('.foto', box).addEventListener('click', () => abrirFotoGrande([u], 0, p.ot ? `OS${p.ot}_f` : null));
  }).catch(() => {});
  const leerFoto = sinFotoYPuede ? activarFotoReporte(h) : () => null;
  if (conNotif) activarNotificadorApp(h).then(() => {   // deja seleccionado a quien ya figura como notificador
    const sel = $('#fNotif', h); if (!sel || !fila.notificador_id) return;
    if (![...sel.options].some((o) => o.value === fila.notificador_id)) sel.insertAdjacentHTML('beforeend', `<option value="${esc(fila.notificador_id)}">Notificador actual</option>`);
    sel.value = fila.notificador_id;
  });
  const gu = $('#fGuardar', h);
  gu.addEventListener('click', ocupar(gu, async () => {
    if (!codigo) { toast('Selecciona un código de falla.', 'error'); return; }
    const desc = $('#fDesc', h).value.trim();
    if (codigo === 'OTRO' && !desc) { toast('Describe la falla.', 'error'); return; }
    const oe = leerOrdenExterna(h);
    if (oe.error) { toast(oe.error, 'error'); return; }
    const cambios = { tipo_falla: codigo, descripcion_otro: desc || null, orden_externa: oe.valor };
    if (conNotif) {
      const nt = await leerNotificadorApp(h);
      if (nt.error) { toast(nt.error, 'error'); return; }
      if ((nt.id || null) !== (fila.notificador_id || null)) cambios.notificador_id = nt.id || null;
    }
    gu.textContent = 'Guardando…';
    await rpc('editar_falla', { p_id: p.id, p_cambios: cambios });
    const blob = leerFoto();
    if (blob) { gu.textContent = 'Subiendo foto…'; await subirFotoReporte(p.id, blob); }
    cerrarHoja();
    toast('Falla actualizada', 'ok');
    cargarFallas();
  }));
}

// Elimina una falla recién ingresada (dentro de 15 min) o cualquiera si eres admin. La base vuelve a validar el permiso.
async function eliminarFallaApp(p) {
  if (!confirm('¿Eliminar esta falla? Esta acción no se puede deshacer.')) return;
  let inspId = null;
  try { const r = await select('fallas', `id=eq.${p.id}&select=inspeccion_id`); inspId = (r && r[0]) ? r[0].inspeccion_id : null; } catch (e) { /* sin inspección conocida */ }
  const borradas = await api(`/rest/v1/fallas?id=eq.${p.id}`, { method: 'DELETE', prefer: 'return=representation' });
  if (!borradas || !borradas.length) throw new Error('No se eliminó la falla: ya pasaron los 15 minutos o no tienes permiso.');
  cerrarHoja();
  toast('Falla eliminada', 'ok');
  cargarFallas();
  if (!inspId) return;
  // Si era la última falla de su inspección, se pregunta si se deja registrada «sin fallas» (misma regla de la web)
  try {
    const info = await rpc('inspeccion_info', { p_id: inspId });
    if (!info || info.fallas !== 0) return;
    const dejarla = confirm(`Eliminaste la última falla de la inspección del ${String(info.fecha).slice(0, 10).split('-').reverse().join('-')} de ${info.ito_nombre}.\n\nACEPTAR = dejarla registrada como inspección SIN fallas.\nCANCELAR = quitar la inspección (como si no se hubiera hecho).`);
    if (dejarla) return;
    await rpc('eliminar_inspeccion_vacia', { p_id: inspId });
    if (S.modo && S.modo.inspId === inspId) S.modo.inspId = null;
  } catch (e) { console.error('No se pudo revisar la inspección vacía:', e); }
}
const _ia = (d) => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO_ACC = {
  alerta: _ia('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
  ok: _ia('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  editar: _ia('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  comentar: _ia('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>'),
  nueva: _ia('<path d="M12 5v14M5 12h14"/>'),
  masivo: _ia('<path d="M7 4L3 8l4 4"/><path d="M3 8h14"/><path d="M17 20l4-4-4-4"/><path d="M21 16H7"/>'),
  camion: _ia('<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.7"/><circle cx="17" cy="17.5" r="1.7"/>'),
  historial: _ia('<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M12 8v4l2.5 2"/>'),
  ir: _ia('<path d="M12 21s-6-5.6-6-10.5a6 6 0 0112 0C18 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.2"/>'),
  borrar: _ia('<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>'),
};
async function abrirFalla(p, geom) {
  // Admin: al tocar un punto pendiente de un circuito (cascada) se abre la falla del circuito, que es la que se edita o se cierra (también por corte)
  if (p.cascada && p.estado === 'pendiente' && p.circuito_origen_id && rol() === 'admin') {
    const padre = S.features.find((x) => x.properties.id === p.circuito_origen_id);
    if (padre) return abrirFalla(padre.properties, padre.geometry);
  }
  detenerSeguir();   // al mirar una falla, el mapa deja de seguirte (tocas el botón de ubicación para volver)
  const c = centroGeom(geom);
  const desc = descFalla(p);
  const kv = [
    ['OS', p.ot || '—'],
    p.orden_externa ? ['Orden externa', p.orden_externa] : null,
    p.contrato_id && CONTR[p.contrato_id] ? ['Contrato', CONTR[p.contrato_id].nombre] : null,
    p.mantenedor_id && MANT[p.mantenedor_id] ? ['Mantenedor', MANT[p.mantenedor_id]] : null,
    !p.contrato_id && p.derivacion === 'sin_mantencion' ? ['Mantención', 'Sin mantenimiento'] : null,
    !p.contrato_id && p.derivacion === 'pendiente' ? ['Mantención', 'Pendiente de asignar'] : null,
    ['Tipo', tipoLabel(p)],
    p.tipo === 'punto' ? ['Llave / N.° mun.', `${p.llave ?? '—'} / ${p.nro_mun ?? '—'}`] : null,
    p.cardinalidad ? ['Cardinalidad', p.cardinalidad] : null,
    ['Informada', fmtFecha(p.fecha_falla)],
    ['Inspector', p.nombre_creador || p.nombre_real_creador || '—'],
    ['Duración de la falla', fmtDuracion(p.fecha_falla, p.estado === 'reparada' ? p.fecha_reparacion : (p.pausada_en || null), p.pausa_acumulada_seg)],
    p.tipo !== 'punto' ? ['Puntos afectados', p.puntos_afectados ?? '—'] : null,
    p.asignado_camion_nombre ? ['Asignado por', `${p.asignado_por_nombre || '—'}${p.fecha_asignacion ? ' · ' + fmtFechaHoraCorta(p.fecha_asignacion) : ''}`] : null,
    // "Asignado a" solo en fallas activas; en reparadas/pendientes la zona de respuesta lleva "Responde"
    p.asignado_camion_nombre && p.estado !== 'reparada' && (p.estado !== 'pendiente' || (rol() === 'admin' && !p.cascada)) ? ['Asignado a', p.asignado_camion_nombre] : null,
  ].filter(Boolean);
  const kvRespuesta = p.estado === 'reparada'
    ? [['Responde', p.reparado_por_nombre || '—'], ['Fecha respuesta', fmtFecha(p.fecha_reparacion)]]
    : p.estado === 'pendiente'
      ? [['Responde', p.pendiente_por_nombre || '—'], ['Fecha respuesta', fmtFecha(p.fecha_pendiente)]]
      : [];
  const puedeCerrarEsta = puedeCerrar() && !p.cascada && p.estado !== 'reparada';
  const puedeNuevaAqui = puedeReportar() && p.estado === 'reparada';
  const puedeAsignarEsta = puedeAsignar() && !p.cascada && p.estado !== 'reparada';
  // Eliminar: el creador su propia falla (no reparada) dentro de 15 min desde que la ingresó; el admin cualquiera (la base lo exige igual)
  const minDesdeIngreso = p.fecha_falla_real ? (Date.now() - new Date(p.fecha_falla_real).getTime()) / 60000 : Infinity;
  const puedeEliminarEsta = !p.cascada && !!S.perfil && (tiene('falla_editar_cualquiera') || (tiene('falla_editar_propia') && p.creado_por === S.perfil.id && p.estado !== 'reparada' && minDesdeIngreso <= 15));
  const puedeEditarEsta = puedeEliminarEsta && p.estado !== 'reparada';
  const minRestantes = Math.max(1, Math.ceil(15 - minDesdeIngreso));
  // Cronología de la ficha: pendiente, comentarios y reparación en el orden en que ocurrieron
  let comsFicha = [];
  try { comsFicha = await Promise.race([select('fallas_comentarios', `falla_id=eq.${p.id}&select=tipo,comentario,autor_id,autor_nombre,creado_en&order=creado_en.asc`), new Promise((r) => setTimeout(() => r([]), 4000))]) || []; } catch (e) { /* sin comentarios */ }
  let luminariaFicha = null;
  if (p.tipo === 'punto' && !p.cascada) {
    try {
      const fl = await Promise.race([select('fallas', `id=eq.${p.id}&select=lum_modelo,lum_potencia,uso_grupo`), new Promise((r) => setTimeout(() => r([]), 4000))]);
      const lf = fl && fl[0];
      if (lf && lf.lum_modelo) luminariaFicha = [lf.uso_grupo === 'VIAL' ? 'Vial' : lf.uso_grupo === 'PEATONAL' ? 'Peatonal' : '', lf.lum_modelo + (lf.lum_potencia != null ? ' ' + lf.lum_potencia + ' W' : '')].filter(Boolean).join(' · ');
    } catch (e) { /* sin luminaria: la ficha sigue igual */ }
  }
  if (luminariaFicha) kv.push(['Luminaria que falló', luminariaFicha]);
  const evFicha = [];
  if (p.estado === 'pendiente' || (p.estado === 'reparada' && p.pendiente_por_nombre)) {
    evFicha.push({ t: p.fecha_pendiente, html: `<div class="info-warn"><h3>Pendiente</h3>
      <dl class="kv"><dt>Responde</dt><dd>${esc(p.pendiente_por_nombre || '—')}</dd><dt>Fecha respuesta</dt><dd>${esc(fmtFecha(p.fecha_pendiente))}</dd></dl>
      <h4>Motivo ${tiene('falla_editar_cualquiera') && p.estado === 'pendiente' && !p.cascada ? '<button type="button" id="bEditPend" class="btn-link" title="Editar el motivo" aria-label="Editar el motivo" style="font-size:13px;padding:0 6px">✏️</button>' : ''}</h4><pre class="texto" id="motPend">${escTel(p.motivo_pendiente || '')}</pre>
    </div>` });
  }
  // Los comentarios que repiten el motivo del pendiente o el trabajo realizado ya salen en sus tarjetas: no se duplican
  const normCom = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const yaMostrados = new Set([p.motivo_pendiente, p.descripcion_reparacion].map(normCom).filter(Boolean));
  // Revisiones: la respuesta del camión se conserva y la corrección del administrador va a continuación
  const hayRevision = comsFicha.some((r) => r.tipo === 'revision');
  const repOriginal = comsFicha.find((r) => r.tipo === 'reparacion');
  comsFicha = comsFicha.filter((r) => r.tipo === 'asignacion' || r.tipo === 'revision' || r.tipo === 'reparacion_anulada' || !yaMostrados.has(normCom(r.comentario)));
  if (hayRevision) comsFicha = comsFicha.filter((r) => r.tipo !== 'reparacion');   // su texto sale en la tarjeta "Reparación"
  comsFicha.forEach((r) => evFicha.push({ t: r.creado_en, html: r.tipo === 'revision'
    ? `<div class="com-bloque t-revision"><div class="quien">${repOriginal && r.autor_id && r.autor_id === repOriginal.autor_id ? '✏️ <b>Respuesta corregida</b>' : '🛠 <b>Revisión del administrador</b>'} · ${esc(r.autor_nombre || '—')} · ${esc(fmtFecha(r.creado_en))}</div><pre class="texto">${escTel(r.comentario)}</pre></div>`
    : r.tipo === 'reparacion_anulada'
    ? `<div class="com-bloque t-anulada"><div class="quien">↩ <b>Reparación anulada</b><br>Respuesta del camión: ${esc(r.autor_nombre || '—')} · ${esc(fmtFecha(r.creado_en))}</div><pre class="texto">${escTel(r.comentario)}</pre><div class="fotos-anul"></div></div>`
    : `<div class="com-bloque t-${esc(r.tipo)}"><div class="quien">💬 ${r.tipo === 'asignacion' ? 'Comentario de asignación' : 'Comentario'} · ${esc(r.autor_nombre || '—')} · ${esc(fmtFecha(r.creado_en))}</div><pre class="texto">${escTel(r.comentario)}</pre></div>` }));
  if (p.estado === 'reparada') {
    evFicha.push({ t: p.fecha_reparacion, html: `<div class="info-ok"><h3>Reparación</h3>
      <dl class="kv">${kvRespuesta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${hayRevision && repOriginal ? `<h4>Trabajo realizado (respuesta del camión)</h4><pre class="texto">${escTel(repOriginal.comentario)}</pre>` : p.descripcion_reparacion ? `<h4>Trabajo realizado</h4><pre class="texto">${escTel(p.descripcion_reparacion)}</pre>` : ''}
      <div id="fotosFalla"></div>
    </div>` });
  }
  evFicha.sort((a, b) => new Date(a.t || 0) - new Date(b.t || 0));
  const lineaFicha = evFicha.map((e) => e.html).join('');
  const h = abrirHoja(`
    <h2>${esc(p.tipo_falla)}${desc ? ' · ' + esc(desc) : ''}</h2>
    ${avisoCorteHtml(p.ref_punto_gid != null ? clienteDePunto(p.ref_punto_gid) : null, p.ref_circuito_gid)}
    <div style="margin-top:6px"><span class="insignia ${esc(p.estado)}">${esc(ETIQUETA_ESTADO[p.estado] || p.estado)}</span>${p.contrato_id && CONTR[p.contrato_id] ? `<span class="tag-ctr n">${esc(CONTR[p.contrato_id].nombre)}</span>` : ''}${p.mantenedor_id && MANT[p.mantenedor_id] ? `<span class="tag-mant">${esc(MANT[p.mantenedor_id])}</span>` : ''}${p.masivo ? '<span class="tag-masivo" style="margin-left:4px">#Masivo</span>' : ''}${tagCorte(p.id)}</div>
    <dl class="kv info-card">${kv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}${k === 'Asignado a' && puedeAsignarEsta && p.asignado_camion_id && tiene('asignacion_quitar') ? ' <button id="bQuitarAsig" class="btn-link" style="color:var(--rojo);font-size:12px;font-weight:600;border:1px solid var(--rojo);border-radius:10px;padding:0 8px;margin-left:6px">Quitar</button>' : ''}</dd>`).join('')}</dl>
    <div id="fotoReporte"></div>
    ${p.pausada_en ? `<div class="aviso pausa-banner">⏸ <b>Falla pausada</b> desde ${esc(fmtFecha(p.pausada_en))}. Contador detenido en <b>${esc(fmtDuracion(p.fecha_falla, p.pausada_en, p.pausa_acumulada_seg))}</b>. Solo la ves tú.</div>` : ''}
    ${lineaFicha}
    ${p.cascada ? `<div class="aviso" id="avCascada">Este punto se cierra automáticamente al reparar su circuito.</div>` : ''}
    <div class="acciones" id="accFalla">
      ${puedeCerrarEsta ? `<button id="bCerrar" class="btn btn-primario" style="margin-top:0">${ICO_ACC.ok}Registrar reparación</button>` : ''}
      <div class="acc-mini">
        ${rol() === 'admin' && p.pausada_en ? `<button id="bReanudar" class="acc-t acc-reanudar"><span>▶</span><span>Reanudar falla</span></button>` : (rol() === 'admin' && !p.cascada && ['reportada','reiterada','pendiente'].includes(p.estado) ? `<button id="bPausar" class="acc-t acc-pausar"><span>❚❚</span><span>Pausar falla</span></button>` : '')}
        ${puedeEditarEsta ? `<button id="bEditar" class="acc-t">${ICO_ACC.editar}<span>Editar${tiene('falla_editar_cualquiera') ? '' : `<small>${minRestantes} min</small>`}</span></button>` : ''}
        ${tiene('falla_comentar') && !p.cascada ? `<button id="bComentar" class="acc-t">${ICO_ACC.comentar}<span>Comentar</span></button>` : ''}
        ${puedeNuevaAqui ? `<button id="bNueva" class="acc-t">${ICO_ACC.nueva}<span>Nueva falla<small>${p.tipo === 'linea' ? 'en este circuito' : 'en este punto'}</small></span></button>` : ''}
        ${puedeAsignarEsta ? `<button id="bAsignar" class="acc-t">${ICO_ACC.camion}<span>${p.asignado_camion_id ? 'Cambiar camión' : 'Asignar camión'}</span></button>` : ''}
        <a class="acc-t" target="_blank" rel="noopener" href="${esc(urlComoLlegar(c))}">${ICO_ACC.ir}<span>Cómo llegar</span></a>
        ${puedeEliminarEsta ? `<button id="bEliminar" class="acc-t acc-peligro">${ICO_ACC.borrar}<span>Eliminar${tiene('falla_editar_cualquiera') ? '' : `<small>${minRestantes} min</small>`}</span></button>` : ''}
      </div>
    </div>
    `);
  ligarCorte(h);
  ofrecerEdicionReparacion(p, h);
  const bep = $('#bEditPend', h);
  if (bep) bep.addEventListener('click', () => {
    const pre = $('#motPend', h); if (!pre || $('#motEd', h)) return;
    pre.insertAdjacentHTML('afterend', `<textarea id="motEd" class="campo">${esc(p.motivo_pendiente || '')}</textarea><div class="acciones"><button type="button" id="motOk" class="btn btn-primario">Guardar motivo</button><button type="button" id="motNo" class="btn btn-secundario">Cancelar</button></div>`);
    pre.hidden = true;
    $('#motNo', h).addEventListener('click', () => { $('#motEd', h).nextElementSibling.remove(); $('#motEd', h).remove(); pre.hidden = false; });
    const ok = $('#motOk', h);
    ok.addEventListener('click', ocupar(ok, async () => {
      const v = $('#motEd', h).value.trim();
      if (!v) { toast('Escribe el motivo.', 'error'); return; }
      await rpc('editar_motivo_pendiente', { p_falla_id: p.id, p_motivo: v });
      cerrarHoja(); toast('Motivo actualizado', 'ok'); cargarFallas();
    }));
  });
  if (p.tipo === 'punto' && !p.cascada && p.estado !== 'reparada' && p.ref_punto_gid != null) ofrecerSegundaFalla(p, h);
  const bc = $('#bCerrar', h);
  if (bc) bc.addEventListener('click', () => formCierre(p));
  const bed = $('#bEditar', h);
  if (bed) bed.addEventListener('click', () => editarFallaApp(p));
  const bcm = $('#bComentar', h);
  if (bcm) bcm.addEventListener('click', () => comentarFallaApp(p));
  const bn = $('#bNueva', h);
  if (bn) bn.addEventListener('click', ocupar(bn, () => reportarNuevaSobre(p)));
  const ba = $('#bAsignar', h);
  if (ba) ba.addEventListener('click', () => formAsignar(p));
  const bq = $('#bQuitarAsig', h);
  if (bq) bq.addEventListener('click', ocupar(bq, async () => {
    if (!confirm('¿Quitar la asignación de esta falla?')) return;
    const filas = await api(`/rest/v1/fallas?id=eq.${p.id}`, { method: 'PATCH', prefer: 'return=representation', body: { asignado_camion_id: null, asignado_por_id: null } });
    if (!filas || !filas.length) throw new Error('No tienes permiso para quitar la asignación.');
    cerrarHoja();
    toast('Asignación quitada', 'ok');
    cargarFallas();
  }));
  const bpa = $('#bPausar', h); if (bpa) bpa.addEventListener('click', ocupar(bpa, () => pausarFallaApp(p)));
  const bre = $('#bReanudar', h); if (bre) bre.addEventListener('click', ocupar(bre, () => reanudarFallaApp(p)));
  const be = $('#bEliminar', h);
  if (be) be.addEventListener('click', ocupar(be, () => eliminarFallaApp(p)));
  // Foto que se adjuntó al reportar la falla (en cualquier estado)
  select('fallas_foto_reporte', `falla_id=eq.${p.id}&select=ruta`).then(async (fs) => {
    const box = $('#fotoReporte'); if (!box || !document.body.contains(box) || !fs || !fs.length) return;
    const u = await urlFoto(fs[0].ruta).catch(() => null);
    if (!u || !document.body.contains(box)) return;
    const card = $('.info-card', h);   // la foto va dentro del cuadro amarillo de los datos
    if (card) { box.remove(); card.insertAdjacentHTML('beforeend', '<div id="fotoReporte" class="foto-en-card"></div>'); }
    const dest = $('#fotoReporte') || box;
    dest.innerHTML = `<h4>Foto del reporte</h4><div class="fotos"><button type="button" class="foto" aria-label="Ampliar foto"><img src="${esc(u)}" alt="Foto del reporte"></button></div>`;
    $('.foto', dest).addEventListener('click', () => abrirFotoGrande([u], 0, p.ot ? `OS${p.ot}_f` : null));
  }).catch(() => {});
  if (p.estado === 'reparada') {
    select('fallas_fotos', `falla_id=eq.${p.id}&anulada_en=is.null&select=ruta,archivada_en,respaldo&order=creado_en.asc`).then(async (fs) => {
      const box = $('#fotosFalla'); if (!box || !document.body.contains(box) || !fs || !fs.length) return;
      const vivas = fs.filter((f) => !f.archivada_en), arch = fs.filter((f) => f.archivada_en);
      const urls = await Promise.all(vivas.map((f) => urlFoto(f.ruta).catch(() => null)));
      if (!document.body.contains(box)) return;
      const ok = urls.filter(Boolean);
      box.innerHTML = `<h3>Fotografías</h3>${ok.length ? `<div class="fotos">${ok.map((u, i) => `<button type="button" class="foto" data-i="${i}" aria-label="Ampliar foto ${i + 1}"><img src="${esc(u)}" alt="Foto ${i + 1}"></button>`).join('')}</div><div class="hint">Toca una foto para verla en grande.</div>` : ''}${arch.length ? `<div class="hint">${arch.length} foto(s) archivada(s) en el respaldo ${esc(arch[0].respaldo || '')}.</div>` : ''}`;
      $$('.foto', box).forEach((b) => b.addEventListener('click', () => abrirFotoGrande(ok, +b.dataset.i, p.ot ? `OS${p.ot}_r` : null)));
    }).catch(() => {});
  }
  // Fotos de una reparación anulada (se conservan en el historial)
  if (comsFicha.some((r) => r.tipo === 'reparacion_anulada')) {
    select('fallas_fotos', `falla_id=eq.${p.id}&anulada_en=not.is.null&archivada_en=is.null&select=ruta&order=creado_en.asc`).then(async (fs) => {
      const box = $('.fotos-anul', h); if (!box || !fs || !fs.length) return;
      const ok = (await Promise.all(fs.map((f) => urlFoto(f.ruta).catch(() => null)))).filter(Boolean);
      if (!ok.length || !document.body.contains(box)) return;
      box.innerHTML = `<div class="fotos">${ok.map((u, i) => `<button type="button" class="foto" data-i="${i}" aria-label="Ampliar foto ${i + 1}"><img src="${esc(u)}" alt="Foto ${i + 1}"></button>`).join('')}</div>`;
      $$('.foto', box).forEach((b) => b.addEventListener('click', () => abrirFotoGrande(ok, +b.dataset.i, p.ot ? `OS${p.ot}_ra` : null)));
    }).catch(() => {});
  }
  // Falla en cascada: ofrecer ir a la falla del circuito
  if (p.cascada) {
    select('fallas', `id=eq.${p.id}&select=circuito_origen_id`).then((r) => {
      const padre = r && r[0] && r[0].circuito_origen_id;
      const f = padre && S.features.find((x) => x.properties.id === padre);
      const av = $('#avCascada');
      if (f && av && document.body.contains(av)) {
        av.insertAdjacentHTML('beforeend', '<div style="margin-top:8px"><button class="btn btn-secundario" id="bPadre" style="height:42px">Ver falla del circuito</button></div>');
        $('#bPadre').addEventListener('click', () => abrirFalla(f.properties, f.geometry));
      }
    }).catch(() => {});
  }
}

/* Editar / quitar una reparación: quien la registró, dentro de 30 minutos (el admin siempre). La base lo exige igual. */
async function ofrecerEdicionReparacion(p, h) {
  if (!tiene('reparacion_editar_propia') || p.cascada || p.estado !== 'reparada') return;
  let est;
  try { est = await rpc('reparacion_estado', { p_falla_id: p.id }); } catch (e) { return; }
  const acc = $('#accFalla', h);
  if (!est || !est.puede || !acc || !document.body.contains(acc)) return;
  const min = est.segundos == null ? '' : ` (quedan ${Math.max(1, Math.ceil(est.segundos / 60))} min)`;
  acc.insertAdjacentHTML('afterbegin', `<button id="bEditRep" class="btn btn-secundario">✏️ Editar o quitar la reparación${min}</button>`);
  $('#bEditRep', h).addEventListener('click', () => editarReparacionApp(p, est));
}
async function editarReparacionApp(p, est) {
  const nomCat = catFalla({ tipo: est.tipo, cascada: p.cascada, tipo_falla: est.tipo_falla, simb_poste: p.simb_poste });
  const cat = catalogoActivo(nomCat, est.tipo_falla);
  const bloq = !!est.bloqueada_por_otra_falla;
  let codigo = est.tipo_falla;
  const h = abrirHoja(`
    <h2>Editar reparación · OS ${esc(p.ot || '—')}</h2>
    <div class="hint">${esc(est.tipo_falla)}${est.segundos == null ? ' · sin límite de tiempo (admin)' : ''}</div>
    <h3>Trabajo realizado</h3>
    ${htmlCierres(est.tipo_falla)}
    <div class="hint">Lo marcado se agrega aquí abajo (puedes editarlo):</div>
    <textarea id="rDesc" class="campo"></textarea>
    <h3>Código de falla</h3>${htmlCodigos(cat, nomCat)}
    <textarea id="rOtro" class="campo" placeholder="Describe la falla (obligatorio si eliges OTRO)" ${codigo === 'OTRO' ? '' : 'hidden'}></textarea>
    <h3>Orden externa (opcional)</h3>${htmlOrdenExterna()}
    <h3>Fotografías</h3>
    <div id="rFotos" class="fotos"></div>
    <div class="fila-btns">
      <button type="button" id="rBtnCam" class="btn btn-secundario" aria-label="Tomar foto" title="Tomar foto">📷</button>
      <button type="button" id="rBtnGal" class="btn btn-secundario" aria-label="Elegir de la galería" title="Galería">🖼</button>
    </div>
    <input id="rInCam" type="file" accept="image/*" capture="environment" hidden>
    <input id="rInGal" type="file" accept="image/*" multiple hidden>
    <h3>Tu respuesta <small>(opcional, queda en el historial junto a la del camión)</small></h3>
    <textarea id="rRevision" class="campo" placeholder="Ej.: no se aprueba, falta fotografía del luminario"></textarea>
    <div class="acciones"><button id="rGuardar" class="btn btn-primario">Guardar cambios</button></div>
    <h3>Me equivoqué al cerrar</h3>
    ${bloq ? '<div class="hint">Ya hay otra falla activa en este punto o circuito: no se puede quitar la reparación.</div>' : `
    <div class="hint">Se quita la reparación y la falla vuelve a su estado anterior. La respuesta y las fotos del camión quedan en el historial.</div>
    <div class="acciones"><button id="rQuitar" class="btn btn-secundario" style="color:var(--rojo)">↩ Quitar reparación</button></div>
    <div class="hint">O déjala pendiente (motivo obligatorio):</div>
    <textarea id="rMotivo" class="campo" placeholder="Motivo por el que queda pendiente"></textarea>
    <div class="acciones"><button id="rPend" class="btn btn-secundario">Dejar pendiente</button></div>`}`);
  $('#rDesc', h).value = est.descripcion || '';
  $('#rOtro', h).value = est.descripcion_otro || '';
  const m = /^([SET])-(.*)$/.exec(est.orden_externa || '');
  if (m) { $('#fOeNum', h).dataset.p = m[1]; $('#fOeNum', h).value = m[2]; }
  // Los códigos de trabajo se marcan/desmarcan (como al registrar) y reflejan lo escrito en el cuadro
  const lineasRep = () => $('#rDesc', h).value.split('\n').map((x) => x.trim());
  const marcarCodigosRep = () => { const ls = lineasRep(); $$('.codigos .codigo[data-t]', h).forEach((b) => b.classList.toggle('sel', ls.includes(b.dataset.t))); };
  marcarCodigosRep();
  $$('.codigos .codigo[data-t]', h).forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.t, ta = $('#rDesc', h), ls = lineasRep();
    if (ls.includes(t)) ta.value = ta.value.split('\n').filter((x) => x.trim() !== t).join('\n');
    else ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + t;
    marcarCodigosRep();
  }));
  $('#rDesc', h).addEventListener('input', marcarCodigosRep);
  $$('.codigo[data-c]', h).forEach((b) => {
    if (b.dataset.c === codigo) b.classList.add('sel');
    b.addEventListener('click', () => { $$('.codigo[data-c]', h).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); codigo = b.dataset.c; $('#rOtro', h).hidden = codigo !== 'OTRO'; });
  });
  // Fotos: las ya subidas (✕ las quita en el servidor) y las nuevas por subir
  let existentes = []; const nuevas = [];
  const pintar = async () => {
    const c = $('#rFotos', h); if (!c) return;
    const urls = await Promise.all(existentes.map((f) => urlFoto(f.ruta).catch(() => null)));
    c.innerHTML = existentes.map((f, i) => `<div class="foto"><img src="${esc(urls[i] || '')}" alt="Foto"><button type="button" data-q="${esc(f.id)}" aria-label="Quitar foto">✕</button></div>`).join('')
      + nuevas.map((f, i) => `<div class="foto"><img src="${f.url}" alt="Foto nueva"><button type="button" data-n="${i}" aria-label="Quitar foto">✕</button></div>`).join('');
    $$('[data-q]', c).forEach((b) => b.addEventListener('click', async () => {
      try { await rpc('quitar_foto_reparacion', { p_foto_id: b.dataset.q }); existentes = existentes.filter((f) => f.id !== b.dataset.q); pintar(); }
      catch (e) { toast(e.message, 'error'); }
    }));
    $$('[data-n]', c).forEach((b) => b.addEventListener('click', () => { const f = nuevas.splice(+b.dataset.n, 1)[0]; URL.revokeObjectURL(f.url); pintar(); }));
    $('#rBtnCam', h).disabled = $('#rBtnGal', h).disabled = existentes.length + nuevas.length >= MAX_FOTOS;
  };
  try { existentes = (await select('fallas_fotos', `falla_id=eq.${p.id}&archivada_en=is.null&anulada_en=is.null&select=id,ruta&order=creado_en.asc`)) || []; } catch (e) { existentes = []; }
  pintar();
  const agregar = async (files) => {
    const libres = Math.max(0, MAX_FOTOS - existentes.length - nuevas.length);
    for (const f of Array.from(files || []).slice(0, libres)) {
      try { const blob = await comprimirFoto(f); nuevas.push({ blob, url: URL.createObjectURL(blob) }); } catch (e) { toast(e.message, 'error'); }
    }
    pintar();
  };
  $('#rBtnCam', h).addEventListener('click', () => $('#rInCam', h).click());
  $('#rBtnGal', h).addEventListener('click', () => $('#rInGal', h).click());
  ['rInCam', 'rInGal'].forEach((id) => $('#' + id, h).addEventListener('change', (e) => { agregar(e.target.files); e.target.value = ''; }));
  const fin = (msg) => { cerrarHoja(); toast(msg, 'ok'); cargarFallas(); };
  const gu = $('#rGuardar', h);
  gu.addEventListener('click', ocupar(gu, async () => {
    const d = $('#rDesc', h).value.trim();
    if (!d) { toast('La descripción de la reparación no puede estar vacía.', 'error'); return; }
    const o = $('#rOtro', h).value.trim();
    if (codigo === 'OTRO' && !o) { toast('Describe la falla.', 'error'); return; }
    const oe = leerOrdenExterna(h);
    if (oe.error) { toast(oe.error, 'error'); return; }
    const cambios = {};
    if (d !== (est.descripcion || '').trim()) cambios.descripcion = d;
    if (codigo !== est.tipo_falla) { cambios.tipo_falla = codigo; if (codigo !== 'OTRO') cambios.descripcion_otro = null; }
    if (codigo === 'OTRO' && o !== (est.descripcion_otro || '')) cambios.descripcion_otro = o;
    if ((oe.valor || null) !== (est.orden_externa || null)) cambios.orden_externa = oe.valor || null;
    for (let i = 0; i < nuevas.length; i++) { if (nuevas[i].subida) continue; gu.textContent = `Subiendo foto ${i + 1} de ${nuevas.length}…`; await subirFoto(p.id, nuevas[i].blob); nuevas[i].subida = true; }
    const rv = $('#rRevision', h).value.trim();
    if (rv) cambios.revision = rv;
    if (Object.keys(cambios).length) { gu.textContent = 'Guardando…'; await rpc('editar_reparacion', { p_falla_id: p.id, p_cambios: cambios }); }
    fin('Reparación actualizada');
  }));
  const q = $('#rQuitar', h);
  if (q) q.addEventListener('click', ocupar(q, async () => {
    if (!confirm('¿Quitar la reparación? La falla volverá a su estado anterior.')) return;
    await rpc('anular_reparacion', { p_falla_id: p.id, p_motivo_pendiente: null, p_nota: $('#rRevision', h).value.trim() || null });
    fin('Reparación quitada');
  }));
  const pe = $('#rPend', h);
  if (pe) pe.addEventListener('click', ocupar(pe, async () => {
    const mot = $('#rMotivo', h).value.trim();
    if (!mot) { toast('Escribe el motivo por el que queda pendiente.', 'error'); return; }
    await rpc('anular_reparacion', { p_falla_id: p.id, p_motivo_pendiente: mot });
    fin('La falla quedó pendiente');
  }));
}

async function formAsignar(p) {
  const h = abrirHoja(`
    <h2>Asignar a camión</h2>
    <div class="hint">${esc(p.tipo_falla)} · OS ${esc(p.ot || '—')} · ${esc(tipoLabel(p))}${p.tipo === 'linea' ? ' · se asignarán también sus puntos' : ''}</div>
    <h3>Camión</h3>
    <select id="aCam" class="campo"><option value="">Cargando camiones…</option></select>
    <h3>Comentario (opcional)</h3>
    <textarea id="aCom" class="campo" placeholder="Lo verá el camión."></textarea>
    <div class="acciones fija"><button id="aOk" class="btn btn-primario">Guardar asignación</button></div>`);
  const sel = $('#aCam', h), ok = $('#aOk', h);
  ok.disabled = true;
  try {
    const cams = await rpc('listar_camiones', {});
    if (!document.body.contains(sel)) return;
    sel.innerHTML = '<option value="">Sin asignar</option>' + (cams || []).map((c) => `<option value="${esc(c.id)}" ${c.id === p.asignado_camion_id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('');
    ok.disabled = false;
  } catch (e) { sel.innerHTML = '<option value="">No se pudo cargar</option>'; toast('No se pudo cargar la lista de camiones.', 'error'); return; }
  ok.addEventListener('click', ocupar(ok, async () => {
    const camionId = sel.value || null;
    const com = $('#aCom', h).value.trim();
    ok.textContent = 'Guardando…';
    const filas = await api(`/rest/v1/fallas?id=eq.${p.id}`, {
      method: 'PATCH', prefer: 'return=representation',
      body: { asignado_camion_id: camionId, asignado_por_id: camionId ? S.perfil.id : null },
    });
    if (!filas || !filas.length) throw new Error('No tienes permiso para asignar esta falla.');
    if (com) {
      await api('/rest/v1/fallas_comentarios', {
        method: 'POST',
        body: { falla_id: p.id, tipo: 'asignacion', comentario: com, autor_id: S.perfil.id, autor_nombre: S.perfil.nombre },
      }).catch(() => {});
    }
    cerrarHoja();
    toast(camionId ? 'Camión asignado' : 'Asignación quitada', 'ok');
    cargarFallas();
  }));
}

function formCierre(p, borr) {
  let sel = [];
  const exigeFoto = tiene('foto_obligatoria');
  const fotos = [];   // { blob, url, subida }
  if (borr) { sel = (borr.sel || []).slice(); (borr.fotos || []).forEach((b) => fotos.push({ blob: b, url: URL.createObjectURL(b), subida: false })); }
  const h = abrirHoja(`
    <h2>Registrar reparación</h2>
    <div class="hint">${esc(p.tipo_falla)} · OS ${esc(p.ot || '—')} · ${esc(tipoLabel(p))}${p.tipo === 'linea' ? ' · se cerrarán también sus ' + esc(p.puntos_afectados ?? '') + ' puntos' : ''}</div>
    <h3>Trabajo realizado</h3>
    ${htmlCierres(p.tipo_falla)}
    <h3>Información adicional</h3>
    <textarea id="cDesc" class="campo" placeholder="Ej: detalle de lo realizado. Obligatorio si dejas la falla pendiente."></textarea>
    <h3>Fotografías ${exigeFoto ? '<span class="req">obligatoria</span>' : '<span class="hint" style="font-weight:400;">(opcional)</span>'}</h3>
    <div class="hint">${exigeFoto ? 'Sube al menos 1 foto de la reparación' : 'Puedes subir fotos de la reparación'} (máximo ${MAX_FOTOS}). Se reducen solas para ocupar poco espacio.</div>
    <div id="cFotos" class="fotos"></div>
    <div class="fila-btns">
      <button type="button" id="cBtnCam" class="btn btn-secundario" aria-label="Tomar foto" title="Tomar foto">📷</button>
      <button type="button" id="cBtnGal" class="btn btn-secundario" aria-label="Elegir de la galería" title="Galería">🖼</button>
    </div>
    <input id="cInCam" type="file" accept="image/*" capture="environment" hidden>
    <input id="cInGal" type="file" accept="image/*" multiple hidden>
    <div class="acciones fija">
      <button id="cOk" class="btn btn-primario">Registrar reparación y cerrar falla</button>
      <button id="cPend" class="btn btn-ambar">Dejar pendiente</button>
    </div>`);
  $$('.codigo', h).forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.t, i = sel.indexOf(t);
    if (i >= 0) { sel.splice(i, 1); b.classList.remove('sel'); } else { sel.push(t); b.classList.add('sel'); }
  }));
  S.borradorId = p.id;
  const guardarBorrador = () => bdSet('cierre', { id: p.id, ts: Date.now(), sel: sel.slice(), desc: $('#cDesc', h).value, fotos: fotos.map((f) => f.blob) });
  if (borr) {
    $('#cDesc', h).value = borr.desc || '';
    $$('.codigo', h).forEach((b) => { if (sel.includes(b.dataset.t)) b.classList.add('sel'); });
  }
  $$('.codigo', h).forEach((b) => b.addEventListener('click', guardarBorrador));
  $('#cDesc', h).addEventListener('input', guardarBorrador);
  const texto = () => { const libre = $('#cDesc', h).value.trim(); return [...sel, ...(libre ? [libre] : [])].join('\n'); };
  const ok = $('#cOk', h), pend = $('#cPend', h);
  const pintarFotos = () => {
    const c = $('#cFotos', h); if (!c) return;
    c.innerHTML = fotos.map((f, i) => `<div class="foto"><img src="${f.url}" alt="Foto ${i + 1}" data-v="${i}"><button type="button" data-i="${i}" aria-label="Quitar foto">✕</button></div>`).join('');
    $$('img', c).forEach((im) => im.addEventListener('click', () => abrirFotoGrande(fotos.map((x) => x.url), +im.dataset.v)));
    $$('button', c).forEach((b) => b.addEventListener('click', () => { const f = fotos.splice(+b.dataset.i, 1)[0]; URL.revokeObjectURL(f.url); pintarFotos(); }));
    $('#cBtnCam', h).disabled = $('#cBtnGal', h).disabled = fotos.length >= MAX_FOTOS;
    if (S.borradorId === p.id) guardarBorrador();
  };
  {
    const agregar = async (files) => {
      const libres = MAX_FOTOS - fotos.length;
      const lista = Array.from(files || []).slice(0, libres);
      if (files && files.length > libres) toast(`Máximo ${MAX_FOTOS} fotos.`, 'error');
      for (const f of lista) {
        try { const blob = await comprimirFoto(f); fotos.push({ blob, url: URL.createObjectURL(blob), subida: false }); }
        catch (e) { toast(e.message, 'error'); }
      }
      pintarFotos();
    };
    $('#cBtnCam', h).addEventListener('click', async () => {
      guardarBorrador();
      const r = await abrirCamara();
      if (r === undefined) $('#cInCam', h).click();
      else if (r) agregar([r]);
    });
    $('#cBtnGal', h).addEventListener('click', () => $('#cInGal', h).click());
    ['cInCam', 'cInGal'].forEach((id) => $('#' + id, h).addEventListener('change', (e) => { agregar(e.target.files); e.target.value = ''; }));
    pintarFotos();
  }
  ok.addEventListener('click', ocupar(ok, async () => {
    const d = texto();
    if (!d) { toast('Elige el trabajo realizado o describe la reparación.', 'error'); return; }
    if (exigeFoto && !fotos.length) { toast('Esta reparación exige al menos una fotografía.', 'error'); return; }
    {
      const pend_ = fotos.filter((f) => !f.subida);
      for (let i = 0; i < pend_.length; i++) {
        ok.textContent = `Subiendo foto ${i + 1} de ${pend_.length}…`;
        await subirFoto(p.id, pend_[i].blob);
        pend_[i].subida = true;
      }
    }
    ok.textContent = 'Guardando…';
    const r = await rpc('registrar_reparacion', { p_falla_id: p.id, p_descripcion: d });
    cerrarHoja();
    toast(r && r.puntos_cerrados ? `Reparación registrada · ${r.puntos_cerrados} puntos cerrados` : 'Reparación registrada', 'ok');
    cargarFallas();
  }));
  pend.addEventListener('click', ocupar(pend, async () => {
    const libre = $('#cDesc', h).value.trim();
    const d = texto();
    if (!libre && !d) { toast('Escribe el motivo antes de dejarla pendiente.', 'error'); return; }
    pend.textContent = 'Guardando…';
    const filas = await api(`/rest/v1/fallas?id=eq.${p.id}`, {
      method: 'PATCH', prefer: 'return=representation',
      body: { estado: 'pendiente', pendiente_por: S.perfil.id, fecha_pendiente: new Date().toISOString(), motivo_pendiente: d },
    });
    if (!filas || !filas.length) throw new Error('No tienes permiso para dejar esta falla pendiente.');
    await api('/rest/v1/fallas_comentarios', {
      method: 'POST',
      body: { falla_id: p.id, tipo: 'pendiente', comentario: d, autor_id: S.perfil.id, autor_nombre: S.perfil.nombre },
    }).catch(() => {});
    cerrarHoja();
    toast('Falla dejada como pendiente', 'ok');
    cargarFallas();
  }));
}

/* ---------------------------- lista de fallas ---------------------------- */
function renderLista() {
  const q = S.busqueda.trim().toLowerCase();
  actualizarFiltrosOtrosUI();
  let items = S.verPausadas ? pausadasVisibles() : S.activas.filter((f) => !f.properties.cascada);
  if (!S.verPausadas) items = items.filter((f) => pasaFiltrosOtros(!!f.properties.masivo, f.properties.asignado_camion_id, f.properties.tipo_falla, f.properties.contrato_id || null, f.properties.mantenedor_id || null, undefined, S.corteFallas.has(f.properties.id)));
  const total = items.length;
  if (!S.verPausadas) items = items.filter((f) => !S.estadosOff[f.properties.estado]);
  actualizarFiltrosListaUI();
  if (q) {
    items = items.filter((f) => {
      const p = f.properties;
      return [p.ot, p.orden_externa, p.tipo_falla, descFalla(p), p.llave, p.nro_mun, p.nombre_creador].some((v) => String(v ?? '').toLowerCase().includes(q)) || textoCorte(p, q);
    });
  }
  // Al buscar (cualquier perfil), se suman las reparadas de los últimos 10 días que el perfil puede ver (sin búsqueda no aparecen)
  let nRep = 0;
  if (q) {
    cargarRepBusq();
    const idsMostradas = new Set(items.map((f) => f.properties.id));
    const rep = repBusq.features.filter((f) => {
      const p = f.properties;
      if (p.cascada || idsMostradas.has(p.id)) return false;
      if (asigActiva() !== 'todas') return false;
      if (!pasaTag(FO.sub, p.masivo, S.corteFallas.has(p.id))) return false;
      return [p.ot, p.orden_externa, p.tipo_falla, descFalla(p), p.llave, p.nro_mun, p.nombre_creador].some((v) => String(v ?? '').toLowerCase().includes(q)) || textoCorte(p, q);
    });
    nRep = rep.length;
    items = items.concat(rep);
  }
  items = items.map((f) => ({ f, d: S.pos ? distanciaM([S.pos.lat, S.pos.lng], f._c) : null }));
  // Todos los usuarios eligen el orden (por defecto cercanía; sin GPS cae a recientes).
  const orden = ordenLista();
  const porCerca = orden === 'cerca' && !!S.pos;
  if (porCerca) items.sort((a, b) => a.d - b.d);
  else if (orden === 'antiguas') items.sort((a, b) => (Date.parse(a.f.properties.fecha_falla) || 0) - (Date.parse(b.f.properties.fecha_falla) || 0) || String(a.f.properties.ot).localeCompare(String(b.f.properties.ot)));
  else items.sort((a, b) => (Date.parse(b.f.properties.fecha_falla) || 0) - (Date.parse(a.f.properties.fecha_falla) || 0) || String(b.f.properties.ot).localeCompare(String(a.f.properties.ot)));
  asegurarOrdenUI();
  $('#listaOrdenGrupo').hidden = false;
  $$('#listaOrden .fchip').forEach((c) => c.classList.toggle('on', c.dataset.orden === orden));
  $('#listaResumen').textContent = S.verPausadas ? `${items.length} fallas pausadas (solo las ves tú)` : `${items.length - nRep} de ${total} fallas activas${nRep ? ` + ${nRep} reparada${nRep > 1 ? 's' : ''} (últimos 10 días)` : ''} · ${porCerca ? 'ordenadas por cercanía' : (orden === 'antiguas' ? 'más antiguas primero' : (orden === 'cerca' ? 'más recientes primero (activa el GPS para ordenar por cercanía)' : 'más recientes primero'))}`;
  $('#listaItems').innerHTML = items.length ? items.map(({ f, d }, i) => {
    const p = f.properties;
    return `<button class="tarjeta est-${esc(claveColor(p))}" data-i="${i}">
      <div class="tarjeta-top"><b>${esc(p.tipo_falla)} · ${esc(descFalla(p))}</b>${d != null ? `<span class="dist">${esc(fmtDist(d))}</span>` : ''}</div>
      <div class="sub">OS ${esc(p.ot || '—')} · ${p.tipo === 'punto' ? 'Llave ' + esc(p.llave ?? '—') : esc(p.puntos_afectados ?? '') + ' puntos (circuito)'} · <span class="insignia ${esc(p.estado)}">${esc(ETIQUETA_ESTADO[p.estado] || p.estado)}</span></div>
      <div class="sub">${esc(p.nombre_creador || '—')} · ${esc(hace(p.fecha_falla))}${tagContrato(p.contrato_id)}${tagMantenedor(p.mantenedor_id)}${tagMasivo(p.masivo)}${tagDerivacion(p)}${tagCorte(p.id)}</div>
    </button>`;
  }).join('') : '<div class="vacio">No hay fallas activas con este filtro.</div>';
  $$('#listaItems .tarjeta').forEach((b) => b.addEventListener('click', () => {
    const { f } = items[Number(b.dataset.i)];
    cambiarVista('mapa');
    map.setView(f._c, Math.max(map.getZoom(), 20), { animate: false });
    abrirFalla(f.properties, f.geometry);
    verSobreFicha(f._c);
  }));
}
$$('#listaAsig .fchip').forEach((c) => c.addEventListener('click', () => fijarFiltroOtros('asig', c.dataset.asig)));
$$('#listaSub .fchip').forEach((c) => c.addEventListener('click', () => fijarFiltroOtros('sub', c.dataset.sub)));
$('#badgeSinAsignar').addEventListener('click', () => { FO.asig = 'todas'; FO.sub = 'todas'; FO.con = 'todos'; FO.mant = 'todos'; FO.cod.clear(); actualizarFiltrosOtrosUI(); dibujarFallas(); if (S.vista === 'lista') renderLista(); });
$('#listaBuscar').addEventListener('input', (e) => { S.busqueda = e.target.value; renderLista(); });
/* Panel de filtros (estado, sin asignar, masivo): afecta a la lista y al mapa */
function cuentaFiltrosLista() { return Object.values(S.estadosOff).filter(Boolean).length + cuentaFiltrosOtros(); }
function actualizarFiltrosListaUI() {
  const n = cuentaFiltrosLista(), num = $('#filtrosListaNum'), btn = $('#btnFiltrosLista');
  if (!num) return;
  num.textContent = n; num.hidden = n === 0; btn.classList.toggle('on', n > 0);
  $$('#listaChips .fchip').forEach((c) => c.classList.toggle('off', !!S.estadosOff[c.dataset.e]));
}
$('#btnFiltrosLista').addEventListener('click', () => {
  const p = $('#filtrosListaPanel'); p.hidden = !p.hidden; $('#btnFiltrosLista').setAttribute('aria-expanded', String(!p.hidden));
});
$$('#listaChips .fchip').forEach((b) => b.addEventListener('click', () => {
  S.estadosOff[b.dataset.e] = !S.estadosOff[b.dataset.e]; dibujarFallas(); renderLista();
}));
$('#chipPausadas').addEventListener('click', () => { S.verPausadas = !S.verPausadas; actualizarChipPausadas(); dibujarFallas(); renderLista(); });
$('#filtrosListaLimpiar').addEventListener('click', () => {
  S.estadosOff = {}; S.verPausadas = false; actualizarChipPausadas();
  FO.asig = 'todas'; FO.sub = 'todas'; FO.con = 'todos'; FO.mant = 'todos'; FO.cod.clear();
  actualizarFiltrosOtrosUI(); dibujarFallas(); renderLista();
});

function cambiarVista(v) {
  S.vista = v;
  if (v !== 'mapa' && CU.retorno) { CU.retorno = false; $('#cuVolverBtn').hidden = true; }
  $('#vistaMapa').hidden = v !== 'mapa';
  $('#vistaLista').hidden = v !== 'lista';
  $('#vistaInsp').hidden = v !== 'insp';
  $('#vistaCuaderno').hidden = v !== 'cuaderno';
  $('#vistaReq').hidden = v !== 'req';
  $$('.nav-btn[data-vista]').forEach((b) => b.classList.toggle('sel', b.dataset.vista === v));
  if (v === 'mapa' && map) { setTimeout(() => { map.invalidateSize(); cargarArea(); }, 50); }
  if (v === 'lista') renderLista();
  if (v === 'insp') cargarInspC3();
  if (v === 'req') abrirReq();
  $('#zoomAviso').hidden = v !== 'mapa' || (map && map.getZoom() >= ZOOM_DATOS);
}
$$('.nav-btn[data-vista]').forEach((b) => b.addEventListener('click', () => cambiarVista(b.dataset.vista)));

/* ------------------- Contratista3: inspecciones de todos los ITOs + asignación rápida ------------------- */
const hoyISO = () => new Date().toISOString().slice(0, 10);
async function cargarInspC3() {
  const cont = $('#inspC3Items');
  cont.innerHTML = '<div class="vacio">Cargando…</div>';
  try {
    const ini = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
    const filas = await rpc('inspecciones_listado', { p_inicio: ini, p_fin: hoyISO(), p_ito: null });
    $('#inspC3Resumen').textContent = `Inspecciones de los últimos 7 días (todos los ITOs). ${rol() === 'admin' ? '' : 'Las cifras consideran solo tu contrato.'}`;
    if (!filas || !filas.length) { cont.innerHTML = '<div class="vacio">No hay inspecciones en los últimos 7 días.</div>'; return; }
    cont.innerHTML = filas.map((i) => `<div class="tarjeta insp-c3" data-id="${esc(i.inspeccion_id)}">
      <div class="tarjeta-top"><b>${esc(i.ito_nombre)}</b><span class="dist">${esc(fmtFechaCorta(i.fecha))}</span></div>
      <div class="sub">${i.fallas ? `${i.fallas} falla${i.fallas > 1 ? 's' : ''} · ${i.puntos_afectados} punto${i.puntos_afectados === 1 ? '' : 's'} afectado${i.puntos_afectados === 1 ? '' : 's'}` : 'Sin fallas de tu contrato'}</div>
      <div class="sub">${[['reportada', i.reportadas], ['pendiente', i.pendientes], ['reiterada', i.reiteradas], ['reparada', i.reparadas]].filter((x) => x[1]).map((x) => `<span class="insignia ${x[0]}">${x[1]} ${ETIQUETA_ESTADO[x[0]] || x[0]}</span>`).join(' ')}</div>
      <div class="acciones" style="margin-top:8px;"><button class="btn btn-secundario" data-det="${esc(i.inspeccion_id)}">Ver detalle</button>${(i.fallas - i.reparadas) > 0 ? `<button class="btn btn-primario" data-asig="${esc(i.inspeccion_id)}">🚚 Asignar a camión</button>` : ''}</div>
    </div>`).join('');
    cont.querySelectorAll('[data-det]').forEach((b) => b.addEventListener('click', () => detalleInspC3(b.dataset.det)));
    cont.querySelectorAll('[data-asig]').forEach((b) => b.addEventListener('click', () => asignarInspC3(b.dataset.asig)));
  } catch (e) { cont.innerHTML = `<div class="vacio">No se pudo cargar: ${esc(e.message)}</div>`; }
}
async function detalleInspC3(id) {
  const h = abrirHoja('<div class="vacio">Cargando…</div>');
  try {
    const det = await rpc('inspeccion_detalle', { p_inspeccion: id });
    if (!det) { h.innerHTML = '<div class="vacio">No se encontró la inspección.</div>'; return; }
    const fs = det.fallas || [];
    h.innerHTML = `<h2>${esc(det.inspeccion.ito_nombre)} · ${esc(fmtFechaCorta(det.inspeccion.fecha))}</h2>
      <div class="hint">${fs.length} falla${fs.length === 1 ? '' : 's'} en total. Las de otros contratos se ven en gris.</div>
      ${fs.map((f) => `<div class="tarjeta est-${esc(claveColor({ estado: f.estado, fecha_falla_real: f.fecha_ingreso }))}"${f.mi_contrato ? ` data-fid="${esc(f.id)}"` : ''} style="margin-top:8px;${f.mi_contrato ? ' cursor:pointer;' : ' opacity:.45; filter:grayscale(1);'}">
        <div class="tarjeta-top"><b>${esc(f.tipo_falla)} · ${esc(descFalla(f))}</b></div>
        <div class="sub">OS ${esc(f.ot || '—')} · ${f.tipo === 'linea' ? 'Circuito ' + esc(f.circuito_id ?? '—') : 'Llave ' + esc(f.llave ?? '—')} · <span class="insignia ${esc(f.estado)}">${esc(ETIQUETA_ESTADO[f.estado] || f.estado)}</span></div>
        ${f.contrato_nombre ? `<div class="sub">${esc(f.contrato_nombre)}${f.asignado_camion ? ' · Asignada a ' + esc(f.asignado_camion) : ''}</div>` : ''}
        ${f.mi_contrato ? '<div class="sub" style="color:#1f7a52; font-weight:600;">Ver en el mapa ›</div>' : ''}
      </div>`).join('')}`;
    // Las fallas de mi contrato (las que no están en gris): al tocarlas se acerca el mapa y se abre la falla
    h.querySelectorAll('[data-fid]').forEach((t) => t.addEventListener('click', () => { cerrarHoja(); abrirFallaPorId(t.dataset.fid); }));
  } catch (e) { h.innerHTML = `<div class="vacio">Error: ${esc(e.message)}</div>`; }
}
async function asignarInspC3(id) {
  const h = abrirHoja('<div class="vacio">Cargando…</div>');
  try {
    const [det, camiones] = await Promise.all([rpc('inspeccion_detalle', { p_inspeccion: id }), rpc('listar_camiones_contrato', {})]);
    const propias = ((det && det.fallas) || []).filter((f) => f.mi_contrato && f.estado !== 'reparada');
    const sin = propias.filter((f) => !f.asignado_camion_id).length, ya = propias.length - sin;
    if (!propias.length) { h.innerHTML = '<div class="vacio">No hay fallas de tu contrato por asignar en esta inspección.</div>'; return; }
    if (!camiones || !camiones.length) { h.innerHTML = '<div class="vacio">No hay camiones asociados a tu contrato.</div>'; return; }
    h.innerHTML = `<h2>🚚 Asignar a camión</h2>
      <div class="hint">${esc(det.inspeccion.ito_nombre)} · ${esc(fmtFechaCorta(det.inspeccion.fecha))}<br>${propias.length} falla${propias.length === 1 ? '' : 's'} de tu contrato sin reparar: ${sin} sin asignar, ${ya} ya asignada${ya === 1 ? '' : 's'}.</div>
      <label class="hint" for="icCamion">Camión</label>
      <select id="icCamion" style="width:100%; padding:10px; margin-bottom:10px;">${camiones.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')}</select>
      ${ya ? `<div class="hint"><b>${ya} ya ${ya === 1 ? 'tiene' : 'tienen'} camión. ¿Volver a asignar?</b></div>
        <label style="display:flex; gap:6px; margin:6px 0;"><input type="radio" name="icModo" value="vacias" checked> No, solo las que están sin camión (${sin})</label>
        <label style="display:flex; gap:6px; margin:6px 0;"><input type="radio" name="icModo" value="todas"> Sí, reasignar todas (${propias.length})</label>` : ''}
      <div class="acciones"><button class="btn btn-primario" id="icOk">Asignar</button></div>`;
    $('#icOk').addEventListener('click', async () => {
      const btn = $('#icOk'); btn.disabled = true;
      const r = h.querySelector('input[name="icModo"]:checked');
      try {
        const n = await rpc('asignar_camion_inspeccion', { p_inspeccion: id, p_camion: $('#icCamion').value, p_sobrescribir: !!r && r.value === 'todas' });
        cerrarHoja(); toast(`${n} falla${n === 1 ? '' : 's'} asignada${n === 1 ? '' : 's'}`);
        if (typeof cargarArea === 'function') cargarArea();
      } catch (e) { btn.disabled = false; toast('No se pudo asignar: ' + e.message, 'error'); }
    });
  } catch (e) { h.innerHTML = `<div class="vacio">Error: ${esc(e.message)}</div>`; }
}
$('#navInspC3').addEventListener('click', () => cambiarVista('insp'));
$('#navCuad').addEventListener('click', () => abrirCuadrillas());
$('#navMas').addEventListener('click', () => $('#btnMenu').click());

/* ------------------------- notificaciones push ------------------------- */
const LS_PUSH_NO = 'fm_push_no_v1';
const pushSoportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64aBytes(b64) {
  const p = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
async function suscripcionActual() {
  if (!pushSoportado()) return null;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 3000))]);
  return reg ? reg.pushManager.getSubscription() : null;
}
async function registrarSuscripcion(sub) {
  const j = sub.toJSON();
  await rpc('registrar_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_user_agent: navigator.userAgent });
}
async function activarPush() {
  if (!pushSoportado()) throw new Error('Este navegador no permite notificaciones.');
  const permiso = await Notification.requestPermission();
  if (permiso !== 'granted') throw new Error('No diste permiso. Puedes activarlo en los ajustes del navegador (permisos del sitio).');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const clave = await rpc('clave_publica_push', {});
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(clave) });
  }
  await registrarSuscripcion(sub);
  try { localStorage.removeItem(LS_PUSH_NO); } catch (e) { /* */ }
}
async function desactivarPush() {
  const sub = await suscripcionActual();
  if (!sub) return;
  const ep = sub.endpoint;
  await rpc('quitar_push', { p_endpoint: ep }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}
// Al entrar: si ya hay permiso, se vuelve a registrar el teléfono para este usuario; si no, se ofrece activarlo una vez.
async function iniciarPush() {
  if (!pushSoportado() || !S.perfil) return;
  try {
    if (Notification.permission === 'granted') {
      let sub = await suscripcionActual();
      if (!sub) {
        // El permiso sigue dado pero el teléfono perdió la suscripción: se vuelve a crear sin molestar al usuario.
        const reg = await navigator.serviceWorker.ready;
        const clave = await rpc('clave_publica_push', {});
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(clave) });
      }
      await registrarSuscripcion(sub);
      return;
    }
    if (Notification.permission !== 'default') return;
    if (localStorage.getItem(LS_PUSH_NO)) return;
    setTimeout(() => {
      if (hojaAbierta || !S.perfil) return;
      const h = abrirHoja(`<h2>¿Activar avisos?</h2>
        <p class="hint" style="font-size:15px;margin-top:8px">Te avisaremos en este teléfono cuando corresponda a tu perfil (fallas nuevas, asignaciones o reparaciones), incluso con la app cerrada.</p>
        <div class="acciones"><button id="pOk" class="btn btn-primario">Activar avisos</button><button id="pNo" class="btn btn-secundario">Ahora no</button></div>`);
      $('#pOk', h).addEventListener('click', ocupar($('#pOk', h), async () => { await activarPush(); cerrarHoja(); toast('Avisos activados', 'ok'); }));
      $('#pNo', h).addEventListener('click', () => { try { localStorage.setItem(LS_PUSH_NO, '1'); } catch (e) { /* */ } cerrarHoja(); });
    }, 1500);
  } catch (e) { /* los avisos son opcionales */ }
}

/* ------------------------- gestión de usuarios (solo admin) ------------------------- */
// Pantalla completa con 3 pestañas (Usuarios · Contratos · Notificadores). Se edita en una hoja inferior.
const ROLES_LISTA = ['admin', 'ito', 'ito2', 'contratista', 'contratista2', 'contratista3', 'camion', 'observador'];
const ROL_ETQ = { admin: 'Admin', ito: 'ITO', ito2: 'ITO 2', contratista: 'Contratista', contratista2: 'Contratista 2', contratista3: 'Contratista 3', camion: 'Camión', observador: 'Observador' };
const ROL_CLASE = { admin: 'u-r-adm', ito: 'u-r-ito', ito2: 'u-r-ito', contratista: 'u-r-con', contratista2: 'u-r-con', contratista3: 'u-r-con', camion: 'u-r-cam', observador: 'u-r-obs' };
const ROLES_CON_NOTIF = ['admin', 'ito', 'ito2', 'contratista2', 'contratista3'];
const ROLES_CON_FOTO = ['contratista', 'contratista2', 'contratista3', 'camion'];
const ROLES_CON_CONTRATO = ['contratista', 'contratista2', 'contratista3', 'camion'];
const COLORES_AV = ['#2b6a55', '#c77a1a', '#6a5acd', '#1d4f91', '#a23b72', '#3a7d8c', '#8a5a2b'];
const colorAv = (s) => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORES_AV[h % COLORES_AV.length]; };
const FILTROS_USR = [
  ['todos', 'Todos', () => true],
  ['contratistas', 'Contratistas', (u) => u.rol === 'contratista' || u.rol === 'contratista2' || u.rol === 'contratista3'],
  ['camiones', 'Camiones', (u) => u.rol === 'camion'],
  ['ito', 'ITO', (u) => u.rol === 'ito' || u.rol === 'ito2'],
  ['otros', 'Otros', (u) => u.rol === 'admin' || u.rol === 'observador'],
];
const U = { tab: 'usuarios', perfiles: [], usuarios: [], rel: {}, relM: {}, contratos: [], notifs: [], conteo: null, q: '', filtro: 'todos' };
let usrHist = false, usrVolviendo = false;
const listaPerfiles = () => (U.perfiles.length ? U.perfiles : ROLES_LISTA.map((r) => ({ clave: r, nombre: ROL_ETQ[r], base_rol: r })));
const baseRolDe = (clave) => { const p = listaPerfiles().find((x) => x.clave === clave); return p ? p.base_rol : clave; };
const nombrePerfilU = (u) => { const p = U.perfiles.find((x) => x.clave === u.perfil); return p ? p.nombre : (ROL_ETQ[u.rol] || u.rol); };
const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const sinContratoU = (u) => ROLES_CON_CONTRATO.includes(u.rol) && u.rol !== 'camion' && !(U.rel[u.id] || []).length && !(U.relM[u.id] || []).length;   // los contratistas por mantenedor (Sinec, Clever) no llevan contrato
const msgNotif = (e) => {
  const m = String((e && e.message) || e);
  if (/duplicate key|notificadores_nombre_norm_uq/i.test(m)) return 'Ya existe un notificador con ese nombre. Si es la misma persona, usa «Fusionar».';
  if (/foreign key|fallas_notificador_id_fkey/i.test(m)) return 'No se puede eliminar: tiene fallas asociadas. Desactívalo o fusiónalo.';
  if (/notificadores_nombre_largo/i.test(m)) return 'El nombre debe tener entre 2 y 60 caracteres.';
  return m;
};
const msgContrato = (e) => (/duplicate|unique|contratos_nombre/i.test(e.message) ? 'Ya existe un contrato con ese nombre.' : e.message);

async function cargarUsuariosAdmin() {
  const [us, cs, rel, ns, pf, relM, conex, mants] = await Promise.all([
    select('usuarios', 'select=id,nombre,rol,perfil,email,notificador_externo_habilitado,foto_obligatoria,ver_cuadrillas,ver_ubicacion,puede_pasar_a_masivo,ver_cuaderno,req_crear,req_gestionar,req_ver,ver_recientes&order=nombre.asc').catch(() => select('usuarios', 'select=id,nombre,rol,perfil,email,notificador_externo_habilitado,foto_obligatoria,ver_cuadrillas,ver_ubicacion,puede_pasar_a_masivo&order=nombre.asc')).catch(() => select('usuarios', 'select=id,nombre,rol,email,notificador_externo_habilitado,foto_obligatoria,ver_cuadrillas,ver_ubicacion&order=nombre.asc')).catch(() => select('usuarios', 'select=id,nombre,rol,email,notificador_externo_habilitado,foto_obligatoria&order=nombre.asc')),
    select('contratos', 'select=id,nombre,activo,defecto_para&order=nombre.asc').catch(() => []),
    select('usuario_contratos', 'select=usuario_id,contrato_id').catch(() => []),
    // fallas(count) con cascada=false: solo las fallas propias (órdenes), sin las filas en cascada de cada punto afectado
    select('notificadores', 'select=id,nombre,validado,activo,usuario_id,fallas(count)&fallas.cascada=eq.false&order=nombre.asc')
      .catch(() => select('notificadores', 'select=id,nombre,validado,activo,usuario_id,fallas(count)&order=nombre.asc'))   // respaldo: si el filtro fallara, la lista sigue viéndose
      .catch(() => []),
    select('perfiles', 'select=clave,nombre,base_rol,sistema,orden&order=orden.asc').catch(() => []),
    select('usuario_mantenedores', 'select=usuario_id,mantenedor_id').catch(() => []),
    select('usuarios', 'select=id,ultima_conexion').catch(() => null),   // sin el SQL de última conexión: queda en «—»
    select('mantenedores', 'select=id,nombre,activo&order=nombre.asc').catch(() => null),   // sin la tabla: no se ofrece el acceso por mantenedor
  ]);
  U.perfiles = pf || [];
  U.relM = {};
  (relM || []).forEach((r) => { (U.relM[r.usuario_id] = U.relM[r.usuario_id] || []).push(r.mantenedor_id); });
  if (conex) { const cx = Object.fromEntries(conex.map((c) => [c.id, c.ultima_conexion || null])); us.forEach((x) => { x.ultima_conexion = cx[x.id] === undefined ? null : cx[x.id]; }); }
  U.mant = mants;
  U.usuarios = us; U.contratos = cs; U.rel = {};
  rel.forEach((r) => { (U.rel[r.usuario_id] = U.rel[r.usuario_id] || []).push(r.contrato_id); });
  U.notifs = ns.map((n) => ({ ...n, nFallas: (n.fallas && n.fallas[0] && n.fallas[0].count) || 0 }));
  U.notifs.sort((a, b) => (a.validado - b.validado) || a.nombre.localeCompare(b.nombre, 'es'));
}
async function cargarConteoContratos() {
  const m = {};
  for (let d = 0; d < 30000; d += 1000) {
    const f = await select('fallas', `select=contrato_id,estado&cascada=eq.false&order=id&limit=1000&offset=${d}`);
    f.forEach((x) => { const k = x.contrato_id || 'sin'; const c = m[k] || (m[k] = { t: 0, a: 0 }); c.t++; if (x.estado !== 'reparada') c.a++; });
    if (f.length < 1000) break;
  }
  U.conteo = m;
}

function abrirUsuarios(modo) {
  if (!(modo === 'perfiles' ? tiene('admin_perfiles') : modo === 'config' ? (tiene('admin_catalogos') || tiene('admin_contratos')) : tiene('admin_usuarios'))) return;
  if (hojaAbierta) cerrarHoja(true); else { try { history.pushState({ pant: 1 }, ''); } catch (e) { /* */ } }   // el menú ya dejó una entrada en el historial: la reutiliza esta pantalla
  usrHist = true;
  U.modo = modo === 'config' ? 'config' : modo === 'perfiles' ? 'perfiles' : 'usuarios';
  $('#uTitulo').textContent = U.modo === 'config' ? 'Configuración' : U.modo === 'perfiles' ? 'Perfiles y permisos' : 'Usuarios y permisos';
  U.tab = U.modo === 'config' ? 'contratos' : U.modo === 'perfiles' ? 'perfiles' : 'usuarios'; U.q = ''; U.filtro = 'todos'; U.conteo = null;
  $('#pantallaUsuarios').hidden = false;
  $('#uCuerpo').innerHTML = '<div class="u-vacio">Cargando…</div>';
  pintarTabsU();
  (U.modo === 'perfiles' ? Promise.resolve() : cargarUsuariosAdmin()).then(() => pintarU()).catch((e) => { $('#uCuerpo').innerHTML = `<div class="u-vacio">No se pudo cargar: ${esc(e.message)}</div>`; });
}
function cerrarUsuarios(desdePop) {
  if ($('#pantallaUsuarios').hidden) return;
  $('#pantallaUsuarios').hidden = true;
  if (!desdePop && usrHist) { usrVolviendo = true; try { history.back(); } catch (e) { usrVolviendo = false; } }
  usrHist = false;
}
window._usrPop = () => { if (usrVolviendo) { usrVolviendo = false; return; } if (!$('#pantallaUsuarios').hidden) cerrarUsuarios(true); };

/* ------------------ Compartir ubicación (solo camiones, solo con la app abierta) ------------------ */
const ubicActiva = () => true;   // los camiones comparten siempre mientras la app está abierta (el teléfono pide el permiso de GPS)
let ubicTimer = null, ubicUltimo = 0;
function enviarUbicacion() {
  if (!tiene('ubicacion_gps_compartir') || !ubicActiva() || document.visibilityState !== 'visible' || !navigator.geolocation) return;
  if (Date.now() - ubicUltimo < 45000) return;
  navigator.geolocation.getCurrentPosition((p) => {
    ubicUltimo = Date.now();
    rpc('reportar_ubicacion', { p_lat: p.coords.latitude, p_lng: p.coords.longitude, p_precision: p.coords.accuracy }).catch(() => {});
  }, () => {}, { enableHighAccuracy: true, maximumAge: 20000, timeout: 20000 });
}
function iniciarUbicacion() {
  if (ubicTimer) { clearInterval(ubicTimer); ubicTimer = null; }
  if (!tiene('ubicacion_gps_compartir') || !ubicActiva()) return;
  enviarUbicacion();
  ubicTimer = setInterval(enviarUbicacion, 60000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') enviarUbicacion(); });
/* ------------------------- Cuadrillas (admin o con permiso) -------------------------
   Misma lógica que la web: por turno, solo cuenta lo que cerró o dejó pendiente un camión. */
const CU_TURNOS = { '0': [0, 8], '1': [8, 16], '2': [16, 24], d: [0, 24] };
const CU_COL = { reparada: '#3a8a5c', pendiente: '#d98e2f', sin: '#c1443c' };
const CU = { datos: null, hist: false, volviendo: false, orden: 'nombre' };
// Las cuadrillas se agrupan por mantenedor (si el SQL sql/2026-10-rendimiento-mantenedores.sql está ejecutado) o, si no, por contrato
const cuModoM = () => Array.isArray(CU.datos && CU.datos.mantenedores) && CU.datos.mantenedores.length > 0;
const cuGrupos = () => (cuModoM() ? CU.datos.mantenedores : CU.datos.contratos) || [];
const cuActivasDe = (id) => { const m = cuModoM(), l = m ? CU.datos.activas_m : CU.datos.activas; return { hay: Array.isArray(l), acts: (l || []).filter((a) => !id || (m ? a.mantenedor_id : a.contrato_id) === id) }; };
const puedeCuadrillas = () => !!S.perfil && tiene('rendimiento_cuadrillas');
const puedeUbicacion = () => !!S.perfil && tiene('ubicacion_camiones');
function cuRango() {
  const [y, mo, d] = $('#cuFecha').value.split('-').map(Number);
  const [h0, h1] = CU_TURNOS[$('#cuTurno').value];
  return { desde: new Date(y, mo - 1, d, h0), hasta: new Date(y, mo - 1, d, h1) };
}
const cuHora = (iso) => (iso ? new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }) : '—');
function cuDur(ms) { if (ms == null) return '—'; const min = Math.round(ms / 60000); return min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`; }
// Atenciones del turno = reparadas + pendientes que dejó la cuadrilla. La píldora usa el mismo relleno que la barra.
function cuCalcular(todasFilas, desde, hasta) {
  // Los aportes son un extra al trabajo normal: no entran en atenciones, cumplimiento ni tiempos
  const aps = todasFilas.filter((r) => r.es_aporte && r.reparada_en && new Date(r.reparada_en) >= desde && new Date(r.reparada_en) < hasta);
  const filas = todasFilas.filter((r) => !r.es_aporte);
  const items = filas.map((r) => {
    const a = new Date(r.asignado_en), rep = r.reparada_en ? new Date(r.reparada_en) : null, fp = r.fecha_pendiente ? new Date(r.fecha_pendiente) : null;
    const repEnTurno = !!(rep && rep >= desde && rep < hasta), pendEnTurno = !!(fp && fp >= a && fp >= desde && fp < hasta);
    const inicioPend = a < desde && !!(fp && fp < desde);
    const reparada = repEnTurno && r.reparado_por_rol === 'camion';
    const porContr = (repEnTurno && r.reparado_por_rol !== 'camion') ? 'reparada' : ((!repEnTurno && pendEnTurno && r.pendiente_por_rol && r.pendiente_por_rol !== 'camion') ? 'pendiente' : null);
    const pendiente = !reparada && !repEnTurno && pendEnTurno && !porContr;
    return { ...r, a, rep, reparada, pendiente, porContr, resultado: reparada ? 'reparada' : (pendiente ? 'pendiente' : 'sin'), inicio: a < desde, inicioPend };
  });
  const reps = items.filter((i) => i.reparada).map((i) => i.rep.getTime()).sort((x, y) => x - y);
  const medio = reps.length > 1 ? (reps[reps.length - 1] - reps[0]) / (reps.length - 1) : null;
  const total = items.length, rep = items.filter((i) => i.reparada).length, pen = items.filter((i) => i.pendiente).length;
  return {
    items, total, inicio: items.filter((i) => i.inicio).length, inicioPend: items.filter((i) => i.inicioPend).length,
    reparadas: rep, pendientes: pen, sin: total - rep - pen,
    aportes: aps.length, aps,
    contrRep: items.filter((i) => i.porContr === 'reparada').length, contrPend: items.filter((i) => i.porContr === 'pendiente').length,
    cumplimiento: total ? Math.round(100 * rep / total) : null, medio,
  };
}
function abrirCuadrillas() {
  if (!puedeCuadrillas()) return;
  CU.retorno = false; $('#cuVolverBtn').hidden = true;
  if (hojaAbierta) cerrarHoja(true); else { try { history.pushState({ pant: 1 }, ''); } catch (e) { /* */ } }
  $('#cuMapa').hidden = !puedeUbicacion();
  CU.hist = true;
  $('#pantallaCuad').hidden = false;
  if (!$('#cuFecha').value) {
    $('#cuFecha').value = hoyChileStr();
    const h = Number(horaChileStr().slice(0, 2));
    $('#cuTurno').value = h < 8 ? '0' : (h < 16 ? '1' : '2');
  }
  cargarCuadrillas();
}
function cerrarCuadrillas(desdePop) {
  if ($('#pantallaCuad').hidden) return;
  $('#pantallaCuad').hidden = true;
  if (!desdePop && CU.hist) { CU.volviendo = true; try { history.back(); } catch (e) { CU.volviendo = false; } }
  CU.hist = false;
}
window._cuPop = () => { if (CU.volviendo) { CU.volviendo = false; return; } if (!$('#pantallaCuad').hidden) cerrarCuadrillas(true); };
function cuFechaTxt() {
  const v = $('#cuFecha').value, t = $('#cuFechaTxt'); if (!t) return;
  if (!v) { t.textContent = 'Fecha'; return; }
  const [y, m, d] = v.split('-').map(Number), dia = new Date(y, m - 1, d).toLocaleDateString('es-CL', { weekday: 'long' });
  t.textContent = dia.charAt(0).toUpperCase() + dia.slice(1) + ' ' + String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + y;
}
async function cargarCuadrillas() {
  cuFechaTxt();
  const cont = $('#cuCuerpo');
  if (!$('#cuFecha').value) return;
  cont.innerHTML = '<div class="u-vacio">Cargando…</div>';
  const { desde, hasta } = cuRango();
  const prm = { p_desde: desde.toISOString(), p_hasta: hasta.toISOString() };
  try {
    try { CU.datos = await rpc('rendimiento_cuadrillas_v2', prm); }
    catch (e2) {
      // Sin el SQL nuevo (sql/2026-10-rendimiento-contratos.sql) se usa la función anterior, sin contratos
      CU.datos = await rpc('rendimiento_cuadrillas', prm);
      CU.datos.contratos = []; CU.datos.activas = null;
      CU.datos.cuadrillas.forEach((c) => { c.contratos = []; });
    }
  } catch (e) { cont.innerHTML = `<div class="u-vacio">No se pudo cargar: ${esc(e.message)}</div>`; return; }
  try { CU.req = await rpc('cuadrilla_requerimientos', prm); } catch (e) { CU.req = []; }   // requerimientos asignados / ejecutados por cada cuadrilla
  const sel = $('#cuSel'), previo = sel.value;
  const opCuad = (c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`;
  const cts = cuGrupos(), pre = cuModoM() ? 'm' : 'c', clave = cuModoM() ? 'mantenedores' : 'contratos';
  const sinGrupo = CU.datos.cuadrillas.filter((c) => !(c[clave] || []).length);
  // Subgrupos por mantenedor (o contrato): "Todas las de <grupo>" + cada cuadrilla del grupo (un grupo vacío queda visible)
  sel.innerHTML = '<option value="">Todas</option>' + cts.map((ct) => `<optgroup label="${esc(ct.nombre)}"><option value="${pre}:${esc(ct.id)}">Todas las de ${esc(ct.nombre)}</option>${CU.datos.cuadrillas.filter((c) => (c[clave] || []).includes(ct.id)).map(opCuad).join('')}</optgroup>`).join('')
    + (cts.length ? (sinGrupo.length ? `<optgroup label="${pre === 'm' ? 'Sin mantenedor' : 'Sin contrato'}">${sinGrupo.map(opCuad).join('')}</optgroup>` : '') : CU.datos.cuadrillas.map(opCuad).join(''));
  if ([...sel.options].some((o) => o.value === previo)) sel.value = previo;
  pintarCuadrillas();
}
// Requerimientos de una cuadrilla: asignados (por atender) y ejecutados dentro del turno
function cuReqDe(id) {
  const rqs = (CU.req || []).filter((q) => q.camion_id === id);
  return {
    por: rqs.filter((q) => q.estado === 'asignado' && !q.ejecutado_en).sort((p, q) => new Date(p.asignado_en) - new Date(q.asignado_en)),
    eje: rqs.filter((q) => q.ejecutado_en).sort((p, q) => new Date(q.ejecutado_en) - new Date(p.ejecutado_en)),
  };
}
function cuAbrirReqs(id) {
  const { por, eje } = cuReqDe(id), cu = (CU.datos.cuadrillas.find((c) => c.id === id) || {}).nombre || 'Cuadrilla';
  const fila = (q, izq, etq, col) => `<button class="cu-fila" data-r="${esc(q.req_id)}"><b>${esc(izq)}</b> · ${esc(q.codigo)}${q.urgente ? ' · 🔴 URGENTE' : ''} · ${esc(q.tipo_label)}<div class="s">${esc(q.ubicacion || '—')}</div><div class="s" style="color:${col};font-weight:600">${etq}</div></button>`;
  const h = abrirHoja(`<div class="rq-wrap" style="--pri:#6d3fc8;"><button type="button" class="cu-rqbtn" data-mapa="1"><span>🗺 Requerimientos</span><small>Ver en el mapa ›</small></button><div class="s" style="margin:0 0 8px;color:var(--tinta-2)">${esc(cu)} · toca uno para verlo y gestionarlo</div>
    <div class="cu-sec" style="color:#6d3fc8">Asignados (${por.length})</div>${por.length ? por.map((q) => fila(q, 'Asignado ' + cuHora(q.asignado_en), '● Por atender', '#6d3fc8')).join('') : '<div class="s" style="margin:0 2px;color:var(--tinta-2)">No tiene requerimientos asignados.</div>'}
    <div class="cu-sec" style="color:#b88a14">Ejecutados en el turno (${eje.length})</div>${eje.length ? eje.map((q) => fila(q, cuHora(q.ejecutado_en), '✔ Ejecutado', '#b88a14')).join('') : '<div class="s" style="margin:0 2px;color:var(--tinta-2)">Aún no ha ejecutado ninguno.</div>'}</div>`);
  h.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => rqAbrirDetalle(b.dataset.r)));
  const bm = h.querySelector('[data-mapa]');
  if (bm) bm.addEventListener('click', () => {
    if (!por.length) { toast('Esta cuadrilla no tiene requerimientos asignados.', 'ok'); return; }
    RQM.solo = { ids: por.map((q) => q.req_id), nombre: cu };
    cerrarHoja(); cerrarCuadrillas(); detenerSeguir(); S.sinAutoSeguir = true; rqEntrarMapa();
  });
}
// Detalle de una tarjeta de la cuadrilla (reparadas, por atender, pendientes...): lista de fallas que se pueden abrir
// «Daniel Castillo Pérez» → «D. Castillo»
const cuNomCorto = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return p.length < 2 ? p[0] || '' : p[0][0].toUpperCase() + '. ' + (p.length > 2 && p[1].length <= 3 ? p[1] + ' ' + p[2] : p[1]); };
const cuNomFalla = (c) => { const x = [].concat(typeof CAT_PUNTO !== 'undefined' ? CAT_PUNTO : [], typeof CAT_MONOPOSTE !== 'undefined' ? CAT_MONOPOSTE : [], typeof CAT_CIRCUITO !== 'undefined' ? CAT_CIRCUITO : []).find((y) => y.c === c); return x ? x.d : ''; };
function cuAbrirDetalle(k) {
  const { c, r } = CU.ult || {}; if (!r) return;
  const hecha = (i) => i.reparada || i.pendiente, orden = (p, q) => (q.reparada ? q.rep : new Date(q.fecha_pendiente)) - (p.reparada ? p.rep : new Date(p.fecha_pendiente));
  const T = {
    inicio: ['Inició con', r.items.filter((i) => i.inicio)], total: ['Total del turno', r.items],
    atenciones: ['Atenciones', r.items.filter(hecha).sort(orden)], reparadas: ['Reparadas', r.items.filter((i) => i.reparada).sort(orden)],
    pendientes: ['Dejó pendientes', r.items.filter((i) => i.pendiente && !i.reparada).sort(orden)], sin: ['Sin atender', r.items.filter((i) => !hecha(i)).sort((p, q) => p.a - q.a)],
    aportes: ['Aportes', r.aps.slice().sort((p, q) => new Date(q.reparada_en) - new Date(p.reparada_en))],
  };
  const [titulo, lista] = T[k] || ['', []];
  const estOf = (i) => k === 'aportes' ? 'ap' : i.reparada ? 'rep' : i.pendiente ? 'pen' : 'sin';
  const COL = { sin: CU_COL.sin, pen: CU_COL.pendiente, rep: CU_COL.reparada, ap: '#6b4fa0' }, ETQ = { sin: 'Sin atender', pen: 'Pendiente', rep: '✔ Reparada', ap: '🛠 Aporte' }, SEC = { sin: 'Sin atender', pen: 'Pendientes', rep: 'Reparadas', ap: 'Aportes' };
  const espera = (i) => { const t = i.asignado_en ? Date.now() - new Date(i.asignado_en).getTime() : NaN; if (!(t > 0)) return ''; const m = Math.round(t / 60000); return '⏱ ' + (m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min'); };
  const fila = (i) => {
    const e = estOf(i), col = COL[e];
    const hora = k === 'aportes' ? cuHora(i.reparada_en) : hecha(i) ? cuHora(i.reparada ? i.reparada_en : i.fecha_pendiente) : '';
    const der = e === 'sin' ? espera(i) : hora;
    const asig = k === 'aportes' ? ('Maestro: ' + (i.maestro || '—')) : hecha(i) ? '' : (i.inicio ? (i.inicioPend ? 'Antes del turno (ya pendiente)' : 'Antes del turno') : 'Asignada ' + cuHora(i.asignado_en));
    return `<button class="cu-tj" style="--c:${col}" data-f="${esc(i.falla_id)}"><div class="r1"><b>${esc(i.tipo_falla || 'Falla')}${cuNomFalla(i.tipo_falla) ? ' · ' + esc(cuNomFalla(i.tipo_falla)) : ''}</b><span${e === 'sin' ? ' class="esp"' : ''}>${esc(der)}</span></div><div class="r2"><span class="os">OS ${esc(i.ot || '—')}</span>📍 ${esc(i.direccion || '—')}</div>${i.descripcion ? `<div class="r4">${esc(i.descripcion)}</div>` : ''}<div class="r3"><span class="tag">${ETQ[e]}</span>${asig ? `<span class="tag g">${esc(asig)}</span>` : ''}${i.urgente ? '<span class="tag" style="--c:#c1443c">🔴 Urgente</span>' : ''}${i.enviado_por ? `<span class="tag env">👤 ${esc(cuNomCorto(i.enviado_por))}</span>` : ''}</div></button>`;
  };
  // Filtros rápidos (cambian de categoría sin volver a la cuadrilla) y secciones por estado
  const chips = [['total', 'Todas', r.items.length], ['sin', 'Sin atender', r.items.filter((i) => !hecha(i)).length], ['pendientes', 'Pendientes', r.items.filter((i) => i.pendiente && !i.reparada).length], ['reparadas', 'Reparadas', r.items.filter((i) => i.reparada).length]];
  const chipsH = `<div class="cu-chips">${chips.map(([kk, l, n]) => `<button type="button" class="${kk === k ? 'on' : ''}" data-ch="${kk}">${l} ${n}</button>`).join('')}</div>`;
  let cuerpo = '';
  if (!lista.length) cuerpo = '<div class="s" style="margin:0 2px;color:var(--tinta-2)">No hay fallas en esta categoría.</div>';
  else if (k === 'aportes') cuerpo = lista.map(fila).join('');
  else ['sin', 'pen', 'rep'].forEach((e) => { const g = lista.filter((i) => estOf(i) === e); if (g.length) cuerpo += `<div class="cu-secx" style="--c:${COL[e]}"><i></i>${SEC[e]} · ${g.length}</div>` + g.map(fila).join(''); });
  const h = abrirHoja(`<div class="rq-wrap"><h2 style="margin:0 0 2px">${esc(titulo)} (${lista.length})</h2><div class="s" style="margin:0 0 6px;color:var(--tinta-2)">${esc(c.nombre)} · toca una falla para abrirla</div>${k === 'aportes' ? '' : chipsH}${cuerpo}</div>`);
  h.querySelectorAll('[data-ch]').forEach((b) => b.addEventListener('click', () => { const kk = b.dataset.ch; CU.lista = null; cuAbrirDetalle(kk === 'sin' ? 'sin' : kk); }));
  h.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { CU.lista = k; abrirFallaPorId(b.dataset.f, true); }));   // la ficha reemplaza la lista; al cerrarla se vuelve a ella
}
const cuBarra = (r, p, s) => { const t = r + p + s || 1; return `<div class="cu-sbar"><i style="width:${100 * r / t}%;background:${CU_COL.reparada}"></i><i style="width:${100 * p / t}%;background:${CU_COL.pendiente}"></i><i style="width:${100 * s / t}%;background:${CU_COL.sin}"></i></div>`; };
const cuLeyenda = (r, p, s, largo, k) => { const it = (n, c, l, kk) => `<${k ? 'button type="button" data-k="' + kk + '"' : 'span'} style="--c:${c}"><b>${n}</b>${largo ? ' ' + l : ''}</${k ? 'button' : 'span'}>`; return `<div class="cu-lgd">${it(r, CU_COL.reparada, 'reparadas', 'reparadas')}${it(p, CU_COL.pendiente, 'pendientes', 'pendientes')}${it(s, CU_COL.sin, 'sin atender', 'sin')}</div>`; };
function pintarCuadrillas() {
  if (!CU.datos) return;
  const cont = $('#cuCuerpo'), { desde, hasta } = cuRango(), selId = $('#cuSel').value;
  const ctSel = /^[cm]:/.test(selId) ? selId.slice(2) : null, modoM = cuModoM();
  const ctNombre = ctSel ? ((cuGrupos().find((x) => x.id === ctSel)) || {}).nombre : null;
  // Las filas se agrupan una vez por cuadrilla; en la vista de una sola cuadrilla solo se calcula esa
  const filasPor = new Map(); CU.datos.filas.forEach((f) => { const a = filasPor.get(f.camion_id); if (a) a.push(f); else filasPor.set(f.camion_id, [f]); });
  const soloUna = selId && !ctSel;
  const todasLas = CU.datos.cuadrillas.filter((c) => !soloUna || c.id === selId).map((c) => ({ c, r: cuCalcular((filasPor.get(c.id) || []).filter((f) => !(modoM && ctSel && f.mantenedor_id !== ctSel)), desde, hasta) }));
  const todas = ctSel ? todasLas.filter((x) => ((modoM ? x.c.mantenedores : x.c.contratos) || []).includes(ctSel)) : todasLas;
  const kpi = (l, v, col, sub) => `<div class="cu-kpi" style="border-top-color:${col}"><div class="l">${l}</div><div class="v">${v}</div>${sub ? `<div class="l" style="font-size:10.5px">${sub}</div>` : ''}</div>`;
  let html = '';
  if (!selId || ctSel) {
    const apItems = todas.flatMap((x) => x.r.aps.map((i) => ({ ...i, cuad: x.c.nombre })));
    const G = todas.reduce((g, x) => ({ t: g.t + x.r.total, r: g.r + x.r.reparadas, c: g.c + x.r.contrRep + x.r.contrPend }), { t: 0, r: 0, c: 0 });
    // Fallas activas del contrato (o de todos): abiertas al inicio del turno + ingresadas durante el turno
    const { hay: hayAct, acts } = cuActivasDe(ctSel);
    const aIni = acts.reduce((n, a) => n + a.inicio, 0), aIng = acts.reduce((n, a) => n + a.ingresadas, 0), aTot = aIni + aIng;
    if (cuGrupos().length) html += `<div class="cu-sec" style="margin-top:0">${ctNombre ? (modoM ? 'Mantenedor: ' : 'Contrato: ') + esc(ctNombre) : (modoM ? 'Todos los mantenedores' : 'Todos los contratos')}</div>`;
    // Resumen del turno: tarjeta grande con el total, la barra (reparadas / pendientes / sin atender) y cuántas ingresaron en el turno
    const S = todas.reduce((g, x) => ({ t: g.t + x.r.total, r: g.r + x.r.reparadas, p: g.p + x.r.pendientes, s: g.s + x.r.sin, i: g.i + x.r.items.filter((y) => !y.inicio).length }), { t: 0, r: 0, p: 0, s: 0, i: 0 });
    const meds = todas.map((x) => x.r.medio).filter((m) => m != null), medG = meds.length ? meds.reduce((a, b) => a + b, 0) / meds.length : null;
    const idsT = todas.map((x) => x.c.id), rqT = (CU.req || []).filter((q) => idsT.includes(q.camion_id));
    const rqA = rqT.filter((q) => q.estado === 'asignado' && !q.ejecutado_en).length, rqE = rqT.filter((q) => q.ejecutado_en).length;
    html += `<div class="cu-big"><div class="l">Fallas totales del turno</div><div class="v">${S.t}<small>${S.i} ${S.i === 1 ? 'ingresó' : 'ingresaron'} en este turno</small></div>${cuBarra(S.r, S.p, S.s)}${cuLeyenda(S.r, S.p, S.s, true)}
      ${hayAct ? `<div class="cu-nota">Fallas activas: <b>${aTot}</b> · ${aIni} al inicio del turno · ${aIng} ingresadas en el turno</div>` : ''}${G.c ? `<div class="cu-nota">🔧 ${G.c} atendida${G.c > 1 ? 's' : ''} por contratista</div>` : ''}</div>
      <div class="cu-mini"><div class="cu-kpi" style="border-top-color:#6b4fa0"><div class="l">Aportes</div><div class="v">${apItems.length}</div></div><div class="cu-kpi" style="border-top-color:#2563a8"><div class="l">Tiempo medio</div><div class="v">${cuDur(medG)}</div></div><div class="cu-kpi" style="border-top-color:#7a5ca8"><div class="l">Cumplimiento</div><div class="v">${S.t ? Math.round(100 * S.r / S.t) + '%' : '—'}</div></div></div>
      <div class="cu-sec" style="color:#6d3fc8">Requerimientos</div><div class="cu-kpis"><div class="cu-kpi" style="border-top-color:#6d3fc8"><div class="l">Asignados</div><div class="v">${rqA}</div></div><div class="cu-kpi" style="border-top-color:#d9aa2b"><div class="l">Ejecutados</div><div class="v">${rqE}</div></div></div>`;
    if (!todas.length) html += `<div class="u-vacio">Este ${modoM ? 'mantenedor' : 'contrato'} aún no tiene cuadrillas.</div>`;
    const nom = (x, y) => x.c.nombre.localeCompare(y.c.nombre, 'es', { numeric: true });
    const atraso = (x) => (x.r.total ? x.r.cumplimiento : 999);   // sin trabajos al final
    const lista = [...todas].sort(CU.orden === 'atraso' ? (x, y) => atraso(x) - atraso(y) || y.r.sin - x.r.sin || nom(x, y) : nom);
    html += `<div class="cu-sec" style="display:flex;align-items:center">Cuadrillas<button type="button" class="cu-ord" id="cuOrd">Orden: ${CU.orden === 'atraso' ? 'más atrasadas' : 'nombre'} ⇅</button></div><div class="cu-cgrid">` + (lista.map(({ c, r }) => {
      if (!r.total) return `<button class="cu-cb vac" data-c="${esc(c.id)}"><h4>${esc(c.nombre)}</h4><div class="tt">Sin trabajos</div>${r.aportes ? `<div class="ing">🛠 ${r.aportes} aporte${r.aportes > 1 ? 's' : ''}</div>` : ''}</button>`;
      const est = r.cumplimiento < 50 ? ['Atrasada', '#c1443c'] : r.cumplimiento < 80 ? ['Atención', '#d98e2f'] : ['Al día', '#3a8a5c'];
      const rd = cuReqDe(c.id), nIng = r.items.filter((y) => !y.inicio).length;
      return `<button class="cu-cb" data-c="${esc(c.id)}"><h4><span>${esc(c.nombre)}</span><i style="background:${est[1]}">${est[0]}</i></h4><div class="tt"><b>${r.total}</b> fallas · ${r.cumplimiento}%</div>${cuBarra(r.reparadas, r.pendientes, r.sin)}${cuLeyenda(r.reparadas, r.pendientes, r.sin)}<div class="ing"><b>${nIng}</b> ${nIng === 1 ? 'ingresó' : 'ingresaron'} en el turno</div><div class="rq">📋 ${rd.por.length} req.${rd.por.some((q) => q.urgente) ? ' 🔴' : ''}</div></button>`;
    }).join('') || '<div class="u-vacio">No hay cuadrillas.</div>') + '</div>';
    if (apItems.length) {
      const pm = {};
      apItems.forEach((i) => { const k = i.maestro || 'Sin maestro'; const m = pm[k] || (pm[k] = { n: 0, c: {} }); m.n++; m.c[i.cuad] = (m.c[i.cuad] || 0) + 1; });
      html += `<div class="cu-sec" style="color:#6b4fa0">Aportes por maestro (${apItems.length})</div>` + Object.entries(pm).sort((p, q) => q[1].n - p[1].n).map(([n, m]) =>
        `<div class="cu-fila" style="cursor:default"><b>${esc(n)}</b> · ${m.n} aporte${m.n > 1 ? 's' : ''}<div class="s">${Object.entries(m.c).map(([c, k]) => esc(c) + ' (' + k + ')').join(' · ')}</div></div>`).join('');
    }
  } else {
    const x = todasLas.find((y) => y.c.id === selId); if (!x) { cont.innerHTML = ''; return; }
    const { c, r } = x;
    CU.ult = { c, r };
    // Cada tarjeta con detalle se toca para ver sus fallas (el detalle ya no se apila debajo)
    const kt = (k, l, v, col) => kpi(l, v, col).replace('<div class="cu-kpi"', `<div class="cu-kpi cu-tap" data-k="${k}"`).replace(/<\/div>$/, '<span class="cu-chev">›</span></div>');
    const rd = cuReqDe(selId);
    const rqCard = (l, v, col) => `<div class="cu-kpi cu-tap" data-rq="1" style="border-top-color:${col}"><div class="l">${l}</div><div class="v">${v}</div><span class="cu-chev">›</span></div>`;
    const est = !r.total ? ['Sin trabajos', '#8a9892'] : r.cumplimiento < 50 ? ['Atrasada', '#c1443c'] : r.cumplimiento < 80 ? ['Atención', '#d98e2f'] : ['Al día', '#3a8a5c'];
    const nIng = r.items.filter((y) => !y.inicio).length, urg = rd.por.filter((q) => q.urgente).length;
    html += `<div class="cu-ttl">${esc(c.nombre)}<span style="color:${est[1]}">${est[0]}${urg ? ' · 🔴 ' + urg + ' urgente' + (urg > 1 ? 's' : '') : ''}</span></div>
      <div class="cu-big"><button type="button" class="cu-bigb" data-k="total"><span class="l">Fallas totales del turno ›</span><span class="v">${r.total}<small>${nIng} ${nIng === 1 ? 'ingresó' : 'ingresaron'} en este turno · inició con ${r.inicio}</small></span></button>${cuBarra(r.reparadas, r.pendientes, r.sin)}${cuLeyenda(r.reparadas, r.pendientes, r.sin, true, true)}</div>
      <div class="cu-mini">${kt('aportes', 'Aportes', r.aportes || 0, '#6b4fa0')}${kpi('Tiempo medio', cuDur(r.medio), '#2563a8')}${kpi('Cumplimiento', r.cumplimiento == null ? '—' : r.cumplimiento + '%', '#7a5ca8')}</div>
      <div class="cu-sec cu-rqh" style="color:#6d3fc8">Requerimientos</div><div class="cu-kpis">${rqCard('Requerimientos asignados', rd.por.length, '#6d3fc8')}${rqCard('Requerimientos ejecutados', rd.eje.length, '#d9aa2b')}</div>`;
    if (!r.total && !r.aportes) html += '<div class="u-vacio">Esta cuadrilla no tuvo fallas en este turno.</div>';
  }
  cont.innerHTML = html;
  const ob = $('#cuOrd'); if (ob) ob.addEventListener('click', () => { const h = abrirHoja(`<div class="rq-wrap"><h2 style="margin:0 0 8px">Ordenar cuadrillas</h2><button class="cu-fila" data-o="nombre">${CU.orden !== 'atraso' ? '✔ ' : ''}Por nombre</button><button class="cu-fila" data-o="atraso">${CU.orden === 'atraso' ? '✔ ' : ''}Más atrasadas primero</button></div>`); h.querySelectorAll('[data-o]').forEach((b) => b.addEventListener('click', () => { CU.orden = b.dataset.o; cerrarHoja(); pintarCuadrillas(); })); });
  cont.querySelectorAll('[data-rq]').forEach((b) => b.addEventListener('click', () => cuAbrirReqs(selId)));
  cont.querySelectorAll('[data-k]').forEach((b) => b.addEventListener('click', () => cuAbrirDetalle(b.dataset.k)));
  cont.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { $('#cuSel').value = b.dataset.c; pintarCuadrillas(); cont.scrollTop = 0; }));
  cont.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { CU.lista = null; abrirFallaPorId(b.dataset.f, true); }));   // se abre encima: al cerrarla sigues en la misma cuadrilla
}
/* Camiones en el mapa (admin o con permiso de Cuadrillas): se actualizan solos cada minuto */
const CAM = { capa: null, timer: null };
async function cargarCamionesMapa(encuadrar) {
  try {
    const filas = await rpc('ubicaciones_camiones', {});
    if (!CAM.capa) return;
    CAM.capa.clearLayers();
    const pts = [];
    (filas || []).forEach((u) => {
      const min = Math.max(0, Math.round((Date.now() - new Date(u.actualizado_en).getTime()) / 60000));
      const viejo = min > 15, col = viejo ? '#9aa5b1' : '#1f4d3d';
      const icono = L.divIcon({ className: '', iconSize: [0, 0], html: `<div style="transform:translate(-50%,-100%);text-align:center"><div style="background:${col};color:#fff;font-weight:700;font-size:12px;border-radius:12px;padding:3px 9px;white-space:nowrap;border:2px solid #fff;box-shadow:0 1px 4px #0006">🚚 ${esc(u.nombre)}</div><div style="width:0;height:0;margin:0 auto;border-left:6px solid transparent;border-right:6px solid transparent;border-top:8px solid ${col}"></div></div>` });
      L.marker([u.lat, u.lng], { icon: icono, zIndexOffset: 1000 }).bindTooltip(`${u.nombre} · hace ${min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min'}`).addTo(CAM.capa);
      pts.push([u.lat, u.lng]);
    });
    $('#badgeCamiones').textContent = `Camiones (${pts.length}) ✕`;
    if (encuadrar) { if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 16 }); else toast('Ningún camión comparte su ubicación ahora', 'error'); }
  } catch (e) { if (encuadrar) toast('No se pudo cargar: ' + e.message, 'error'); }
}
function mostrarCamionesMapa() {
  cerrarCuadrillas();
  cambiarVista('mapa');
  if (!CAM.capa) CAM.capa = L.layerGroup().addTo(map);
  $('#badgeCamiones').hidden = false;
  cargarCamionesMapa(true);
  clearInterval(CAM.timer);
  CAM.timer = setInterval(() => cargarCamionesMapa(false), 60000);
}
function ocultarCamionesMapa() {
  clearInterval(CAM.timer); CAM.timer = null;
  if (CAM.capa) { map.removeLayer(CAM.capa); CAM.capa = null; }
  $('#badgeCamiones').hidden = true;
}
document.addEventListener('DOMContentLoaded', () => {
  $('#cuMapa').addEventListener('click', mostrarCamionesMapa);
  $('#badgeCamiones').addEventListener('click', ocultarCamionesMapa);
  $('#cuAtras').addEventListener('click', () => { if ($('#cuSel').value) { $('#cuSel').value = ''; pintarCuadrillas(); } else cerrarCuadrillas(); });
  ['#cuFecha', '#cuTurno'].forEach((s) => $(s).addEventListener('change', cargarCuadrillas));
  $('#cuFecha').addEventListener('click', (e) => { try { e.target.showPicker(); } catch (er) { /* el navegador lo abre solo */ } });
  $('#cuSel').addEventListener('change', pintarCuadrillas);
});


function pintarTabsU() {
  const pend = U.notifs.filter((n) => !n.validado).length;
  const tabs = U.modo === 'config' ? [['contratos', 'Contratos'], ['notificadores', 'Notificadores'], ['ajustes', 'Enel y ajustes']] : U.modo === 'perfiles' ? [['perfiles', 'Perfiles']] : tiene('maestros') ? [['usuarios', 'Usuarios'], ['maestros', 'Maestros']] : [['usuarios', 'Usuarios']];
  $('#uTabs').hidden = tabs.length < 2;
  $('#uTabs').innerHTML = tabs
    .map(([k, t]) => `<button type="button" data-tab="${k}" class="${U.tab === k ? 'on' : ''}">${t}${k === 'notificadores' && pend ? `<b>${pend}</b>` : ''}</button>`).join('');
}
function pintarU() {
  pintarTabsU();
  if (U.tab === 'perfiles') pintarPerfilesU();
  else if (U.tab === 'usuarios') pintarListaU();
  else if (U.tab === 'contratos') pintarContratosU();
  else if (U.tab === 'ajustes') pintarAjustesU();
  else if (U.tab === 'maestros') { $('#uCuerpo').innerHTML = '<div class="u-vacio">Cargando…</div>'; montarMaestros($('#uCuerpo')); }
  else pintarNotifsU();
}


/* --- Ajustes: interruptor del suministro eléctrico (Enel) --- */
const horaU = (iso) => { try { return new Date(iso).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { return '—'; } };
async function pintarAjustesU() {
  const cuerpo = $('#uCuerpo');
  cuerpo.innerHTML = '<div class="u-vacio">Cargando…</div>';
  let est;
  try { est = await rpc('suministro_estado', {}); }
  catch (e) { if (U.tab === 'ajustes') cuerpo.innerHTML = '<div class="u-nota">⚡ Suministro eléctrico (Enel): no disponible. Falta ejecutar sql/2026-10-suministro-interruptor.sql en Supabase.</div>'; return; }
  if (U.tab !== 'ajustes') return;
  const verDist = suminVer || (suminPuedeAvisos() && suminAvisosVer);
  cuerpo.innerHTML = `<div class="u-card-s"><h4>🗺️ En mi mapa</h4>
      <button type="button" class="u-tog ${verDist ? 'on' : ''}" data-a="sumver"><span class="u-tx"><b>Fallas de distribución (Enel)</b><span>${verDist ? 'Visibles: transformadores y avisos' : 'Ocultas en este teléfono'}</span></span><span class="u-sw ${verDist ? 'on' : ''}"></span></button>
      <div class="u-nota" style="margin:6px 0 0">Solo afecta a este teléfono. No apaga la lectura de Enel para los demás.</div></div>
    <div class="u-nota">Muestra el indicador y los transformadores sin suministro en el mapa, para todos los usuarios. Apagado: no se consulta a Enel y el indicador se oculta para todos.</div>
    <div class="u-card-s"><h4>⚡ Suministro eléctrico (Enel)</h4>
      <button type="button" class="u-tog ${est.activo ? 'on' : ''}" data-a="sumtog"><span class="u-tx"><b>Lectura de datos de Enel</b><span>${est.activo ? 'Activo' : 'Apagado'}</span></span><span class="u-sw ${est.activo ? 'on' : ''}"></span></button>
      <div class="u-kv"><span>Última lectura</span><b>${est.ultima_lectura ? esc(horaU(est.ultima_lectura)) : '—'}</b></div>
      <button type="button" class="u-btn" data-a="sumact">↻ Actualizar datos ahora</button>
      <div class="u-kv"><span>Se consulta cada</span><b>${esc(est.cada_min)} min</b></div>
      <div class="u-kv"><span>Transformadores en La Florida</span><b>${esc(est.trafos)}</b></div>
      <div class="u-kv"><span>Avisos de clientes en La Florida</span><b>${esc(est.avisos ?? 0)}</b></div>
      <div class="u-kv"><span>Último error</span><b>${est.error ? esc(est.error) : 'Ninguno'}</b></div></div>`;
}

/* --- Perfiles y permisos: grilla de funciones por perfil (se guarda con «Guardar cambios») --- */
const PF = { perfiles: [], funciones: [], celdas: new Map(), orig: new Map(), sel: null, nUsr: {} };
const pfCambios = () => [...PF.celdas.keys()].filter((k) => PF.celdas.get(k) !== PF.orig.get(k));
const claveDePerfilU = (nombre, usadas) => {
  const base = String(nombre).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'perfil';
  let c = base, n = 2;
  while (usadas.includes(c)) c = base + '_' + (n++);
  return c;
};
async function cargarPerfilesU() {
  const [pf, fn, filas, us] = await Promise.all([
    select('perfiles', 'select=clave,nombre,base_rol,sistema,orden&order=orden.asc'),
    select('funciones', 'select=clave,grupo,nombre,orden,por_usuario&order=orden.asc'),
    select('perfil_funciones', 'select=perfil,funcion,habilitado&limit=5000'),
    select('usuarios', 'select=perfil'),
  ]);
  PF.perfiles = pf; PF.funciones = fn; PF.celdas = new Map(); PF.orig = new Map(); PF.nUsr = {};
  filas.forEach((r) => { PF.celdas.set(r.perfil + '|' + r.funcion, !!r.habilitado); PF.orig.set(r.perfil + '|' + r.funcion, !!r.habilitado); });
  us.forEach((u) => { PF.nUsr[u.perfil] = (PF.nUsr[u.perfil] || 0) + 1; });
  if (!PF.perfiles.some((p) => p.clave === PF.sel)) PF.sel = PF.perfiles.length ? PF.perfiles[0].clave : null;
}
async function pintarPerfilesU() {
  $('#uCuerpo').innerHTML = '<div class="u-vacio">Cargando…</div>';
  try { await cargarPerfilesU(); }
  catch (e) { if (U.tab === 'perfiles') $('#uCuerpo').innerHTML = '<div class="u-nota">No disponible: falta ejecutar sql/2026-10-perfiles-permisos-etapa1.sql en Supabase.</div>'; return; }
  if (U.tab === 'perfiles') pintarGrillaU();
}
function pintarGrillaU() {
  const cuerpo = $('#uCuerpo'), arriba = cuerpo.scrollTop;
  const p = PF.perfiles.find((x) => x.clave === PF.sel);
  if (!p) { cuerpo.innerHTML = '<div class="u-vacio">No hay perfiles.</div>'; return; }
  const grupos = [];
  PF.funciones.forEach((f) => { let g = grupos.find((x) => x[0] === f.grupo); if (!g) grupos.push((g = [f.grupo, []])); g[1].push(f); });
  const n = pfCambios().length, nu = PF.nUsr[p.clave] || 0;
  cuerpo.innerHTML = `<div class="u-chips">${PF.perfiles.map((x) => `<button type="button" class="u-chip ${x.clave === p.clave ? 'on' : ''}" data-p="${esc(x.clave)}">${esc(x.nombre)}</button>`).join('')}<button type="button" class="u-chip" data-a="nuevo">+ Nuevo</button></div>
    <div class="u-nota">${nu} usuario${nu === 1 ? '' : 's'} con este perfil · rol base: ${esc(ROL_ETQ[p.base_rol] || p.base_rol)}. «Por usuario» = además se puede dar o quitar a una persona suelta desde Usuarios.</div>
    ${grupos.map(([g, fs]) => {
      const on = fs.filter((f) => PF.celdas.get(p.clave + '|' + f.clave)).length;
      return `<div class="u-lbl" style="display:flex;justify-content:space-between"><span>${esc(g)}</span><span style="text-transform:none;font-weight:500">${on} de ${fs.length}</span></div>`
        + fs.map((f) => {
          const k = p.clave + '|' + f.clave, v = !!PF.celdas.get(k), lock = p.clave === 'admin' && f.clave === 'admin_perfiles', cambio = v !== PF.orig.get(k);
          return `<button type="button" class="u-tog ${v ? 'on' : ''}" data-f="${esc(f.clave)}" style="${lock ? 'opacity:.55;' : ''}${cambio ? 'border-color:#e7c76a;background:#fff8e1;' : ''}"><span class="u-tx"><b>${esc(f.nombre)}</b>${f.por_usuario || lock ? `<span>${lock ? 'Siempre activa para el Admin' : 'Por usuario'}</span>` : ''}</span><span class="u-sw ${v ? 'on' : ''}"></span></button>`;
        }).join('');
    }).join('')}
    ${!p.sistema ? `<div class="u-lbl">Este perfil</div><div style="display:flex;gap:8px"><button type="button" class="u-btn" data-a="ren" style="flex:1">Cambiar nombre</button>${nu ? '' : '<button type="button" class="u-btn" data-a="del" style="flex:1;color:var(--rojo)">Eliminar</button>'}</div>` : ''}
    <div style="position:sticky;bottom:0;background:var(--fondo,#fff);padding:10px 0 4px;margin-top:12px"><div class="u-em" id="pfEstado" style="margin-bottom:6px">${n ? `${n} cambio${n > 1 ? 's' : ''} sin guardar` : 'Sin cambios'}</div>
      <div style="display:flex;gap:8px"><button type="button" class="btn btn-secundario" data-a="descartar" style="flex:1" ${n ? '' : 'disabled'}>Descartar</button><button type="button" class="btn btn-primario" data-a="guardar" style="flex:1;margin-top:0" ${n ? '' : 'disabled'}>Guardar cambios</button></div></div>`;
  cuerpo.scrollTop = arriba;
  cuerpo.onclick = async (ev) => {
    const b = ev.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.p) { PF.sel = b.dataset.p; pintarGrillaU(); cuerpo.scrollTop = 0; return; }
    if (b.dataset.f) {
      if (p.clave === 'admin' && b.dataset.f === 'admin_perfiles') { toast('El Admin siempre conserva esta función.', 'error'); return; }
      const k = p.clave + '|' + b.dataset.f; PF.celdas.set(k, !PF.celdas.get(k)); pintarGrillaU(); return;
    }
    const a = b.dataset.a;
    if (a === 'descartar') { PF.celdas = new Map(PF.orig); pintarGrillaU(); return; }
    if (a === 'guardar') return guardarGrillaU(b);
    if (a === 'nuevo') {
      const nombre = (prompt(`Nombre del perfil nuevo (parte como copia de «${p.nombre}»):`) || '').trim().replace(/\s+/g, ' ');
      if (!nombre) return;
      if (nombre.length < 2) { toast('El nombre es muy corto.', 'error'); return; }
      if (PF.perfiles.some((x) => x.nombre.toLowerCase() === nombre.toLowerCase())) { toast('Ya existe un perfil con ese nombre.', 'error'); return; }
      if (pfCambios().length && !confirm('Hay cambios sin guardar; se perderán al crear el perfil. ¿Seguir?')) return;
      try { await rpc('crear_perfil', { p_clave: claveDePerfilU(nombre, PF.perfiles.map((x) => x.clave)), p_nombre: nombre, p_copiar_de: p.clave }); await cargarPerfilesU(); PF.sel = PF.perfiles[PF.perfiles.length - 1].clave; pintarGrillaU(); toast('Perfil creado', 'ok'); }
      catch (e) { toast('No se pudo crear: ' + e.message, 'error'); }
      return;
    }
    if (a === 'ren') {
      const nuevo = (prompt('Nuevo nombre del perfil:', p.nombre) || '').trim().replace(/\s+/g, ' ');
      if (!nuevo || nuevo === p.nombre) return;
      if (PF.perfiles.some((x) => x.clave !== p.clave && x.nombre.toLowerCase() === nuevo.toLowerCase())) { toast('Ya existe un perfil con ese nombre.', 'error'); return; }
      try {
        const r = await api(`/rest/v1/perfiles?clave=eq.${encodeURIComponent(p.clave)}`, { method: 'PATCH', prefer: 'return=representation', body: { nombre: nuevo } });
        if (!r || !r.length) throw new Error('no se guardó (¿sin permiso?)');
        p.nombre = nuevo; pintarGrillaU(); toast('Nombre guardado', 'ok');
      } catch (e) { toast('No se pudo cambiar: ' + e.message, 'error'); }
      return;
    }
    if (a === 'del') {
      if (!confirm(`¿Eliminar el perfil «${p.nombre}»? No tiene usuarios asignados.`)) return;
      try { await api(`/rest/v1/perfiles?clave=eq.${encodeURIComponent(p.clave)}`, { method: 'DELETE' }); PF.sel = null; await cargarPerfilesU(); pintarGrillaU(); toast('Perfil eliminado', 'ok'); }
      catch (e) { toast('No se pudo eliminar: ' + e.message, 'error'); }
    }
  };
}
async function guardarGrillaU(btn) {
  const ks = pfCambios(); if (!ks.length) return;
  btn.disabled = true; btn.textContent = 'Guardando…';
  // un PATCH por perfil y por valor (activar / desactivar)
  const lotes = {};
  ks.forEach((k) => { const [pf, f] = k.split('|'), v = PF.celdas.get(k), id = pf + '|' + v; (lotes[id] = lotes[id] || { pf, v, fs: [] }).fs.push(f); });
  let ok = 0; const errores = [];
  for (const l of Object.values(lotes)) {
    try {
      const r = await api(`/rest/v1/perfil_funciones?perfil=eq.${encodeURIComponent(l.pf)}&funcion=in.(${l.fs.map(encodeURIComponent).join(',')})`, { method: 'PATCH', prefer: 'return=representation', body: { habilitado: l.v } });
      if (!Array.isArray(r) || r.length !== l.fs.length) throw new Error('no se guardó todo (¿sin permiso?)');
      l.fs.forEach((f) => PF.orig.set(l.pf + '|' + f, l.v)); ok += l.fs.length;
    } catch (e) { errores.push(`${l.pf}: ${e.message}`); l.fs.forEach((f) => PF.celdas.set(l.pf + '|' + f, PF.orig.get(l.pf + '|' + f))); }
  }
  if (ok) { await cargarFunciones(); pintarModo(); }   // lo recién guardado rige de inmediato
  pintarGrillaU();
  if (errores.length) toast(`Guardados ${ok}. Con error: ${errores.join(' · ')}`, 'error');
  else toast(`${ok} cambio${ok > 1 ? 's' : ''} guardado${ok > 1 ? 's' : ''}`, 'ok');
}

/* --- Usuarios --- */
function tarjetaUsuarioU(u) {
  const cs = (U.rel[u.id] || []).map((id) => U.contratos.find((c) => c.id === id)).filter(Boolean);
  const aplica = ROLES_CON_CONTRATO.includes(u.rol);
  const nomM = (id) => ((U.mant || []).find((m) => m.id === id) || {}).nombre || MANT[id] || 'Mantenedor';
  const tagsC = cs.map((c) => `<span class="u-tg ${c.defecto_para === 'masivo' ? 'u-t-ele' : 'u-t-enel'}">${esc(c.nombre)}</span>`).join('');
  const tagsM = (U.relM[u.id] || []).map((id) => `<span class="tag-mant" style="margin-left:0">${esc(nomM(id))}</span>`).join('');
  let cont;
  if (!aplica) cont = '<span class="u-em">Ve todos los contratos</span>';
  else if (tagsC || tagsM) cont = tagsC + tagsM;
  else cont = u.rol === 'camion' ? '<span class="u-em">Sin mantenedor asignado</span>' : '<span class="u-tg u-t-sin">⚠ Sin contrato ni mantenedor</span>';
  const ic = [ROLES_CON_NOTIF.includes(u.rol) && u.notificador_externo_habilitado ? '🔔' : '', ROLES_CON_FOTO.includes(u.rol) && u.foto_obligatoria ? '📷' : ''].filter(Boolean).join(' ');
  return `<button type="button" class="u-card" data-uid="${esc(u.id)}"><span class="u-ini" style="background:${colorAv(u.nombre)}">${esc(iniciales(u.nombre))}</span>
    <span class="u-mid"><span class="u-nm">${esc(u.nombre || '—')} <span class="u-rol ${ROL_CLASE[u.rol] || ''}">${esc(nombrePerfilU(u))}</span></span>
    <span class="u-em">${esc(u.email || '—')}</span>${textoUltCon(u.ultima_conexion)}<span>${cont}${ic ? `<span class="u-ic">${ic}</span>` : ''}</span></span><span class="u-chev">›</span></button>`;
}
function pintarListaU() {
  const nSin = U.usuarios.filter(sinContratoU).length;
  const q = normTxt(U.q);
  const f = FILTROS_USR.find((x) => x[0] === U.filtro);
  const lista = U.usuarios.filter((u) => (U.filtro === 'sin' ? sinContratoU(u) : f[2](u)) && (!q || normTxt(u.nombre + ' ' + (u.email || '')).includes(q)));
  const chips = FILTROS_USR.map(([k, t, fn]) => `<button type="button" class="u-chip ${U.filtro === k ? 'on' : ''}" data-f="${k}">${t} ${U.usuarios.filter(fn).length}</button>`).join('')
    + (nSin ? `<button type="button" class="u-chip ${U.filtro === 'sin' ? 'on' : ''}" data-f="sin"> Sin contrato ni mantenedor ${nSin}</button>` : '');
  $('#uCuerpo').innerHTML = `${nSin && U.filtro !== 'sin' ? `<div class="u-alerta"><span>⚠️</span><span><b>${nSin} contratista${nSin > 1 ? 's' : ''} sin contrato ni mantenedor</b>: hoy no ve${nSin > 1 ? 'n' : ''} ninguna falla.</span><button type="button" data-f="sin">Ver ›</button></div>` : ''}
    <input id="uBuscar" class="u-buscar" type="search" placeholder="Buscar nombre o correo" autocomplete="off" value="${esc(U.q)}">
    <div class="u-chips">${chips}</div><div id="uLista">${lista.map(tarjetaUsuarioU).join('') || '<div class="u-vacio">Sin resultados.</div>'}</div>`;
  const b = $('#uBuscar');
  b.addEventListener('input', () => { U.q = b.value; const q2 = normTxt(U.q); const fx = FILTROS_USR.find((x) => x[0] === U.filtro);
    const l2 = U.usuarios.filter((u) => (U.filtro === 'sin' ? sinContratoU(u) : fx[2](u)) && (!q2 || normTxt(u.nombre + ' ' + (u.email || '')).includes(q2)));
    $('#uLista').innerHTML = l2.map(tarjetaUsuarioU).join('') || '<div class="u-vacio">Sin resultados.</div>'; });
}

// Última conexión de un usuario: «hoy 14:05», «ayer 09:10» o la fecha; verde si fue en las últimas 24 h
function textoUltCon(iso) {
  if (iso === undefined) return '<span class="u-em">Última conexión: —</span>';
  if (!iso) return '<span class="u-em">Nunca se ha conectado</span>';
  const d = new Date(iso), horas = (Date.now() - d.getTime()) / 3600000;
  const txt = d.toLocaleString('es-CL', { timeZone: ZONA_CHILE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `<span class="u-em" style="color:${horas < 24 ? '#1f7a4d' : 'var(--tinta-2)'}">Última conexión: ${txt}</span>`;
}
function editarUsuarioU(id) {
  const u = U.usuarios.find((x) => x.id === id); if (!u) return;
  const hayMant = Array.isArray(U.mant);
  const orig = { nombre: u.nombre || '', perfil: u.perfil || u.rol, rol: u.rol, notif: !!u.notificador_externo_habilitado, foto: !!u.foto_obligatoria, contr: (U.rel[id] || []).slice().sort(), mant: (U.relM[id] || []).slice().sort() };
  orig.modo = (orig.contr.length && orig.mant.length) ? 'ambos' : (orig.mant.length ? 'mantenedor' : 'contrato');   // un perfil por contrato, o un subcontratista por mantenedor
  const ed = { ...orig, contr: new Set(orig.contr), mant: new Set(orig.mant) };
  // Lo que se guardaría: contratos y mantenedores según el modo (camión: siempre por mantenedor)
  const estadoDe = (x) => {
    const aplica = ROLES_CON_CONTRATO.includes(x.rol), cam = x.rol === 'camion';
    return { nombre: x.nombre.trim(), perfil: x.perfil, rol: x.rol, notif: ROLES_CON_NOTIF.includes(x.rol) && x.notif, foto: ROLES_CON_FOTO.includes(x.rol) && x.foto,
      contr: aplica && (cam || x.modo !== 'mantenedor' || !hayMant) ? [...x.contr].sort() : [],
      mant: !hayMant ? [...orig.mant] : (aplica && (cam || x.modo !== 'contrato') ? [...x.mant].sort() : []) };
  };
  const estado = () => estadoDe(ed);
  const h = abrirHoja(`<div class="u-sh"><span class="u-ini" style="background:${colorAv(u.nombre)};width:46px;height:46px">${esc(iniciales(u.nombre))}</span><div><div class="u-nm" style="font-size:17px">${esc(u.nombre || '—')}</div><div class="u-em">${esc(u.email || '—')}</div><div>${textoUltCon(u.ultima_conexion)}</div></div></div>
    <div class="u-lbl" style="margin-top:2px">Nombre</div><input id="eNom" class="campo" value="${esc(orig.nombre)}" maxlength="80" autocomplete="off">
    <div id="eDin"></div>
    <div id="eHerr"></div>
    <button type="button" id="eReset" class="btn btn-ambar" style="width:100%;margin-top:12px" ${u.email ? '' : 'disabled'}>Enviar reseteo de contraseña</button>
    <div class="acciones fija" style="display:flex;gap:8px"><button type="button" id="eCancel" class="btn btn-secundario" style="flex:1">Cancelar</button><button type="button" id="eOk" class="btn btn-primario" style="flex:1;margin-top:0" disabled>Guardar cambios</button></div>`);
  const pintarDin = () => {
    const act = U.contratos.filter((c) => c.activo || ed.contr.has(c.id));
    const aplicaC = ROLES_CON_CONTRATO.includes(ed.rol);
    const cam = ed.rol === 'camion';
    const bloqueC = `<div class="u-lbl">${cam ? 'Contrato (antiguo, ya no hace falta)' : 'Contratos'} <span style="text-transform:none;font-weight:500">· solo verá fallas de estos</span></div>
      ${act.map((c) => `<button type="button" class="u-tog ${ed.contr.has(c.id) ? 'on' : ''}" data-c="${c.id}"><span class="u-cb ${ed.contr.has(c.id) ? 'on' : ''}">✓</span><span class="u-tx"><b>${esc(c.nombre)}</b><span>${c.defecto_para === 'masivo' ? 'Fallas Masivo' : c.defecto_para === 'normal' ? 'Fallas normales' : 'Sin tipo por defecto'}${c.activo ? '' : ' · inactivo'}</span></span></button>`).join('') || '<div class="u-em">Aún no hay contratos.</div>'}
      ${!cam && act.length && !ed.contr.size && (!hayMant || ed.modo !== 'mantenedor') ? '<div class="u-aviso">Sin contratos no verá ninguna falla.</div>' : ''}`;
    const actM = (U.mant || []).filter((m) => m.activo !== false || ed.mant.has(m.id));
    const bloqueM = `<div class="u-lbl">Mantenedores <span style="text-transform:none;font-weight:500">· solo verá fallas de estos</span></div>
      ${actM.map((m) => `<button type="button" class="u-tog ${ed.mant.has(m.id) ? 'on' : ''}" data-m="${m.id}"><span class="u-cb ${ed.mant.has(m.id) ? 'on' : ''}">✓</span><span class="u-tx"><b>${esc(m.nombre)}</b></span></button>`).join('') || '<div class="u-em">Aún no hay mantenedores.</div>'}
      ${actM.length && !ed.mant.size ? '<div class="u-aviso">Sin mantenedores no verá ninguna falla.</div>' : ''}`;
    const modos = [['contrato', 'Por contrato'], ['mantenedor', 'Por mantenedor'], ...(orig.modo === 'ambos' ? [['ambos', 'Ambos (antiguo)']] : [])];
    const acceso = !aplicaC ? '<div class="u-em" style="margin-top:12px">Este rol ve todos los contratos.</div>'
      : !hayMant ? bloqueC
      : cam ? bloqueM + (ed.contr.size || orig.contr.length ? bloqueC : '')
      : `<div class="u-lbl">Acceso</div><div class="u-seg">${modos.map(([k, t]) => `<button type="button" data-md="${k}" class="${ed.modo === k ? 'on' : ''}">${t}</button>`).join('')}</div>`
        + (ed.modo !== 'mantenedor' ? bloqueC : '') + (ed.modo !== 'contrato' ? bloqueM : '');
    $('#eDin', h).innerHTML = `<div class="u-lbl">Perfil</div><div class="u-seg">${listaPerfiles().map((r) => `<button type="button" data-r="${esc(r.clave)}" class="${ed.perfil === r.clave ? 'on' : ''}">${esc(r.nombre)}</button>`).join('')}</div>
      ${acceso}
      ${ROLES_CON_NOTIF.includes(ed.rol) ? `<button type="button" class="u-tog ${ed.notif ? 'on' : ''}" data-s="notif" style="margin-top:10px"><span class="u-tx"><b>🔔 Notificador externo y fecha</b><span>Puede informar fallas a nombre de otras personas</span></span><span class="u-sw ${ed.notif ? 'on' : ''}"></span></button>` : ''}
      ${ROLES_CON_FOTO.includes(ed.rol) ? `<button type="button" class="u-tog ${ed.foto ? 'on' : ''}" data-s="foto" style="margin-top:10px"><span class="u-tx"><b>📷 Foto obligatoria al reparar</b></span><span class="u-sw ${ed.foto ? 'on' : ''}"></span></button>` : ''}`;
    const ok = $('#eOk', h), cambios = JSON.stringify(estado()) !== JSON.stringify(estadoDe(orig));
    ok.disabled = !cambios;
  };
  // Herramientas (permisos que se guardan al tocar): Cuadrillas y Ubicación de camiones
  const pintarHerr = () => {
    const cont = $('#eHerr', h);
    if (u.rol === 'camion') { cont.innerHTML = ''; return; }
    const t = (k, tit, sub) => `<button type="button" class="u-tog ${u[k] ? 'on' : ''}" data-p="${k}" style="margin-top:8px"><span class="u-tx"><b>${tit}</b><span>${sub}</span></span><span class="u-sw ${u[k] ? 'on' : ''}"></span></button>`;
    cont.innerHTML = `<div class="u-lbl" style="margin-top:14px">Herramientas</div>` + t('ver_cuadrillas', '🚚 Cuadrillas', 'Rendimiento de las cuadrillas por turno') + t('ver_ubicacion', '📍 Ubicación de camiones', 'Ver dónde están los camiones (permiso aparte)') + (u.ver_recientes !== undefined ? t('ver_recientes', '🔵 Fallas recientes', 'Botón «Recientes»: anillo azul sobre lo ingresado en los últimos 12 días (solo app)') : '') + (u.ver_cuaderno !== undefined ? t('ver_cuaderno', '📓 Cuaderno', 'Anotar fallas en un cuaderno compartido, sin informarlas (solo app)') : '') + (u.req_crear !== undefined ? (u.req_ver !== undefined ? t('req_ver', '📋 Requerimientos: ver', 'Ver el módulo de Requerimientos (se activa solo con ingresar o gestionar)') : '') + t('req_crear', '📋 Requerimientos: ingresar', 'Crear requerimientos (retiro, instalación, despeje…) y dar el visto bueno') + t('req_gestionar', '📋 Requerimientos: gestionar', 'Recibir los derivados, asignarlos a una cuadrilla y revisar la ejecución') : '');
  };
  pintarHerr();
  $('#eHerr', h).addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-p]'); if (!b) return;
    const k = b.dataset.p, nuevo = !u[k];
    b.disabled = true;
    try {
      const r = await api(`/rest/v1/usuarios?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: { [k]: nuevo } });
      if (!r || !r.length) throw new Error('No se guardó (¿falta ejecutar el SQL?)');
      u[k] = nuevo;
      if (id === S.perfil.id) { S.perfil[k] = nuevo; if (k === 'ver_ubicacion') S.perfil.ubic_col = true; if ((k === 'req_crear' || k === 'req_gestionar' || k === 'req_ver') && S.funciones) { if (nuevo) S.funciones.add(k); else S.funciones.delete(k); pintarModo(); }
        if (k === 'ver_recientes' && S.funciones) { if (nuevo) S.funciones.add('fallas_recientes'); else S.funciones.delete('fallas_recientes'); pintarModo(); }
        if (k === 'ver_cuaderno' && S.funciones) { if (nuevo) S.funciones.add('cuaderno'); else S.funciones.delete('cuaderno'); pintarModo(); } }
      toast('Guardado', 'ok');
    } catch (e) { toast('No se pudo guardar: ' + e.message, 'error'); }
    pintarHerr();
  });
  pintarDin();
  $('#eNom', h).addEventListener('input', (e) => { ed.nombre = e.target.value; pintarDin(); });
  ed.nombre = orig.nombre;
  $('#eDin', h).addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.r) { ed.perfil = b.dataset.r; ed.rol = baseRolDe(ed.perfil); }
    else if (b.dataset.c) { if (ed.contr.has(b.dataset.c)) ed.contr.delete(b.dataset.c); else ed.contr.add(b.dataset.c); }
    else if (b.dataset.m) { if (ed.mant.has(b.dataset.m)) ed.mant.delete(b.dataset.m); else ed.mant.add(b.dataset.m); }
    else if (b.dataset.md) ed.modo = b.dataset.md;
    else if (b.dataset.s) ed[b.dataset.s] = !ed[b.dataset.s];
    pintarDin();
  });
  $('#eCancel', h).addEventListener('click', () => cerrarHoja());
  const rs = $('#eReset', h);
  rs.addEventListener('click', ocupar(rs, async () => {
    if (!confirm(`¿Enviar un correo de recuperación de clave a ${u.email}?`)) return;
    const r = await fetch(`${SUPABASE_URL}/auth/v1/recover`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email }) });
    if (!r.ok) throw new Error('No se pudo enviar el reseteo.');
    toast('Correo de recuperación enviado', 'ok');
  }));
  const ok = $('#eOk', h);
  ok.addEventListener('click', ocupar(ok, async () => {
    const e = estado();
    if (!e.nombre) { toast('El nombre no puede quedar vacío.', 'error'); return; }
    ok.textContent = 'Guardando…';
    const r = await api(`/rest/v1/usuarios?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: { nombre: e.nombre, ...(U.perfiles.length ? { perfil: e.perfil } : { rol: e.rol }), notificador_externo_habilitado: e.notif, foto_obligatoria: e.foto } });
    if (!r || !r.length) throw new Error('No se guardó (¿sin permiso?)');
    Object.assign(u, { nombre: e.nombre, perfil: e.perfil, rol: (r[0] && r[0].rol) || e.rol, notificador_externo_habilitado: e.notif, foto_obligatoria: e.foto });
    const antes = ROLES_CON_CONTRATO.includes(orig.rol) ? orig.contr : [];
    if (JSON.stringify(antes) !== JSON.stringify(e.contr)) { await rpc('set_contratos_usuario', { p_usuario: id, p_contratos: e.contr }); U.rel[id] = e.contr; }
    if (hayMant && JSON.stringify(orig.mant) !== JSON.stringify(e.mant)) { await rpc('set_mantenedores_usuario', { p_usuario: id, p_mantenedores: e.mant }); U.relM[id] = e.mant; }
    if (id === S.perfil.id) { S.perfil.nombre = e.nombre; S.perfil.rol = u.rol; S.perfil.foto_obligatoria = e.foto; await cargarFunciones(); $('#barraNombre').textContent = e.nombre; $('#barraAvatar').textContent = iniciales(e.nombre); $('#barraRol').textContent = rolVisible(); }
    cerrarHoja(); pintarU(); toast('Usuario guardado', 'ok');
  }));
}

/* --- Contratos --- */
function pintarContratosU() {
  const cn = U.conteo;
  const usrDe = (id) => U.usuarios.filter((u) => (U.rel[u.id] || []).includes(id)).length;
  $('#uCuerpo').innerHTML = `<div class="u-nota">El contrato «por defecto» se asigna solo a las fallas nuevas. Uno para Masivo y otro para las normales. Un contrato inactivo deja de ofrecerse al asignar.</div>
    ${U.contratos.map((c) => { const k = cn && (cn[c.id] || { t: 0, a: 0 }); return `<div class="u-ctr" data-id="${c.id}">
      <h4>${esc(c.nombre)} ${c.defecto_para ? `<span class="u-tg ${c.defecto_para === 'masivo' ? 'u-t-ele' : 'u-t-enel'}" style="margin:0">${c.defecto_para === 'masivo' ? 'Masivo' : 'Normales'}</span>` : ''}<button type="button" class="u-mini" data-a="ren" style="margin-left:auto">Renombrar</button></h4>
      <div class="u-kpis"><div><b>${usrDe(c.id)}</b>usuarios</div><div><b>${k ? k.t : '…'}</b>fallas</div><div><b>${k ? k.a : '…'}</b>abiertas</div></div>
      <label class="u-sel"><span>Por defecto para:</span><select data-a="def"><option value="" ${!c.defecto_para ? 'selected' : ''}>Ninguno</option><option value="masivo" ${c.defecto_para === 'masivo' ? 'selected' : ''}>Fallas Masivo</option><option value="normal" ${c.defecto_para === 'normal' ? 'selected' : ''}>Fallas normales</option></select></label>
      <button type="button" class="u-tog ${c.activo ? 'on' : ''}" data-a="act" style="margin:10px 0 0"><span class="u-tx"><b>Activo</b></span><span class="u-sw ${c.activo ? 'on' : ''}"></span></button></div>`; }).join('') || '<div class="u-vacio">Todavía no hay contratos.</div>'}
    <button type="button" class="u-fab" data-a="nuevo">＋ Nuevo contrato</button>`;
  if (!cn) cargarConteoContratos().then(() => { if (U.tab === 'contratos' && !$('#pantallaUsuarios').hidden) pintarContratosU(); }).catch(() => { U.conteo = {}; });
}
function hojaTextoU(titulo, valor, boton, ph, fn) {
  const h = abrirHoja(`<h2>${esc(titulo)}</h2><input id="tTxt" class="campo" style="margin-top:12px" value="${esc(valor)}" placeholder="${esc(ph)}" maxlength="60" autocomplete="off">
    <div class="acciones fija"><button type="button" id="tOk" class="btn btn-primario" style="width:100%;margin-top:0">${esc(boton)}</button></div>`);
  const ok = $('#tOk', h);
  ok.addEventListener('click', ocupar(ok, async () => { const v = $('#tTxt', h).value.trim().replace(/\s+/g, ' '); if (v.length < 2) { toast('Escribe al menos 2 letras.', 'error'); return; } await fn(v); }));
  setTimeout(() => { const t = $('#tTxt', h); if (t) t.focus(); }, 250);
}
async function cambiarContratoU(c, cambios) {
  const r = await api(`/rest/v1/contratos?id=eq.${c.id}`, { method: 'PATCH', prefer: 'return=representation', body: cambios });
  if (!r || !r.length) throw new Error('No se guardó (¿sin permiso?)');
  Object.assign(c, cambios);
}
function nuevoContratoU() {
  hojaTextoU('Nuevo contrato', '', 'Crear contrato', 'Nombre del contrato', async (nombre) => {
    try {
      const r = await api('/rest/v1/contratos', { method: 'POST', prefer: 'return=representation', body: { nombre } });
      U.contratos.push(r[0]); U.contratos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      cerrarHoja(); pintarU(); toast('Contrato creado', 'ok');
    } catch (e) { throw new Error(msgContrato(e)); }
  });
}

/* --- Notificadores --- */
function pintarNotifsU() {
  const nomU = Object.fromEntries(U.usuarios.map((u) => [u.id, u.nombre]));
  $('#uCuerpo').innerHTML = `<div class="u-sh" style="gap:6px;margin-bottom:10px"><input id="nNuevo" class="u-buscar" style="margin:0;flex:1" maxlength="60" placeholder="Nombre y apellido…" autocomplete="off"><button type="button" class="u-mini g" data-a="add" style="padding:0 14px">Agregar</button></div>
    ${U.notifs.map((n) => `<div class="u-nrow ${n.validado ? '' : 'sin'}" data-id="${n.id}"><div class="u-top"><b>${esc(n.nombre)}</b>
      ${n.usuario_id ? `<span class="u-tg u-t-ok">Vinculada · ${esc(nomU[n.usuario_id] || 'usuario')}</span>` : n.validado ? '<span class="u-tg u-t-ok">Validado</span>' : '<span class="u-tg u-t-sin">Sin validar</span>'}${n.activo ? '' : '<span class="u-tg u-t-off">Desactivado</span>'}
      <span class="u-n">${n.nFallas} falla${n.nFallas === 1 ? '' : 's'}</span></div>
      <div class="u-acts">${n.validado ? '' : '<button type="button" class="u-mini g" data-a="val">Validar</button>'}
      ${n.usuario_id ? '' : '<button type="button" class="u-mini" data-a="vinc">Vincular a usuario</button>'}
      ${U.notifs.length > 1 ? '<button type="button" class="u-mini" data-a="fus">Fusionar</button>' : ''}
      <button type="button" class="u-mini" data-a="ren">Renombrar</button>
      <button type="button" class="u-mini a" data-a="act">${n.activo ? 'Desactivar' : 'Reactivar'}</button>
      <button type="button" class="u-mini r" data-a="del" ${n.nFallas ? 'disabled' : ''}>Eliminar</button></div></div>`).join('') || '<div class="u-vacio">Aún no hay notificadores. Agrega el primero arriba.</div>'}`;
}
async function accionNotifU(fn, ok) {
  try { await fn(); } catch (e) { toast(msgNotif(e), 'error'); return; }
  try { await cargarUsuariosAdmin(); } catch (e) { /* */ }
  cerrarHojaSiAbierta(); pintarU(); if (ok) toast(ok, 'ok');
}
function cerrarHojaSiAbierta() { if (hojaAbierta) cerrarHoja(); }
function hojaSelectU(titulo, texto, opciones, boton, fn) {
  const h = abrirHoja(`<h2>${esc(titulo)}</h2><div class="hint" style="margin:4px 0 10px">${esc(texto)}</div>
    <select id="sSel" class="campo"><option value="">Elige…</option>${opciones.map((o) => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join('')}</select>
    <div class="acciones fija"><button type="button" id="sOk" class="btn btn-primario" style="width:100%;margin-top:0">${esc(boton)}</button></div>`);
  const ok = $('#sOk', h);
  ok.addEventListener('click', ocupar(ok, async () => { const v = $('#sSel', h).value; if (!v) { toast('Elige una opción.', 'error'); return; } await fn(v, $('#sSel', h).selectedOptions[0].textContent); }));
}

/* --- eventos de la pantalla --- */
$('#uAtras').addEventListener('click', () => cerrarUsuarios());
$('#uMas').addEventListener('click', () => {
  if (U.tab === 'contratos') nuevoContratoU();
  else if (U.tab === 'notificadores') { const i = $('#nNuevo'); if (i) i.focus(); }
  else if (U.tab === 'maestros') { const i = $('#uCuerpo input[data-n]'); if (i) i.focus(); }
  else toast('Los usuarios nuevos se crean en Supabase (Authentication → Add user).', '');
});
$('#uTabs').addEventListener('click', (ev) => { const b = ev.target.closest('button[data-tab]'); if (!b) return; U.tab = b.dataset.tab; pintarU(); $('#uCuerpo').scrollTop = 0; });
$('#uCuerpo').addEventListener('click', async (ev) => {
  const t = ev.target;
  const f = t.closest('[data-f]'); if (f) { U.filtro = f.dataset.f; pintarListaU(); return; }
  const card = t.closest('.u-card'); if (card) { editarUsuarioU(card.dataset.uid); return; }
  const b = t.closest('[data-a]'); if (!b || b.tagName === 'SELECT') return;
  const fila = b.closest('[data-id]'); const id = fila ? fila.dataset.id : null;
  const a = b.dataset.a;
  if (a === 'nuevo') return nuevoContratoU();
  if (a === 'sumver') {
    const nuevo = !b.classList.contains('on');
    suminVer = nuevo; if (suminPuedeAvisos()) suminAvisosVer = nuevo;
    try { localStorage.setItem('fa_sum_trafos', suminVer ? '1' : '0'); if (suminPuedeAvisos()) localStorage.setItem('fa_sum_avisos', suminAvisosVer ? '1' : '0'); } catch (e) {}
    pintarTrafosSuministro(); pintarAvisosSuministro();
    b.classList.toggle('on', nuevo); const sw = b.querySelector('.u-sw'); if (sw) sw.classList.toggle('on', nuevo);
    const tx = b.querySelector('.u-tx span'); if (tx) tx.textContent = nuevo ? 'Visibles: transformadores y avisos' : 'Ocultas en este teléfono';
    return;
  }
  if (a === 'sumact') {
    b.disabled = true; b.textContent = 'Solicitando…';
    try { const r = await rpc('suministro_actualizar_ahora', {}); toast(r && r.ok === false ? 'La lectura de Enel está apagada' : 'Pedido a Enel: llegan en ~1 minuto', r && r.ok === false ? 'error' : 'ok'); setTimeout(() => { if (U.tab === 'ajustes') pintarAjustesU(); }, 70000); }
    catch (e) { toast(e.message, 'error'); }
    b.disabled = false; b.textContent = '↻ Actualizar datos ahora';
    return;
  }
  if (a === 'sumtog') {
    const quiere = !b.classList.contains('on');
    if (!quiere && !confirm('¿Apagar la lectura de Enel? El indicador y los transformadores se ocultarán para todos los usuarios.')) return;
    try { await rpc('suministro_set_activo', { p_activo: quiere }); await cargarSuministro(); toast(quiere ? 'Lectura de Enel activada' : 'Lectura de Enel apagada', 'ok'); pintarAjustesU(); }
    catch (e) { toast(e.message, 'error'); }
    return;
  }
  if (U.tab === 'contratos') {
    const c = U.contratos.find((x) => x.id === id); if (!c) return;
    if (a === 'act') { try { await cambiarContratoU(c, { activo: !c.activo }); pintarU(); } catch (e) { toast(msgContrato(e), 'error'); } }
    if (a === 'ren') hojaTextoU('Renombrar contrato', c.nombre, 'Guardar nombre', 'Nombre del contrato', async (v) => { try { await cambiarContratoU(c, { nombre: v }); cerrarHoja(); pintarU(); toast('Nombre guardado', 'ok'); } catch (e) { throw new Error(msgContrato(e)); } });
    return;
  }
  if (U.tab === 'notificadores') {
    if (a === 'add') {
      const inp = $('#nNuevo'); const nombre = inp.value.trim().replace(/\s+/g, ' ');
      if (nombre.length < 2) { toast('Escribe el nombre (mínimo 2 letras).', 'error'); return; }
      return accionNotifU(() => api('/rest/v1/notificadores', { method: 'POST', body: { nombre, validado: true, creado_por: S.perfil.id } }), 'Notificador agregado');
    }
    const n = U.notifs.find((x) => x.id === id); if (!n) return;
    if (a === 'val') return accionNotifU(() => api(`/rest/v1/notificadores?id=eq.${id}`, { method: 'PATCH', body: { validado: true } }), 'Validado');
    if (a === 'act') return accionNotifU(() => api(`/rest/v1/notificadores?id=eq.${id}`, { method: 'PATCH', body: { activo: !n.activo } }), n.activo ? 'Desactivado' : 'Reactivado');
    if (a === 'del') { if (!confirm(`¿Eliminar al notificador «${n.nombre}»?`)) return; return accionNotifU(() => api(`/rest/v1/notificadores?id=eq.${id}`, { method: 'DELETE' }), 'Eliminado'); }
    if (a === 'ren') return hojaTextoU('Renombrar notificador', n.nombre, 'Guardar nombre', 'Nombre y apellido', (v) => accionNotifU(() => api(`/rest/v1/notificadores?id=eq.${id}`, { method: 'PATCH', body: { nombre: v } }), 'Nombre guardado'));
    if (a === 'vinc') return hojaSelectU('Vincular a usuario', `«${n.nombre}» pasará a figurar como ese usuario y quedará validado.`,
      U.usuarios.filter((u) => ['ito', 'ito2', 'contratista', 'contratista2', 'contratista3', 'admin'].includes(u.rol)).map((u) => [u.id, u.nombre]), 'Vincular',
      (uid, nom) => { if (!confirm(`¿Vincular «${n.nombre}» con «${nom}»?`)) return; return accionNotifU(() => rpc('vincular_notificador_usuario', { p_notif: id, p_usuario: uid }), 'Vinculado'); });
    if (a === 'fus') return hojaSelectU('Fusionar con…', `Las ${n.nFallas} falla(s) de «${n.nombre}» pasarán al notificador que elijas y «${n.nombre}» se eliminará.`,
      U.notifs.filter((o) => o.id !== id).map((o) => [o.id, o.nombre]), 'Fusionar',
      (did, nom) => { if (!confirm(`¿Fusionar «${n.nombre}» en «${nom}»?`)) return; return accionNotifU(() => rpc('fusionar_notificadores', { p_origen: id, p_destino: did }), 'Fusionados'); });
  }
});
$('#uCuerpo').addEventListener('change', async (ev) => {
  const s = ev.target; if (!(s.tagName === 'SELECT' && s.dataset.a === 'def')) return;
  const c = U.contratos.find((x) => x.id === s.closest('[data-id]').dataset.id); if (!c) return;
  const nuevo = s.value || null;
  try {
    if (nuevo) await api(`/rest/v1/contratos?defecto_para=eq.${nuevo}&id=neq.${c.id}`, { method: 'PATCH', body: { defecto_para: null } });   // cada tipo tiene un solo contrato por defecto
    await cambiarContratoU(c, { defecto_para: nuevo });
    U.contratos.forEach((x) => { if (nuevo && x.id !== c.id && x.defecto_para === nuevo) x.defecto_para = null; });
    pintarU(); toast('Guardado', 'ok');
  } catch (e) { toast(msgContrato(e), 'error'); pintarU(); }
});

/* ------------------------- inspección (ITO, ITO2, admin) ------------------------- */
const DURACION_MAX_INSPECCION_MS = 4 * 3600 * 1000;   // el ITO pierde la inspección a las 4 h de iniciada
const NOMBRES_DIA = ['', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
async function refrescarOperativos() {
  S.perfil.operativos = [];
  if (rol() !== 'ito') return;
  try {
    const o = await select('operativos_inspeccion', `fecha=eq.${hoyChileStr()}&select=fecha`);
    S.perfil.operativos = (o || []).map((x) => String(x.fecha).slice(0, 10));
  } catch (e) { /* sin la tabla: no hay operativos */ }
}
function esOperativoHoy() { return (S.perfil.operativos || []).includes(hoyChileStr()); }
function esItoConPauta() { return rol() === 'ito' && Array.isArray(S.perfil.dias_inspeccion); }
function diaIsoHoy() { const d = fechaChileLocal(hoyChileStr(), 12).getUTCDay(); return d === 0 ? 7 : d; }
function textoDiasPauta() { return (S.perfil.dias_inspeccion || []).slice().sort().map((n) => NOMBRES_DIA[n]).join(', '); }
function vencioModo() {
  return rol() === 'ito' && S.modo.tipo === 'inspeccion' && S.modo.inicio && Date.now() - S.modo.inicio >= DURACION_MAX_INSPECCION_MS;
}
function cerrarPorTiempo() {
  S.modo = { tipo: 'agregar', fecha: null, inspId: null }; guardarModo(); pintarModo();
  toast('La inspección se cerró sola al cumplir 4 horas. Usa "Agregar falla" o inicia otra en tu día de ronda.', 'error');
}
setInterval(() => { if (S.perfil && vencioModo()) cerrarPorTiempo(); }, 30000);
/* Botones de la barra inferior que el admin puede ocultar (solo en este teléfono) */
const LS_NAV_OCULTOS = 'fm_nav_ocultos_v1';
const NAV_OPCIONES = [['navLista', 'Activas'], ['navInspC3', 'Inspecciones'], ['navInsp', 'Inspección'], ['navCuad', 'Cuadrillas'], ['navCuaderno', 'Cuaderno'], ['navReq', 'Requerimientos'], ['navHist', 'Historial'], ['btnRecMapa', 'Recientes (anillo azul, a la derecha del mapa)']];
function navOcultos() { try { const v = JSON.parse(localStorage.getItem(LS_NAV_OCULTOS) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
// Qué botones opcionales tiene esta persona según sus funciones (antes de ocultar los que ella elija)
function navDisponibles() {
  const ok = { navLista: true, navInspC3: tiene('inspeccion_asignar_lote'), navInsp: tiene('informar_inspeccion'), navCuad: puedeCuadrillas(), navCuaderno: puedeCuaderno(), navReq: rqVe(), navHist: tiene('modo_historial'), btnRecMapa: tiene('fallas_recientes') };
  return NAV_OPCIONES.filter(([id]) => ok[id]);
}
// «Botones de la barra» lo tienen los perfiles con 4 o más de esos botones
const puedeOpcionesBarra = () => !!S.perfil && (navDisponibles().length >= 4 || tiene('fallas_recientes'));
// Barra inferior: máximo 4 botones + «Más». Lo que sobra pasa al menú «Más» (ver filasDesborde).
const NAV_PRIORIDAD = ['navLista', 'navReq', 'navInsp', 'navCuad', 'navCuaderno', 'navInspC3', 'navHist'];
function ajustarNav() {
  const nav = $('#navInferior'); if (!nav) return;
  $$('#navInferior .nav-fuera').forEach((b) => b.classList.remove('nav-fuera'));
  const vis = NAV_PRIORIDAD.map((id) => $('#' + id)).filter((b) => b && !b.hidden);
  const cupos = 4;   // además de Mapa (siempre) y Más
  vis.slice(cupos).forEach((b) => b.classList.add('nav-fuera'));
  nav.classList.toggle('apretado', $$('#navInferior .nav-btn:not([hidden]):not(.nav-fuera)').length >= 4);
}
function filasDesborde(ico, chev) {
  return $$('#navInferior .nav-fuera').map((b) => {
    const nom = (NAV_OPCIONES.find(([id]) => id === b.id) || [b.id, b.id])[1];
    return `<button class="m-fila mDesborde" data-nav="${b.id}"><span class="m-ico m-verde">${b.querySelector('svg').outerHTML}</span><span class="t">${esc(nom)}</span>${chev}</button>`;
  }).join('');
}
function aplicarNavOcultos() {
  if (!puedeOpcionesBarra()) return;
  const oc = navOcultos();
  NAV_OPCIONES.forEach(([id]) => { if (oc.includes(id)) $('#' + id).hidden = true; });
}
function abrirOpcionesBarra() {
  const oc = navOcultos();
  const h = abrirHoja(`<h2>Botones de la barra</h2><div class="hint">Elige cuáles botones se muestran (abajo y a la derecha del mapa). Solo cambia en este teléfono. «Mapa» y «Más» siempre están.</div>
    <div class="m-lista">${navDisponibles().map(([id, t]) => `<label class="m-fila" style="cursor:pointer"><span class="t">${t}</span><input type="checkbox" data-nav="${id}" ${oc.includes(id) ? '' : 'checked'} style="width:22px;height:22px"></label>`).join('')}</div>`);
  $$('[data-nav]', h).forEach((c) => c.addEventListener('change', () => {
    const o = new Set(navOcultos());
    if (c.checked) o.delete(c.dataset.nav); else o.add(c.dataset.nav);
    try { localStorage.setItem(LS_NAV_OCULTOS, JSON.stringify([...o])); } catch (e) { /* */ }
    pintarModo();
  }));
}
function pintarModo() {
  if (S.perfil && vencioModo()) { S.modo = { tipo: 'agregar', fecha: null, inspId: null }; guardarModo(); }
  $('#navInspC3').hidden = !tiene('inspeccion_asignar_lote');
  $('#navCuad').hidden = !puedeCuadrillas();
  $('#navHist').hidden = !tiene('modo_historial');
  if (!tiene('modo_historial') && S.modoHist) alternarModoHist(false);
  $('#btnRecMapa').hidden = !tiene('fallas_recientes');
  const puede = tiene('informar_inspeccion');
  const c = $('#chipModo'), n = $('#navInsp');
  n.hidden = !puede;
  pintarCuaderno();
  pintarReqNav(); rqContar();
  aplicarNavOcultos();
  cqMapaIniciar();   // el botón del Cuaderno en el mapa sigue al de la barra
  if ($('#btnRecMapa').hidden && S.recOn) alternarRecientes(false);   // sin permiso o con el botón oculto, el anillo se apaga
  ajustarNav();
  if (!puede) { c.hidden = true; return; }
  const on = S.modo.tipo === 'inspeccion';
  n.classList.toggle('sel', on);
  c.hidden = !on;
  c.textContent = on ? `Inspección · ${fmtFechaCorta(S.modo.fecha)}` : '';
}
function guardarModo() {
  try {
    if (S.modo.tipo === 'inspeccion') localStorage.setItem(LS_MODO, JSON.stringify({ uid: S.perfil.id, fecha: S.modo.fecha, guardado: Date.now(), inicio: S.modo.inicio || Date.now() }));
    else localStorage.removeItem(LS_MODO);
  } catch (e) { /* */ }
}
function restaurarModo() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_MODO) || 'null');
    if (!s || s.uid !== S.perfil.id || !tiene('informar_inspeccion')) return;
    const dias = Math.round((fechaChileLocal(hoyChileStr(), 12) - fechaChileLocal(s.fecha, 12)) / 86400000);
    const ini = s.inicio || s.guardado || 0;
    const vencida = Date.now() - (s.guardado || 0) > 36 * 3600 * 1000 || s.fecha > hoyChileStr() || (rol() !== 'admin' && dias > DIAS_MAX_INSPECCION)
      || (rol() === 'ito' && Date.now() - ini >= DURACION_MAX_INSPECCION_MS);
    if (vencida) { localStorage.removeItem(LS_MODO); return; }
    S.modo = { tipo: 'inspeccion', fecha: s.fecha, inspId: null, inicio: ini };
  } catch (e) { /* */ }
}
async function abrirInspeccion() {
  const on = S.modo.tipo === 'inspeccion';
  if (!on) await refrescarOperativos();
  let bloqueo = '';
  if (!on && esItoConPauta()) {
    if (!S.perfil.dias_inspeccion.length && !esOperativoHoy()) bloqueo = 'Aún no tienes días de inspección asignados. Pídele al administrador que los habilite; mientras tanto usa <b>Agregar falla</b>.';
    else if (!S.perfil.dias_inspeccion.includes(diaIsoHoy()) && !esOperativoHoy()) bloqueo = `Hoy no es tu día de inspección (tus días: ${esc(textoDiasPauta())}). Hoy usa <b>Agregar falla</b>.`;
  }
  if (!on && CQ.abierto) bloqueo = 'Tienes el <b>Cuaderno</b> abierto. Ciérralo para comenzar una inspección (las dos cosas no pueden estar activas a la vez).';
  const h = abrirHoja(`
    <h2>Inspección</h2>
    <p class="hint" style="font-size:14px;margin-top:6px">Con la inspección activa, todas las fallas que reportes quedan dentro de ella (para la estadística), cada una con la fecha y hora exactas en que la registras. Si la inspección es nocturna y pasa de medianoche, conserva la fecha en que la iniciaste. Cualquier otro ajuste se hace en la página de escritorio.</p>
    ${on ? `<div class="aviso"><b>Inspección activa</b> iniciada el ${esc(fmtFechaCorta(S.modo.fecha))}${rol() === 'ito' && S.modo.inicio ? ` · se cierra sola a las ${new Date(S.modo.inicio + DURACION_MAX_INSPECCION_MS).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Santiago' })}` : ''}</div>` : ''}
    ${bloqueo ? `<div class="aviso">${bloqueo}</div>` : (!on && esItoConPauta() && esOperativoHoy() && !S.perfil.dias_inspeccion.includes(diaIsoHoy()) ? '<div class="aviso">🚨 <b>Operativo</b> activo hoy: puedes inspeccionar aunque no sea tu día.</div>' : '')}
    <div class="acciones">
      ${on ? '<button id="mTerminar" class="btn btn-primario">Terminar inspección</button>' : (bloqueo ? '' : '<button id="mInsp" class="btn btn-primario">Comenzar inspección</button>')}
    </div>`);
  const mi = $('#mInsp', h);
  if (mi) mi.addEventListener('click', ocupar(mi, async () => {
    const f = hoyChileStr();
    S.modo = { tipo: 'inspeccion', fecha: f, inspId: null, inicio: Date.now() };
    guardarModo(); pintarModo(); cerrarHoja();
    cambiarVista('mapa');
    toast(`Inspección del ${fmtFechaCorta(f)} activa. Toca un punto o circuito para reportar.`, 'ok');
  }));
  const mt = $('#mTerminar', h);
  if (mt) mt.addEventListener('click', () => {
    S.modo = { tipo: 'agregar', fecha: null, inspId: null }; guardarModo(); pintarModo(); cerrarHoja(); toast('🔍 Inspección terminada', 'insp');
  });
}
$('#navInsp').addEventListener('click', abrirInspeccion);
$('#chipModo').addEventListener('click', abrirInspeccion);

/* ------------------------------ Cuaderno compartido ------------------------------ */
// Anotaciones temporales de fallas SIN informar (compartidas por todos los habilitados). Una falla recién existe (con OS y fecha) cuando alguien la informa.
// «Cuaderno abierto» es un modo de este teléfono, como la inspección: las dos no pueden estar activas a la vez.
const LS_CUAD = 'fm_cuaderno_v1';
const CUAD_MAX_MS = 12 * 3600 * 1000;
const CQ = { abierto: false, desde: 0, total: 0, mias: 0, anotadores: [], pag: 0, f: { orden: 'desc', anotador: '', codigo: '', tipo: '', vencen: false, texto: '' } };
const puedeCuaderno = () => !!S.perfil && tiene('cuaderno') && tiene('informar_falla');
function nombreCorto(n) { const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1].charAt(0)}.` : (p[0] || '—'); }
function guardarCuad() {
  try { if (CQ.abierto) localStorage.setItem(LS_CUAD, JSON.stringify({ uid: S.perfil.id, desde: CQ.desde })); else localStorage.removeItem(LS_CUAD); } catch (e) { /* */ }
}
function restaurarCuad() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_CUAD) || 'null');
    if (!s) return;
    if (s.uid !== S.perfil.id || !puedeCuaderno() || Date.now() - s.desde >= CUAD_MAX_MS || S.modo.tipo === 'inspeccion') { localStorage.removeItem(LS_CUAD); return; }
    CQ.abierto = true; CQ.desde = s.desde;
  } catch (e) { /* */ }
}
function cerrarCuaderno(aviso) { CQ.abierto = false; guardarCuad(); pintarModo(); if (aviso) toast(aviso, 'error'); }
setInterval(() => { if (S.perfil && CQ.abierto && Date.now() - CQ.desde >= CUAD_MAX_MS) cerrarCuaderno('El Cuaderno se cerró solo al cumplir 12 horas.'); }, 30000);
async function cuadContar() {
  if (!puedeCuaderno()) return;
  try { const r = await rpc('cuaderno_contar'); CQ.total = r.total || 0; CQ.mias = r.mias || 0; pintarCuaderno(); } catch (e) { /* sin red o sin el SQL */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.perfil) cuadContar(); });
setInterval(() => { if (S.perfil && !document.hidden) cuadContar(); }, 120000);
function pintarCuaderno() {
  const pc = puedeCuaderno(), nc = $('#navCuaderno'), cb = $('#chipCuaderno'), bd = $('#cuadBadge');
  if (!nc) return;
  nc.hidden = !pc;
  aplicarNavOcultos();
  if (!pc && CQ.abierto) { CQ.abierto = false; guardarCuad(); }
  bd.hidden = !pc || !CQ.total; bd.textContent = CQ.total > 99 ? '99+' : CQ.total;
  nc.classList.toggle('sel', CQ.abierto);
  cb.hidden = !(pc && CQ.abierto);
  cb.textContent = CQ.abierto ? `Cuaderno · ${CQ.total} en total${CQ.mias ? ` · +${CQ.mias} tuyas` : ''}` : '';
  ajustarNav();
}
function abrirCuaderno() {
  const ins = S.modo.tipo === 'inspeccion';
  const h = abrirHoja(`
    <h2>📓 Cuaderno</h2>
    <p class="hint" style="font-size:14px;margin-top:6px">${CQ.total} anotación${CQ.total === 1 ? '' : 'es'} de todo el equipo. Anota fallas sin informarlas todavía; la falla (con su número de OS y la fecha) se crea cuando alguien la informa desde el Cuaderno. Duran 5 días.</p>
    ${CQ.abierto ? '<div class="aviso">Cuaderno abierto: las fallas que reportes se <b>anotan aquí</b> en vez de informarse. Se cierra solo a las 12 horas.</div>' : ''}
    ${!CQ.abierto && ins ? '<div class="aviso">Termina tu inspección para abrir el Cuaderno. Mientras tanto puedes verlo.</div>' : ''}
    <div class="acciones">
      ${CQ.abierto ? '<button id="cqCerrar" class="btn btn-secundario">Cerrar el Cuaderno</button>' : `<button id="cqAbrir" class="btn btn-secundario" ${ins ? 'disabled' : ''}>Abrir el Cuaderno</button>`}
      <button id="cqVer" class="btn btn-primario" style="background:#5b4bd5">Ver el Cuaderno (${CQ.total})</button>
    </div>`);
  const a = $('#cqAbrir', h);
  if (a) a.addEventListener('click', () => {
    if (S.modo.tipo === 'inspeccion') { toast('Termina tu inspección para abrir el Cuaderno.', 'error'); return; }
    CQ.abierto = true; CQ.desde = Date.now(); guardarCuad(); pintarModo(); cerrarHoja(); cambiarVista('mapa');
  });
  const c = $('#cqCerrar', h);
  if (c) c.addEventListener('click', () => { cerrarCuaderno(); cerrarHoja(); });
  $('#cqVer', h).addEventListener('click', () => { CQ.pag = 0; abrirListaCuaderno(); });
}
async function subirFotoCuaderno(blob) {
  const ruta = `cuaderno/${S.perfil.id}/${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)}.jpg`;
  const token = await tokenVigente();
  let res;
  try { res = await fetch(`${SUPABASE_URL}/storage/v1/object/fotos-reparacion/${ruta}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob }); }
  catch (e) { return null; }
  return res.ok ? ruta : null;
}
async function borrarFotoCuaderno(ruta) {
  try { const token = await tokenVigente(); await fetch(`${SUPABASE_URL}/storage/v1/object/fotos-reparacion/${ruta}`, { method: 'DELETE', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token } }); } catch (e) { /* */ }
}
async function anotarEnCuaderno(tipo, gid, codigo, desc, a, foto) {
  let fotoRuta = null;
  if (foto) { fotoRuta = await subirFotoCuaderno(foto); if (!fotoRuta) toast('La foto no se pudo subir; se anota sin foto.', 'error'); }
  const r = await rpc('cuaderno_agregar', { p_foto_ruta: fotoRuta, p_tipo: tipo, p_gid: gid, p_tipo_falla: codigo, p_descripcion: desc || null, p_uso_grupo: a.p_uso_grupo || null, p_contrato_id: a.p_contrato_id || null, p_mantenedor_id: a.p_mantenedor_id || null, p_masivo: false });
  cerrarHoja(); cqMapaCargar();
  if (r.ya_existe) {
    const h = abrirHoja(`<h2>Ya está en el Cuaderno</h2>
      <div class="aviso" style="background:#fbe7e5"><b>${esc(r.tipo_falla || '')}</b> · lo anotó ${esc(nombreCorto(r.anotado_por))} ${esc(hace(r.anotado_en))}.<br>Un punto o circuito tiene una sola anotación; puedes editarla desde el Cuaderno.</div>
      <div class="acciones"><button id="cqIr" class="btn btn-primario" style="background:#5b4bd5">Ver el Cuaderno</button><button id="cqNo" class="btn btn-secundario">Cancelar</button></div>`);
    $('#cqIr', h).addEventListener('click', () => { CQ.pag = 0; abrirListaCuaderno(); });
    $('#cqNo', h).addEventListener('click', () => cerrarHoja());
    return;
  }
  toast('Anotado en el Cuaderno', 'ok');
  cuadContar();
}
function descCodigoCuad(it) {
  const cat = it.tipo === 'circuito' ? 'circuito' : 'punto';
  let x = catalogoActivo(cat, it.tipo_falla).find((y) => y.c === it.tipo_falla);
  if (!x && cat === 'punto') x = catalogoActivo('monoposte', it.tipo_falla).find((y) => y.c === it.tipo_falla);
  return x ? x.d : '';
}
function venceTexto(it) {
  const ms = new Date(it.expira_en).getTime() - Date.now();
  if (ms > 24 * 3600 * 1000) return '';
  return ms <= 12 * 3600 * 1000 ? 'Vence hoy' : 'Vence mañana';
}
function htmlTarjetaCuad(it, i) {
  const dir = it.tipo === 'circuito' ? `Circuito ${esc(it.circuito_id ?? '')}${it.cant_lum != null ? ` · ${esc(it.cant_lum)} luminarias` : ''}` : `${esc(it.direccion || 'Sin dirección')}${it.llave != null ? ` · llave ${esc(it.llave)}` : ''}`;
  const dist = S.pos && it.lat != null ? fmtDist(distanciaM([S.pos.lat, S.pos.lng], [it.lat, it.lng])) : '';
  const v = venceTexto(it);
  return `<button type="button" class="tarjeta cq-t ${it.tipo}" data-i="${i}">
    <div class="tarjeta-top"><b>${esc(it.tipo_falla)} · ${esc(descCodigoCuad(it) || '')}</b>${dist ? `<span class="dist">${esc(dist)}</span>` : ''}</div>
    <div class="sub">${dir}</div>
    <div class="sub">${it.foto_ruta ? '📷 ' : ''}${esc(nombreCorto(it.anotador))} · ${esc(hace(it.anotado_en))}${v ? ` · <b style="color:#c62828">${v}</b>` : ''}</div></button>`;
}
let CQ_ITEMS = [];
// El Cuaderno se ve como «Activas»: una vista con buscador y orden (la ficha de cada anotación se abre encima)
function abrirListaCuaderno() {
  S.cqVolver = false;
  cerrarHojaSiAbierta();
  quitarMarcaCuaderno();
  cambiarVista('cuaderno');
  cargarCuaderno(false);
}
async function cargarCuaderno(mas) {
  const f = CQ.f, lista = $('#cqItems'); if (!lista) return;
  $('#cqOrden').textContent = `⇅ ${f.orden === 'desc' ? 'Más nuevas' : 'Más antiguas'}`;
  if (!mas) lista.innerHTML = '<div class="vacio">Cargando…</div>';
  try {
    if (!mas) CQ_ITEMS = [];
    const r = await rpc('cuaderno_listar', { p_orden: f.orden, p_texto: f.texto || null, p_limite: 40, p_desde: CQ_ITEMS.length });
    CQ_ITEMS = CQ_ITEMS.concat(r.items || []);
    CQ.total = r.total != null && !f.texto ? r.total : CQ.total; pintarCuaderno();
    $('#cqTitulo').textContent = `📓 Cuaderno · ${r.total} anotación${r.total === 1 ? '' : 'es'}`;
    lista.innerHTML = CQ_ITEMS.length ? CQ_ITEMS.map(htmlTarjetaCuad).join('') + (CQ_ITEMS.length < r.total ? '<button type="button" id="cqMas" class="btn btn-secundario">Ver más</button>' : '')
      : `<div class="vacio">${f.texto ? 'Ninguna anotación coincide con la búsqueda.' : 'El Cuaderno está vacío.'}</div>`;
    $$('.tarjeta', lista).forEach((b) => b.addEventListener('click', () => abrirDetalleCuaderno(CQ_ITEMS[+b.dataset.i])));
    const m = $('#cqMas', lista); if (m) m.addEventListener('click', () => cargarCuaderno(true));
  } catch (e) { lista.innerHTML = `<div class="vacio" style="color:#c62828">No se pudo cargar: ${esc(e.message)}</div>`; }
}
{
  let t = null;
  $('#cqBuscar').addEventListener('input', (e) => { CQ.f.texto = e.target.value.trim(); clearTimeout(t); t = setTimeout(() => cargarCuaderno(false), 300); });
  $('#cqOrden').addEventListener('click', () => { CQ.f.orden = CQ.f.orden === 'desc' ? 'asc' : 'desc'; cargarCuaderno(false); });
}
// ===== Cuaderno en el mapa (solo administrador): puntos y circuitos anotados, en morado =====
let cqMapaVer = false, cqMapaCtl = null, cqMapaLayer = null, cqMapaBusy = false;
try { cqMapaVer = localStorage.getItem('fa_cq_mapa') === '1'; } catch (e) { cqMapaVer = false; }
// Vinculado al botón «Cuaderno» de la barra: si ese botón está habilitado y visible, aparece el del mapa; si se oculta, desaparece y se quitan las notas
function cqMapaPuede() { const n = document.getElementById('navCuaderno'); return rol() === 'admin' && tiene('cuaderno') && !!n && !n.hidden; }
function cqMapaIniciar() {
  const b = document.getElementById('btnCuadMapa'); if (!b || !map) return;
  if (!cqMapaPuede()) { b.hidden = true; cqMapaQuitar(); return; }
  const estabaOculto = b.hidden; b.hidden = false;
  if (!cqMapaCtl) {
    cqMapaCtl = b;
    b.addEventListener('click', () => { cqMapaVer = !cqMapaVer; try { localStorage.setItem('fa_cq_mapa', cqMapaVer ? '1' : '0'); } catch (e) {} cqMapaPintarBtn(); cqMapaCargar(); });
  }
  cqMapaPintarBtn(); if (estabaOculto) cqMapaCargar();
}
function cqMapaPintarBtn() { const b = cqMapaCtl; if (b) { b.classList.toggle('activo', cqMapaVer); b.setAttribute('aria-pressed', cqMapaVer ? 'true' : 'false'); } }
function cqMapaQuitar() { if (cqMapaLayer && map) map.removeLayer(cqMapaLayer); cqMapaLayer = null; }
async function cqMapaCargar() {
  if (!map || !cqMapaCtl) return;
  if (cqMapaCtl.hidden) { cqMapaQuitar(); return; }
  if (!cqMapaVer) { cqMapaQuitar(); return; }
  if (cqMapaBusy) return; cqMapaBusy = true;
  try {
    let items = [], total = 0;
    do {
      const r = await rpc('cuaderno_listar', { p_orden: 'desc', p_limite: 100, p_desde: items.length });
      const lote = (r && r.items) || []; total = (r && r.total) || 0;
      items = items.concat(lote);
      if (!lote.length) break;
    } while (items.length < total && items.length < 2000);
    cqMapaPintar(items);
  } catch (e) { console.warn('cuaderno en el mapa', e); }
  cqMapaBusy = false;
}
function cqMapaFicha(it) {
  const dir = it.tipo === 'circuito' ? 'Circuito ' + esc(it.circuito_id ?? '') : esc(it.direccion || 'Sin dirección') + (it.llave != null ? ' · llave ' + esc(it.llave) : '');
  const cuando = new Date(it.anotado_en).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `<div class="cqm-it"><b>${esc(it.tipo_falla || '')}</b><div>${dir}</div>${it.descripcion ? `<div>“${esc(it.descripcion)}”</div>` : ''}<div class="cqm-s">Anotó ${esc(it.anotador || '—')} · ${esc(cuando)}</div><button type="button" class="cqm-inf" data-id="${esc(it.id)}">Informar esta falla</button></div>`;
}
function cqMapaPopup(lista) {
  const el = document.createElement('div'); el.className = 'cqm-pop';
  el.innerHTML = `<div class="cqm-h">📓 Cuaderno${lista.length > 1 ? ' · ' + lista.length + ' anotaciones' : ''}</div>` + lista.map(cqMapaFicha).join('');
  el.querySelectorAll('.cqm-inf').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true; b.textContent = 'Informando…';
    try {
      let insp = null;   // con una inspección activa, la falla informada desde el mapa también entra a ella (igual que desde la ficha)
      if (S.modo.tipo === 'inspeccion' && S.modo.fecha) { try { insp = (await contextoReporte()).p_inspeccion_id || null; } catch (e) { insp = null; } }
      const r = await rpc('cuaderno_informar', { p_id: b.dataset.id, p_inspeccion_id: insp });
      if (r && r.ya_no_esta) toast('Esa anotación ya no existe.');
      else if (r && r.ya_informada) toast('Ya estaba informada · OS ' + r.ot);
      else toast('Falla informada · OS ' + (r && r.ot));
      map.closePopup(); cqMapaCargar(); cargarFallas();
    } catch (e) { b.disabled = false; b.textContent = 'Informar esta falla'; toast('No se pudo informar: ' + e.message); }
  }));
  return el;
}
function cqMapaPintar(items) {
  cqMapaQuitar();
  if (!map.getPane('cqMapaPane')) { map.createPane('cqMapaPane'); map.getPane('cqMapaPane').style.zIndex = 640; }
  const capas = [], grupos = new Map();
  items.forEach(it => {
    if (it.tipo === 'circuito' && it.geo) {
      const g = L.geoJSON(it.geo, { pane: 'cqMapaPane', style: { color: '#7b3fe4', weight: 5, opacity: 0.9, dashArray: '9 7' }, pointToLayer: () => L.circleMarker([0, 0], { radius: 0, opacity: 0, fillOpacity: 0, interactive: false }) });
      g.bindPopup(() => cqMapaPopup([it]), { maxWidth: 300 });
      capas.push(g);
    }
    if (it.lat != null && it.lng != null) {   // también los circuitos llevan su pin 📓 (se agrupa con otras anotaciones en el mismo lugar)
      const k = it.lat.toFixed(5) + ',' + it.lng.toFixed(5);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(it);
    }
  });
  grupos.forEach(lista => {
    const n = lista.length;
    const ic = L.divIcon({ className: 'cqm-mk', html: `<span>📓</span>${n > 1 ? `<i>${n}</i>` : ''}`, iconSize: [30, 30], iconAnchor: [15, 15] });
    const m = L.marker([lista[0].lat, lista[0].lng], { icon: ic, pane: 'cqMapaPane' });
    m.bindPopup(() => cqMapaPopup(lista), { maxWidth: 300 });
    capas.push(m);
  });
  cqMapaLayer = L.layerGroup(capas).addTo(map);
}

// Marca anaranjada del punto o circuito de la anotación elegida (solo para ubicarla; se quita al cerrar)
let cqMarca = null;
function quitarMarcaCuaderno() { if (cqMarca && map) { map.removeLayer(cqMarca); } cqMarca = null; }
function mostrarEnMapaCuaderno(it) {
  quitarMarcaCuaderno();
  if (!map || it.lat == null || it.lng == null) return;
  const ll = [it.lat, it.lng];
  if (S.vista === 'cuaderno') S.cqVolver = true;
  if (S.vista !== 'mapa') cambiarVista('mapa');
  if (!map.getPane('cuadPane')) { map.createPane('cuadPane'); map.getPane('cuadPane').style.zIndex = 660; map.getPane('cuadPane').style.pointerEvents = 'none'; }
  const capas = [];
  if (it.tipo === 'circuito' && it.geo) {
    // todo el circuito en naranja (sin el punto central: el trazado ya lo indica)
    capas.push(L.geoJSON(it.geo, { pane: 'cuadPane', interactive: false, style: { color: '#ff8a00', weight: 7, opacity: 0.9 }, pointToLayer: (f, p) => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#ff8a00', fillOpacity: 1, pane: 'cuadPane', interactive: false }) }));
  } else {
    capas.push(L.circleMarker(ll, { radius: 22, weight: 3, color: '#ff8a00', fillColor: '#ff8a00', fillOpacity: 0.22, pane: 'cuadPane', interactive: false }),
      L.circleMarker(ll, { radius: 7, weight: 2, color: '#fff', fillColor: '#ff8a00', fillOpacity: 1, pane: 'cuadPane', interactive: false }));
  }
  cqMarca = L.layerGroup(capas).addTo(map);
  if (it.tipo === 'circuito' && it.geo && capas[0].getBounds && capas[0].getBounds().isValid()) map.fitBounds(capas[0].getBounds(), { animate: false, maxZoom: 18, paddingBottomRight: [20, Math.round(window.innerHeight * 0.45)], paddingTopLeft: [20, 20] });
  else map.setView(ll, Math.max(map.getZoom(), 18), { animate: false });
  if (!(it.tipo === 'circuito' && it.geo)) verSobreFicha(ll);
}
function abrirDetalleCuaderno(it) {
  if (!it) return;
  const puedeEliminar = it.anotado_por === S.perfil.id || rol() === 'admin';
  const dir = it.tipo === 'circuito' ? `Circuito ${esc(it.circuito_id ?? '')}` : `${esc(it.direccion || 'Sin dirección')}${it.llave != null ? ` · llave ${esc(it.llave)}` : ''}`;
  const v = venceTexto(it);
  const h = abrirHoja(`
    <h2>${esc(it.tipo_falla)} · ${esc(descCodigoCuad(it))}</h2>
    <div class="hint">${dir}</div>
    <div style="font-size:13.5px;margin-top:8px">Anotó <b>${esc(it.anotador || '—')}</b> · ${esc(new Date(it.anotado_en).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}${it.descripcion ? `<br>Comentario: “${esc(it.descripcion)}”` : ''}${v ? ` · <b style="color:#c62828">${v.toLowerCase()}</b>` : ''}</div>
    ${it.foto_ruta ? '<div id="cqFoto" class="fotos"></div>' : ''}
    <div class="cq-b3">
      <button id="cqInf" class="btn btn-primario">${ICO_CQ.ok}Informar falla</button>
      <button id="cqEd" class="btn btn-secundario">${ICO_CQ.ed}Editar falla</button>
      <button id="cqEl" class="btn btn-peligro" ${puedeEliminar ? '' : 'disabled'}>${ICO_CQ.el}Eliminar</button>
    </div>
    ${puedeEliminar ? '' : '<div class="hint" style="margin-top:8px">Solo quien la anotó o un administrador puede eliminarla.</div>'}
    <div class="cq-nota">Al informar se crea la falla con la fecha y hora de ese momento, a tu nombre, y recién ahí recibe número de OS.${S.modo.tipo === 'inspeccion' ? ' Si es válida, entra a tu inspección.' : ''}</div>`);
  mostrarEnMapaCuaderno(it);
  if (it.foto_ruta) urlFoto(it.foto_ruta).then((u) => { const c = $('#cqFoto', h); if (u && c) { c.innerHTML = `<div class="foto"><img src="${u}" alt="Foto de la anotación"></div>`; $('img', c).addEventListener('click', () => rqVisor([u], 0)); } }).catch(() => {});
  const inf = $('#cqInf', h);
  inf.addEventListener('click', ocupar(inf, async () => {
    inf.textContent = 'Informando…';
    let insp = null;
    if (S.modo.tipo === 'inspeccion' && S.modo.fecha) { try { insp = (await contextoReporte()).p_inspeccion_id || null; } catch (e) { insp = null; } }
    const r = await rpc('cuaderno_informar', { p_id: it.id, p_inspeccion_id: insp });
    S.cqVolver = false; cerrarHoja();
    if (r.ya_no_esta) toast('Esa anotación ya no existe (la informó o eliminó otra persona).', 'error');
    else if (r.ya_informada) toast(`Ya estaba informada · OS ${r.ot}${r.informante ? ' por ' + nombreCorto(r.informante) : ''}`, 'error');
    else toast(`Falla informada · OS ${r.ot}${r.estado === 'reiterada' ? ' (reiterada)' : ''}${r.en_inspeccion ? ' · en tu inspección' : ''}`, 'ok');
    cargarFallas(); cuadContar(); abrirListaCuaderno();
  }));
  $('#cqEd', h).addEventListener('click', () => editarCuaderno(it));
  const el = $('#cqEl', h);
  el.addEventListener('click', () => {
    const h2 = abrirHoja(`<h2>¿Eliminar esta anotación?</h2><div class="aviso">${esc(it.tipo_falla)} · ${dir}<br>La anotó ${esc(it.anotador || '—')}. Esta acción no se puede deshacer.</div>
      <div class="acciones"><button id="cqSi" class="btn btn-peligro">Eliminar</button><button id="cqNo" class="btn btn-secundario">Cancelar</button></div>`);
    $('#cqNo', h2).addEventListener('click', () => abrirDetalleCuaderno(it));
    const si = $('#cqSi', h2);
    si.addEventListener('click', ocupar(si, async () => {
      await rpc('cuaderno_eliminar', { p_id: it.id });
      if (it.foto_ruta && it.anotado_por === S.perfil.id) borrarFotoCuaderno(it.foto_ruta);
      toast('Anotación eliminada', 'ok'); cuadContar(); abrirListaCuaderno();
    }));
  });
}
const ICO_CQ = {
  ok: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  ed: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  el: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
};
function editarCuaderno(it) {
  const cat = it.tipo === 'circuito' ? 'circuito' : 'punto';
  let codigo = it.tipo_falla;
  const h = abrirHojaForm(`
    <h2>Editar anotación</h2>
    <div class="hint">${it.tipo === 'circuito' ? 'Circuito ' + esc(it.circuito_id ?? '') : esc(it.direccion || 'Punto') + (it.llave != null ? ' · llave ' + esc(it.llave) : '')} · no cambia el plazo de 5 días</div>
    <div id="fCuerpo"><div class="dos-col">
      <div class="col-izq"><h3>Comentario</h3><textarea id="fDesc" class="campo" placeholder="Opcional (obligatorio si eliges OTRO)">${esc(it.descripcion || '')}</textarea></div>
      <div class="col-der"><h3>Código de falla</h3>${htmlCodigos(catalogoActivo(cat, it.tipo_falla), cat)}</div>
    </div><div class="acciones fija"><button id="fGuardar" class="btn btn-primario">Guardar cambios</button></div></div>`);
  const marcar = () => $$('.codigo', h).forEach((b) => b.classList.toggle('sel', b.dataset.c === codigo));
  $$('.codigo', h).forEach((b) => b.addEventListener('click', () => { codigo = b.dataset.c; marcar(); }));
  marcar();
  const g = $('#fGuardar', h);
  g.addEventListener('click', ocupar(g, async () => {
    const desc = $('#fDesc', h).value.trim();
    if (codigo === 'OTRO' && !desc) { toast('Describe la falla.', 'error'); return; }
    await rpc('cuaderno_editar', { p_id: it.id, p_tipo_falla: codigo, p_descripcion: desc || null });
    toast('Anotación actualizada', 'ok'); abrirListaCuaderno();
  }));
}

/* ===================== REQUERIMIENTOS (solicitudes que no son fallas) =====================
   Flujo: solicitante → contratista (asigna) → cuadrilla (ejecuta) → contratista (revisa) → solicitante (visto bueno).
   Las reglas viven en la base (req_*); aquí solo se muestran las acciones que la base permite. */
const RQ_BUCKET = 'fotos-requerimientos';
const RQ_ESTADOS = {derivado:'Solicitado', asignado:'Derivado', ejecutado:'Ejecutado', revisado:'Revisado', devuelto:'Devuelto', cerrado:'Todo ok', anulado:'Anulado'};
const RQ_TXT = { crear: 'ingresó y derivó a {d}', derivar: 'derivó a {d}', asignar: 'asignó a {d}', reasignar: 'reasignó a {d}', ejecutar: 'marcó como ejecutado', no_puede: 'indicó que la cuadrilla no puede hacerlo',
  revisar: 'revisó la ejecución', devolver_a_cuadrilla: 'devolvió a la cuadrilla', cerrar: 'dio el visto bueno y cerró', rechazar: 'rechazó la ejecución', devolver_ito: 'devolvió al solicitante',
  anular: 'anuló el requerimiento', urgente_on: 'marcó como urgente', urgente_off: 'quitó la marca de urgente', comentar: 'comentó', foto_solicitud: 'agregó una foto a la solicitud',
  foto_ejecucion: 'agregó una foto de la ejecución', foto_quitada: 'quitó una foto', editar: 'editó el requerimiento', desasignar: 'quitó la asignación (sin cuadrilla)' };
const RQ_COLOR = { editar: '#6d3fc8', urgente_on: '#e23b33', anular: '#e23b33', rechazar: '#e23b33', no_puede: '#e23b33', devolver_ito: '#9a4a8a', devolver_a_cuadrilla: '#9a4a8a', cerrar: '#3a8a5c', comentar: '#8a8aa0', foto_solicitud: '#b9aed3', foto_ejecucion: '#b9aed3', foto_quitada: '#b9aed3' };
const RQ_ACC = {
  asignar: { t: 'Asignar a cuadrilla', sel: 'cuadrillas', com: 'op', cta: 'Asignar', p: 1 },
  ejecutar: { t: 'Marcar como ejecutado', com: 'op', cta: 'Marcar ejecutado', p: 1, ph: 'Qué se hizo' },
  no_puede: { t: 'No puedo hacerlo', com: 'req', cta: 'Devolver al contratista', d: 1, ph: 'Por qué no se puede hacer' },
  revisar: { t: 'Revisado: pasar a visto bueno', com: 'op', cta: 'Enviar a visto bueno', p: 1 },
  devolver_a_cuadrilla: { t: 'Devolver a la cuadrilla', com: 'req', cta: 'Devolver', ph: 'Qué falta' },
  cerrar: { t: 'Dar visto bueno y cerrar', com: 'op', cta: 'Cerrar requerimiento', p: 1 },
  rechazar: { t: 'Rechazar', com: 'req', cta: 'Rechazar y devolver', d: 1, ph: 'Por qué lo rechazas' },
  derivar: { t: 'Volver a derivar', sel: 'gestores', com: 'op', cta: 'Derivar', p: 1 },
  devolver_ito: { t: 'Devolver al solicitante', com: 'req', cta: 'Devolver', ph: 'Motivo de la devolución' },
  urgente: { t: 'Marcar urgente', directo: 1 },
  editar: { t: '✏️ Editar' },
  anular: { t: 'Anular', com: 'req', cta: 'Anular requerimiento', d: 1, ph: 'Motivo de la anulación' },
};
const RQ_ORDEN = ['asignar', 'ejecutar', 'no_puede', 'revisar', 'devolver_a_cuadrilla', 'cerrar', 'rechazar', 'derivar', 'devolver_ito', 'urgente', 'editar', 'anular'];
function rqDistTxt(r){
  if(r.dist_m == null) return '';
  const d = r.dist_m >= 1000 ? (r.dist_m / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(r.dist_m) + ' m';
  const e = r.pos_min != null && r.pos_min > 10 ? ` <small>· hace ${r.pos_min >= 60 ? Math.round(r.pos_min / 60) + ' h' : r.pos_min + ' min'}</small>` : '';
  return `<div class="rq-dist" title="Distancia en línea recta de la cuadrilla al punto">🚚 a ${d}${e}</div>`;
}
const rqClaseEst = (r) => (r.estado === 'ejecutado' || r.estado === 'revisado') ? ' rq-c-' + r.estado : '';
const RQ = { orden: 'desc', filtro: 'abiertos', texto: '', lista: [], conteos: {}, destinos: null, det: null, urls: {}, timer: null, busq: null };
const rqVe = () => !!S.perfil && tiene('req_ver');   // todos ven los requerimientos (las cuadrillas solo los suyos, lo decide la base); solo participan quienes la base indique
const rqLuzHtml = '<div class="rq-luz"><div class="rq-estela"></div><div class="rq-halo"></div><div class="rq-nucleo"></div></div>';
const rqAbierto = (r) => !['cerrado', 'anulado'].includes(r.estado);
function rqFecha(iso) {
  const d = new Date(iso), h = new Date(), p = (n) => String(n).padStart(2, '0'), hm = `${p(d.getHours())}:${p(d.getMinutes())}`;
  if (d.toDateString() === h.toDateString()) return 'Hoy ' + hm;
  const ay = new Date(h); ay.setDate(h.getDate() - 1);
  if (d.toDateString() === ay.toDateString()) return 'Ayer ' + hm;
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${hm}`;
}
function rqTeToca(r) {
  const yo = S.perfil && S.perfil.id;
  return (r.estado === 'derivado' && r.derivado_a.id === yo) || (r.estado === 'asignado' && r.asignado_a.id === yo) ||
    (r.estado === 'ejecutado' && r.derivado_a.id === yo) || ((r.estado === 'revisado' || r.estado === 'devuelto') && r.creado_por.id === yo) ||
    // el administrador da el visto bueno (revisado) aunque no sea quien creó; la revisión (ejecutado) le toca primero al gestor
    (S.perfil && S.perfil.rol === 'admin' && r.estado === 'revisado' && (r.acciones || []).includes('cerrar'));
}
function rqQueToca(r) {
  const a = r.acciones || [];
  if (r.estado === 'derivado' && a.includes('asignar')) return 'Asignar a una cuadrilla';
  if (r.estado === 'asignado' && a.includes('ejecutar')) return 'Ejecutar el trabajo';
  if (r.estado === 'ejecutado' && a.includes('revisar') && r.derivado_a.id === (S.perfil && S.perfil.id)) return 'Revisar la ejecución';
  if (r.estado === 'revisado' && a.includes('cerrar')) return 'Dar el visto bueno o rechazar';
  if (r.estado === 'devuelto' && a.includes('derivar')) return 'Volver a derivar o anular';
  return '';
}
function pintarReqNav() {
  const n = $('#navReq'); if (!n) return;
  n.hidden = !rqVe() || navOcultos().includes('navReq');
  if (n.hidden && S.vista === 'req') cambiarVista('mapa');
  ajustarNav();
}
// El botón Actualizar también recarga los requerimientos (lista, pines y tarjeta abierta) para que cambien de estado/color
async function rqRefrescar() {
  if (!S.perfil || !rqVe()) return;
  rqContar();
  try {
    if (S.vista === 'req') await rqCargar();
    else if (S.reqMapa) { RQ.lista = (await rpc('req_listar', { p_filtro: 'abiertos', p_texto: null, p_limite: 300 })) || []; rqDibujarMapa(false); }
    if (hojaAbierta && RQ.det && $('.rq-det') && !($('#rqForm') && $('#rqForm').children.length)) rqRecargarDetalle();
  } catch (e) { /* sin red */ }
}
async function rqContar() {
  if (!S.perfil || !rqVe()) return;
  try { const c = await rpc('req_conteos'); const n = (c && c.abiertos) || 0; const b = $('#rqBadge'); b.textContent = n > 99 ? '99+' : n; b.hidden = !n; } catch (e) { /* sin red o sin el SQL */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) rqContar(); });
setInterval(() => { if (!document.hidden) { rqContar(); if (S.reqMapa && !hojaAbierta) rpc('req_listar', { p_filtro: 'abiertos', p_texto: null, p_limite: 300 }).then((l) => { RQ.lista = l || []; rqDibujarMapa(false); }).catch(() => {}); } }, 120000);

async function abrirReq() {
  const nb = $('#rqNuevo'); if (nb) nb.hidden = !rqCrea();
  if (!RQ.destinos) { try { RQ.destinos = await rpc('req_destinos'); } catch (e) { RQ.destinos = { gestores: [], cuadrillas: [] }; } }
  rqCargar();
}
async function rqCargar() {
  const z = $('#rqItems');
  if (!RQ.lista.length) z.innerHTML = '<div class="rq-vacio">Cargando…</div>';
  try {
    const [l, c] = await Promise.all([rpc('req_listar', { p_filtro: RQ.filtro, p_texto: RQ.texto.trim() || null, p_limite: 300 }), rpc('req_conteos')]);
    RQ.lista = l || []; RQ.conteos = c || {};
  } catch (e) { z.innerHTML = `<div class="rq-vacio">No se pudo cargar: ${esc(e.message)}</div>`; return; }
  rqPintarLista(); rqContar();
  if (S.reqMapa && RQ.filtro === 'abiertos' && !RQ.texto.trim()) rqDibujarMapa(false);
}
function rqPintarLista() {
  const c = RQ.conteos || {};
  $('#rqSeg').innerHTML = [['abiertos', 'Activos', c.abiertos], ['cerrados', 'Cerrados', c.cerrados], ['anulados', 'Anulados', c.anulados]]
    .map(([k, t, n]) => `<button type="button" data-f="${k}" class="${RQ.filtro === k ? 'on' : ''}">${t}${n != null ? `<i>${n}</i>` : ''}</button>`).join('');
  $$('#rqSeg button').forEach((b) => b.addEventListener('click', () => { RQ.filtro = b.dataset.f; RQ.lista = []; rqCargar(); }));
  const ob = $('#rqOrden'); ob.textContent = RQ.orden === 'asc' ? '⇅ Más antiguas primero' : '⇅ Más recientes primero';
  ob.onclick = () => { RQ.orden = RQ.orden === 'asc' ? 'desc' : 'asc'; rqPintarLista(); };
  // 1.º urgentes abiertos (los que me tocan primero), 2.º los que requieren mi gestión, 3.º el resto; dentro de cada grupo, por fecha según el botón
  const prio = (r) => { const u = r.urgente && !['cerrado', 'anulado'].includes(r.estado), t = rqTeToca(r); return u ? (t ? 4 : 3) : (t ? 2 : 1); };
  const lista = [...RQ.lista].sort((a, b) => (prio(b) - prio(a)) || (RQ.orden === 'asc' ? 1 : -1) * (new Date(a.creado_en) - new Date(b.creado_en)));
  const z = $('#rqItems');
  z.innerHTML = lista.length ? lista.map((r) => {
    const urg = r.urgente && rqAbierto(r), toca = rqQueToca(r) && rqTeToca(r);
    return `<div class="rq-card${urg ? ' urg' : ''}${rqClaseEst(r)}" data-id="${esc(r.id)}">${urg ? rqLuzHtml : ''}
      <div class="rq-top"><span class="rq-cod">${esc(r.codigo)}</span>${urg ? '<span class="rq-chip rq-u">🔴 URGENTE</span>' : ''}<span class="rq-chip rq-e-${esc(r.estado)}" style="margin-left:auto;">${esc(RQ_ESTADOS[r.estado] || r.estado)}</span></div>
      <div class="rq-tipo">${esc(r.tipo_label)}</div><div class="rq-sub">${esc(r.ubicacion)}</div>
      <div class="rq-sub" style="margin-top:3px;">Solicitó ${esc(r.creado_por.nombre || '—')} · ${esc(rqFecha(r.creado_en))}${r.asignado_a.nombre ? ' · ' + esc(r.asignado_a.nombre) : ''}</div>
      ${rqDistTxt(r)}
      ${toca ? `<div class="rq-toca">👉 Te toca: ${esc(rqQueToca(r))}</div>` : ''}</div>`;
  }).join('') : `<div class="rq-vacio">${RQ.texto ? 'Ningún requerimiento coincide con la búsqueda.' : (RQ.filtro === 'abiertos' ? 'No hay requerimientos activos.' : 'No hay requerimientos en esta lista.')}</div>`;
  $$('.rq-card', z).forEach((el) => el.addEventListener('click', () => rqAbrirDetalle(el.dataset.id)));
}
$('#rqVerMapa').addEventListener('click', () => rqEntrarMapa());
$('#rqNuevo').addEventListener('click', () => rqEntrarMapa(true));
$('#chipReq').addEventListener('click', () => rqSalirMapa());
$('#rqBuscar').addEventListener('input', (e) => { RQ.texto = e.target.value; clearTimeout(RQ.busq); RQ.busq = setTimeout(rqCargar, 280); });

async function rqUrlFoto(ruta) {
  if (RQ.urls[ruta] && RQ.urls[ruta].t > Date.now()) return RQ.urls[ruta].u;
  try {
    const r = await api(`/storage/v1/object/sign/${RQ_BUCKET}/${ruta}`, { method: 'POST', body: { expiresIn: 3600 } });
    if (r && r.signedURL) { const u = SUPABASE_URL + '/storage/v1' + r.signedURL; RQ.urls[ruta] = { u, t: Date.now() + 3000000 }; return u; }
  } catch (e) { /* */ }
  return null;
}
async function rqSubirFoto(reqId, momento, blob) {
  const ruta = `${reqId}/${momento}_${crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)}.jpg`;
  const token = await tokenVigente();
  let res;
  try { res = await fetch(`${SUPABASE_URL}/storage/v1/object/${RQ_BUCKET}/${ruta}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob }); }
  catch (e) { throw new Error('Sin conexión al subir la foto. Intenta de nuevo.'); }
  if (!res.ok) throw new Error('No se pudo subir la foto (' + res.status + ').');
  try { await rpc('req_registrar_foto', { p_id: reqId, p_momento: momento, p_ruta: ruta, p_bytes: blob.size }); }
  catch (e) { fetch(`${SUPABASE_URL}/storage/v1/object/${RQ_BUCKET}/${ruta}`, { method: 'DELETE', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token } }).catch(() => {}); throw e; }
}
function rqVisor(urls, i0) {
  const us = (Array.isArray(urls) ? urls : [urls]).filter(Boolean); let i = Math.max(0, Math.min(i0 || 0, us.length - 1));
  const v = document.createElement('div'); v.className = 'rq-visor';
  v.innerHTML = `<img alt="Foto">${us.length > 1 ? '<button type="button" class="rqv-n rqv-ant" aria-label="Anterior">‹</button><button type="button" class="rqv-n rqv-sig" aria-label="Siguiente">›</button><span class="rqv-c"></span>' : ''}<button type="button" class="rqv-x" aria-label="Cerrar">✕</button>`;
  const img = $('img', v), cnt = $('.rqv-c', v);
  const ver = (k) => { i = (k + us.length) % us.length; img.src = us[i]; if (cnt) cnt.textContent = (i + 1) + ' / ' + us.length; };
  const cerrar = () => { document.removeEventListener('keydown', tecla); v.remove(); };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowRight') ver(i + 1); else if (e.key === 'ArrowLeft') ver(i - 1); };
  document.addEventListener('keydown', tecla);
  v.addEventListener('click', (e) => { if (e.target.closest('.rqv-ant')) ver(i - 1); else if (e.target.closest('.rqv-sig')) ver(i + 1); else cerrar(); });
  let x0 = null; v.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  v.addEventListener('touchend', (e) => { if (x0 == null || us.length < 2) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50) { v.dataset.sw = '1'; ver(i + (dx < 0 ? 1 : -1)); setTimeout(() => { delete v.dataset.sw; }, 350); } });
  v.addEventListener('click', (e) => { if (v.dataset.sw) e.stopImmediatePropagation(); }, true);
  ver(i); document.body.appendChild(v);
}
const RQ_MAX_FOTOS = 5;
function rqFotosHtml(fs, momento, agregar) {
  return `<div class="rq-fotos">${fs.map((f) => `<div class="rq-th"><img src="${esc(f.url || '')}" alt="Foto" data-u="${esc(f.url || '')}">${agregar && f.mia ? `<span class="rq-q" data-f="${esc(f.id)}" role="button" aria-label="Quitar foto">×</span>` : ''}</div>`).join('')}${agregar && fs.length < RQ_MAX_FOTOS ? `<button type="button" class="rq-add" data-lib="${RQ_MAX_FOTOS - fs.length}" data-m="${momento}" data-src="cam" aria-label="Tomar foto">📷</button><button type="button" class="rq-add" data-lib="${RQ_MAX_FOTOS - fs.length}" data-m="${momento}" data-src="gal" aria-label="Elegir de la galería">🖼</button>` : ''}</div>`;
}
async function rqAbrirDetalle(id) {
  RQ.id = id;
  const h = abrirHoja('<div class="rq-vacio">Cargando…</div>');
  let d;
  try { d = await rpc('req_detalle', { p_id: id }); }
  catch (e) { h.innerHTML = `<div class="rq-vacio">No se pudo abrir el requerimiento: ${esc(e.message)}</div>`; return; }
  RQ.det = d;
  await Promise.all(d.fotos.map(async (f) => { f.url = await rqUrlFoto(f.ruta); }));
  if (RQ.id !== id || !hojaAbierta) return;
  rqPintarDetalle();
}
function rqPintarDetalle() {
  const d = RQ.det, r = d.req, acc = r.acciones || [], urg = r.urgente && rqAbierto(r);
  const fSol = d.fotos.filter((f) => f.momento === 'solicitud'), fEje = d.fotos.filter((f) => f.momento === 'ejecucion');
  const puedeEje = acc.includes('subir_foto_ejecucion');
  const rondas = [...new Set(fEje.map((f) => f.ronda))].sort((a, b) => a - b);
  if (puedeEje && !rondas.includes(r.ronda)) rondas.push(r.ronda);
  const ejecBox = rondas.map((n) => {
    const fs = fEje.filter((f) => f.ronda === n), actual = n === r.ronda && puedeEje;
    return `<div class="rq-box"><b>Ejecución${rondas.length > 1 || n > 1 ? ' · intento ' + n : ''}</b>${fs.length || actual ? rqFotosHtml(fs, 'ejecucion', actual) : '<div class="rq-sub">Sin fotos</div>'}</div>`;
  }).join('');
  const botones = RQ_ORDEN.filter((k) => acc.includes(k)).map((k) => {
    const c = RQ_ACC[k], t = k === 'urgente' ? (r.urgente ? 'Quitar urgente' : '🔴 Marcar urgente') : c.t;
    return `<button type="button" class="rq-btn${c.p ? ' rq-p' : ''}${c.d ? ' rq-d' : ''}" data-a="${k}">${t}</button>`;
  }).join('');
  const tl = d.historial.map((x) => {
    const txt = esc(RQ_TXT[x.accion] || x.accion).replace('{d}', `<b>${esc(x.destino || '—')}</b>`);
    return `<div class="rq-ev" style="--c:${RQ_COLOR[x.accion] || '#6d3fc8'}"><b>${esc(x.usuario || '—')}</b> ${txt}<small>${esc(rqFecha(x.fecha))}</small>${x.comentario && x.accion !== 'crear' ? `<div class="rq-cm">${escTel(x.comentario)}</div>` : ''}</div>`;
  }).join('');
  const quien = [`Solicitó <b>${esc(r.creado_por.nombre || '—')}</b>`, r.derivado_a.nombre ? `Contratista: <b>${esc(r.derivado_a.nombre)}</b>` : '', r.asignado_a.nombre ? `Cuadrilla: <b>${esc(r.asignado_a.nombre)}</b>` : ''].filter(Boolean).join(' · ');
  const h = $('#hojaContenido');
  h.innerHTML = `<div class="rq-wrap" style="--pri:#6d3fc8;--lil:#f3eefc;--lilb:#d9ccf5;--rojo:#e23b33;--rline:#e2dcee;--rsoft:#6a607f;">
    <div class="rq-det${urg ? ' urg' : ''}${rqClaseEst(r)}">${urg ? rqLuzHtml : ''}
      <div class="rq-top"><span class="rq-cod">${esc(r.codigo)}</span>${urg ? '<span class="rq-chip rq-u">🔴 URGENTE</span>' : ''}<span class="rq-chip rq-e-${esc(r.estado)}" style="margin-left:auto;">${esc(RQ_ESTADOS[r.estado] || r.estado)}</span></div>
      <div class="rq-tipo" style="font-size:15px;">${esc(r.tipo_label)}</div>
      <div class="rq-sub">${esc(r.ubicacion)}${r.lat != null ? ` · <a href="#" id="rqMapa" style="color:var(--pri);font-weight:700;">Ver en el mapa</a>` : ''}</div>
      ${rqDistTxt(r)}
      ${r.lat != null ? `<div class="rq-acc" style="margin:8px 0 0;"><a class="rq-btn rq-ir" id="rqIr" href="${esc(urlComoLlegar([r.lat, r.lng]))}" target="_blank" rel="noopener">🧭 Cómo llegar</a></div>` : ''}
      <div class="rq-box"><b>Solicitud</b>${r.luminaria ? `<div class="rq-lumsol">💡 Luminaria solicitada: <b>${esc(r.luminaria)}</b></div>` : ''}<div class="rq-txt">${escTel(r.descripcion)}</div>${fSol.length ? rqFotosHtml(fSol, 'solicitud', false) : ''}</div>
      <div class="rq-sub">${quien}</div>${ejecBox}
      ${botones ? `<div class="rq-acc" id="rqAcc">${botones}</div><div id="rqForm"></div>` : ''}
    </div>
    <div class="rq-h5">Historial</div><div class="rq-tl">${tl}</div>
    ${acc.includes('comentar') ? `<div class="rq-form" style="margin-top:12px;"><textarea id="rqCom" rows="2" placeholder="Escribe un comentario…"></textarea><div style="margin-top:6px;"><button type="button" class="rq-btn rq-p" id="rqComBtn">Comentar</button> <span class="rq-err" id="rqComErr"></span></div></div>` : ''}</div>`;
  const ma = $('#rqMapa', h);
  if (ma) ma.addEventListener('click', async (e) => { e.preventDefault(); cerrarHoja(); detenerSeguir(); S.sinAutoSeguir = true; if (!S.reqMapa) await rqEntrarMapa(true); else cambiarVista('mapa'); if (map) setTimeout(() => { map.invalidateSize(); detenerSeguir(); map.setView([r.lat, r.lng], 19); }, 250); });
  $$('.rq-th img', h).forEach((im) => im.addEventListener('click', () => { if (!im.dataset.u) return; const g = $$('.rq-th img', im.closest('.rq-fotos')).map((x) => x.dataset.u).filter(Boolean); rqVisor(g, Math.max(0, g.indexOf(im.dataset.u))); }));
  $$('.rq-q', h).forEach((q) => q.addEventListener('click', async () => {
    if (!confirm('¿Quitar esta foto?')) return;
    try {
      const ruta = await rpc('req_quitar_foto', { p_foto: q.dataset.f });
      if (ruta) { const t = await tokenVigente(); fetch(`${SUPABASE_URL}/storage/v1/object/${RQ_BUCKET}/${ruta}`, { method: 'DELETE', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t } }).catch(() => {}); }
      await rqRecargarDetalle();
    } catch (e) { toast('No se pudo quitar: ' + e.message, 'error'); }
  }));
  $$('.rq-add', h).forEach((b) => b.addEventListener('click', () => rqPedirFoto(b.dataset.src, async (fs) => {
    const lib = +b.dataset.lib || RQ_MAX_FOTOS;
    if (fs.length > lib) toast(`Máximo ${RQ_MAX_FOTOS} fotos: se agregarán solo ${lib}.`, 'error');
    $$('.rq-add', h).forEach((x) => { x.disabled = true; });
    let falla = '';
    for (const f of fs.slice(0, lib)) { try { await rqSubirFoto(r.id, b.dataset.m, await comprimirFoto(f)); } catch (e) { falla = e.message; break; } }
    if (falla) toast(falla, 'error');
    await rqRecargarDetalle();
  })));
  $$('#rqAcc button', h).forEach((b) => b.addEventListener('click', () => rqAbrirForm(b.dataset.a)));
  const cb = $('#rqComBtn', h);
  if (cb) cb.addEventListener('click', async () => {
    const t = $('#rqCom', h).value.trim(); if (!t) { $('#rqComErr', h).textContent = 'Escribe un comentario.'; return; }
    cb.disabled = true;
    try { await rpc('req_accion', { p_id: r.id, p_accion: 'comentar', p_comentario: t }); await rqRecargarDetalle(); }
    catch (e) { $('#rqComErr', h).textContent = e.message; cb.disabled = false; }
  });
}
async function rqRecargarDetalle() {
  const d = await rpc('req_detalle', { p_id: RQ.det.req.id });
  await Promise.all(d.fotos.map(async (f) => { f.url = await rqUrlFoto(f.ruta); }));
  RQ.det = d;
  if (hojaAbierta) rqPintarDetalle();
  rqCargar();
}
function rqAbrirForm(k) {
  const c = RQ_ACC[k], r = RQ.det.req, z = $('#rqForm');
  if (k === 'urgente') { rqEjecutarAccion(k, null, null); return; }
  if (k === 'editar') {
    z.innerHTML = `<div class="rq-form"><b>Editar requerimiento</b>
      <label>Tipo</label><select id="rqEdTipo">${RQ_TIPOS.map(([v, t]) => `<option value="${v}" ${v === r.tipo ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <div id="rqEdLumBox" style="display:${r.tipo === 'luminaria' ? '' : 'none'};"><label>Luminaria solicitada</label><div id="rqEdLum"></div></div>
      <label>Solicitud</label><textarea id="rqEdDesc" rows="4"></textarea>
      <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="rq-btn rq-p" id="rqOk">Guardar cambios</button><button type="button" class="rq-btn" id="rqNo">Cancelar</button></div><div class="rq-err" id="rqErr"></div></div>`;
    $('#rqEdDesc').value = r.descripcion;
    let lumEd = r.luminaria || ''; rqLumCampo($('#rqEdLum'), lumEd, (v) => { lumEd = v; });
    $('#rqEdTipo').addEventListener('change', () => { $('#rqEdLumBox').style.display = $('#rqEdTipo').value === 'luminaria' ? '' : 'none'; });
    $('#rqNo').addEventListener('click', () => { z.innerHTML = ''; });
    $('#rqOk').addEventListener('click', async () => {
      const err = $('#rqErr'), desc = $('#rqEdDesc').value.trim(), tipo = $('#rqEdTipo').value;
      if (!desc) { err.textContent = 'Escribe la solicitud.'; return; }
      if (desc === r.descripcion && tipo === r.tipo) { err.textContent = 'No hay cambios que guardar.'; return; }
      $('#rqOk').disabled = true;
      try { await rpc('req_editar', { p_id: r.id, p_tipo: tipo, p_descripcion: desc, p_luminaria: tipo === 'luminaria' ? lumEd.trim() : null }); await rqRecargarDetalle(); toast('Requerimiento editado', 'ok'); }
      catch (e) { err.textContent = e.message; $('#rqOk').disabled = false; }
    });
    return;
  }
  const opts = c.sel ? ((RQ.destinos && RQ.destinos[c.sel]) || []) : null;
  z.innerHTML = `<div class="rq-form"><b>${esc(c.t)}</b>
    ${opts ? `<label>${c.sel === 'cuadrillas' ? 'Cuadrilla' : 'Contratista'}</label><select id="rqSel"><option value="">— Elige —</option>${c.sel === 'cuadrillas' && r.estado === 'asignado' && (r.acciones || []).includes('desasignar') ? '<option value="__sin">Sin asignación (quitar la cuadrilla)</option>' : ''}${opts.map((o) => `<option value="${esc(o.id)}" ${c.sel === 'cuadrillas' && o.id === r.asignado_a.id ? 'selected' : ''}>${esc(o.nombre)}</option>`).join('')}</select>` : ''}
    ${c.com ? `<label>${c.com === 'req' ? 'Motivo (obligatorio)' : 'Comentario (opcional)'}</label><textarea id="rqTx" rows="2" placeholder="${esc(c.ph || '')}"></textarea>` : ''}
    <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="rq-btn${c.d ? ' rq-d' : ' rq-p'}" id="rqOk">${esc(c.cta)}</button><button type="button" class="rq-btn" id="rqNo">Cancelar</button></div><div class="rq-err" id="rqErr"></div></div>`;
  $('#rqNo').addEventListener('click', () => { z.innerHTML = ''; });
  $('#rqOk').addEventListener('click', async () => {
    const sel = $('#rqSel'), tx = $('#rqTx'), err = $('#rqErr');
    if (sel && !sel.value) { err.textContent = 'Elige a quién.'; return; }
    if (c.com === 'req' && !tx.value.trim()) { err.textContent = 'Escribe el motivo.'; return; }
    $('#rqOk').disabled = true;
    if (sel && sel.value === '__sin') { await rqEjecutarAccion('desasignar', tx ? tx.value.trim() : null, null, err, $('#rqOk')); return; }
    await rqEjecutarAccion(k, tx ? tx.value.trim() : null, sel ? sel.value : null, err, $('#rqOk'));
  });
}
async function rqEjecutarAccion(k, com, dest, err, btn) {
  try { await rpc('req_accion', { p_id: RQ.det.req.id, p_accion: k, p_comentario: com || null, p_destino: dest || null }); await rqRecargarDetalle(); if (k === 'ejecutar') toast('✅ Requerimiento ejecutado correctamente'); }
  catch (e) { if (err) err.textContent = e.message; else toast(e.message, 'error'); if (btn) btn.disabled = false; }
}

/* ---- Nuevo requerimiento (desde la app) ---- */
const RQ_TIPOS = [['despeje', 'Despeje de luminaria'], ['retiro', 'Retiro de luminaria'], ['instalacion', 'Instalación de luminaria'], ['luminaria', 'Luminaria'], ['otro', 'Otro']];
const rqCrea = () => !!S.perfil && (rol() === 'admin' || tiene('req_crear'));
let LUM_CAT = null;
async function rqLumCatalogo(){
  if (LUM_CAT) return LUM_CAT;
  try{ LUM_CAT = (await rpc('luminarias_catalogo')) || []; }catch(e){ LUM_CAT = []; }
  return LUM_CAT;
}
function rqLumCampo(cont, valor, onCambio){
  cont.innerHTML = `<input type="text" class="rq-luminp" maxlength="80" autocomplete="off" placeholder="Escribe modelo o potencia (ej. VIENTO 39) o una descripción" style="width:100%;box-sizing:border-box;"><div class="rq-lumdd" style="display:none;border:1px solid var(--line);border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.14);background:#fff;max-height:220px;overflow:auto;margin-top:3px;"></div>`;
  const inp = cont.querySelector('input'), dd = cont.querySelector('.rq-lumdd'); inp.value = valor || '';
  let op = [], mk = 0;
  const txt = x => [x.modelo, x.potencia != null ? x.potencia + ' W' : '', x.tipo_lum].filter(Boolean).join(' · ');
  const lista = async () => {
    const q = inp.value.trim().toLowerCase(); if(!q){ dd.style.display = 'none'; return; }
    const cat = await rqLumCatalogo(), ps = q.split(/\s+/);
    op = cat.filter(x => { const h = (txt(x) + ' ' + x.potencia).toLowerCase(); return ps.every(p => h.includes(p)); }).slice(0, 12);
    if(mk >= op.length) mk = 0;
    dd.innerHTML = op.map((x, k) => `<div data-k="${k}" style="display:flex;gap:10px;padding:7px 10px;border-bottom:1px solid #f0f2f0;cursor:pointer;${k === mk ? 'background:#f3eefc;' : ''}"><b>${esc(x.modelo)}</b><span>${esc([x.potencia != null ? x.potencia + ' W' : '', x.tipo_lum].filter(Boolean).join(' · '))}</span><small style="margin-left:auto;color:var(--rsoft);">${x.n} en la comuna</small></div>`).join('') || '<div style="padding:8px 10px;color:var(--rsoft);">Sin coincidencias: se guardará lo que escribas.</div>';
    dd.style.display = '';
    dd.querySelectorAll('[data-k]').forEach(el => el.onmousedown = e => { e.preventDefault(); elegir(op[+el.dataset.k]); });
  };
  const elegir = x => { inp.value = txt(x); dd.style.display = 'none'; onCambio(inp.value); };
  inp.addEventListener('input', () => { mk = 0; onCambio(inp.value); lista(); });
  inp.addEventListener('keydown', e => {
    if(e.key === 'ArrowDown'){ e.preventDefault(); mk = Math.min(mk + 1, Math.max(op.length - 1, 0)); lista(); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); mk = Math.max(mk - 1, 0); lista(); }
    else if(e.key === 'Enter' && dd.style.display !== 'none' && op[mk]){ e.preventDefault(); elegir(op[mk]); }
    else if(e.key === 'Escape'){ dd.style.display = 'none'; }
  });
  inp.addEventListener('blur', () => { dd.style.display = 'none'; });
}
function rqNuevoVacio() {
  const g = (RQ.destinos && RQ.destinos.gestores) || [];
  return { tipo: 'retiro', lum: '', desc: '', descHtml: '', modo: 'catastro', q: '', res: [], gid: null, gidTxt: '', lat: null, lng: null, ubic: '', urgente: false, derivar: g.length === 1 ? g[0].id : '', fotos: [] };
}
/* ---- Editor de "Solicitud" con burbujas (solo ayuda a escribir; se guarda texto plano) ---- */
const RQ_TIPO_TXT = {despeje: 'el despeje de la luminaria', retiro: 'el retiro de la luminaria', instalacion: 'la instalación de una luminaria', luminaria: 'una luminaria', otro: 'lo siguiente'};
function rqSolBurbuja(cls, txt, k){
  const s = document.createElement('span'); s.className = 'rqsb ' + cls; s.contentEditable = 'false'; s.dataset.t = txt; if(k) s.dataset.k = k;
  s.appendChild(document.createTextNode(txt));
  if(cls === 'lum' || cls === 'tipo2'){ const x = document.createElement('i'); x.className = 'rqsx'; x.textContent = '✕'; x.setAttribute('aria-label', 'Quitar'); s.appendChild(x); }
  return s;
}
function rqSolBase(ed, tipo){
  ed.innerHTML = ''; ed.appendChild(document.createTextNode('Se solicita '));
  ed.appendChild(rqSolBurbuja('tipo', RQ_TIPO_TXT[tipo] || tipo, tipo)); ed.appendChild(document.createTextNode('\u00a0'));
}
function rqSolTexto(ed){
  let t = ''; ed.childNodes.forEach(c => { t += c.nodeType === 3 ? c.textContent : (c.dataset && c.dataset.t != null ? c.dataset.t : (c.tagName === 'BR' ? ' ' : c.textContent)); });
  return t.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();
}
function rqSolCaret(ed){
  let r = ed._r;
  if(!r || !ed.contains(r.startContainer)){ r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); }
  return r;
}
function rqSolInsertar(ed, txt){
  const sel = window.getSelection(); const r = rqSolCaret(ed);
  const frag = document.createDocumentFragment();
  frag.appendChild(rqSolBurbuja('lum', txt)); frag.appendChild(document.createTextNode('\u00a0'));
  const last = frag.lastChild;
  r.deleteContents(); r.insertNode(frag);
  const r2 = document.createRange(); r2.setStart(last, last.length); r2.collapse(true); ed.focus(); sel.removeAllRanges(); sel.addRange(r2); ed._r = r2.cloneRange();
}
function rqSolInsertarBurbuja(ed, cls, txt){
  const sel = window.getSelection(); const r = rqSolCaret(ed);
  const frag = document.createDocumentFragment(); const b = rqSolBurbuja(cls, txt);
  const prev = r.startContainer.nodeType === 3 ? r.startContainer.textContent.slice(0, r.startOffset) : (ed.lastChild && ed.lastChild.nodeType === 3 ? ed.lastChild.textContent : '');
  if(prev && !/[\s\u00a0]$/.test(prev)) frag.appendChild(document.createTextNode('\u00a0'));
  frag.appendChild(b); frag.appendChild(document.createTextNode('\u00a0'));
  const last = frag.lastChild;
  r.deleteContents(); r.insertNode(frag);
  const r2 = document.createRange(); r2.setStart(last, last.length); r2.collapse(true); sel.removeAllRanges(); sel.addRange(r2); ed._r = r2.cloneRange();
  return b;
}
function rqSolInsertarTexto(ed, txt){
  const sel = window.getSelection(); ed.focus(); sel.removeAllRanges(); sel.addRange(rqSolCaret(ed));
  const prev = rqSolTexto(ed); document.execCommand('insertText', false, (/\s$|^$/.test(prev) || ed.lastChild && ed.lastChild.nodeType === 3 && /[\s\u00a0]$/.test(ed.lastChild.textContent) ? '' : ' ') + txt + ' ');
}
function rqSolCambiarTipo(ed, tipo){
  const b = ed.querySelector('.rqsb.tipo'); if(!b) return;
  b.dataset.t = RQ_TIPO_TXT[tipo] || tipo; b.dataset.k = tipo; b.firstChild.nodeValue = b.dataset.t;
}
/* Menú de dos niveles de la burbuja: categorías → trabajos. tipo = valor del requerimiento; t = texto de la burbuja; urg = marca Urgente; ind = qué hay que indicar después */
const RQ_MENU = [
  {c: 'Típicas', it: [{tipo: 'despeje', t: 'el despeje de la luminaria', n: 'Despeje de luminaria'}, {tipo: 'retiro', t: 'el retiro de la luminaria', n: 'Retiro de luminaria'}, {tipo: 'instalacion', t: 'la instalación de una luminaria', n: 'Instalación de luminaria'}, {tipo: 'luminaria', t: 'una luminaria', n: 'Luminaria (indicar cuál)'}, {tipo: 'otro', t: 'lo siguiente', n: 'Otro'}]},
  {c: '🔴 Urgentes', it: [{tipo: 'otro', t: 'luminaria colgando', urg: 1}, {tipo: 'otro', t: 'poste energizado', urg: 1}, {tipo: 'otro', t: 'calpe colgando energizado', urg: 1}]},
  {c: 'Instalar', it: [{tipo: 'instalacion', t: 'instalar luminaria', ind: 'luminaria'}, {tipo: 'otro', t: 'instalar tapa tablero'}, {tipo: 'otro', t: 'instalar tapa escotilla'}]},
  {c: 'Retirar', it: [{tipo: 'retiro', t: 'retirar luminaria', ind: 'luminaria'}, {tipo: 'otro', t: 'retirar gancho en desuso', ind: 'vial o peatonal'}]},
  {c: 'Postes', it: [{tipo: 'otro', t: 'pintar poste'}, {tipo: 'otro', t: 'reparar base poste'}, {tipo: 'otro', t: 'enumerar poste/s'}]},
  {c: 'Calpe / caja', it: [{tipo: 'otro', t: 'tensar calpa'}, {tipo: 'otro', t: 'cambiar calpe', ind: 'tramo'}, {tipo: 'otro', t: 'afianzar caja API'}]},
  {c: 'Tapas', it: [{tipo: 'otro', t: 'cerrar tapa tablero'}, {tipo: 'otro', t: 'cerrar tapa escotilla'}]},
  {c: 'Ganchos', it: [{tipo: 'otro', t: 'retirar gancho en desuso', ind: 'vial o peatonal'}]}
];
function rqSolElegir(ed, b, w, alElegir){
  alElegir(w.tipo);                                     // fija el tipo del requerimiento (despeje / retiro / instalación / otro)
  b.dataset.t = w.t; b.firstChild.nodeValue = w.t; b.dataset.w = w.t;   // la burbuja muestra el trabajo elegido
  if(w.urg){ const u = document.getElementById('rqUrg') || document.getElementById('rnUrg'); if(u && !u.checked){ u.checked = true; u.dispatchEvent(new Event('change', {bubbles: true})); } }
  if(w.ind && w.ind !== 'luminaria'){ ed._r = null; rqSolInsertarTexto(ed, '(' + w.ind + '): '); }   // el cursor vuelve al final del texto
}
function rqSolMenu(ed, b, alElegir){
  document.querySelectorAll('.rqs-menu').forEach(m => m.remove());
  const m = document.createElement('div'); m.className = 'rqs-menu'; m.style.maxHeight = '55vh'; m.style.overflowY = 'auto';
  m.addEventListener('mousedown', e => e.preventDefault());   // los botones del menú no le quitan el foco al texto
  const nivel1 = () => {
    m.innerHTML = '';
    RQ_MENU.forEach(g => { const o = document.createElement('button'); o.type = 'button'; o.textContent = g.c + '  ›'; o.onclick = e => { e.stopPropagation(); nivel2(g); }; m.appendChild(o); });
  };
  const nivel2 = g => {
    m.innerHTML = '';
    const v = document.createElement('button'); v.type = 'button'; v.textContent = '‹ Volver · ' + g.c; v.style.fontWeight = '700'; v.style.color = '#6d3fc8'; v.onclick = e => { e.stopPropagation(); nivel1(); }; m.appendChild(v);
    g.it.forEach(w => { const o = document.createElement('button'); o.type = 'button'; o.textContent = (w.n || (w.t.charAt(0).toUpperCase() + w.t.slice(1))) + (w.ind && w.ind !== 'luminaria' ? ' (' + w.ind + ')' : ''); if(w.urg) o.style.color = '#c1443c'; if((b.dataset.w || b.dataset.t) === w.t) o.className = 'on';
      o.onclick = e => { e.stopPropagation(); m.remove(); rqSolElegir(ed, b, w, alElegir); }; m.appendChild(o); });
  };
  nivel1();
  const rb = b.getBoundingClientRect(), pr = ed.parentNode.getBoundingClientRect();
  m.style.left = Math.max(0, rb.left - pr.left) + 'px'; m.style.top = (rb.bottom - pr.top + 4) + 'px'; ed.parentNode.appendChild(m);
  setTimeout(() => document.addEventListener('click', function f(e){ if(m.contains(e.target)) return; m.remove(); document.removeEventListener('click', f); }), 0);
}
/* ed = div editable; chips = contenedor de atajos; n = estado; rpcFn = función rpc; onTipo(k) = avisa cambio de tipo */
function rqSolMontar(ed, chips, n, rpcFn, onTipo, frases){
  if(n.descHtml){ ed.innerHTML = n.descHtml; } else rqSolBase(ed, n.tipo);
  ['keyup', 'mouseup', 'input', 'blur', 'touchend'].forEach(ev => ed.addEventListener(ev, () => { const s = window.getSelection(); if(s.rangeCount && ed.contains(s.anchorNode)) ed._r = s.getRangeAt(0).cloneRange(); }));
  ed.addEventListener('keydown', e => { if(e.key === 'Enter') e.preventDefault(); });
  ed.addEventListener('mousedown', e => { if(e.target.closest('.rqsb.tipo, .rqsb.tipo2')) e.preventDefault(); });   // tocar la burbuja no enfoca el texto: el teclado no se abre hasta tocar el cuadro
  ed.addEventListener('paste', e => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text').replace(/\s+/g, ' '); document.execCommand('insertText', false, t); });
  ed.addEventListener('click', e => {
    const x = e.target.closest('.rqsx'); if(x){ const b = x.parentNode; if(b.nextSibling && b.nextSibling.nodeType === 3) b.nextSibling.nodeValue = b.nextSibling.nodeValue.replace(/^ /, ''); b.remove(); return; }
    const t2 = e.target.closest('.rqsb.tipo2'); if(t2){ e.stopPropagation(); ed.blur(); rqSolMenu(ed, t2, () => {}); return; }   // burbuja extra: solo cambia su texto, el tipo lo marca la primera
    const t = e.target.closest('.rqsb.tipo'); if(t){ e.stopPropagation(); ed.blur(); rqSolMenu(ed, t, k => { onTipo(k); }); }
  });
  if(frases){
    frases.innerHTML = '';
    const o = document.createElement('button'); o.type = 'button'; o.className = 'rqs-otro'; o.textContent = '＋ Otro trabajo'; o.onmousedown = e => e.preventDefault();
    o.onclick = () => { const b = rqSolInsertarBurbuja(ed, 'tipo2', 'otro trabajo'); ed.blur(); rqSolMenu(ed, b, () => {}); };
    frases.appendChild(o);
    const r = document.createElement('button'); r.type = 'button'; r.className = 'rqs-rei'; r.textContent = '↺ Reiniciar texto'; r.onclick = () => { const k = (ed.querySelector('.rqsb.tipo') || {dataset: {}}).dataset.k || n.tipo; rqSolBase(ed, k); ed.focus(); }; frases.appendChild(r);
  }
  chips.innerHTML = '';
  if(n.modo !== 'catastro' || !n.gid){ chips.style.display = 'none'; return; }
  chips.style.display = 'none';
  rpcFn('luminarias_punto', {p_gid: n.gid}).then(rows => {
    if(!Array.isArray(rows) || !rows.length || RQ.nuevo !== n) return;
    chips.style.display = '';
    chips.innerHTML = '<span class="rqs-h">Luminarias del punto · toca para añadir a la solicitud</span>';
    rows.forEach(r => {
      const p = r.potencia == null || r.potencia === '' ? '' : (/^\d+(\.\d+)?$/.test(String(r.potencia)) ? ' ' + r.potencia + 'W' : ' ' + r.potencia);
      const txt = [r.modelo, p.trim(), r.uso].filter(Boolean).join(' ');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rqs-chip'; b.textContent = '＋ ' + txt; b.onmousedown = e => e.preventDefault();
      b.onclick = () => rqSolInsertar(ed, txt); chips.appendChild(b);
    });
  }).catch(() => {});
}
function rqAbrirNuevo(conservar) {
  const n = RQ.nuevo = conservar && RQ.nuevo ? RQ.nuevo : rqNuevoVacio();
  const gs = (RQ.destinos && RQ.destinos.gestores) || [];
  const h = abrirHoja(`<div class="rq-wrap" style="--pri:#6d3fc8;--lil:#f3eefc;--lilb:#d9ccf5;--rojo:#e23b33;--rline:#e2dcee;--rsoft:#6a607f;">
    <div style="display:flex;align-items:center;gap:8px;margin:0 0 8px;padding-right:48px;"><h2 style="color:var(--pri);margin:0;flex:1;">Nuevo requerimiento</h2><label class="rq-urgt"><input type="checkbox" id="rnUrg" ${n.urgente ? 'checked' : ''}> 🔴 Urgente</label></div>
    <div class="rq-form">
    <label style="margin-top:0;">Solicitud</label><div class="rqs-wrap"><div id="rnDesc" class="rqs-ed" contenteditable="true" role="textbox" aria-multiline="true"></div></div><div class="rqs-hint">Toca la burbuja morada para cambiar el tipo y sigue escribiendo.</div><div id="rnSFrases" class="rqs-chips"></div>
    <div id="rnLumBox" style="display:none;"><label>Luminaria solicitada <span class="rq-req">*</span></label><div id="rnLumIn"></div></div>
    <label>Punto <span class="rq-req">*</span></label>
    <div id="rnPunto" style="margin-top:8px;"></div><div id="rnSChips" class="rqs-chips" style="display:none;"></div>
    <label>Derivar a <span class="rq-req">*</span></label><select id="rnDer"><option value="">— Elige el contratista —</option>${gs.map((g) => `<option value="${esc(g.id)}" ${n.derivar === g.id ? 'selected' : ''}>${esc(g.nombre)}</option>`).join('')}</select>
    <label>Fotos (opcional, máximo 5)</label><div id="rnFotos"></div>
    <div style="margin-top:14px;display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="rq-btn rq-p" id="rnOk">Ingresar requerimiento</button><button type="button" class="rq-btn" id="rnNo">Cancelar</button></div><div class="rq-err" id="rnErr"></div></div></div>`);
  const leer = () => { const tb = $('#rnDesc', h).querySelector('.rqsb.tipo'); n.tipo = tb ? tb.dataset.k : 'otro'; n.desc = rqSolTexto($('#rnDesc', h)); n.descHtml = $('#rnDesc', h).innerHTML; n.derivar = $('#rnDer', h).value; n.urgente = $('#rnUrg', h).checked; const q = $('#rnQ', h); if (q) n.q = q.value; const u = $('#rnUbic', h); if (u) n.ubic = u.value;  $('#rnLumBox', h).style.display = n.tipo === 'luminaria' ? '' : 'none'; };
  rqLumCampo($('#rnLumIn', h), n.lum, (v) => { n.lum = v; });
  const cambiaTipo = (k) => { rqSolCambiarTipo($('#rnDesc', h), k); n.tipo = k; leer(); };
  rqSolMontar($('#rnDesc', h), $('#rnSChips', h), n, rpc, cambiaTipo, $('#rnSFrases', h));
  leer();
  const okBtn = () => { $('#rnOk', h).disabled = !$('#rnDer', h).value; }; $('#rnDer', h).addEventListener('change', okBtn); okBtn();
  $('#rnNo', h).addEventListener('click', () => { RQ.nuevo = null; cerrarHoja(); });
  rqPintarPuntoN(h, leer); rqPintarFotosN(h);
  $('#rnOk', h).addEventListener('click', async () => {
    leer(); const err = $('#rnErr', h); err.textContent = '';
    if (!n.desc.trim()) { err.textContent = 'Escribe la solicitud.'; return; }
    if (n.tipo === 'luminaria' && !n.lum.trim()) { err.textContent = 'Indica la luminaria solicitada.'; return; }
    if (n.modo === 'catastro' && !n.gid) { err.textContent = 'Busca y elige el punto del catastro.'; return; }
    if (n.modo === 'libre' && (n.lat == null || n.lng == null)) { err.textContent = 'Marca el punto en el mapa o usa tu ubicación.'; return; }
    if (!n.derivar) { err.textContent = 'Elige a qué contratista se deriva.'; return; }
    const b = $('#rnOk', h); b.disabled = true; b.textContent = 'Ingresando…';
    let r;
    try {
      r = await rpc('req_crear', { p_tipo: n.tipo, p_descripcion: n.desc.trim(), p_punto_gid: n.modo === 'catastro' ? n.gid : null, p_lat: n.modo === 'libre' ? n.lat : null, p_lng: n.modo === 'libre' ? n.lng : null,
        p_ubicacion_texto: n.modo === 'libre' ? (n.ubic.trim() || null) : null, p_urgente: n.urgente, p_derivar_a: n.derivar, p_luminaria: n.tipo === 'luminaria' ? n.lum.trim() : null });
    } catch (e) { err.textContent = e.message; b.disabled = false; b.textContent = 'Ingresar requerimiento'; return; }
    const fallas = [];
    for (const f of n.fotos) { try { await rqSubirFoto(r.id, 'solicitud', f.blob); } catch (e) { fallas.push(e.message); } }
    RQ.nuevo = null; RQ.filtro = 'abiertos'; RQ.texto = ''; $('#rqBuscar').value = '';
    toast(`Requerimiento ${r.codigo} ingresado`, 'ok');
    if (fallas.length) toast(`Quedó ingresado, pero ${fallas.length === 1 ? 'una foto no se pudo subir' : 'algunas fotos no se pudieron subir'}: ${fallas[0]}. Agrégalas desde el detalle.`, 'error');
    await rqAbrirDetalle(r.id); rqCargar();
  });
}
function rqPintarPuntoN(h, leer) {
  const n = RQ.nuevo, z = $('#rnPunto', h);
  z.innerHTML = `${n.modo === 'catastro' ? `<div class="rq-toca" style="display:block;">✔ ${esc(n.gidTxt)}</div>` : `<a class="rq-toca" style="display:block;text-decoration:none;" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${n.lat},${n.lng}">📍 Punto libre · ${n.lat.toFixed(5)}, ${n.lng.toFixed(5)} · abrir en el mapa ↗</a>`}
    ${n.modo === 'libre' ? `<label>Dirección o referencia (opcional)</label><input type="text" id="rnUbic" maxlength="200" placeholder="Ej.: frente a la plaza Los Aromos" value="${esc(n.ubic)}" style="width:100%;box-sizing:border-box;border:1.5px solid var(--rline);border-radius:8px;padding:9px;">` : ''}`;
  if (n.modo === 'libre' && !n.ubic && !n.ubicAuto) {
    n.ubicAuto = true;
    rpc('req_direccion_cercana', { p_lat: n.lat, p_lng: n.lng }).then((r) => { const u = $('#rnUbic', h); if (r && r.direccion && u && !u.value) { u.value = n.ubic = 'Cerca de ' + r.direccion; } }).catch(() => {});
  }
}
function rqPintarFotosN(h) {
  const n = RQ.nuevo, z = $('#rnFotos', h);
  z.innerHTML = `<div class="rq-fotos">${n.fotos.map((f, i) => `<div class="rq-th"><img src="${esc(f.url)}" alt="Foto"><span class="rq-q" data-i="${i}" role="button" aria-label="Quitar foto">×</span></div>`).join('')}${n.fotos.length < RQ_MAX_FOTOS ? '<button type="button" class="rq-add" data-m="solicitud" data-src="cam" aria-label="Tomar foto">📷</button><button type="button" class="rq-add" data-m="solicitud" data-src="gal" aria-label="Elegir de la galería">🖼</button>' : ''}</div>`;
  $$('.rq-q', z).forEach((q) => q.addEventListener('click', () => { URL.revokeObjectURL(n.fotos[+q.dataset.i].url); n.fotos.splice(+q.dataset.i, 1); rqPintarFotosN(h); }));
  $$('.rq-add', z).forEach((a) => a.addEventListener('click', () => rqPedirFoto(a.dataset.src, async (fs) => {
    const lib = RQ_MAX_FOTOS - n.fotos.length;
    if (fs.length > lib) toast(`Máximo ${RQ_MAX_FOTOS} fotos: se agregarán solo ${lib}.`, 'error');
    for (const f of fs.slice(0, lib)) { try { const blob = await comprimirFoto(f); n.fotos.push({ blob, url: URL.createObjectURL(blob) }); } catch (e) { toast(e.message, 'error'); } }
    if (RQ.nuevo === n && hojaAbierta && $('#rnFotos')) rqPintarFotosN($('#hojaContenido'));
  })));
}
// Las fotos se piden con campos de archivo que viven en la página (no creados al vuelo): en Android, un campo suelto
// puede perderse mientras se usa la cámara y la foto elegida no llega nunca.
const RQ_FOTO = { cb: null };
function rqCamposFoto() {
  if ($('#rqInCam')) return;
  [['rqInCam', true], ['rqInGal', false]].forEach(([id, cap]) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.id = id; i.hidden = true; if (cap) i.setAttribute('capture', 'environment'); else i.multiple = true;
    i.addEventListener('change', () => { const fs = [...(i.files || [])]; i.value = ''; const cb = RQ_FOTO.cb; if (fs.length && cb) cb(fs); });
    document.body.appendChild(i);
  });
}
function rqPedirFoto(src, cb) { rqCamposFoto(); RQ_FOTO.cb = cb; $(src === 'cam' ? '#rqInCam' : '#rqInGal').click(); }
// Los requerimientos solo se ingresan desde «Requerimientos en el mapa»: se toca un punto del catastro o un lugar vacío
const rqIngresando = () => !!S.reqMapa && rqCrea();
function rqPreguntarIngreso(sel) {
  const esPunto = sel.gid != null;
  const txt = esPunto ? `Punto lumínico · Llave ${sel.llave ?? '—'}<br><span class="hint">${esc([sel.calle_1, sel.direccion].filter((x) => x != null && x !== '').join(' ') || 'sin dirección')}</span>` : `Lugar sin catastro<br><span class="hint">${sel.lat.toFixed(5)}, ${sel.lng.toFixed(5)}</span>`;
  const h = abrirHoja(`<div class="rq-wrap" style="--pri:#6d3fc8;--lil:#f3eefc;--lilb:#d9ccf5;--rojo:#e23b33;--rline:#e2dcee;--rsoft:#6a607f;"><h2 style="color:var(--pri);margin:0 0 6px;">Nuevo requerimiento</h2><p style="margin:0 0 12px;font-size:15px;">${txt}</p>
    <div class="rq-acc" style="margin:0;"><button type="button" class="rq-btn rq-p" id="rqSi">📋 Ingresar requerimiento aquí</button><button type="button" class="rq-btn" id="rqNoAqui">Cancelar</button></div></div>`);
  $('#rqNoAqui', h).addEventListener('click', () => cerrarHoja());
  const si = $('#rqSi', h);
  si.addEventListener('click', ocupar(si, async () => {
    if (!RQ.destinos) { try { RQ.destinos = await rpc('req_destinos'); } catch (e) { RQ.destinos = { gestores: [], cuadrillas: [] }; } }
    const n = RQ.nuevo = rqNuevoVacio();
    if (esPunto) { n.modo = 'catastro'; n.gid = sel.gid; n.gidTxt = `Llave ${sel.llave ?? '—'} · ${[sel.calle_1, sel.direccion].filter((x) => x != null && x !== '').join(' ') || 'sin dirección'}`; }
    else { n.modo = 'libre'; n.lat = sel.lat; n.lng = sel.lng; }
    rqAbrirNuevo(true);
  }));
}

/* ---- Requerimientos en el mapa: se ven los activos, se tocan para abrirlos y se sale con «Salir de requerimientos» ---- */
const RQM = { capa: null, n: 0 };
function rqIcono(r) {
  const urg = r.urgente && rqAbierto(r), toca = rqTeToca(r);
  const col = urg ? '#e23b33' : (r.estado === 'ejecutado' ? '#d9aa2b' : r.estado === 'revisado' ? '#3f9d68' : '#6d3fc8');
  return L.divIcon({ className: '', iconSize: [32, 40], iconAnchor: [16, 40], html: `<div class="rq-mk${urg ? ' urg' : ''}${!urg && (r.estado === 'ejecutado' || r.estado === 'revisado') ? ' e-' + r.estado : ''}${toca ? ' toca' : ''}"><i class="rq-ring"></i><svg width="32" height="40" viewBox="0 0 32 40" aria-hidden="true"><path d="M16 1.5C8.5 1.5 2.5 7.4 2.5 14.8 2.5 24.6 16 38.5 16 38.5S29.5 24.6 29.5 14.8C29.5 7.4 23.5 1.5 16 1.5z" fill="${col}" stroke="#fff" stroke-width="2"/><rect x="9.5" y="8" width="13" height="14" rx="2" fill="#fff"/><rect x="12.5" y="6.5" width="7" height="3.5" rx="1.3" fill="${col}" stroke="#fff" stroke-width="1"/><path d="M12 13h8M12 16h8M12 19h5" stroke="${col}" stroke-width="1.6" stroke-linecap="round"/></svg><span class="rq-cd">${esc(r.codigo)}</span></div>` });
}
function rqDibujarMapa(centrar) {
  if (!S.reqMapa || !map) return;
  if (RQM.capa) { map.removeLayer(RQM.capa); RQM.capa = null; }
  const g = L.layerGroup(); const pts = [];
  RQ.lista.filter((r) => r.lat != null && r.lng != null && rqAbierto(r) && (!RQM.solo || RQM.solo.ids.includes(r.id))).forEach((r) => {
    L.marker([r.lat, r.lng], { icon: rqIcono(r), zIndexOffset: r.urgente ? 3000 : 2000, keyboard: false }).on('click', (e) => { L.DomEvent.stopPropagation(e); rqAbrirDetalle(r.id); }).addTo(g);
    pts.push([r.lat, r.lng]);
  });
  g.addTo(map); RQM.capa = g; RQM.n = pts.length;
  pintarChipReq();
  if (centrar && pts.length) map.fitBounds(pts, { padding: [60, 60], maxZoom: 18 });
}
function pintarChipReq() {
  const c = $('#chipReq'); if (!c) return;
  c.hidden = !S.reqMapa;
  c.textContent = S.reqMapa ? `Requerimientos · ${RQM.solo ? RQM.solo.nombre + ': ' + RQM.n + ' asignado' + (RQM.n === 1 ? '' : 's') : RQM.n + ' activo' + (RQM.n === 1 ? '' : 's')}${rqCrea() && !RQM.solo ? ' · toca un punto' : ''}` : '';
}
async function rqEntrarMapa(sinCentrar) {
  S.reqMapa = true; RQ.filtro = 'abiertos'; RQ.texto = ''; $('#rqBuscar').value = '';
  cambiarVista('mapa'); pintarChipReq();
  try { const l = await rpc('req_listar', { p_filtro: 'abiertos', p_texto: null, p_limite: 300 }); RQ.lista = l || []; } catch (e) { toast('No se pudieron cargar los requerimientos: ' + e.message, 'error'); }
  setTimeout(() => { map.invalidateSize(); rqDibujarMapa(!sinCentrar); if (!sinCentrar && !RQM.n) toast('No hay requerimientos activos con ubicación.', 'ok'); }, 120);
}
function rqSalirMapa() {
  S.reqMapa = false; if (RQM.capa && map) { map.removeLayer(RQM.capa); RQM.capa = null; }
  RQM.n = 0; RQM.solo = null; pintarChipReq();
}
// Avisos (push) con ?req=<id>: abren el requerimiento
function rqIdDeUrl() {
  try {
    const u = new URL(location.href), id = u.searchParams.get('req');
    if (id) { u.searchParams.delete('req'); history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash); }
    return id && /^[\w-]{1,64}$/.test(id) ? id : null;
  } catch (e) { return null; }
}
async function rqAbrirDeAviso(id) {
  if (!id || !S.perfil || !rqVe()) return;
  cambiarVista('req'); await abrirReq(); rqAbrirDetalle(id);
}

function pintarCuadernoClicks() {
  $('#navCuaderno').addEventListener('click', abrirCuaderno);
  $('#chipCuaderno').addEventListener('click', abrirCuaderno);
}
pintarCuadernoClicks();

/* ------------------------- abrir una falla desde un aviso ------------------------- */
async function abrirFallaPorId(id, enCuad) {
  // Siempre se pide la falla actualizada: la copia en memoria puede estar vieja (p. ej. una falla recién reparada
  // aún figura como activa) y el aviso justamente llega cuando algo cambió. Si no hay red, se usa la copia local.
  let f = S.features.find((x) => x.properties.id === id);
  try {
    const geo = await rpc('fallas_geojson', { p_id: id });
    const fresca = geo && geo.features && geo.features[0];
    if (fresca) {
      fresca._c = centroGeom(fresca.geometry);
      const i = S.features.findIndex((x) => x.properties.id === id);
      if (i >= 0) S.features[i] = fresca; else S.features.push(fresca);
      S.activas = calcActivas();
      f = fresca;
      cargarFallas(); // deja el mapa y la lista al día en segundo plano
    }
  } catch (e) {
    if (e.name === 'SesionExpirada') throw e;
  }
  if (!f) { avisoDiag('no-encontrada'); toast('No se encontró la falla del aviso (puede haber sido eliminada).', 'error'); return; }
  if (enCuad) { $('#pantallaCuad').hidden = true; CU.retorno = true; $('#cuVolverBtn').hidden = false; }   // desde Cuadrillas: se abre el mapa con la falla y queda un botón para volver
  cambiarVista('mapa');
  // Entrando por un aviso el mapa se queda en la falla: sin centrado inicial en tu ubicación y sin seguimiento
  S.centrarAlFijar = false; detenerSeguir();
  if (map && f._c) map.setView(f._c, Math.max(map.getZoom(), 20), { animate: false });   // sin animación: el ajuste por la ficha se aplica después
  abrirFalla(f.properties, f.geometry);
  verSobreFicha(f._c);
}
async function avisoPendienteSW(consumir) {
  try {
    if (!window.caches) return null;
    const c = await caches.open('fm-aviso');
    const r = await c.match('pendiente');
    if (!r) return null;
    if (consumir) await c.delete('pendiente');
    const d = await r.json();
    return d && d.id && /^[\w-]{1,64}$/.test(d.id) && Date.now() - (d.t || 0) < 300000 ? d.id : null;
  } catch (e) { return null; }
}
// Igual que la falla anotada, pero para el aviso de un requerimiento (el service worker lo guarda como 'pendiente_req')
async function reqPendienteSW() {
  try {
    if (!window.caches) return null;
    const c = await caches.open('fm-aviso'), r = await c.match('pendiente_req');
    if (!r) return null;
    await c.delete('pendiente_req');
    const d = await r.json();
    return d && d.id && /^[\w-]{1,64}$/.test(d.id) && Date.now() - (d.t || 0) < 300000 ? d.id : null;
  } catch (e) { return null; }
}
async function recogerAvisoPendiente() {
  if (!S.perfil) return;
  const id = await avisoPendienteSW(true);
  if (id) { S.fallaPendiente = id; abrirPendienteDeAviso(); return; }
  const rid = await reqPendienteSW();
  if (rid && typeof rqAbrirDeAviso === 'function') rqAbrirDeAviso(rid);
}
function fallaDeUrl() {
  try {
    const u = new URL(location.href), id = u.searchParams.get('falla');
    if (id) { u.searchParams.delete('falla'); history.replaceState(history.state, '', u.pathname + (u.search || '') + u.hash); }
    return id && /^[\w-]{1,64}$/.test(id) ? id : null;
  } catch (e) { return null; }
}
// Anota qué pasó con el último aviso (se muestra en «Más») para poder ver por qué no abrió, si no abre
function avisoDiag(estado, msg) { try { localStorage.setItem('fm_aviso_diag', JSON.stringify({ t: Date.now(), estado, msg: msg || '' })); } catch (e) { /* */ } }
async function abrirPendienteDeAviso() {
  const id = S.fallaPendiente; S.fallaPendiente = null;
  if (id && S._avisoAbriendo && S._avisoAbriendo.id === id && Date.now() - S._avisoAbriendo.t < 4000) return;   // mismo aviso llegado por dos vías a la vez
  if (id) {
    S._avisoAbriendo = { id, t: Date.now() };
    try { localStorage.setItem('fm_aviso_reciente', JSON.stringify({ id, t: Date.now() })); } catch (e) { /* */ }
    // Desde ya (no cuando termine de cargar la falla): sin seguimiento ni centrado automático sobre tu ubicación
    S.sinAutoSeguir = true; S.centrarAlFijar = false; detenerSeguir();
    try {
      await abrirFallaPorId(id);
      // Si al volver desde otra app la ficha no quedó a la vista, se reintenta una vez
      if (!hojaAbierta) { await new Promise((r) => setTimeout(r, 900)); repararPantalla(); await abrirFallaPorId(id); }
      avisoDiag(hojaAbierta ? 'abierta' : 'error', hojaAbierta ? '' : 'la ficha no se abrió');
    }
    catch (e) { S._avisoAbriendo = null; avisoDiag('error', e.message); toast('No se pudo abrir la falla del aviso.', 'error'); }
  }
}
// iPhone: al volver desde otra app (con la barra «◀ Instagram») el navegador puede desplazar la página o dejar el velo oscuro
// sin ficha; se deja la pantalla en su sitio y velo y ficha siempre juntos.
function repararPantalla() {
  try {
    window.scrollTo(0, 0); document.documentElement.scrollTop = 0; document.body.scrollTop = 0;
    const hoja = $('#hoja'), velo = $('#velo');
    if (hoja && velo) {
      if (!hojaAbierta || hoja.hidden) { velo.hidden = true; if (!hojaAbierta) hoja.hidden = true; }
    }
    if (typeof map !== 'undefined' && map) map.invalidateSize();
  } catch (e) { /* */ }
}
window.addEventListener('resize', repararPantalla);
if (window.visualViewport) window.visualViewport.addEventListener('resize', repararPantalla);
async function textoDiagAviso() {
  const partes = [];
  try {
    const c = await caches.open('fm-aviso'), r = await c.match('ultimo');
    if (r) { const d = await r.json(); partes.push(`Último toque de aviso: ${fmtFechaHoraCorta(new Date(d.t).toISOString())} (${d.via === 'foco' ? 'con la app abierta' : 'con la app cerrada'})`); }
  } catch (e) { /* */ }
  try {
    const d = JSON.parse(localStorage.getItem('fm_aviso_diag') || 'null');
    if (d) partes.push(`Resultado: ${d.estado === 'abierta' ? 'falla abierta' : d.estado === 'no-encontrada' ? 'no se encontró la falla' : 'error ' + d.msg} (${fmtFechaHoraCorta(new Date(d.t).toISOString())})`);
  } catch (e) { /* */ }
  try { const t = Number(localStorage.getItem('fm_carga')); if (t) partes.push(`Última carga de la app: ${fmtFechaHoraCorta(new Date(t).toISOString())}`); } catch (e) { /* */ }
  return partes.join('\n');
}

/* ------------------------- actualización de la app ------------------------- */
// Borra copias guardadas y service worker, y recarga: deja la app idéntica a la publicada.
async function forzarActualizacion() {
  // Importante: NO se desinstala el service worker, porque eso borraría la suscripción a los avisos.
  try {
    if (window.caches) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.update();
        const nuevo = reg.installing || reg.waiting;
        if (nuevo && nuevo.state !== 'activated') await new Promise((res) => { nuevo.addEventListener('statechange', () => { if (nuevo.state === 'activated') res(); }); setTimeout(res, 8000); });
      }
    }
  } catch (e) { /* */ }
  location.reload();
}
// Compara la versión que corre con la publicada (sin usar copias guardadas) y avisa si hay una nueva.
async function revisarVersion() {
  try {
    if (S.avisoVersion) return;
    const r = await fetch('app.js?v=' + Date.now(), { cache: 'no-store' });
    const m = (await r.text()).match(/const VERSION_APP = '([^']+)'/);
    let nueva = m ? m[1] : null, hay = !!m && m[1] !== VERSION_APP;
    // Además del número de versión, se compara la copia del service worker: así avisa aunque en un cambio no se haya subido el número
    if (!hay) {
      try {
        const sw = await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' });
        const v = (await sw.text()).match(/const VERSION = '(fm-v\d+)'/);
        const claves = (await caches.keys()).filter((k) => /^fm-v\d+$/.test(k));
        if (v && claves.length && !claves.includes(v[1])) { hay = true; nueva = nueva || VERSION_APP; }
      } catch (e) { /* sin caches: se usa solo el número */ }
    }
    if (!hay) return;
    S.avisoVersion = true;
    const b = $('#avisoVersion');
    b.hidden = false;
    b.textContent = nueva && nueva !== VERSION_APP ? `Hay una versión nueva (${nueva}). Toca aquí para actualizar.` : 'Hay una actualización disponible. Toca aquí para actualizar.';
    b.onclick = () => { b.textContent = 'Actualizando…'; forzarActualizacion(); };
  } catch (e) { /* sin conexión: se revisa después */ }
}

/* ------------------------------ menú ------------------------------ */
const iniciales = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
const esIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const esStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('#btnMenu').addEventListener('click', () => {
  const ini = iniciales(S.perfil.nombre);
  const esAdminMenu = tiene('admin_usuarios') || tiene('admin_perfiles') || tiene('admin_catalogos') || tiene('admin_contratos');
  const ico = (d) => `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const chev = '<svg class="m-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
  const h = abrirHoja(`
    <div class="m-cab">
      <div class="m-avatar">${esc(ini)}</div>
      <div><div class="m-nombre">${esc(S.perfil.nombre)}</div><span class="m-pastilla">${esc(rolVisible())} · v${VERSION_APP}</span></div>
    </div>
    <div class="m-lista">
      ${S.instalar ? '<button id="mInstalar" class="btn btn-primario" style="margin:10px 0 6px;width:100%">Instalar la app en este teléfono</button>' : ''}
      ${!S.instalar && esIOS() && !esStandalone() ? '<div class="aviso">Para instalarla en iPhone: toca el botón <b>Compartir</b> de Safari y luego <b>Añadir a pantalla de inicio</b>.</div>' : ''}
      ${tiene('ubicacion_gps_compartir') ? '<div class="hint" style="margin:4px 6px 8px">📍 Tu ubicación se comparte con el administrador mientras la app está abierta.</div>' : ''}
      ${$$('#navInferior .nav-fuera').length ? '<div class="m-grupo">Accesos</div>' + filasDesborde(ico, chev) : ''}
      ${(puedeUbicacion() && !puedeCuadrillas()) || tiene('operativo_activar') ? '<div class="m-grupo">Operación</div>' : ''}
      ${puedeUbicacion() && !puedeCuadrillas() ? `<button id="mCamiones" class="m-fila"><span class="m-ico m-azul">${ico('<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>')}</span><span class="t">Camiones en el mapa</span>${chev}</button>` : ''}
      ${tiene('operativo_activar') ? `<button id="mOperativo" class="m-fila"><span class="m-ico m-ambar">${ico('<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>')}</span><span class="t">Operativo</span>${chev}</button>` : ''}
      ${esAdminMenu ? '<div class="m-grupo">Administración</div>' : ''}
      ${tiene('admin_usuarios') ? `<button id="mUsuarios" class="m-fila"><span class="m-ico m-azul">${ico('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6"/><path d="M17 11h5M19.5 8.5v5"/>')}</span><span class="t">Usuarios y permisos</span>${chev}</button>` : ''}
      ${tiene('admin_perfiles') ? `<button id="mPerfiles" class="m-fila"><span class="m-ico m-verde">${ico('<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>')}</span><span class="t">Perfiles y permisos</span>${chev}</button>` : ''}
      ${tiene('admin_catalogos') || tiene('admin_contratos') ? `<button id="mConfig" class="m-fila"><span class="m-ico m-ambar">${ico('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>')}</span><span class="t">Configuración</span>${chev}</button>` : ''}
      <div class="m-grupo">Cuenta</div>
      <button id="mPush" class="m-fila" hidden><span class="m-ico m-ambar">${ico('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 21h4"/>')}</span><span class="t">Avisos</span>${chev}</button>
      ${puedeOpcionesBarra() ? `<button id="mBarra" class="m-fila"><span class="m-ico m-azul">${ico('<rect x="3" y="15" width="18" height="5" rx="2"/><path d="M7 9h10M7 5h10"/>')}</span><span class="t">Botones de la barra</span>${chev}</button>` : ''}
      <div class="m-grupo">Apariencia</div>
      <div class="seg-tema" id="mTema">${[['auto', 'Automático'], ['claro', 'Claro'], ['oscuro', 'Oscuro']].map(([v, n]) => `<button data-t="${v}" class="${temaGuardado() === v ? 'sel' : ''}">${n}</button>`).join('')}</div>
      <button id="mActualizar" class="m-fila"><span class="m-ico m-verde">${ico('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>')}</span><span class="t">Actualizar la app</span></button>
      <div id="mDiag" class="hint" style="margin:8px 6px 0;white-space:pre-line"></div>
      <button id="mSalir" class="m-fila m-rojo"><span class="m-ico m-rojo-ico">${ico('<path d="M9 4H5v16h4"/><path d="M16 8l4 4-4 4M20 12H9"/>')}</span><span class="t">Cerrar sesión</span></button>
    </div>`);
  $('#hoja').classList.add('hoja-menu');
  h.querySelectorAll('.mDesborde').forEach((b) => b.addEventListener('click', () => { cerrarHoja(); setTimeout(() => $('#' + b.dataset.nav).click(), 60); }));
  textoDiagAviso().then((t) => { const d = $('#mDiag', h); if (d && t) d.textContent = t; });
  h.querySelectorAll('#mTema button').forEach((b) => b.addEventListener('click', () => { fijarTema(b.dataset.t); h.querySelectorAll('#mTema button').forEach((x) => x.classList.toggle('sel', x === b)); }));
  const i = $('#mInstalar', h);
  if (i) i.addEventListener('click', async () => { S.instalar.prompt(); await S.instalar.userChoice; S.instalar = null; cerrarHoja(); });
  const mp = $('#mPush', h);
  if (pushSoportado()) {
    suscripcionActual().then((sub) => {
      if (!document.body.contains(mp)) return;
      const on = Notification.permission === 'granted' && !!sub;
      mp.hidden = false; $('.t', mp).textContent = on ? 'Desactivar avisos' : 'Activar avisos';
      mp.addEventListener('click', ocupar(mp, async () => {
        if (on) { await desactivarPush(); toast('Avisos desactivados', 'ok'); } else { await activarPush(); toast('Avisos activados', 'ok'); }
        cerrarHoja();
      }));
    }).catch(() => {});
  } else if (esIOS() && !esStandalone()) {
    mp.insertAdjacentHTML('afterend', '<div class="aviso">Para recibir avisos en iPhone, primero instala la app con <b>Añadir a pantalla de inicio</b>.</div>');
  }
  const mcm = $('#mCamiones', h);
  if (mcm) mcm.addEventListener('click', () => { cerrarHoja(); mostrarCamionesMapa(); });
  const mcu = $('#mCuadrillas', h);
  if (mcu) mcu.addEventListener('click', () => abrirCuadrillas());
  const mop = $('#mOperativo', h);
  if (mop) mop.addEventListener('click', () => abrirOperativos());
  const mpf = $('#mPerfiles', h);
  if (mpf) mpf.addEventListener('click', () => abrirUsuarios('perfiles'));
  const mu = $('#mUsuarios', h);
  if (mu) mu.addEventListener('click', () => abrirUsuarios('usuarios'));
  const mba = $('#mBarra', h);
  if (mba) mba.addEventListener('click', () => abrirOpcionesBarra());
  const mcf = $('#mConfig', h);
  if (mcf) mcf.addEventListener('click', () => abrirUsuarios('config'));
  $('#mActualizar', h).addEventListener('click', () => { $('#mActualizar', h).querySelector('.t').textContent = 'Actualizando…'; forzarActualizacion(); });
  $('#mSalir', h).addEventListener('click', async () => { try { await desactivarPush(); } catch (e) { /* */ } salir(); });
});
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.instalar = e; });

/* ------------------------------ arranque ------------------------------ */
/* ---------------- Avisos de atraso (campana de la esquina superior derecha) ---------------- */
// Los genera la base cada hora; cada falla tiene un solo aviso (el del día siguiente reemplaza al anterior).
let NOTIFS = [], _campanaTimer = null;
const veCampana = () => !!S.perfil;   // todos los usuarios con sesión: ven las notificaciones que reciben
function pintarCampana() {
  const n = NOTIFS.filter((x) => !x.leida).length, b = $('#campanaBadge');
  if (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : n; }
}
async function cargarNotifs() {
  if (!veCampana()) return;
  try { NOTIFS = await select('notificaciones', 'select=id,falla_id,titulo,cuerpo,url,creado_en,leida&creado_en=gte.' + encodeURIComponent(new Date(Date.now() - 864e5).toISOString()) + '&order=creado_en.desc&limit=200') || []; }
  catch (e) { if (e.name === 'SesionExpirada') throw e; /* sin el SQL de avisos o sin red: se deja lo que hay */ }
  pintarCampana();
}
function iniciarCampana() {
  clearInterval(_campanaTimer);
  const btn = $('#btnCampana');
  if (!btn) return;
  btn.style.display = veCampana() ? '' : 'none';
  if (!veCampana()) return;
  cargarNotifs();
  _campanaTimer = setInterval(() => { if (!document.hidden) cargarNotifs(); }, 5 * 60 * 1000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.perfil && veCampana()) cargarNotifs(); });
const rqIdNotif = (u) => { const m = /[?&]req=([\w-]{1,64})/.exec(u || ''); return m ? m[1] : ''; };
let NOTIF_TAB = 'fallas';   // 'fallas' | 'req' (la pestaña de requerimientos solo la ven quienes tienen esa herramienta)
const notifsDe = (tab) => NOTIFS.filter((n) => (tab === 'req') === !!rqIdNotif(n.url));
function listaNotifsHtml() {
  const lista = rqVe() ? notifsDe(NOTIF_TAB) : NOTIFS;
  return lista.length ? lista.map((n) => `<div class="av-it${n.leida ? '' : ' nueva'}" data-id="${esc(n.id)}" data-f="${esc(n.falla_id || '')}" data-r="${esc(rqIdNotif(n.url))}" role="button" tabindex="0"><div class="tx"><b>${esc(n.titulo)}</b>${n.cuerpo ? `<span class="cu">${esc(n.cuerpo)}</span>` : ''}<small>${esc(hace(n.creado_en))}${n.falla_id ? ' · toca para verla en el mapa' : (rqIdNotif(n.url) ? ' · toca para abrir el requerimiento' : '')}</small></div></div>`).join('')
    : `<div class="u-vacio">${rqVe() && NOTIF_TAB === 'req' ? 'No hay avisos de requerimientos en las últimas 24 horas.' : 'No hay notificaciones en las últimas 24 horas.'}</div>`;
}
$('#btnCampana').addEventListener('click', async () => {
  const tabsHtml = () => rqVe() ? `<div class="av-tabs"><button type="button" data-t="fallas" class="${NOTIF_TAB === 'fallas' ? 'on' : ''}">Fallas${notifsDe('fallas').some((n) => !n.leida) ? '<i>' + notifsDe('fallas').filter((n) => !n.leida).length + '</i>' : ''}</button><button type="button" data-t="req" class="${NOTIF_TAB === 'req' ? 'on' : ''}">Requerimientos${notifsDe('req').some((n) => !n.leida) ? '<i>' + notifsDe('req').filter((n) => !n.leida).length + '</i>' : ''}</button></div>` : '';
  if (!rqVe()) NOTIF_TAB = 'fallas';
  const h = abrirHoja(`<div id="avRaiz"><div class="av-cab"><b>Notificaciones</b><div class="av-acc"><button type="button" data-a="leer">Marcar leídos</button></div></div><div id="avTabs">${tabsHtml()}</div><div id="avLista">${listaNotifsHtml()}</div></div>`);
  const repintar = () => { const l = $('#avLista', h); if (l) l.innerHTML = listaNotifsHtml(); const t = $('#avTabs', h); if (t) t.innerHTML = tabsHtml(); pintarCampana(); };
  cargarNotifs().then(repintar);
  $('#avRaiz', h).addEventListener('click', async (e) => {   // el oyente va en un contenedor que se recrea cada vez que se abre
    const a = e.target.closest('[data-a]'), it = e.target.closest('.av-it'), tb = e.target.closest('[data-t]');
    if (tb) { NOTIF_TAB = tb.dataset.t; repintar(); return; }
    try {
      if (a && a.dataset.a === 'leer') {   // marca los de la pestaña que estás viendo
        const ids = (rqVe() ? notifsDe(NOTIF_TAB) : NOTIFS).filter((n) => !n.leida).map((n) => n.id);
        if (ids.length) await api('/rest/v1/notificaciones?id=in.(' + ids.join(',') + ')', { method: 'PATCH', body: { leida: true } });
        NOTIFS.forEach((n) => { if (ids.includes(n.id)) n.leida = true; }); repintar(); return;
      }
      if (it) {
        const n = NOTIFS.find((x) => x.id === it.dataset.id);
        if (n && !n.leida) { n.leida = true; pintarCampana(); api(`/rest/v1/notificaciones?id=eq.${n.id}`, { method: 'PATCH', body: { leida: true } }).catch(() => {}); }
        cerrarHoja();
        if (it.dataset.r) rqAbrirDeAviso(it.dataset.r);
        else if (it.dataset.f) abrirFallaPorId(it.dataset.f);   // acerca el mapa a la falla y abre su ficha, igual que el aviso del celular
      }
    } catch (err) { if (err.name === 'SesionExpirada') throw err; toast('No se pudo actualizar los avisos.', 'error'); }
  });
});

/* ---------------- Atrasos (botón aparte: una fila por falla atrasada; camiones, mantenedores y admin) ---------------- */
let ATRASOS = [];
const veAtrasos = () => MODO_MANT || (S.perfil && S.perfil.rol === 'admin');
function pintarAtrasos() {
  const n = ATRASOS.filter((x) => !x.leida).length, b = $('#atrasosBadge');
  if (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : n; }
}
async function cargarAtrasos() {
  if (!veAtrasos()) return;
  try { ATRASOS = await select('notificaciones_atraso', 'select=id,falla_id,dias,mensaje,creado_en,leida&order=creado_en.desc&limit=100') || []; }
  catch (e) { if (e.name === 'SesionExpirada') throw e; }
  pintarAtrasos();
}
function listaAtrasosHtml() {
  return ATRASOS.length ? ATRASOS.map((n) => `<div class="av-it${n.leida ? '' : ' nueva'}" data-id="${esc(n.id)}" data-f="${esc(n.falla_id)}" role="button" tabindex="0"><div class="tx"><b>${esc(n.mensaje)}</b><small>${esc(hace(n.creado_en))} · toca para verla en el mapa</small></div></div>`).join('')
    : '<div class="u-vacio">No hay fallas con atraso.</div>';
}
function iniciarAtrasos() {
  clearInterval(_atrasosTimer);
  const btn = $('#btnAtrasos');
  if (!btn) return;
  btn.style.display = veAtrasos() ? '' : 'none';
  if (!veAtrasos()) return;
  cargarAtrasos();
  _atrasosTimer = setInterval(() => { if (!document.hidden) cargarAtrasos(); }, 5 * 60 * 1000);
}
let _atrasosTimer = null;
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.perfil && veAtrasos()) cargarAtrasos(); });
$('#btnAtrasos').addEventListener('click', async () => {
  const h = abrirHoja(`<div id="atRaiz"><div class="av-cab"><b>Fallas con atraso</b><div class="av-acc"><button type="button" data-a="leer">Marcar leídos</button></div></div><div id="avLista">${listaAtrasosHtml()}</div></div>`);
  const repintar = () => { const l = $('#avLista', h); if (l) l.innerHTML = listaAtrasosHtml(); pintarAtrasos(); };
  cargarAtrasos().then(repintar);
  $('#atRaiz', h).addEventListener('click', async (e) => {
    const a = e.target.closest('[data-a]'), it = e.target.closest('.av-it');
    try {
      if (a && a.dataset.a === 'leer') { await api('/rest/v1/notificaciones_atraso?leida=eq.false', { method: 'PATCH', body: { leida: true } }); ATRASOS.forEach((n) => { n.leida = true; }); repintar(); return; }
      if (it) {
        const n = ATRASOS.find((x) => x.id === it.dataset.id);
        if (n && !n.leida) { n.leida = true; pintarAtrasos(); api(`/rest/v1/notificaciones_atraso?id=eq.${n.id}`, { method: 'PATCH', body: { leida: true } }).catch(() => {}); }
        cerrarHoja();
        abrirFallaPorId(it.dataset.f);
      }
    } catch (err) { if (err.name === 'SesionExpirada') throw err; toast('No se pudo actualizar los atrasos.', 'error'); }
  });
});

async function entrarApp() {
  if (typeof L === 'undefined') throw new Error('No se pudo cargar el mapa. Revisa tu conexión y recarga la página.');
  await cargarPerfil();
  cargarLibreria();   // códigos de falla y de cierre de la Librería (sin bloquear la entrada)
  iniciarUbicacion();
  $('#pantallaLogin').hidden = true;
  $('#pantallaApp').hidden = false;
  $('#barraNombre').textContent = S.perfil.nombre;
  $('#barraAvatar').textContent = iniciales(S.perfil.nombre);
  $('#barraRol').textContent = rolVisible();
  restaurarModo();
  restaurarCuad();
  pintarModo();
  cuadContar();
  S.vista = 'mapa';
  cambiarVista('mapa');
  iniciarMapa();
  if (S.cortesGeo) pintarCortes();   // los cortes pueden haberse cargado antes de que existiera el mapa
  iniciarSuministro();
  setTimeout(() => map.invalidateSize(), 80);
  cacheBbox = null;
  // En iPhone, al tocar el aviso con la app cerrada, la dirección con la falla puede perderse: el aviso queda anotado
  // por el service worker y se recoge aquí, ya que al abrir de cero no hay ningún evento de "volver a la app".
  // Se abre ANTES de cargar todas las fallas (esa carga puede tardar o fallar y el aviso no debe depender de ella).
  if (!S.fallaPendiente) { try { const idp = await avisoPendienteSW(true); if (idp) S.fallaPendiente = idp; } catch (e) { /* */ } }
  // iPhone: si el sistema recarga la app justo después de tocar el aviso, la falla se vuelve a abrir (sin centrar en tu ubicación)
  if (!S.fallaPendiente) {
    try {
      const r = JSON.parse(localStorage.getItem('fm_aviso_reciente') || 'null');
      if (r && r.id && /^[\w-]{1,64}$/.test(r.id) && Date.now() - r.t < 25000) S.fallaPendiente = r.id;
    } catch (e) { /* */ }
  }
  try { localStorage.setItem('fm_carga', String(Date.now())); } catch (e) { /* */ }
  const habiaAviso = !!S.fallaPendiente;
  abrirPendienteDeAviso();
  if (S.reqPendiente) { const q = S.reqPendiente; S.reqPendiente = null; rqAbrirDeAviso(q); }
  await cargarFallas();
  if (!habiaAviso) restaurarBorrador();
  cargarArea(true);
  if (habiaAviso) S.sinAutoSeguir = true;
  S.centrarAlFijar = !habiaAviso;   // si se entró por un aviso, el mapa se queda en esa falla
  iniciarGPS();
  iniciarPush();
  iniciarCampana();
  iniciarAtrasos();
  revisarVersion();
  clearInterval(S.timer);
  S.timer = setInterval(() => { if (!document.hidden && !hojaAbierta) cargarFallas(); }, REFRESCO_MS);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) repararPantalla(); if (!document.hidden && S.perfil) { cargarFallas(); revisarVersion(); setTimeout(recogerAvisoPendiente, 400); } });
window.addEventListener('focus', () => { repararPantalla(); setTimeout(recogerAvisoPendiente, 400); });
window.addEventListener('pageshow', () => { repararPantalla(); setTimeout(recogerAvisoPendiente, 400); });
// Con la app ya abierta, ni el foco ni el mensaje del service worker llegan siempre (Android): se revisa el aviso anotado cada 3 s mientras la app está a la vista
setInterval(() => { if (!document.hidden && S.perfil) recogerAvisoPendiente(); }, 3000);

(async function iniciar() {
  if ('serviceWorker' in navigator && navigator.serviceWorker.addEventListener) {
    const habiaControlador = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!habiaControlador || S.recargando) return;
      S.recargando = true;
      const recargar = () => { if (!hojaAbierta) location.reload(); else setTimeout(recargar, 3000); };
      setTimeout(recargar, 1200);   // recarga en silencio (si hay una hoja abierta, espera a que la cierren)
    });
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* sin SW: la app funciona igual */ });
  S.fallaPendiente = fallaDeUrl();
  S.reqPendiente = rqIdDeUrl();
  if ('serviceWorker' in navigator && navigator.serviceWorker.addEventListener) {
    try { navigator.serviceWorker.startMessages && navigator.serviceWorker.startMessages(); } catch (e) { /* */ }
    navigator.serviceWorker.addEventListener('message', (ev) => {
      const rid = ev.data && ev.data.tipo === 'abrir-req' && ev.data.id;
      if (rid && /^[\w-]{1,64}$/.test(rid)) { reqPendienteSW(); S.reqPendiente = rid; if (S.perfil) { const q = S.reqPendiente; S.reqPendiente = null; rqAbrirDeAviso(q); } return; }
      const id = ev.data && ev.data.tipo === 'abrir-falla' && ev.data.id;
      if (!id || !/^[\w-]{1,64}$/.test(id)) return;
      S.fallaPendiente = id;
      avisoPendienteSW(true); // ya llegó el mensaje directo: se descarta la copia anotada
      if (S.perfil) abrirPendienteDeAviso();
    });
  }
  cargarSesion();
  if (!sesion) { mostrarLogin(); return; }
  try { await entrarApp(); } catch (e) {
    if (e.name === 'SesionExpirada') mostrarLogin(e.message); else mostrarLogin(e.message);
  }
})();
