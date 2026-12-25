// Guardado local en IndexedDB. Los casos no salen del equipo.
let bd;
function abrir() {
  return bd ||= new Promise((ok, mal) => {
    const r = indexedDB.open('geoceldas', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('casos', { keyPath: 'id' }); r.result.createObjectStore('cache'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error);
  });
}
async function op(almacen, modo, fn) {
  const d = await abrir();
  return new Promise((ok, mal) => {
    const t = d.transaction(almacen, modo), r = fn(t.objectStore(almacen));
    t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => mal(t.error);
  });
}
export const casos = {
  lista: async () => (await op('casos', 'readonly', (s) => s.getAll())).map((c) => ({ id: c.id, nombre: c.nombre, creado: c.creado, registros: c.registros.length })),
  leer: (id) => op('casos', 'readonly', (s) => s.get(id)),
  guardar: (c) => op('casos', 'readwrite', (s) => s.put(c)),
  borrar: (id) => op('casos', 'readwrite', (s) => s.delete(id)),
};
export const cache = {
  leer: (k) => op('cache', 'readonly', (s) => s.get(k)).catch(() => null),
  guardar: (k, v) => op('cache', 'readwrite', (s) => s.put(v, k)).catch(() => {}),
  vaciar: () => op('cache', 'readwrite', (s) => s.clear()),
};
