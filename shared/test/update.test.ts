import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneUpdate } from "../src/update.ts";

const apk = { name: "Mirror-Android.apk", browser_download_url: "https://github.com/yashmittal646/whackiest/releases/download/v0.1.7/Mirror-Android.apk" };
const rel = (body: string, assets: unknown[] = [apk]) => ({ body, assets });

test("a newer Android version in the release notes is an update", () => {
  assert.deepEqual(phoneUpdate("0.2.13", rel("**Windows app 0.1.15 · Android app 0.2.14 · Chrome extension 0.3.11**")), { version: "0.2.14", url: apk.browser_download_url });
  assert.deepEqual(phoneUpdate("0.2.9", rel("Android app 0.2.10"))?.version, "0.2.10"); // numbers, not text: 10 > 9
});
test("same, older, missing or odd releases are not", () => {
  assert.equal(phoneUpdate("0.2.13", rel("Android app 0.2.13")), null);
  assert.equal(phoneUpdate("0.2.13", rel("Android app 0.2.4")), null);
  assert.equal(phoneUpdate("0.2.13", rel("Windows app 0.1.15")), null);
  assert.equal(phoneUpdate("0.2.13", rel("Android app 0.3.0", [])), null);
  assert.equal(phoneUpdate("0.2.13", rel("Android app 0.3.0", [{ name: "Mirror-Android.apk", browser_download_url: "https://evil.example/x.apk" }])), null);
  assert.equal(phoneUpdate("0.2.13", null), null);
  assert.equal(phoneUpdate("0.2.13", { body: 5 }), null);
});
