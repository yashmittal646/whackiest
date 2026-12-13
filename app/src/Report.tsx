import { useEffect, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import Storage from "expo-sqlite/kv-store";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  change, clock, dayKey, sleepCost, sleepCostText, dayRows, desk, deviceGap, faceSummary, goalStreak, hourAverages, nudgeStats, phoneUse, restlessness, sleepSummary,
  wasteKinds, week, window, worstBest, type DayRow, type DevicePacket, type Sleep, type SleepNight,
  type PostureNudge, wasted, hourly,
} from "@mirror/shared";
import { C, Copy, Eye, F, Fine, Handoff, Small, Split, Title } from "./ui";
import { postureLog } from "./autolook";

// ---- Small pieces --------------------------------------------------------------------------------------
const hm = (m: number | null | undefined) => (m == null ? "—" : m < 60 ? `${Math.round(m)}m` : `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, "0")}m`);
const pct = (n: number | null | undefined) => (n == null ? "—" : `${n}%`);
const day = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
const at = (t: number | undefined) => (t === undefined ? "?" : new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }));
const KIND_NAMES: Record<string, string> = { shortVideo: "Short videos", social: "Social feeds", video: "Video and streaming", browse: "Shopping, scores, games", news: "News" };

/** A popup sheet over the report, so details don't make the tab longer. */
function Sheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  // The sheet reaches the bottom of the screen, so it keeps clear of Android's navigation bar.
  const bottom = Math.max(useSafeAreaInsets().bottom, 48) + 16;
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(23,16,31,.55)" }} />
      <View style={{ maxHeight: "82%", backgroundColor: C.white, borderTopWidth: 4, borderColor: C.ink, paddingHorizontal: 20, paddingTop: 16, paddingBottom: bottom, gap: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}><Title size={30}>{title}</Title></View>
          <Small title="Close" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** A card on the report: a title, the key numbers, and an optional Details button that opens a sheet. */
function Card({ bg, title, children, details, detailsTitle, fold }: { bg: string; title: string; children: ReactNode; details?: ReactNode; detailsTitle?: string; fold?: string }) {
  const [open, setOpen] = useState(false);
  // Folded: one row in the "More" list; everything else opens in a popup, so the report stays short.
  if (fold !== undefined) return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}: ${fold}. Opens details.`} onPress={() => setOpen(true)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16, borderBottomWidth: 1.5, borderColor: "rgba(23,16,31,.15)", opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1 }}><Text style={{ fontFamily: F.strong, fontSize: 17, color: C.ink }}>{title}</Text><Fine>{fold}</Fine></View>
      <Text style={{ fontFamily: F.strong, fontSize: 22, color: C.ink }}>›</Text>
      <Sheet title={detailsTitle ?? title} open={open} onClose={() => setOpen(false)}>{children}{details}</Sheet>
    </Pressable>
  );
  return (
    <View style={{ backgroundColor: bg, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 26, gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1 }}><Title size={32}>{title}</Title></View>
        {details ? <Small title="Details" onPress={() => setOpen(true)} /> : null}
      </View>
      {children}
      {details ? <Sheet title={detailsTitle ?? title} open={open} onClose={() => setOpen(false)}>{details}</Sheet> : null}
    </View>
  );
}

/** A number with its label, and how it moved since last week (red when it got worse). */
function Tile({ value, label, delta, goodWhenUp = false }: { value: string; label: string; delta?: number | null; goodWhenUp?: boolean }) {
  const worse = delta != null && delta !== 0 && (delta > 0) !== goodWhenUp;
  return (
    <View accessible accessibilityLabel={`${label}: ${value}${delta != null ? `, ${Math.abs(delta)}% ${delta >= 0 ? "more" : "less"} than last week` : ""}`} style={{ width: "50%", paddingVertical: 8, paddingRight: 10 }}>
      <Text style={{ fontFamily: F.tall, fontSize: 40, lineHeight: 42, color: C.ink }}>{value}</Text>
      <Text style={{ fontFamily: F.strong, fontSize: 14, color: C.ink }}>{label}</Text>
      {delta != null ? <Text style={{ fontFamily: F.strong, fontSize: 13, color: worse ? C.danger : "#0b5a28" }}>{`${delta > 0 ? "▲" : delta < 0 ? "▼" : "="} ${Math.abs(delta)}% vs last week`}</Text> : null}
    </View>
  );
}
const Tiles = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{children}</View>;

/** A simple table for the popups: a header row and rows of text, scrolling sideways when wide. */
function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  const cell = (v: string | number, i: number, bold = false) => <Text key={i} style={{ width: i === 0 ? 118 : 80, fontFamily: bold ? F.strong : F.body, fontSize: 14, color: C.ink, paddingVertical: 6 }}>{v}</Text>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator>
      <View>
        <View style={{ flexDirection: "row", borderBottomWidth: 2.5, borderColor: C.ink }}>{head.map((h, i) => cell(h, i, true))}</View>
        {rows.map((r, j) => <View key={j} style={{ flexDirection: "row", borderBottomWidth: 1, borderColor: "rgba(23,16,31,.15)" }}>{r.map((v, i) => cell(v, i))}</View>)}
      </View>
    </ScrollView>
  );
}

/** Horizontal bars for a few named amounts. */
function Bars({ items }: { items: { label: string; value: number; color?: string }[] }) {
  const top = Math.max(1, ...items.map((i) => i.value));
  return (
    <View style={{ gap: 8 }}>
      {items.map((i) => (
        <View key={i.label} accessible accessibilityLabel={`${i.label}: ${hm(i.value)}`} style={{ gap: 3 }}>
          <View style={{ flexDirection: "row" }}><Text style={{ flex: 1, fontFamily: F.strong, fontSize: 14, color: C.ink }}>{i.label}</Text><Text style={{ fontFamily: F.body, fontSize: 14, color: C.ink }}>{hm(i.value)}</Text></View>
          <View style={{ height: 12, backgroundColor: "rgba(23,16,31,.1)" }}><View style={{ height: 12, width: `${(100 * i.value) / top}%`, backgroundColor: i.color ?? C.ink, borderRadius: 0 }} /></View>
        </View>
      ))}
    </View>
  );
}

/** Doom-scrolling per day for the last 14 days, laptop and phone stacked, with your daily limit as a line. */
function Days({ rows, limit }: { rows: DayRow[]; limit: number }) {
  const [pick, setPick] = useState<string | null>(null);
  const H = 150, top = Math.max(limit * 1.2, 30, ...rows.map((r) => wasted(r.all) ?? 0));
  const chosen = rows.find((r) => r.date === pick) ?? rows.at(-1);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 14, height: 14, backgroundColor: C.laptop }} /><Text style={{ fontFamily: F.strong, color: C.ink }}>Laptop</Text></View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><View style={{ width: 14, height: 14, backgroundColor: C.phone }} /><Text style={{ fontFamily: F.strong, color: C.ink }}>Phone</Text></View>
      </View>
      <View style={{ height: H, flexDirection: "row", alignItems: "flex-end", gap: 3, borderBottomWidth: 2.5, borderColor: C.ink }}>
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: (limit / top) * H, borderTopWidth: 2, borderStyle: "dashed", borderColor: C.ink, opacity: 0.6 }} />
        {rows.map((r) => {
          const l = wasted(r.laptop) ?? 0, p = wasted(r.phone) ?? 0;
          return (
            <Pressable key={r.date} accessibilityLabel={`${day(r.date)}: laptop ${l} minutes, phone ${p} minutes`} onPress={() => setPick(r.date)} style={{ flex: 1, height: H, justifyContent: "flex-end", opacity: pick && pick !== r.date ? 0.5 : 1 }}>
              <View style={{ height: (p / top) * H, backgroundColor: C.phone, borderTopLeftRadius: l ? 0 : 3, borderTopRightRadius: l ? 0 : 3 }} />
              <View style={{ height: (l / top) * H, backgroundColor: C.laptop, borderTopLeftRadius: 3, borderTopRightRadius: 3, marginBottom: p ? 0 : 0 }} />
            </Pressable>
          );
        })}
      </View>
      {chosen ? <Fine>{`${day(chosen.date)}: ${hm(wasted(chosen.all))} on time-wasters (laptop ${hm(wasted(chosen.laptop))}, phone ${hm(wasted(chosen.phone))}) of ${hm(chosen.all.screenMin)} on screens. Dashed line: your daily limit. Tap a bar.`}</Fine> : null}
    </View>
  );
}

// ---- The report ----------------------------------------------------------------------------------------
export function DetailedReport({ packets, sleep, sample }: { packets: DevicePacket[]; sleep: Record<string, Sleep>; sample: boolean }) {
  const [limit, setLimit] = useState(60), [goalOpen, setGoalOpen] = useState(false), [tableOpen, setTableOpen] = useState(false), [plog, setPlog] = useState<PostureNudge[]>([]);
  useEffect(() => { void postureLog().then(setPlog); }, [packets.length]);
  useEffect(() => { void Storage.getItemAsync("goal").then((v) => { if (v) setLimit(Number(v)); }); }, []);
  const saveLimit = (m: number) => { const v = Math.max(15, Math.min(300, m)); setLimit(v); void Storage.setItemAsync("goal", String(v)); };

  const rows = dayRows(packets);
  if (!rows.length) return null;
  const end = sample ? rows.at(-1)!.date : dayKey(Date.now());
  const now = window(rows, end, 7), before = window(rows, end, 7, 1), w = week(now), b = week(before), fortnight = window(rows, end, 14);
  // Against last week only when last week has enough days to compare, and per day, since the weeks may not be equally full.
  const vs = (a: number | null, z: number | null) => (b.days < 4 || !w.days ? null : change(a === null ? null : a / w.days, z === null ? null : z / b.days));
  const goal = goalStreak(fortnight, limit), hours = worstBest(hourAverages(now.length ? now : rows)), gap = deviceGap(window(rows, end, 14));
  const kinds = wasteKinds(now), use = phoneUse(now), nudges = nudgeStats(now), face = faceSummary(now);
  const postureNudges = now.reduce((a, r) => a + (r.all.postureNudges ?? 0), 0);
  const deskL = desk(now, "laptop"), deskP = desk(now, "phone"), restL = restlessness(now, "laptop"), restP = restlessness(now, "phone");
  const h2 = (h: number) => `${String(h).padStart(2, "0")}:00–${String((h + 2) % 24).padStart(2, "0")}:00`;

  // Nights: exact times from this phone's own sleep records when there are any; the sample has only lengths.
  const nights: SleepNight[] = sample
    ? rows.filter((r) => r.all.sleepMin !== null).map((r) => ({ date: r.date, min: r.all.sleepMin!, from: "sample" }))
    : Object.entries(sleep).map(([date, s]) => ({ date, min: s.min, start: s.start, end: s.end, from: s.from })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const recent = nights.slice(-7), sl = sleepSummary(recent);
  // What costs you sleep: late time-wasting by hour next to the night that followed, over everything recorded.
  const cost = sleepCost(rows, nights), costSays = cost ? sleepCostText(cost) : [];
  const from: Record<string, string> = { phone: "estimated from your phone", health: "from your watch", you: "typed in by you", sample: "sample" };

  return (
    <>
      {/* 1, 3, 16: the week at a glance, doom share, and your daily limit */}
      <Card bg={C.mint} title="This week" detailsTitle="This week, day by day" details={
        <Table head={["Day", "Screen", "Time-wasters", "Share", "After 23:00"]} rows={[...now].reverse().map((r) => [day(r.date), hm(r.all.screenMin), hm(wasted(r.all)), pct(r.all.screenMin ? Math.round((100 * (wasted(r.all) ?? 0)) / r.all.screenMin) : null), hm(r.all.lateNightMin)])} />}>
        <Tiles>
          <Tile value={hm(w.days ? (w.screenMin ?? 0) / w.days : null)} label={`on screens a day (${hm(w.screenMin)} this week)`} delta={vs(w.screenMin, b.screenMin)} />
          <Tile value={hm(w.days ? (w.doomMin ?? 0) / w.days : null)} label="on time-wasters a day" delta={vs(w.doomMin, b.doomMin)} />
          <Tile value={pct(w.doomShare)} label="of screen time on time-wasters" delta={b.days >= 4 && w.doomShare !== null && b.doomShare !== null ? w.doomShare - b.doomShare : null} />
          <Tile value={hm(w.sleepAvg)} label="sleep a night" delta={b.days >= 4 ? change(w.sleepAvg, b.sleepAvg) : null} goodWhenUp />
        </Tiles>
        <View style={{ borderTopWidth: 2.5, borderColor: C.ink, paddingTop: 10, flexDirection: "row", alignItems: "center", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Copy style={{ fontFamily: F.strong }}>{`Daily limit: ${hm(limit)} on time-wasters`}</Copy>
            <Fine>{goal.streak ? `${goal.streak} day${goal.streak === 1 ? "" : "s"} in a row within it. ${goal.under} of the last ${goal.days} days.` : `${goal.under} of the last ${goal.days} days were within it.`}</Fine>
          </View>
          <Small title="Change" onPress={() => setGoalOpen(true)} />
        </View>
      </Card>
      <Sheet title="Your daily limit" open={goalOpen} onClose={() => setGoalOpen(false)}>
        <Copy>How much time on time-wasters a day is fine for you, across all your devices. The report counts the days you stay within it.</Copy>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Small title="− 15 min" onPress={() => saveLimit(limit - 15)} />
          <Text style={{ fontFamily: F.tall, fontSize: 44, color: C.ink }}>{hm(limit)}</Text>
          <Small title="+ 15 min" onPress={() => saveLimit(limit + 15)} />
        </View>
      </Sheet>

      {/* 2, 9: the last 14 days, and which device takes more, only when the difference is clear */}
      <Card bg={C.white} title="Last 14 days">
        <Days rows={fortnight} limit={limit} />
        {gap ? <Copy style={{ fontFamily: F.strong }}>{`Your ${gap.more} takes about ${gap.perDay} more minutes of doom-scrolling a day than your ${gap.more === "phone" ? "laptop" : "phone"}${Number.isFinite(gap.ratio) ? ` (${gap.ratio}×)` : ""}, over ${gap.days} days with both.`}</Copy> : null}
      </Card>

      {/* 4: worst and calmest hours */}
      {hours ? (
        <Card bg={C.butter} title="Your hours">
          <Copy>{`Most doom-scrolling: ${h2(hours.worst)}, about ${hours.worstMin} min on an average day.`}</Copy>
          <Copy>{`Calmest: ${h2(hours.best)}${hours.bestMin ? `, about ${hours.bestMin} min` : ", almost none"}.`}</Copy>
          <Fine>Averages over this week, all devices. Calmest is looked for between 08:00 and 23:00.</Fine>
        </Card>
      ) : null}

      {/* 5, 6: nights, with exact times */}
      <Card bg={C.pink} title="Nights" detailsTitle="Every night" details={
        <>
          {sl ? <>
          <Copy>{`Shortest: ${hm(sl.shortest.min)} (${day(sl.shortest.date)}${sl.shortest.start !== undefined ? `, ${at(sl.shortest.start)} to ${at(sl.shortest.end)}` : ""}). Longest: ${hm(sl.longest.min)} (${day(sl.longest.date)}${sl.longest.start !== undefined ? `, ${at(sl.longest.start)} to ${at(sl.longest.end)}` : ""}).`}</Copy>
          {sl.bedtimeSpread !== null ? <Fine>{`Your bedtime moves by about ${sl.bedtimeSpread} minutes from night to night. Under 30 is steady.`}</Fine> : null}
          </> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14 }}>
            {[...recent].reverse().map((n) => { const awake = Math.max(0, Math.min(1, (480 - n.min) / 180)); return <View key={n.date} style={{ alignItems: "center", gap: 4 }}><Eye live={false} size={64} lidColor="#f0699f" lid={1 - awake} wire={Math.max(0, (awake - 0.45) * 1.8)} /><Fine>{day(n.date)}</Fine></View>; })}
          </ScrollView>
          {[...nights].reverse().map((n) => (
            <View key={n.date} style={{ borderBottomWidth: 1, borderColor: "rgba(23,16,31,.15)", paddingVertical: 6 }}>
              <Copy style={{ fontFamily: F.strong }}>{`Night of ${day(n.date)}: ${hm(n.min)}`}</Copy>
              <Fine>{`${n.start !== undefined ? `Asleep ${at(n.start)}, awake ${at(n.end)}. ` : ""}${from[n.from] ?? n.from}`}</Fine>
            </View>
          ))}
        </>}>
        {sl ? (
          <>
            <Tiles>
              <Tile value={hm(sl.avg)} label="sleep a night" />
              <Tile value={sl.avgBed ? `${sl.avgBed}` : "—"} label={sl.avgWake ? `asleep on average, up ${sl.avgWake}` : "asleep on average"} />
            </Tiles>
          </>
        ) : <Copy>No nights measured yet.</Copy>}
        {costSays.length ? <View style={{ gap: 6, marginTop: 4 }}>
          <Copy style={{ fontFamily: F.strong }}>What costs you sleep</Copy>
          {costSays.map((t) => <Copy key={t}>{t}</Copy>)}
        </View> : cost ? <Fine>{`What costs you sleep: ${cost.nights.length} nights so far. Mirror compares once it has 3 nights with late time-wasting and 3 without.`}</Fine> : null}
        <Fine>{`${hm(w.lateMin)} on screens after 23:00 this week${use.days ? `; phone used past midnight on ${use.pastMidnight} of ${use.days} nights` : ""}.`}</Fine>
      </Card>

      {/* More: one row each; the full sections open as popups */}
      <View style={{ backgroundColor: C.white, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 10 }}>
        <Title size={32}>More</Title>
      {/* 12, 13: study against time-waste, and the kinds of time-waste */}
      {w.studyMin !== null || w.wasteMin !== null ? (
        <Card bg={C.blush} title="Study vs time-waste" fold={`${hm(w.studyMin)} studying, ${hm(w.wasteMin)} on time-wasters this week`} detailsTitle="Study vs time-waste" details={
          <Table head={["Day", "Study", "Time-waste", "Laptop study", "Phone study"]} rows={[...now].reverse().map((r) => [day(r.date), hm(r.all.studyMin), hm(r.all.wasteMin), hm(r.laptop?.studyMin), hm(r.phone?.studyMin)])} />}>
          <Split study={Math.round(w.studyMin ?? 0)} waste={Math.round(w.wasteMin ?? 0)} />
          <Fine>{`This week: ${hm(w.studyMin)} studying, ${hm(w.wasteMin)} on time-wasters, as Mirror sorted them.`}</Fine>
          {kinds ? <Bars items={Object.entries(kinds).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: KIND_NAMES[k] ?? k, value: v }))} /> : null}
        </Card>
      ) : null}

      {/* 14, 15: the phone, and whether nudges helped */}
      {use.days || nudges ? (
        <Card bg={C.white} title="Phone and nudges" fold={`${use.pickups ?? "—"} pickups a day${nudges?.shown ? `, ${nudges.worked} of ${nudges.shown} nudges sent you back to study` : ""}`} detailsTitle="Phone and nudges" details={
          <Table head={["Day", "Pickups", "First use", "Last use", "Nudges", "Worked"]} rows={[...now].reverse().map((r) => [day(r.date), r.phone?.pickups ?? "—", r.phone?.firstUse != null ? clock(r.phone.firstUse) : "—", r.phone?.lastUse != null ? clock(r.phone.lastUse) : "—", r.all.nudges ?? "—", r.all.nudgeBack ?? "—"])} />}>
          {use.days ? (
            <Tiles>
              <Tile value={String(use.pickups ?? "—")} label="pickups a day" />
              <Tile value={use.first !== null && use.last !== null ? `${clock(use.first)}` : "—"} label={use.last !== null ? `first use on average, last ${clock(use.last)}` : "first use on average"} />
            </Tiles>
          ) : null}
          {nudges ? <Copy>{nudges.shown ? `${nudges.shown} scrolling nudge${nudges.shown === 1 ? "" : "s"} this week. ${nudges.worked} sent you back to studying within 3 minutes (${Math.round((100 * nudges.worked) / nudges.shown)}%).` : "No scrolling nudges this week."}</Copy> : null}
        </Card>
      ) : null}

      {/* 7, 8: posture at the desk and on the phone, and restlessness */}
      {deskL || deskP || restL !== null || restP !== null || postureNudges ? (
        <Card bg={C.butter} title="Posture and focus" fold={`${postureNudges} posture nudge${postureNudges === 1 ? "" : "s"} this week${deskL?.slouchPct != null ? `, slouching ${deskL.slouchPct}% at the laptop` : ""}`} detailsTitle="Posture and focus" details={<>
          <Table head={["Day", "Posture nudges", "Laptop desk", "Laptop slouch", "Breaks", "Phone slouch", "Blinks/min"]} rows={[...now].reverse().map((r) => [day(r.date), r.all.postureNudges ?? "—", hm(r.laptop?.presenceMin), r.laptop?.presenceMin ? pct(Math.round((100 * (r.laptop.slouchMin ?? 0)) / r.laptop.presenceMin)) : "—", r.laptop?.breaks ?? "—", r.phone?.presenceMin ? pct(Math.round((100 * (r.phone.slouchMin ?? 0)) / r.phone.presenceMin)) : "—", r.all.blinkPerMin ?? "—"])} />
          <Copy style={{ fontFamily: F.strong, marginTop: 8 }}>Recent posture nudges on this phone</Copy>
          {plog.length ? [...plog].reverse().slice(0, 15).map((x) => (
            <View key={x.at} style={{ borderBottomWidth: 1, borderColor: "rgba(23,16,31,.15)", paddingVertical: 6 }}>
              <Copy style={{ fontFamily: F.strong }}>{`${day(new Date(x.at - 4 * 3600000).toISOString().slice(0, 10))}, ${at(x.at)}: ${x.why.join(", ") || "slouching"}`}</Copy>
              <Fine>{`Confirmed by ${x.checks} checks over ${Math.round(x.overSec / 6) / 10} min, ${x.sure}% sure.`}</Fine>
            </View>
          )) : <Fine>None yet. A nudge needs slouching confirmed 3 times within 3 minutes, each check at least 80% sure.</Fine>}
          <Fine>Details stay on the device that gave the nudge; the laptop's are on its Posture page. Only the daily count syncs.</Fine>
        </>}>
          <Tiles>
            <Tile value={String(postureNudges)} label="posture nudges this week, laptop and phone" />
            {deskL ? <Tile value={pct(deskL.slouchPct)} label={`slouching at the laptop (${hm(deskL.minutes)} seen)`} /> : null}
            {deskP ? <Tile value={pct(deskP.slouchPct)} label={`slouching on the phone (${hm(deskP.minutes)} seen)`} /> : null}
            {deskL?.breaks != null ? <Tile value={String(deskL.breaks)} label="breaks from the desk" /> : null}
            {deskL?.blinks != null || deskP?.blinks != null ? <Tile value={String(deskL?.blinks ?? deskP?.blinks)} label="blinks a minute (15–20 is usual)" /> : null}
          </Tiles>
          {restL !== null || restP !== null ? <Fine>{`Switching: ${restL !== null ? `${restL} tab or app switches an hour on the laptop` : ""}${restL !== null && restP !== null ? ", " : ""}${restP !== null ? `${restP} app switches an hour on the phone` : ""}. More switching usually means more scattered attention.`}</Fine> : null}
        </Card>
      ) : null}

      {/* 17: eyes and face, phone and laptop together */}
      {face ? (
        <Card bg={C.mint} title="Eyes and face" fold={`${face?.checks ?? 0} checks this week, phone and laptop`} detailsTitle="Eyes and face" details={
          <Table head={["Device", "Checks", "Drowsy", "Restless", "Focus", "Smiling", "Frowning"]} rows={(["laptop", "phone"] as const).map((d) => { const f = faceSummary(now, d); return [d === "laptop" ? "Laptop" : "Phone", f?.checks ?? "—", pct(f?.drowsyPct), pct(f?.restlessPct), pct(f?.focus), pct(f?.smilingPct), pct(f?.frowningPct)]; })} />}>
          <Tiles>
            <Tile value={pct(face.focus)} label="facing the screen" />
            <Tile value={pct(face.drowsyPct)} label="of checks looked drowsy" />
            <Tile value={pct(face.restlessPct)} label="of checks restless" />
            {face.smilingPct !== null ? <Tile value={pct(face.smilingPct)} label={`smiling${face.frowningPct !== null ? `, ${face.frowningPct}% frowning` : ""}`} /> : null}
          </Tiles>
          <Fine>{`${face.checks} checks this week, phone and laptop together. Expressions are what the face showed, not how you felt. Not medical advice.`}</Fine>
        </Card>
      ) : null}

      {/* 11: every number for every day, in a popup */}
        <Card bg={C.white} title="Hour by hour" fold="When the doom-scrolling happens, laptop and phone" detailsTitle="Hour by hour">
          <Fine>Average doom-scrolling minutes per hour. Tap a bar.</Fine>
          <Handoff on="report" laptop={hourly(packets, "laptop", null)} phone={hourly(packets, "phone", null)} />
        </Card>
        <Pressable accessibilityRole="button" onPress={() => setTableOpen(true)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", paddingVertical: 16, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ flex: 1 }}><Text style={{ fontFamily: F.strong, fontSize: 17, color: C.ink }}>Every day, every number</Text><Fine>The full table, all devices</Fine></View>
          <Text style={{ fontFamily: F.strong, fontSize: 22, color: C.ink }}>›</Text>
        </Pressable>
      </View>
      <Sheet title="Every day" open={tableOpen} onClose={() => setTableOpen(false)}>
        <Table head={["Day", "Screen", "Doom", "After 23", "Study", "Waste", "Sleep", "Pickups", "Nudges", "Switches"]}
          rows={[...rows].reverse().map((r) => [day(r.date), hm(r.all.screenMin), hm(r.all.doomMin), hm(r.all.lateNightMin), hm(r.all.studyMin), hm(r.all.wasteMin), hm(r.all.sleepMin), r.phone?.pickups ?? "—", r.all.nudges ?? "—", r.all.switches])} />
        <Fine>All devices together. "—" means not measured that day, which is different from zero.</Fine>
      </Sheet>
    </>
  );
}
