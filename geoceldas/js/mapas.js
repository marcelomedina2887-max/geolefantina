// Búsquedas en mapas: Georef (Estado argentino), OpenStreetMap/Nominatim y antenas registradas en OpenStreetMap (Overpass).
// Solo se envían direcciones o coordenadas de antenas. Nunca teléfonos, fechas ni nombres del caso.
import { normal, provinciaOficial, dirTexto } from './nucleo.js';
import { cache } from './almacen.js';

const GEOREF = 'https://apis.datos.gob.ar/georef/api/';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
// El segundo servidor se usa si el principal no responde.
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

let turno = Promise.resolve(), ultimo = 0;
// Nominatim admite como máximo una consulta por segundo.
function enTurno(fn) {
  const p = turno.then(async () => {
    const falta = ultimo + 1100 - Date.now();
    if (falta > 0) await new Promise((r) => setTimeout(r, falta));
    try { return await fn(); } finally { ultimo = Date.now(); }
  });
  turno = p.catch(() => {});
  return p;
}

async function pedir(url, opc = {}) {
  const clave = url + (opc.body || '');
  const g = await cache.leer(clave);
  if (g) return g;
  let r;
  try { r = await fetch(url, { ...opc, signal: AbortSignal.timeout(30000) }); }
  catch { throw new Error('Sin respuesta de ' + new URL(url).hostname + '. Revisá la conexión.'); }
  if (!r.ok) throw new Error(`${new URL(url).hostname} respondió ${r.status}` + (r.status === 429 ? ' (demasiadas consultas, esperá un minuto)' : ''));
  const j = await r.json();
  await cache.guardar(clave, j);
  return j;
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
const conAltura = (s) => /^\d+/.test(s.numero || '') && +s.numero.match(/^\d+/)[0] > 0;
const esCABA = (prov) => prov?.startsWith('Ciudad Aut');

async function georefDireccion(s) {
  const prov = provinciaOficial(s.provincia);
  if (!prov || !conAltura(s)) return [];
  const base = { direccion: `${s.calle} ${s.numero}`, provincia: prov, max: 5 };
  // Según el lugar, el nombre figura como localidad o como localidad censal.
  const filtros = !s.localidad || esCABA(prov) ? [{}] : [{ localidad_censal: s.localidad }, { localidad: s.localidad }];
  for (const f of filtros) {
    const j = await pedir(GEOREF + 'direcciones?' + qs({ ...base, ...f }));
    const r = (j.direcciones || []).filter((d) => d.ubicacion?.lat != null && d.ubicacion?.lon != null)
      .map((d) => ({ lat: d.ubicacion.lat, lon: d.ubicacion.lon, precision: 'exacta', fuente: 'Georef Argentina', detalle: d.nomenclatura || '' }));
    if (r.length) return r;
  }
  return [];
}

function deNominatim(j, prov, s) {
  return (j || []).filter((x) => {
    if (!prov) return true;
    const e = normal(x.address?.state || x.address?.city || x.display_name), p = normal(prov);
    return e.includes(p) || p.includes(e);
  }).map((x) => {
    const a = x.address || {};
    // El número tiene que coincidir: si no, el punto vale como calle y no como altura exacta.
    const exacta = a.house_number && (!s || normal(a.house_number) === normal(s.numero));
    return { lat: +x.lat, lon: +x.lon, precision: exacta ? 'exacta' : a.road ? 'calle' : 'localidad', fuente: 'OpenStreetMap', detalle: x.display_name };
  });
}
async function nominatimDireccion(s) {
  const prov = provinciaOficial(s.provincia);
  const url = NOMINATIM + '?' + qs({ street: `${conAltura(s) ? s.numero + ' ' : ''}${s.calle}`, city: s.localidad || (esCABA(prov) ? 'Buenos Aires' : ''), state: prov || s.provincia, country: 'Argentina', format: 'jsonv2', addressdetails: 1, limit: 5 });
  return deNominatim(await enTurno(() => pedir(url)), prov, s).filter((x) => x.precision !== 'localidad');
}
async function georefLocalidad(s) {
  const prov = provinciaOficial(s.provincia);
  if (!prov || !s.localidad) return [];
  const j = await pedir(GEOREF + 'localidades?' + qs({ nombre: s.localidad, provincia: prov, max: 3 }));
  return (j.localidades || []).filter((l) => l.centroide).map((l) => ({ lat: l.centroide.lat, lon: l.centroide.lon, precision: 'localidad', fuente: 'Georef Argentina', detalle: 'Centro de ' + l.nombre }));
}

/** Busca un sitio de lo más preciso a lo más aproximado. */
export async function ubicarSitio(s) {
  const errores = [];
  for (const paso of [georefDireccion, nominatimDireccion, georefLocalidad]) {
    try { const r = await paso(s); if (r.length) return { candidatos: r, errores }; } catch (e) { errores.push(e.message); }
  }
  return { candidatos: [], errores };
}

export async function buscarLibre(texto) {
  const url = NOMINATIM + '?' + qs({ q: texto, countrycodes: 'ar', format: 'jsonv2', addressdetails: 1, limit: 6 });
  return deNominatim(await enTurno(() => pedir(url)));
}

/** Torres y antenas de comunicaciones cargadas en OpenStreetMap alrededor de un punto. */
export async function antenasCercanas(lat, lon, metros = 1500) {
  const a = `(around:${Math.round(metros)},${(+lat).toFixed(6)},${(+lon).toFixed(6)})`;
  const q = `[out:json][timeout:25];(nwr["communication:mobile_phone"="yes"]${a};nwr["tower:type"="communication"]${a};nwr["man_made"="communications_tower"]${a};nwr["man_made"="mast"]${a};nwr["telecom"="antenna"]${a};);out center tags 80;`;
  const opc = { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) };
  const j = await pedir(OVERPASS[0], opc).catch(() => pedir(OVERPASS[1], opc));
  return (j.elements || []).map((e) => {
    const t = e.tags || {};
    return { lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, osm: `${e.type}/${e.id}`, movil: t['communication:mobile_phone'] === 'yes', nombre: t.name || t.operator || t.description || 'Torre o mástil', operador: t.operator || '', altura: t.height || '' };
  }).filter((x) => x.lat != null);
}

export const enlaceGoogle = (s) => 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(s.lat != null ? `${s.lat},${s.lon}` : dirTexto(s) + ', Argentina');
export const enlaceStreetView = (s) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${s.lat},${s.lon}`;
