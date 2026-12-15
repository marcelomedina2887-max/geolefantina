// Publica en Instagram, Facebook y WhatsApp las publicaciones programadas que ya están en hora.
// La llama el programador de tareas cada 5 minutos.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { manejar, admin, env, graph, dormir, json, textoFinal, Respuesta, type Marca, type Ajustes } from "../_shared/comun.ts";

type Post = { negocio_id: string; id: string; data: Record<string, unknown> };
type Archivo = { url: string; video: boolean };
type Con = { meta_ok: boolean; meta_page_id: string | null; ig_user_id: string | null; wa_ok: boolean; wa_phone_id: string | null; wa_plantilla: string | null; wa_idioma: string | null };
type Sec = { meta_page_token: string | null; wa_token: string | null };

const REDES = ["instagram", "facebook", "whatsapp"];

Deno.serve(manejar(async (req) => {
  if (req.headers.get("x-cron-secret") !== env("CRON_SECRET")) throw new Respuesta(401, "No autorizado");
  const db = admin();
  const { data: pendientes, error } = await db.from("posts").select("negocio_id,id,data")
    .eq("estado", "programado").lte("publicar_en", new Date().toISOString()).in("red", REDES)
    .order("publicar_en").limit(8);
  if (error) throw error;

  const resultados: unknown[] = [];
  for (const p of pendientes || []) {
    // Tomar la publicación (si otra ejecución ya la tomó, se saltea)
    const tomado = { ...p.data, estado: "publicando" };
    const { data: ok } = await db.from("posts").update({ data: tomado }).eq("negocio_id", p.negocio_id).eq("id", p.id).eq("estado", "programado").select("id");
    if (!ok?.length) continue;
    try {
      const r = await publicarUno(db, p as Post);
      const final = r.pendiente
        ? { ...tomado, estado: "programado", ig_pendiente: r.pendiente }
        : { ...tomado, estado: "publicado", resultado: r, publicado_en: new Date().toISOString(), error: null, ig_pendiente: null };
      await db.from("posts").update({ data: final }).eq("negocio_id", p.negocio_id).eq("id", p.id);
      resultados.push({ id: p.id, ...r });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await db.from("posts").update({ data: { ...tomado, estado: "error", error: msg, ig_pendiente: null } }).eq("negocio_id", p.negocio_id).eq("id", p.id);
      resultados.push({ id: p.id, error: msg });
    }
  }
  return json({ procesadas: resultados.length, resultados });
}));

async function publicarUno(db: SupabaseClient, p: Post): Promise<Record<string, unknown> & { pendiente?: string }> {
  const d = p.data;
  const [{ data: neg }, { data: con }, { data: sec }] = await Promise.all([
    db.from("negocios").select("marca,ajustes").eq("id", p.negocio_id).single(),
    db.from("conexiones").select("*").eq("negocio_id", p.negocio_id).single(),
    db.from("secretos").select("*").eq("negocio_id", p.negocio_id).maybeSingle(),
  ]);
  const marca = (neg?.marca || {}) as Marca, aj = (neg?.ajustes || {}) as Ajustes;
  const c = con as Con, s = (sec || {}) as Sec;
  const archivos = await urlsDeMedios(db, p.negocio_id, (d.media as string[]) || []);
  const formato = String(d.formato || "post");

  if (d.red === "whatsapp") {
    if (!c?.wa_ok || !s.wa_token || !c.wa_phone_id) throw new Error("WhatsApp no está conectado");
    return await promoWhatsApp(db, p.negocio_id, c, s.wa_token, String(d.texto || ""), archivos.find((a) => !a.video)?.url);
  }
  if (!c?.meta_ok || !s.meta_page_token) throw new Error("Facebook e Instagram no están conectados");
  const texto = textoFinal(d, marca, aj);
  if (!archivos.length) throw new Error("La publicación no tiene foto ni video");

  if (d.red === "instagram") {
    if (!c.ig_user_id) throw new Error("La página de Facebook no tiene una cuenta de Instagram profesional vinculada");
    return await instagram(c.ig_user_id, s.meta_page_token, archivos, texto, formato, d.ig_pendiente as string | undefined);
  }
  return await facebook(c.meta_page_id!, s.meta_page_token, archivos, texto);
}

async function urlsDeMedios(db: SupabaseClient, negocio: string, ids: string[]): Promise<Archivo[]> {
  if (!ids.length) return [];
  const { data } = await db.from("media").select("id,path,data").eq("negocio_id", negocio).in("id", ids);
  const out: Archivo[] = [];
  for (const id of ids) {
    const m = data?.find((x) => x.id === id);
    if (!m?.path) continue;
    const { data: firmada } = await db.storage.from("media").createSignedUrl(m.path, 6 * 3600);
    if (firmada?.signedUrl) out.push({ url: firmada.signedUrl, video: (m.data as { type?: string }).type === "video" });
  }
  return out;
}

// ---------- Instagram ----------
async function esperarContenedor(id: string, token: string, maxMs: number): Promise<boolean> {
  const fin = Date.now() + maxMs;
  while (Date.now() < fin) {
    const r = await graph<{ status_code?: string; status?: string }>(id, { fields: "status_code,status", access_token: token }, "GET");
    if (r.status_code === "FINISHED") return true;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new Error("Instagram no pudo procesar el archivo: " + (r.status || r.status_code));
    await dormir(5000);
  }
  return false;
}

async function instagram(ig: string, token: string, arch: Archivo[], texto: string, formato: string, pendiente?: string) {
  let contenedor = pendiente;
  if (!contenedor) {
    const historia = formato === "historia";
    if (arch.length > 1 && !historia) {
      const hijos: string[] = [];
      for (const a of arch.slice(0, 10)) {
        const h = await graph<{ id: string }>(`${ig}/media`, {
          is_carousel_item: true, access_token: token, ...(a.video ? { media_type: "VIDEO", video_url: a.url } : { image_url: a.url }),
        });
        hijos.push(h.id);
      }
      for (const h of hijos) await esperarContenedor(h, token, 60000);
      contenedor = (await graph<{ id: string }>(`${ig}/media`, { media_type: "CAROUSEL", children: hijos.join(","), caption: texto, access_token: token })).id;
    } else {
      const a = arch[0];
      const base: Record<string, unknown> = { access_token: token };
      if (historia) Object.assign(base, { media_type: "STORIES" }, a.video ? { video_url: a.url } : { image_url: a.url });
      else if (a.video) Object.assign(base, { media_type: "REELS", video_url: a.url, caption: texto, share_to_feed: true });
      else Object.assign(base, { image_url: a.url, caption: texto });
      contenedor = (await graph<{ id: string }>(`${ig}/media`, base)).id;
    }
  }
  const listo = await esperarContenedor(contenedor!, token, 90000);
  if (!listo) return { pendiente: contenedor }; // el video sigue procesándose: se publica en la próxima vuelta
  const pub = await graph<{ id: string }>(`${ig}/media_publish`, { creation_id: contenedor, access_token: token });
  const info = await graph<{ permalink?: string }>(pub.id, { fields: "permalink", access_token: token }, "GET").catch(() => ({ permalink: undefined }));
  return { instagram_id: pub.id, enlace: info.permalink || null };
}

// ---------- Facebook ----------
async function facebook(page: string, token: string, arch: Archivo[], texto: string) {
  const video = arch.find((a) => a.video);
  if (video) {
    const r = await graph<{ id: string }>(`${page}/videos`, { file_url: video.url, description: texto, access_token: token });
    return { facebook_id: r.id, enlace: `https://www.facebook.com/${r.id}` };
  }
  if (arch.length === 1) {
    const r = await graph<{ id: string; post_id?: string }>(`${page}/photos`, { url: arch[0].url, caption: texto, access_token: token });
    return { facebook_id: r.post_id || r.id, enlace: `https://www.facebook.com/${r.post_id || r.id}` };
  }
  const fotos: { media_fbid: string }[] = [];
  for (const a of arch.slice(0, 10)) {
    const f = await graph<{ id: string }>(`${page}/photos`, { url: a.url, published: false, access_token: token });
    fotos.push({ media_fbid: f.id });
  }
  const r = await graph<{ id: string }>(`${page}/feed`, { message: texto, attached_media: fotos, access_token: token });
  return { facebook_id: r.id, enlace: `https://www.facebook.com/${r.id}` };
}

// ---------- WhatsApp: promo con plantilla aprobada, solo a quienes aceptaron ----------
async function promoWhatsApp(db: SupabaseClient, negocio: string, c: Con, token: string, texto: string, imagen?: string) {
  const { data: contactos } = await db.from("contactos").select("telefono").eq("negocio_id", negocio).eq("acepta_promos", true).limit(1000);
  // Las variables de plantilla no admiten saltos de línea ni más de 4 espacios seguidos
  const cuerpo = texto.replace(/\s*\n+\s*/g, " · ").replace(/\s{4,}/g, "   ").slice(0, 1000);
  let enviados = 0;
  const errores: string[] = [];
  for (const ct of contactos || []) {
    const componentes: unknown[] = [{ type: "body", parameters: [{ type: "text", text: cuerpo }] }];
    if (imagen) componentes.unshift({ type: "header", parameters: [{ type: "image", image: { link: imagen } }] });
    try {
      await graph(`${c.wa_phone_id}/messages`, {
        messaging_product: "whatsapp", to: ct.telefono, type: "template",
        template: { name: c.wa_plantilla || "promo_semanal", language: { code: c.wa_idioma || "es_AR" }, components: componentes },
        access_token: token,
      });
      enviados++;
      await db.from("mensajes").insert({ negocio_id: negocio, telefono: ct.telefono, rol: "geo", texto: "[Promo] " + texto });
    } catch (e) {
      errores.push(e instanceof Error ? e.message : String(e));
    }
    await dormir(250);
  }
  if (!enviados && errores.length) throw new Error(errores[0]);
  return { whatsapp_enviados: enviados, whatsapp_destinatarios: contactos?.length || 0, errores: errores.slice(0, 3) };
}
