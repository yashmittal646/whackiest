import { type Coach, usable, type Follow, type FaceState, type Pose, type Reading, type Session, type Strictness } from "@mirror/shared";
import { newTrack, type Track } from "./tracker.ts";

/** Demo data lives in its own track, so it can never mix with real data. */
/** `doing` is a kind of activity ("Reading a PDF", "YouTube: Gaming"), never a page or title. */
export interface State { real: Track; demo: Track | null; demoNow: number; demoStarted?: number; pendingSwitches: number; doing?: { label: string; kind: string } | null }
export const newState = (): State => ({ real: newTrack(), demo: null, demoNow: 0, pendingSwitches: 0 });

export async function load(): Promise<State> {
  const { state } = await chrome.storage.local.get("state");
  return (state as State | undefined) ?? newState();
}
export const current = (s: State): Track => s.demo ?? s.real;
export const clock = (s: State): number => (s.demo ? s.demoNow : Date.now());

/** Null base = camera off. Only proportions and the last verdict are kept. */
/** more: extra good postures you saved (up to 4); checks use whichever fits best. */
export interface Posture { base: Pose | null; more?: Pose[]; desk?: boolean; coach?: Coach; nudgePose?: Pose; last: (Reading & { at: number }) | null; tried: number; error: string; strict?: Strictness; old?: boolean; slouchRun?: number; expressions?: boolean; follow?: Follow | null; lastPostureNudge?: number; unheeded?: number; face?: FaceState & { at: number }; blink?: boolean; blinkTried?: number; blinks?: number[]; blinkNow?: string }
export async function loadPosture(): Promise<Posture> {
  const p = ((await chrome.storage.local.get("posture")).posture as Posture | undefined) ?? { base: null, last: null, tried: 0, error: "" };
  // Baselines from before the head measures cannot be compared, so they are set again.
  return p.base && !usable(p.base) ? { ...p, base: null, more: [], last: null, old: true } : p;
}

export type Command = "demo-on" | "demo-off" | "wipe" | "sync" | "unlink" | "posture-off" | "blink-on" | "blink-off" | "blink-now" | "gentle" | "normal" | "strict" | "alerts-on" | "alerts-off" | "expr-on" | "expr-off";
export type Message = { cmd: Command } | { cmd: "off"; on: boolean } | { cmd: "off-add"; yesterday: boolean; min: number } | { cmd: "link"; session: Session; key: string } | { cmd: "posture-on" | "posture-add"; base: Pose } | { cmd: "card"; action: string } | { cmd: "live" } | { cmd: "break"; min: number } | { cmd: "rule-target" } | { cmd: "rule"; kind: "study" | "waste" | "other" | null } | { cmd: "rules-clear" } | { cmd: "reading"; reading: Reading | null; blink: number | null; face: FaceState | null; blinked: boolean; error: string };
/** Only the background writes state; pages send it commands. */
export const send = (m: Message): Promise<unknown> => chrome.runtime.sendMessage(m);
