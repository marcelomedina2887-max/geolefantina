// Conecta la página de Facebook y la cuenta de Instagram del negocio.
// Recibe un token de usuario de Meta, lo cambia por uno de larga duración y guarda el token de la página.
import { manejar, usuario, admin, exigirMiembro, graph, env, json, Respuesta } from "../_shared/comun.ts";

type Pagina = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username?: string } };

Deno.serve(manejar(async (req) => {
  const yo = await usuario(req);
  const { negocio_id, user_token, page_id } = await req.json() as { negocio_id: string; user_token: string; page_id?: string };
  if (!negocio_id || !user_token) throw new Respuesta(400, "Faltan datos");
  const db = admin();
  await exigirMiembro(db, negocio_id, yo.id);

  const largo = await graph<{ access_token: string }>("oauth/access_token", {
    grant_type: "fb_exchange_token", client_id: env("META_APP_ID"), client_secret: env("META_APP_SECRET"), fb_exchange_token: user_token,
  }, "GET");
  const { data: paginas } = await graph<{ data: Pagina[] }>("me/accounts", {
    fields: "id,name,access_token,instagram_business_account{id,username}", access_token: largo.access_token, limit: 100,
  }, "GET");
  if (!paginas?.length) throw new Respuesta(400, "Esa cuenta de Meta no administra ninguna página de Facebook");

  const elegida = page_id ? paginas.find((p) => p.id === page_id) : paginas.length === 1 ? paginas[0] : null;
  if (!elegida) {
    return json({ elegir: paginas.map((p) => ({ id: p.id, nombre: p.name, instagram: p.instagram_business_account?.username || null })) });
  }
  const ig = elegida.instagram_business_account;
  await db.from("secretos").upsert({ negocio_id, meta_page_token: elegida.access_token });
  const fila = {
    negocio_id, meta_ok: true, meta_page_id: elegida.id, meta_page_nombre: elegida.name,
    ig_user_id: ig?.id || null, ig_usuario: ig?.username || null,
  };
  const { error } = await db.from("conexiones").upsert(fila);
  if (error) throw error;
  return json({ ok: true, pagina: elegida.name, instagram: ig?.username || null });
}));
