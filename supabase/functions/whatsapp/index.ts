// Webhook de WhatsApp Business: Geo responde las consultas de los clientes.
// Meta llama a esta dirección con cada mensaje nuevo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { admin, env, graph, preguntar, contextoMarca, type Marca, type Ajustes, type Turno } from "../_shared/comun.ts";

type Entrante = { from: string; id: string; type: string; timestamp?: string; text?: { body?: string } };
type Valor = { metadata?: { phone_number_id?: string }; contacts?: { wa_id?: string; profile?: { name?: string } }[]; messages?: Entrante[] };

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    // Verificación de Meta al registrar el webhook
    if (url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === env("WA_VERIFY_TOKEN")) {
      return new Response(url.searchParams.get("hub.challenge") || "", { status: 200 });
    }
    return new Response("No autorizado", { status: 403 });
  }
  if (req.method !== "POST") return new Response("ok");

  const crudo = await req.text();
  if (!(await firmaValida(crudo, req.headers.get("x-hub-signature-256") || ""))) return new Response("Firma inválida", { status: 401 });

  const trabajo = procesar(JSON.parse(crudo)).catch((e) => console.error(e));
  // Responder enseguida a Meta y seguir trabajando en segundo plano
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(trabajo);
  else await trabajo;
  return new Response("ok");
});

async function firmaValida(cuerpo: string, firma: string): Promise<boolean> {
  if (!firma.startsWith("sha256=")) return false;
  const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(env("META_APP_SECRET")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(cuerpo)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const dada = firma.slice(7);
  if (dada.length !== hex.length) return false;
  let dif = 0;
  for (let i = 0; i < hex.length; i++) dif |= hex.charCodeAt(i) ^ dada.charCodeAt(i);
  return dif === 0;
}

async function procesar(cuerpo: { entry?: { changes?: { value?: Valor }[] }[] }) {
  const db = admin();
  for (const e of cuerpo.entry || []) for (const ch of e.changes || []) {
    const v = ch.value;
    const phoneId = v?.metadata?.phone_number_id;
    if (!phoneId || !v?.messages?.length) continue;
    const { data: con } = await db.from("conexiones").select("negocio_id,wa_phone_id").eq("wa_phone_id", phoneId).eq("wa_ok", true).maybeSingle();
    if (!con) continue;
    for (const m of v.messages) {
      const nombre = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
      await atender(db, con.negocio_id, phoneId, m, nombre);
    }
  }
}

async function atender(db: SupabaseClient, negocio: string, phoneId: string, m: Entrante, nombre?: string) {
  const texto = m.type === "text" ? (m.text?.body || "").trim() : `[El cliente mandó un mensaje de tipo ${m.type}]`;
  // Evitar responder dos veces el mismo mensaje (Meta puede reenviarlo)
  const { error: dup } = await db.from("mensajes").insert({ negocio_id: negocio, telefono: m.from, rol: "cliente", texto, wa_id: m.id });
  if (dup) return;

  const { data: previo } = await db.from("contactos").select("*").eq("negocio_id", negocio).eq("telefono", m.from).maybeSingle();
  await db.from("contactos").upsert({
    negocio_id: negocio, telefono: m.from, nombre: nombre || previo?.nombre || null,
    acepta_promos: previo?.acepta_promos || false, pausado: previo?.pausado || false, ultimo_mensaje: new Date().toISOString(),
  });

  const [{ data: neg }, { data: sec }] = await Promise.all([
    db.from("negocios").select("marca,ajustes").eq("id", negocio).single(),
    db.from("secretos").select("wa_token").eq("negocio_id", negocio).single(),
  ]);
  if (!sec?.wa_token) return;
  const marca = (neg?.marca || {}) as Marca, aj = (neg?.ajustes || {}) as Ajustes;
  const enviar = async (body: string) => {
    const r = await graph<{ messages?: { id: string }[] }>(`${phoneId}/messages`, {
      messaging_product: "whatsapp", to: m.from, type: "text", text: { body }, access_token: sec.wa_token,
    });
    await db.from("mensajes").insert({ negocio_id: negocio, telefono: m.from, rol: "geo", texto: body, wa_id: r.messages?.[0]?.id || null });
  };

  // Altas y bajas de promociones
  if (/^(baja|stop|no quiero (mas|más) promos)$/i.test(texto)) {
    await db.from("contactos").update({ acepta_promos: false }).eq("negocio_id", negocio).eq("telefono", m.from);
    return enviar("Listo, no te vamos a mandar más promociones. Si querés volver a recibirlas, escribí ALTA.");
  }
  if (/^(alta|promos?|quiero promos)$/i.test(texto)) {
    await db.from("contactos").update({ acepta_promos: true }).eq("negocio_id", negocio).eq("telefono", m.from);
    return enviar(`¡Genial! Te vamos a avisar las promos de ${marca.nombre || "la pastelería"}. Para dejar de recibirlas escribí BAJA.`);
  }
  if (previo?.pausado) return; // una persona del equipo está atendiendo esta conversación

  const { data: hist } = await db.from("mensajes").select("rol,texto").eq("negocio_id", negocio).eq("telefono", m.from)
    .order("created_at", { ascending: false }).limit(14);
  const turnos: Turno[] = [];
  for (const h of (hist || []).reverse()) {
    const role = h.rol === "cliente" ? "user" : "assistant";
    const last = turnos[turnos.length - 1];
    if (last && last.role === role) last.content += "\n" + h.texto; else turnos.push({ role, content: h.texto });
  }
  while (turnos.length && turnos[0].role !== "user") turnos.shift();
  if (!turnos.length) return;

  const primera = !(hist || []).some((h) => h.rol !== "cliente");
  const sistema = `${contextoMarca(marca, aj.zona)}
Ahora estás atendiendo el WhatsApp de la pastelería como Geo, su asistente virtual.${primera ? " Es el primer mensaje: saludá y presentate como asistente virtual." : ""}
Respondé breve (1 a 4 frases), cálido y claro, sin markdown.
No confirmes pedidos, precios, stock, horarios ni entregas que no estén en los datos de la marca: tomá los datos del pedido (qué, cuándo, para cuántos) y decí que una persona del equipo lo confirma a la brevedad.
Si el cliente pide hablar con una persona, tiene un reclamo o algo que no podés resolver, decí que ya avisaste al equipo y terminá tu respuesta con la marca [PERSONA].
Si el cliente quiere recibir promociones, decile que escriba ALTA.`;

  let respuesta: string;
  try {
    respuesta = await preguntar(turnos, { sistema, rapido: true });
  } catch {
    respuesta = "¡Gracias por escribirnos! En un ratito te responde alguien del equipo.";
    await db.from("contactos").update({ pausado: true }).eq("negocio_id", negocio).eq("telefono", m.from);
  }
  if (respuesta.includes("[PERSONA]")) {
    respuesta = respuesta.replace(/\[PERSONA\]/g, "").trim();
    await db.from("contactos").update({ pausado: true }).eq("negocio_id", negocio).eq("telefono", m.from);
  }
  if (respuesta) await enviar(respuesta.slice(0, 4000));
}
