import { requireNativeModule, requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";
import { fromB64, toB64, type Asleep, type Point, type ScreenOn, type Span } from "@mirror/shared";

interface Native {
  random(n: number): string;
  pbkdf2(password: string, salt: string, iterations: number): Promise<string>;
  gcm(encrypt: boolean, key: string, iv: string, aad: string, data: string): Promise<string>;
  hmac(key: string, data: string): Promise<string>;
  hasUsageAccess(): boolean;
  openUsageSettings(): void;
  startWatch(config: string): Promise<void>;
  stopWatch(forget: boolean): Promise<void>;
  watchOn(): boolean;
  testNudge(): void;
  canOverlay(): boolean;
  openOverlaySettings(): void;
  canSeeMedia(): boolean;
  openMediaSettings(): void;
  alertsOn(): boolean;
  setAlerts(on: boolean): void;
  lockOn(): boolean;
  setLockOn(on: boolean): void;
  sleepSupported(): boolean;
  sleepAllowed(): boolean;
  sleep(from: number, to: number): Promise<Asleep[]>;
  screen(from: number, to: number): Promise<ScreenOn[]>;
  /** Times the phone was unlocked. */
  unlocks(from: number, to: number): Promise<number[]>;
  setCloud(json: string): void;
  clearCloud(): void;
  cloudSession(): string | null;
  /** The sign-in as JSON, refreshed if needed: the only refresh on Android 8+. Null when the background has none. */
  freshSession(): Promise<string | null>;
  usage(from: number, to: number): Promise<Span[]>;
  /** When the current break ends (0 if none), minutes of break left today, and starting or ending one. */
  breakUntil(): number;
  breakLeft(): number;
  startBreak(min: number): void;
  endBreak(): void;
  /** Studying off-screen (OffStudy.kt): start, stop, "still studying", the state and notes as JSON, minutes credited per day, and adding afterwards. */
  offStart(): void;
  offStop(): void;
  offOk(): void;
  offState(): string | null;
  offNotes(): string;
  offDays(): string;
  offAdd(yesterday: boolean, min: number, screenMin: number): number;
  eveningAsk(): boolean;
  /** Nudge lines and how they did: { id: [shown, sent you back] } as JSON. */
  lineStats(): string;
  /** True once after "Get my report" on the Sunday card. */
  takeReportAsk(): boolean;
  reportOn(): boolean;
  setReportOn(on: boolean): void;
  markReportMade(): void;
  forgetCacheFile(uri: string): boolean;
  setEveningAsk(on: boolean): void;
  /** Per day: [scrolling nudges, nudges followed by a study app within 3 minutes]. */
  nudgeLog(): string;
  /** Minutes between automatic camera checks (0 = off, -1 = not chosen yet), and whether they wait for Mirror to be opened. */
  cameraEvery(): number;
  setCameraEvery(min: number): void;
  cameraPaused(): boolean;
  /** The latest automatic camera check as JSON {looks, faces, seconds}, once. */
  takeLook(): string | null;
  /** A nudge about you (posture, eyes, drowsiness): "Done" and "Not for an hour", which mutes that kind. */
  card(kind: "posture" | "eyes" | "drowsy", title: string, text: string): boolean;
  /** Quicker camera checks (every 30 s) until this time, while a slouch is being confirmed; 0 ends them. */
  followCamera(until: number): void;
  /** When "I'm sitting fine" was pressed on a posture card (0 if not), once. */
  takePostureFine(): number;
  /** Your other devices' live notes as JSON (empty list when not signed in). */
  liveNotes(): Promise<string>;
  /** What nudges may mention: your daily limit, today's doom-scrolling (all devices) and last night's sleep. */
  setNudgeFacts(json: string): void;
  /** Whether Android lets Mirror keep running (no battery optimisation), and the screen to allow it. */
  /** App names for packages (JSON list in, JSON map out), for the Teach Mirror screen only. */
  appNames(pkgs: string): string;
  batteryFree(): boolean;
  openBatterySettings(): void;
  /** How nudges speak: plain, blunt or friend. */
  voice(): string;
  setVoice(voice: string): void;
  setBlunt(on: boolean): void;
}
export const Native = requireNativeModule<Native>("MirrorNative");
export interface Look { aspect: number; people: number; points: Point[] }
/** One face look: nine blendshape scores and six points, keyed by landmark number. */
export interface FaceLook { t: number; faces: number; aspect: number; shapes: Record<string, number>; points: Record<string, Point> }
type CameraProps = ViewProps & {
  mode?: "pose" | "face";
  onLook?: (e: { nativeEvent: Look }) => void;
  onFace?: (e: { nativeEvent: FaceLook }) => void;
  onProblem: (e: { nativeEvent: { message: string } }) => void;
};
/** The live front camera. Only landmark points and scores come back. */
export const PostureCamera = requireNativeView<CameraProps>("MirrorNative") as ComponentType<CameraProps>;

// Only the parts of WebCrypto that shared/src/vault.ts uses, backed by Android's own crypto.
type Key = { b64: string };
const out = async (p: Promise<string>) => fromB64(await p).buffer;
const bytes = (d: ArrayBuffer | Uint8Array) => toB64(d instanceof Uint8Array ? d : new Uint8Array(d));
interface Gcm { iv: Uint8Array; additionalData: Uint8Array }

const subtle = {
  importKey: async (_format: string, raw: Uint8Array): Promise<Key> => ({ b64: bytes(raw) }),
  deriveKey: async (a: { salt: Uint8Array; iterations: number }, base: Key): Promise<Key> => ({ b64: await Native.pbkdf2(base.b64, bytes(a.salt), a.iterations) }),
  encrypt: (a: Gcm, k: Key, d: Uint8Array) => out(Native.gcm(true, k.b64, bytes(a.iv), bytes(a.additionalData), bytes(d))),
  decrypt: (a: Gcm, k: Key, d: Uint8Array) => out(Native.gcm(false, k.b64, bytes(a.iv), bytes(a.additionalData), bytes(d))),
  sign: (_a: string, k: Key, d: Uint8Array) => out(Native.hmac(k.b64, bytes(d))),
};
function getRandomValues<T extends ArrayBufferView>(view: T): T {
  new Uint8Array(view.buffer, view.byteOffset, view.byteLength).set(fromB64(Native.random(view.byteLength)));
  return view;
}
Object.defineProperty(globalThis, "crypto", { value: { subtle, getRandomValues }, configurable: true });

// Hermes may lack this.
if (typeof AbortSignal.timeout !== "function") {
  (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout = (ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  };
}
