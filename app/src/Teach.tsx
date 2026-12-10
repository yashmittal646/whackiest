import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { appsToday, saveRule } from "./data";
import { C, Copy, F, Fine, Small, Title } from "./ui";

type App = Awaited<ReturnType<typeof appsToday>>[number];
const NAME: Record<string, string> = { study: "Study", waste: "Time-waster", other: "Neither", auto: "Depends", news: "News" };

/** "Teach Mirror": today's apps, how each is sorted, and buttons to correct it. Corrections stay on this phone. */
export function Teach({ open, onClose, bottom }: { open: boolean; onClose: () => void; bottom: number }) {
  const [apps, setApps] = useState<App[] | null>(null), [busy, setBusy] = useState("");
  const load = () => void appsToday().then(setApps).catch(() => setApps([]));
  useEffect(() => { if (open) load(); }, [open]);
  const set = async (a: App, kind: "study" | "waste" | "other" | "auto" | null) => { setBusy(a.pkg); await saveRule(a.pkg, kind); setBusy(""); load(); };
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(23,16,31,.55)" }} />
      <View style={{ maxHeight: "86%", backgroundColor: C.white, borderTopWidth: 4, borderColor: C.ink, paddingHorizontal: 20, paddingTop: 16, paddingBottom: Math.max(bottom, 48) + 16, gap: 10 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}><Title size={30}>Teach Mirror</Title></View>
          <Small title="Close" onPress={onClose} />
        </View>
        <Fine>Apps you used today. If Mirror has one wrong, tell it what the app is. Your choice stays on this phone and wins from now on. "Depends" counts visits of 10 minutes or more as time-wasting, unless you were studying within 5 minutes of them.</Fine>
        <ScrollView contentContainerStyle={{ gap: 4, paddingBottom: 10 }}>
          {apps === null ? <Copy>Loading…</Copy> : !apps.length ? <Copy>No apps used for a minute or more today yet.</Copy> : apps.map((a) => (
            <View key={a.pkg} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: "rgba(23,16,31,.15)", gap: 8, opacity: busy === a.pkg ? 0.5 : 1 }}>
              <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
                <Text style={{ flex: 1, fontFamily: F.strong, fontSize: 17, color: C.ink }}>{a.name}</Text>
                <Fine>{`${a.min} min · ${NAME[a.kind] ?? a.kind}${a.ruled ? " (yours)" : ""}`}</Fine>
              </View>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {(["study", "waste", "other", "auto"] as const).map((k) => <Small key={k} title={NAME[k]!} filled={a.kind === k} onPress={() => void set(a, k)} />)}
                {a.ruled ? <Small title="Undo" onPress={() => void set(a, null)} /> : null}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}
