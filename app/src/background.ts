import { AppRegistry } from "react-native";
import Storage from "expo-sqlite/kv-store";
import { loadAccount, measure, sync } from "./data";
import { judgeLook } from "./autolook";
import { Native } from "./native";

/**
 * Background sync. The phone's watcher (WatchService.kt) starts this every 15 minutes while the phone is in use,
 * and when the screen goes off, so you never have to open Mirror or press Sync. It recounts the days from
 * Android's usage log and uploads the ones that changed, encrypted, exactly like opening the app does.
 */
AppRegistry.registerHeadlessTask("MirrorSync", () => async () => {
  const a = await loadAccount();
  if (!a) return;
  try {
    const { days } = await measure();
    await sync(a, days);
    await Storage.setItemAsync("lastAutoSync", String(Date.now()));
    console.log(`Mirror auto sync done: ${days.length} day(s) checked`);
  } catch (e) {
    // Offline or signed out elsewhere: the next try comes on the watcher's own schedule.
    console.warn("Mirror background sync failed", e);
  }
});

/** An automatic camera check from the phone's watcher, judged with the same code as the manual checks. */
AppRegistry.registerHeadlessTask("MirrorLook", () => async () => {
  const json = Native.takeLook();
  if (!json) return;
  try { await judgeLook(JSON.parse(json)); } catch (e) { console.warn("Mirror camera check failed", e); }
});
