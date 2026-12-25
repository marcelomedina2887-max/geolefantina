// Informe del caso: un solo modelo y varios formatos.
import * as N from './nucleo.js';

export const CREADOR = 'CipherAnalyst';
const PIE = 'Creado por ' + CREADOR;
export const FORMATOS = {
  pdf: ['PDF', 'Listo para presentar o imprimir'], docx: ['Word (.docx)', 'Para editar o sumar a otro escrito'], xlsx: ['Excel (.xlsx)', 'Una hoja por sección'],
  html: ['Página web (.html)', 'Un solo archivo, se abre en cualquier navegador'], csv: ['Planilla simple (.csv)', 'Registros con coordenadas y renglón original'],
  kml: ['Google Earth (.kml)', 'Antenas, sectores y puntos'], geojson: ['GeoJSON (.geojson)', 'Para QGIS y otros sistemas de mapas'], json: ['Caso completo (.json)', 'Para respaldarlo o abrirlo en otro equipo'],
};
const MIME = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', html: 'text/html', csv: 'text/csv', kml: 'application/vnd.google-earth.kml+xml', geojson: 'application/geo+json', json: 'application/json', zip: 'application/zip' };
const fecha = (iso) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 19)}` : '';

/** datos: { expediente, caratula, destinatario, observaciones, nombre, cargo, matricula, organismo, firma } */
export function modelo(caso, regs, filtro, datos, mapa) {
  const c = caso, r = N.resumen(c, regs), f = filtro, usados = new Set(regs.flatMap((x) => x.celdas));
  const cs = Object.values(c.celdas).filter((x) => usados.has(x.id)), sit = (x) => c.sitios[x.sitio], hayManual = regs.some((x) => x.manual);
  const filtros = [f.linea && 'línea ' + f.linea, f.desde && 'desde ' + fecha(f.desde), f.hasta && 'hasta ' + fecha(f.hasta), f.horaDesde != null && f.horaHasta != null && `de ${f.horaDesde} a ${f.horaHasta} h`, f.sitio && 'antena ' + N.dirTexto(c.sitios[f.sitio])].filter(Boolean).join(', ');
  const secciones = [
    { titulo: 'Alcance y advertencias', parrafos: [
      `El informe comprende ${regs.length} registros${regs.length ? ` entre ${fecha(r.desde)} y ${fecha(r.hasta)}` : ''}. ${filtros ? 'Filtro aplicado: ' + filtros + '.' : 'No se aplicaron filtros.'} Los horarios son los del informe original.`,
      'Cada sector es una cobertura nominal calculada con el azimut y el radio informados y una apertura supuesta. La cobertura real depende del relieve, la edificación y el estado de la red. Una celda indica una zona probable donde estaba el equipo, no un punto exacto ni quién lo usaba.',
      'La línea punteada del mapa une antenas en orden temporal y no representa el camino recorrido.' + (hayManual ? ' Los registros con origen «a mano» fueron cargados por el usuario y no provienen de un archivo importado.' : ''),
    ] },
    { titulo: 'Antenas y sectores', hoja: 'Antenas', tabla: { cab: ['Celda', 'Dirección', 'Azimut', 'Apertura', 'Radio km', 'Coordenadas', 'Ubicación', 'Registros'], anchos: [13, 24, 10, 9, 9, 14, 21, 9], filas: cs.map((x) => {
      const s = sit(x), dif = (a, b) => (a !== b && !(b == null && a == null) ? ` (informe: ${b ?? 'sin dato'})` : '');
      return [[x.codigo, x.tec].filter(Boolean).join(' '), N.dirTexto(s), (N.esOmni(x) ? 'omni' : x.azimut + '°') + dif(x.azimut, x.azimutInf), N.esOmni(x) ? '360°' : x.apertura + '°', x.radio + dif(x.radio, x.radioInf), N.ubicado(s) ? `${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}` : '', N.ubicado(s) ? `${s.verificado ? 'Verificada' : 'SIN VERIFICAR'}. ${N.PRECISION[s.precision]}. ${s.fuente}` : 'SIN UBICAR', r.usos[x.id]];
    }) } },
  ];
  if (c.puntos.length) secciones.push({ titulo: 'Puntos de interés', hoja: 'Puntos', tabla: { cab: ['Punto', 'Coordenadas', 'Celdas que lo cubren nominalmente'], anchos: [25, 25, 50], filas: c.puntos.map((p) => [p.nombre, `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, cs.filter((x) => N.ubicado(sit(x)) && N.dentro(sit(x), x, p)).map((x) => x.codigo).join(', ') || 'ninguna']) } });
  const sal = N.saltos(c, regs).filter((x) => x.alerta);
  if (sal.length) secciones.push({ titulo: 'Traslados a revisar', hoja: 'Traslados', parrafos: [`Registros seguidos de una misma línea que exigen más de ${N.VELOCIDAD_ALERTA} km/h aun descontando los radios de cobertura. Pueden deberse a una ubicación errónea, al uso simultáneo o a la red.`], tabla: { cab: ['Línea', 'Desde', 'Hasta', 'Km mínimos', 'Minutos'], anchos: [28, 18, 18, 18, 18], filas: sal.map((x) => [x.linea, x.de, x.a, +x.minKm.toFixed(2), +x.minutos.toFixed(1)]) } });
  secciones.push({ titulo: 'Registros', hoja: 'Registros', tabla: { cab: ['Id', 'Inicio', 'Fin', 'Tipo', 'Línea', 'Contraparte', 'Celda', 'Origen'], anchos: [6, 15, 15, 12, 15, 13, 13, 11], filas: regs.map((x) => [x.id, fecha(x.inicio), fecha(x.fin), x.tipo, x.linea, x.contraparte, x.celdas.map((k) => c.celdas[k].codigo).join(' / '), x.manual ? `${x.lote}, a mano` : `${x.lote}, renglón ${x.renglon}`]) } });
  secciones.push({ titulo: 'Archivos de origen', hoja: 'Origen', tabla: { cab: ['Lote', 'Nombre', 'Registros', 'Repetidos', 'Sin leer', 'SHA-256'], anchos: [7, 25, 10, 10, 9, 39], filas: c.lotes.map((l) => [l.id, l.nombre, l.agregados, l.repetidos, l.noLeidos.length, l.sha256]) } });
  if (datos.observaciones) secciones.splice(1, 0, { titulo: 'Observaciones', parrafos: datos.observaciones.split(/\n+/).filter((x) => x.trim()) });
  return {
    titulo: 'Informe de geolocalización de celdas', caso: c.nombre, mapa, secciones, firma: datos.firma || null,
    meta: [['Caso', c.nombre], ['Expediente', datos.expediente], ['Carátula', datos.caratula], ['Destinatario', datos.destinatario], ['Fecha', new Date().toLocaleString('es-AR', { dateStyle: 'long', timeStyle: 'short' })]].filter((x) => x[1]),
    firmante: [datos.nombre, datos.cargo, datos.matricula && 'Matrícula ' + datos.matricula, datos.organismo].filter(Boolean),
  };
}

// ---------- Mapa como imagen ----------
const merc = (lat, lon, z) => { const n = 256 * 2 ** z, s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n]; };
/** Compone teselas y sectores en un PNG. url(z,x,y) da la tesela; si faltan todas, se informa en la imagen. */
export async function imagenMapa(caso, regs, { url, credito, color }) {
  const usos = {}; for (const r of regs) for (const k of r.celdas) usos[k] ||= r.linea;
  const cel = Object.keys(usos).map((k) => caso.celdas[k]).filter((x) => N.ubicado(caso.sitios[x.sitio]));
  const pts = [...cel.flatMap((x) => N.contorno(caso.sitios[x.sitio], x)), ...caso.puntos.map((p) => [p.lat, p.lon])];
  if (!pts.length) return null;
  const W = 1400, H = 900, M = 50; let z = 17, caja;
  for (; z > 2; z--) {
    const q = pts.map((p) => merc(p[0], p[1], z)), xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
    caja = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    if (caja[2] - caja[0] <= W - 2 * M && caja[3] - caja[1] <= H - 2 * M) break;
  }
  const ox = (caja[0] + caja[2]) / 2 - W / 2, oy = (caja[1] + caja[3]) / 2 - H / 2, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.fillStyle = '#e9eceb'; g.fillRect(0, 0, W, H);
  const pend = []; let bien = 0;
  for (let x = Math.floor(ox / 256); x <= (ox + W) / 256; x++) for (let y = Math.floor(oy / 256); y <= (oy + H) / 256; y++) {
    pend.push(new Promise((ok) => { const i = new Image(), t = setTimeout(ok, 9000); i.crossOrigin = 'anonymous'; i.onload = () => { clearTimeout(t); g.drawImage(i, Math.round(x * 256 - ox), Math.round(y * 256 - oy)); bien++; ok(); }; i.onerror = () => { clearTimeout(t); ok(); }; i.src = url(z, x, y); }));
  }
  await Promise.all(pend);
  const pt = (la, lo) => { const [x, y] = merc(la, lo, z); return [x - ox, y - oy]; };
  const camino = (l) => { g.beginPath(); l.forEach((p, i) => { const q = pt(...p); i ? g.lineTo(...q) : g.moveTo(...q); }); };
  const tray = {};
  for (const r of regs) { const s = caso.sitios[caso.celdas[r.celdas[0]].sitio]; if (N.ubicado(s)) { const t = (tray[r.linea] ||= []); if (t.at(-1) !== s) t.push(s); } }
  for (const l in tray) if (tray[l].length > 1) { g.setLineDash([3, 9]); g.lineWidth = 3; g.strokeStyle = color(l); camino(tray[l].map((s) => [s.lat, s.lon])); g.stroke(); }
  for (const x of cel) {
    const s = caso.sitios[x.sitio], c = color(usos[x.id]);
    camino(N.contorno(s, x)); g.closePath(); g.globalAlpha = 0.2; g.fillStyle = c; g.fill(); g.globalAlpha = 1; g.strokeStyle = c; g.lineWidth = 2.5; g.setLineDash(s.verificado ? [] : [10, 8]); g.stroke(); g.setLineDash([]);
    if (!N.esOmni(x)) { const d = N.destino(s, x.azimut, x.radio); camino([[s.lat, s.lon], [d.lat, d.lon]]); g.stroke(); }
  }
  const usadas = [];
  const etiqueta = (t, x, y) => { // evita encimar rótulos
    g.font = '600 19px system-ui,Arial,sans-serif'; const w = g.measureText(t).width; let k = 0;
    if (x + 16 + w > W - 8) x -= w + 32;
    while (k++ < 12 && usadas.some((u) => Math.abs(u[1] - y) < 22 && x < u[0] + u[2] && u[0] < x + w)) y += 22;
    usadas.push([x, y, w]); g.lineWidth = 5; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.strokeText(t, x + 16, y + 7); g.fillStyle = '#16232e'; g.fillText(t, x + 16, y + 7);
  };
  const dibujados = {}; for (const x of cel) (dibujados[x.sitio] ||= []).push(x);
  for (const k in dibujados) { const s = caso.sitios[k], [x, y] = pt(s.lat, s.lon); g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = color(usos[dibujados[k][0].id]); g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); etiqueta([...new Set(dibujados[k].map((q) => q.codigo))].join(', '), x, y); }
  for (const p of caso.puntos) { const [x, y] = pt(p.lat, p.lon); g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillStyle = '#a5202b'; g.fillRect(-9, -9, 18, 18); g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeRect(-9, -9, 18, 18); g.restore(); etiqueta(p.nombre, x, y); }
  // Referencias, escala, norte y crédito
  const ls = [...new Set(cel.map((x) => usos[x.id]))].slice(0, 8), alto = 16 + 26 * (ls.length + 1); g.fillStyle = '#ffffffe6'; g.fillRect(12, 12, 250, alto); g.font = '18px system-ui,Arial,sans-serif';
  ls.forEach((l, i) => { g.fillStyle = color(l); g.beginPath(); g.arc(30, 33 + i * 26, 7, 0, 7); g.fill(); g.fillStyle = '#16232e'; g.fillText(l, 46, 39 + i * 26); });
  const yv = 33 + ls.length * 26; g.setLineDash([7, 5]); g.lineWidth = 2; g.strokeStyle = '#16232e'; g.beginPath(); g.moveTo(21, yv); g.lineTo(41, yv); g.stroke(); g.setLineDash([]); g.fillStyle = '#16232e'; g.fillText('Antena sin verificar', 46, yv + 6);
  const latC = Math.atan(Math.sinh(Math.PI * (1 - 2 * (oy + H / 2) / (256 * 2 ** z)))), mpp = 40075016.686 * Math.cos(latC) / (256 * 2 ** z), m = [100, 200, 500, 1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5].filter((v) => v / mpp < 260).pop() || 50;
  g.fillStyle = '#ffffffe6'; g.fillRect(12, H - 48, m / mpp + 24, 36); g.fillStyle = '#16232e'; g.fillRect(24, H - 20, m / mpp, 3); g.fillText(m >= 1000 ? m / 1000 + ' km' : m + ' m', 24, H - 26);
  g.fillStyle = '#ffffffe6'; g.fillRect(W - 62, 12, 50, 66); g.fillStyle = '#16232e'; g.beginPath(); g.moveTo(W - 37, 18); g.lineTo(W - 25, 48); g.lineTo(W - 49, 48); g.fill(); g.font = '700 20px system-ui,Arial,sans-serif'; g.fillText('N', W - 44, 71);
  const txt = bien ? credito : 'Mapa de fondo no disponible (sin conexión)'; g.font = '15px system-ui,Arial,sans-serif'; const tw = g.measureText(txt).width; g.fillStyle = '#ffffffe6'; g.fillRect(W - tw - 16, H - 26, tw + 16, 26); g.fillStyle = '#16232e'; g.fillText(txt, W - tw - 8, H - 8);
  return cv.toDataURL('image/jpeg', 0.9);
}

const bytes = (dataURL) => Uint8Array.from(atob(dataURL.split(',')[1]), (x) => x.charCodeAt(0));
const PROP_FIRMA = 3; // la firma se guarda siempre en 600 x 200

// ---------- PDF ----------
async function aPDF(m) {
  const { jsPDF, autoTable } = await import('../vendor/pdf.js');
  const d = new jsPDF({ unit: 'mm', format: 'a4', compress: true }), X = 15, A = 180, FIN = 278; let y = 20;
  // Las fuentes estándar del PDF cubren español; el resto se reemplaza a la vista.
  const L = (s) => String(s ?? '').normalize('NFC').replace(/→/g, '->').replace(/[^\u0000-\u00ff]/g, (c) => ({ '“': '"', '”': '"', '‘': "'", '’': "'", '–': '-', '—': '-', '…': '...' })[c] || '?');
  d.setProperties({ title: L(m.titulo + ' - ' + m.caso), author: L(m.firmante[0] || CREADOR), creator: CREADOR });
  const lugar = (h) => { if (y + h > FIN) { d.addPage(); y = 20; } };
  const texto = (t, tam, neg, sep = 2) => { d.setFont('helvetica', neg ? 'bold' : 'normal').setFontSize(tam).setTextColor(22, 35, 46); for (const l of d.splitTextToSize(L(t), A)) { lugar(tam * 0.45); d.text(l, X, y); y += tam * 0.45; } y += sep; };
  texto(m.titulo, 18, true, 3);
  autoTable(d, { startY: y, body: m.meta.map((r) => r.map(L)), theme: 'plain', margin: { left: X, right: X }, styles: { fontSize: 10, cellPadding: 1, textColor: [22, 35, 46] }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 32 } } }); y = d.lastAutoTable.finalY + 6;
  if (m.mapa) { const h = A * 900 / 1400; lugar(h); d.addImage(m.mapa, 'JPEG', X, y, A, h); y += h + 8; }
  for (const s of m.secciones) {
    lugar(24); texto(s.titulo, 13, true, 2); for (const p of s.parrafos || []) texto(p, 10, false, 2);
    if (s.tabla) {
      const n = s.tabla.anchos.reduce((a, b) => a + b, 0);
      autoTable(d, { startY: y, head: [s.tabla.cab.map(L)], body: s.tabla.filas.map((f) => f.map(L)), margin: { left: X, right: X, top: 18, bottom: 20 }, rowPageBreak: 'avoid', styles: { fontSize: 7.5, cellPadding: 1.3, textColor: [22, 35, 46], lineColor: [185, 194, 199], lineWidth: 0.1 }, headStyles: { fillColor: [22, 35, 46], textColor: 255 }, columnStyles: Object.fromEntries(s.tabla.anchos.map((w, i) => [i, { cellWidth: w * A / n }])) });
      y = d.lastAutoTable.finalY;
    }
    y += 7;
  }
  lugar(58); y += 6;
  if (m.firma) d.addImage(m.firma, 'PNG', X, y, 60, 20); y += 22;
  d.setDrawColor(22, 35, 46).line(X, y, X + 75, y); y += 5;
  if (m.firmante.length) m.firmante.forEach((t, i) => texto(t, i ? 9.5 : 11, !i, 0.6)); else texto('Firma y aclaración', 9.5, false);
  y += 3; texto(PIE, 10, true);
  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) { d.setPage(i).setFont('helvetica', 'normal').setFontSize(8).setTextColor(82, 97, 109); d.text(PIE, X, 289); d.text(`${i} de ${n}`, X + A, 289, { align: 'right' }); }
  return new Uint8Array(d.output('arraybuffer'));
}

// ---------- Word ----------
async function aDOCX(m) {
  const D = await import('../vendor/docx.js'), P = (t, o = {}) => new D.Paragraph({ spacing: { after: 120 }, ...o, children: [new D.TextRun({ text: String(t), ...o.run })] });
  const borde = { style: D.BorderStyle.SINGLE, size: 4, color: 'B9C2C7' }, bordes = { top: borde, bottom: borde, left: borde, right: borde }, ANCHO = 10200;
  const tabla = (t) => {
    const n = t.anchos.reduce((a, b) => a + b, 0), w = t.anchos.map((x) => Math.round(x * ANCHO / n));
    const fila = (f, cab) => new D.TableRow({ tableHeader: cab, cantSplit: true, children: f.map((v, i) => new D.TableCell({ width: { size: w[i], type: D.WidthType.DXA }, borders: bordes, margins: { top: 40, bottom: 40, left: 70, right: 70 }, shading: cab ? { type: D.ShadingType.CLEAR, fill: '16232E', color: 'auto' } : undefined, children: [new D.Paragraph({ children: [new D.TextRun({ text: String(v ?? ''), size: 15, bold: cab, color: cab ? 'FFFFFF' : undefined })] })] })) });
    return new D.Table({ width: { size: ANCHO, type: D.WidthType.DXA }, columnWidths: w, layout: D.TableLayoutType.FIXED, rows: [fila(t.cab, true), ...t.filas.map((f) => fila(f, false))] });
  };
  const h = [new D.Paragraph({ heading: D.HeadingLevel.TITLE, children: [new D.TextRun(m.titulo)] }), ...m.meta.map(([k, v]) => new D.Paragraph({ spacing: { after: 40 }, children: [new D.TextRun({ text: k + ': ', bold: true }), new D.TextRun(String(v))] }))];
  if (m.mapa) h.push(new D.Paragraph({ spacing: { before: 200, after: 200 }, children: [new D.ImageRun({ type: 'jpg', data: bytes(m.mapa), transformation: { width: 680, height: 437 }, altText: { title: 'Mapa', description: 'Mapa de antenas y sectores', name: 'mapa' } })] }));
  for (const s of m.secciones) { h.push(new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, keepNext: true, children: [new D.TextRun(s.titulo)] })); for (const p of s.parrafos || []) h.push(P(p)); if (s.tabla) h.push(tabla(s.tabla), P('')); }
  const jun = { keepNext: true, keepLines: true };
  h.push(new D.Paragraph({ ...jun, spacing: { before: 400 }, children: m.firma ? [new D.ImageRun({ type: 'png', data: bytes(m.firma), transformation: { width: 225, height: 225 / PROP_FIRMA }, altText: { title: 'Firma', description: 'Firma', name: 'firma' } })] : [] }), P('______________________________', jun));
  (m.firmante.length ? m.firmante : ['Firma y aclaración']).forEach((t, i) => h.push(P(t, { ...jun, spacing: { after: 30 }, run: { bold: !i && !!m.firmante.length } })));
  h.push(P(PIE, { spacing: { before: 200 }, run: { bold: true } }));
  const est = (size) => ({ run: { size, bold: true, color: '16232E', font: 'Calibri' }, paragraph: { spacing: { before: 240, after: 120 } } });
  const doc = new D.Document({
    creator: CREADOR, lastModifiedBy: CREADOR, title: m.titulo, description: PIE, styles: { default: { document: { run: { font: 'Calibri', size: 21 } }, title: est(38), heading1: est(27) } },
    sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1000, bottom: 1000, left: 850, right: 850 } } }, footers: { default: new D.Footer({ children: [new D.Paragraph({ tabStops: [{ type: D.TabStopType.RIGHT, position: ANCHO }], children: [new D.TextRun({ size: 16, children: [PIE, '\t', D.PageNumber.CURRENT, ' de ', D.PageNumber.TOTAL_PAGES] })] })] }) }, children: h }],
  });
  return new Uint8Array(await (await D.Packer.toBlob(doc)).arrayBuffer());
}

// ---------- Excel ----------
async function aXLSX(m) {
  const { default: escribir, printedPageHeaderFooter } = await import('../vendor/planilla.js');
  const t = (v, o) => (typeof v === 'number' ? { value: v, type: Number, ...o } : { value: String(v ?? ''), type: String, ...o }), W = { wrap: true, alignVertical: 'top' }, N1 = { fontWeight: 'bold' };
  const img = (d, ancho, alto, row, title) => ({ content: new Blob([bytes(d)]), contentType: d.slice(5, d.indexOf(';')), width: ancho, height: alto, dpi: 96, anchor: { row, column: 1 }, title });
  const res = [[t(m.titulo, { ...N1, fontSize: 16 })], ...m.meta.map(([k, v]) => [t(k, { ...N1, alignVertical: 'top' }), t(v, W)]), []];
  for (const s of m.secciones) if (!s.tabla) { res.push([t(s.titulo, N1)]); for (const p of s.parrafos) res.push([null, t(p, W)]); }
  res.push([]); const im = [];
  if (m.firma) { im.push(img(m.firma, 240, 80, res.length + 1, 'Firma')); for (let i = 0; i < 5; i++) res.push([]); }
  res.push([t('______________________')]); (m.firmante.length ? m.firmante : ['Firma y aclaración']).forEach((x) => res.push([t(x)])); res.push([t(PIE, N1)]);
  const pie = { printedPageFooter: { left: PIE, right: '&P de &N' } };
  const hojas = [{ sheet: 'Resumen', data: res, columns: [{ width: 24 }, { width: 100 }], images: im, orientation: 'landscape', ...pie }];
  if (m.mapa) hojas.push({ sheet: 'Mapa', data: [[t('Mapa de antenas y sectores', N1)], []], images: [img(m.mapa, 1050, 675, 3, 'Mapa')], orientation: 'landscape', ...pie });
  for (const s of m.secciones) if (s.tabla) hojas.push({ sheet: s.hoja, stickyRowsCount: 1, orientation: 'landscape', columns: s.tabla.anchos.map((a) => ({ width: Math.max(10, Math.round(a * 1.4)) })), data: [s.tabla.cab.map((x) => t(x, { ...N1, backgroundColor: '#16232e', textColor: '#ffffff' })), ...s.tabla.filas.map((f) => f.map((v) => t(v, W)))], ...pie });
  const r = await escribir(hojas, { features: [printedPageHeaderFooter] }).toBlob();
  return new Uint8Array(await r.arrayBuffer());
}

// ---------- HTML, GeoJSON ----------
function aHTML(m) {
  const e = N.esc, tabla = (t) => `<div class="t"><table><thead><tr>${t.cab.map((x) => `<th>${e(x)}</th>`).join('')}</tr></thead><tbody>${t.filas.map((f) => `<tr>${f.map((v) => `<td>${e(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  return `<!doctype html><html lang="es-AR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="author" content="${CREADOR}"><title>${e(m.titulo)} - ${e(m.caso)}</title><style>body{font:15px/1.5 system-ui,Arial,sans-serif;color:#16232e;max-width:1000px;margin:0 auto;padding:24px 16px}h1{font-size:26px;line-height:1.2}h2{font-size:19px;margin:28px 0 8px;break-after:avoid}img{max-width:100%;height:auto}.mapa{width:100%;border:1px solid #b9c2c7}dl{display:grid;grid-template-columns:auto 1fr;gap:3px 16px}dt{font-weight:600}dd{margin:0}.t{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #b9c2c7;padding:4px 7px;text-align:left;vertical-align:top}th{background:#16232e;color:#fff}tr{break-inside:avoid}.firma{margin-top:44px;break-inside:avoid}.firma img{width:230px;display:block}.firma div{border-top:1px solid;width:290px;padding-top:6px}footer{margin-top:28px;font-weight:600}@media print{*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{font-size:11px;padding:0}table{font-size:9px}}</style></head><body><h1>${e(m.titulo)}</h1><dl>${m.meta.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl>${m.mapa ? `<img class="mapa" src="${m.mapa}" alt="Mapa de antenas y sectores">` : ''}${m.secciones.map((s) => `<h2>${e(s.titulo)}</h2>${(s.parrafos || []).map((p) => `<p>${e(p)}</p>`).join('')}${s.tabla ? tabla(s.tabla) : ''}`).join('')}<div class="firma">${m.firma ? `<img src="${m.firma}" alt="Firma">` : '<br><br>'}<div>${m.firmante.length ? m.firmante.map((x, i) => (i ? e(x) : `<b>${e(x)}</b>`)).join('<br>') : 'Firma y aclaración'}</div></div><footer>${PIE}</footer></body></html>`;
}
export function aGeoJSON(caso) {
  const usos = N.resumen(caso).usos, f = [], geo = (type, coordinates, properties) => f.push({ type: 'Feature', geometry: { type, coordinates }, properties });
  for (const x of Object.values(caso.celdas)) {
    const s = caso.sitios[x.sitio]; if (!N.ubicado(s)) continue;
    const p = { celda: x.codigo, tecnologia: x.tec, direccion: N.dirTexto(s), azimut: N.esOmni(x) ? null : x.azimut, apertura: N.esOmni(x) ? 360 : x.apertura, radio_km: x.radio, registros: usos[x.id] || 0, precision: N.PRECISION[s.precision], fuente: s.fuente, verificada: s.verificado };
    const k = N.contorno(s, x).map(([a, b]) => [b, a]); k.push(k[0]); k.reverse(); // antihorario, como pide la norma
    geo('Point', [s.lon, s.lat], { clase: 'antena', ...p }); geo('Polygon', [k], { clase: 'cobertura nominal', ...p });
  }
  for (const p of caso.puntos) geo('Point', [p.lon, p.lat], { clase: 'punto de interés', nombre: p.nombre });
  return { type: 'FeatureCollection', creado_por: CREADOR, caso: caso.nombre, features: f };
}

export async function generar(formato, m, caso, regs) {
  const u = (s) => new TextEncoder().encode(s);
  switch (formato) {
    case 'pdf': return aPDF(m); case 'docx': return aDOCX(m); case 'xlsx': return aXLSX(m); case 'html': return u(aHTML(m));
    case 'csv': return u(N.aCSV(caso, regs)); case 'kml': return u(N.aKML(caso, PIE)); case 'geojson': return u(JSON.stringify(aGeoJSON(caso), null, 1));
    case 'json': return u(JSON.stringify({ ...caso, creado_por: CREADOR }, null, 1));
  }
}
export async function comprimir(archivos) { const { zipSync } = await import('../vendor/planilla.js'); return zipSync(archivos, { level: 6 }); }
export const tipo = (f) => MIME[f];
