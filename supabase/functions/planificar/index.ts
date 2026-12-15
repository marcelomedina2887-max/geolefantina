// Piloto automático: una vez por día completa los próximos 7 días de cada negocio que lo tenga activado.
import { manejar, admin, env, json, preguntarJSON, contextoMarca, localAFecha, fechaLocal, uid, Respuesta, type Marca, type Ajustes } from "../_shared/comun.ts";

type Plan = { posts?: { fecha?: string; red?: string; formato?: string; media?: string[]; texto?: string; hashtags?: string[] }[] };

Deno.serve(manejar(async (req) => {
  if (req.headers.get("x-cron-secret") !== env("CRON_SECRET")) throw new Respuesta(401, "No autorizado");
  const db = admin();
  const { data: negocios } = await db.from("negocios").select("id,marca,ajustes").eq("ajustes->>autopiloto", "true");
  const informe: unknown[] = [];

  for (const n of negocios || []) {
    try {
      const marca = (n.marca || {}) as Marca, aj = (n.ajustes || {}) as Ajustes;
      const zona = aj.zona || "America/Argentina/Buenos_Aires";
      const ahora = new Date(), semana = new Date(ahora.getTime() + 7 * 864e5);
      const [{ data: con }, { data: medios }, { data: proximos }] = await Promise.all([
        db.from("conexiones").select("meta_ok,ig_user_id,wa_ok").eq("negocio_id", n.id).single(),
        db.from("media").select("id,data").eq("negocio_id", n.id).order("updated_at", { ascending: false }).limit(30),
        db.from("posts").select("data").eq("negocio_id", n.id).in("estado", ["programado", "borrador", "publicando"])
          .gte("publicar_en", ahora.toISOString()).lte("publicar_en", semana.toISOString()),
      ]);
      const redes = [con?.meta_ok && con?.ig_user_id ? "instagram" : "", con?.meta_ok ? "facebook" : ""].filter(Boolean);
      if (!redes.length || !medios?.length) { informe.push({ negocio: n.id, salteado: "sin redes conectadas o sin fotos" }); continue; }

      const meta = Math.max(1, Number(marca.frecuencia) || 5);
      const yaHay = (proximos || []).filter((p) => p.data.red !== "whatsapp").length;
      const faltan = meta - yaHay;
      const quiereWa = aj.promo_whatsapp && con?.wa_ok && !(proximos || []).some((p) => p.data.red === "whatsapp");
      if (faltan < Math.ceil(meta * 0.4) && !quiereWa) { informe.push({ negocio: n.id, salteado: "la semana ya está cubierta" }); continue; }

      const biblioteca = medios.map((m) => `- id ${m.id} (${m.data.type === "video" ? "video" : "foto"}): ${m.data.producto || m.data.name}${m.data.desc ? " — " + m.data.desc : ""}`).join("\n");
      const agenda = (proximos || []).map((p) => `${p.data.fecha} ${p.data.red} ${p.data.formato}`).join("\n") || "ninguna";
      const plan = await preguntarJSON<Plan>(`${contextoMarca(marca, zona)}
Biblioteca de productos disponibles:
${biblioteca}
Publicaciones ya agendadas para esta semana:
${agenda}
Armá ${Math.max(0, faltan)} publicaciones nuevas para los próximos 7 días (desde mañana, hora local), repartidas entre: ${redes.join(", ")}.${quiereWa ? `
Agregá además 1 promo para WhatsApp (red "whatsapp", formato "promo"): un mensaje breve y tentador de 2 o 3 frases, sin hashtags, para clientes que aceptaron recibir novedades.` : ""}
No choques con lo ya agendado. Variá productos, formatos (post, carrusel, historia; "reel" solo si el archivo elegido es un video) y objetivos (antojo, pedido por WhatsApp, detrás de escena, pregunta a la comunidad, fecha especial si hay una cerca). Usá horarios de alto movimiento para pastelerías. Usá solo ids de la biblioteca.
Formato: {"posts":[{"fecha":"YYYY-MM-DDTHH:MM","red":"instagram|facebook|whatsapp","formato":"post|carrusel|reel|historia|promo","media":["id"],"texto":"texto completo listo para publicar","hashtags":["#..."]}]}`);

      const ids = new Set(medios.map((m) => m.id));
      const esVideo = new Map(medios.map((m) => [m.id, m.data.type === "video"]));
      const permitidas = new Set([...redes, ...(quiereWa ? ["whatsapp"] : [])]);
      const filas = (plan.posts || [])
        .filter((x) => x.red && permitidas.has(x.red) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(x.fecha || ""))
        .map((x) => {
          const media = (x.media || []).map(String).filter((i) => ids.has(i)).slice(0, x.formato === "carrusel" ? 10 : 1);
          let formato = String(x.formato || "post");
          if (formato === "reel" && !media.some((i) => esVideo.get(i))) formato = "post";
          const fecha = x.fecha!.slice(0, 16);
          const cuando = localAFecha(fecha, zona);
          return {
            negocio_id: n.id, id: uid(),
            data: {
              id: "", red: x.red, formato, fecha, publicar_en: cuando.toISOString(), media,
              texto: String(x.texto || ""), hashtags: (x.hashtags || []).map(String),
              estado: aj.aprobar ? "borrador" : "programado", origen: "piloto", ts: Date.now(),
            },
          };
        })
        .filter((f) => new Date(f.data.publicar_en) > new Date() && (f.data.red === "whatsapp" || f.data.media.length));
      for (const f of filas) f.data.id = f.id;
      if (filas.length) {
        const { error } = await db.from("posts").insert(filas);
        if (error) throw error;
      }
      informe.push({ negocio: n.id, creadas: filas.length, ejemplo: filas[0] ? fechaLocal(new Date(filas[0].data.publicar_en), zona) : null });
    } catch (e) {
      informe.push({ negocio: n.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return json({ informe });
}));
