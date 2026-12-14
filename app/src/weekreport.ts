import { printToFileAsync } from "expo-print";
import Storage from "expo-sqlite/kv-store";
import { Linking } from "react-native";
import { dayRows, fromB64, reportHtml, reportWeek, uploadReport, weeklyModel, type Challenge, type DevicePacket, type SleepNight, type Sleep } from "@mirror/shared";
import FONTS from "../assets/report-fonts.gen.json";
import config from "./config.gen.json";
import { CONFIG, freshAccount, type Account } from "./data";
import { Native } from "./native";

const BOT = (config as { bot?: string }).bot ?? "";
const WAIT_MS = 10 * 60_000;
/** Paused 2026-12-14 (Meta locked the bot's account): with no bot number in mirror.config.json the report is hidden everywhere. */
export const REPORTS_READY = BOT !== "";

/**
 * The weekly report: built on this phone from every device's days (packets) and this phone's exact sleep times, printed
 * to a PDF, uploaded under a one-time code (shared/src/cloud.ts). Mirror's server only holds the finished PDF for the bot.
 */
export async function makeReport(a: Account | null, packets: DevicePacket[], sleep: Record<string, Sleep>, limit: number): Promise<{ code: string } | { error: string }> {
  if (!BOT) return { error: "Reports on WhatsApp aren't set up yet." };
  if (!a) return { error: "Sign in to get your report on WhatsApp." };
  if (Date.now() - Number((await Storage.getItemAsync("lastReportAt")) ?? 0) < WAIT_MS) return { error: "You made one a moment ago. Check WhatsApp, or try again in a few minutes." };
  const nights: SleepNight[] = Object.entries(sleep).map(([date, s]) => ({ date, min: s.min, start: s.start, end: s.end, from: s.from }));
  // Challenges by the week they're for, so a second report in a week still checks last week's.
  const saved = await Storage.getItemAsync("challenges"), challenges = saved ? (JSON.parse(saved) as Record<string, Challenge>) : {};
  let stats: Record<string, [number, number]> = {};
  try { stats = JSON.parse(Native.lineStats()) as typeof stats; } catch { /* none yet */ }
  const model = weeklyModel(dayRows(packets.filter((p) => !p.demo)), nights, Date.now(), { lastChallenge: challenges[reportWeek(Date.now()).from] ?? null, stats, limit });
  const file = await printToFileAsync({ html: reportHtml(model, FONTS), base64: true, width: 595, height: 842 });
  try {
    const code = await uploadReport(CONFIG, await freshAccount(a), fromB64(file.base64!));
    await Storage.setItemAsync("lastReportAt", String(Date.now()));
    // The first challenge shown for a week stands; keep the last 8.
    if (!challenges[model.next.week]) await Storage.setItemAsync("challenges", JSON.stringify(Object.fromEntries(Object.entries({ ...challenges, [model.next.week]: model.next }).sort().slice(-8))));
    Native.markReportMade();
    return { code };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't send the report." };
  } finally { Native.forgetCacheFile(file.uri); }
}

/** Opens WhatsApp with the code typed out to the bot; the user presses send. */
export const openBot = (code: string) => Linking.openURL(`https://wa.me/${BOT}?text=${encodeURIComponent(`My Mirror report: ${code}`)}`);
