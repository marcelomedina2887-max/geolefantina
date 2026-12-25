// Modelos de IA que corren en esta computadora, a través de Ollama.
export const SERVIDOR = 'http://127.0.0.1:11434';
export const SUGERIDOS = [
  { id: 'gemma4:e2b', texto: 'Gemma 4 E2B, 4,6 GB de descarga. Recomendado para equipos con 8 GB de memoria libre' },
  { id: 'gemma4:e4b', texto: 'Gemma 4 E4B, 6,6 GB de descarga. Más lento: conviene solo con placa de video' },
];
export const CONTEXTOS = [[8192, 'Corta, usa menos memoria'], [16384, 'Media'], [32768, 'Larga, usa más memoria']];

/** Error con un mensaje ya escrito para la persona. */
export class Aviso extends Error {}

const pedir = (ruta, cuerpo, signal) => fetch(SERVIDOR + ruta, { cache: 'no-store', signal, ...(cuerpo && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }) });
// Ollama también puede listar modelos que en realidad corren en su nube: esos no son locales.
export const esRemoto = (m) => !!(m.remote_host || m.remote_model || /[:-]cloud$/.test(m.model || m.name || ''));

/** { estado: 'listo' | 'apagado' | 'bloqueado', modelos: [{ id, bytes }], descartados } */
export async function estado() {
  const signal = AbortSignal.timeout(6000);
  let l;
  try { const r = await pedir('/api/tags', null, signal); if (!r.ok) throw new Error(); l = (await r.json()).models || []; }
  catch {
    // Si contesta sin dejar leer la respuesta, está abierto pero no autorizó a esta página.
    try { await fetch(SERVIDOR + '/api/tags', { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(4000) }); return { estado: 'bloqueado', modelos: [], descartados: 0 }; } catch { return { estado: 'apagado', modelos: [], descartados: 0 }; }
  }
  const fichas = await Promise.all(l.filter((m) => !esRemoto(m)).map(async (m) => {
    const id = m.model || m.name;
    try { const f = m.capabilities ? m : await (await pedir('/api/show', { model: id }, signal)).json(); return !esRemoto(f) && (f.capabilities || []).includes('tools') && { id, bytes: m.size }; } catch { return null; }
  }));
  const modelos = fichas.filter(Boolean);
  return { estado: 'listo', modelos, descartados: l.length - modelos.length };
}

// Ollama contesta un objeto JSON por renglón.
export async function* renglones(r) {
  if (!r.ok) { let e; try { e = (await r.json()).error; } catch { /* sin detalle */ } throw new Error(e || 'Error ' + r.status); }
  const lector = r.body.pipeThrough(new TextDecoderStream()).getReader(); let resto = '';
  const leer = (t) => { const o = JSON.parse(t); if (o.error) throw new Error(o.error); return o; };
  for (;;) {
    const { done, value } = await lector.read();
    resto += value || '';
    const p = resto.split('\n'); resto = p.pop();
    for (const t of p) if (t.trim()) yield leer(t);
    if (done) break;
  }
  if (resto.trim()) yield leer(resto);
}

export async function descargar(modelo, alAvance, signal) {
  const partes = new Map(); let fin = false;
  for await (const o of renglones(await pedir('/api/pull', { model: modelo }, signal))) {
    if (o.digest && o.total) partes.set(o.digest, [o.completed || 0, o.total]);
    const s = [...partes.values()].reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
    alAvance(s[0], s[1]); fin = o.status === 'success';
  }
  if (!fin) throw new Aviso('La descarga se cortó. Tocá Descargar de nuevo para seguir desde donde quedó.');
}

/** Un turno del modelo. Devuelve el mensaje completo para sumarlo al historial. */
export async function turno({ modelo, contexto, mensajes, herramientas, signal, alTexto }) {
  const f = await (await pedir('/api/show', { model: modelo }, signal)).json();
  if (f.error) throw new Error(f.error);
  if (esRemoto({ ...f, model: modelo })) throw new Aviso('Ese modelo no corre en este equipo. Elegí otro en Ajustes.');
  const tope = Object.entries(f.model_info || {}).find(([k]) => k.endsWith('.context_length'))?.[1];
  // Razonar en un equipo común duplica la espera y no evitó errores en las pruebas: de eso se ocupa el control de la aplicación.
  const pensar = (f.capabilities || []).includes('thinking') ? { think: false } : {};
  const r = await pedir('/api/chat', {
    model: modelo, messages: mensajes, stream: true, keep_alive: '15m', ...pensar,
    tools: herramientas.map((h) => ({ type: 'function', function: { name: h.name, description: h.description, parameters: h.input_schema } })),
    // Sin truncate ni shift: es mejor un aviso que una respuesta basada en datos recortados en silencio.
    options: { num_ctx: Math.min(contexto, tope || contexto), temperature: 0.2 }, truncate: false, shift: false,
  }, signal);
  const m = { role: 'assistant', content: '' }; let fin = null;
  for await (const o of renglones(r)) {
    if (o.remote_host) throw new Aviso('Ese modelo no corre en este equipo. Elegí otro en Ajustes.');
    const p = o.message || {};
    if (p.thinking) m.thinking = (m.thinking || '') + p.thinking;
    if (p.content) { m.content += p.content; alTexto(m.content); }
    if (p.tool_calls) (m.tool_calls ||= []).push(...p.tool_calls);
    if (o.done) fin = o.done_reason || 'stop';
  }
  if (!fin) throw new Aviso('El modelo se cortó antes de terminar. Probá de nuevo.');
  if (fin === 'length') throw new Error('exceeds context length');
  return m;
}

export function explicarLocal(e) {
  const t = e.message || String(e);
  if (e instanceof Aviso) return t;
  if (e instanceof TypeError && /fetch|network|load failed/i.test(t)) return 'No hay conexión con Ollama. Abrilo y probá de nuevo, o revisá Ajustes.';
  if (/context (length|size|window)|exceed.*context/i.test(t)) return 'El pedido no entra en la memoria de conversación del modelo. Tocá Nueva charla, acotá por línea o fecha, o elegí una memoria más larga en Ajustes.';
  if (/file does not exist|invalid model name/i.test(t)) return 'Ollama no tiene ningún modelo con ese nombre.';
  if (/model .*not found/i.test(t)) return 'Ese modelo ya no está instalado. Elegí otro en Ajustes.';
  if (/does not support tools/i.test(t)) return 'Ese modelo no puede consultar el caso. Elegí otro en Ajustes.';
  if (/requires more system memory|out of memory|failed to allocate|unable to allocate/i.test(t)) return 'Al equipo no le alcanza la memoria para este modelo. Elegí uno más chico o una memoria de conversación más corta en Ajustes.';
  if (/terminated|unable to load|failed to load/i.test(t)) return 'Ollama no pudo abrir ese modelo. Actualizá Ollama o elegí otro modelo en Ajustes.';
  return 'El modelo local devolvió un error: ' + t;
}
