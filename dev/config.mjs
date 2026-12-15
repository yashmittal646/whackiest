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

/** Every source file under these paths (a directory is walked, a file is taken as is). */
async function sources(paths, exts) {
  const out = [];
  const walk = async (rel) => {
    let entries;
    try { entries = await readdir(root(rel), { withFileTypes: true }); } catch { out.push(rel); return; }
    for (const e of entries) if (e.isDirectory() ? !["node_modules", "dist", "build", "test"].includes(e.name) : exts.test(e.name)) await walk(`${rel}/${e.name}`);
  };
  for (const p of paths) await walk(p);
  return out.filter((f) => exts.test(f));
}

/** Network code may exist only in shared/src/cloud.ts. Image and video capture may not exist at all. The CSPs are the real backstop. */
export async function privacyGate() {
  const network = new RegExp([
    String.raw`\b(fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|WebTransport|RTCPeerConnection|importScripts)`,
    String.raw`[=,(\[:?]\s*(globalThis\.|window\.|self\.)?fetch(?=\s*[;,)\]}]|\s*$)`, // const f = fetch
    String.raw`\b(globalThis|window|self)\s*\[`, // globalThis["fe"+"tch"]
    String.raw`\bimport\s*\(\s*(?!["'\x60]@?[\w./-]+["'\x60]\s*\))`, // import(url): only plain module names
    String.raw`\bnew\s+(Image|Audio)\b|\bnet\.request\b|\bnet\.fetch\b|\b(node:)?(https?|net|tls|dgram|http2)["']\s*\)|from\s+["'](node:)?(https?|net|tls|dgram|http2)["']`, // beacons, node sockets
    String.raw`<(img|script|link|iframe|video|audio|source)\b[^>]*\b(src|href)\s*=\s*["']?(https?:)?//`, // remote resources in markup
  ].join("|"), "m");
  const capture = /\b(MediaRecorder|toDataURL|toBlob|captureStream)\b/;
  const files = await sources(["shared/src", "extension/src", "extension/static", "web/src", "web/static", "app/src", "app/App.tsx", "app/index.ts", "app/plugins", "desktop/src", "desktop/static", "ui"], /\.(ts|tsx|js|mjs|cjs|html)$/);
  for (const f of files) {
    const text = await readFile(root(f), "utf8");
    const bad = capture.exec(text) ?? (f === "shared/src/cloud.ts" ? null : network.exec(text));
    // One camera file per app: the extension's and the Windows app's.
    if (/getUserMedia/.test(text) && !["extension/src/camera.ts", "desktop/src/camera.ts"].includes(f)) throw new Error(`Privacy check failed: camera use in ${f}`);
    if (bad) throw new Error(`Privacy check failed: ${bad[0]} in ${f}`);
  }
  // The phone's Kotlin code: network only in Cloud.kt, and nothing that saves pictures or video anywhere.
  const kt = "app/modules/mirror-native/android/src/main/java/app/mirror/nativemod";
  for (const f of await sources([kt], /\.kt$/)) {
    const text = await readFile(root(f), "utf8");
    const bad = /\b(Bitmap\.compress|MediaRecorder|ImageCapture|VideoCapture|FileOutputStream)\b/.exec(text)
      ?? (f.endsWith("/Cloud.kt") ? null : /\b(HttpURLConnection|HttpsURLConnection|OkHttp|WebView)\b|Socket\(|openConnection|openStream|URL\([^)]*\)\.readText/.exec(text));
    if (bad) throw new Error(`Privacy check failed: ${bad[0]} in ${f}`);
  }
}

/** The eye styles and fonts shared by the website and extension. */
export async function addUi(dist) {
  await cp(root("ui/eye.css"), `${dist}/eye.css`);
  await cp(root("ui/tour.css"), `${dist}/tour.css`);
  const font = (pkg, file, to) => cp(root(`node_modules/@fontsource-variable/${pkg}/files/${file}`), `${dist}/fonts/${to}.woff2`);
  await font("anybody", "anybody-latin-standard-normal.woff2", "anybody");
  await font("schibsted-grotesk", "schibsted-grotesk-latin-wght-normal.woff2", "schibsted");
}
