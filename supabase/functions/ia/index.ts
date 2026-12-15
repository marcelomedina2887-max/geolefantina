// Pedidos de la app a la IA: la clave de Anthropic queda en el servidor.
import { manejar, usuario, preguntar, json, Respuesta, type Imagen } from "../_shared/comun.ts";

Deno.serve(manejar(async (req) => {
  await usuario(req);
  const { prompt, images, quick } = await req.json() as { prompt?: string; images?: Imagen[]; quick?: boolean };
  if (!prompt || typeof prompt !== "string") throw new Respuesta(400, "Falta el pedido");
  if (prompt.length > 60000) throw new Respuesta(400, "El pedido es demasiado largo");
  const imagenes = (images || []).filter((i) => i && typeof i.data === "string" && /^image\/(jpeg|png|webp|gif)$/.test(i.type)).slice(0, 6);
  const text = await preguntar(prompt, { imagenes, rapido: !!quick });
  return json({ text });
}));
