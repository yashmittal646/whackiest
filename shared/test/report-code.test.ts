import test from "node:test";
import assert from "node:assert/strict";
import { CloudError, reportCode, uploadReport } from "@mirror/shared";

const c = { url: "https://example.supabase.co", key: "anon" };
const u = { session: { access: "tok", refresh: "r", expiresAt: 0, userId: "me", email: "" }, key: "k" };

test("report codes: 8 characters people can't misread, in two groups, never repeating", () => {
  const codes = new Set(Array.from({ length: 1000 }, reportCode));
  assert.equal(codes.size, 1000);
  for (const x of codes) assert.match(x, /^[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}-[ABCDEFGHJKMNPQRSTVWXYZ2-9]{4}$/);
});

test("uploading a report: too large is refused before sending; otherwise one private upload under the code", async () => {
  const real = globalThis.fetch, calls: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); }) as typeof fetch;
  try {
    await assert.rejects(uploadReport(c, u, new Uint8Array(3 * 1024 * 1024)), (e: unknown) => e instanceof CloudError && /too large/.test(e.message));
    assert.equal(calls.length, 0);
    const code = await uploadReport(c, u, new Uint8Array([37, 80, 68, 70]));
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, `${c.url}/storage/v1/object/reports/${code.replace("-", "")}.pdf`);
    assert.equal(calls[0]!.init.method, "POST");
    assert.equal((calls[0]!.init.headers as Record<string, string>)["content-type"], "application/pdf");
    globalThis.fetch = (async () => new Response(JSON.stringify({ message: "new row violates row-level security policy" }), { status: 403 })) as typeof fetch;
    await assert.rejects(uploadReport(c, u, new Uint8Array(4)), /one report every 10 minutes/);
  } finally { globalThis.fetch = real; }
});
