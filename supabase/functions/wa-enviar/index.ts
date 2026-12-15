// Una persona del equipo le responde a un cliente desde la app (Geo queda en pausa con ese cliente).
import { manejar, usuario, admin, exigirMiembro, graph, json, Respuesta } from "../_shared/comun.ts";

Deno.serve(manejar(async (req) => {
  const yo = await usuario(req);
  const { negocio_id, telefono, texto } = await req.json() as { negocio_id: string; telefono: string; texto: string };
  if (!negocio_id || !telefono || !texto?.trim()) throw new Respuesta(400, "Faltan datos");
  const db = admin();
  await exigirMiembro(db, negocio_id, yo.id);
  const { data: c } = await db.from("conexiones").select("wa_phone_id,wa_ok").eq("negocio_id", negocio_id).single();
  const { data: s } = await db.from("secretos").select("wa_token").eq("negocio_id", negocio_id).single();
  if (!c?.wa_ok || !s?.wa_token) throw new Respuesta(400, "WhatsApp no está conectado");
  const { data: ct } = await db.from("contactos").select("ultimo_mensaje").eq("negocio_id", negocio_id).eq("telefono", telefono).maybeSingle();
  if (!ct?.ultimo_mensaje || Date.now() - new Date(ct.ultimo_mensaje).getTime() > 24 * 3600e3) {
    throw new Respuesta(400, "WhatsApp solo permite responder dentro de las 24 h del último mensaje del cliente");
  }
  const r = await graph<{ messages?: { id: string }[] }>(`${c.wa_phone_id}/messages`, {
    messaging_product: "whatsapp", to: telefono, type: "text", text: { body: texto.trim() }, access_token: s.wa_token,
  });
  await db.from("mensajes").insert({ negocio_id, telefono, rol: "persona", texto: texto.trim(), wa_id: r.messages?.[0]?.id || null });
  await db.from("contactos").update({ pausado: true }).eq("negocio_id", negocio_id).eq("telefono", telefono);
  return json({ ok: true });
}));
