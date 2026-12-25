import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../../js/nucleo.js';

// Mismo formato que un informe real, con número ficticio.
const L = 'Localización  Si  Celular  (341) 5550000    TELECOM ARGENTINA (MOVILES)  No          25/12/2026 02:59:09  25/12/2026 02:59:09  00:00    ZGERPEH11 (2G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:0 - R:3.07]';
const cerca = (a, b, e) => assert.ok(Math.abs(a - b) <= e, `${a} vs ${b}`);

test('lee el formato del informe', () => {
  const r = N.leerRegistro(L), c = r.celdas[0];
  assert.equal(r.tipo, 'Localización'); assert.equal(r.linea, '(341) 5550000'); assert.equal(r.empresa, 'TELECOM ARGENTINA (MOVILES)');
  assert.equal(r.inicio, '2026-12-25T02:59:09'); assert.equal(r.fin, r.inicio); assert.equal(r.duracion, '00:00'); assert.equal(r.crudo, L);
  assert.deepEqual([c.codigo, c.tec, c.calle, c.numero, c.localidad, c.provincia, c.azimutInf, c.radioInf], ['ZGERPEH11', '2G', 'RIO SALADO', '1618', 'PUEBLO ESTHER', 'SANTA FE', 0, 3.07]);
});
test('tolera un solo espacio, punto y coma, tabulaciones y renglones cortados', () => {
  for (const t of [L.replace(/ +/g, ' '), L.replace(/ {2,}/g, ';'), L.replace(/ {2,}/g, '\t'), L.replace('RIO SALADO', 'RIO\nSALADO')]) {
    const { registros, noLeidos } = N.leerTexto(t);
    assert.equal(registros.length, 1, t); assert.equal(noLeidos.length, 0);
    assert.equal(registros[0].celdas[0].calle, 'RIO SALADO'); assert.equal(registros[0].empresa, 'TELECOM ARGENTINA (MOVILES)');
  }
});
test('informa lo que no pudo leer', () => {
  const { registros, noLeidos } = N.leerTexto('Tipo Linea Fecha Celda\n' + L + '\nrenglón suelto\n' + L.replace('02:59', '03:10').replaceAll('25/12', '31/02'));
  assert.equal(registros.length, 1); assert.equal(noLeidos.length, 3);
});
test('dos teléfonos y dos celdas', () => {
  const r = N.leerRegistro(L.replace('TELECOM', '(11) 45550001  TELECOM') + '  ABCD1 (4G) - AV. SAN MARTIN-S/N-ROSARIO-SANTA FE - [A:120 - R:1,5]');
  assert.equal(r.contraparte, '(11) 45550001'); assert.equal(r.celdas.length, 2); assert.equal(r.celdas[1].numero, 'S/N'); assert.equal(r.celdas[1].radioInf, 1.5);
});
test('direcciones', () => {
  assert.deepEqual(N.leerDireccion('AV CORRIENTES-1234-CAPITAL FEDERAL'), { calle: 'AV CORRIENTES', numero: '1234', localidad: '', provincia: 'CAPITAL FEDERAL' });
  assert.deepEqual(N.leerDireccion('RUTA 21-KM 5-ALVEAR-SANTA FE'), { calle: 'RUTA 21', numero: 'KM 5', localidad: 'ALVEAR', provincia: 'SANTA FE' });
  assert.equal(N.provinciaOficial('CÓRDOBA'), 'Córdoba');
});
const caso = () => { const c = N.nuevoCaso('x'); N.agregarLote(c, { nombre: 'a', sha256: 'h', ...N.leerTexto(L + '\n' + L + '\n' + L.replaceAll('02:59', '03:09').replace('RIO SALADO-1618-PUEBLO ESTHER', 'X-1-ROSARIO').replace('ZGERPEH11', 'OTRA1')) }); return c; };
test('lotes: omite repetidos y agrupa por sitio', () => {
  const c = caso(); assert.equal(c.registros.length, 2); assert.equal(c.lotes[0].repetidos, 1); assert.equal(Object.keys(c.sitios).length, 2);
});
test('geometría', () => {
  const o = { lat: -33.07, lon: -60.58 }, p = N.destino(o, 90, 3.07);
  cerca(N.distancia(o, p), 3.07, 1e-6); cerca(N.rumbo(o, p), 90, 0.01);
  const c = { azimut: 0, apertura: 120, radio: 3.07 };
  assert.ok(N.dentro(o, c, N.destino(o, 59, 3))); assert.ok(N.dentro(o, c, N.destino(o, 301, 3)));
  assert.ok(!N.dentro(o, c, N.destino(o, 61, 3))); assert.ok(!N.dentro(o, c, N.destino(o, 0, 3.1)));
  assert.ok(N.dentro(o, { ...c, omni: true }, N.destino(o, 180, 3)));
  const k = N.contorno(o, c); assert.deepEqual(k[0], [o.lat, o.lon]); cerca(N.rumbo(o, { lat: k[1][0], lon: k[1][1] }), 300, 0.01);
});
test('saltos descuentan los radios', () => {
  const c = caso(), [a, b] = Object.values(c.sitios); Object.assign(a, { lat: -33, lon: -60 }); Object.assign(b, N.destino(a, 0, 100));
  const [s] = N.saltos(c); cerca(s.km, 100, 0.01); cerca(s.minKm, 100 - 6.14, 0.01); cerca(s.kmhMin, 93.86 * 6, 0.1); assert.ok(s.alerta);
});
test('filtro horario cruza medianoche', () => {
  const c = caso(); assert.equal(N.filtrar(c, { horaDesde: 22, horaHasta: 6 }).length, 2); assert.equal(N.filtrar(c, { horaDesde: 22, horaHasta: 3 }).length, 1);
});
test('catálogo, coordenadas y exportación', () => {
  assert.deepEqual(N.leerCatalogo('codigo;latitud;longitud;azimut\nabc1;-33,5;-60,1;120')[0], { codigo: 'ABC1', lat: -33.5, lon: -60.1, azimut: 120, apertura: null, radio: null });
  assert.deepEqual(N.leerCoordenadas('-33.07, -60.58'), { lat: -33.07, lon: -60.58 }); assert.equal(N.leerCoordenadas('San Martín 100'), null);
  const c = caso(); Object.assign(Object.values(c.sitios)[0], { lat: -33, lon: -60, precision: 'exacta' });
  assert.match(N.aKML(c), /ZGERPEH11/); assert.equal(N.aCSV(c).split('\r\n').length, 3);
  assert.match(N.aCSV({ ...c, registros: [{ ...c.registros[0], empresa: '=cmd()' }] }), /"'=cmd\(\)"/);
});
test('fila de Excel', () => assert.equal(N.filaATexto(['a', new Date(Date.UTC(2026, 11, 25, 2, 59, 9)), null]), 'a\t25/12/2026 02:59:09\t'));
test('carga manual', () => {
  const c = caso(), d = { tipo: 'Localización', linea: '341 555-0000', inicio: '2026-12-25T04:00', codigo: 'zgerpeh11', tec: '2g', calle: 'Río Salado', numero: '1618', localidad: 'Pueblo Esther', provincia: 'Santa Fe', azimut: 0, radio: 3.07 };
  const { registro: r } = N.agregarManual(c, d);
  assert.equal(r.linea, '(341) 5550000'); assert.equal(r.fin, '2026-12-25T04:00:00'); assert.equal(Object.keys(c.celdas).length, 2, 'reutiliza la celda importada');
  assert.equal(r.id, 'R3'); assert.equal(c.lotes[1].nombre, 'Carga manual');
  assert.throws(() => N.agregarManual(c, d), /ya está cargado/);
  assert.throws(() => N.agregarManual(c, { ...d, inicio: '' }), /fecha/); assert.throws(() => N.agregarManual(c, { ...d, fin: '2026-12-25T03:00' }), /anterior/);
  assert.throws(() => N.agregarManual(c, { ...d, calle: '', localidad: '', codigo: 'Q1' }), /coordenadas/);
  N.agregarManual(c, { linea: '3415550009', inicio: d.inicio, codigo: 'Q1', lat: -33, lon: -60 });
  const s = c.sitios[c.celdas[c.registros.at(-1).celdas[0]].sitio]; assert.equal(s.lat, -33); assert.equal(N.dirTexto(s), 'Antena Q1');
  assert.throws(() => N.quitarManual(c, 'R1'), /importados/);
  N.quitarManual(c, 'R4'); assert.equal(Object.keys(c.sitios).length, 2); assert.equal(c.registros.length, 3);
});
