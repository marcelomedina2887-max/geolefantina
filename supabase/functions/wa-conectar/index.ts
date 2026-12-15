// Guarda el número de WhatsApp Business (Cloud API) del negocio y comprueba que el token funcione.
import { manejar, usuario, admin, exigirMiembro, graph, json, Respuesta } from "../_shared/comun.ts";

Deno.serve(manejar(async (req) => {
  const yo = await usuario(req);
  const b = await req.json() as { negocio_id: string; phone_id: string; token: string; plantilla?: string; idioma?: string };
  if (!b.negocio_id || !b.phone_id || !b.token) throw new Respuesta(400, "Faltan datos");
  const db = admin();
  await exigirMiembro(db, b.negocio_id, yo.id);
  const tel = await graph<{ display_phone_number?: string; verified_name?: string }>(b.phone_id.trim(), {
    fields: "display_phone_number,verified_name", access_token: b.token.trim(),
  }, "GET");
  const { data: otro } = await db.from("conexiones").select("negocio_id").eq("wa_phone_id", b.phone_id.trim()).neq("negocio_id", b.negocio_id).maybeSingle();
  if (otro) throw new Respuesta(409, "Ese número ya está conectado a otro negocio");
  await db.from("secretos").upsert({ negocio_id: b.negocio_id, wa_token: b.token.trim() });
  const { error } = await db.from("conexiones").upsert({
    negocio_id: b.negocio_id, wa_ok: true, wa_phone_id: b.phone_id.trim(), wa_numero: tel.display_phone_number || null,
    wa_plantilla: (b.plantilla || "promo_semanal").trim(), wa_idioma: (b.idioma || "es_AR").trim(),
  });
  if (error) throw error;
  return json({ ok: true, numero: tel.display_phone_number, nombre: tel.verified_name });
}));
