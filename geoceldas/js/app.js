import * as L from '../vendor/leaflet/leaflet.js';
import * as N from './nucleo.js';
import * as M from './mapas.js';
import { casos, cache } from './almacen.js';
import * as I from './informes.js';
import { Asistente, contrastar } from './ia.js';
import * as Loc from './local.js';

const $ = (s) => document.querySelector(s), esc = N.esc;
const COLORES = ['#1f6fb4', '#c2410c', '#6d3fb0', '#0b7a4b', '#b0246b', '#8a6a00', '#33566b', '#7a3b1d'];
const E = { caso: null, solapa: 'celdas', filtro: {}, sitio: null, celda: null, cursor: null, limite: 300, candidatos: [], ubicando: null, lote: null };
const ESCRITORIO = location.protocol === 'app:';

// ---------- Utilidades ----------
let tt;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('ver'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('ver'), 4200); }
const dlg = $('#dlg');
function dialogo(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); return dlg; }
function confirmar(texto, si = 'Aceptar', peligro = false) {
  return new Promise((ok) => {
    dialogo(`<h2>Confirmar</h2><p class="pre">${esc(texto)}</p><div class="pie"><button value="0" data-c="0">Cancelar</button><button class="${peligro ? 'peligro' : 'principal'}" data-c="1">${esc(si)}</button></div>`);
    let r = false;
    dlg.querySelectorAll('[data-c]').forEach((b) => { b.onclick = () => { r = b.dataset.c === '1'; dlg.close(); }; });
    dlg.addEventListener('close', () => ok(r), { once: true });
  });
}
const fecha = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : '';
const plural = (n, a, b = a + 's') => `${n} ${n === 1 ? a : b}`;
const registros = () => N.filtrar(E.caso, E.filtro);
const lineas = () => [...new Set(E.caso.registros.map((r) => r.linea))];
const colorLinea = (l) => COLORES[Math.max(0, lineas().indexOf(l)) % COLORES.length];
let tg;
async function guardarYa() { clearTimeout(tg); tg = null; if (E.caso) try { await casos.guardar(E.caso); } catch (e) { toast('No se pudo guardar el caso: ' + e.message); } }
function guardar() { clearTimeout(tg); tg = setTimeout(guardarYa, 150); }
document.addEventListener('visibilitychange', () => { if (document.hidden && tg) guardarYa(); });

function bajar(nombre, contenido, tipo) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo })); a.download = nombre.replace(/[\\/:*?"<>|]+/g, '-'); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
async function sha256(buf) {
  if (!crypto.subtle) return 'no disponible';
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------- Mapa ----------
const mapa = L.map('mapa', { zoomControl: false }).setView([-38.4, -63.6], 4);
L.control.zoom({ position: 'topright', zoomInTitle: 'Acercar', zoomOutTitle: 'Alejar' }).addTo(mapa);
L.control.scale({ imperial: false }).addTo(mapa);
const fondos = {
  Calles: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { crossOrigin: 'anonymous', maxZoom: 19, attribution: '© OpenStreetMap' }),
  Satélite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { crossOrigin: 'anonymous', maxZoom: 19, attribution: 'Imágenes © Esri, Maxar, Earthstar Geographics' }),
  'Oficial IGN': L.tileLayer('https://wms.ign.gob.ar/geoserver/gwc/service/tms/1.0.0/capabaseargenmap@EPSG%3A3857@png/{z}/{x}/{y}.png', { crossOrigin: 'anonymous', tms: true, maxZoom: 18, attribution: '© Instituto Geográfico Nacional' }),
};
fondos.Calles.addTo(mapa);
const capa = { sectores: L.layerGroup().addTo(mapa), recorrido: L.layerGroup().addTo(mapa), antenas: L.layerGroup().addTo(mapa), puntos: L.layerGroup().addTo(mapa), candidatos: L.layerGroup().addTo(mapa) };
L.control.layers(fondos, { 'Cobertura de celdas': capa.sectores, 'Secuencia entre antenas': capa.recorrido, 'Puntos de interés': capa.puntos }).addTo(mapa);
const leyenda = L.control({ position: 'bottomright' });
leyenda.onAdd = () => { const d = L.DomUtil.create('div', 'leyenda'); L.DomEvent.disableClickPropagation(d); leyenda.el = d; return d; };
leyenda.addTo(mapa);
new ResizeObserver(() => mapa.invalidateSize()).observe($('#mapa'));

const icono = (clase, color) => L.divIcon({ className: 'etq ' + clase, html: `<div${color ? ` style="--c:${color}"` : ''}></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });
const estado = (s) => !N.ubicado(s) ? ['falta', 'Sin ubicar'] : s.verificado ? ['bien', `Verificada. ${N.PRECISION[s.precision]}`] : ['duda', `Sin verificar. ${N.PRECISION[s.precision]} (${s.fuente})`];

function dibujar() {
  for (const k in capa) capa[k].clearLayers();
  const c = E.caso; if (!c) return;
  const regs = registros(), act = E.cursor == null ? null : regs[E.cursor];
  const usos = {};
  for (const r of regs) for (const id of r.celdas) ((usos[id] ||= {})[r.linea] ??= 0, usos[id][r.linea]++);
  const activas = new Set(act ? act.celdas : []);
  const colorSitio = {};
  for (const id in usos) {
    const cel = c.celdas[id], s = c.sitios[cel.sitio];
    if (!N.ubicado(s)) continue;
    const dom = act && activas.has(id) ? act.linea : Object.entries(usos[id]).sort((a, b) => b[1] - a[1])[0][0];
    const color = colorLinea(dom), fuerte = activas.has(id) || (!act && E.celda === id), suave = act && !activas.has(id);
    colorSitio[s.id] ||= color; if (activas.has(id)) colorSitio[s.id] = color;
    L.polygon(N.contorno(s, cel), { color, weight: fuerte ? 3 : 1.5, opacity: suave ? 0.25 : 1, fillColor: color, fillOpacity: fuerte ? 0.32 : suave ? 0.04 : 0.14, dashArray: s.verificado ? null : '6 5', smoothFactor: 0.3 })
      .bindTooltip(`<b>${esc(cel.codigo)}</b> ${esc(cel.tec)}<br>${N.esOmni(cel) ? 'Omnidireccional' : `Azimut ${esc(cel.azimut)}°, apertura ${esc(cel.apertura)}°`}<br>Radio ${esc(cel.radio)} km<br>${plural(Object.values(usos[id]).reduce((a, b) => a + b, 0), 'registro')}`, { sticky: true })
      .on('click', (ev) => { if (!E.ubicando) { L.DomEvent.stop(ev); elegir(s.id, id); } }).addTo(capa.sectores);
    if (!N.esOmni(cel)) { const p = N.destino(s, cel.azimut, cel.radio); L.polyline([[s.lat, s.lon], [p.lat, p.lon]], { color, weight: fuerte ? 3 : 1.5, opacity: suave ? 0.25 : 0.9, interactive: false }).addTo(capa.sectores); }
  }
  for (const s of Object.values(c.sitios)) {
    if (!N.ubicado(s) || (!colorSitio[s.id] && E.sitio !== s.id)) continue;
    const m = L.marker([s.lat, s.lon], { icon: icono(s.verificado ? '' : 'duda', colorSitio[s.id]), draggable: E.sitio === s.id, title: N.dirTexto(s), zIndexOffset: E.sitio === s.id ? 900 : 0 })
      .on('click', () => elegir(s.id)).addTo(capa.antenas);
    m.on('dragend', () => { const p = m.getLatLng(); cambiarSitio(s.id, { lat: +p.lat.toFixed(6), lon: +p.lng.toFixed(6), precision: 'manual', fuente: 'Marcador movido en el mapa', detalle: '', verificado: false }); });
  }
  // Secuencia: une antenas en orden temporal. No es el camino que hizo el teléfono.
  const hasta = act ? regs.slice(0, E.cursor + 1) : regs, tray = {};
  for (const r of hasta) { const s = c.sitios[c.celdas[r.celdas[0]].sitio]; if (N.ubicado(s)) { const t = (tray[r.linea] ||= []); if (t.at(-1) !== s) t.push(s); } }
  for (const l in tray) if (tray[l].length > 1) L.polyline(tray[l].map((s) => [s.lat, s.lon]), { color: colorLinea(l), weight: 2, opacity: 0.75, dashArray: '2 7', interactive: false }).addTo(capa.recorrido);
  for (const p of c.puntos) L.marker([p.lat, p.lon], { icon: icono('punto') }).bindTooltip(esc(p.nombre)).addTo(capa.puntos);
  for (const [i, k] of E.candidatos.entries()) L.marker([k.lat, k.lon], { icon: icono('osm'), zIndexOffset: 1000 }).bindTooltip(`${esc(k.nombre || k.detalle)}<br>Clic para usar esta ubicación`).on('click', () => usarCandidato(i)).addTo(capa.candidatos);
  const vis = new Set(regs.map((r) => r.linea));
  leyenda.el.hidden = !vis.size;
  leyenda.el.innerHTML = [...vis].slice(0, 8).map((l) => `<div><i style="background:${colorLinea(l)}"></i>${esc(l)}</div>`).join('') + (vis.size > 8 ? `<div>y ${vis.size - 8} más</div>` : '') + '<div><i class="r"></i>Antena sin verificar</div>';
}
function encuadrar(ids) {
  const c = E.caso, pts = [];
  const cel = ids ? ids.map((i) => c.celdas[i]) : [...new Set(registros().flatMap((r) => r.celdas))].map((i) => c.celdas[i]);
  for (const x of cel) { const s = c.sitios[x.sitio]; if (N.ubicado(s)) pts.push(...N.contorno(s, x)); }
  if (!ids) for (const p of c.puntos) pts.push([p.lat, p.lon]);
  if (pts.length) mapa.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
}

// ---------- Panel ----------
function pintar() {
  const c = E.caso;
  $('#btn-caso').textContent = c.nombre;
  document.querySelectorAll('#lateral nav button').forEach((b) => b.setAttribute('aria-selected', b.dataset.v === E.solapa));
  pintarFiltros(); pintarTiempo(); dibujar();
  $('#panel').innerHTML = { celdas: panelCeldas, registros: panelRegistros, puntos: panelPuntos, bitacora: panelBitacora }[E.solapa]();
}
function panelCeldas() {
  const c = E.caso;
  if (!c.registros.length) return `<div class="vacio"><h2>Empezá con un informe</h2><p>Pegá los renglones o cargá un archivo Excel, CSV o de texto. GeoCeldas lee cada celda, busca la antena por su dirección y dibuja el sector.</p><div class="fila"><button class="principal" data-a="importar">Importar registros</button><button data-a="manual">Cargar dato por dato</button><button data-a="ejemplo">Ver un ejemplo</button></div></div>`;
  const regs = registros(), u = N.resumen(c, regs).usos, faltan = Object.values(c.sitios).filter((s) => !N.ubicado(s)).length;
  const sitios = Object.values(c.sitios).map((s) => ({ s, cs: Object.values(c.celdas).filter((x) => x.sitio === s.id && u[x.id]) })).filter((x) => x.cs.length || x.s.id === E.sitio)
    .map((x) => ({ ...x, n: x.cs.reduce((a, k) => a + u[k.id], 0) })).sort((a, b) => b.n - a.n);
  let h = '';
  if (E.lote) h += `<div class="nota">Buscando antenas: ${E.lote.i} de ${E.lote.n} <button data-a="parar">Detener</button></div>`;
  else if (faltan) h += `<div class="nota"><p>${plural(faltan, 'antena')} sin ubicar.</p><button class="principal" data-a="ubicar-todas">Buscar en mapas</button></div>`;
  h += `<p class="mudo">${plural(regs.length, 'registro')} en ${plural(sitios.length, 'antena')}</p>`;
  for (const { s, cs } of sitios) {
    const [k, t] = estado(s), act = s.id === E.sitio;
    h += `<div class="sitio${act ? ' activo' : ''}" data-s="${esc(s.id)}"><button class="dir" data-a="sitio" data-id="${esc(s.id)}" aria-expanded="${act}">${esc(N.dirTexto(s))}</button><div class="est ${k}">${esc(t)}</div>`;
    h += cs.map((x) => `<button class="celda" data-a="celda" data-id="${esc(x.id)}"><i style="background:${colorLinea(regs.find((r) => r.celdas.includes(x.id)).linea)}"></i><span><b>${esc(x.codigo)}</b> ${esc(x.tec)} · ${N.esOmni(x) ? 'omni' : esc(x.azimut) + '°'} · ${esc(x.radio)} km</span><span>${u[x.id]}</span></button>`).join('');
    if (act) h += ficha(s);
    h += '</div>';
  }
  return h;
}
function ficha(s) {
  const c = E.caso, x = c.celdas[E.celda]?.sitio === s.id ? c.celdas[E.celda] : null, ok = N.ubicado(s), id = esc(s.id);
  return `<div class="ficha">
  <div class="fila"><button data-a="buscar" data-id="${id}">Buscar dirección</button>${ok ? `<button data-a="cercanas" data-id="${id}">Antenas cercanas</button>` : ''}<button data-a="marcar" data-id="${id}">Marcar en el mapa</button></div>
  ${E.candidatos.length ? `<div><b>Resultados</b><ul class="lista">${E.candidatos.map((k, i) => `<li>${esc(k.nombre || k.detalle)}${k.operador && k.operador !== k.nombre ? ' (' + esc(k.operador) + ')' : ''}<br><span class="mudo">${k.osm ? 'OpenStreetMap' : esc(N.PRECISION[k.precision] + ', ' + k.fuente)}${ok ? ', a ' + Math.round(N.distancia(s, k) * 1000) + ' m' : ''}</span> <button data-a="usar" data-i="${i}">Usar</button></li>`).join('')}</ul></div>` : ''}
  <form data-f="coord" data-id="${id}"><label class="ancho">Latitud, longitud <input name="coord" value="${ok ? esc(s.lat + ', ' + s.lon) : ''}" placeholder="-33.0725, -60.5790"></label><button>Guardar coordenadas</button></form>
  ${s.detalle ? `<p class="mudo">${esc(s.detalle)}</p>` : ''}
  <div class="fila">${ok ? `<button class="${s.verificado ? '' : 'principal'}" data-a="verificar" data-id="${id}">${s.verificado ? 'Quitar verificación' : 'Marcar como verificada'}</button><a href="${M.enlaceStreetView(s)}" target="_blank" rel="noopener noreferrer">Street View</a>` : ''}<a href="${M.enlaceGoogle(s)}" target="_blank" rel="noopener noreferrer">Google Maps</a></div>
  ${x ? `<form data-f="celda" data-id="${esc(x.id)}"><b class="ancho">Sector ${esc(x.codigo)}</b>
    <label>Azimut (°) <input name="azimut" type="number" min="0" max="359.9" step="any" value="${esc(x.azimut ?? '')}"></label><label>Apertura (°) <input name="apertura" type="number" min="1" max="360" step="any" required value="${esc(x.apertura)}"></label><label>Radio (km) <input name="radio" type="number" min="0.01" max="100" step="any" required value="${esc(x.radio)}"></label>
    <label class="tilde"><input type="checkbox" name="omni"${x.omni ? ' checked' : ''}> Omnidireccional</label><button>Aplicar</button>
    <p class="mudo ancho">En el informe: azimut ${esc(x.azimutInf ?? 'sin dato')}, radio ${esc(x.radioInf ?? 'sin dato')} km. La apertura es un supuesto.${x.azimutInf === 0 ? ' Azimut 0 puede ser norte o antena omnidireccional.' : ''}</p></form>` : '<p class="mudo">Elegí una celda de la lista para editar su sector.</p>'}
  </div>`;
}
function panelRegistros() {
  const regs = registros(), al = {};
  if (!E.caso.registros.length) return '<p class="mudo">Todavía no hay registros.</p><button data-a="manual">Cargar dato por dato</button>';
  for (const s of N.saltos(E.caso, regs)) if (s.alerta) al[s.a] = s;
  const n = Object.keys(al).length;
  const sel = regs[E.cursor];
  return `<div class="fila"><span class="mudo" style="flex:1">${plural(regs.length, 'registro')} de ${E.caso.registros.length}</span>${sel?.manual ? `<button class="peligro" data-a="quitar-manual" data-id="${esc(sel.id)}">Quitar ${esc(sel.id)}</button>` : ''}<button data-a="manual">Agregar registro</button></div>` + (n ? `<p class="nota">${plural(n, 'traslado')} a más de ${N.VELOCIDAD_ALERTA} km/h entre registros seguidos. Revisá ubicaciones, horarios o uso simultáneo.</p>` : '') +
    regs.slice(0, E.limite).map((r, i) => {
      const c = E.caso.celdas[r.celdas[0]], s = al[r.id];
      return `<button class="reg${E.cursor === i ? ' activo' : ''}" data-a="registro" data-i="${i}" title="${esc(r.crudo)}"><i style="background:${colorLinea(r.linea)}"></i><b>${fecha(r.inicio)}</b><span>${esc(r.id)}</span><small>${esc(r.tipo)}${r.manual ? ' (a mano)' : ''} · ${esc(r.linea)}${r.contraparte ? ' con ' + esc(r.contraparte) : ''}${r.duracion && !/^[0:]+$/.test(r.duracion) ? ' · ' + esc(r.duracion) : ''}</small><small>${esc(r.celdas.map((k) => E.caso.celdas[k].codigo).join(' / '))} · ${esc(c.localidad || c.provincia)}</small>${s ? `<small class="est duda">${s.minKm.toFixed(1)} km como mínimo en ${s.minutos.toFixed(1)} min</small>` : ''}</button>`;
    }).join('') + (regs.length > E.limite ? '<p><button data-a="mas">Mostrar más</button></p>' : '');
}
function panelPuntos() {
  const c = E.caso;
  return `<p>Marcá un lugar relevante, como un domicilio o el sitio del hecho, y mirá qué celdas lo cubren.</p><form data-f="punto" class="fila"><input name="nombre" placeholder="Nombre" required style="flex:1 1 100%"><input name="lugar" placeholder="Dirección o latitud, longitud" style="flex:1"><button class="principal">Agregar</button></form><p class="mudo">Si dejás el lugar vacío, lo elegís en el mapa.</p><ul class="lista">` +
    c.puntos.map((p) => {
      const cub = Object.values(c.celdas).filter((x) => N.ubicado(c.sitios[x.sitio]) && N.dentro(c.sitios[x.sitio], x, p));
      return `<li><b>${esc(p.nombre)}</b> <span class="mudo">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}</span><br>${cub.length ? 'Dentro de la cobertura nominal de ' + cub.map((x) => `${esc(x.codigo)} (a ${N.distancia(c.sitios[x.sitio], p).toFixed(2)} km)`).join(', ') : 'Fuera de la cobertura nominal de todas las celdas ubicadas'}<div class="fila"><button data-a="ver-punto" data-id="${esc(p.id)}">Ver</button><button class="peligro" data-a="borrar-punto" data-id="${esc(p.id)}">Quitar</button></div></li>`;
    }).join('') + '</ul>';
}
function panelBitacora() {
  const c = E.caso, sin = c.lotes.flatMap((l) => l.noLeidos.map((x) => ({ ...x, l })));
  return (sin.length ? `<details class="nota"><summary>${plural(sin.length, 'renglón', 'renglones')} sin leer</summary><ul class="lista">${sin.slice(0, 300).map((x) => `<li><span class="mudo">${esc(x.l.id)}, renglón ${esc(x.renglon)}</span><br>${esc(x.texto)}</li>`).join('')}</ul></details>` : '') +
    `<h3>Archivos importados</h3><ul class="lista">${c.lotes.map((l) => `<li><b>${esc(l.id)}</b> ${esc(l.nombre)}<br>${plural(+l.agregados, 'registro')}, ${esc(l.repetidos)} repetidos omitidos<br><span class="mudo">SHA-256 ${esc(l.sha256)}</span></li>`).join('') || '<li class="mudo">Ninguno</li>'}</ul><br><h3>Cambios</h3><ul class="lista">${c.bitacora.slice(-300).reverse().map((b) => `<li><span class="mudo">${esc(new Date(b.t).toLocaleString('es-AR'))} · ${esc(b.quien)}</span><br>${esc(b.accion)}</li>`).join('')}</ul>`;
}

// ---------- Filtros y tiempo ----------
const form = $('#filtros');
for (const n of ['horaDesde', 'horaHasta']) form[n].innerHTML = '<option value="">--</option>' + Array.from({ length: 24 }, (_, i) => `<option value="${i}">${String(i).padStart(2, '0')}</option>`).join('');
function pintarFiltros() {
  form.linea.innerHTML = '<option value="">Todas</option>' + lineas().map((l) => `<option>${esc(l)}</option>`).join('');
  for (const k of ['linea', 'desde', 'hasta', 'horaDesde', 'horaHasta']) form[k].value = E.filtro[k] ?? '';
}
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('change', () => {
  const h = (v) => v === '' ? null : +v, iso = (v) => v && v.length === 16 ? v + ':00' : v;
  aplicarFiltro({ linea: form.linea.value, desde: iso(form.desde.value), hasta: iso(form.hasta.value), horaDesde: h(form.horaDesde.value), horaHasta: h(form.horaHasta.value) });
});
function aplicarFiltro(f) { parar(); E.filtro = Object.fromEntries(Object.entries(f).filter(([, v]) => v != null && v !== '')); E.cursor = null; E.limite = 300; pintar(); encuadrar(); }
let reloj;
function parar() { clearInterval(reloj); reloj = null; $('#btn-play').textContent = '▶'; $('#btn-play').setAttribute('aria-label', 'Reproducir la secuencia'); }
function pintarTiempo() {
  const r = registros(), cur = $('#cursor');
  if (E.cursor != null && E.cursor >= r.length) E.cursor = null;
  cur.max = Math.max(0, r.length - 1); cur.value = E.cursor ?? cur.max; cur.disabled = $('#btn-play').disabled = !r.length;
  $('#btn-todo').disabled = E.cursor == null;
  const a = r[E.cursor];
  $('#momento').textContent = a ? `${fecha(a.inicio)} · ${a.linea}` : r.length ? `${fecha(r[0].inicio)} a ${fecha(r.at(-1).inicio).slice(r[0].inicio.slice(0, 10) === r.at(-1).inicio.slice(0, 10) ? 11 : 0)}` : 'Sin registros';
}
function irA(i, encuadre) { E.cursor = i; pintar(); const r = registros()[i]; if (r && encuadre) encuadrar(r.celdas); if (E.solapa === 'registros') $('.reg.activo')?.scrollIntoView({ block: 'nearest' }); }
$('#cursor').addEventListener('input', (e) => { parar(); irA(+e.target.value); });

// ---------- Sitios ----------
function elegir(sitio, celda = null) { if (E.sitio !== sitio) E.candidatos = []; E.sitio = sitio; E.celda = celda; E.solapa = 'celdas'; pintar(); [...document.querySelectorAll('.sitio')].find((x) => x.dataset.s === sitio)?.scrollIntoView({ block: 'nearest' }); }
function cambiarSitio(id, datos, quien = 'usuario') {
  const s = E.caso.sitios[id], antes = N.ubicado(s) ? `${s.lat}, ${s.lon}` : 'sin ubicar';
  Object.assign(s, datos);
  N.anotar(E.caso, `Ubicación de ${N.dirTexto(s)}: ${antes} → ${s.lat}, ${s.lon}. ${N.PRECISION[s.precision]}. ${[s.fuente, s.detalle].filter(Boolean).join('. ')}`, quien);
  guardar(); pintar();
}
function ajustarCeldas(ids, k, motivo, quien = 'usuario') {
  for (const id of ids) Object.assign(E.caso.celdas[id], k);
  N.anotar(E.caso, `Celdas ${ids.map((i) => E.caso.celdas[i].codigo).join(', ')}: ${Object.entries(k).map(([a, b]) => a + ' = ' + (b ?? 'sin dato')).join(', ')}. ${motivo}`, quien);
  guardar(); pintar();
}
function usarCandidato(i) {
  const k = E.candidatos[i], s = E.caso.sitios[E.sitio]; if (!k || !s) return;
  E.candidatos = [];
  cambiarSitio(s.id, k.osm ? { lat: k.lat, lon: k.lon, precision: 'mapa', fuente: 'OpenStreetMap ' + k.osm, detalle: k.nombre, verificado: false } : { lat: k.lat, lon: k.lon, precision: k.precision, fuente: k.fuente, detalle: k.detalle, verificado: false });
  encuadrar(Object.values(E.caso.celdas).filter((x) => x.sitio === s.id).map((x) => x.id));
}
async function ubicarTodas() {
  const caso = E.caso, l = Object.values(caso.sitios).filter((s) => !N.ubicado(s)), errores = new Set(); let ok = 0, vio = 0;
  const lote = E.lote = { i: 0, n: l.length, seguir: true }; pintar();
  for (const s of l) {
    if (!lote.seguir || E.caso !== caso) break;
    lote.i++; pintar();
    const r = await M.ubicarSitio(s); r.errores.forEach((e) => errores.add(e));
    if (E.caso !== caso) break;
    vio++;
    if (r.candidatos[0] && !N.ubicado(s)) { cambiarSitio(s.id, { ...r.candidatos[0], verificado: false }, 'búsqueda automática'); ok++; }
  }
  if (E.lote === lote) E.lote = null;
  if (E.caso !== caso) return;
  pintar(); encuadrar();
  toast(errores.size && !ok ? [...errores][0] : `${ok} de ${plural(vio, 'antena ubicada', 'antenas ubicadas')}.${ok < vio ? ' Para el resto probá con el asistente o marcalas en el mapa.' : ''}`);
}
function ubicarConClic(texto, fn) {
  E.ubicando = fn; $('#mapa').classList.add('ubicando');
  const a = $('#aviso-mapa'); a.hidden = false; a.innerHTML = `<span>${esc(texto)}</span><button data-a="cancelar-marca">Cancelar</button>`;
}
function finMarca() { E.ubicando = null; $('#mapa').classList.remove('ubicando'); $('#aviso-mapa').hidden = true; }
mapa.on('click', (e) => { const f = E.ubicando; if (!f) return; finMarca(); f({ lat: +e.latlng.lat.toFixed(6), lon: +e.latlng.lng.toFixed(6) }); });
function agregarPunto(nombre, p) {
  E.caso.puntos.push({ id: crypto.randomUUID(), nombre, lat: p.lat, lon: p.lon });
  N.anotar(E.caso, `Punto de interés «${nombre}» en ${p.lat}, ${p.lon}`); guardar(); pintar(); mapa.setView([p.lat, p.lon], Math.max(14, mapa.getZoom()));
}

// ---------- Importar ----------
function decodificar(buf) { const u = new TextDecoder('utf-8').decode(buf); return u.includes('\ufffd') ? new TextDecoder('windows-1252').decode(buf) : u; }
function dlgImportar(texto = '') {
  dialogo(`<h2>Importar registros</h2><p>Pegá los renglones del informe o elegí archivos Excel (.xlsx), CSV o de texto. De un PDF, copiá y pegá el texto.</p>
  <textarea id="imp-t" aria-label="Renglones del informe" placeholder="Localización  Si  Celular  (341) …  ZGERPEH11 (2G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:0 - R:3.07]">${esc(texto)}</textarea>
  <div class="pie"><button data-a="cerrar">Cancelar</button><button data-a="manual">Dato por dato</button><button data-a="elegir-archivo">Elegir archivos</button><button class="principal" data-a="importar-texto">Importar</button></div>`);
}
const CAMPOS_FIJOS = ['tipo', 'linea', 'contraparte', 'empresa', 'tec', 'localidad', 'provincia'];
function dlgManual(previo = {}, hecho = '') {
  const c = E.caso, ops = (l) => [...new Set(l)].filter(Boolean).map((x) => `<option value="${esc(x)}">`).join(''), v = (k) => esc(previo[k] ?? '');
  const campo = (n, t, extra = '') => `<label>${t}<input name="${n}" value="${v(n)}" ${extra}></label>`;
  dialogo(`<h2>Cargar dato por dato</h2>${hecho ? `<p class="est bien" role="status">${esc(hecho)}</p>` : ''}<form data-f="manual" class="grilla">
  <h3>Registro</h3>${campo('tipo', 'Tipo', 'list="l-tipo" placeholder="Localización"')}${campo('linea', 'Línea', 'list="l-linea" required placeholder="(341) 5550000"')}${campo('contraparte', 'Otro número (opcional)', 'inputmode="tel"')}
  ${campo('empresa', 'Empresa', 'list="l-emp"')}${campo('inicio', 'Inicio', 'type="datetime-local" step="1" required')}${campo('fin', 'Fin (si es distinto)', 'type="datetime-local" step="1"')}${campo('duracion', 'Duración', 'placeholder="00:00"')}
  <h3>Celda</h3>${campo('codigo', 'Código', 'list="l-cel" required placeholder="ZGERPEH11"')}${campo('tec', 'Tecnología', 'list="l-tec" placeholder="2G"')}${campo('azimut', 'Azimut A (°)', 'type="number" min="0" max="360" step="any"')}${campo('apertura', 'Apertura (°)', `type="number" min="1" max="360" step="any" placeholder="${N.APERTURA_DEFECTO}"`)}${campo('radio', 'Radio R (km)', 'type="number" min="0.01" max="100" step="any"')}
  <h3>Antena</h3>${campo('calle', 'Calle')}${campo('numero', 'Altura')}${campo('localidad', 'Localidad')}${campo('provincia', 'Provincia', 'list="l-prov"')}<label class="doble">Latitud, longitud (si las tenés)<input name="coord" placeholder="-33.0725, -60.5790"></label>
  <p class="mudo ancho">Con el código de una celda ya cargada se completan sus datos. Sin coordenadas, la antena se busca después por su dirección.</p>
  <datalist id="l-tipo">${ops(['Localización', 'Llamada', 'SMS', 'Datos'])}</datalist><datalist id="l-linea">${ops(lineas())}</datalist><datalist id="l-emp">${ops(c.registros.map((r) => r.empresa))}</datalist><datalist id="l-cel">${ops(Object.values(c.celdas).map((x) => x.codigo))}</datalist><datalist id="l-tec">${ops(['2G', '3G', '4G', '5G'])}</datalist><datalist id="l-prov">${ops(N.PROVINCIAS_OFICIALES)}</datalist>
  <p class="est falta ancho" id="err-manual" role="alert"></p>
  <div class="pie ancho"><button type="button" data-a="fin-manual">Terminar</button><button class="principal">Guardar y cargar otro</button></div></form>`);
  const f = dlg.querySelector('form');
  f.codigo.onchange = () => {
    const x = Object.values(E.caso.celdas).find((k) => k.codigo === f.codigo.value.trim().toUpperCase()); if (!x) return;
    for (const k of ['tec', 'calle', 'numero', 'localidad', 'provincia', 'apertura']) f[k].value = x[k] ?? '';
    f.azimut.value = x.azimutInf ?? ''; f.radio.value = x.radioInf ?? '';
  };
  (previo.linea ? f.inicio : f.tipo).focus();
}
async function importarTexto(texto, nombre, bytes) {
  const l = N.leerTexto(texto);
  return N.agregarLote(E.caso, { nombre, sha256: await sha256(bytes || new TextEncoder().encode(texto)), ...l });
}
async function importarArchivos(files) {
  const lotes = [];
  for (const f of files) {
    try {
      const buf = await f.arrayBuffer();
      if (/\.json$/i.test(f.name)) { await abrirArchivoCaso(decodificar(buf)); return; }
      if (/\.(xls|pdf|docx?)$/i.test(f.name)) throw new Error('formato no admitido. Guardalo como .xlsx o copiá y pegá el texto');
      let t;
      if (/\.xlsx$/i.test(f.name)) { const { default: leer } = await import('../vendor/excel.js'); t = (await leer(f)).flatMap((h) => h.data.map(N.filaATexto)).join('\n'); } else t = decodificar(buf);
      lotes.push(await importarTexto(t, f.name, buf));
    } catch (e) { toast(`${f.name}: ${e.message}`); }
  }
  if (lotes.length) finImportacion(lotes);
}
function finImportacion(lotes) {
  aplicarCatalogo(); guardar(); E.solapa = 'celdas'; E.filtro = {}; E.cursor = null; pintar(); encuadrar();
  const s = (k) => lotes.reduce((n, l) => n + (Array.isArray(l[k]) ? l[k].length : l[k]), 0), faltan = Object.values(E.caso.sitios).filter((x) => !N.ubicado(x)).length;
  const mal = lotes.flatMap((l) => l.noLeidos);
  dialogo(`<h2>${plural(s('agregados'), 'registro importado', 'registros importados')}</h2>${s('repetidos') ? `<p>${plural(s('repetidos'), 'renglón idéntico omitido', 'renglones idénticos omitidos')}.</p>` : ''}
  ${mal.length ? `<p>${plural(mal.length, 'renglón no se pudo leer', 'renglones no se pudieron leer')}. Quedan guardados en la Bitácora. Los títulos de columnas aparecen acá y es normal.</p><pre>${esc(mal.slice(0, 20).map((x) => x.renglon + ': ' + x.texto).join('\n'))}</pre>` : ''}
  ${faltan ? `<p>Hay ${plural(faltan, 'antena')} para ubicar. La búsqueda envía solo la dirección de cada antena a Georef Argentina y OpenStreetMap.</p>` : ''}
  <div class="pie"><button data-a="cerrar">Cerrar</button>${faltan ? '<button class="principal" data-a="ubicar-todas">Buscar en mapas</button>' : ''}</div>`);
}
const catalogo = () => { try { return JSON.parse(localStorage.getItem('geoceldas.catalogo') || '[]'); } catch { return []; } };
function aplicarCatalogo() {
  const cat = new Map(catalogo().map((x) => [x.codigo, x])); let n = 0;
  for (const c of Object.values(E.caso.celdas)) {
    const k = cat.get(c.codigo), s = E.caso.sitios[c.sitio]; if (!k) continue;
    if (!N.ubicado(s)) { Object.assign(s, { lat: k.lat, lon: k.lon, precision: 'catalogo', fuente: 'Catálogo propio', detalle: k.codigo, verificado: false }); N.anotar(E.caso, `Ubicación de ${N.dirTexto(s)} tomada del catálogo (${k.codigo})`, 'catálogo'); n++; }
    // El catálogo solo completa lo que el informe no trae.
    const d = {}; if (k.apertura > 0 && k.apertura <= 360 && c.apertura === N.APERTURA_DEFECTO) d.apertura = k.apertura; if (c.azimutInf == null && c.azimut == null && k.azimut != null) d.azimut = k.azimut % 360; if (c.radioInf == null && k.radio > 0) d.radio = k.radio;
    if (Object.keys(d).length && Object.keys(d).some((a) => c[a] !== d[a])) { Object.assign(c, d); N.anotar(E.caso, `Celda ${c.codigo}: ${Object.entries(d).map((x) => x.join(' = ')).join(', ')}`, 'catálogo'); }
  }
  return n;
}
function elegirArchivo(accept, multiple, fn) { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => i.files.length && fn([...i.files]); i.click(); }
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) importarArchivos([...e.dataTransfer.files]); });

// ---------- Casos ----------
function abrirCaso(c) {
  asistente.cancelar(); parar(); finMarca(); if (E.lote) E.lote.seguir = false;
  Object.assign(E, { caso: c, filtro: {}, sitio: null, celda: null, cursor: null, candidatos: [], limite: 300, lote: null });
  localStorage.setItem('geoceldas.ultimo', c.id); asistente.reiniciar(); charlaVacia(); pintar(); encuadrar();
}
async function abrirArchivoCaso(t) {
  let c; try { c = JSON.parse(t); } catch { /* se informa abajo */ }
  const n = (v) => v == null || typeof v === 'number';
  const ok = c?.formato === 'geoceldas/1' && typeof c.nombre === 'string' && ['registros', 'lotes', 'puntos', 'bitacora'].every((k) => Array.isArray(c[k])) && c.celdas && c.sitios
    && Object.values(c.celdas).every((x) => c.sitios[x.sitio] && n(x.azimut) && x.radio > 0 && n(x.radio) && x.apertura > 0 && n(x.apertura)) && Object.values(c.sitios).every((s) => n(s.lat) && n(s.lon)) && c.puntos.every((p) => typeof p.lat === 'number' && typeof p.lon === 'number')
    && c.registros.every((r) => typeof r.inicio === 'string' && typeof r.fin === 'string' && typeof r.linea === 'string' && r.celdas?.length && r.celdas.every((k) => c.celdas[k])) && c.lotes.every((l) => Array.isArray(l.noLeidos));
  if (!ok) return toast('El archivo no es un caso de GeoCeldas.');
  if (typeof c.id !== 'string' || await casos.leer(c.id)) { c.id = crypto.randomUUID(); c.nombre += ' (copia)'; }
  await guardarYa(); N.anotar(c, 'Caso abierto desde un archivo'); await casos.guardar(c); if (dlg.open) dlg.close(); abrirCaso(c);
}
async function dlgCasos() {
  await guardarYa(); const l = await casos.lista();
  dialogo(`<h2>Casos</h2><form data-f="caso-nuevo" class="fila"><input name="nombre" placeholder="Nombre del caso nuevo" required style="flex:1"><button class="principal">Crear</button></form><ul class="lista">${l.map((c) => `<li class="fila"><span style="flex:1"><b>${esc(c.nombre)}</b><br><span class="mudo">${plural(c.registros, 'registro')}, creado el ${esc(new Date(c.creado).toLocaleDateString('es-AR'))}</span></span><button data-a="abrir" data-id="${esc(c.id)}"${c.id === E.caso.id ? ' disabled' : ''}>${c.id === E.caso.id ? 'Abierto' : 'Abrir'}</button><button class="peligro" data-a="borrar-caso" data-id="${esc(c.id)}">Borrar</button></li>`).join('')}</ul><div class="pie"><button data-a="abrir-json">Abrir archivo de caso</button><button data-a="cerrar">Cerrar</button></div>`);
}

// ---------- Informes ----------
const perfil = () => { try { return JSON.parse(localStorage.getItem('geoceldas.perito') || '{}'); } catch { return {}; } };
const datosInforme = () => ({ ...perfil(), ...(E.caso.informe || {}) });
let firmaTrazo = null;
function dlgInformes() {
  const d = datosInforme(), i = (n, t) => `<label>${t}<input name="${n}" value="${esc(d[n] ?? '')}"></label>`;
  firmaTrazo = perfil().firma || null;
  dialogo(`<h2>Informes</h2><form id="f-informe"><details class="pestana" ${d.nombre ? '' : 'open'}><summary>Datos y firma</summary><div class="grilla">
    ${i('expediente', 'Expediente o legajo')}${i('caratula', 'Carátula')}${i('destinatario', 'Destinatario')}${i('nombre', 'Nombre de quien firma')}${i('cargo', 'Cargo')}${i('matricula', 'Matrícula o legajo')}${i('organismo', 'Organismo')}
    <label class="ancho">Observaciones<textarea name="observaciones" rows="3" style="min-height:70px;font:inherit">${esc(d.observaciones ?? '')}</textarea></label>
    <div class="firma-zona"><span>Firma: dibujala acá o cargá una imagen</span><canvas id="lienzo" width="600" height="200" aria-label="Zona para dibujar la firma"></canvas><div class="fila"><button type="button" data-a="firma-archivo">Cargar imagen</button><button type="button" data-a="firma-borrar">Borrar firma</button></div><span class="mudo">Es una firma ológrafa digitalizada, no una firma digital con certificado. Queda guardada en este equipo.</span></div>
  </div></details></form>
  <p class="mudo">Sale con ${plural(registros().length, 'registro')}${Object.keys(E.filtro).length ? ', según los filtros activos' : ''}. El mapa usa el fondo elegido en pantalla. Al pie dice «Creado por CipherAnalyst».</p>
  <div class="formatos"><button class="principal" data-a="exp" data-v="todos">Todos los formatos (.zip)<small>Un archivo por formato y la lista de SHA-256</small></button>${Object.entries(I.FORMATOS).map(([k, [t, x]]) => `<button data-a="exp" data-v="${k}">${t}<small>${x}</small></button>`).join('')}</div><p id="est-inf" class="est" role="status"></p><div class="pie"><button data-a="cerrar">Cerrar</button></div>`);
  const cv = $('#lienzo'), g = cv.getContext('2d'); let ult = null;
  if (firmaTrazo) ponerFirma(firmaTrazo);
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * 600 / r.width, (e.clientY - r.top) * 200 / r.height]; };
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); ult = pos(e); };
  cv.onpointermove = (e) => { if (!ult) return; const p = pos(e); Object.assign(g, { lineWidth: 3.5, lineCap: 'round', lineJoin: 'round', strokeStyle: '#10253f' }); g.beginPath(); g.moveTo(...ult); g.lineTo(...p); g.stroke(); ult = p; };
  cv.onpointerup = cv.onpointercancel = () => { if (ult) { ult = null; firmaTrazo = cv.toDataURL('image/png'); } };
}
async function ponerFirma(src) {
  const im = new Image(); im.src = src; await im.decode(); const cv = $('#lienzo'); if (!cv) return;
  const g = cv.getContext('2d'), k = Math.min(600 / im.width, 200 / im.height), w = im.width * k, h = im.height * k;
  g.clearRect(0, 0, 600, 200); g.drawImage(im, (600 - w) / 2, (200 - h) / 2, w, h); firmaTrazo = cv.toDataURL('image/png');
}
function guardarDatosInforme() {
  const f = Object.fromEntries([...new FormData($('#f-informe'))].map(([k, v]) => [k, v.trim()]));
  E.caso.informe = Object.fromEntries(['expediente', 'caratula', 'destinatario', 'observaciones'].map((k) => [k, f[k]]));
  const p = Object.fromEntries(['nombre', 'cargo', 'matricula', 'organismo'].map((k) => [k, f[k]])); p.firma = firmaTrazo;
  try { localStorage.setItem('geoceldas.perito', JSON.stringify(p)); } catch { toast('No se pudo guardar la firma en este equipo.'); }
  guardar(); return { ...p, ...E.caso.informe };
}
async function exportar(v) {
  const c = E.caso, regs = registros(), datos = guardarDatosInforme(), est = $('#est-inf'), base = c.nombre.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'caso';
  if (!regs.length) return toast('No hay registros para informar.');
  const lista = v === 'todos' ? Object.keys(I.FORMATOS) : [v], ext = (f) => (f === 'json' ? 'geoceldas.json' : f);
  const botones = dlg.querySelectorAll('.formatos button'); botones.forEach((b) => { b.disabled = true; });
  try {
    let m = null;
    if (lista.some((f) => ['pdf', 'docx', 'xlsx', 'html'].includes(f))) {
      est.textContent = 'Preparando el mapa…';
      const fondo = Object.values(fondos).find((x) => mapa.hasLayer(x)) || fondos.Calles;
      const url = (z, x, y) => fondo._url.replace('{z}', z).replace('{x}', x).replace('{y}', fondo.options.tms ? 2 ** z - 1 - y : y);
      m = I.modelo(c, regs, E.filtro, datos, await I.imagenMapa(c, regs, { url, credito: fondo.options.attribution, color: colorLinea }));
    }
    const arch = {}, sumas = [];
    for (const f of lista) {
      est.textContent = `Generando ${I.FORMATOS[f][0]}…`; await new Promise((r) => setTimeout(r));
      const b = await I.generar(f, m, c, regs), n = `${base}.${ext(f)}`; arch[n] = b; const h = await sha256(b); sumas.push(`${h}  ${n}`);
      N.anotar(c, `Exportado ${n}. SHA-256 ${h}`);
    }
    if (v === 'todos') { arch['SHA256.txt'] = new TextEncoder().encode(sumas.join('\r\n') + '\r\n\r\nCreado por ' + I.CREADOR + '\r\n'); bajar(base + ' - informes.zip', await I.comprimir(arch), I.tipo('zip')); }
    else bajar(Object.keys(arch)[0], Object.values(arch)[0], I.tipo(v));
    guardar(); est.textContent = 'Listo. El SHA-256 quedó en la Bitácora.'; if (E.solapa === 'bitacora') pintar();
  } finally { botones.forEach((b) => { b.disabled = false; }); }
}

// ---------- Asistente ----------
const clave = () => sessionStorage.getItem('geoceldas.clave') || localStorage.getItem('geoceldas.clave') || '';
const usaClaude = () => localStorage.getItem('geoceldas.motor') === 'claude';
const contextoIA = () => +localStorage.getItem('geoceldas.contexto') || 16384;
/** El motor elegido en Ajustes, o null si falta configurarlo. Lo normal es un modelo local. */
function motorIA() {
  if (usaClaude()) return clave() ? { tipo: 'claude', clave: clave() } : null;
  const modelo = localStorage.getItem('geoceldas.modelo');
  return modelo ? { tipo: 'local', modelo, contexto: contextoIA() } : null;
}
const asistente = new Asistente({ caso: () => E.caso, aplicarFiltro, confirmar: (t) => confirmar(t, 'Aplicar'), cambiarSitio, ajustarCeldas });
const PASOS = { corregir: 'Encontró diferencias con el caso y corrige la respuesta', resumen_caso: 'Leyó el resumen del caso', consultar_registros: 'Consultó registros', analizar_traslados: 'Analizó traslados', coincidencias: 'Buscó coincidencias entre líneas', puntos_de_interes: 'Revisó los puntos de interés', buscar_sitio: 'Buscó la dirección de una antena', buscar_direccion: 'Buscó en el mapa', antenas_cercanas: 'Buscó antenas cercanas', ubicar_sitio: 'Propuso una ubicación', ajustar_celdas: 'Propuso cambiar celdas', mostrar_en_mapa: 'Actualizó el mapa' };
const charla = $('#charla');
function charlaVacia() {
  const m = motorIA();
  charla.innerHTML = `<div class="vacio"><p>Puede buscar antenas difíciles, resumir movimientos y contrastar horarios con celdas.</p><p class="mudo">${usaClaude() ? 'Lo que preguntes y los datos que consulte del caso se envían a Anthropic. Los teléfonos cargados se reemplazan por alias antes de salir.' : `${m ? `Usa ${esc(m.modelo)}, que corre en esta computadora.` : 'Usa un modelo de IA que corre en esta computadora.'} Tus preguntas y los registros no salen del equipo. Si le pedís buscar una antena, la dirección se consulta en los mapas.`}</p>${m ? `<div class="sug">${['Ubicá las antenas que faltan y explicame en qué te basaste', 'Resumí los movimientos de cada línea en orden cronológico', '¿Qué líneas usaron la misma antena en horarios cercanos?'].map((t) => `<button data-a="sugerir">${t}</button>`).join('')}</div>` : `<button class="principal" data-a="ajustes">${usaClaude() ? 'Cargar clave de IA' : 'Elegir modelo local'}</button>`}</div>`;
}
// El modelo escribe con marcas simples: negrita y viñetas.
const conFormato = (t) => esc(t).replace(/^(\s*)\*\s+/gm, '$1• ').replace(/`([^`\n]+)`/g, '$1').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function msj(clase, t) { const d = document.createElement('div'); d.className = 'msj ' + clase; if (clase === 'ia') d.innerHTML = conFormato(t); else d.textContent = t; charla.append(d); charla.scrollTop = charla.scrollHeight; return d; }
let ocupado = false;
async function preguntar(t) {
  if (!t.trim() || ocupado) return;
  const motor = motorIA();
  if (!motor) return dlgAjustes();
  charla.querySelector('.vacio')?.remove(); ocupado = true; $('#btn-enviar').textContent = 'Detener';
  msj('yo', t); let act = msj('paso', motor.tipo === 'local' ? 'Pensando… La primera respuesta puede demorar.' : 'Pensando…'), resp = null; const caso = E.caso;
  try {
    await asistente.preguntar(t, motor, {
      alTexto: (x) => { if (E.caso !== caso) return; act.remove(); resp ||= msj('ia', ''); resp.innerHTML = conFormato(x); charla.scrollTop = charla.scrollHeight; },
      alPaso: (n, e) => { if (E.caso !== caso) return; act.remove(); const d = msj('paso', (PASOS[n] || n) + (e?.texto ? `: ${e.texto}` : '')); if (resp) charla.insertBefore(d, resp); act = msj('paso', 'Pensando…'); },
    });
    if (resp && E.caso === caso) mostrarControl(resp, t, caso);
  } catch (e) { if (E.caso === caso) { msj('error', e.message); if (e.message !== 'Cancelado') form_ia.t.value ||= t; } }
  act.remove(); ocupado = false; $('#btn-enviar').textContent = 'Enviar';
}
// Debajo de cada respuesta van los registros citados, tomados del caso y no de la IA.
function mostrarControl(resp, pregunta, caso) {
  const { citados, avisos } = contrastar(resp.textContent, caso, pregunta); if (!citados.length && !avisos.length) return;
  const d = document.createElement('details'); d.className = 'control'; d.open = !!avisos.length;
  d.innerHTML = `<summary>${avisos.length ? 'Revisá esta respuesta' : `${plural(citados.length, 'registro citado', 'registros citados')}, según el caso`}</summary>${avisos.map((x) => `<p class="ojo">${esc(x)}</p>`).join('')}${citados.length ? `<ul>${citados.map((r) => `<li><b>${r.id}</b> ${fecha(r.inicio)}, ${esc(r.linea)}<br>${esc(N.dirTexto(caso.sitios[caso.celdas[r.celdas[0]].sitio]))}</li>`).join('')}</ul>` : ''}`;
  charla.append(d); charla.scrollTop = charla.scrollHeight;
}
const form_ia = $('#form-ia');
form_ia.addEventListener('submit', (e) => { e.preventDefault(); if (ocupado) return asistente.cancelar(); const t = form_ia.t.value; form_ia.t.value = ''; preguntar(t); });
form_ia.t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!ocupado) form_ia.requestSubmit(); } });
function verIA(si) { $('#asistente').hidden = !si; $('#btn-ia').setAttribute('aria-expanded', si); if (si) form_ia.t.focus(); }

function dlgAjustes() {
  const n = catalogo().length;
  const nube = usaClaude();
  dialogo(`<h2>Ajustes</h2><form data-f="ajustes"><label class="campo">Asistente de IA<select name="motor"><option value="local"${nube ? '' : ' selected'}>Modelo local, en esta computadora</option><option value="claude"${nube ? ' selected' : ''}>Claude, por internet</option></select></label>
  <div id="aj-local"${nube ? ' hidden' : ''}><div id="aj-modelos" role="status">Buscando modelos…</div><label class="campo">Memoria de conversación<select name="contexto">${Loc.CONTEXTOS.map(([n, t]) => `<option value="${n}"${n === contextoIA() ? ' selected' : ''}>${t}</option>`).join('')}</select></label></div>
  <div id="aj-claude"${nube ? '' : ' hidden'}><label class="campo">Clave de IA de Anthropic<input type="password" name="clave" autocomplete="off" value="${esc(clave())}" placeholder="sk-ant-…"></label><label><input type="checkbox" name="recordar"${sessionStorage.getItem('geoceldas.clave') ? '' : ' checked'}> Recordar en este equipo</label>
  <p class="mudo">Se crea en platform.claude.com y el uso se cobra en esa cuenta. Se guarda sin cifrar en este equipo${ESCRITORIO ? ' (en la versión portable, dentro de la carpeta de datos)' : ''}; si es compartido, no la recuerdes.</p></div><div class="pie"><button class="principal">Guardar</button></div></form>
  <h3>Catálogo de antenas</h3><p>${n ? plural(n, 'antena cargada', 'antenas cargadas') + '. Se usa antes de buscar en mapas.' : 'Cargá un CSV con columnas codigo, lat, lon y, si tenés, azimut, apertura y radio.'}</p><div class="fila"><button data-a="catalogo">Cargar CSV</button>${n ? '<button class="peligro" data-a="borrar-catalogo">Borrar catálogo</button>' : ''}<button data-a="borrar-cache">Olvidar búsquedas guardadas</button></div><div class="pie"><button data-a="cerrar">Cerrar</button></div>`);
  $('#dlg [name=motor]').onchange = (e) => { const n = e.target.value === 'claude'; $('#aj-local').hidden = n; $('#aj-claude').hidden = !n; };
  verModelos();
}
let bajada = null;
async function verModelos() {
  if (bajada) return pintarBajada();
  const caja = () => $('#aj-modelos'); if (!caja()) return;
  caja().textContent = 'Buscando modelos…';
  const r = await Loc.estado(); if (!caja() || bajada) return;
  const actual = localStorage.getItem('geoceldas.modelo'), otra = '<button type="button" data-a="ver-modelos">Buscar de nuevo</button>';
  if (r.estado === 'apagado') {
    caja().innerHTML = `<p><b>No encontré Ollama en esta computadora.</b> Es el programa gratuito que hace funcionar los modelos.</p><ol><li>Instalalo desde <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com/download</a> y abrilo.</li><li>Volvé acá y tocá Buscar de nuevo.</li></ol>${ESCRITORIO ? '' : '<p class="mudo">Desde el navegador, permití el acceso a la red local si te lo pide. En un celular no funciona: usá la versión para Windows.</p>'}${otra}`; return;
  }
  if (r.estado === 'bloqueado') {
    caja().innerHTML = `<p><b>Ollama está abierto, pero no autorizó a esta página.</b> La versión para Windows no necesita este paso.</p><ol><li>Cerrá Ollama desde el ícono junto al reloj.</li><li>En Windows, buscá «variables de entorno» y creá <code>OLLAMA_ORIGINS</code> con el valor <code>${esc(location.origin)}</code></li><li>Abrí Ollama y tocá Buscar de nuevo.</li></ol>${otra}`; return;
  }
  const faltan = Loc.SUGERIDOS.filter((s) => !r.modelos.some((m) => m.id === s.id));
  caja().innerHTML = (r.modelos.length ? `<label class="campo">Modelo<select name="modelo">${r.modelos.map((m) => `<option value="${esc(m.id)}"${m.id === actual ? ' selected' : ''}>${esc(m.id)} (${(m.bytes / 1e9).toFixed(1).replace('.', ',')} GB)</option>`).join('')}</select></label>` : '<p><b>Ollama está listo, pero falta un modelo.</b> Descargá uno para empezar.</p>')
    + (r.descartados ? `<p class="mudo">${plural(r.descartados, 'modelo no aparece', 'modelos no aparecen')} porque no puede consultar el caso o corre en la nube de Ollama.</p>` : '')
    + `<details${r.modelos.length ? '' : ' open'}><summary>Descargar un modelo</summary>${faltan.map((s) => `<p>${s.texto}. <button type="button" data-a="bajar-modelo" data-v="${s.id}">Descargar</button></p>`).join('')}<div class="fila"><input id="otro-modelo" placeholder="Otro modelo de Ollama" aria-label="Nombre de otro modelo de Ollama"><button type="button" data-a="bajar-modelo">Descargar</button></div></details>`;
}
function pintarBajada() {
  const caja = $('#aj-modelos'); if (!caja) return;
  if (!caja.querySelector('progress')) caja.innerHTML = `<p>Descargando <b>${esc(bajada.modelo)}</b>. Podés cerrar esta ventana y seguir trabajando.</p><progress max="1" style="width:100%" aria-label="Avance de la descarga"></progress><p class="mudo" data-gb></p><button type="button" data-a="cortar-bajada">Cancelar descarga</button>`;
  if (bajada.total) { caja.querySelector('progress').value = bajada.hecho / bajada.total; caja.querySelector('[data-gb]').textContent = `${(bajada.hecho / 1e9).toFixed(1)} de ${(bajada.total / 1e9).toFixed(1)} GB`.replaceAll('.', ','); }
}
async function bajarModelo(modelo) {
  if (!modelo || bajada) return;
  if (Loc.esRemoto({ model: modelo })) return toast('Ese modelo corre en la nube de Ollama. Elegí uno local.');
  bajada = { modelo, hecho: 0, total: 0, corte: new AbortController() }; pintarBajada();
  try {
    await Loc.descargar(modelo, (h, t) => { bajada.hecho = h; bajada.total = t; pintarBajada(); }, bajada.corte.signal);
    const id = (await Loc.estado()).modelos.map((m) => m.id).find((x) => x === modelo || x === modelo + ':latest');
    if (id && !localStorage.getItem('geoceldas.modelo')) localStorage.setItem('geoceldas.modelo', id);
    toast(id ? `Listo, ${id} quedó instalado.` : `${modelo} se descargó, pero no puede consultar el caso. Elegí otro.`); if (!asistente.mensajes.length && !ocupado) charlaVacia();
  } catch (e) { toast(e.name === 'AbortError' ? 'Descarga cancelada. Si la repetís, sigue desde donde quedó.' : 'No pude descargarlo: ' + Loc.explicarLocal(e)); }
  bajada = null; verModelos();
}

// ---------- Acciones ----------
const A = {
  cerrar: () => dlg.close(), casos: dlgCasos, importar: () => dlgImportar(), exportar: dlgInformes, ajustes: dlgAjustes, 'ver-modelos': verModelos, 'bajar-modelo': (d) => bajarModelo(d.v || $('#otro-modelo').value.trim()), 'cortar-bajada': () => bajada?.corte.abort(), 'manual-usuario': () => { window.open('manual.html', '_blank', 'noopener'); }, exp: (d) => exportar(d.v),
  solapa: (d) => { E.solapa = d.v; pintar(); $('#panel').scrollTop = 0; },
  ia: () => verIA($('#asistente').hidden), 'ia-nueva': () => { asistente.cancelar(); asistente.reiniciar(); charlaVacia(); }, sugerir: (d, b) => preguntar(b.textContent),
  'importar-texto': async () => { const t = $('#imp-t').value; if (!t.trim()) return toast('Pegá al menos un renglón.'); finImportacion([await importarTexto(t, 'Texto pegado')]); },
  manual: () => dlgManual(),
  'fin-manual': () => { dlg.close(); const n = Object.values(E.caso.sitios).filter((s) => !N.ubicado(s)).length; encuadrar(); if (n) { E.solapa = 'celdas'; pintar(); } },
  'quitar-manual': async (d) => { if (await confirmar(`¿Quitar el registro ${d.id} cargado a mano? Queda anotado en la Bitácora.`, 'Quitar', true)) { N.quitarManual(E.caso, d.id); E.cursor = E.sitio = E.celda = null; guardar(); pintar(); } },
  'elegir-archivo': () => elegirArchivo('.xlsx,.csv,.txt,.tsv,.json', true, importarArchivos),
  'abrir-json': () => elegirArchivo('.json', false, async ([f]) => abrirArchivoCaso(await f.text())),
  'firma-archivo': () => elegirArchivo('image/png,image/jpeg,image/webp', false, async ([f]) => { const u = URL.createObjectURL(f); try { await ponerFirma(u); } catch { toast('No se pudo leer esa imagen.'); } finally { URL.revokeObjectURL(u); } }),
  'firma-borrar': () => { firmaTrazo = null; $('#lienzo').getContext('2d').clearRect(0, 0, 600, 200); },
  catalogo: () => elegirArchivo('.csv,.txt', false, async ([f]) => {
    const l = N.leerCatalogo(decodificar(await f.arrayBuffer())); if (!l?.length) return toast('No encontré las columnas codigo, lat y lon.');
    const m = new Map(catalogo().map((x) => [x.codigo, x])); l.forEach((x) => m.set(x.codigo, x));
    try { localStorage.setItem('geoceldas.catalogo', JSON.stringify([...m.values()])); } catch { return toast('El catálogo es demasiado grande para guardarlo en este equipo.'); }
    const n = aplicarCatalogo(); guardar(); dlg.close(); pintar(); encuadrar(); toast(`${plural(l.length, 'antena cargada', 'antenas cargadas')}, ${n} ubicadas en este caso.`);
  }),
  'borrar-catalogo': async () => { if (await confirmar('¿Borrar el catálogo de antenas de este equipo? Los casos no cambian.', 'Borrar', true)) { localStorage.removeItem('geoceldas.catalogo'); toast('Catálogo borrado.'); } },
  'borrar-cache': async () => { await cache.vaciar(); toast('Listo. La próxima búsqueda consulta los mapas de nuevo.'); },
  ejemplo: async () => {
    const j = await import('./ejemplo.js'), c = N.nuevoCaso('Ejemplo ficticio');
    N.agregarLote(c, { nombre: 'Ejemplo', sha256: await sha256(new TextEncoder().encode(j.TEXTO_EJEMPLO)), ...N.leerTexto(j.TEXTO_EJEMPLO) });
    for (const s of Object.values(c.sitios)) { const [lat, lon] = j.UBICACIONES_EJEMPLO[s.calle]; Object.assign(s, { lat, lon, precision: 'manual', fuente: 'Ejemplo', detalle: 'Ubicación inventada', verificado: s.calle !== 'RUTA 21' }); }
    await guardarYa(); await casos.guardar(c); abrirCaso(c);
  },
  abrir: async (d) => { const c = await casos.leer(d.id); dlg.close(); abrirCaso(c); },
  'borrar-caso': async (d) => {
    const c = await casos.leer(d.id); if (!c || !(await confirmar(`¿Borrar el caso «${c.nombre}» con ${plural(c.registros.length, 'registro')}? No se puede deshacer.`, 'Borrar', true))) return;
    await casos.borrar(d.id); if (d.id === E.caso.id) { clearTimeout(tg); tg = null; const l = await casos.lista(); const n = l[0] ? await casos.leer(l[0].id) : N.nuevoCaso('Caso 1'); await casos.guardar(n); abrirCaso(n); } dlgCasos();
  },
  'limpiar-filtros': () => aplicarFiltro({}),
  reproducir: () => {
    if (reloj) return parar();
    const n = registros().length; if (!n) return; let i = E.cursor == null || E.cursor >= n - 1 ? -1 : E.cursor;
    const paso = () => { if (++i >= registros().length) return parar(); irA(i); }; paso(); reloj = setInterval(paso, 1100); $('#btn-play').textContent = '❚❚'; $('#btn-play').setAttribute('aria-label', 'Pausar');
  },
  'ver-todo': () => { parar(); E.cursor = null; pintar(); encuadrar(); },
  registro: (d) => { parar(); irA(+d.i, true); }, mas: () => { E.limite += 500; pintar(); },
  sitio: (d) => { if (E.sitio === d.id) { E.sitio = E.celda = null; E.candidatos = []; return pintar(); } elegir(d.id); encuadrar(Object.values(E.caso.celdas).filter((x) => x.sitio === d.id).map((x) => x.id)); },
  celda: (d) => { elegir(E.caso.celdas[d.id].sitio, d.id); encuadrar([d.id]); },
  'ubicar-todas': () => { if (dlg.open) dlg.close(); E.solapa = 'celdas'; if (!E.lote) return ubicarTodas(); }, parar: () => { if (E.lote) E.lote.seguir = false; },
  buscar: async (d, b) => { b.disabled = true; const s = E.caso.sitios[d.id], r = await M.ubicarSitio(s); if (E.sitio !== d.id) return; E.candidatos = r.candidatos; pintar(); if (r.candidatos.length) mapa.fitBounds(r.candidatos.map((k) => [k.lat, k.lon]), { padding: [60, 60], maxZoom: 16 }); else toast(r.errores[0] || 'No encontré esa dirección. Marcala en el mapa o consultá al asistente.'); },
  cercanas: async (d, b) => {
    b.disabled = true; const s = E.caso.sitios[d.id];
    try { const l = (await M.antenasCercanas(s.lat, s.lon, s.precision === 'localidad' ? 4000 : 1500)).sort((x, y) => N.distancia(s, x) - N.distancia(s, y)).slice(0, 20); if (E.sitio !== d.id) return; E.candidatos = l; pintar(); if (l.length) mapa.fitBounds([[s.lat, s.lon], ...l.map((k) => [k.lat, k.lon])], { padding: [50, 50], maxZoom: 16 }); else toast('No hay antenas cargadas en OpenStreetMap cerca de ese punto.'); } catch (e) { b.disabled = false; toast(e.message); }
  },
  usar: (d) => usarCandidato(+d.i),
  marcar: (d) => ubicarConClic('Hacé clic donde está la antena', (p) => cambiarSitio(d.id, { ...p, precision: 'manual', fuente: 'Marcada en el mapa', detalle: '', verificado: false })),
  'cancelar-marca': finMarca,
  verificar: (d) => { const s = E.caso.sitios[d.id]; s.verificado = !s.verificado; N.anotar(E.caso, `${N.dirTexto(s)}: ubicación ${s.verificado ? 'verificada' : 'marcada como sin verificar'} (${s.lat}, ${s.lon})`); guardar(); pintar(); },
  'ver-punto': (d) => { const p = E.caso.puntos.find((x) => x.id === d.id); mapa.setView([p.lat, p.lon], 15); },
  'borrar-punto': (d) => { const p = E.caso.puntos.find((x) => x.id === d.id); E.caso.puntos = E.caso.puntos.filter((x) => x !== p); N.anotar(E.caso, `Punto de interés «${p.nombre}» quitado`); guardar(); pintar(); },
  instalar: async () => { const p = E.instalar; if (!p) return; p.prompt(); await p.userChoice; E.instalar = null; $('#btn-instalar').hidden = true; },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) Promise.resolve(A[b.dataset.a]?.(b.dataset, b)).catch((x) => { console.error(x); toast(x.message); }); });
const F = {
  manual: (f) => {
    const d = Object.fromEntries(new FormData(f)), err = $('#err-manual'); err.textContent = '';
    for (const k of ['azimut', 'apertura', 'radio']) d[k] = d[k] === '' ? null : +d[k];
    if (d.coord.trim()) { const p = N.leerCoordenadas(d.coord); if (!p) { err.textContent = 'Escribí latitud y longitud, por ejemplo -33.0725, -60.5790'; return; } Object.assign(d, p); }
    let r; try { r = N.agregarManual(E.caso, d); } catch (e) { err.textContent = e.message; return; }
    aplicarCatalogo(); guardar(); E.filtro = {}; E.cursor = null; pintar();
    dlgManual(Object.fromEntries(CAMPOS_FIJOS.map((k) => [k, d[k]])), `${r.registro.id} guardado: ${fecha(r.registro.inicio)}, ${E.caso.celdas[r.registro.celdas[0]].codigo}. ${r.aviso}`);
  },
  coord: (f) => { const p = N.leerCoordenadas(f.coord.value); if (!p) return toast('Escribí latitud y longitud, por ejemplo -33.0725, -60.5790'); cambiarSitio(f.dataset.id, { ...p, precision: 'manual', fuente: 'Coordenadas ingresadas', detalle: '', verificado: false }); encuadrar(Object.values(E.caso.celdas).filter((x) => x.sitio === f.dataset.id).map((x) => x.id)); },
  celda: (f) => { ajustarCeldas([f.dataset.id], { azimut: f.azimut.value === '' ? null : +f.azimut.value, apertura: +f.apertura.value, radio: +f.radio.value, omni: f.omni.checked }, 'Ajuste manual'); encuadrar([f.dataset.id]); },
  punto: async (f) => {
    const nombre = f.nombre.value.trim(), lugar = f.lugar.value.trim();
    if (!lugar) return ubicarConClic(`Hacé clic en el lugar de «${nombre}»`, (p) => agregarPunto(nombre, p));
    const p = N.leerCoordenadas(lugar) || (await M.buscarLibre(lugar))[0]; if (!p) return toast('No encontré ese lugar.'); agregarPunto(nombre, p); if (p.detalle) toast('Ubicado en ' + p.detalle);
  },
  'caso-nuevo': async (f) => { const c = N.nuevoCaso(f.nombre.value.trim()); await casos.guardar(c); dlg.close(); abrirCaso(c); },
  ajustes: (f) => {
    const v = f.clave.value.trim(), nube = f.motor.value === 'claude';
    localStorage.setItem('geoceldas.motor', f.motor.value); localStorage.setItem('geoceldas.contexto', f.contexto.value);
    if (f.modelo) localStorage.setItem('geoceldas.modelo', f.modelo.value);
    localStorage.removeItem('geoceldas.clave'); sessionStorage.removeItem('geoceldas.clave'); if (v) (f.recordar.checked ? localStorage : sessionStorage).setItem('geoceldas.clave', v);
    if (!nube && !f.modelo) { if (!asistente.mensajes.length) charlaVacia(); return toast('Guardado. Falta elegir un modelo local.'); }
    dlg.close(); if (!asistente.mensajes.length) charlaVacia(); toast(nube && !v ? 'Guardado. Falta la clave de IA.' : 'Ajustes guardados.');
  },
};
document.addEventListener('submit', (e) => { const f = e.target.closest('[data-f]'); if (!f) return; e.preventDefault(); Promise.resolve(F[f.dataset.f](f)).catch((x) => toast(x.message)); });

// ---------- Inicio ----------
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); E.instalar = e; $('#btn-instalar').hidden = false; });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.();
{
  const u = localStorage.getItem('geoceldas.ultimo'), l = await casos.lista();
  let c = (u && await casos.leer(u)) || (l[0] && await casos.leer(l[0].id));
  if (!c) { c = N.nuevoCaso('Caso 1'); await casos.guardar(c); }
  abrirCaso(c);
}
