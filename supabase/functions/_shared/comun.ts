// Utilidades compartidas por las funciones de Geo.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import Anthropic from "npm:@anthropic-ai/sdk@1.20.0";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

export function env(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Falta configurar ${name} en los secretos de Supabase`);
  return v;
}

/** Cliente con permisos de servidor: solo dentro de las funciones. */
export function admin(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
}

/** Persona que llama (por su sesión) o error 401. */
export async function usuario(req: Request): Promise<{ id: string; email?: string }> {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data, error } = await admin().auth.getUser(jwt);
  if (error || !data.user) throw new Respuesta(401, "Iniciá sesión de nuevo");
  return { id: data.user.id, email: data.user.email };
}

export async function exigirMiembro(db: SupabaseClient, negocio: string, userId: string): Promise<void> {
  const { data } = await db.from("miembros").select("rol").eq("negocio_id", negocio).eq("user_id", userId).maybeSingle();
  if (!data) throw new Respuesta(403, "No sos parte de este negocio");
}

export class Respuesta extends Error {
  constructor(public status: number, mensaje: string) { super(mensaje); }
}

export function manejar(fn: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
    try {
      return await fn(req);
    } catch (e) {
      const status = e instanceof Respuesta ? e.status : 500;
      console.error(e);
      return json({ error: e instanceof Error ? e.message : (e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e)) }, status);
    }
  };
}

// ---------------- Marca ----------------
export type Marca = Record<string, string>;
export type Ajustes = { autopiloto?: boolean; aprobar?: boolean; promo_whatsapp?: boolean; link_whatsapp?: boolean; zona?: string };

export function contextoMarca(m: Marca, zona = "America/Argentina/Buenos_Aires"): string {
  const hoy = new Intl.DateTimeFormat("es-AR", { timeZone: zona, weekday: "long", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return `Sos Geo, el community manager de "${m.nombre || "la pastelería"}", una pastelería${m.ciudad ? " en " + m.ciudad : ""}. ` +
    `Tono: ${m.tono || "cálido y cercano"}. Idioma: ${m.idioma || "español rioplatense, con voseo"}. ` +
    `Instagram: ${m.ig || "no indicado"}. WhatsApp para pedidos: ${m.wa || "no indicado"}. ` +
    `Productos estrella: ${m.productos || "no indicados"}. Datos a mencionar cuando corresponda: ${m.notas || "ninguno"}. ` +
    `No inventes precios, premios, ingredientes que no se ven ni datos que no te dieron. Hoy es ${hoy}.`;
}

export function enlaceWhatsApp(m: Marca): string {
  const d = String(m.wa || "").replace(/\D/g, "");
  return d.length >= 8 ? `https://wa.me/${d}` : "";
}

export function textoFinal(post: Record<string, unknown>, m: Marca, aj: Ajustes): string {
  const tags = (post.hashtags as string[] | undefined || []).join(" ");
  const link = aj.link_whatsapp !== false ? enlaceWhatsApp(m) : "";
  return [String(post.texto || ""), link ? `📲 Pedidos por WhatsApp: ${link}` : "", tags].filter(Boolean).join("\n\n");
}

// ---------------- Claude ----------------
let cliente: Anthropic | null = null;
function claude(): Anthropic {
  if (!cliente) cliente = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
  return cliente;
}

export type Imagen = { type: string; data: string };
export type Turno = { role: "user" | "assistant"; content: string };

export async function preguntar(
  entrada: string | Turno[],
  opts: { imagenes?: Imagen[]; rapido?: boolean; sistema?: string } = {},
): Promise<string> {
  const turnos: Turno[] = typeof entrada === "string" ? [{ role: "user", content: entrada }] : entrada;
  const messages = turnos.map((t, i) => {
    const last = i === turnos.length - 1;
    if (!last || t.role !== "user" || !opts.imagenes?.length) return t;
    return {
      role: "user" as const,
      content: [
        ...opts.imagenes.slice(0, 6).map((im) => ({
          type: "image" as const,
          source: { type: "base64" as const, media_type: im.type as "image/jpeg", data: im.data },
        })),
        { type: "text" as const, text: t.content },
      ],
    };
  });
  const msg = await claude().beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    // deno-lint-ignore no-explicit-any
    ...({ fallbacks: "default" } as any),
    output_config: { effort: opts.rapido ? "low" : "medium" },
    ...(opts.sistema ? { system: opts.sistema } : {}),
    messages,
  });
  if (msg.stop_reason === "refusal") throw new Error("La IA no quiso responder este pedido");
  return msg.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
}

export async function preguntarJSON<T>(prompt: string, opts: { imagenes?: Imagen[] } = {}): Promise<T> {
  const t = await preguntar(prompt + "\n\nRespondé únicamente con el JSON, sin texto antes ni después y sin bloques de código.", opts);
  const i = t.indexOf("{"), j = t.lastIndexOf("}");
  if (i < 0 || j < i) throw new Error("La IA no respondió en el formato esperado");
  return JSON.parse(t.slice(i, j + 1)) as T;
}

// ---------------- Meta (Facebook, Instagram, WhatsApp) ----------------
export const GRAPH = `https://graph.facebook.com/${Deno.env.get("META_GRAPH_VERSION") || "v23.0"}`;

export async function graph<T = Record<string, unknown>>(
  ruta: string,
  params: Record<string, unknown>,
  metodo: "GET" | "POST" = "POST",
): Promise<T> {
  let res: Response;
  if (metodo === "GET") {
    const q = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    res = await fetch(`${GRAPH}/${ruta}?${q}`);
  } else {
    const token = params.access_token as string | undefined;
    const body = { ...params };
    delete body.access_token;
    res = await fetch(`${GRAPH}/${ruta}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (j as { error?: unknown }).error) {
    const e = (j as { error?: { message?: string } }).error;
    throw new Error(`Meta: ${e?.message || res.statusText}`);
  }
  return j as T;
}

export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Convierte "AAAA-MM-DDTHH:MM" en hora local de `zona` a una fecha real. */
export function localAFecha(local: string, zona: string): Date {
  const [d, t] = local.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = (t || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(guess));
  const g = (k: string) => Number(partes.find((p) => p.type === k)?.value);
  const comoLocal = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"));
  return new Date(guess - (comoLocal - guess));
}

export function fechaLocal(fecha: Date, zona: string): string {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zona, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(fecha);
  const g = (k: string) => partes.find((p) => p.type === k)?.value || "00";
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}`;
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
