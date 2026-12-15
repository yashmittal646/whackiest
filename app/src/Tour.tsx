import { useEffect, useState } from "react";
import { BackHandler, Text, View } from "react-native";
import { tourCards, TOUR_DONE } from "@mirror/shared";
import { Button, C, Copy, F, Title } from "./ui";

/** The first-run tour: six cards after the permissions setup (and again from You). Back = Skip. */
export function Tour({ onDone, inset }: { onDone: () => void; inset: { top: number; bottom: number } }) {
  const cards = tourCards("phone"), [i, setI] = useState(0), last = i === cards.length - 1, c = cards[i]!;
  useEffect(() => { const sub = BackHandler.addEventListener("hardwareBackPress", () => { onDone(); return true; }); return () => sub.remove(); }, [onDone]);
  return (
    <View style={{ flex: 1, backgroundColor: C.ink, paddingTop: inset.top + 24, paddingBottom: inset.bottom + 20, paddingHorizontal: 20, justifyContent: "center" }}>
      <View accessibilityLabel="Mirror tour" style={{ backgroundColor: C.butter, padding: 22, gap: 14, marginRight: 12, marginBottom: 12, boxShadow: `12px 12px 0 ${C.tomato}` }}>
        <Text accessibilityLiveRegion="polite" style={{ fontFamily: F.strong, fontSize: 14, color: C.ink }}>{`${i + 1} of ${cards.length}`}</Text>
        <Title size={36}>{c.title}</Title>
        {i === 1 ? (
          <View importantForAccessibility="no-hide-descendants" style={{ backgroundColor: C.white, padding: 12, gap: 6, boxShadow: `6px 6px 0 ${C.ink}` }}>
            <Text style={{ fontFamily: F.strong, color: C.ink }}>25 minutes on Instagram today</Text>
            {["Close this app", "I'm on a break", "This is study"].map((t) => <Text key={t} style={{ fontFamily: F.strong, color: C.ink, borderWidth: 2, borderColor: C.ink, paddingHorizontal: 10, paddingVertical: 6 }}>{t}</Text>)}
          </View>
        ) : null}
        <Copy>{c.text}</Copy>
        <View style={{ flexDirection: "row", gap: 6 }} importantForAccessibility="no-hide-descendants">{cards.map((_, k) => <View key={k} style={{ width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: C.ink, backgroundColor: k === i ? C.ink : "transparent" }} />)}</View>
        <Button bg={C.ink} fg={C.white} title={last ? TOUR_DONE : "Next"} onPress={() => (last ? onDone() : setI(i + 1))} />
        {!last ? <Button title="Skip" onPress={onDone} /> : null}
      </View>
    </View>
  );
}
