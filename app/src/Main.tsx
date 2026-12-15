import "./native";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Animated, AppState, Linking, ScrollView, Text, TextInput, useWindowDimensions, View, type ScrollViewInstance } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import Storage from "expo-sqlite/kv-store";
import Constants from "expo-constants";
import { SchibstedGrotesk_500Medium } from "@expo-google-fonts/schibsted-grotesk/500Medium";
import { SchibstedGrotesk_800ExtraBold } from "@expo-google-fonts/schibsted-grotesk/800ExtraBold";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { latestPhoneUpdate, type PhoneUpdate, BREAK_CHOICES, VOICES, buildReport, dayKey, dayRows, goalStreak, wasted, weeklyText, deleteAccount, download, getVault, hourly, lastNight, MIN_NIGHTS, setUpVault, signIn, signOut, signUp, toB64, unlock, type DevicePacket, type Session, type Sleep, type Vault } from "@mirror/shared";
import { offNow, offDays, phoneFree, appsToday, type DayBandData, deviceId, freshAccount, saveRule, unsorted, loadDays, loadSitting, setUseWatch, useWatch, type Sitting, askSleep, typeSleep, clearAccount, CONFIG, loadAccount, measure, saveAccount, sync, watch, wipe, type Account } from "./data";
import { Native } from "./native";
import { SittingCheck } from "./Sitting";
import { FaceCheck } from "./Face";
import { DetailedReport } from "./Report";
import { makeReport, openBot, REPORTS_READY } from "./weekreport";
import { Setup } from "./Setup";
import { Tour } from "./Tour";
import { Teach } from "./Teach";
import { Band, Button, C, Copy, Count, DayBand, Eye, F, Fine, Handoff, Line, Row, Small, Split, Tabs, Title, Toggle, Tunnel, Wobble, type Tab } from "./ui";

export default function Main() { return <SafeAreaProvider><Mirror /></SafeAreaProvider>; }

function Mirror() {
  const [fonts] = useFonts({ AnybodyWide: require("../assets/fonts/AnybodyWide.ttf"), AnybodyTall: require("../assets/fonts/AnybodyTall.ttf"), AnybodyBold: require("../assets/fonts/AnybodyBold.ttf"), SchibstedGrotesk_500Medium, SchibstedGrotesk_800ExtraBold });
  const inset = useSafeAreaInsets(), { width } = useWindowDimensions(), scroller = useRef<ScrollViewInstance>(null);
  const [fixing, setFixing] = useState(false), [watchOn, setWatchOn] = useState(false), [tab, setTab] = useState<Tab>("tonight"), [inside, setInside] = useState(false), [live, setLive] = useState(false), [rest, setRest] = useState({ until: 0, left: 0 }), [ask, setAsk] = useState<Awaited<ReturnType<typeof unsorted>>>(null), [kinds, setKinds] = useState<{ study: number; waste: number; all?: boolean } | null>(null), [perms, setPerms] = useState({ overlay: false, media: false, alerts: true, lock: true, voice: "blunt" }), [sleep, setSleep] = useState<Record<string, Sleep>>({}), [typed, setTyped] = useState(420), [sitting, setSitting] = useState<Sitting>({ base: null, log: [] });
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [account, setAccount] = useState<Account | null>(null), [session, setSession] = useState<Session | null>(null), [vault, setVault] = useState<Vault | null>(null);
  const [made, setMade] = useState<{ phrase: string; key: string } | null>(null);
  const [email, setEmail] = useState(""), [password, setPassword] = useState(""), [words, setWords] = useState("");
  const [access, setAccess] = useState(false), [days, setDays] = useState<DevicePacket[]>([]);
  const [cloud, setCloud] = useState<DevicePacket[]>([]), [last, setLast] = useState("");
  const running = useRef(false), look = useRef(new Animated.ValueXY()).current;

  // One job at a time: refresh tokens are single-use.
  const attempt = useCallback(async (fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    running.current = false;
    setBusy(false);
  }, []);

  const [band, setBand] = useState<DayBandData | null>(null), [top, setTop] = useState<{ name: string; min: number }[]>([]);
  // Studying off-screen: the session, adding afterwards, and the evening's phone-free stretches (ticked ones count).
  const [off, setOff] = useState<ReturnType<typeof offNow>>(null), [offToday, setOffToday] = useState(0), [offYesterday, setOffYesterday] = useState(false), [offNote, setOffNote] = useState("");
  const [free, setFree] = useState<{ from: number; to: number }[]>([]), [picked, setPicked] = useState<number[]>([]), [evening, setEvening] = useState(true), [weekly, setWeekly] = useState(true);
  const remeasure = useCallback(async () => {
    setAccess(Native.hasUsageAccess());
    setLive(Native.watchOn());
    const m = await measure();
    setDays(m.days);
    setSleep(m.sleep);
    setWatchOn(await useWatch());
    setKinds(m.kinds);
    setBand(m.band ?? null);
    setOff(offNow()); setOffToday(offDays()[dayKey(Date.now())] ?? 0); setEvening(Native.eveningAsk()); setWeekly(Native.reportOn());
    // In the evening, with little study today: the stretches the phone sat unused, unless already answered today.
    const hour = new Date().getHours(), answered = (await Storage.getItemAsync("offReviewed")) === dayKey(Date.now());
    setFree(Native.eveningAsk() && (hour >= 20 || hour < 4) && !answered && (m.kinds?.study ?? 0) < 60 ? await phoneFree().catch(() => []) : []);
    // Today's top time-wasting apps: names come from Android and stay on this screen.
    setTop(m.kinds ? (await appsToday()).filter((a) => a.kind === "waste").slice(0, 3) : []);
    setRest({ until: Native.breakUntil(), left: Native.breakLeft() });
    setAsk(m.kinds ? await unsorted() : null);
    setPerms({ overlay: Native.canOverlay(), media: Native.canSeeMedia(), alerts: Native.alertsOn(), lock: Native.lockOn(), voice: Native.voice() });
    setSitting(await loadSitting());
    if (m.problem) setError(m.problem);
    return m.days;
  }, []);

  const syncNow = useCallback(async (a: Account) => {
    const d = await remeasure();
    const next = await sync(a, d);
    setAccount(next);
    const got = await download(CONFIG, next);
    setCloud(got.packets);
    setLast(new Date().toLocaleTimeString());
    if (got.unreadable) setError(`${got.unreadable} record(s) could not be read and were skipped.`);
  }, [remeasure]);

  useEffect(() => {
    void attempt(async () => {
      const a = await loadAccount();
      setAccount(a);
      setInside(!!a || (await Storage.getItemAsync("entered")) === "1");
      setReady(true);
      if (Native.watchOn() && Native.hasUsageAccess() && !(await watch())) await Native.stopWatch(false);
      if (a) await syncNow(a); else await remeasure();
      // A background sync may be newer than any in this session.
      const auto = Number(await Storage.getItemAsync("lastAutoSync"));
      if (a && auto > Date.now() - 86400000) setLast((l) => l || new Date(auto).toLocaleTimeString());
    });
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") void attempt(async () => { if (Native.watchOn() && Native.cameraPaused()) await watch(); await remeasure(); });
      // Leaving the app: send today's numbers now, so the laptop and website are current.
      if (st === "background") void attempt(async () => { const a = await loadAccount(); if (a) setAccount(await sync(a, await loadDays())); });
    });
    return () => sub.remove();
  }, [attempt, remeasure, syncNow]);

  const enter = (get: typeof signIn) => attempt(async () => {
    const n = await get(CONFIG, email.trim(), password);
    const v = await getVault(CONFIG, n);
    if (!v) setMade(await setUpVault(CONFIG, n));
    setSession(n);
    setVault(v);
    setPassword("");
  });
  const link = async (key: string) => {
    const a: Account = { session: session!, key, deviceId: await deviceId() };
    await saveAccount(a);
    setAccount(a);
    setSession(null); setVault(null); setMade(null); setWords("");
    await syncNow(a);
  };
  const leave = async (all: boolean) => {
    if (all) { await wipe(); setDays([]); setSleep({}); setSitting({ base: null, log: [] }); setLive(false); } else await clearAccount();
    setAccount(null); setCloud([]); setLast("");
    if (all) { setInside(false); setTab("tonight"); }
  };
  const confirm = (title: string, text: string, fn: () => Promise<void>) =>
    Alert.alert(title, text, [{ text: "Cancel", style: "cancel" }, { text: "Delete", style: "destructive", onPress: () => void attempt(fn) }]);

  const now = Date.now(), today = days.find((d) => d.date === dayKey(now));
  // This phone's own totals show at once, even before they sync.
  const real = [...cloud.filter((p) => !p.demo), ...days.filter((d) => !cloud.some((p) => !p.demo && p.device === "phone" && p.date === d.date))];
  const packets = real;
  const report = buildReport(packets, false);
  // The weekly report: built here, sent through the WhatsApp bot. The Sunday card asks for it by opening the app.
  const getReport = () => attempt(async () => { const r = await makeReport(account, real, sleep, goalMin); if ("error" in r) throw new Error(r.error); await openBot(r.code); });
  const reportNow = useRef(getReport);
  reportNow.current = getReport;
  useEffect(() => {
    if (!ready || !REPORTS_READY) return;
    const check = () => { if (Native.takeReportAsk()) void reportNow.current(); };
    check();
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") check(); });
    return () => sub.remove();
  }, [ready]);
  // What the phone's nudges may mention: your limit, today's doom-scrolling on all devices, last night's sleep.
  const todayKey = dayKey(Date.now()), usedToday = wasted(dayRows(real).find((r) => r.date === todayKey)?.all), lastSleep = sleep[lastNight(Date.now())]?.min ?? 0;
  const [goalMin, setGoalMin] = useState(60);
  useEffect(() => { void Storage.getItemAsync("goal").then((g) => setGoalMin(Number(g) || 60)); }, [tab]);
  const streak = goalStreak(dayRows(real).filter((r) => r.date < todayKey), goalMin).streak;
  useEffect(() => {
    Native.setNudgeFacts(JSON.stringify({ day: todayKey, goal: goalMin, ...(usedToday !== null ? { used: usedToday } : {}), sleepMin: lastSleep, streak, weekly: weeklyText(dayRows(real), todayKey) }));
  }, [todayKey, usedToday, lastSleep, goalMin, streak, real.length]);
  const nights = report.nights.filter((n) => n.sleepMin !== null && n.laptopLateMin !== null && n.phoneLateMin !== null).length;
  const input = { minHeight: 60, borderWidth: 3, paddingHorizontal: 16, fontSize: 18, fontFamily: F.body, color: C.ink, borderColor: C.ink, backgroundColor: C.white };
  const go = (t: Tab) => { setTab(t); setError(""); scroller.current?.scrollTo({ y: 0, animated: false }); };
  const [setupDone, setSetupDone] = useState(true);
  const [teaching, setTeaching] = useState(false), [touring, setTouring] = useState(false);
  // "Update available": the latest GitHub release, checked at most every 12 hours; "Not now" hides that version.
  const [update, setUpdate] = useState<PhoneUpdate | null>(null);
  useEffect(() => {
    const check = async () => {
      const at = Number(await Storage.getItemAsync("updateAt")), skip = await Storage.getItemAsync("updateSkip");
      let u = JSON.parse((await Storage.getItemAsync("update")) ?? "null") as PhoneUpdate | null;
      if (!(at > Date.now() - 12 * 3600000)) { u = await latestPhoneUpdate(Constants.expoConfig?.version ?? "0.0.0"); await Storage.setItemAsync("updateAt", String(Date.now())); await Storage.setItemAsync("update", JSON.stringify(u)); }
      setUpdate(u && u.version !== skip ? u : null);
    };
    void check().catch(() => {});
    const sub = AppState.addEventListener("change", (st) => { if (st === "active") void check().catch(() => {}); });
    return () => sub.remove();
  }, []);
  // People who used Mirror before this setup existed (usage access already on) skip it.
  useEffect(() => { void Storage.getItemAsync("setupDone").then((v) => setSetupDone(v === "1" || Native.hasUsageAccess())); }, []);
  const come = (t: Tab) => { setInside(true); go(t); void Storage.setItemAsync("entered", "1"); };
  const glance = (x: number, y: number) => Animated.spring(look, { toValue: { x: (x / width) * 2 - 1, y: Math.max(-1, Math.min(1, (y - 300) / 300)) }, useNativeDriver: true, stiffness: 260, damping: 18 }).start();

  if (!ready || !fonts) return <View style={{ flex: 1, justifyContent: "center", backgroundColor: C.tomato }}><ActivityIndicator color={C.ink} /></View>;

  // The guided setup, once, right after the welcome screen (and again from You, if asked).
  // The tour, once after setup (only people who never saw it), and again from You.
  if (touring) return <Tour inset={inset} onDone={() => { setTouring(false); void Storage.setItemAsync("tourDone", "1"); }} />;
  if (inside && !setupDone) return <Setup inset={inset} onDone={() => { setSetupDone(true); setLive(Native.watchOn()); void Storage.setItemAsync("setupDone", "1"); void Storage.getItemAsync("tourDone").then((v) => setTouring(v !== "1")); void attempt(async () => { await remeasure(); }); }} />;

  if (!inside) return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <StatusBar style="dark" />
      <Tunnel size={width * 0.8} />
      <View style={{ padding: 20, paddingBottom: inset.bottom + 20, gap: 12 }}>
        <View accessible accessibilityRole="header" accessibilityLabel="Your attention doesn't stop at one screen" style={{ marginBottom: 6 }}>
          <Wobble><Line color={C.pink} size={96}>Your attention</Line></Wobble><Wobble delay={110}><Line wide color={C.pink} size={96}>doesn't stop</Line></Wobble><Wobble delay={220}><Line color={C.pink} size={96}>at one screen</Line></Wobble>
        </View>
        <Button bg={C.tomato} title="Connect my devices" onPress={() => come("you")} /><Button fg={C.pink} title="Just this phone" onPress={() => come("tonight")} />
      </View>
    </View>
  );

  // The one "wasted time" number: minutes on time-wasters today (doom-scrolling minutes only for older days).
  const todays = real.filter((p) => p.date === dayKey(now)), doom = kinds?.waste ?? today?.wasteMin ?? today?.doomMin ?? 0;
  const mood = !access ? C.pink : doom >= 90 ? C.tomato : doom >= 30 ? C.butter : C.mint;
  const bg = tab === "tonight" ? mood : tab === "report" ? C.butter : C.pink;
  const late = new Date(now).getHours(), nightKey = sleep[lastNight(now)] ? lastNight(now) : lastNight(now - 86400000), night = sleep[nightKey], span = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
  const clock = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : "");
  const keepSleep = (m: number | null) => void attempt(async () => { await typeSleep(m); await remeasure(); });
  return (
    <View style={{ flex: 1, backgroundColor: bg }} onTouchMove={(e) => glance(e.nativeEvent.pageX, e.nativeEvent.pageY)} onTouchStart={(e) => glance(e.nativeEvent.pageX, e.nativeEvent.pageY)}>
      <StatusBar style="dark" />
      <View style={{ height: inset.top, backgroundColor: bg }} />
      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ paddingHorizontal: 20, paddingTop: 10, flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontFamily: F.wide, fontSize: 18, color: C.ink, textTransform: "uppercase" }}>Mirror</Text>{busy ? <ActivityIndicator color={C.ink} /> : null}</View>
        {update ? <View style={{ margin: 20, marginBottom: 8, padding: 16, gap: 10, backgroundColor: C.white, borderWidth: 3, borderColor: C.ink }}>
          <Text style={{ fontFamily: F.strong, fontSize: 18, color: C.ink }}>{`Mirror ${update.version} is out`}</Text>
          <Fine>Download it, then tap Install. Your data stays.</Fine>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Small filled title="Download" onPress={() => void Linking.openURL(update.url)} />
            <Small title="Not now" onPress={() => { void Storage.setItemAsync("updateSkip", update.version); setUpdate(null); }} />
          </View>
        </View> : null}
        {error ? <Text accessibilityRole="alert" style={{ fontFamily: F.strong, color: C.white, backgroundColor: C.ink, fontSize: 16, padding: 16, marginTop: 10 }}>{error}</Text> : null}

        {tab === "tonight" ? (access ? (
          <>
            <Band bg={mood} top={12} bottom={26}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 16 }}>
                <Wobble on={tab}><Eye label="Your day as an eye" size={Math.min(width * 0.36, 150)} lidColor={doom >= 30 ? "#f0a93c" : "#86d39d"} look={look} lid={doom < 30 ? (late >= 23 || late < 5 ? 0.55 : 0.25) : 0} wire={Math.max(0, Math.min(1, (doom - 30) / 90))} /></Wobble>
                <View style={{ flex: 1 }} accessible accessibilityLabel={`${doom} minutes on time-wasters today`}><Count value={doom} /><Text style={{ fontFamily: F.tall, fontSize: 30, lineHeight: 30, textTransform: "uppercase", color: C.ink }}>{"min on time-\nwasters today"}</Text></View>
              </View>
              <View style={{ flexDirection: "row", borderTopWidth: 3, borderColor: C.ink, paddingTop: 12 }}>
                {([[today?.screenMin, "screen min"], [today?.lateNightMin, "after 23:00"], [today?.switches, "app switches"]] as const).map(([v, n]) => <View key={n} style={{ flex: 1 }}><Text style={{ fontFamily: F.tall, fontSize: 40, lineHeight: 42, color: C.ink }}>{v ?? 0}</Text><Fine>{n}</Fine></View>)}
              </View>
              {kinds ? <Split study={kinds.study} waste={kinds.waste} all={kinds.all} /> : null}
              {live ? null : <View style={{ flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.white, padding: 12 }}><View style={{ flex: 1 }}><Text style={{ fontFamily: F.strong, fontSize: 16, color: C.ink }}>Live nudges are off</Text><Fine>Turn them on to get a word while you scroll.</Fine></View><Small filled title="Turn on" disabled={busy} onPress={() => void attempt(async () => { const ok = await watch(); setLive(ok); if (!ok) throw new Error("Allow notifications for Mirror in Android settings."); })} /></View>}
            </Band>

            {band ? <Band bg={C.white} top={22} bottom={22}>
              <Title size={36}>Your day</Title>
              <DayBand study={band.study} waste={band.waste} />
              <Fine>This phone, 04:00 to 04:00.</Fine>
              {top.length ? <View style={{ gap: 10, borderTopWidth: 3, borderColor: C.ink, paddingTop: 14 }}>
                <Text style={{ fontFamily: F.tall, fontSize: 26, color: C.ink, textTransform: "uppercase" }}>Top time-wasters today</Text>
                {top.map((a) => <View key={a.name} style={{ gap: 4 }} accessible accessibilityLabel={`${a.name}, ${a.min} minutes`}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Copy style={{ fontFamily: F.strong }}>{a.name}</Copy><Copy style={{ fontFamily: F.strong }}>{span(a.min).replace(/^0h /, "")}</Copy></View>
                  <View style={{ height: 8, width: `${Math.max(4, (a.min / top[0]!.min) * 100)}%`, backgroundColor: C.tomato, borderRadius: 4 }} />
                </View>)}
              </View> : null}
              {(() => { const n = dayRows(real).find((r) => r.date === todayKey)?.all; return n?.nudges ? <View style={{ flexDirection: "row", alignItems: "center", gap: 14, borderTopWidth: 3, borderColor: C.ink, paddingTop: 14 }}>
                <Text style={{ fontFamily: F.tall, fontSize: 56, lineHeight: 56, color: C.ink }}>{n.nudges}</Text>
                <Copy style={{ flex: 1 }}>{`${n.nudges === 1 ? "nudge" : "nudges"} today on all your devices. ${n.nudgeBack ?? 0} sent you back to study within 3 minutes.`}</Copy>
              </View> : null; })()}
            </Band> : null}

            <Band bg={C.white} top={20} bottom={20}>
              <Title size={30}>Studying off-screen</Title>
              {off ? <View accessible accessibilityLabel={`Off-screen study: ${off.min} minutes. ${off.words}`} style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                <Text style={{ fontFamily: F.tall, fontSize: 56, lineHeight: 56, color: C.ink }}>{off.min}</Text><Copy style={{ flex: 1 }}>{`min. ${off.words}`}</Copy>
              </View> : <Copy>{offToday ? `${offToday} min off-screen today. ` : ""}Studying from books, notes or a class? Start the timer.</Copy>}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {off?.ask ? <Small title="Still studying" filled onPress={() => { Native.offOk(); void attempt(async () => { await remeasure(); }); }} /> : null}
                <Small title={off?.running ? "Stop" : "Start the timer"} filled={!off?.running} onPress={() => { if (off?.running) Native.offStop(); else Native.offStart(); void attempt(async () => { await remeasure(); }); }} />
              </View>
              <Fine>It pauses by itself while a time-waster or another app is in front on any of your devices. What's left counts as study.</Fine>
              <View style={{ gap: 8, borderTopWidth: 3, borderColor: C.ink, paddingTop: 12 }}>
                <Text style={{ fontFamily: F.strong, fontSize: 16, color: C.ink }}>Add off-screen study afterwards</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Small title="Today" filled={!offYesterday} onPress={() => setOffYesterday(false)} /><Small title="Yesterday" filled={offYesterday} onPress={() => setOffYesterday(true)} />
                  {[15, 30, 60, 120].map((m) => <Small key={m} title={`+${m < 60 ? `${m} min` : `${m / 60} h`}`} onPress={() => {
                    const added = Native.offAdd(offYesterday, m, (offYesterday ? days.find((d) => d.date === dayKey(Date.now() - 86400000)) : today)?.screenMin ?? 0), day = offYesterday ? "yesterday" : "today";
                    setOffNote(added === m ? `Added ${m} min to ${day}.` : added ? `Added ${added} min: at most 12 hours a day, and never more than your time off the phone.` : `Nothing added: ${day} is full.`);
                    void attempt(async () => { await remeasure(); });
                  }} />)}
                </View>
                {offNote ? <Fine>{offNote}</Fine> : null}
              </View>
              {free.length ? <View style={{ gap: 8, borderTopWidth: 3, borderColor: C.ink, paddingTop: 12 }}>
                <Text style={{ fontFamily: F.strong, fontSize: 16, color: C.ink }}>Were you studying off-screen at these times? Your phone sat unused.</Text>
                {free.map((f) => { const t = (x: number) => new Date(x).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), on = picked.includes(f.from); return (
                  <Small key={f.from} title={`${on ? "✓ " : ""}${t(f.from)}-${t(f.to)} (${Math.round((f.to - f.from) / 60000)} min)`} filled={on} onPress={() => setPicked(on ? picked.filter((x) => x !== f.from) : [...picked, f.from])} />); })}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  <Small title="Count the ticked ones" filled disabled={!picked.length} onPress={() => {
                    const min = free.filter((f) => picked.includes(f.from)).reduce((a, f) => a + Math.round((f.to - f.from) / 60000), 0), added = Native.offAdd(false, min, today?.screenMin ?? 0);
                    setOffNote(`Counted ${added} min of off-screen study today.`); setPicked([]);
                    void attempt(async () => { await Storage.setItemAsync("offReviewed", dayKey(Date.now())); await remeasure(); });
                  }} />
                  <Small title="None of them" onPress={() => { setPicked([]); void attempt(async () => { await Storage.setItemAsync("offReviewed", dayKey(Date.now())); await remeasure(); }); }} />
                </View>
                <Fine>Nothing counts unless you tick it. Mirror only knows your phone wasn't used.</Fine>
              </View> : null}
            </Band>

            <Band bg={C.mint} top={20} bottom={20}>
              <Text style={{ fontFamily: F.strong, fontSize: 18, color: C.ink }}>{rest.until > now ? `On a break until ${new Date(rest.until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : rest.left ? "Take a break" : "You've had 2 hours of breaks today"}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{rest.until > now ? <Small title="End break" onPress={() => { Native.endBreak(); void attempt(async () => { await remeasure(); }); }} /> : BREAK_CHOICES.map((m) => <Small key={m} title={m < 60 ? `${m} min` : `${m / 60} hour${m > 60 ? "s" : ""}`} onPress={() => { Native.startBreak(m); void attempt(async () => { await remeasure(); }); }} />)}</View>
              <Fine>{rest.until > now || rest.left ? `No nudges, and nothing counts as wasted, on all your devices. It ends early if you stay away from time-wasters for 2 minutes. ${rest.left} min left today. Games keep their own timer.` : "You can still take one: the 2 hours is a guide. A fresh 2 hours at 04:00."}</Fine>
            </Band>

            {ask ? <Band bg={C.white} top={20} bottom={20}>
              <Text style={{ fontFamily: F.strong, fontSize: 18, color: C.ink }}>{`${ask.name}: ${ask.min} min today. What is it for you?`}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{([["Study", "study"], ["Time-waster", "waste"], ["Neither", "other"], ["Depends", "auto"]] as const).map(([t, k]) => <Small key={k} title={t} disabled={busy} onPress={() => void attempt(async () => { await saveRule(ask.pkg, k); await remeasure(); })} />)}</View>
              <Fine>{"\"Depends\" counts long visits (10 minutes or more) as time-wasting, unless you were studying around then. Change it any time in Teach Mirror."}</Fine>
            </Band> : null}

            <Band bg={C.pink} top={24} bottom={24}>
              <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
                <View style={{ flex: 1 }}><Fine>{nightKey === lastNight(now) ? "Last night" : `Night of ${new Date(nightKey + "T12:00").toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" })}`}</Fine><Text style={{ fontFamily: F.tall, fontSize: 44, lineHeight: 46, color: C.ink, textTransform: "uppercase" }}>{night ? `${span(night.min)} asleep` : "No sleep record"}</Text></View>
                {night?.from === "you" ? <Small title="Undo" disabled={busy} onPress={() => keepSleep(null)} /> : night && !fixing ? <Small title="Correct it" onPress={() => { setTyped(night.min); setFixing(true); }} /> : null}
              </View>
              {night && !fixing ? <Fine>{night.from === "you" ? "Typed in by you." : night.from === "health" ? `From ${night.source || "Health Connect"}.` : `Estimated from your phone: screen off ${clock(night.start)}–${clock(night.end)}${night.wakes ? `, ${night.wakes} brief check${night.wakes > 1 ? "s" : ""}` : ""}. Time away from your phone counts as sleep.${night.uncertain ? " Your phone was untouched since the evening, so the start is a guess." : ""}`}</Fine> : (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Small title="−15" onPress={() => setTyped(Math.max(0, typed - 15))} />
                  <Text accessibilityLiveRegion="polite" style={{ flex: 1, textAlign: "center", fontFamily: F.tall, fontSize: 34, color: C.ink }}>{span(typed)}</Text>
                  <Small title="+15" onPress={() => setTyped(Math.min(960, typed + 15))} />
                  <Small filled title="Save" disabled={busy} onPress={() => { setFixing(false); keepSleep(typed); }} />
                </View>)}
            </Band>

            <SittingCheck sitting={sitting} onSaved={setSitting} width={width} />
            <FaceCheck width={width} />
            <Band bg={C.white}><Title size={36}>Hour by hour</Title><Handoff on={tab + todays.length} laptop={hourly(todays, "laptop", null)} phone={hourly(todays, "phone", null)} /></Band>
          </>
        ) : (
          <Band bg={mood} top={18}>
            <Wobble on={tab}><View style={{ alignItems: "center" }}><Eye label="A closed eye" size={Math.min(width * 0.6, 260)} lidColor="#f0699f" lid={1} /></View></Wobble>
            <View accessible accessibilityRole="header" accessibilityLabel="Open its eyes"><Line wide size={110}>Open</Line><Line size={110}>its eyes</Line></View>
            <Copy>Mirror reads which app is open, turns that into daily totals, and never stores app names.</Copy>
            <Button bg={C.ink} fg={C.white} title="Allow usage access" onPress={() => Native.openUsageSettings()} />
          </Band>
        )) : null}

        {tab === "report" ? (
          <>
            {report.insights.length ? (
              <Band bg={C.butter} top={22}>
                <Wobble on={tab}><Title size={40}>{report.insights[0]!.text.replaceAll("-", "\u2011")}</Title></Wobble>
                <Copy>An association, not proof of cause.</Copy>
                {report.insights.slice(1, 3).map((i) => <View key={i.id} style={{ borderTopWidth: 3, borderColor: C.ink, paddingTop: 12 }}><Copy style={{ fontFamily: F.strong }}>{i.text}</Copy><Fine>An association, not proof of cause.</Fine></View>)}
              </Band>
            ) : null}
            <DetailedReport packets={packets} sleep={sleep} sample={false} />
            {REPORTS_READY ? <Band bg={C.mint} top={18} bottom={18}>
              <Button title="Get my report on WhatsApp" disabled={busy} onPress={() => void getReport()} />
              <Fine>Your phone makes it. Mirror's server holds it until the bot sends it (30 minutes at most); WhatsApp's business service (Meta) sees it.</Fine>
            </Band> : null}
            {/* Patterns need 10 nights with every device; until then, say how far along, quietly. */}
            <Band bg={C.butter} top={18} bottom={22}>
              {!report.insights.length ? <Fine>{packets.length ? `Patterns between your screens and your sleep appear after ${MIN_NIGHTS} full nights. ${nights} so far.` : "Connect a device to see your report here."}</Fine> : null}
            </Band>
          </>
        ) : null}

        {tab === "you" ? (
          <>
            <Band bg={C.pink} top={18} bottom={26}>
              <Wobble on={tab}><View style={{ flexDirection: "row", gap: 10 }}><Eye size={70} lidColor="#f0699f" look={look} lid={account ? 0 : 1} /><Eye size={70} lidColor="#f0699f" look={look} lid={account ? 0 : 0.5} /></View></Wobble>
              <Title size={48}>{account ? "Both eyes open" : made ? "Keep these" : session ? "Say the words" : "Connect your screens"}</Title>
              {account ? (
                <><View><Text style={{ fontFamily: F.strong, fontSize: 17, color: C.ink }}>{account.session.email}</Text><Fine>{`${last ? `Last synced ${last}` : "Not synced yet"}. Syncs by itself every 15 minutes and when you put the phone down.`}</Fine></View>
                  <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Small filled title="Sync now" disabled={busy} onPress={() => void attempt(() => syncNow(account))} /></View><View style={{ flex: 1 }}><Small title="Sign out" disabled={busy} onPress={() => void attempt(async () => { const x = account.session; await leave(false); await signOut(CONFIG, x).catch(() => {}); })} /></View></View></>
              ) : made ? (
                <><Copy>Your recovery words. You need them on your other devices, and nobody can reset them.</Copy><Text selectable style={{ fontFamily: F.tall, fontSize: 48, color: C.ink }}>{made.phrase}</Text>
                  <Button bg={C.ink} fg={C.white} title="I've written them down" disabled={busy} onPress={() => void attempt(() => link(made.key))} /></>
              ) : session && vault ? (
                <><Copy>Enter your recovery words from the laptop.</Copy><TextInput style={input} value={words} onChangeText={setWords} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Recovery words" placeholder="your recovery words" placeholderTextColor="#6d6273" />
                  <Button bg={C.ink} fg={C.white} title="Connect this phone" disabled={busy} onPress={() => void attempt(async () => link(await unlock(session, vault, words)))} />
                  <Button title="Use another account" disabled={busy} onPress={() => { setSession(null); setVault(null); setWords(""); }} /></>
              ) : (
                <><Fine>Optional. Daily totals are encrypted on this phone before they are uploaded.</Fine>
                  <TextInput style={input} value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" accessibilityLabel="Email" placeholder="Email" placeholderTextColor="#6d6273" />
                  <TextInput style={input} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" accessibilityLabel="Password" placeholder="Password" placeholderTextColor="#6d6273" />
                  <Button bg={C.ink} fg={C.white} title="Sign in" disabled={busy || !email || password.length < 8} onPress={() => void enter(signIn)} />
                  <Button title="Create account" disabled={busy || !email || password.length < 8} onPress={() => void enter(signUp)} /></>
              )}
            </Band>

            <Band bg={C.white} top={26} bottom={18}>
              <Title size={36}>Nudges</Title>
              <View>
                <Row label="Live nudges" note={live ? "Checks every minute while the screen is on" : "Off: no nudges on this phone"}>
                  <Toggle label="Live nudges" on={live} disabled={busy} onChange={(on) => void attempt(async () => { if (on) { const ok = await watch(); setLive(ok); if (!ok) throw new Error("Allow notifications for Mirror in Android settings."); } else { await Native.stopWatch(false); setLive(false); } })} />
                </Row>
                <Row label="Nudge voice" note="How nudges speak to you">
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, maxWidth: 200, justifyContent: "flex-end" }}>{VOICES.map(([v, name]) => <Small key={v} title={name} filled={perms.voice === v} disabled={!live} onPress={() => { Native.setVoice(v); setPerms({ ...perms, voice: v }); }} />)}</View>
                </Row>
                <Row label="Ask about off-screen study" note="In the evening, when study is low and your phone sat unused for long stretches">
                  <Toggle label="Ask about off-screen study" on={evening} onChange={(on) => { Native.setEveningAsk(on); setEvening(on); }} />
                </Row>
                {REPORTS_READY ? <Row label="Weekly report on Sunday" note="Sunday evening, Mirror offers your week as a PDF on WhatsApp">
                  <Toggle label="Weekly report on Sunday" on={weekly} onChange={(on) => { Native.setReportOn(on); setWeekly(on); }} />
                </Row> : null}
                <Row label="Switch alerts" note="A word 25 s after you open a time-waster">
                  <Toggle label="Switch alerts" on={perms.alerts} disabled={!live} onChange={(on) => { Native.setAlerts(on); setPerms({ ...perms, alerts: on }); }} />
                </Row>
                <Row label="Close the app when a break ends" note="Locked for 25 minutes">
                  <Toggle label="Close the app when a break ends" on={perms.lock} onChange={(on) => { Native.setLockOn(on); setPerms({ ...perms, lock: on }); }} />
                </Row>
                <Row label="Nudge card" note={perms.overlay ? "Shows over the app you're in" : "Without it, nudges are notifications"}>
                  {perms.overlay ? <Fine>Allowed</Fine> : <Small filled title="Allow" onPress={() => Native.openOverlaySettings()} />}
                </Row>
                <Row label="Tell lectures apart" note={perms.media ? "Reads the playing YouTube title" : "Optional: needs notification access"}>
                  {perms.media ? <Fine>On</Fine> : <Small title="Turn on" onPress={() => Native.openMediaSettings()} />}
                </Row>
                {Native.sleepSupported() ? <Row label="Use a watch's sleep" note={watchOn ? "From Health Connect, when a watch or ring recorded the night" : "Off: Mirror estimates sleep from your phone"}>
                  <Toggle label="Use a watch's sleep" on={watchOn} disabled={busy} onChange={(on) => void attempt(async () => { if (on && !Native.sleepAllowed() && (await askSleep()) !== "granted") throw new Error("Allow Mirror in Android's Health Connect settings."); await setUseWatch(on); setWatchOn(on); await remeasure(); })} />
                </Row> : null}
                <Row label="Teach Mirror" note="Correct how an app is counted: study, time-waster or neither">
                  <Small title="Open" onPress={() => setTeaching(true)} />
                </Row>
                <Teach open={teaching} onClose={() => { setTeaching(false); void attempt(async () => { await remeasure(); }); }} bottom={inset.bottom} />
                <Row label="Run setup again" note="Walk through the permissions one at a time">
                  <Small title="Run" onPress={() => setSetupDone(false)} />
                </Row>
                <Row label="Show the tour again" note="The six cards on how Mirror works">
                  <Small title="Show" onPress={() => setTouring(true)} />
                </Row>
                <Row label="Try a nudge" note="Shows the card now, marked as a test" last>
                  <Small title="Try" onPress={() => Native.testNudge()} />
                </Row>
              </View>
            </Band>

            <Band bg={C.cobalt} top={26} bottom={30}><Title size={36} color={C.white}>No peeking</Title>
              <Fine color={C.white}>Only daily totals are stored here. The server sees your email, IP address, sync times and how many records you have. Everything else is locked with a key only your six recovery words open.</Fine>
              {REPORTS_READY ? <Fine color={C.white}>The weekly report is the one exception, and only when you ask for it: your phone makes the PDF, the server holds it under a one-time code for at most 30 minutes, and the WhatsApp bot sends it to you and deletes it. WhatsApp's business service (Meta) sees that PDF. It has no app or site names.</Fine> : null}
              <View style={{ gap: 10, marginTop: 6 }}>
                <Small color={C.white} title="Wipe this phone" disabled={busy} onPress={() => confirm("Wipe this phone?", "Deletes Mirror's data here and signs out. Cloud records stay. If usage access stays on, the last few days can be counted again.", () => leave(true))} />
                {account ? <Small color={C.white} title="Delete cloud data and account" disabled={busy} onPress={() => confirm("Delete your account?", "Deletes every record on the server. This cannot be undone.", async () => { await deleteAccount(CONFIG, (await freshAccount(account)).session); await leave(false); })} /> : null}
              </View>
            </Band>
          </>
        ) : null}
      </ScrollView>
      <Tabs tab={tab} onTab={go} bottom={inset.bottom} />
    </View>
  );
}
