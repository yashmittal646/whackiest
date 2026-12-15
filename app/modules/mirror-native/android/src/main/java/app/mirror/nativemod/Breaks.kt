package app.mirror.nativemod

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** The phone's copy of shared/src/breaks.ts: "I'm on a break", on any of your devices. Times only, kept 4 days. */
object Breaks {
  private const val DAY_MS = 120 * 60_000L
  private const val KEEP_MS = 4 * 86_400_000L
  private const val AWAY_MS = 2 * 60_000L
  private const val NOTE_LATE_MS = 3 * 60_000L

  fun parse(a: JSONArray?): List<Pair<Long, Long>> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONArray(it) }
    .map { Pair(it.optLong(0), it.optLong(1)) }.filter { it.first > 0 && it.second - it.first in 0..DAY_MS }
  /** One ended early on any device is ended on all. */
  fun merge(mine: List<Pair<Long, Long>>, theirs: List<Pair<Long, Long>>, now: Long): List<Pair<Long, Long>> =
    (mine + theirs).filter { it.second > now - KEEP_MS }.groupBy { it.first }.map { (a, l) -> Pair(a, l.minOf { it.second }) }.sortedBy { it.first }.takeLast(30)
  /** Time on a break is tagged "#break", so it doesn't count as wasted. Study videos stay study. */
  fun tag(spans: List<Span>, breaks: List<Pair<Long, Long>>): List<Span> = spans.flatMap { s ->
    if (s.pkg.endsWith("#study") || s.pkg.endsWith("#visit")) return@flatMap listOf(s)
    val out = mutableListOf<Span>()
    var at = s.start
    for ((a, b) in breaks.sortedBy { it.first }) {
      if (b <= at || a >= s.end) continue
      if (a > at) { out.add(Span(s.pkg, at, a)); at = a }
      val to = minOf(b, s.end)
      out.add(Span("${s.pkg.substringBefore('#')}#break", at, to)); at = to
    }
    if (at < s.end) out.add(Span(s.pkg, at, s.end))
    out
  }

  private fun prefs(c: Context) = WatchService.prefs(c)
  fun json(c: Context) = JSONArray(prefs(c).getString("breaks", "[]"))
  fun all(c: Context) = parse(json(c))
  private fun save(c: Context, l: List<Pair<Long, Long>>) = prefs(c).edit().putString("breaks", JSONArray(l.map { JSONArray(listOf(it.first, it.second)) }).toString()).apply()
  /** When the current break ends, or 0. */
  fun until(c: Context): Long { val now = System.currentTimeMillis(); return all(c).filter { it.first <= now && now < it.second }.maxOfOrNull { it.second } ?: 0L }
  fun on(c: Context) = until(c) > 0
  /** Minutes of break left today. */
  fun left(c: Context): Int {
    val today = WatchService.dayKey(System.currentTimeMillis())
    return maxOf(0L, (DAY_MS - all(c).filter { WatchService.dayKey(it.first) == today }.sumOf { it.second - it.first }) / 60_000).toInt()
  }
  @Synchronized fun start(c: Context, min: Int) {
    val now = System.currentTimeMillis()
    val ms = minOf(min, 120) * 60_000L // the day's 2 hours is a guide, not a wall (breaks.ts startBreak)
    if (on(c) || ms <= 0) return
    save(c, all(c) + Pair(now, now + ms))
    prefs(c).edit().putLong("breakEnd", now + ms).apply()
  }
  @Synchronized fun end(c: Context) {
    val now = System.currentTimeMillis()
    save(c, all(c).map { if (it.first <= now && now < it.second) Pair(it.first, now) else it })
    prefs(c).edit().remove("breakEnd").apply()
  }
  /** breakAway in breaks.ts: the break on now ends once no device has had a time-waster in front for 2 minutes. */
  fun away(breaks: List<Pair<Long, Long>>, mine: Long, theirs: Long, now: Long): Boolean {
    val on = breaks.firstOrNull { it.first <= now && now < it.second } ?: return false
    return now - maxOf(on.first, mine, if (theirs > 0) theirs + NOTE_LATE_MS else 0) >= AWAY_MS
  }
  /** While the screen is on (`waste` null when it's off): ends the break once you've left time-wasters everywhere. */
  @Synchronized fun idle(c: Context, waste: Boolean?) {
    if (waste == null) return
    val now = System.currentTimeMillis()
    if (away(all(c), prefs(c).getLong("wasteAt", 0), prefs(c).getLong("othersWasteAt", 0), now)) end(c)
    if (waste) prefs(c).edit().putLong("wasteAt", now).apply()
  }
  /** From your other devices' live notes. */
  @Synchronized fun learn(c: Context, notes: List<JSONObject>) {
    notes.maxOfOrNull { it.optLong("wasteAt", 0) }?.let { prefs(c).edit().putLong("othersWasteAt", it).apply() }
    val theirs = notes.flatMap { parse(it.optJSONArray("breaks")) }
    if (theirs.isNotEmpty()) save(c, merge(all(c), theirs, System.currentTimeMillis()))
  }
  /** Once, when a break started here has just run out: not if it was ended early on another device. */
  fun justEnded(c: Context): Boolean {
    val end = prefs(c).getLong("breakEnd", 0)
    val now = System.currentTimeMillis()
    if (end == 0L || now < end) return false
    prefs(c).edit().remove("breakEnd").apply()
    return now - end < 2 * 60_000 && all(c).any { it.second == end }
  }

  /** A film starts a break at once: a whole hour, even past the day's 2 hours (breakNow). */
  @Suppress("UNUSED_PARAMETER") fun now(c: Context): Int = 60

  // The lock after a break runs out: one app, 25 minutes, kept only here (shared/src/breaks.ts lockFor).
  const val LOCK_MS = 25 * 60_000L
  fun lockOn(c: Context): Boolean = prefs(c).getBoolean("lockAfterBreak", true)
  fun lock(c: Context, pkg: String) { prefs(c).edit().putString("lockPkg", pkg).putLong("lockUntil", System.currentTimeMillis() + LOCK_MS).apply() }
  /** When `pkg`'s lock ends, or 0 if it isn't locked now. */
  fun lockedPkg(c: Context, pkg: String): Long {
    val p = prefs(c)
    // Nothing is kept past the 25 minutes.
    if (p.contains("lockPkg") && System.currentTimeMillis() >= p.getLong("lockUntil", 0)) p.edit().remove("lockPkg").remove("lockUntil").apply()
    return if (lockOn(c)) lockedAt(p.getString("lockPkg", null), p.getLong("lockUntil", 0), pkg, System.currentTimeMillis()) else 0L
  }
  fun lockedAt(lockPkg: String?, until: Long, pkg: String, now: Long): Long = if (lockPkg == pkg && now < until) until else 0L
  private fun hhmm(t: Long) = java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(java.util.Date(t))
  /** (title, text), the same words as lockText / lockedText in breaks.ts. */
  fun lockText(name: String, until: Long) = Pair("Break's over", "$name is closed until ${hhmm(until)}. Time-wasters count again from now.")
  fun lockedText(name: String, until: Long) = Pair("Still locked", "$name opens again at ${hhmm(until)}.")
}
