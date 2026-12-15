package app.mirror.nativemod

import org.json.JSONObject

/**
 * The phone's copy of shared/src/nudgetext.ts: picks the strongest nudge line your data supports, from the same
 * shared/nudge-lines.json, and fills it in. Checked against shared/nudge-vectors.json so both say the same thing.
 */
class NudgeText(private val lines: JSONObject) {
  class Facts(
    val app: String, val hour: Int, val minute: Int,
    val minutesHere: Int? = null, val wasteToday: Int? = null,
    val studyLabel: String? = null, val studyMin: Int? = null, val studyAgoMin: Int? = null,
    val limit: Int? = null, val usedToday: Int? = null, val sleepMin: Int? = null,
    val elsewhere: String? = null, val nudgesToday: Int? = null, val blunt: Boolean = false,
    /** plain, blunt or friend; null: from `blunt`. */
    val voice: String? = null,
    /** Per line id: times shown, times it sent you back to study. */
    val stats: Map<String, Pair<Int, Int>>? = null,
  )
  data class Text(val id: String, val title: String, val text: String)

  /** Same as appName() in nudgetext.ts: descriptions are not names. */
  fun appName(label: String) = if (label.isEmpty() || Regex("^(A film or show|Looks like entertainment|YouTube: |Browsing YouTube|A video |Watching a video|Shopping)").containsMatchIn(label)) "this" else label.removeSuffix(" (your rule)")

  private fun hm(m: Int) = if (m < 60) "$m min" else "${m / 60}h ${(m % 60).toString().padStart(2, '0')}m"

  /** Same values as nudgeFields() in TypeScript: numbers stay numbers (for `needs`), the rest is text. */
  fun fields(f: Facts): Map<String, Any?> {
    val late = f.hour >= 23 || f.hour < 4
    val left = if (f.limit != null && f.usedToday != null && f.usedToday <= f.limit && f.limit - f.usedToday <= 15) f.limit - f.usedToday else null
    val over = if (f.limit != null && f.usedToday != null && f.usedToday > f.limit) f.usedToday - f.limit else null
    val ago = f.studyAgoMin?.let { if (it < 2) "a moment ago" else "$it minutes ago" }
    val study = !f.studyLabel.isNullOrEmpty()
    return mapOf(
      "app" to appName(f.app), "minutesHere" to f.minutesHere, "wasteToday" to f.wasteToday,
      "studyLabel" to (if (study) f.studyLabel else null), "studyMin" to (if (study) f.studyMin else null), "studyAgo" to (if (study) ago else null),
      "limit" to f.limit, "usedToday" to f.usedToday, "left" to left, "over" to over,
      "late" to (if (late) 1 else null), "clock" to "${f.hour.toString().padStart(2, '0')}:${f.minute.toString().padStart(2, '0')}",
      "sleepMin" to f.sleepMin, "sleep" to f.sleepMin?.let { hm(it) },
      "elsewhere" to f.elsewhere?.ifEmpty { null },
      "lectures" to f.wasteToday?.let { if (it >= 75) "as long as ${Math.round(it / 45.0)} lectures" else "as long as a lecture" },
    )
  }

  fun pick(f: Facts): Text {
    val v = fields(f)
    val all = lines.getJSONArray("lines")
    val voice = f.voice ?: if (f.blunt) "blunt" else "plain"
    val ok = (0 until all.length()).map { all.getJSONObject(it) }.filter { l -> l.optString("tone").let { it.isEmpty() || it == voice } &&
      l.getJSONObject("needs").let { needs -> needs.keys().asSequence().all { k -> val x = v[k]; x != null && (x !is Number || x.toDouble() >= needs.getDouble(k)) } }
    }
    // Tough love mixes in with the plain lines; a friend speaks in their own words whenever one fits.
    // Their catch-all line has no facts, so it comes last: a line that uses your data beats it.
    val spec = ok.filter { it.getJSONObject("needs").length() > 0 }
    val own = spec.filter { it.optString("tone") == "friend" }
    val fits = if (voice != "friend") ok else own.ifEmpty { spec.ifEmpty { ok.filter { it.optString("tone") == "friend" } } }
    // Lines that have worked for you rank higher; each starts as an even bet. Same as nudgetext.ts.
    val ranked = if (f.stats == null) fits else fits.mapIndexed { i, l ->
      val (shown, worked) = f.stats[l.getString("id")] ?: Pair(0, 0)
      l to (worked + 1.0) / (shown + 2.0) + 0.05 * (fits.size - i) / fits.size
    }.sortedByDescending { it.second }.map { it.first }
    val line = ranked[(f.nudgesToday ?: 0) % minOf(3, ranked.size)]
    fun fill(s: String) = Regex("\\{(\\w+)\\}").replace(s) { (v[it.groupValues[1]] ?: "").toString() }
      .replace(Regex("\\b1 minutes\\b"), "1 minute")
      .replace(Regex("(^|[.?!] )([a-z])")) { it.groupValues[1] + it.groupValues[2].uppercase() }
    return Text(line.getString("id"), fill(line.getString("title")), fill(line.getString("text")))
  }
}
