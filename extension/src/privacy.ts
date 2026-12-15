import { $, onState } from "./dom.ts";
import { load, send } from "./store.ts";
import { loadAccount, type Account } from "./sync.ts";

const redact = (a: Account | null) => a && { ...a, key: "(hidden)", session: { ...a.session, access: "(hidden)", refresh: "(hidden)" } };
// Everything in this browser's storage, nothing left out (the secrets in the account are hidden).
onState(async () => {
  const local = await chrome.storage.local.get(null), session = await chrome.storage.session.get(null);
  $("data").textContent = JSON.stringify({ local: { ...local, state: await load(), account: redact(await loadAccount()) }, session }, null, 2);
});
const m = chrome.runtime.getManifest();
$("manifest").textContent = JSON.stringify({ permissions: m.permissions, host_permissions: m.host_permissions, content_security_policy: m.content_security_policy }, null, 2);
$("forget-rules").onclick = () => void chrome.runtime.sendMessage({ cmd: "rules-clear" }).then(() => { $("forget-rules").textContent = "Corrections forgotten"; });
$("wipe").onclick = async () => {
  if (!confirm("Delete everything Mirror has stored in this browser?")) return;
  await send({ cmd: "wipe" });
  $("done").textContent = "Everything on this laptop has been deleted. Your account is unlinked here; data already synced stays in your account until you delete it on the website.";
};
