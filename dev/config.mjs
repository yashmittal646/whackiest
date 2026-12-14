// Shared build steps: checked config, and the privacy gate.
import { cp, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));

export async function config() {
  const file = JSON.parse(await readFile(root("mirror.config.json"), "utf8"));
  const url = (process.env.MIRROR_URL ?? file.supabaseUrl).replace(/\/+$/, "");
  const key = process.env.MIRROR_KEY ?? file.supabaseKey;
  const reportUrl = process.env.MIRROR_REPORT ?? file.reportUrl;
  if (url && !/^(https:\/\/[a-z0-9]+\.supabase\.co|http:\/\/127\.0\.0\.1:\d+)$/.test(url)) throw new Error("supabaseUrl should look like https://abc123.supabase.co");
  if (key.startsWith("sb_secret_")) throw new Error("That is a SECRET key. Use the publishable key, and rotate the secret one.");
  if (key.split(".").length === 3) {
    const { role } = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    if (role !== "anon") throw new Error(`That key has the role "${role}". Use the anon or publishable key, and rotate this one.`);
  }
  if (reportUrl && !/^(https:\/\/|http:\/\/127\.0\.0\.1:)/.test(reportUrl)) throw new Error("reportUrl must start with https://");
  // The WhatsApp bot's number, digits only with the country code (public; the bot's secrets live in Supabase).
  const bot = String(process.env.MIRROR_BOT ?? file.whatsappBot ?? "");
  if (bot && !/^[1-9]\d{7,14}$/.test(bot)) throw new Error("whatsappBot must be the bot's number in digits with the country code, e.g. 919876543210");
  return { url, key, bot, define: { __CONFIG__: JSON.stringify({ url, key }), __REPORT_URL__: JSON.stringify(reportUrl) } };
}

/** Network code may exist only in shared/src/cloud.ts. Image and video capture may not exist at all. */
export async function privacyGate() {
  const network = /\b(fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|RTCPeerConnection)/;
  const capture = /\b(MediaRecorder|toDataURL|toBlob|captureStream)\b/;
  for (const dir of ["shared/src", "extension/src", "web/src", "app/src", "desktop/src", "ui"]) for (const f of await readdir(root(dir))) {
    const text = await readFile(root(`${dir}/${f}`), "utf8");
    const bad = capture.exec(text) ?? (`${dir}/${f}` === "shared/src/cloud.ts" ? null : network.exec(text));
    // One camera file per app: the extension's and the Windows app's.
    if (/getUserMedia/.test(text) && !["extension/src/camera.ts", "desktop/src/camera.ts"].includes(`${dir}/${f}`)) throw new Error(`Privacy check failed: camera use in ${dir}/${f}`);
    if (bad) throw new Error(`Privacy check failed: ${bad[0]} in ${dir}/${f}`);
  }
  // The phone's Kotlin code: network only in Cloud.kt, and nothing that saves pictures or video anywhere.
  const kt = "app/modules/mirror-native/android/src/main/java/app/mirror/nativemod";
  for (const f of await readdir(root(kt))) {
    const text = await readFile(root(`${kt}/${f}`), "utf8");
    const bad = /\b(Bitmap\.compress|MediaRecorder|ImageCapture|VideoCapture|FileOutputStream)\b/.exec(text)
      ?? (f === "Cloud.kt" ? null : /\b(HttpURLConnection|HttpsURLConnection|OkHttp|Socket\(|openConnection)\b/.exec(text));
    if (bad) throw new Error(`Privacy check failed: ${bad[0]} in ${kt}/${f}`);
  }
}

/** The eye styles and fonts shared by the website and extension. */
export async function addUi(dist) {
  await cp(root("ui/eye.css"), `${dist}/eye.css`);
  const font = (pkg, file, to) => cp(root(`node_modules/@fontsource-variable/${pkg}/files/${file}`), `${dist}/fonts/${to}.woff2`);
  await font("anybody", "anybody-latin-standard-normal.woff2", "anybody");
  await font("schibsted-grotesk", "schibsted-grotesk-latin-wght-normal.woff2", "schibsted");
}
