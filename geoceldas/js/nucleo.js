// Núcleo de GeoCeldas: lectura de registros, geometría y análisis. Sin DOM ni red (se prueba con node --test).

export const APERTURA_DEFECTO = 120; // grados; el informe no la trae, es un supuesto editable
export const VELOCIDAD_ALERTA = 150; // km/h

const PROVINCIAS = {
  'BUENOS AIRES': 'Buenos Aires', 'PROVINCIA DE BUENOS AIRES': 'Buenos Aires', 'BS AS': 'Buenos Aires', 'GBA': 'Buenos Aires',
  'CABA': 'Ciudad Autónoma de Buenos Aires', 'CAPITAL FEDERAL': 'Ciudad Autónoma de Buenos Aires', 'CAP FED': 'Ciudad Autónoma de Buenos Aires',
  'CIUDAD AUTONOMA DE BUENOS AIRES': 'Ciudad Autónoma de Buenos Aires', 'CIUDAD DE BUENOS AIRES': 'Ciudad Autónoma de Buenos Aires',
  'CATAMARCA': 'Catamarca', 'CHACO': 'Chaco', 'CHUBUT': 'Chubut', 'CORDOBA': 'Córdoba', 'CORRIENTES': 'Corrientes', 'ENTRE RIOS': 'Entre Ríos',
  'FORMOSA': 'Formosa', 'JUJUY': 'Jujuy', 'LA PAMPA': 'La Pampa', 'LA RIOJA': 'La Rioja', 'MENDOZA': 'Mendoza', 'MISIONES': 'Misiones',
  'NEUQUEN': 'Neuquén', 'RIO NEGRO': 'Río Negro', 'SALTA': 'Salta', 'SAN JUAN': 'San Juan', 'SAN LUIS': 'San Luis', 'SANTA CRUZ': 'Santa Cruz',
  'SANTA FE': 'Santa Fe', 'SANTIAGO DEL ESTERO': 'Santiago del Estero', 'TIERRA DEL FUEGO': 'Tierra del Fuego, Antártida e Islas del Atlántico Sur', 'TUCUMAN': 'Tucumán',
};

export const PROVINCIAS_OFICIALES = [...new Set(Object.values(PROVINCIAS))].sort();

export const normal = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
export const provinciaOficial = (s) => PROVINCIAS[normal(s)] || null;

const num = (s) => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const esAltura = (s) => /^(\d{1,6}[A-Z]?|S\/?N|KM\s*[\d.,]+)$/i.test(s.trim());

/** "RIO SALADO-1618-PUEBLO ESTHER-SANTA FE" → partes. Se lee de atrás hacia adelante. */
export function leerDireccion(texto) {
  const p = texto.split('-').map((x) => x.trim()).filter(Boolean);
  let provincia = '', localidad = '', numero = '';
  if (p.length > 1) provincia = p.pop();
  if (p.length > 1 && !esAltura(p[p.length - 1])) localidad = p.pop();
  if (p.length > 1 && esAltura(p[p.length - 1])) numero = p.pop();
  return { calle: p.join('-'), numero, localidad, provincia };
}

const RE_FECHA = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})[ T,;]+(\d{1,2}):(\d{2})(?::(\d{2}))?/g;
const RE_TEL = /\(\s*\d{2,5}\s*\)\s*\d[\d\- ]{4,9}\d|(?<![\w.:/-])\+?\d{10,13}(?![\w.:/-])/g;
const RE_CELDA = /([A-Z0-9_.]{3,})\s*(?:\(\s*([^()]{1,12}?)\s*\))?\s*-\s*([^[\]\t]+?)\s*-?\s*\[\s*A\s*:\s*([\d.,]*)[^\]]*?R\s*:\s*([\d.,]*)\s*[A-Z]*\s*\]/gi;
const RE_CELDA_SIN_AR = /([A-Z0-9_.]{3,})\s*\(\s*([2345]G[^()]*)\)\s*-\s*([^[\]\t]+)/gi;

function fechaISO(m) {
  const [, d, me, a, h, mi, s = '00'] = m;
  const dt = new Date(Date.UTC(+a, me - 1, +d, +h, +mi, +s));
  if (dt.getUTCMonth() !== me - 1 || dt.getUTCDate() !== +d || +h > 23 || +mi > 59 || +s > 59) return null;
  return dt.toISOString().slice(0, 19);
}

export const idSitio = (d) => [d.calle, d.numero, d.localidad, d.provincia].map(normal).join('|');

/** Interpreta un registro. Devuelve null si no hay fecha válida ni celda. */
export function leerRegistro(crudo) {
  const t = crudo.replace(/"/g, '').replace(/[;|]/g, '\t').replace(/\u00a0/g, ' ');
  const celdas = [];
  let corte = t.length;
  const agregar = (m, conAR) => {
    const dir = leerDireccion(m[3]);
    if (!dir.provincia) return;
    let az = conAR ? num(m[4]) : null;
    if (az != null && (az < 0 || az > 360)) az = null;
    if (az === 360) az = 0;
    const radio = conAR ? num(m[5]) : null;
    corte = Math.min(corte, m.index);
    celdas.push({ codigo: m[1].toUpperCase(), tec: (m[2] || '').toUpperCase(), ...dir, sitio: idSitio(dir), azimutInf: az, radioInf: radio > 0 ? radio : null });
  };
  for (const m of t.matchAll(RE_CELDA)) agregar(m, true);
  if (!celdas.length) for (const m of t.matchAll(RE_CELDA_SIN_AR)) agregar(m, false);
  const cab = t.slice(0, corte);
  const fechas = [...cab.matchAll(RE_FECHA)];
  const iso = fechas.map(fechaISO);
  if (!celdas.length || !iso[0]) return null;
  const antes = cab.slice(0, fechas[0].index);
  const tels = [...antes.matchAll(RE_TEL)];
  if (!tels.length) return null;
  const limpiar = (s) => s.replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '');
  const ultFecha = fechas[Math.min(fechas.length, 2) - 1];
  const dur = cab.slice(ultFecha.index + ultFecha[0].length).match(/\b\d{1,3}:\d{2}(?::\d{2})?\b/);
  const ultTel = tels[tels.length - 1];
  const pre = limpiar(antes.slice(0, tels[0].index));
  const post = limpiar(antes.slice(ultTel.index + ultTel[0].length));
  return {
    tipo: limpiar(pre.replace(/\s(si|sí|no)(\s.*)?$/i, '')) || 'Registro',
    detalle: pre,
    linea: telefono(tels[0][0]),
    contraparte: tels[1] ? telefono(tels[1][0]) : '',
    empresa: limpiar(post.replace(/\s(si|sí|no)$/i, '')),
    inicio: iso[0],
    fin: iso[1] || iso[0],
    duracion: dur ? dur[0] : '',
    celdas,
    crudo: crudo.trim(),
  };
}

export function telefono(s) {
  const m = s.match(/\(\s*(\d+)\s*\)\s*([\d\- ]+)/);
  return m ? `(${m[1]}) ${m[2].replace(/\D/g, '')}` : s.replace(/\D/g, '');
}

/**
 * Separa y lee un texto completo. Une renglones cortados (típico al copiar de un PDF).
 * Los renglones que no se pudieron leer se devuelven: nunca se descartan en silencio.
 */
export function leerTexto(texto) {
  const registros = [], noLeidos = [];
  let buf = '', desde = 0;
  const cerrar = () => {
    if (!buf.trim()) return;
    const r = leerRegistro(buf);
    if (r) registros.push({ ...r, renglon: desde }); else noLeidos.push({ renglon: desde, texto: buf.trim() });
    buf = '';
  };
  const tieneInicio = (l) => l.search(new RegExp(RE_TEL.source)) >= 0;
  texto.split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    if (!buf) { buf = l; desde = i + 1; } else if (!leerRegistro(buf) && tieneInicio(buf) && !tieneInicio(l)) buf += ' ' + l.trim();
    else { cerrar(); buf = l; desde = i + 1; }
  });
  cerrar();
  return { registros, noLeidos };
}

/** Fila de Excel → texto con el formato que entiende leerRegistro. */
export function filaATexto(fila) {
  const p = (n) => String(n).padStart(2, '0');
  return fila.map((v) => {
    if (v == null) return '';
    if (v instanceof Date) {
      const h = `${p(v.getUTCHours())}:${p(v.getUTCMinutes())}:${p(v.getUTCSeconds())}`;
      return v.getUTCFullYear() < 1901 ? h : `${p(v.getUTCDate())}/${p(v.getUTCMonth() + 1)}/${v.getUTCFullYear()} ${h}`;
    }
    return String(v).replace(/\s+/g, ' ');
  }).join('\t');
}

// ---------- Caso ----------
export function nuevoCaso(nombre, ahora = new Date().toISOString()) {
  return { formato: 'geoceldas/1', id: crypto.randomUUID(), nombre, creado: ahora, registros: [], celdas: {}, sitios: {}, lotes: [], puntos: [], bitacora: [{ t: ahora, quien: 'usuario', accion: 'Caso creado: ' + nombre }] };
}
export function anotar(caso, accion, quien = 'usuario') { caso.bitacora.push({ t: new Date().toISOString(), quien, accion }); }

export const idCelda = (c) => [c.codigo, c.tec, c.sitio, c.azimutInf ?? '-', c.radioInf ?? '-'].join('#');

const ordenar = (caso) => caso.registros.sort((a, b) => a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : +a.id.slice(1) - +b.id.slice(1));

/** Agrega un lote leído. Omite renglones idénticos a otros ya cargados. */
export function agregarLote(caso, { nombre, sha256, registros, noLeidos }) {
  const vistos = new Set(caso.registros.map((r) => r.crudo));
  const lote = { id: 'L' + (caso.lotes.length + 1), nombre, sha256, fecha: new Date().toISOString(), agregados: 0, repetidos: 0, noLeidos };
  let n = caso.registros.reduce((m, r) => Math.max(m, +r.id.slice(1)), 0);
  for (const r of registros) {
    if (vistos.has(r.crudo)) { lote.repetidos++; continue; }
    vistos.add(r.crudo);
    const ids = r.celdas.map((c) => {
      const id = idCelda(c);
      caso.celdas[id] ||= { id, ...c, azimut: c.azimutInf, radio: c.radioInf ?? 1, apertura: APERTURA_DEFECTO, omni: false };
      caso.sitios[c.sitio] ||= { id: c.sitio, calle: c.calle, numero: c.numero, localidad: c.localidad, provincia: c.provincia, lat: null, lon: null, precision: null, fuente: '', detalle: '', verificado: false };
      return id;
    });
    caso.registros.push({ ...r, id: 'R' + (++n), celdas: ids, lote: lote.id });
    lote.agregados++;
  }
  ordenar(caso);
  caso.lotes.push(lote);
  anotar(caso, `Importación ${lote.id} «${nombre}»: ${lote.agregados} registros, ${lote.repetidos} repetidos omitidos, ${noLeidos.length} sin leer. SHA-256 ${sha256}`);
  return lote;
}

/**
 * Carga manual de un registro. d: { tipo, linea, contraparte, empresa, inicio, fin, duracion, codigo, tec, calle, numero, localidad, provincia, azimut, apertura, radio, lat, lon }
 * Lanza un Error con el motivo si falta algo. Devuelve { registro, avisoUbicacion }.
 */
export function agregarManual(caso, d) {
  const t = (k) => String(d[k] ?? '').replace(/\s+/g, ' ').trim(), dig = (x) => x.replace(/\D/g, '');
  const tel = (x) => { const n = telefono(x), v = dig(n); return caso.registros.flatMap((r) => [r.linea, r.contraparte]).find((l) => l && dig(l) === v) || n; };
  if (dig(t('linea')).length < 6) throw new Error('Escribí el número de línea completo.');
  const iso = (v) => (v && v.length === 16 ? v + ':00' : v || '').slice(0, 19), inicio = iso(d.inicio), fin = iso(d.fin) || inicio;
  if (!Number.isFinite(segundos(inicio))) throw new Error('Indicá la fecha y hora de inicio.');
  if (!(segundos(fin) >= segundos(inicio))) throw new Error('El fin no puede ser anterior al inicio.');
  const codigo = t('codigo').toUpperCase(), conCoord = d.lat != null && d.lon != null;
  if (!codigo) throw new Error('Escribí el código de la celda.');
  if (!conCoord && !(t('provincia') && (t('calle') || t('localidad')))) throw new Error('Indicá la dirección con su provincia, o las coordenadas de la antena.');
  const az = d.azimut == null ? null : d.azimut % 360, radio = d.radio ?? null, ap = d.apertura ?? APERTURA_DEFECTO;
  if (az != null && !(az >= 0)) throw new Error('El azimut va de 0 a 360 grados.');
  if (radio != null && !(radio > 0 && radio <= 100)) throw new Error('El radio tiene que ser mayor que 0 y hasta 100 km.');
  if (!(ap > 0 && ap <= 360)) throw new Error('La apertura va de 1 a 360 grados.');
  const dir = { calle: t('calle') || (t('localidad') ? '' : 'Antena ' + codigo), numero: t('numero'), localidad: t('localidad'), provincia: t('provincia') };
  const c = { codigo, tec: t('tec').toUpperCase(), ...dir, sitio: idSitio(dir), azimutInf: az, radioInf: radio };
  const reg = { tipo: t('tipo') || 'Registro', detalle: 'Carga manual', linea: tel(t('linea')), contraparte: dig(t('contraparte')) ? tel(t('contraparte')) : '', empresa: t('empresa'), inicio, fin, duracion: t('duracion'), manual: true, celdas: [] };
  reg.crudo = `Carga manual: ${[reg.tipo, reg.linea, reg.contraparte, reg.empresa, inicio, fin, reg.duracion].join(' | ')} | ${codigo} (${c.tec}) - ${dirTexto(dir)} - [A:${az ?? ''} - R:${radio ?? ''}]`;
  if (caso.registros.some((r) => r.crudo === reg.crudo)) throw new Error('Ese registro ya está cargado.');
  const id = idCelda(c), nueva = !caso.celdas[id];
  caso.celdas[id] ||= { id, ...c, azimut: az, radio: radio ?? 1, apertura: ap, omni: false };
  const s = caso.sitios[c.sitio] ||= { id: c.sitio, ...dir, lat: null, lon: null, precision: null, fuente: '', detalle: '', verificado: false };
  let aviso = '';
  if (conCoord && !ubicado(s)) Object.assign(s, { lat: d.lat, lon: d.lon, precision: 'manual', fuente: 'Coordenadas ingresadas' });
  else if (conCoord && distancia(s, d) > 0.01) aviso = 'Esa antena ya tenía otra ubicación y se mantuvo. Podés cambiarla desde Antenas.';
  if (!nueva && d.apertura != null && caso.celdas[id].apertura !== ap) aviso += (aviso ? ' ' : '') + 'Esa celda ya tenía otra apertura y se mantuvo.';
  let lote = caso.lotes.find((l) => l.manual);
  if (!lote) caso.lotes.push(lote = { id: 'L' + (caso.lotes.length + 1), nombre: 'Carga manual', manual: true, sha256: 'no corresponde (sin archivo de origen)', fecha: new Date().toISOString(), agregados: 0, repetidos: 0, noLeidos: [] });
  lote.cargas = (lote.cargas || 0) + 1; lote.agregados++;
  Object.assign(reg, { id: 'R' + (caso.registros.reduce((m, r) => Math.max(m, +r.id.slice(1)), 0) + 1), lote: lote.id, renglon: lote.cargas, celdas: [id] });
  caso.registros.push(reg); ordenar(caso);
  anotar(caso, `Registro ${reg.id} cargado a mano. ${reg.crudo.slice(14)}`);
  return { registro: reg, aviso };
}
/** Solo se quitan registros cargados a mano: los importados son el documento original. */
export function quitarManual(caso, id) {
  const r = caso.registros.find((x) => x.id === id);
  if (!r?.manual) throw new Error('Los registros importados no se pueden quitar.');
  caso.registros = caso.registros.filter((x) => x !== r);
  const l = caso.lotes.find((x) => x.id === r.lote); if (l) l.agregados--;
  const usadas = new Set(caso.registros.flatMap((x) => x.celdas));
  for (const k of r.celdas) if (!usadas.has(k)) delete caso.celdas[k];
  const sitios = new Set(Object.values(caso.celdas).map((c) => c.sitio));
  for (const k in caso.sitios) if (!sitios.has(k)) delete caso.sitios[k];
  anotar(caso, `Registro ${r.id} quitado. ${r.crudo}`);
}

export const dirTexto = (s) => [[s.calle, s.numero].filter(Boolean).join(' '), s.localidad, s.provincia].filter(Boolean).join(', ');

// ---------- Geometría ----------
const RT = 6371.0088, rad = Math.PI / 180;
export function distancia(a, b) {
  const dl = (b.lat - a.lat) * rad, dg = (b.lon - a.lon) * rad;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dg / 2) ** 2;
  return 2 * RT * Math.asin(Math.min(1, Math.sqrt(h)));
}
export function rumbo(a, b) {
  const g = (b.lon - a.lon) * rad, y = Math.sin(g) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(g);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
export function destino(o, rumboG, km) {
  const d = km / RT, t = rumboG * rad, f = o.lat * rad;
  const f2 = Math.asin(Math.sin(f) * Math.cos(d) + Math.cos(f) * Math.sin(d) * Math.cos(t));
  const l2 = o.lon * rad + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(f), Math.cos(d) - Math.sin(f) * Math.sin(f2));
  return { lat: f2 / rad, lon: ((l2 / rad + 540) % 360) - 180 };
}
export const esOmni = (c) => c.omni || c.azimut == null || c.apertura >= 360;
/** Contorno de cobertura nominal: sector circular centrado en el azimut, o círculo si es omnidireccional. */
export function contorno(sitio, celda) {
  const pts = [], omni = esOmni(celda);
  const ap = omni ? 360 : celda.apertura, ini = omni ? 0 : celda.azimut - ap / 2, n = Math.max(12, Math.ceil(ap / 4));
  if (!omni) pts.push([sitio.lat, sitio.lon]);
  for (let i = 0; i <= n; i++) { const p = destino(sitio, ini + (ap * i) / n, celda.radio); pts.push([p.lat, p.lon]); }
  return pts;
}
export function dentro(sitio, celda, punto) {
  if (distancia(sitio, punto) > celda.radio) return false;
  if (esOmni(celda)) return true;
  const dif = Math.abs(((rumbo(sitio, punto) - celda.azimut + 540) % 360) - 180);
  return dif <= celda.apertura / 2;
}

// ---------- Análisis ----------
export const ubicado = (s) => s && s.lat != null && s.lon != null;
export const segundos = (iso) => Date.parse(iso + 'Z') / 1000;

export function filtrar(caso, f = {}) {
  return caso.registros.filter((r) =>
    (!f.linea || r.linea === f.linea) &&
    (!f.desde || r.inicio >= f.desde) && (!f.hasta || r.inicio <= f.hasta) &&
    (!f.celda || r.celdas.includes(f.celda)) &&
    (!f.sitio || r.celdas.some((c) => caso.celdas[c].sitio === f.sitio)) &&
    (f.horaDesde == null || f.horaHasta == null || enFranja(+r.inicio.slice(11, 13), f.horaDesde, f.horaHasta)));
}
// La franja incluye la hora inicial y excluye la final; 22 a 6 cruza la medianoche.
const enFranja = (h, a, b) => (a === b ? true : a < b ? h >= a && h < b : h >= a || h < b);

/**
 * Cambios de sitio entre registros consecutivos de una misma línea.
 * La distancia mínima descuenta ambos radios: el teléfono está en la zona, no en la antena.
 */
export function saltos(caso, registros = caso.registros) {
  const out = [], ult = {};
  for (const r of registros) {
    const c = caso.celdas[r.celdas[0]], s = caso.sitios[c.sitio], a = ult[r.linea];
    if (a && a.s.id !== s.id && ubicado(a.s) && ubicado(s)) {
      const km = distancia(a.s, s), minKm = Math.max(0, km - a.c.radio - c.radio), seg = segundos(r.inicio) - segundos(a.r.fin);
      const kmh = seg > 0 ? minKm / (seg / 3600) : minKm > 0 ? Infinity : 0;
      out.push({ linea: r.linea, de: a.r.id, a: r.id, km, minKm, minutos: seg / 60, kmhMin: kmh, alerta: kmh > VELOCIDAD_ALERTA });
    }
    ult[r.linea] = { r, c, s };
  }
  return out;
}

export function resumen(caso, registros = caso.registros) {
  const lineas = {}, usos = {};
  for (const r of registros) {
    lineas[r.linea] = (lineas[r.linea] || 0) + 1;
    for (const c of new Set(r.celdas)) usos[c] = (usos[c] || 0) + 1;
  }
  const sitios = Object.values(caso.sitios);
  return {
    registros: registros.length, desde: registros[0]?.inicio || null, hasta: registros[registros.length - 1]?.inicio || null,
    lineas, usos, sitios: sitios.length, ubicados: sitios.filter(ubicado).length, verificados: sitios.filter((s) => s.verificado).length,
  };
}

// ---------- Coordenadas y catálogo ----------
export function leerCoordenadas(t) {
  const m = String(t).trim().match(/^\(?\s*(-?\d{1,3}(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:[.,]\d+)?)\s*\)?$/);
  if (!m) return null;
  const lat = num(m[1]), lon = num(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Catálogo de antenas CSV con encabezado: codigo, lat, lon y opcionales azimut, apertura, radio. */
export function leerCatalogo(texto) {
  const l = texto.replace(/^\ufeff/, '').split(/\r?\n/).filter((x) => x.trim());
  const sep = ['\t', ';', ','].find((s) => (l[0] || '').includes(s));
  if (!sep) return null;
  const cel = (x) => x.split(sep).map((v) => v.trim().replace(/^"|"$/g, ''));
  const alias = { codigo: ['CODIGO', 'CELDA', 'CELL', 'ID', 'NOMBRE'], lat: ['LAT', 'LATITUD', 'LATITUDE'], lon: ['LON', 'LNG', 'LONG', 'LONGITUD', 'LONGITUDE'], azimut: ['AZIMUT', 'AZIMUTH', 'ACIMUT'], apertura: ['APERTURA', 'BEAMWIDTH'], radio: ['RADIO', 'RADIO KM', 'RADIUS'] };
  const cab = cel(l[0]).map((h) => normal(h).replace(/_/g, ' ')), ix = {};
  for (const k in alias) ix[k] = cab.findIndex((h) => alias[k].includes(h));
  if (ix.codigo < 0 || ix.lat < 0 || ix.lon < 0) return null;
  return l.slice(1).map(cel).map((v) => Object.fromEntries(Object.keys(alias).map((k) => [k, ix[k] < 0 ? null : k === 'codigo' ? v[ix[k]]?.toUpperCase() : num(v[ix[k]] ?? '')])))
    .filter((x) => x.codigo && x.lat != null && x.lon != null && Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180);
}

// ---------- Exportación ----------
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const PRECISION = {
  exacta: 'Altura exacta', calle: 'Calle, sin altura exacta', localidad: 'Solo localidad (aproximada)',
  mapa: 'Antena registrada en OpenStreetMap', catalogo: 'Catálogo de antenas', manual: 'Ubicada a mano',
};

export function aKML(caso, creador = '') {
  const usos = resumen(caso).usos;
  const partes = Object.values(caso.celdas).filter((c) => ubicado(caso.sitios[c.sitio])).map((c) => {
    const s = caso.sitios[c.sitio];
    const coords = contorno(s, c); coords.push(coords[0]);
    return `<Placemark><name>${esc(c.codigo)}</name><styleUrl>#c</styleUrl><description>${esc(`${dirTexto(s)}. Tecnología ${c.tec || 's/d'}. Azimut ${esOmni(c) ? 'omnidireccional' : c.azimut + '°, apertura ' + c.apertura + '°'}. Radio ${c.radio} km. Registros: ${usos[c.id] || 0}. Ubicación: ${PRECISION[s.precision]} (${s.fuente}), ${s.verificado ? 'verificada' : 'SIN VERIFICAR'}.`)}</description><MultiGeometry><Point><coordinates>${s.lon},${s.lat}</coordinates></Point><Polygon><outerBoundaryIs><LinearRing><coordinates>${coords.map((p) => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry></Placemark>`;
  });
  for (const p of caso.puntos) partes.push(`<Placemark><name>${esc(p.nombre)}</name><Point><coordinates>${p.lon},${p.lat}</coordinates></Point></Placemark>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(caso.nombre)}</name><description>${esc(creador)}</description><Style id="c"><LineStyle><color>ffb45f1f</color><width>2</width></LineStyle><PolyStyle><color>40b45f1f</color></PolyStyle></Style>\n${partes.join('\n')}\n</Document></kml>`;
}

export function aCSV(caso, registros = caso.registros) {
  // Una comilla simple delante de = + - @ evita que Excel ejecute el contenido como fórmula.
  const q = (v) => { let s = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@\t]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const cab = ['id', 'lote', 'renglon', 'tipo', 'linea', 'contraparte', 'empresa', 'inicio', 'fin', 'duracion', 'celda', 'tecnologia', 'direccion', 'azimut', 'apertura', 'radio_km', 'lat', 'lon', 'precision', 'fuente', 'verificada', 'renglon_original'];
  const filas = registros.map((r) => {
    const c = caso.celdas[r.celdas[0]], s = caso.sitios[c.sitio];
    return [r.id, r.lote, r.renglon, r.tipo, r.linea, r.contraparte, r.empresa, r.inicio.replace('T', ' '), r.fin.replace('T', ' '), r.duracion, r.celdas.map((x) => caso.celdas[x].codigo).join(' / '), c.tec, dirTexto(s), c.azimut, c.apertura, c.radio, s.lat, s.lon, s.precision ? PRECISION[s.precision] : 'sin ubicar', s.fuente, s.verificado ? 'si' : 'no', r.crudo];
  });
  return '\ufeff' + [cab, ...filas].map((f) => f.map(q).join(';')).join('\r\n');
}
