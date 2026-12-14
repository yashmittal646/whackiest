package app.mirror.nativemod

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject

/**
 * Studying off-screen: the phone's copy of shared/src/offstudy.ts (checked by shared/offstudy-vectors.json), and the
 * phone's part. One session on all your devices; each device records only its own pauses (a time-waster in front,
 * another app for 2+ minutes, study on screen), and the device that started it credits the minutes once it ends.
 */
object OffStudy {
  const val OTHER = 120_000L; const val LONG = 1_200_000L; const val FIRST = 5_400_000L; const val EVERY = 3_600_000L
  const val ANSWER = 600_000L; const val CREDIT = 600_000L; const val STALE = 600_000L; const val MAX_GAPS = 40

  data class Gap(val from: Long, val to: Long?, val why: String)
  data class Session(val since: Long, val by: String, val auto: Boolean = false, val endedAt: Long? = null, val okAt: Long? = null)
  data class Note(val d: String, val s: Session, val gaps: List<Gap>, val at: Long)
  data class State(val s: Session, val running: Boolean, val paused: String?, val endAt: Long?, val why: String?, val min: Int, val askAt: Long?)

  fun merge(a: Session?, b: Session?): Session? {
    if (a == null || b == null) return a ?: b
    if (a.since != b.since) return if (a.since > b.since) a else b
    val ended = listOfNotNull(a.endedAt, b.endedAt).minOrNull()
    val ok = listOfNotNull(a.okAt, b.okAt).maxOrNull()
    return Session(a.since, a.by, a.auto || b.auto, ended, ok)
  }

  private fun dayEnd(t: Long): Long = java.util.Calendar.getInstance().apply {
    timeInMillis = t; if (get(java.util.Calendar.HOUR_OF_DAY) < 4) add(java.util.Calendar.DATE, -1)
    set(java.util.Calendar.HOUR_OF_DAY, 4); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
    add(java.util.Calendar.DATE, 1)
  }.timeInMillis

  private class Span(val from: Long, val to: Long, val why: String, val open: Boolean)
  private class Run(var from: Long, var to: Long)

  fun state(notes: List<Note>, breaks: List<Pair<Long, Long>>, now: Long): State? {
    val s = notes.fold(null as Session?) { a, n -> merge(a, n.s) } ?: return null
    val mine = notes.filter { it.s.since == s.since }
    val spans = mutableListOf<Span>()
    for (n in mine) for (g in n.gaps) {
      val end = g.to ?: if (now - n.at > STALE) n.at + STALE else now
      if (end > g.from) spans.add(Span(g.from, end, g.why, g.to == null && end == now))
    }
    for ((from, to) in breaks) if (to > s.since && from < now) spans.add(Span(from, minOf(to, now), "break", from <= now && now < to))
    spans.sortBy { it.from }
    fun mergeRuns(list: List<Span>): List<Run> {
      val out = mutableListOf<Run>()
      for (g in list) {
        val from = maxOf(g.from, s.since)
        if (g.to <= from) continue
        val last = out.lastOrNull()
        if (last != null && from <= last.to) last.to = maxOf(last.to, g.to) else out.add(Run(from, g.to))
      }
      return out
    }
    val merged = mergeRuns(spans)
    val long = mergeRuns(spans.filter { it.why != "break" && it.why != "measured" }).firstOrNull { it.to - it.from >= LONG }
    val ends = mutableListOf(Pair(dayEnd(s.since), "day"))
    if (s.endedAt != null) ends.add(Pair(maxOf(s.since, s.endedAt), "stopped"))
    if (long != null) ends.add(Pair(long.from, "paused"))
    var askAt: Long? = null
    if (s.auto) {
      mine.flatMap { it.gaps }.filter { it.why == "away" }.minByOrNull { it.from }?.let { ends.add(Pair(maxOf(s.since, it.from), "camera")) }
      val last = (listOf(s.since) + mine.filter { it.d == s.by }.map { it.at }).max()
      if (now - last > STALE) ends.add(Pair(last, "camera"))
    } else {
      askAt = if (s.okAt != null && s.okAt > s.since) s.okAt + EVERY else s.since + FIRST
      if (now >= askAt + ANSWER) ends.add(Pair(askAt, "unanswered"))
    }
    val first = ends.filter { it.first <= now }.minByOrNull { it.first }
    val until = first?.first ?: now
    var ms = maxOf(0L, until - s.since)
    for (m in merged) ms -= maxOf(0L, minOf(m.to, until) - maxOf(m.from, s.since))
    val running = first == null
    val cover = if (running) spans.filter { it.open || (it.from <= now && now < it.to) } else emptyList()
    val paused = listOf("waste", "other", "measured", "away", "break").firstOrNull { w -> cover.any { it.why == w } }
    return State(s, running, paused, first?.first, first?.second, (maxOf(0L, ms) / 60_000).toInt(), if (running) askAt else null)
  }

  private fun addGap(g: List<Gap>, from: Long, why: String) = if (g.any { it.to == null && it.why == why }) g else (g + Gap(from, null, why)).takeLast(MAX_GAPS)
  private fun closeGap(g: List<Gap>, at: Long, why: String) = g.map { if (it.to == null && it.why == why) it.copy(to = maxOf(it.from, at)) else it }
  fun closeAll(g: List<Gap>, at: Long) = g.map { if (it.to == null) it.copy(to = maxOf(it.from, at)) else it }
  /** Like offTrack: a time-waster pauses at once, study on screen is measured study, anything else pauses after 2 minutes. */
  fun track(gaps: List<Gap>, kind: String?, now: Long, otherSince: Long): List<Gap> {
    var g = gaps
    for ((k, why) in listOf("waste" to "waste", "study" to "measured", "other" to "other")) if (kind != k) g = closeGap(g, now, why)
    if (kind == "waste") g = addGap(g, now, "waste")
    if (kind == "study") g = addGap(g, now, "measured")
    if (kind == "other" && now - otherSince >= OTHER) g = addGap(g, otherSince, "other")
    return g
  }

  // ---- JSON, the same shape as the live notes' offStudy -------------------------------------------
  private fun JSONObject.long(k: String): Long? = if (has(k) && !isNull(k)) getLong(k) else null
  fun session(j: JSONObject?): Session? = j?.takeIf { it.has("since") && it.has("by") }?.let { Session(it.getLong("since"), it.getString("by"), it.optBoolean("auto"), it.long("endedAt"), it.long("okAt")) }
  fun json(s: Session): JSONObject = JSONObject().put("since", s.since).put("by", s.by).apply { if (s.auto) put("auto", true); s.endedAt?.let { put("endedAt", it) }; s.okAt?.let { put("okAt", it) } }
  fun gaps(a: JSONArray?): List<Gap> = if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONArray(it) }.filter { it.length() == 3 && it.optString(2) in setOf("waste", "other", "measured", "away") }
    .map { Gap(it.getLong(0), if (it.isNull(1)) null else it.getLong(1), it.getString(2)) }
  fun gapsJson(g: List<Gap>) = JSONArray(g.map { JSONArray().put(it.from).put(it.to ?: JSONObject.NULL).put(it.why) })
  fun note(j: JSONObject?): Note? {
    val s = session(j?.optJSONObject("s")) ?: return null
    val d = j!!.optString("d").takeIf { it in setOf("browser", "desktop", "phone") } ?: return null
    return Note(d, s, gaps(j.optJSONArray("gaps")), j.optLong("at"))
  }
  fun noteJson(n: Note): JSONObject = JSONObject().put("d", n.d).put("s", json(n.s)).put("gaps", gapsJson(n.gaps)).put("at", n.at)

  // ---- The phone's part ------------------------------------------------------------------------
  private fun prefs(c: Context) = WatchService.prefs(c)
  private fun saved(c: Context) = JSONObject(prefs(c).getString("off", "{}")!!)
  private fun save(c: Context, j: JSONObject) = prefs(c).edit().putString("off", j.toString()).apply()
  /** This phone's note, plus what the others last said (kept from the last read). */
  fun notes(c: Context, now: Long = System.currentTimeMillis()): List<Note> {
    val j = saved(c)
    val mine = session(j.optJSONObject("s"))?.let { Note("phone", it, gaps(j.optJSONArray("gaps")), now) }
    val others = j.optJSONArray("others")?.let { a -> (0 until a.length()).mapNotNull { note(a.optJSONObject(it)) } } ?: emptyList()
    return listOfNotNull(mine) + others
  }
  fun now(c: Context): State? = state(notes(c), Breaks.all(c), System.currentTimeMillis())
  /** For the live note: null once the session ended over an hour ago. */
  fun liveJson(c: Context): JSONObject? {
    val now = System.currentTimeMillis()
    val n = notes(c, now).firstOrNull { it.d == "phone" } ?: return null
    return if (now - (n.s.endedAt ?: now) < 3_600_000) noteJson(n) else null
  }
  @Synchronized fun start(c: Context) {
    save(c, saved(c).put("s", json(Session(System.currentTimeMillis(), "phone"))).put("gaps", JSONArray()).put("other", 0).put("asked", 0))
  }
  @Synchronized fun stop(c: Context, at: Long = System.currentTimeMillis()) {
    val j = saved(c)
    val s = session(j.optJSONObject("s")) ?: return
    save(c, j.put("s", json(s.copy(endedAt = at))).put("gaps", gapsJson(closeAll(gaps(j.optJSONArray("gaps")), at))))
  }
  @Synchronized fun ok(c: Context) {
    val j = saved(c)
    session(j.optJSONObject("s"))?.let { save(c, j.put("s", json(it.copy(okAt = System.currentTimeMillis())))) }
  }
  /** From your other devices' live notes: their pauses, and the newest session. */
  @Synchronized fun learn(c: Context, live: List<JSONObject>) {
    val theirs = live.filter { it.optString("device") != "phone" }.mapNotNull { note(it.optJSONObject("offStudy")) }
    val j = saved(c)
    val mine = session(j.optJSONObject("s"))
    val m = theirs.fold(mine) { a, n -> merge(a, n.s) }
    if (m != null && m.since != mine?.since) j.put("gaps", JSONArray()).put("other", 0).put("asked", 0)
    if (m != null) j.put("s", json(m))
    save(c, j.put("others", JSONArray(theirs.map { noteJson(it) })))
  }
  /** Every few seconds: what's in front on the phone (null: screen off). */
  @Synchronized fun step(c: Context, kind: String?) {
    val j = saved(c)
    if (now(c)?.running != true) return
    val now = System.currentTimeMillis()
    val other = if (kind == "other") j.optLong("other").takeIf { it > 0 } ?: now else 0L
    val before = gaps(j.optJSONArray("gaps"))
    val after = track(before, kind, now, other)
    j.put("other", other)
    if (after != before) j.put("gaps", gapsJson(after))
    save(c, j)
  }
  /** Minutes credited per day on this phone, added to its study minutes (data.ts). */
  fun days(c: Context): JSONObject = saved(c).optJSONObject("days") ?: JSONObject()
  fun today(c: Context): Int = days(c).optInt(WatchService.dayKey(System.currentTimeMillis()))
  /** "+ Add off-screen study": 15-minute steps, at most 12 hours a day, never more than the day's time off the phone. */
  @Synchronized fun add(c: Context, yesterday: Boolean, min: Int, screenMin: Int): Int {
    val day = WatchService.dayKey(System.currentTimeMillis() - if (yesterday) 86_400_000L else 0L)
    val j = saved(c)
    val d = j.optJSONObject("days") ?: JSONObject()
    val already = d.optInt(day)
    val room = minOf(min, 720 - already, 1440 - screenMin - already)
    val add = maxOf(0, room / 15 * 15)
    if (add > 0) save(c, j.put("days", d.put(day, already + add)))
    return add
  }
  /** Every minute: credit an ended session, ask "Still studying?", and say when a long pause ended it. */
  @Synchronized fun minute(c: Context) {
    val st = now(c) ?: return
    val j = saved(c)
    val now = System.currentTimeMillis()
    val credited = j.optJSONArray("credited") ?: JSONArray()
    val done = (0 until credited.length()).map { credited.getLong(it) }
    if (!st.running && st.s.by == "phone" && st.endAt != null && now >= st.endAt + CREDIT && st.s.since !in done) {
      val day = WatchService.dayKey(st.s.since)
      val d = j.optJSONObject("days") ?: JSONObject()
      if (st.min > 0) j.put("days", d.put(day, d.optInt(day) + st.min))
      j.put("credited", JSONArray((done + st.s.since).takeLast(20)))
    }
    if (st.s.by == "phone" && st.running && st.askAt != null && now >= st.askAt && j.optLong("asked") != st.askAt) {
      j.put("asked", st.askAt)
      save(c, j)
      ask(c, st.min)
      return
    }
    if (st.s.by == "phone" && !st.running && st.why == "paused" && j.optLong("told") != st.s.since && now - st.endAt!! < 30 * 60_000) {
      j.put("told", st.s.since)
      tell(c, "Back to studying?", "Your off-screen study stopped after a 20-minute pause (${st.min} min counted). Start it again in Mirror when you're back.")
    }
    save(c, j)
  }
  private fun ask(c: Context, min: Int) {
    val text = "Your off-screen study timer has run $min minutes. With no answer in 10 minutes it stops at this point."
    if (c.getSystemService(PowerManager::class.java).isInteractive && Card.show(c, "Still studying?", text, null, null, false,
        choices = listOf(Card.Choice("Still studying", true, false) { ok(c) }, Card.Choice("Stop", false, false) { stop(c) }), look = "break") {}) return
    tell(c, "Still studying?", "$text Open Mirror to answer.")
  }
  private fun tell(c: Context, title: String, text: String) {
    val i = c.packageManager.getLaunchIntentForPackage(c.packageName)
    val open = android.app.PendingIntent.getActivity(c, 7, i, android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)
    c.getSystemService(NotificationManager::class.java).notify(7307, Notification.Builder(c, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle(title).setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build())
  }
}
