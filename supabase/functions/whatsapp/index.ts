// Mirror's WhatsApp bot. Deploy: supabase functions deploy whatsapp --no-verify-jwt (Meta calls it without a Supabase token;
// every POST is checked against Meta's signature instead). Secrets: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_APP_SECRET,
// WHATSAPP_VERIFY_TOKEN; SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// It only relays a PDF the user's own phone made; it never reads Mirror's records (they are end-to-end encrypted anyway).
import { CODE_MINUTES, failures, findCode, incoming, REPLY, validSignature } from "./logic.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const GRAPH = "https://graph.facebook.com/v21.0";
const store = (path: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/storage/v1/${path}`, { ...init, headers: { authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`, apikey: env("SUPABASE_SERVICE_ROLE_KEY"), ...(init.headers ?? {}) } });
const send = (to: string, message: Record<string, unknown>) =>
  fetch(`${GRAPH}/${env("WHATSAPP_PHONE_ID")}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, ...message }),
  });
const say = async (to: string, body: string) => { const r = await send(to, { type: "text", text: { body } }); if (!r.ok) console.error("reply failed", r.status, (await r.text()).slice(0, 300)); return r; };

/** Report files in the bucket with their upload times. */
async function reports(): Promise<{ name: string; created: number }[]> {
  const r = await store("object/list/reports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefix: "", limit: 1000 }) });
  if (!r.ok) return [];
  return ((await r.json()) as { name: string; created_at: string }[]).map((f) => ({ name: f.name, created: Date.parse(f.created_at) }));
}
const remove = (names: string[]) => (names.length ? store("object/reports", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ prefixes: names }) }) : null);

async function deliver(to: string, code: string, files: { name: string; created: number }[]) {
  const f = files.find((x) => x.name === `${code}.pdf` && Date.now() - x.created < CODE_MINUTES * 60_000);
  const pdf = f && (await store(`object/reports/${f.name}`));
  if (!f || !pdf || !pdf.ok) return say(to, REPLY.expired);
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", new Blob([await pdf.arrayBuffer()], { type: "application/pdf" }), "Mirror weekly report.pdf");
  const up = await fetch(`${GRAPH}/${env("WHATSAPP_PHONE_ID")}/media`, { method: "POST", headers: { authorization: `Bearer ${env("WHATSAPP_TOKEN")}` }, body: form });
  const id = up.ok ? ((await up.json()) as { id?: string }).id : undefined;
  if (!id) { console.error("media upload failed", up.status); return say(to, "Sorry, I couldn't send the report just now. Please send the code again in a minute."); }
  const sent = await send(to, { type: "document", document: { id, filename: "Mirror weekly report.pdf", caption: "Your week from Mirror." } });
  if (sent.ok) await remove([f.name]);
  else console.error("send failed", sent.status, (await sent.text()).slice(0, 300));
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" && env("WHATSAPP_VERIFY_TOKEN") !== "" && url.searchParams.get("hub.verify_token") === env("WHATSAPP_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge") ?? "") : new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const body = await req.text();
  if (!(await validSignature(body, req.headers.get("x-hub-signature-256"), env("WHATSAPP_APP_SECRET")))) return new Response("Bad signature", { status: 401 });
  let payload: unknown = null;
  try { payload = JSON.parse(body); } catch { /* answered 200 below; Meta retries otherwise */ }
  const files = await reports();
  await remove(files.filter((f) => Date.now() - f.created >= CODE_MINUTES * 60_000).map((f) => f.name));
  for (const f of failures(payload)) console.error(`WhatsApp could not deliver: ${f.code} ${f.title}`);
  for (const m of incoming(payload)) {
    const code = findCode(m.text);
    try { await (code ? deliver(m.from, code, files) : say(m.from, REPLY.help)); } catch (e) { console.error("reply failed", String(e)); }
  }
  return new Response("ok");
});
