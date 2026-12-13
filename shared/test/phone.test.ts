import test from "node:test";
import assert from "node:assert/strict";
import { keepFuller, phonePackets, phoneWindow, trackPhone, validatePacket, dayStart, dayKey } from "../src/index.ts";

const at = (h: number, m = 0) => new Date(2026, 10, 24, h, m).getTime();
test("late Instagram counts as doom; YouTube does not", () => {
  const spans = [{ pkg: "com.instagram.android", start: at(23), end: at(23, 40) }, { pkg: "com.google.android.youtube", start: at(23, 40), end: at(23, 59) }];
  const [p] = phonePackets(trackPhone(spans, at(20), at(24)), at(24));
  assert.ok(validatePacket(p).ok);
  assert.equal(p!.device, "phone");
  assert.equal(p!.screenMin, 59);
  assert.ok(p!.hourlyDoom[23]! > 20 && p!.hourlyDoom[23]! <= 40);
});
test("overlapping and sub-minute spans never exceed real time", () => {
  const spans = Array.from({ length: 60 }, (_, i) => ({ pkg: i % 2 ? "a" : "com.reddit.frontpage", start: at(10) + i * 10000, end: at(10) + i * 10000 + 10000 }));
  const [p] = phonePackets(trackPhone(spans, at(9), at(12)), at(12));
  assert.equal(p!.screenMin, 10);
  assert.equal(p!.switches, 60);
});
test("window starts at 04:00 and old days never shrink", () => {
  assert.equal(new Date(phoneWindow(at(2), 3)).getHours(), 4);
  assert.equal(dayKey(dayStart(at(2))), dayKey(at(2)));
  const [full] = phonePackets(trackPhone([{ pkg: "a", start: at(10), end: at(12) }], at(9), at(13)), at(13));
  const thin = { ...full!, screenMin: 5 };
  assert.equal(keepFuller([full!], [thin], at(34))[0]!.screenMin, full!.screenMin);
});

test("phone apps: study, time-wasters, and YouTube only by the playing title", async () => {
  const { phoneActivity, kindMinutes } = await import("@mirror/shared");
  const k = (pkg: string, title: string | null = null) => { const a = phoneActivity(pkg, title); return `${a.kind}/${a.label}`; };
  assert.equal(k("com.google.android.apps.docs"), "study/Studying: Google Drive");
  assert.equal(k("com.instagram.android"), "waste/Instagram");
  assert.equal(k("com.netflix.mediaclient"), "waste/Netflix");
  assert.equal(k("com.google.android.youtube"), "other/YouTube");
  assert.equal(k("com.google.android.youtube", "Thermodynamics Lecture 3 | JEE"), "study/Learning on YouTube");
  assert.equal(k("com.google.android.youtube", "Best fails 2026"), "waste/YouTube: entertainment");
  assert.equal(k("com.android.chrome"), "other/");
  const m = 60000;
  assert.deepEqual(kindMinutes([{ pkg: "com.adobe.reader", start: 0, end: 30 * m }, { pkg: "com.snapchat.android", start: 30 * m, end: 45 * m }, { pkg: "x", start: 45 * m, end: 50 * m }], 0, 40 * m), { study: 30, waste: 10 });
});

test("your corrections win on the phone", async () => {
  const { phoneActivity } = await import("@mirror/shared");
  assert.equal(phoneActivity("com.instagram.android", null, { "com.instagram.android": "study" }).kind, "study");
  assert.equal(phoneActivity("com.example.notes", null, { "com.example.notes": "waste" }).kind, "waste");
  assert.equal(phoneActivity("com.instagram.android").kind, "waste");
});

test("tagged spans: games, YouTube and apps that depend on how you use them", async () => {
  const { kindMinutes, phoneActivity, trackPhone } = await import("@mirror/shared");
  const yt = "com.google.android.youtube", m = (a: number, b: number, pkg: string) => ({ pkg, start: a * 60000, end: b * 60000 });
  const spans = [m(0, 13, "com.ea.gp.fifamobile#game"), m(13, 20, yt + "#study"), m(20, 25, yt + "#waste"), m(25, 40, "com.whatsapp#waste"), m(40, 42, "com.whatsapp")];
  assert.deepEqual(kindMinutes(spans, 0, 42 * 60000, { "com.whatsapp": "auto" }), { study: 7, waste: 33 });
  assert.equal(phoneActivity("com.chess#game", null, { "com.chess": "study" }).kind, "study", "your rule wins");
  assert.equal(phoneActivity(yt).kind, "other");
  const day = Object.values(trackPhone(spans, 0, 42 * 60000, { "com.whatsapp": "auto" }).days)[0]!;
  assert.deepEqual([day.wasteMin, day.studyMin, day.switches], [33, 7, 3], "a lecture ending isn't an app switch");
});

test("a visit you said was study counts as study, whatever the app usually is", async () => {
  const { kindMinutes } = await import("@mirror/shared");
  const ig = "com.instagram.android", m = (a: number, b: number, pkg: string) => ({ pkg, start: a * 60000, end: b * 60000 });
  assert.deepEqual(kindMinutes([m(0, 10, ig + "#visit"), m(30, 90, ig)], 0, 90 * 60000, { [ig]: "waste" }), { study: 10, waste: 60 });
});
