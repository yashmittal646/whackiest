import { useEffect, useRef, useState } from "react";
import { PermissionsAndroid, Text, View } from "react-native";
import Svg, { Circle, Line as SvgLine } from "react-native-svg";
import { nearest, pose, reasons, smooth, usable, type Point, type Pose } from "@mirror/shared";
import { saveSitting, setAutoCamera, type Sitting } from "./data";
import { lastAuto, type AutoResult } from "./autolook";
import { Native } from "./native";
import { PostureCamera, type Look } from "./native";
import { Band, Button, C, Copy, F, Fine, Row, Title, Toggle } from "./ui";

type Job = { kind: "base" | "add" | "check"; looks: (Pose | null)[]; need: number };
const BASE_LOOKS = 15, CHECK_LOOKS = 25; // about 6 and 10 seconds

/** Live front camera with what Mirror sees drawn on top. Nothing is recorded until you press a button. */
export function SittingCheck({ sitting, onSaved, width }: { sitting: Sitting; onSaved: (s: Sitting) => void; width: number }) {
  const [open, setOpen] = useState(false), [look, setLook] = useState<Look | null>(null), [error, setError] = useState(""), [left, setLeft] = useState(0);
  const job = useRef<Job | null>(null), recent = useRef<Pose[]>([]);
  const [auto, setAuto] = useState(Math.max(0, Native.cameraEvery())), [autoLast, setAutoLast] = useState<AutoResult | null>(null);
  useEffect(() => { void lastAuto().then(setAutoLast); const t = setInterval(() => void lastAuto().then(setAutoLast), 30000); return () => clearInterval(t); }, []);
  const turnAuto = async (min: number) => { if (await setAutoCamera(min)) setAuto(min); else setError("Allow the camera and notifications for Mirror to check automatically."); };
  const base = usable(sitting.base) ? sitting.base : null, last = sitting.log.at(-1);
  const now = look && pose(look.points, look.aspect) ? smooth(recent.current) : null, bases = base ? [base, ...(sitting.more ?? [])] : null, why = now && bases ? reasons(now, nearest(now, bases)) : [];

  // A good posture saved before automatic checks existed: start them once, without asking again. Off stays off.
  useEffect(() => { if (base && Native.cameraEvery() < 0) void turnAuto(1); }, [base !== null]);
  const start = async () => {
    setError("");
    if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA!)) !== "granted") return setError("Allow the camera for Mirror in Android settings.");
    setOpen(true);
  };
  const run = (kind: Job["kind"]) => { setError(""); job.current = { kind, looks: [], need: kind === "check" ? CHECK_LOOKS : BASE_LOOKS }; setLeft(kind === "check" ? 10 : 6); };
  const seen = (l: Look) => {
    const p = pose(l.points, l.aspect);
    recent.current = p ? [...recent.current, p].slice(-5) : [];
    setLook(l);
    const j = job.current;
    if (!j) return;
    j.looks.push(pose(l.points, l.aspect));
    setLeft(Math.ceil(((j.need - j.looks.length) * 0.4)));
    if (j.looks.length < j.need) return;
    job.current = null;
    void saveSitting(j.kind, j.looks).then((s) => {
      onSaved(s);
      // Your good posture is set once; from then on the phone checks by itself, like the laptop.
      if (j.kind === "base" && Native.cameraEvery() <= 0) { void turnAuto(1); setOpen(false); setLook(null); }
    }, (e: Error) => setError(e.message));
  };

  const h = look ? width / look.aspect : width * (4 / 3);
  // The preview is mirrored; the points are not.
  const at = (p: Point | undefined) => (p && (p.visibility ?? 0) > 0.5 ? { x: (1 - p.x) * width, y: p.y * h } : null);
  const busy = job.current !== null, colour = why.length ? C.tomato : C.mint;
  const status = !look ? "Opening the camera…" : !now ? (look.people > 1 ? "Only you, please." : "Can't see both ears. Face the phone.") : !base ? "Ready. Sit well, then set your good posture." : why.length ? `Slouching: ${why.join(", ")}` : "Sitting well";

  return (
    <Band bg={C.butter}>
      <Title size={36}>{busy ? `Hold still, ${left} s` : last ? `${last.slouch}% slouching` : "How are you sitting?"}</Title>
      {last && !open && last.slouch >= 50 ? <Copy style={{ fontFamily: F.strong }}>You slouched for most of that check. Sit back, shoulders down, head over your shoulders, and hold the phone higher.</Copy> : null}
      {last && !open ? <Fine>{`Leaning in ${last.lean}% of the time, ${new Date(last.at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}.`}</Fine> : null}
      {sitting.base && !base ? <Copy>Mirror now measures posture differently. Please set your good posture again.</Copy> : null}
      {open ? (
        <>
          <View style={{ width, height: h, marginHorizontal: -20, backgroundColor: C.ink }}>
            <PostureCamera style={{ width, height: h }} onLook={(e) => seen(e.nativeEvent)} onProblem={(e) => { setError(e.nativeEvent.message); setOpen(false); }} />
            {look ? <Svg width={width} height={h} style={{ position: "absolute" }} pointerEvents="none">
              {([[7, 8], [11, 12], [7, 11], [8, 12]] as const).map(([a, b]) => { const p = at(look.points[a]), q = at(look.points[b]); return p && q ? <SvgLine key={`${a}${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={colour} strokeWidth={5} /> : null; })}
              {[0, 7, 8, 11, 12].map((i) => { const p = at(look.points[i]); return p ? <Circle key={i} cx={p.x} cy={p.y} r={9} fill={colour} /> : null; })}
            </Svg> : null}
          </View>
          <Text accessibilityLiveRegion="polite" style={{ fontFamily: F.tall, fontSize: 34, lineHeight: 36, textTransform: "uppercase", color: why.length ? C.danger : C.ink }}>{status}</Text>
          {!base ? <Copy>Sit well: back against the chair, shoulders relaxed, head straight above your shoulders. Hold the phone the way you usually do, so later automatic checks compare like with like. You only do this once.</Copy> : null}
          <Button bg={C.ink} fg={C.white} title={base ? "Check for 10 seconds" : "This is my good posture"} disabled={busy || !now} onPress={() => run(base ? "check" : "base")} />
          {base ? <Button title="Add another good posture" disabled={busy || !now} onPress={() => run("add")} /> : null}
          {base ? <Button title="Set my good posture again" disabled={busy || !now} onPress={() => run("base")} /> : null}
          <Button title="Close the camera" onPress={() => { job.current = null; setOpen(false); setLook(null); }} />
        </>
      ) : (
        <>
          {sitting.log.length > 1 ? <View accessible accessibilityLabel={`Slouching in recent checks: ${sitting.log.slice(-7).map((l) => `${l.slouch} percent`).join(", ")}`} style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, height: 126 }}>{sitting.log.slice(-7).map((l) => <View key={l.at} style={{ flex: 1, maxWidth: 44, justifyContent: "flex-end" }}><Copy style={{ fontSize: 13, textAlign: "center" }}>{`${l.slouch}%`}</Copy><View style={{ height: Math.max(3, l.slouch * 0.8), backgroundColor: C.ink }} /><Copy style={{ fontSize: 12, lineHeight: 18, textAlign: "center" }}>{`${new Date(l.at).getDate()}/${new Date(l.at).getMonth() + 1}`}</Copy></View>)}</View> : null}
          {/* Say plainly whether a good posture is saved: without one, automatic checks can't judge posture. */}
          {base ? <Copy>{sitting.more?.length ? `${sitting.more.length + 1} good postures saved. Mirror compares every check with the closest one.` : "Good posture saved. Mirror compares every check with it."}</Copy>
            : <Copy style={{ fontFamily: F.strong }}>Set your good posture once: sit well, hold the phone the way you usually do, and Mirror compares every check with it.</Copy>}
          <Button bg={C.ink} fg={C.white} title={base ? "Check it live" : "Set my good posture"} onPress={() => void start()} />
        </>
      )}
      <Row last label="Check automatically" note={`${auto ? `About 8 seconds every ${auto === 1 ? "minute" : `${auto} minutes`} while the screen is on (20 seconds every 20 minutes, to count blinks). The green camera dot shows each time.` : "Off. Only when you open the camera here."}${base ? "" : " Until you set your good posture, it checks eyes and face only."}`}>
        <Toggle label="Check automatically" on={auto > 0} onChange={(v) => void turnAuto(v ? 1 : 0)} />
      </Row>
      {auto > 0 && Native.cameraPaused() ? <Copy style={{ fontFamily: F.strong }}>Automatic checks restart the next time you open Mirror (Android only allows the camera to start from here).</Copy> : null}
      {auto > 0 && autoLast ? <Fine>{`Last automatic check ${new Date(autoLast.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}: ${!autoLast.present ? "nobody in view" : autoLast.slouching === null ? "couldn't see your shoulders" : autoLast.slouching ? "slouching" : "sitting well"}${autoLast.drowsy ? ", looked drowsy" : ""}${autoLast.blinks !== null ? `, ${Math.round(autoLast.blinks)} blinks a minute` : ""}.`}</Fine> : null}
      {error ? <Copy style={{ fontFamily: F.strong, color: C.danger }}>{error}</Copy> : null}
      <Fine>{auto > 0 ? "No pictures saved or sent: each check keeps only the results. Not medical advice." : "Camera only while open here. No pictures saved or sent. Not medical advice."}</Fine>
    </Band>
  );
}
