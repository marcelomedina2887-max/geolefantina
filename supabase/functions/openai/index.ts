// Voz en off (texto a voz) y fotos publicitarias a partir de tus fotos, con OpenAI.
// La clave OPENAI_API_KEY queda en el servidor; la app solo manda el pedido.
import { manejar, usuario, admin, exigirMiembro, env, json, cors, Respuesta, uid } from "../_shared/comun.ts";

const OA = "https://api.openai.com/v1";
const VOCES = ["coral", "nova", "shimmer", "sage", "ballad", "ash", "onyx", "verse", "alloy", "echo", "fable"];

const ESTILOS: Record<string, string> = {
  estudio: "fondo liso de estudio en tono crema cálido, luz suave de ventana lateral y sombra suave",
  madera: "mesa de madera clara rústica con luz natural de mañana y algunos ingredientes desenfocados alrededor",
  vidriera: "vidriera elegante de pastelería con luces cálidas desenfocadas (bokeh) detrás",
  fiesta: "mesa de festejo con detalles festivos sutiles y guirnaldas de luces desenfocadas detrás",
  marca: "fondo minimalista en verde azulado profundo (#00647b) con detalles en crema (#f8f1d6) y dorado suave",
};

async function errorOpenAI(r: Response): Promise<never> {
  let msg = `OpenAI respondió ${r.status}`, code = "";
  let original = "";
  try { const j = await r.json(); msg = j?.error?.message || msg; original = msg; code = j?.error?.code || j?.error?.type || ""; } catch { /* sin cuerpo */ }
  console.error("OpenAI", r.status, code, msg);
  if (r.status === 401) msg = "La clave de OpenAI no es válida";
  else if (code === "insufficient_quota" || code === "billing_hard_limit_reached" || /credit|quota|billing/i.test(original)) msg = "Tu cuenta de OpenAI no tiene crédito: cargá saldo en platform.openai.com → Settings → Billing.";
  else if (r.status === 403 && /verif/i.test(msg)) msg = "OpenAI pide verificar tu organización para crear imágenes: platform.openai.com → Settings → Organization → Verify.";
  else if (r.status === 429) msg = "OpenAI está con muchos pedidos o tu cuenta llegó a su límite. Probá en un minuto." + (original ? ` (OpenAI: ${original.slice(0, 200)})` : "");
  throw new Respuesta(502, msg);
}

Deno.serve(manejar(async (req) => {
  const yo = await usuario(req);
  const body = await req.json() as {
    accion: "voz" | "imagen"; negocio_id: string;
    texto?: string; voz?: string;
    path?: string; estilo?: string; extra?: string; formato?: "cuadrado" | "vertical";
  };
  if (!body.negocio_id) throw new Respuesta(400, "Falta el negocio");
  const db = admin();
  await exigirMiembro(db, body.negocio_id, yo.id);
  const key = env("OPENAI_API_KEY");

  if (body.accion === "voz") {
    const texto = String(body.texto || "").trim();
    if (!texto) throw new Respuesta(400, "Falta el texto de la voz en off");
    if (texto.length > 3000) throw new Respuesta(400, "El texto de la voz es demasiado largo");
    const voz = VOCES.includes(String(body.voz)) ? body.voz : "coral";
    const r = await fetch(`${OA}/audio/speech`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("OPENAI_TTS_MODEL") || "gpt-4o-mini-tts",
        voice: voz,
        input: texto,
        instructions: "Locutora o locutor de publicidad de una pastelería argentina. Acento rioplatense, voseo natural. " +
          "Tono cálido, sonriente y tentador, ritmo ágil de reel de Instagram, sin sonar exagerado.",
        response_format: "mp3",
      }),
    });
    if (!r.ok) await errorOpenAI(r);
    // "octet-stream" para que la app lo reciba como archivo (Blob) y no como texto
    return new Response(r.body, { headers: { ...cors, "Content-Type": "application/octet-stream" } });
  }

  if (body.accion === "imagen") {
    const path = String(body.path || "");
    if (!path.startsWith(body.negocio_id + "/")) throw new Respuesta(403, "Esa foto no es de tu negocio");
    const { data: foto, error } = await db.storage.from("media").download(path);
    if (error || !foto) throw new Respuesta(404, "No se encontró la foto");
    if (!/^image\/(jpeg|png|webp)$/.test(foto.type)) throw new Respuesta(400, "Usá una foto JPG, PNG o WebP");

    const escena = ESTILOS[String(body.estilo)] || ESTILOS.estudio;
    const extra = String(body.extra || "").slice(0, 400);
    const prompt = "Convertí esta foto en una fotografía publicitaria profesional y fotorrealista para redes de una pastelería. " +
      "Mantené EXACTAMENTE el mismo producto: misma forma, decoración, colores, porciones y detalles; no agregues ni quites elementos del producto. " +
      `Escena: ${escena}. ${extra ? "Pedido adicional: " + extra + ". " : ""}` +
      "Iluminación de estudio gastronómico, foco nítido en el producto, profundidad de campo suave, colores apetitosos y naturales. " +
      "Sin texto, sin logos, sin marcas de agua, sin manos ni personas.";

    const fd = new FormData();
    fd.append("model", Deno.env.get("OPENAI_IMAGE_MODEL") || "gpt-image-1");
    fd.append("image", new File([foto], "foto." + foto.type.split("/")[1], { type: foto.type }));
    fd.append("prompt", prompt);
    fd.append("size", body.formato === "vertical" ? "1024x1536" : "1024x1024");
    fd.append("quality", "high");
    fd.append("input_fidelity", "high");
    fd.append("output_format", "jpeg");
    const r = await fetch(`${OA}/images/edits`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: fd });
    if (!r.ok) await errorOpenAI(r);
    const j = await r.json() as { data?: { b64_json?: string }[] };
    const b64 = j.data?.[0]?.b64_json;
    if (!b64) throw new Respuesta(502, "OpenAI no devolvió la imagen");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const nuevo = `${body.negocio_id}/${uid()}.jpeg`;
    const up = await db.storage.from("media").upload(nuevo, bytes, { contentType: "image/jpeg", upsert: false });
    if (up.error) throw new Respuesta(500, "No se pudo guardar la imagen nueva");
    return json({ path: nuevo });
  }

  throw new Respuesta(400, "Acción desconocida");
}));
