import type { DevicePacket } from "./packet.ts";
import type { Category } from "./score.ts";
import type { Activity } from "./activity.ts";
import { judgeVideo } from "./activity.ts";
import PHONE from "../phone-apps.json" with { type: "json" };
export { PHONE };
import { dayKey, dayStart } from "./time.ts";
import { newTrack, step, toPacket, type Track } from "./tracker.ts";

export interface Span { pkg: string; start: number; end: number }

// YouTube is left out on purpose: a package name cannot tell Shorts from other videos.
export const APPS: Record<string, Category> = {
  "com.zhiliaoapp.musically": "shortVideo", "com.ss.android.ugc.trill": "shortVideo",
  "com.instagram.android": "social", "com.instagram.lite": "social", "com.twitter.android": "social", "com.reddit.frontpage": "social",
  "com.facebook.katana": "social", "com.facebook.lite": "social", "com.instagram.barcelona": "social", "com.snapchat.android": "social",
  "com.pinterest": "social", "com.tumblr": "social", "xyz.blueskyweb.app": "social",
  "com.netflix.mediaclient": "video", "com.amazon.avod.thirdpartyclient": "video", "in.startv.hotstar": "video", "tv.twitch.android.app": "video",
  "com.flipkart.android": "browse", "in.amazon.mShop.android.shopping": "browse", "com.myntra.android": "browse", "com.meesho.supply": "browse",
  "com.ril.ajio": "browse", "com.fsn.nykaa": "browse", "com.cricbuzz.android": "browse", "com.july.cricinfo": "browse",
  "com.bt.bms": "browse", "in.swiggy.android": "browse", "com.application.zomato": "browse", "com.application.zomato.district": "browse", "com.net.pvr": "browse", "com.linkedin.android": "social",
  "com.dts.freefireth": "video", "com.dts.freefiremax": "video", "com.pubg.imobile": "video", "com.supercell.clashofclans": "video", "com.mojang.minecraftpe": "video",
  "com.roblox.client": "video", "com.activision.callofduty.shooter": "video",
  "com.jio.media.ondemand": "video", "com.graymatrix.did": "video", "com.sonyliv": "video", "com.crunchyroll.crunchyroid": "video",
  "com.google.android.apps.magazines": "news", "com.cnn.mobile.android.phone": "news", "com.ndtv.india": "news", "com.toi.reader.activities": "news",
};
export const classifyApp = (pkg: string): Category => APPS[pkg] ?? "neutral";

const study = PHONE.study as Record<string, string>, names = PHONE.names as Record<string, string>;
/**
 * What kind of thing an app is. YouTube needs the playing video's title, which Android shares only
 * with notification access; without it YouTube counts as "other", so a lecture never triggers an alert.
 */
/** Your corrections on this phone: package → what it is. They win over the built-in lists. Never uploaded. */
export type AppRules = Record<string, "study" | "waste" | "other" | "auto">;
/**
 * Spans come from the phone with a tag after the app's package, worked out there visit by visit (Sort.kt):
 * "#game", "#visit" when you said a visit was study, "#break" while you were on a break, "#study" or "#waste" for YouTube (by the video's title) and for apps you said depend on how you use them ("auto").
 */
export const baseApp = (pkg: string): string => pkg.split("#")[0]!;
export function phoneActivity(tagged: string, title: string | null = null, rules: AppRules = {}): Activity {
  const pkg = baseApp(tagged), tag = tagged.split("#")[1], r = rules[pkg];
  if (tag === "visit") return { category: "neutral", kind: "study", label: `Studying: ${names[pkg] ?? "this app"}` };
  if (tag === "break" && r !== "study" && !(pkg in PHONE.study)) return { category: "neutral", kind: "other", label: "On a break" };
  if (r && r !== "auto") return { category: r === "waste" ? "browse" : "neutral", kind: r, label: `${names[pkg] ?? study[pkg] ?? "This app"} (your rule)` };
  if (study[pkg]) return { category: "neutral", kind: "study", label: `Studying: ${study[pkg]}` };
  if (tag === "study") return { category: "neutral", kind: "study", label: "Learning on YouTube" };
  if (tag === "game") return { category: "video", kind: "waste", label: names[pkg] ?? "A game" };
  if (tag === "waste") return { category: pkg === PHONE.videoApp ? "video" : "browse", kind: "waste", label: names[pkg] ?? "This app" };
  if (r === "auto") return { category: "neutral", kind: "other", label: "" };
  if (pkg === PHONE.videoApp) {
    if (title === null) return { category: "neutral", kind: "other", label: "YouTube" };
    return judgeVideo(title);
  }
  const category = classifyApp(pkg);
  if (category === "neutral") return { category, kind: "other", label: "" };
  return { category, kind: category === "news" ? "news" : "waste", label: names[pkg] ?? "A feed" };
}

/** Minutes studying and on time-wasters between two times. App names are not kept. */
export function kindMinutes(spans: Span[], from: number, to: number, rules: AppRules = {}): { study: number; waste: number } {
  const out = { study: 0, waste: 0 };
  for (const s of spans) {
    const ms = Math.min(s.end, to) - Math.max(s.start, from), k = phoneActivity(s.pkg, null, rules).kind;
    if (ms > 0 && (k === "study" || k === "waste")) out[k] += ms;
  }
  return { study: Math.round(out.study / 60000), waste: Math.round(out.waste / 60000) };
}

/** Runs the same scoring as the laptop, minute by minute, over recorded foreground spans. */
export function trackPhone(spans: Span[], from: number, to: number, rules: AppRules = {}): Track {
  let track = newTrack(), last = "", i = 0;
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  for (let t = from; t + 60000 <= to; t += 60000) {
    while (i < sorted.length && sorted[i]!.end <= t) i++;
    const time = new Map<string, number>();
    let switches = 0;
    for (let j = i; j < sorted.length && sorted[j]!.start < t + 60000; j++) {
      const s = sorted[j]!;
      time.set(s.pkg, (time.get(s.pkg) ?? 0) + Math.min(s.end, t + 60000) - Math.max(s.start, t));
      if (s.start >= t && baseApp(s.pkg) !== last) switches++;
      last = baseApp(s.pkg);
    }
    const total = [...time.values()].reduce((a, b) => a + b, 0);
    const main = [...time].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
    const act = phoneActivity(main, null, rules);
    track = step(track, { now: t, active: total >= 30000, category: act.category, switches, slouching: null, kind: act.kind, rest: main.endsWith("#break") }).track;
  }
  return track;
}

/** The last `days` days including today, as packets. Days with no use are left out. */
export function phoneWindow(now: number, days: number): number {
  const d = new Date(dayStart(now));
  d.setDate(d.getDate() - (days - 1));
  return d.getTime();
}
export function phonePackets(track: Track, now: number): DevicePacket[] {
  return Object.entries(track.days).map(([date, day]) => toPacket(date, day, false, now, "phone"));
}

/** Android forgets old events, so a recount must never shrink a finished day. */
export function keepFuller(stored: DevicePacket[], recount: DevicePacket[], now: number): DevicePacket[] {
  const by = new Map(stored.map((p) => [p.date, p]));
  for (const p of recount) { const old = by.get(p.date); if (!old || p.date === dayKey(now) || p.screenMin >= old.screenMin) by.set(p.date, p); }
  return [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-60);
}

/**
 * Stretches of 45+ minutes today (08:00-22:00, not asleep) with no app in use on the phone: the times Mirror
 * may ask about ("Were you studying off-screen?"). It never counts them itself. Longest four, in time order.
 */
export function freeStretches(spans: Span[], now: number, sleep: { start: number; end: number } | null = null): { from: number; to: number }[] {
  const d = new Date(dayStart(now));
  const from = d.setHours(8, 0, 0, 0), to = Math.min(now, d.setHours(22, 0, 0, 0));
  const busy: [number, number][] = [...spans.map((s): [number, number] => [s.start, s.end]), ...(sleep ? [[sleep.start, sleep.end] as [number, number]] : [])].filter(([a, b]) => b > from && a < to).sort((a, b) => a[0] - b[0]);
  const out: { from: number; to: number }[] = [];
  let at = from;
  for (const [a, b] of [...busy, [to, to] as [number, number]]) {
    if (a - at >= 45 * 60000) out.push({ from: at, to: a });
    at = Math.max(at, b);
  }
  return out.sort((x, y) => y.to - y.from - (x.to - x.from)).slice(0, 4).sort((x, y) => x.from - y.from);
}
