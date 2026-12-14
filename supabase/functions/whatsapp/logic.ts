// The bot's pure parts (no Deno APIs), tested from shared/test/whatsapp.test.ts.

/** A report code in a message, "abcd-efgh" or "ABCDEFGH", as stored ("ABCDEFGH"). Only Mirror's code letters count. */
export function findCode(text: string): string | null {
  const m = /(?:^|[^A-Za-z0-9])([ABCDEFGHJKMNPQRSTVWXYZ2-9]{4})-?([ABCDEFGHJKMNPQRSTVWXYZ2-9]{4})(?![A-Za-z0-9])/i.exec(text);
  return m ? (m[1]! + m[2]!).toUpperCase() : null;
}

/** Meta signs each webhook call: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body) in hex. */
export async function validSignature(body: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)));
  const want = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join(""), got = header.slice(7).toLowerCase();
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** Text messages in a webhook call; status updates, images and the rest are ignored. */
export function incoming(payload: unknown): { from: string; text: string }[] {
  const out: { from: string; text: string }[] = [];
  const entries = (payload as { entry?: unknown[] } | null)?.entry;
  for (const e of Array.isArray(entries) ? entries : [])
    for (const ch of ((e as { changes?: unknown[] }).changes ?? []))
      for (const m of ((ch as { value?: { messages?: unknown[] } }).value?.messages ?? [])) {
        const x = m as { from?: unknown; type?: unknown; text?: { body?: unknown } };
        if (x.type === "text" && typeof x.from === "string" && typeof x.text?.body === "string") out.push({ from: x.from, text: x.text.body });
      }
  return out;
}

/** Messages the bot sent that WhatsApp couldn't deliver: Meta's error code and title (no phone numbers, so they can be logged). */
export function failures(payload: unknown): { code: number; title: string }[] {
  const out: { code: number; title: string }[] = [];
  const entries = (payload as { entry?: unknown[] } | null)?.entry;
  for (const e of Array.isArray(entries) ? entries : [])
    for (const ch of ((e as { changes?: unknown[] }).changes ?? []))
      for (const st of ((ch as { value?: { statuses?: unknown[] } }).value?.statuses ?? [])) {
        const x = st as { status?: unknown; errors?: { code?: unknown; title?: unknown }[] };
        if (x.status === "failed") for (const er of x.errors ?? [{}]) out.push({ code: Number(er.code ?? 0), title: String(er.title ?? "unknown") });
      }
  return out;
}

export const REPLY = {
  expired: "That code has expired or was already used. Open Mirror and tap Get my report on WhatsApp again.",
  help: "Hi! Open Mirror and tap Get my report on WhatsApp. I'll send your week here.",
};
export const CODE_MINUTES = 30;
