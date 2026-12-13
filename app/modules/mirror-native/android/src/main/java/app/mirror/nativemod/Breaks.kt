package app.mirror.nativemod

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** The phone's copy of shared/src/breaks.ts: "I'm on a break", on any of your devices. Times only, kept 4 days. */
object Breaks {
  private const val DAY_MS = 120 * 60_000L
  private const val KEEP_MS = 4 * 86_400_000L

  fun parse(a: JSONArray?): List<Pair<Long, Long>> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONArray(it) }
    .map { Pair(it.optLong(0), it.optLong(1)) }.filter { it.first > 0 && it.second - it.first in 0..3_600_000L }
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
    val ms = minOf(min, 120, left(c)) * 60_000L
    if (on(c) || ms <= 0) return
    save(c, all(c) + Pair(now, now + ms))
    prefs(c).edit().putLong("breakEnd", now + ms).apply()
  }
  @Synchronized fun end(c: Context) {
    val now = System.currentTimeMillis()
    save(c, all(c).map { if (it.first <= now && now < it.second) Pair(it.first, now) else it })
    prefs(c).edit().remove("breakEnd").apply()
  }
  /** From your other devices' live notes. */
  @Synchronized fun learn(c: Context, notes: List<JSONObject>) {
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
}
