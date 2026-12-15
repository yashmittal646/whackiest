/** The phone's "update available" card: reads "Android app X.Y.Z" from a GitHub release's notes (releases are tagged with the Windows version). */
export interface PhoneUpdate { version: string; url: string }

const nums = (v: string): number[] => v.split(".").map(Number);
function newer(a: string, b: string): boolean {
  const x = nums(a), y = nums(b);
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** `release` is GitHub's JSON (untrusted). Only an APK on github.com counts. */
export function phoneUpdate(current: string, release: unknown): PhoneUpdate | null {
  const r = release as { body?: unknown; assets?: unknown } | null;
  if (!r || typeof r.body !== "string" || !Array.isArray(r.assets)) return null;
  const version = /Android app (\d+\.\d+\.\d+)/.exec(r.body)?.[1];
  const apk = (r.assets as { name?: unknown; browser_download_url?: unknown }[]).find((a) => a?.name === "Mirror-Android.apk");
  const url = typeof apk?.browser_download_url === "string" ? apk.browser_download_url : "";
  if (!version || !url.startsWith("https://github.com/") || !newer(version, current)) return null;
  return { version, url };
}
