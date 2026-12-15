import { allToday, breakNow, lockFor, isLocked, lockText, lockedText, type Lock, asBreak, type Voice, voiceOf, postureGapMs, unheededAfter, visitKey, VISIT_GAP_MS, breakAway, breakOffer, breakOver, breakUntil, endBreak, mergeBreaks, startBreak, type Break, canExtend, lastPlay, deskSeen, SEEN_MS, postureCoach, postureQuiet, nudgedElsewhere, limitReached, episodeStep, type EpisodeSeen, reclaim, LIVE_FRESH_MS, dayKey, crossContext, LIVE_HEARTBEAT_MS, liveLines, welcomeBack, type Live, activity, praiseBudget, praiseText, noteLine, nudgeBudget, nudgeText, studyPhrase, askText, choiceLabel, COOL_MS, extend, intentMinutes, phase, SESSION_CHOICES, startSession, timeUpText, type PlaySession, judgePage, unknownPage, type PageInfo, noRules, ruleTarget, type Rules, type Video, type Kind, addBlinks, describe, isLateNight, addReading, BLINK_EVERY_MIN, BURST_MIN, FOLLOW, postureStep, nudgeDetail, postureText, type PostureNudge, blinkTrend, remember, SEAT_MIN, spec, wasteSwitch, type Activity, type Pose } from "@mirror/shared";
import { clock, current, load, loadPosture, newState, type Command, type Message, type Posture, type State } from "./store.ts";
import { link, loadAccount, othersLive, shareLive, sync, syncDue, unlink } from "./sync.ts";
import { showCard } from "./overlay.ts";
import { newTrack, step } from "./tracker.ts";
import { addFace, newDay, offState, mergeSession, offTrack, offCredit, closeGaps, addOff, canAdd, dayStart, type OffSession, type OffNote, type Gap, type Track as SharedTrack } from "@mirror/shared";

const DEMO_MS = 2000; // one demo minute
const DEMO_LIMIT_MS = 15 * 60000; // a demo that is left on stops by itself
const IDLE_SEC = 120, STUDY_IDLE_SEC = 90;
const CHECK_MS = { real: BURST_MIN * 60000, demo: 12000 };
const BLINK_MS = BLINK_EVERY_MIN * 60000;
/** At most one posture nudge every 15 minutes. */

// All writes run one after another so events cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function update(fn: (s: State) => Promise<State | void> | State | void): Promise<void> {
  const run = queue.then(async () => {
    const s = await load();
    const next = (await fn(s)) ?? s;
    await chrome.storage.local.set({ state: next });
  });
  queue = run.catch((e) => console.error(e));
  return run;
}

/**
 * YouTube's own details for the open video: its category ("Education", "Gaming", ...), length, and channel id
 * (only to look up a rule you made). Read from the player on the page, used once to sort the video, then
 * dropped. Needs the YouTube host permission and nothing else.
 */
async function videoInfo(tab: chrome.tabs.Tab | undefined): Promise<Video | null> {
  if (!tab?.id || !/^https:\/\/(www|m)\.youtube\.com\/watch/.test(tab.url ?? "")) return null;
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, world: "MAIN",
      func: () => {
        type Response = { microformat?: { playerMicroformatRenderer?: { category?: string } }; videoDetails?: { lengthSeconds?: string; channelId?: string } };
        const p = (document.getElementById("movie_player") as unknown as { getPlayerResponse?: () => Response } | null)?.getPlayerResponse?.();
        return p ? { category: p.microformat?.playerMicroformatRenderer?.category ?? null, lengthSec: Number(p.videoDetails?.lengthSeconds) || null, channel: p.videoDetails?.channelId ?? null } : null;
      },
    });
    const v = r?.result as Video | null | undefined;
    if (!v) return null;
    return { category: typeof v.category === "string" ? v.category.slice(0, 40) : null, lengthSec: typeof v.lengthSec === "number" ? v.lengthSec : null, channel: typeof v.channel === "string" ? v.channel.slice(0, 40) : null };
  } catch { return null; }
}
/** Your corrections ("this site is study"), kept in this browser only. */
const loadRules = async (): Promise<Rules> => ({ ...noRules(), ...((await chrome.storage.local.get("rules")).rules as Rules | undefined) });

/**
 * On a site Mirror doesn't know, and only if you allowed it: the page's own description and type tags, read
 * once per page and held in memory for that tab. Never stored, never uploaded.
 */
const pages = new Map<number, { url: string; info: PageInfo | null }>();
chrome.tabs.onRemoved.addListener((id) => pages.delete(id));
async function pageInfo(tab: chrome.tabs.Tab): Promise<PageInfo | null> {
  if (!tab.id || !tab.url) return null;
  const known = pages.get(tab.id);
  if (known?.url === tab.url && known.info) return known.info;
  if (!(await chrome.permissions.contains({ origins: ["https://*/*"] }))) return null;
  let info: PageInfo | null = null;
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content ?? "";
        const types: string[] = [];
        for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
          try {
            const walk = (v: unknown): void => {
              if (types.length >= 8 || !v || typeof v !== "object") return;
              if (Array.isArray(v)) { v.forEach(walk); return; }
              const o = v as Record<string, unknown>, t = o["@type"];
              for (const x of Array.isArray(t) ? t : [t]) if (typeof x === "string") types.push(x.slice(0, 40));
              walk(o["@graph"]);
            };
            walk(JSON.parse(s.textContent ?? ""));
          } catch { /* not valid JSON-LD */ }
        }
        const video = [...document.querySelectorAll("video")].some((v) => !v.paused && v.duration > 0);
        return { description: (meta('meta[name="description"]') || meta('meta[property="og:description"]')).slice(0, 300), ogType: meta('meta[property="og:type"]').slice(0, 40), types, video };
      },
    });
    info = (r?.result as PageInfo | undefined) ?? null;
  } catch { info = null; }
  // A page still loading may not have its tags yet: try again next time rather than remember nothing.
  if (info && tab.status === "complete") pages.set(tab.id, { url: tab.url, info });
  return info;
}

/** Cards are drawn only on the fixed list of time-waste sites in the manifest, whatever else you allowed. */
const CARD_HOSTS: string[] = ((chrome.runtime.getManifest().host_permissions ?? []) as string[]).map((p) => p.replace(/^https:\/\/(\*\.)?/, "").replace(/\/\*$/, ""));
const cardSite = (url: string | undefined) => { try { const h = new URL(url ?? "").hostname; return CARD_HOSTS.some((d) => h === d || h.endsWith("." + d)); } catch { return false; } };

/**
 * "This is study" on a nudge: this tab counts as study until it goes somewhere else, or you've been away two minutes.
 * The address is held in memory for the visit only.
 */
async function studying(tab: chrome.tabs.Tab | undefined, video: Video | null): Promise<boolean> {
  const v = (await chrome.storage.session.get("studyVisit")).studyVisit as { tab: number; key: string; at: number } | undefined, now = Date.now();
  if (!v) return false;
  const same = tab?.id === v.tab, here = same && visitKey(tab?.url, video?.channel ?? null) === v.key && now - v.at < VISIT_GAP_MS;
  if (!here) { if (same || now - v.at >= VISIT_GAP_MS) await chrome.storage.session.remove("studyVisit"); return false; }
  // An open tab with nobody there isn't a visit.
  if (tab?.audible || (await chrome.idle.queryState(IDLE_SEC)) === "active") await chrome.storage.session.set({ studyVisit: { ...v, at: now } });
  return true;
}
/** The active tab, sorted into a kind of activity. The address and title are used here and dropped. */
async function currentTab(): Promise<{ tab: chrome.tabs.Tab | undefined; act: Activity; video?: Video | null }> {
  const win = await chrome.windows.getLastFocused().catch(() => null);
  const [tab] = win ? await chrome.tabs.query({ active: true, windowId: win.id }) : [];
  const video = await videoInfo(tab);
  if (await studying(tab, video)) return { tab, act: { category: "neutral", kind: "study", label: "Studying: your page" }, video };
  const act = activity(tab?.url, tab?.title ?? "", video, await loadRules());
  if (tab && unknownPage(tab.url, act)) {
    const info = await pageInfo(tab);
    if (info) return { tab, act: judgePage(tab.title ?? "", info), video };
  }
  return { tab, act, video };
}

async function look(demo: boolean): Promise<{ active: boolean; category: Activity["category"]; act: Activity | null }> {
  const win = await chrome.windows.getLastFocused().catch(() => null);
  const idle = await chrome.idle.queryState(IDLE_SEC);
  // Opening Mirror's own popup must not count as leaving Chrome.
  const popup = (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.POPUP] })).length > 0;
  // A presenter may talk for minutes without touching the laptop, so the demo ignores idle.
  const away = idle === "idle" && !demo;
  if (!win || !(win.focused || popup) || idle === "locked") return { active: false, category: "neutral", act: null };
  const { tab, act } = await currentTab();
  // Study has to be done, not just open: a study page with no sound and no touch for 90 seconds isn't counted,
  // unless the camera saw you at the desk just now (reading, or writing on paper).
  const quiet = act.kind === "study" && !tab?.audible && !demo && (await chrome.idle.queryState(STUDY_IDLE_SEC)) !== "active";
  const reading = quiet && (await atDesk());
  // Watching a video means not touching the keyboard, so a tab playing sound counts as present.
  if (away && !tab?.audible && !reading) return { active: false, category: "neutral", act: null };
  if (quiet && !reading) return { active: false, category: "neutral", act: { category: "neutral", kind: "other", label: "Study page open, but no activity" } };
  return { active: true, category: act.category, act };
}

const setPosture = (p: Posture) => chrome.storage.local.set({ posture: p });
/** A camera on this laptop (this extension's, or Mirror on Windows') saw you in the last few minutes. Others asked at most once a minute. */
async function atDesk(): Promise<boolean> {
  const now = Date.now(), s = (await chrome.storage.session.get(["seenAt", "deskSeen"])) as { seenAt?: number; deskSeen?: { at: number; seen: number } };
  if (now - (s.seenAt ?? 0) < SEEN_MS) return true;
  let d = s.deskSeen;
  if (!d || now - d.at >= 60000) { d = { at: now, seen: deskSeen("browser", (await readOthers()) ?? [], 0) }; await chrome.storage.session.set({ deskSeen: d }); }
  return now - d.seen < SEEN_MS;
}
const closeCamera = () => chrome.offscreen.closeDocument().catch(() => {});
let checking = false, blinkWanted = false;

/** Opens a hidden page for one short camera check when one is due. */
/**
 * True when Mirror on Windows says (in its live note) that it checks posture with the camera: then this extension
 * doesn't, so nothing is checked or nudged twice. Asked at most every 5 minutes.
 * shortcut: needs both signed in, and assumes one Windows PC per account; a local link to the app would avoid both.
 */
async function deskChecks(): Promise<boolean> {
  const c = (await chrome.storage.session.get("deskPosture")).deskPosture as { on: boolean; at: number } | undefined;
  if (c && Date.now() - c.at < 5 * 60000) return c.on;
  const live = await readOthers();
  const on = !!live?.some((l) => l.device === "desktop" && l.posture === 1 && Date.now() - l.at < LIVE_FRESH_MS);
  await chrome.storage.session.set({ deskPosture: { on, at: Date.now() } });
  return on;
}
async function checkCamera(demo: boolean, blinkNow = false): Promise<void> {
  if (checking) return;
  checking = true;
  try {
    const p = await loadPosture(), now = Date.now();
    // A check already open gets time to finish.
    const open = (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] })).length > 0;
    if (!p.base || (!blinkNow && (await resting()))) return;
    if (open && now - Math.max(p.tried, p.blinkTried ?? 0) < 60000) {
      // Busy with another check: run the eye check as soon as it ends.
      if (blinkNow) { blinkWanted = true; await setPosture({ ...p, blinkNow: "Waiting for the posture check to finish…" }); }
      return;
    }
    // While a slouch is being confirmed, look again every 30 seconds instead of every minute.
    const following = !!p.follow && now <= p.follow.until, desk = await deskChecks();
    if (desk !== !!p.desk) await setPosture({ ...p, desk });
    const posture = !desk && !blinkNow && now - p.tried >= (demo ? CHECK_MS.demo : following ? FOLLOW.everyMs - 3000 : CHECK_MS.real - 5000);
    const blink = blinkNow || (!!p.blink && !demo && now - (p.blinkTried ?? 0) >= BLINK_MS - 5000);
    if (!posture && !blink) return;
    if ((await chrome.idle.queryState(IDLE_SEC)) === "locked") return;
    await setPosture({ ...p, tried: posture ? now : p.tried, ...(blink ? { blinkTried: now, blinkNow: "Watching your eyes for 20 seconds." } : {}) });
    await closeCamera();
    const job = encodeURIComponent(JSON.stringify({ base: [p.base, ...(p.more ?? [])], strict: p.strict ?? "normal", following, posture, blink, expressions: !!p.expressions }));
    await chrome.offscreen.createDocument({ url: `offscreen.html#${job}`, reasons: [chrome.offscreen.Reason.USER_MEDIA], justification: "A short posture or blink check. No frames are stored." });
  } catch (e) { console.error(e); } finally { checking = false; }
}
const keepReading = (m: Extract<Message, { cmd: "reading" }>) => update(async (s) => {
  await closeCamera();
  const p = await loadPosture();
  if (!p.base) return;
  p.error = m.error;
  if (m.reading) p.last = { ...m.reading, at: Date.now() };
  let t = current(s), kind: Nudge | null = null;
  const now = clock(s);
  if (m.blinked) {
    p.blinkNow = m.blink === null ? "Couldn't read your eyes. Face the camera, with more light." : `${m.blink} blinks a minute${m.face ? ` · ${describe(m.face)}` : ""}.`;
    if (m.face) {
      p.face = { ...m.face, at: Date.now() };
      t = addFace(t, now, m.face);
      if (m.face.drowsy) kind = "drowsy";
    }
    if (m.blink !== null) {
      t = addBlinks(t, now, m.blink);
      p.blinks = remember(p.blinks ?? [], m.blink);
      const trend = blinkTrend(p.blinks);
      if (trend === "low") kind = "eyes";
      if (trend === "high") kind = "blinky";
    }
  }
  if (m.reading) {
    t = addReading(t, now, m.reading);
    if (m.reading.present) await chrome.storage.session.set({ seenAt: Date.now() });
    // Not at once: a sure slouch starts follow-up checks every 30 seconds, and only three confirmations earn a word.
    const step = postureStep(p.follow, m.reading, Date.now());
    p.follow = step.follow;
    if (step.follow) await chrome.alarms.create("posture-follow", { when: Date.now() + FOLLOW.everyMs });
    const nudging = !!step.nudge && !kind && !postureQuiet(p.coach) && Date.now() - (p.lastPostureNudge ?? 0) >= postureGapMs(p.unheeded ?? 0) && !(await muted("posture"));
    // Unclear checks, a camera that moved, and one reminder after an ignored nudge.
    const coached = postureCoach(p.coach, m.reading, Date.now(), nudging);
    p.coach = coached.coach;
    if (coached.say && !kind) await notify("posture", !!s.demo, coached.say.text, coached.say.title, coached.say.kind === "moved" ? [{ label: "Set my good posture again", action: "posture-page", main: true }, { label: "Not now", action: "done" }] : coached.say.kind === "unclear" ? [{ label: "OK", action: "done", main: true, resume: true }] : undefined).catch((e) => console.error(e));
    // Counted only when it was shown (the hourly limit or a break can hold it back).
    const shown = !!step.nudge && nudging && (await notify("posture", !!s.demo, postureText(step.nudge.why)).catch((e) => { console.error(e); return false; }));
    if (step.nudge && shown) {
      p.lastPostureNudge = Date.now();
      if (m.reading.pose) p.nudgePose = m.reading.pose;
      const day = (t.days[dayKey(now)] ??= newDay());
      day.postureNudges = (day.postureNudges ?? 0) + 1;
      // The details stay in this browser; only the daily count syncs.
      const log = ((await chrome.storage.local.get("postureLog")).postureLog as PostureNudge[] | undefined) ?? [];
      await chrome.storage.local.set({ postureLog: [...log, nudgeDetail(step.nudge, Date.now(), "laptop")].slice(-50) });
    }
    p.unheeded = unheededAfter(p.unheeded, m.reading.slouching, shown);
    if ((t.seat ?? 0) >= SEAT_MIN) kind = "stand";
  }
  if (kind && now >= t.intentUntil && now - t.lastNudge >= spec.nudge.cooldownMin * 60000) {
    t.lastNudge = now;
    if (kind === "stand") t.seat = 0;
    const late = kind === "drowsy" && isLateNight(new Date(now).getHours());
    await notify(kind, !!s.demo, late ? "Your eyes keep closing and it's late. Time to sleep?" : SAY[kind]).catch((e) => console.error(e));
  }
  await setPosture(p);
  if (s.demo) s.demo = t; else s.real = t;
  if (blinkWanted) { blinkWanted = false; setTimeout(() => void checkCamera(!!s.demo, true), 500); }
});
const setBlink = (blink: boolean) => update(async () => setPosture({ ...(await loadPosture()), blink, blinkNow: "" }));
async function slouching(demo: boolean): Promise<boolean | null> {
  const { base, last } = await loadPosture();
  return base && last && Date.now() - last.at < (demo ? 40000 : CHECK_MS.real + 120000) ? last.slouching : null;
}

async function tick(s: State): Promise<void> {
  const { act: doing, ...seen } = await look(!!s.demo);
  if (!s.demo && seen.active) await awayCheck(doing?.kind === "waste");
  const rest = !s.demo && (await resting()), act = rest && doing ? asBreak(doing) : doing;
  s.doing = act && act.label ? { label: act.label, kind: act.kind } : null;
  if (s.demo && Date.now() - (s.demoStarted ?? 0) > DEMO_LIMIT_MS) { s.demo = null; await badge(0); void syncTimer(); return; }
  if (s.demo) s.demoNow += 60000;
  const { track, nudge } = step(current(s), { now: clock(s), ...seen, kind: seen.active ? act?.kind : undefined, switches: s.pendingSwitches, slouching: await slouching(!!s.demo), rest });
  s.pendingSwitches = 0;
  if (s.demo) s.demo = track; else s.real = track;
  await badge(track.score);
  let shown = false;
  // A switch nudge a moment ago already said it: one nudge is enough (same 2 minutes as between devices).
  const recent = nudge === "doom" && Date.now() - (((await chrome.storage.session.get("nudgedAt")).nudgedAt as number | undefined) ?? 0) < ALERT_GAP_MS;
  if (recent) await held("doom", "another nudge under 2 minutes ago");
  if (nudge === "doom" && act && !recent) { const m = await message(act, crossContext("browser", (await readOthers()) ?? [], Date.now()), s); shown = await notify(nudge, !!s.demo, m.text, m.title).catch((e) => (console.error(e), false)); if (shown) await lineShown(m.id); }
  else if (nudge && !recent) shown = await notify(nudge, !!s.demo).catch((e) => (console.error(e), false));
  // step() already counted the nudge: take it back if it wasn't shown; only a shown one is credited.
  if (nudge && !shown) { const day = track.days[dayKey(clock(s))]; if (day) day.nudges--; }
  if (shown) await chrome.storage.session.set({ nudgedAt: Date.now() });
  if (!s.demo && seen.active && act) await noteRun(act);
  // The episode in front was watched this minute (input or sound), for "Another episode?".
  if (!s.demo) { const { tab } = await currentTab(); if (tab?.id !== undefined && tab.title && (seen.active || tab.audible)) void episodeCheck(tab.id, tab.title); }
  if (!s.demo) await limitCheck(s, seen.active ? act : null);
  if (!s.demo) await offMinute(seen.active ? act : null, track);
  if (!s.demo) void tellOthers(seen.active ? act : null, track, false);
  // A new day (04:00): send the finished one straight away.
  if (!s.demo && lastDay && lastDay !== dayKey(Date.now())) void sync();
  lastDay = dayKey(Date.now());
}

// ---- Live status with your other devices ---------------------------------------------------------
let lastLive = { sig: "", at: 0 }, wasActive = true, lastDay = "";
/** Publishes what this laptop is doing when it changes, and every two minutes while in use. */
async function tellOthers(act: Activity | null, t: { score: number; days: Record<string, { doomMin: number }> }, force: boolean): Promise<void> {
  const kind = act ? act.kind : "away", sig = `${kind}|${act?.label ?? ""}`, now = Date.now();
  // Coming back after a while away: say what the other devices did meanwhile.
  // Only when you come back to a time-waster: coming back to study, it's an interruption.
  if (act && !wasActive) void greet(act.kind === "waste");
  // Stepping away: sync now, so your other devices and the report have the latest before you pick them up.
  if (!act && wasActive) { void sync(); const before = await readOthers(); if (before) await chrome.storage.session.set({ liveAtLeave: before, leftAt: now }); }
  wasActive = !!act;
  if (!force && sig === lastLive.sig && now - lastLive.at < LIVE_HEARTBEAT_MS) return;
  lastLive = { sig, at: now };
  const day = t.days[dayKey(now)] as { doomMin: number; wasteMin?: number; studyMin?: number } | undefined, extra = (await chrome.storage.session.get("liveNudgedAt")).liveNudgedAt as number | undefined, told = (await chrome.storage.local.get("limitDay")).limitDay as string | undefined;
  const seen = (await chrome.storage.session.get("seenAt")).seenAt as number | undefined;
  const off = await loadOff(), offStudy = off.s && now - (off.s.endedAt ?? now) < 3600000 ? { offStudy: { d: "browser" as const, s: off.s, gaps: off.gaps, at: now } } : {};
  const wasteAt = (await chrome.storage.session.get("wasteAt")).wasteAt as number | undefined;
  const live: Live = { ...offStudy, ...(wasteAt ? { wasteAt } : {}), live: 1, device: "browser", kind, label: act?.label ?? "", score: act ? t.score : 0, wasteToday: day?.wasteMin ?? day?.doomMin ?? 0, studyToday: day?.studyMin ?? 0, at: now, ...(seen ? { seenAt: seen } : {}), ...(extra ? { nudgedAt: extra } : {}), ...(told ? { limitDay: told } : {}), breaks: await loadBreaks() };
  await shareLive(live);
  // And hear of a break started or ended on another device.
  await readOthers();
}
async function greet(wasting: boolean): Promise<void> {
  const { liveAtLeave, leftAt } = (await chrome.storage.session.get(["liveAtLeave", "leftAt"])) as { liveAtLeave?: Live[]; leftAt?: number };
  await chrome.storage.session.remove(["liveAtLeave", "leftAt"]);
  if (!wasting || !liveAtLeave || !leftAt || Date.now() - leftAt < 10 * 60000) return;
  const now = await readOthers();
  const say = now && welcomeBack("browser", liveAtLeave, now, Date.now());
  if (say) await notify("welcome", false, say);
}

async function badge(score: number): Promise<void> {
  await chrome.action.setBadgeText({ text: score ? String(score) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: score >= spec.nudge.threshold ? "#b4442f" : "#2f6f73" });
}

type Nudge = "doom" | "combined" | "eyes" | "stand" | "switch" | "drowsy" | "posture" | "blinky" | "welcome" | "episode" | "limit" | "break";
const SAY: Record<Nudge, string> = {
  break: breakOver.text, episode: "Another episode?", limit: "You reached your daily limit on time-wasters.",
  doom: "You've been scrolling for a while. Taking a break?",
  combined: "You've been hunched and scrolling. Quick reset?",
  eyes: "You're blinking less than usual. Look at something far away for 20 seconds.",
  stand: "You've been at the desk for 90 minutes. Stand up for a bit?",
  switch: "",
  welcome: "",
  posture: "You've been slouching for the last few checks. Sit back, shoulders down, head over your shoulders.",
  blinky: "You're blinking much more than usual: often a sign of tired or irritated eyes. Rest them for a few minutes and look far away. If they are also red, sore or sticky, or this keeps happening, see a doctor.",
  drowsy: "Your eyes keep closing. A short break, some water or fresh air might help.",
};
const TITLE: Record<Nudge, string> = { break: breakOver.title, episode: "Another episode?", limit: "Daily limit reached", welcome: "Welcome back", posture: "Sit up", blinky: "Tired eyes?", drowsy: "You look drowsy", doom: "Doom-scrolling?", combined: "Hunched and scrolling", eyes: "Rest your eyes", stand: "Time to stand up", switch: "Still what you came for?" };

/**
 * A nudge you cannot miss: a card over the page itself, on the time-wasting sites Mirror may draw on.
 * Anywhere else, or if the page refuses, it falls back to a system notification.
 */
/** Nudges about you rather than the page. They get "Done" and "Not for an hour" instead of the scrolling buttons. */
const CARE = new Set<Nudge>(["posture", "blinky", "drowsy", "eyes", "stand"]);
const muted = async (kind: Nudge) => (((await chrome.storage.local.get("mutedUntil")).mutedUntil as Record<string, number> | undefined)?.[kind] ?? 0) > Date.now();
async function mute(kind: string): Promise<void> {
  if (!CARE.has(kind as Nudge)) return;
  const m = ((await chrome.storage.local.get("mutedUntil")).mutedUntil as Record<string, number> | undefined) ?? {};
  await chrome.storage.local.set({ mutedUntil: { ...m, [kind]: Date.now() + 60 * 60000 } });
}

type Button = { label: string; action: string; main?: boolean; resume?: boolean };
/** Why a nudge was held back, the last 30, kept in this browser only: a quiet day can then be explained. */
async function held(kind: string, why: string): Promise<false> {
  const log = ((await chrome.storage.local.get("heldBack")).heldBack as [number, string, string][] | undefined) ?? [];
  await chrome.storage.local.set({ heldBack: [...log, [Date.now(), kind, why]].slice(-30) });
  return false;
}
const SCROLL = new Set<Nudge>(["doom", "combined", "switch"]);
/** Shows a nudge; true if it was shown. `buttons` replace the usual ones (the first two also go on a notification). */
async function notify(kind: Nudge, demo: boolean, say = SAY[kind], title = TITLE[kind], buttons?: Button[]): Promise<boolean> {
  if (CARE.has(kind) && (await muted(kind))) return held(kind, "muted for an hour");
  // Playing a game you chose to play: nothing may disturb you.
  if (await playing()) return held(kind, "playing a game");
  if (!demo && (await resting())) return held(kind, "on a break");
  // Your phone or computer nudged you a moment ago: one nudge is enough.
  if (SCROLL.has(kind) && !demo && nudgedElsewhere("browser", (await readOthers()) ?? [], Date.now())) return held(kind, "another device nudged you just now");
  // Posture nudges get "I'm sitting fine": a wrong nudge saves this pose as another good posture.
  if (kind === "posture" && !buttons) buttons = [{ label: "Done", action: "done", main: true, resume: true }, { label: "I'm sitting fine", action: "posture-fine", resume: true }, { label: "Not for an hour", action: "mute:posture", resume: true }];
  // Three scrolling nudges an hour at most. Posture and eyes have their own waits, so they can't use these up.
  if (SCROLL.has(kind)) {
    const budget = nudgeBudget(((await chrome.storage.local.get("nudgeTimes")).nudgeTimes as number[] | undefined) ?? [], Date.now());
    if (!budget.ok) return held(kind, "three nudges in the last hour");
    await chrome.storage.local.set({ nudgeTimes: budget.times });
  }
  const { tab, act } = await currentTab(), rest = breakOffer(await loadBreaks(), Date.now()), now60 = act.streaming ? breakNow(await loadBreaks(), Date.now()) : 0, study = (await chrome.storage.session.get("studyTab")).studyTab as number | undefined;
  // After "Not now" on a site, its scrolling nudges stay quiet until Chrome closes.
  if (SCROLL.has(kind) && (await okayed(tab?.url))) return held(kind, "you said Not now on this site");
  if (SCROLL.has(kind)) { await chrome.storage.session.set({ liveNudgedAt: Date.now() }); lastLive.sig = ""; }
  const back = study !== undefined && !!(await chrome.tabs.get(study).catch(() => null));
  // A card in a Chrome window that isn't in front would go unseen (you're in another program): use a notification then.
  const front = !!(await chrome.windows.getLastFocused().catch(() => null))?.focused;
  if (front && tab?.id && cardSite(tab.url)) try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showCard, args: [{ title, text: say, back: CARE.has(kind) ? false : back, demo, care: CARE.has(kind) ? kind : undefined, look: kind === "posture" ? "posture" : undefined, buttons, rest, breakNow: now60 }] });
    await chrome.notifications.clear("mirror-nudge");
    return true;
  } catch { /* not a site Mirror may draw on */ }
  await chrome.notifications.clear("mirror-nudge");
  // A posture or eye nudge as a notification: its button mutes that kind for an hour, not scrolling nudges.
  // The notification's buttons do what the card's would (it has room for two).
  const actions = buttons ? buttons.filter((b) => b.action !== "done").slice(0, 2) : CARE.has(kind) ? [{ label: "Not for an hour", action: `mute:${kind}` }] : [rest ? { label: `I'm on a break (${now60 || Math.min(15, rest)} min)`, action: `break:${now60 || Math.min(15, rest)}` } : null, { label: "This is study", action: "study" }].filter((b) => b !== null);
  await chrome.storage.session.set({ noteActions: actions.map((b) => b.action) });
  await chrome.notifications.create("mirror-nudge", {
    type: "basic", iconUrl: "icon128.png", priority: 2,
    title: demo ? "Mirror (demo)" : `Mirror: ${title}`,
    message: say,
    ...(actions.length ? { buttons: actions.map((b) => ({ title: b.label })) } : {}),
  });
  return true;
}

/** "Not now", once today's breaks are used up: scrolling nudges stay away for a while; an hour on Netflix and other streaming. */
const intent = async () => { const { act } = await currentTab(); await update((s) => { current(s).intentUntil = clock(s) + intentMinutes(!!act.streaming) * 60000; }); };

// ---- Games: ask first, stay quiet, then time's up ----------------------------------------------------
type Plays = Record<string, PlaySession>;
const loadPlays = async (): Promise<Plays> => ((await chrome.storage.local.get("plays")).plays as Plays | undefined) ?? {};
const savePlays = (p: Plays) => chrome.storage.local.set({ plays: Object.fromEntries(Object.entries(p).filter(([, s]) => Date.now() < s.until + COOL_MS)) });
/** True while a game you chose to play is in front: no nudges of any kind then. */
async function playing(): Promise<boolean> {
  const { act } = await currentTab();
  return !!act.game && phase(lastPlay(await loadPlays()), Date.now()) === "play";
}

// ---- Studying off-screen (shared/src/offstudy.ts): one session on all your devices, paused by what's in front ----
type Off = { s: OffSession | null; gaps: Gap[]; credited: number[]; other?: number; asked?: number; told?: number };
const loadOff = async (): Promise<Off> => ((await chrome.storage.local.get("off")).off as Off | undefined) ?? { s: null, gaps: [], credited: [] };
async function offNotes(o: Off): Promise<OffNote[]> {
  const others = ((await chrome.storage.session.get("others")).others as Live[] | undefined) ?? [];
  return [...(o.s ? [{ d: "browser" as const, s: o.s, gaps: o.gaps, at: Date.now() }] : []), ...others.flatMap((l) => (l.offStudy && l.device !== "browser" ? [l.offStudy] : []))];
}
async function offSet(on: boolean): Promise<void> {
  const o = await loadOff(), now = Date.now();
  if (on) Object.assign(o, { s: { since: now, by: "browser" }, gaps: [], other: 0, asked: 0 });
  else if (o.s) { o.s = { ...o.s, endedAt: now }; o.gaps = closeGaps(o.gaps, now); }
  await chrome.storage.local.set({ off: o });
  lastLive.sig = "";
}
async function offOk(): Promise<void> {
  const o = await loadOff();
  if (o.s) { o.s = { ...o.s, okAt: Date.now() }; await chrome.storage.local.set({ off: o }); lastLive.sig = ""; }
}
/** Every minute: learn the session from your other devices, pause it for what's in front here, credit it when it ends, ask "Still studying?". */
async function offMinute(act: Activity | null, t: SharedTrack): Promise<void> {
  const o = await loadOff(), now = Date.now(), notes = await offNotes(o);
  const m = notes.reduce<OffSession | null>((a, n) => mergeSession(a, n.s), null);
  if (!m) return;
  if (m.since !== o.s?.since) Object.assign(o, { gaps: [], other: 0, asked: 0 });
  o.s = m;
  const st = offState(await offNotes(o), await loadBreaks(), now);
  if (!st) return;
  if (st.running) {
    const kind = act ? (act.kind === "study" || act.kind === "waste" ? act.kind : "other") : null;
    o.other = kind === "other" ? o.other || now : 0;
    o.gaps = offTrack(o.gaps, kind, now, o.other);
  }
  const c = offCredit(st, "browser", now, o.credited);
  if (c) {
    if (c.min) t.days[dayKey(c.since)] = addOff(t.days[dayKey(c.since)] ?? newDay(), c.min);
    o.credited = [...o.credited, c.since].slice(-20);
  }
  if (st.s.by === "browser" && st.running && st.askAt && now >= st.askAt && o.asked !== st.askAt) {
    o.asked = st.askAt;
    await chrome.notifications.create("mirror-off", { type: "basic", iconUrl: "icon128.png", priority: 2, requireInteraction: true, title: "Still studying?", message: `Your off-screen study timer has run ${st.min} minutes. With no answer in 10 minutes it stops at this point.`, buttons: [{ title: "Still studying" }, { title: "Stop" }] });
  }
  if (st.s.by === "browser" && !st.running && st.why === "paused" && o.told !== st.s.since && now - st.endAt! < 30 * 60000) {
    o.told = st.s.since;
    await chrome.notifications.create(`mirror-off-end-${now}`, { type: "basic", iconUrl: "icon128.png", priority: 0, title: "Back to studying?", message: `Your off-screen study stopped after a 20-minute pause (${st.min} min counted). Start it again from Mirror's button when you're back.` });
  }
  await chrome.storage.local.set({ off: o });
}

// ---- "I'm on a break": no nudges, and time-wasters don't count (shared/src/breaks.ts) ----------------
const loadBreaks = async (): Promise<Break[]> => ((await chrome.storage.local.get("breaks")).breaks as Break[] | undefined) ?? [];
const resting = async (): Promise<boolean> => breakUntil(await loadBreaks(), Date.now()) > 0;
/** Your other devices' live notes, remembering any breaks in them. */
async function readOthers(): Promise<Live[] | null> {
  const all = await othersLive();
  if (all) await chrome.storage.session.set({ others: all });
  if (all?.some((l) => l.breaks?.length)) await chrome.storage.local.set({ breaks: mergeBreaks(await loadBreaks(), all.flatMap((l) => l.breaks ?? []), Date.now()) });
  return all;
}
/** Minutes of break, or 0 to end one. Other devices hear of it within a minute or two. */
async function takeBreak(min: number): Promise<void> {
  const now = Date.now(), all = await loadBreaks(), breaks = min > 0 ? startBreak(all, min, now) : endBreak(all, now), until = breakUntil(breaks, now);
  await chrome.storage.local.set({ breaks });
  if (until) { await chrome.alarms.create("break-end", { when: until + 500 }); await chrome.notifications.clear("mirror-nudge"); }
  else await chrome.alarms.clear("break-end");
  lastLive.sig = "";
}
/** Away from time-wasters for 2 minutes on every device: the break is over (breakAway). Asked only while you use Chrome. */
async function awayCheck(waste: boolean): Promise<void> {
  const t = Date.now(), { wasteAt = 0, others = [] } = (await chrome.storage.session.get(["wasteAt", "others"])) as { wasteAt?: number; others?: Live[] };
  if (breakAway(await loadBreaks(), wasteAt, others.map((l) => l.wasteAt ?? 0), t)) await takeBreak(0);
  if (waste) await chrome.storage.session.set({ wasteAt: t });
}
/** Only if the break really ran out just now: not if it was ended early on another device. */
async function breakEnded(): Promise<void> {
  if (!(await loadBreaks()).some(([, until]) => Math.abs(Date.now() - until) < 2 * 60000)) return;
  // Setting on (default), a time-waster in front, and not the demo: close it and lock that site for 25 minutes.
  const { tab, act } = await currentTab(), host = hostOf(tab?.url);
  if ((await chrome.storage.local.get("lockAfterBreak")).lockAfterBreak !== false && !(await load()).demo && tab?.id !== undefined && host && act.kind === "waste" && !act.game) {
    const lock = { ...lockFor(host, Date.now()), name: act.label || host };
    await chrome.storage.session.set({ lock });
    await chrome.tabs.remove(tab.id).catch(() => {});
    const { title, text } = lockText(lock.name, lock.until);
    return void chrome.notifications.create("mirror-nudge", { type: "basic", iconUrl: "icon128.png", priority: 2, title: `Mirror: ${title}`, message: text });
  }
  await notify("break", false, undefined, undefined, [{ label: "OK", action: "done", main: true }]);
}
const hostOf = (url?: string): string => { try { return new URL(url ?? "").hostname.replace(/^(www|m)\./, ""); } catch { return ""; } };
const asked = new Map<number, number>();
/** A game site came to the front (or its time ran out): ask how long, or say time's up. */
async function game(tab: chrome.tabs.Tab, act: Activity, force = false): Promise<void> {
  if (!tab.id || !cardSite(tab.url)) return;
  const s = lastPlay(await loadPlays()), ph = phase(s, Date.now());
  if (ph === "play") return;
  // Ask once per visit, not every minute while the question is up. Once the time is up, always.
  if (!force && ph === "ask" && Date.now() - (asked.get(tab.id) ?? 0) < 2 * 60000) return;
  asked.set(tab.id, Date.now());
  const card = ph === "ask"
    ? { ...askText(act.label), look: "game", buttons: [...SESSION_CHOICES.map((m) => ({ label: choiceLabel(m), action: `play:${m}`, main: m === 30, resume: true })), { label: "Close it", action: "close" }] }
    : { ...timeUpText(s!, Date.now()), look: "timeup", buttons: [{ label: "Close it", action: "close", main: true }, ...(canExtend(s!, Date.now()) ? [{ label: "5 more minutes", action: "more", resume: true }] : [])] };
  try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showCard, args: [{ ...card, back: false, demo: false }] }); } catch { /* the page refused */ }
}
async function playChoice(action: string, tab: chrome.tabs.Tab | undefined): Promise<void> {
  const act = activity(tab?.url, tab?.title ?? "");
  if (!act.game) return;
  const plays = await loadPlays(), now = Date.now(), last = lastPlay(plays);
  // Only when Mirror would ask now: an old "how long?" card in another tab can't undo the lock.
  if (action.startsWith("play:") && phase(last, now) === "ask") plays[act.label] = startSession(act.label, Math.min(240, Math.max(5, Number(action.slice(5)) || 30)), now);
  else if (action === "more" && last && canExtend(last, now)) plays[last.app] = extend(last, now);
  else return;
  await savePlays(plays);
  // A reminder for when the time is up, even if the worker sleeps meanwhile.
  await chrome.alarms.create("play-end", { when: lastPlay(plays)!.until + 500 });
}

let timer: ReturnType<typeof setInterval> | undefined;
async function syncTimer(): Promise<void> {
  const on = !!(await load()).demo;
  if (on && timer === undefined) timer = setInterval(() => { void update((s) => (s.demo ? tick(s) : undefined)); void checkCamera(true); }, DEMO_MS);
  if (!on && timer !== undefined) { clearInterval(timer); timer = undefined; }
}

const postureOff = () => update(async () => { await closeCamera(); await chrome.storage.local.remove("posture"); });
const postureAdd = (b: Pose) => update(async () => { const p = await loadPosture(); if (p.base) await setPosture({ ...p, more: [...(p.more ?? []), b].slice(-4), coach: undefined, follow: null }); });
const postureOn = async (base: Pose) => { await update(async () => setPosture({ ...(await loadPosture()), base, more: [], coach: undefined, old: false, last: null, tried: 0, error: "" })); await checkCamera(!!(await load()).demo); };

async function command(cmd: Command): Promise<void> {
  if (cmd === "sync") return sync();
  if (cmd === "unlink") return unlink();
  if (cmd === "posture-off") return postureOff();
  if (cmd === "blink-on" || cmd === "blink-off") return setBlink(cmd === "blink-on");
  if (cmd === "gentle" || cmd === "normal" || cmd === "strict") return update(async () => setPosture({ ...(await loadPosture()), strict: cmd }));
  if (cmd === "expr-on" || cmd === "expr-off") return update(async () => setPosture({ ...(await loadPosture()), expressions: cmd === "expr-on" }));
  if (cmd === "alerts-on" || cmd === "alerts-off") { await chrome.storage.local.set({ alerts: { ...(await loadAlerts()), on: cmd === "alerts-on" } }); return; }
  if (cmd === "blink-now") return checkCamera(!!(await load()).demo, true);
  if (cmd === "wipe") { await postureOff(); await chrome.storage.local.clear(); await chrome.storage.session.clear(); await chrome.alarms.clear("break-end"); }
  await update((s) => {
    if (cmd === "wipe") return newState();
    s.pendingSwitches = 0;
    if (cmd === "demo-on") {
      const d = new Date();
      d.setHours(23, 0, 0, 0);
      s.demo = newTrack();
      s.demoNow = d.getTime();
      s.demoStarted = Date.now();
    } else s.demo = null;
  });
  if (cmd === "wipe") { await unlink(); await chrome.notifications.clear("mirror-nudge"); }
  await badge(0);
  await syncTimer();
}

// Switch alerts: a word 25 seconds after arriving at a time-waster, if you are still there.
const ALERT_MS = spec.switchAlertSec * 1000, ALERT_GAP_MS = spec.switchAlertGapMin * 60000;
interface Pending { tabId: number; label: string; from: Activity["kind"] | null; at: number }
let before: Activity | null = null;
interface Alerts { on: boolean; last: number }
const loadAlerts = async (): Promise<Alerts> => ((await chrome.storage.local.get("alerts")).alerts as Alerts | undefined) ?? { on: true, last: 0 };

/** Back to study within 3 minutes of a scrolling nudge counts as the nudge working (once per nudge). */
async function nudgeWorked(act: Activity): Promise<void> {
  if (act.kind !== "study") return;
  const { nudgedAt } = (await chrome.storage.session.get("nudgedAt")) as { nudgedAt?: number };
  if (!nudgedAt || Date.now() - nudgedAt > 3 * 60000) return;
  await chrome.storage.session.remove("nudgedAt");
  // The message that did it gets the credit.
  const { lastLine } = (await chrome.storage.session.get("lastLine")) as { lastLine?: string };
  if (lastLine) { await chrome.storage.local.set({ lineStats: noteLine(await lineStats(), lastLine, true) }); await chrome.storage.session.remove("lastLine"); }
  await update((st) => { const day = current(st).days[dayKey(clock(st))]; if (day) day.nudgeBack = (day.nudgeBack ?? 0) + 1; });
}
// ---- What the nudge can say: what you were doing before, and how long you've been here -------------
interface Runs { study?: { label: string; start: number; last: number }; wasteSince?: number }
/** Remembers your study run and when this stretch of time-wasting began. In this browser session only. */
async function noteRun(act: Activity): Promise<void> {
  const r = ((await chrome.storage.session.get("runs")).runs as Runs | undefined) ?? {}, now = Date.now();
  if (act.kind === "study") {
    // A gap of over 3 minutes starts a new study run.
    r.study = r.study && now - r.study.last < 3 * 60000 ? { ...r.study, label: act.label, last: now } : { label: act.label, start: now, last: now };
    delete r.wasteSince;
  } else if (act.kind === "waste") r.wasteSince ??= now;
  else delete r.wasteSince;
  await chrome.storage.session.set({ runs: r });
}
/** The nudge's words, from your own data: what you were studying, how long here, how much today. */
async function message(act: Activity, elsewhere: string | null, st?: State): Promise<{ title: string; text: string; id: string }> {
  const r = ((await chrome.storage.session.get("runs")).runs as Runs | undefined) ?? {}, now = Date.now(), d = new Date();
  const s = st ?? (await load()), day = current(s).days[dayKey(clock(s))];
  const study = r.study && now - r.study.last < 30 * 60000 ? r.study : null;
  return nudgeText({
    app: act.label, hour: d.getHours(), minute: d.getMinutes(),
    limit: ((await chrome.storage.local.get("limit")).limit as number | undefined) ?? 60, usedToday: day?.wasteMin != null ? allToday("browser", (await readOthers()) ?? [], day.wasteMin, dayKey(now), "wasteToday") : null,
    minutesHere: r.wasteSince ? Math.round((now - r.wasteSince) / 60000) : null,
    // Today on all your devices, the same number the apps and the widget show.
    wasteToday: day?.wasteMin != null ? allToday("browser", (await readOthers()) ?? [], day.wasteMin, dayKey(now), "wasteToday") : null,
    studyLabel: study ? studyPhrase(study.label) : null, studyMin: study ? Math.max(1, Math.round((study.last - study.start) / 60000)) : null, studyAgoMin: study ? Math.round((now - study.last) / 60000) : null,
    elsewhere, nudgesToday: day?.nudges ?? 0, voice: await chrome.storage.local.get(["voice", "blunt"]).then(({ voice, blunt }) => voiceOf(voice, blunt)),
    stats: ((await chrome.storage.local.get("lineStats")).lineStats as Record<string, [number, number]> | undefined) ?? {},
  });
}

/** Left a time-waster for study on your own (5+ minutes there, no nudge in the last 5): a short, gentle note. */
async function praiseCheck(act: Activity, from: Activity | null): Promise<void> {
  if (act.kind !== "study") return;
  const r = ((await chrome.storage.session.get("runs")).runs as Runs | undefined) ?? {}, now = Date.now();
  const { nudgedAt } = (await chrome.storage.session.get("nudgedAt")) as { nudgedAt?: number };
  if (!r.wasteSince || now - r.wasteSince < 5 * 60000 || (nudgedAt && now - nudgedAt < 5 * 60000)) return;
  const b = praiseBudget((await chrome.storage.local.get("praise")).praise as { day: string; count: number } | undefined, dayKey(now));
  if (!b.ok) return;
  await chrome.storage.local.set({ praise: b.next });
  const { title, text } = praiseText(from?.kind === "waste" ? from.label : "the time-waster", Math.round((now - r.wasteSince) / 60000));
  await chrome.notifications.create(`mirror-praise-${now}`, { type: "basic", iconUrl: "icon128.png", priority: 0, title, message: text });
}
const lineStats = async () => ((await chrome.storage.local.get("lineStats")).lineStats as Record<string, [number, number]> | undefined) ?? {};
/** Records that a message was shown; if you go back to study within 3 minutes, it gets the credit. */
async function lineShown(id: string): Promise<void> {
  await chrome.storage.local.set({ lineStats: noteLine(await lineStats(), id, false) });
  await chrome.storage.session.set({ lastLine: id });
}

async function noticeSwitch(): Promise<void> {
  const { tab, act } = await currentTab();
  // A new, blank tab is a step on the way somewhere, not a place you were.
  if (!tab?.url || /^(chrome:\/\/newtab|about:blank|chrome:\/\/new-tab-page)/.test(tab.url)) return;
  const from = before;
  before = act;
  void nudgeWorked(act);
  await praiseCheck(act, from);
  void noteRun(act);
  // Remembered so a nudge can offer the way back.
  if (tab?.id && act.kind === "study") await chrome.storage.session.set({ studyTab: tab.id });
  // Games get the question straight away instead of a nudge 25 seconds later.
  if (tab?.id && act.game) return game(tab, act);
  if (!tab?.id || !wasteSwitch(from, act) || !(await loadAlerts()).on) return;
  const p: Pending = { tabId: tab.id, label: act.label, from: from?.kind ?? null, at: Date.now() + ALERT_MS };
  await chrome.storage.session.set({ pending: p });
  setTimeout(() => void confirmSwitch(), ALERT_MS + 200);
  // In case the worker sleeps first. Chrome runs alarms no sooner than 30 seconds.
  await chrome.alarms.create("switch", { when: p.at });
}
async function confirmSwitch(): Promise<void> {
  const p = (await chrome.storage.session.get("pending")).pending as Pending | undefined;
  if (!p || Date.now() < p.at) return;
  await chrome.storage.session.remove("pending");
  const { tab, act } = await currentTab(), win = await chrome.windows.getLastFocused().catch(() => null);
  if (!win?.focused || tab?.id !== p.tabId || act.kind !== "waste") return;
  const s = await load(), t = current(s), a = await loadAlerts(), now = Date.now();
  if (await okayed(tab?.url)) return void held("switch", "you said Not now on this site");
  if (await resting()) return void held("switch", "on a break");
  if (clock(s) < t.intentUntil) return void held("switch", "Not now, a few minutes ago");
  if (now - a.last < ALERT_GAP_MS) return void held("switch", "another nudge under 2 minutes ago");
  await chrome.storage.local.set({ alerts: { ...a, last: now } });
  // What your other devices were doing says more than this tab alone.
  const elsewhere = crossContext("browser", (await readOthers()) ?? [], now);
  const m = await message(act, elsewhere);
  const shown = await notify("switch", !!s.demo, m.text, m.title);
  if (!shown) return;
  await lineShown(m.id);
  // Counted for the report: nudges shown, and how many sent you back to study.
  await chrome.storage.session.set({ nudgedAt: Date.now() });
  await update((st) => { const day = current(st).days[dayKey(clock(st))]; if (day) day.nudges++; });
}

const switched = () => { void update((s) => { s.pendingSwitches++; }); void noticeSwitch(); };
chrome.tabs.onActivated.addListener(switched);
chrome.tabs.onUpdated.addListener((_id, change, tab) => {
  if (change.url && tab.id !== undefined) void relock(tab.id, change.url);
  if (change.url && tab.active) switched();
  // YouTube changes video without loading a page; the title changes when it has.
  else if (change.title && tab.active) void noticeSwitch();
  if (change.title && tab.id !== undefined) void episodeCheck(tab.id, change.title);
});
/** A locked site opened again before the lock ends: close it again, with the same notification (no stacking). */
async function relock(tabId: number, url: string): Promise<void> {
  const lock = (await chrome.storage.session.get("lock")).lock as (Lock & { name?: string }) | undefined, host = hostOf(url);
  if (!host || !isLocked(lock, host, Date.now()) || (await chrome.storage.local.get("lockAfterBreak")).lockAfterBreak === false || (await load()).demo) return;
  await chrome.tabs.remove(tabId).catch(() => {});
  const { title, text } = lockedText(lock!.name || host, lock!.until);
  await chrome.notifications.create("mirror-nudge", { type: "basic", iconUrl: "icon128.png", priority: 2, title: `Mirror: ${title}`, message: text });
}
/** The episode per tab, in memory only, to notice the next episode of a series starting in a binge (episodeStep). */
const lastTitles = new Map<number, EpisodeSeen>();
async function episodeCheck(tabId: number, title: string): Promise<void> {
  const front = (await currentTab()).tab;
  const { state, next } = episodeStep(lastTitles.get(tabId), title, Date.now(), front?.id === tabId);
  lastTitles.set(tabId, state);
  if (!next || (await load()).demo) return;
  const { tab, act } = await currentTab();
  if (tab?.id !== tabId || act.kind !== "waste") return;
  await notify("episode", false, next.text, next.title, [{ label: "Stop here", action: "close", main: true }, { label: "One more", action: "done", resume: true }]);
}
/** "This is study" on a nudge: this visit only (rules are made in the popup), and this stretch's minutes back from time-wasting. */
async function thisIsStudy(): Promise<void> {
  const r = ((await chrome.storage.session.get("runs")).runs as Runs | undefined) ?? {}, { tab, act, video } = await currentTab(), key = visitKey(tab?.url, video?.channel ?? null);
  if (tab?.id === undefined || !key) return;
  await chrome.storage.session.set({ studyVisit: { tab: tab.id, key, at: Date.now() } });
  before = (await currentTab()).act;
  const min = r.wasteSince ? Math.ceil((Date.now() - r.wasteSince) / 60000) : 0;
  delete r.wasteSince;
  await chrome.storage.session.set({ runs: r });
  await update((s) => { s.doing = { label: before!.label, kind: "study" }; });
  if (min) await update((s) => { const t = current(s), k = dayKey(clock(s)); if (t.days[k]) t.days[k] = reclaim(t.days[k]!, min, act.category, new Date(clock(s)).getHours()); });
}
/** Daily limit: once a day, when today's time-wasting on all your devices reaches it. Looked at every 5 minutes. */
let limitLooked = 0;
async function limitCheck(s: State, act: Activity | null): Promise<void> {
  const now = Date.now(), t = current(s), day = t.days[dayKey(clock(s))];
  // Waits until a time-waster is in front; the total is across all devices (readOthers).
  if (s.demo || act?.kind !== "waste" || (await resting()) || now - limitLooked < 5 * 60000) return;
  limitLooked = now;
  const { limit, limitDay } = (await chrome.storage.local.get(["limit", "limitDay"])) as { limit?: number; limitDay?: string };
  const say = limitReached("browser", (await readOthers()) ?? [], day?.wasteMin ?? 0, limit ?? 60, dayKey(now), limitDay);
  if (!say) return;
  await chrome.storage.local.set({ limitDay: dayKey(now) });
  lastLive.sig = "";
  await notify("limit", false, say.text, say.title, [{ label: "OK", action: "done", main: true, resume: true }]);
}
// Auto sync at natural moments too: Chrome starting, and the screen locking (you stepping away).
chrome.runtime.onStartup.addListener(() => void sync());
// The tour opens once, on a fresh install only (never on updates).
chrome.runtime.onInstalled.addListener((d) => { if (d.reason === "install") void chrome.tabs.create({ url: "tour.html" }).catch(() => {}); });
chrome.idle.onStateChanged.addListener((st) => { if (st === "locked") void sync(); });
chrome.windows.onFocusChanged.addListener((w) => { if (w !== chrome.windows.WINDOW_ID_NONE) void noticeSwitch(); });
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "switch") return void confirmSwitch();
  if (a.name === "break-end") return void breakEnded();
  if (a.name === "play-end") return void currentTab().then(({ tab, act }) => { if (tab && act.game) return game(tab, act, true); });
  if (a.name === "posture-follow") return void load().then((s) => checkCamera(!!s.demo));
  if (a.name !== "minute") return;
  // In demo mode the fast timer drives time; this only revives it after a worker restart.
  void update((s) => (s.demo ? undefined : tick(s)));
  void syncTimer();
  void load().then((s) => { if (!s.demo) return checkCamera(false); });
  void loadAccount().then((a) => { if (a && syncDue(a, Date.now())) return sync(); });
});
chrome.notifications.onButtonClicked.addListener((id, i) => {
  if (id === "mirror-off") { void chrome.notifications.clear(id); void (i === 0 ? offOk() : offSet(false)); return; }
  if (id !== "mirror-nudge") return;
  void chrome.storage.session.get("noteActions").then(async ({ noteActions }) => { const a = (noteActions as string[] | undefined)?.[i]; if (a) await card(a, (await currentTab()).tab); });
  void chrome.notifications.clear(id);
});
/** A choice made on the nudge card. The page itself can only ask for these things: back, close, break, purpose ("Not now"), done, mute. */
/** Sites you said "Not now" on, this browser session only. Held in memory, never written to disk. */
const site = (url: string | undefined) => { try { return new URL(url ?? "").hostname.replace(/^(www|m)\./, ""); } catch { return ""; } };
async function okayed(url: string | undefined): Promise<boolean> {
  return (((await chrome.storage.session.get("okay")).okay as string[] | undefined) ?? []).includes(site(url));
}

async function card(action: string, tab: chrome.tabs.Tab | undefined): Promise<void> {
  if (action.startsWith("mute:")) return mute(action.slice(5));
  if (action.startsWith("play:") || action === "more") return playChoice(action, tab);
  if (action === "done") return;
  // In the demo, a break isn't real.
  if (action.startsWith("break:")) return (await load()).demo ? intent() : takeBreak(Number(action.slice(6)) || 15);
  if (action === "posture-fine") return update(async () => { const p = await loadPosture(); if (p.base && p.nudgePose) await setPosture({ ...p, more: [...(p.more ?? []), p.nudgePose].slice(-4), nudgePose: undefined, coach: undefined, follow: null }); });
  if (action === "posture-page") { await chrome.tabs.create({ url: "posture.html" }); return; }
  if (action === "study") return thisIsStudy();
  if (action === "purpose") {
    const okay = ((await chrome.storage.session.get("okay")).okay as string[] | undefined) ?? [];
    if (site(tab?.url)) await chrome.storage.session.set({ okay: [...new Set([...okay, site(tab?.url)])] });
    return intent();
  }
  if (action === "close" && tab?.id) { await chrome.tabs.remove(tab.id); return; }
  const study = (await chrome.storage.session.get("studyTab")).studyTab as number | undefined;
  const to = study === undefined ? null : await chrome.tabs.get(study).catch(() => null);
  if (action !== "back" || !to?.id) return;
  // Studied in this same tab: step back to it.
  if (to.id === tab?.id) { await chrome.tabs.goBack(to.id).catch(() => {}); return; }
  await chrome.tabs.update(to.id, { active: true });
  await chrome.windows.update(to.windowId, { focused: true });
}

// ---- Your rules: "this site is study", "this channel is a time-waster" ---------------------------------
/** What a rule made now would be about, and the rule already there, if any. */
async function ruleHere(): Promise<{ target: { type: "site" | "channel"; key: string } | null; kind: Kind | null; count: number }> {
  const { tab, video } = await currentTab(), rules = await loadRules();
  const target = ruleTarget(tab?.url, video?.channel ?? null);
  const kind = target ? (target.type === "site" ? rules.sites[target.key] : rules.channels[target.key]) ?? null : null;
  return { target, kind, count: Object.keys(rules.sites).length + Object.keys(rules.channels).length };
}
/** Saves (or with null, removes) your rule for the current site or channel, and re-sorts the tab at once. */
async function setRule(kind: Kind | null): Promise<void> {
  const { tab, video } = await currentTab(), target = ruleTarget(tab?.url, video?.channel ?? null);
  if (!target) return;
  await chrome.storage.session.remove("studyVisit");
  const rules = await loadRules(), list = target.type === "site" ? rules.sites : rules.channels;
  if (kind) list[target.key] = kind; else delete list[target.key];
  // At most 300 rules: they are a short list of corrections, not a history.
  for (const l of [rules.sites, rules.channels]) for (const k of Object.keys(l).slice(0, -300)) delete l[k];
  await chrome.storage.local.set({ rules });
  const { act } = await currentTab();
  before = act;
  await update((s) => { s.doing = act.label ? { label: act.label, kind: act.kind } : null; });
}

chrome.runtime.onMessage.addListener((msg: Message, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  // Messages from web pages (the nudge card) may only report a button press.
  const ours = sender.url?.startsWith(chrome.runtime.getURL("")) ?? false;
  if (!ours) {
    if (msg.cmd === "card" && sender.tab) void card(msg.action, sender.tab);
    return;
  }
  if (msg.cmd === "live") { void readOthers().then((all) => reply({ ok: true, lines: all ? liveLines("browser", all, Date.now()) : null })); return true; }
  if (msg.cmd === "card") return;
  if (msg.cmd === "off") { void offSet(msg.on).then(() => reply({ ok: true })); return true; }
  if (msg.cmd === "off-add") {
    let added = 0;
    void update((s) => {
      const key = dayKey(msg.yesterday ? dayStart(Date.now()) - 1 : Date.now()), d = s.real.days[key] ?? newDay();
      added = canAdd(msg.min, d.offMin ?? 0, d.screenMin, 0);
      if (added) s.real.days[key] = addOff(d, added);
    }).then(() => reply({ added }));
    return true;
  }
  if (msg.cmd === "rule-target") { void ruleHere().then((r) => reply(r)); return true; }
  if (msg.cmd === "rule") { void setRule(msg.kind).then(() => reply({ ok: true }), () => reply({ ok: false })); return true; }
  if (msg.cmd === "rules-clear") { void chrome.storage.local.remove("rules").then(() => update((s) => { s.doing = null; })).then(() => reply({ ok: true })); return true; }
  const work = msg.cmd === "link" ? link(msg.session, msg.key).then(sync) : msg.cmd === "posture-on" ? postureOn(msg.base) : msg.cmd === "posture-add" ? postureAdd(msg.base) : msg.cmd === "break" ? takeBreak(Number(msg.min)) : msg.cmd === "reading" ? keepReading(msg) : command(msg.cmd);
  work.then(() => reply({ ok: true }), () => reply({ ok: false }));
  return true;
});

async function ensureAlarm(): Promise<void> {
  if (!(await chrome.alarms.get("minute"))) await chrome.alarms.create("minute", { periodInMinutes: 1 });
}
void ensureAlarm();
void syncTimer();
