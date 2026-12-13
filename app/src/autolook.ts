import Storage from "expo-sqlite/kv-store";
import { postureCoach, postureQuiet, postureGapMs, unheededAfter, type Coach, type Pose, addFace, addReading, BLINK_SEC, blinkRate, blinkTrend, dayKey, faceFrame, faceState, FOLLOW, judge, newDay, newTrack, nudgeDetail, pose, postureStep, postureText, usable, type EyeFrame, type Follow, type Point, type PostureNudge, type Reading, type Track } from "@mirror/shared";
import { loadSitting, saveMorePose } from "./data";
import { Native, type FaceLook, type Look } from "./native";

const read = async <T,>(key: string, empty: T): Promise<T> => { try { return JSON.parse((await Storage.getItemAsync(key)) ?? "") as T; } catch { return empty; } };

/** What the last automatic check found, for the app to show. Counts only. */
export interface AutoResult { at: number; present: boolean; slouching: boolean | null; drowsy: boolean | null; focus: number | null; blinks: number | null }

const DROWSY_GAP_MS = 30 * 60000;
/** Recent posture nudges on this phone, with their details, for the report. Only the daily count syncs. */
export const postureLog = () => read<PostureNudge[]>("postureLog", []);

/**
 * Judges one automatic camera check (WatchService → CameraCheck → here) with the same code as the manual checks:
 * posture against your saved good posture, and eyes and face. A posture check says slouching when 2/3 of frames agree
 * (sitting well needs 80%); a sure slouch makes the phone look again every 30 seconds, and the nudge comes only after 3 confirmations. Only these results are kept; the points are dropped here.
 */
export async function judgeLook(r: { looks: Look[]; faces: FaceLook[]; seconds: number }, now = Date.now()): Promise<AutoResult> {
  // "I'm sitting fine" on the last posture card: that check's pose becomes another good posture.
  const fine = Native.takePostureFine(), nudgePose = await read<Pose | null>("nudgePose", null);
  if (fine > 0 && nudgePose) { await saveMorePose(nudgePose); await Storage.removeItem("nudgePose"); await Storage.removeItem("coach"); }
  const sitting = await loadSitting();
  const poses = r.looks.map((l) => pose(l.points, l.aspect));
  const present = r.looks.some((l) => l.people >= 1) || r.faces.some((f) => f.faces >= 1);
  const follow = await read<Follow | null>("follow", null), following = !!follow && now <= follow.until;
  const reading: Reading = sitting.base && usable(sitting.base) ? judge(r.looks.map((l, i) => ({ seen: l.people >= 1, pose: poses[i] ?? null })), [sitting.base, ...(sitting.more ?? [])], "normal", following) : { present, slouching: null };
  const slouching = reading.slouching;

  const eyes: EyeFrame[] = [], frames = r.faces.map((l) => {
    const one = l.faces === 1 && Object.keys(l.points).length === 6, sh = (k: string) => l.shapes[k] ?? 0;
    const lm: Point[] = [];
    for (const [i, p] of Object.entries(l.points)) lm[Number(i)] = p;
    eyes.push({ t: l.t, shut: one ? (sh("eyeBlinkLeft") + sh("eyeBlinkRight")) / 2 : null });
    return one ? faceFrame(l.t, l.shapes, lm, l.aspect) : null;
  });
  const expr = (await Storage.getItemAsync("expr")) === "1";
  const state = faceState(frames, expr);
  const blinks = r.seconds >= BLINK_SEC ? blinkRate(eyes) : null;

  // The day's totals, in the same store as the manual face checks.
  let t = await read<Track>("faceTrack", newTrack());
  t = addReading(t, now, { present, slouching });
  // Not at once: follow a sure slouch up with quicker checks, and nudge after three confirmations.
  const step = postureStep(follow, reading, now);
  await Storage.setItemAsync("follow", JSON.stringify(step.follow));
  Native.followCamera(step.follow ? step.follow.until : 0);
  const coach = await read<Coach | null>("coach", null);
  const unheeded = Number((await Storage.getItemAsync("unheeded")) ?? 0);
  const nudging = !!step.nudge && !postureQuiet(coach) && now - Number((await Storage.getItemAsync("postureAt")) ?? 0) >= postureGapMs(unheeded);
  // Unclear checks, a camera that moved, and one reminder after an ignored nudge.
  const coached = postureCoach(coach, reading, now, nudging);
  await Storage.setItemAsync("coach", JSON.stringify(coached.coach));
  if (coached.say) Native.card("posture", coached.say.title, coached.say.kind === "moved" ? `${coached.say.text} Open Mirror → How are you sitting → Set my good posture again, or press "I'm sitting fine".` : coached.say.text);
  const shown = !!step.nudge && nudging && Native.card("posture", "Sit up", postureText(step.nudge.why));
  await Storage.setItemAsync("unheeded", String(unheededAfter(unheeded, reading.slouching, shown)));
  if (step.nudge && shown) {
    await Storage.setItemAsync("postureAt", String(now));
    if (reading.pose) await Storage.setItemAsync("nudgePose", JSON.stringify(reading.pose));
    const d = (t.days[dayKey(now)] ??= newDay());
    d.postureNudges = (d.postureNudges ?? 0) + 1;
    await Storage.setItemAsync("postureLog", JSON.stringify([...(await postureLog()), nudgeDetail(step.nudge, now, "phone")].slice(-50)));
  }
  if (state) t = addFace(t, now, state);
  if (blinks !== null) {
    const d = Object.values(t.days).at(-1)!;
    d.blinkSum = (d.blinkSum ?? 0) + blinks; d.blinkChecks = (d.blinkChecks ?? 0) + 1;
    const history = [...(await read<number[]>("blinks", [])), blinks].slice(-20);
    await Storage.setItemAsync("blinks", JSON.stringify(history));
    if (blinkTrend(history) === "high") Native.card("eyes", "Tired eyes?", "You're blinking much more than usual. Rest your eyes and look far away for a few minutes. If they are also red, sore or sticky, see a doctor.");
  }
  for (const old of Object.keys(t.days).sort().slice(0, -60)) delete t.days[old];
  await Storage.setItemAsync("faceTrack", JSON.stringify({ ...newTrack(), days: t.days, seen: t.seen, seat: t.seat, absent: t.absent }));

  // Drowsiness: at most a word every half hour.
  if (state?.drowsy && now - Number((await Storage.getItemAsync("drowsyAt")) ?? 0) > DROWSY_GAP_MS) {
    await Storage.setItemAsync("drowsyAt", String(now));
    Native.card("drowsy", "You look drowsy", "Your eyes keep closing. A short break, some water or fresh air might help.");
  }
  const result: AutoResult = { at: now, present, slouching, drowsy: state ? state.drowsy : null, focus: state ? state.focus : null, blinks };
  await Storage.setItemAsync("autoLast", JSON.stringify(result));
  console.log(`Mirror camera check: ${r.looks.length} pose looks, ${r.faces.length} face looks, present ${present}, slouching ${slouching}, drowsy ${result.drowsy}`);
  return result;
}
export const lastAuto = () => read<AutoResult | null>("autoLast", null);
