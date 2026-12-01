import { useEffect, useState } from "react";
import { AppState, PermissionsAndroid, Platform, Text, View } from "react-native";
import { watch } from "./data";
import { Native } from "./native";
import { Button, C, Copy, F, Fine, Title } from "./ui";

/** One permission at a time, each with why Mirror needs it. Ticks itself off when you come back from Android's settings. */
interface Step { title: string; why: string; done: () => boolean | Promise<boolean>; ask: () => void | Promise<unknown>; required?: boolean; cta: string }

const granted = async (p: string) => PermissionsAndroid.check(p as never).catch(() => false);
const STEPS: Step[] = [
  { title: "See which app is open", why: "Mirror counts time per kind of app (study, feeds, video) from Android's usage log. App names stay on this phone.", done: () => Native.hasUsageAccess(), ask: () => Native.openUsageSettings(), required: true, cta: "Open usage access" },
  { title: "Send you nudges", why: "Nudges, praise and your Sunday summary arrive as notifications when the card can't be shown.", done: () => Number(Platform.Version) < 33 || granted(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS!), ask: () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS!), cta: "Allow notifications" },
  { title: "Show the nudge card", why: "The card appears over the app you're scrolling, so you can't miss it. Without this, nudges are just notifications.", done: () => Native.canOverlay(), ask: () => Native.openOverlaySettings(), cta: "Allow the card" },
  { title: "Tell lectures from entertainment", why: "Reads the title of the video playing on YouTube, so a lecture counts as study. Titles are judged on the phone and dropped.", done: () => Native.canSeeMedia(), ask: () => Native.openMediaSettings(), cta: "Allow reading titles" },
  { title: "Check posture and eyes", why: "A few seconds of front camera each minute while the screen is on. No pictures are kept, only the results.", done: () => granted(PermissionsAndroid.PERMISSIONS.CAMERA!), ask: () => PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA!), cta: "Allow the camera" },
  { title: "Keep running in the background", why: "Some phones stop apps to save battery, and then nudges and syncing stop too. Let Mirror keep running.", done: () => Native.batteryFree(), ask: () => Native.openBatterySettings(), cta: "Allow background running" },
];

export function Setup({ onDone, inset }: { onDone: () => void; inset: { top: number; bottom: number } }) {
  const [i, setI] = useState(0), [ok, setOk] = useState(false), [finishing, setFinishing] = useState(false);
  const step = STEPS[i];
  // Re-check when you come back from Android's settings, and every few seconds while waiting.
  useEffect(() => {
    if (!step) return;
    const check = () => void Promise.resolve(step.done()).then(setOk);
    check();
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    const t = setInterval(check, 1500);
    return () => { sub.remove(); clearInterval(t); };
  }, [i]);

  const finish = async () => { setFinishing(true); await watch().catch(() => false); onDone(); };
  return (
    <View style={{ flex: 1, backgroundColor: C.butter, paddingTop: inset.top + 24, paddingBottom: inset.bottom + 20, paddingHorizontal: 20, gap: 16 }}>
      <Fine>{step ? `Setting up · step ${i + 1} of ${STEPS.length}` : "Setting up · done"}</Fine>
      <View style={{ flexDirection: "row", gap: 6 }}>{STEPS.map((_, k) => <View key={k} style={{ flex: 1, height: 6, backgroundColor: k < i || (k === i && ok) ? C.ink : "rgba(23,16,31,.18)" }} />)}</View>
      {step ? (
        <>
          <Title size={44}>{step.title}</Title>
          <Copy>{step.why}</Copy>
          <View style={{ flex: 1 }} />
          {ok ? <Text style={{ fontFamily: F.strong, fontSize: 17, color: C.ink }}>✓ Done</Text> : null}
          {ok ? <Button bg={C.ink} fg={C.white} title="Next" onPress={() => { setOk(false); setI(i + 1); }} />
            : <Button bg={C.ink} fg={C.white} title={step.cta} onPress={() => void step.ask()} />}
          {!ok && !step.required ? <Button title="Skip for now" onPress={() => setI(i + 1)} /> : null}
          {!ok && step.required ? <Fine>Mirror can't count anything without this one.</Fine> : null}
        </>
      ) : (
        <>
          <Title size={44}>All set</Title>
          <Copy>Mirror now watches the scroll on this phone, nudges you when it takes over, and keeps quiet when you're working. You can change any of this later under You.</Copy>
          <View style={{ flex: 1 }} />
          <Button bg={C.ink} fg={C.white} title={finishing ? "Starting…" : "Start Mirror"} disabled={finishing} onPress={() => void finish()} />
        </>
      )}
    </View>
  );
}
