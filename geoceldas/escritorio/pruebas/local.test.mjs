import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../js/local.js';
import { Asistente, revisarEntrada, coincidir, contrastar } from '../../js/ia.js';
import { nuevoCaso, agregarLote, leerTexto } from '../../js/nucleo.js';

const chorro = (...o) => new Response(o.map((x) => JSON.stringify(x)).join('\n') + '\n');
const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
const FICHA = { capabilities: ['completion', 'tools'], model_info: { 'x.context_length': 131072 } };
/** Ollama de mentira: `turnos` son las respuestas sucesivas de /api/chat. */
function ollama(t, { turnos = [], modelos = [], fichas = {} }) {
  const pedidos = [], previo = globalThis.fetch; t.after(() => { globalThis.fetch = previo; });
  globalThis.fetch = async (u, o = {}) => {
    const r = new URL(u).pathname, c = o.body && JSON.parse(o.body);
    assert.equal(new URL(u).origin, L.SERVIDOR);
    if (r === '/api/tags') return json({ models: modelos });
    if (r === '/api/show') return json(fichas[c.model] || FICHA);
    pedidos.push(c); return turnos.shift()();
  };
  return pedidos;
}
const llamar = (name, args) => () => chorro({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] }, done: false }, { message: { content: '' }, done: true, done_reason: 'stop' });
const decir = (t) => () => chorro({ message: { role: 'assistant', content: t }, done: true, done_reason: 'stop' });
function asistente() {
  const caso = nuevoCaso('x'), cambios = [];
  agregarLote(caso, { nombre: 'x', sha: '', ...leerTexto('Localización  Si  Celular  (341) 5550000    TELEFONIA (MOVILES)  No  25/12/2026 02:59:09  25/12/2026 02:59:09  00:00  ZGERPEH11 (2G) - RIO SALADO-1618-PUEBLO ESTHER-SANTA FE - [A:0 - R:3.07]') });
  return { cambios, a: new Asistente({ caso: () => caso, cambiarSitio: (...x) => cambios.push(x), aplicarFiltro() {}, confirmar: async () => true, ajustarCeldas() {} }) };
}
const M = { tipo: 'local', modelo: 'm', contexto: 16384 }, nada = { alTexto() {}, alPaso() {} };

test('solo ofrece modelos que corren acá y saben usar herramientas', async (t) => {
  ollama(t, { modelos: [{ model: 'bueno:1', size: 1 }, { model: 'mudo:1', size: 1 }, { model: 'x:120b-cloud', size: 1 }, { model: 'y', remote_host: 'https://ollama.com', size: 1 }, { model: 'z', size: 1 }], fichas: { 'mudo:1': { capabilities: ['completion'] }, z: { ...FICHA, remote_host: 'https://ollama.com' } } });
  const r = await L.estado();
  assert.deepEqual(r.modelos.map((m) => m.id), ['bueno:1']); assert.equal(r.descartados, 4);
});
test('no manda nada a un modelo remoto aunque esté guardado', async (t) => {
  const p = ollama(t, { fichas: { m: { ...FICHA, remote_host: 'https://ollama.com' } } });
  await assert.rejects(asistente().a.preguntar('hola', M, nada), /no corre en este equipo/); assert.equal(p.length, 0);
});
test('consulta el caso, oculta teléfonos y no deja recortar datos', async (t) => {
  const p = ollama(t, { turnos: [llamar('consultar_registros', { linea: 'LINEA_1' }), decir('Fue LINEA_1.')] }), { a } = asistente(); let txt;
  await a.preguntar('¿Dónde estuvo 341 5550000?', M, { alTexto: (x) => { txt = x; }, alPaso() {} });
  assert.equal(txt, 'Fue (341) 5550000.'); assert.doesNotMatch(JSON.stringify(p), /5550000/);
  assert.equal(p[0].truncate, false); assert.equal(p[0].shift, false); assert.equal(p[0].options.num_ctx, 16384);
  const u = p[1].messages.at(-1); assert.equal(u.role, 'tool'); assert.equal(u.tool_name, 'consultar_registros');
  assert.match(u.content, /^- 2026-12-25 02:59:09: RIO SALADO 1618, PUEBLO ESTHER, SANTA FE \(R1, .*ZGERPEH11\)$/m);
  assert.deepEqual(p[0].messages.map((m) => m.role), ['system', 'user', 'assistant', 'tool', 'tool']); assert.match(p[0].messages[3].content, /S1: RIO SALADO 1618/);
});
test('rechaza coordenadas inventadas y acepta las que escribió la persona', async (t) => {
  const e = { sitio: 'S1', lat: '-33.0725', lon: -60.579, precision: 'calle', motivo: 'x' }, { a, cambios } = asistente();
  const p = ollama(t, { turnos: [llamar('ubicar_sitio', e), decir('No pude.'), llamar('ubicar_sitio', e), decir('Listo.')] });
  await a.preguntar('Ubicá la antena', M, nada); assert.equal(cambios.length, 0); assert.match(p[1].messages.at(-1).content, /no salieron de ninguna búsqueda/);
  await a.preguntar('Está en -33.0725, -60.5790', M, nada); assert.equal(cambios.length, 1); assert.equal(cambios[0][1].verificado, false); assert.match(cambios[0][1].fuente, /\(m\)/); assert.equal(cambios[0][1].precision, 'manual');
  a.anotarVistas({ candidatos: [{ lat: -33.05, lon: -60.6, precision: 'localidad' }] }); Object.values(a.ctx.caso().sitios)[0].lat = -33.0725; Object.assign(Object.values(a.ctx.caso().sitios)[0], { lon: -60.579, precision: 'manual' });
  await assert.rejects(a.ejecutar('ubicar_sitio', { ...e, lat: -33.05, lon: -60.6, precision: 'exacta' }), /más precisa/);
});
test('corrige parámetros evidentes y rechaza los demás', () => {
  assert.deepEqual(revisarEntrada('antenas_cercanas', '{"lat":"-33.1","lon":-60,"metros":"500.4","otro":1}'), { lat: -33.1, lon: -60, metros: 500 });
  assert.deepEqual(revisarEntrada('ajustar_celdas', { celdas: 'C1, C2', motivo: 'x' }), { celdas: ['C1', 'C2'], motivo: 'x' });
  assert.throws(() => revisarEntrada('antenas_cercanas', { lat: 'sur', lon: 1 }), /número/); assert.throws(() => revisarEntrada('buscar_sitio', {}), /Faltan/); assert.throws(() => revisarEntrada('borrar', {}), /No existe/);
});
test('un error deja la charla como estaba y explica qué hacer', async (t) => {
  const { a } = asistente(), casos = [[() => json({ error: 'the input length exceeds the context length' }, 400), /Nueva charla/], [() => chorro({ message: { content: 'a' } }, { error: 'llama-server process has terminated' }), /Actualizá Ollama/], [() => chorro({ message: { content: 'a' }, done: false }), /se cortó/], [() => { throw new TypeError('fetch failed'); }, /No hay conexión con Ollama/]];
  ollama(t, { turnos: casos.map((c) => c[0]) });
  for (const [, e] of casos) { await assert.rejects(a.preguntar('hola', M, nada), e); assert.equal(a.mensajes.length, 0); }
});
test('junta renglones partidos y suma el avance de la descarga', async (t) => {
  const b = new TextEncoder().encode('{"a":"ñ"}\n{"a":2}'), r = [];
  for await (const o of L.renglones(new Response(new ReadableStream({ start(c) { for (const x of b) c.enqueue(new Uint8Array([x])); c.close(); } })))) r.push(o.a);
  assert.deepEqual(r, ['ñ', 2]);
  ollama(t, { turnos: [() => chorro({ status: 'x', digest: 'a', total: 10, completed: 4 }, { status: 'x', digest: 'b', total: 10 }, { status: 'success' }), () => chorro({ status: 'x' })] });
  const v = []; await L.descargar('m', (h, tt) => v.push([h, tt])); assert.deepEqual(v[1], [4, 20]); await assert.rejects(L.descargar('m', () => {}), /se cortó/);
});
test('encuentra líneas distintas en la misma antena', () => {
  const c = nuevoCaso('x'), g = (n, h, h2, dir) => `Llamada  Si  Celular  (341) ${n}    TELEFONIA (MOVILES)  No  25/12/2026 ${h}  25/12/2026 ${h2}  00:00  X1 (2G) - ${dir}-PUEBLO ESTHER-SANTA FE - [A:0 - R:3]`;
  agregarLote(c, { nombre: 'x', sha: '', ...leerTexto([g('5550000', '02:00:00', '02:30:00', 'RIO SALADO-1618'), g('5550001', '02:20:00', '02:21:00', 'RIO SALADO-1618'), g('5550002', '03:20:00', '03:20:00', 'RIO SALADO-1618'), g('5550000', '02:40:00', '02:40:00', 'RIO SALADO-1618')].join('\n')) });
  const v = (m) => coincidir(c, m).map((x) => [x.a.linea.slice(-1), x.b.linea.slice(-1), x.minutos]);
  assert.deepEqual(v(20), [['0', '1', 0], ['1', '0', 19]]); assert.equal(v(60).length, 5);
});
import { TEXTO_EJEMPLO } from '../../js/ejemplo.js';
test('el control detecta registros mal atribuidos, inexistentes y omitidos', () => {
  const c = nuevoCaso('x'); agregarLote(c, { nombre: 'x', sha: '', ...leerTexto(TEXTO_EJEMPLO) });
  const P = '¿En qué antenas estuvo la línea (341) 5550101?', v = (t, p = P) => contrastar(t, c, p);
  const reng = (id) => { const x = c.registros.find((r) => r.id === id), s = c.sitios[c.celdas[x.celdas[0]].sitio]; return `- ${x.inicio.replace('T', ' ')}: ${s.calle} ${s.numero}, ${s.localidad} (${id})`; };
  const todos = c.registros.filter((x) => x.linea === '(341) 5550101').map((x) => x.id);
  assert.deepEqual(v(todos.map(reng).join('\n')).avisos, []); assert.equal(v(todos.map(reng).join('\n')).citados.length, 7);
  // Errores que cometió de verdad un modelo local en las pruebas.
  assert.match(v('* **AV PELLEGRINI 1500, ROSARIO**:\n  * 2026-12-25 00:12:40\n  * 2026-12-25 03:40:15').avisos.join(), /mal atribuido: R6 .*RIO SALADO/);
  assert.match(v('* **Celda EJROS41**:\n  * 2026-12-25 00:12:40 (Registro R1)\n  * 2026-12-25 03:46:10 (Registro R11)').avisos.join(), /mal atribuido: R11 es de \(341\) 5550202/);
  assert.match(v(todos.filter((x) => x !== 'R5' && x !== 'R6').map(reng).join('\n')).avisos.join(), /no se mencionan: R5 .*R6/);
  assert.match(v('Estuvo en R99.').avisos.join(), /R99 no existe/); assert.match(v('El 2026-12-25 04:04:04 llamó.').avisos.join(), /No hay ningún registro/);
  assert.match(v('R1 fue a las 25/12/2026 00:13:40').avisos.join(), /mal atribuido|No hay/);
  assert.deepEqual(v('**AV PELLEGRINI 1500**:\n* (341) 5550101 a las 00:12:40.\n* (341) 5550202 a las 03:46:10.', '').citados.map((x) => x.id), ['R1', 'R11']);
  assert.match(v('**AV PELLEGRINI 1500**:\n* a las 03:40:15.').avisos.join(), /mal atribuido: R6/);
  assert.deepEqual(v('Hola, ¿qué necesitás?').avisos, []);
  assert.deepEqual(v('Las dos líneas coincidieron en RIO SALADO 1618: R4 de (341) 5550101 y R9 de (341) 5550202.', '¿Coinciden?').avisos, []);
});
