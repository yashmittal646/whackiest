import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { findCode, incoming, validSignature } from "../../supabase/functions/whatsapp/logic.ts";

test("finds the report code in the drafted message, in any case, with or without the dash", () => {
  assert.equal(findCode("hi My Mirror report: abcd-efgh thanks"), "ABCDEFGH");
  assert.equal(findCode("My Mirror report: ABCDEFGH"), "ABCDEFGH");
  assert.equal(findCode("report"), null);
  assert.equal(findCode("ABCDEFG1"), null, "1 isn't one of Mirror's code letters");
  assert.equal(findCode("ABCDEFGHJ"), null, "too long");
});

test("Meta's signature: the right secret and body only", async () => {
  const body = '{"entry":[]}', sig = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  assert.equal(await validSignature(body, sig, "s3cret"), true);
  assert.equal(await validSignature(body + " ", sig, "s3cret"), false);
  assert.equal(await validSignature(body, sig, "other"), false);
  assert.equal(await validSignature(body, null, "s3cret"), false);
  assert.equal(await validSignature(body, sig, ""), false, "no secret set: refuse everything");
});

test("only text messages are read; status updates and images are ignored", () => {
  const p = { entry: [{ changes: [{ value: { statuses: [{ id: "x" }] } }, { value: { messages: [
    { from: "919000000000", type: "text", text: { body: "My Mirror report: ABCD-EFGH" } },
    { from: "919000000000", type: "image", image: { id: "1" } },
  ] } }] }] };
  assert.deepEqual(incoming(p), [{ from: "919000000000", text: "My Mirror report: ABCD-EFGH" }]);
  assert.deepEqual(incoming(null), []);
  assert.deepEqual(incoming({ entry: "nonsense" }), []);
});
