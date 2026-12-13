package app.mirror.nativemod

/**
 * Tags spans by how the app was used, visit by visit, so the same app can count differently. Read by Apps.kind and
 * phoneActivity (shared/src/phone.ts). Pure, so it is checked in plain JVM tests.
 *  - games: "#game"
 *  - YouTube: "#study" while the watcher saw a study video playing, otherwise "#waste". Before `lecturesFrom` the
 *    watcher wasn't noting lectures, so that time stays untagged.
 *  - apps you said depend on how you use them: "#waste" for a visit of 10 minutes or more, unless it was within
 *    5 minutes of a study app. Short visits stay untagged.
 */
object Sort {
  private const val LONG_VISIT = 10 * 60_000L
  private const val SAME_VISIT = 60_000L
  private const val NEAR_STUDY = 5 * 60_000L

  /** "This is study" on a nudge covers one visit: being away this long ends it. TypeScript: VISIT_GAP_MS. */
  const val VISIT_GAP = 2 * 60_000L
  /** `marks`: when you pressed it, and in which app. The whole visit around it is tagged "#visit". */
  fun visits(spans: List<Span>, marks: List<Pair<String, Long>>): List<Span> {
    val mine = HashSet<Span>()
    for ((pkg, at) in marks.groupBy({ it.first }, { it.second })) {
      val visit = mutableListOf<Span>()
      fun close() {
        if (visit.isNotEmpty() && at.any { it >= visit.first().start && it < visit.last().end + VISIT_GAP }) mine.addAll(visit)
        visit.clear()
      }
      for (s in spans.filter { it.pkg.substringBefore('#') == pkg }) { if (visit.isNotEmpty() && s.start - visit.last().end >= VISIT_GAP) close(); visit.add(s) }
      close()
    }
    return spans.map { if (it in mine) it.copy(pkg = it.pkg.substringBefore('#') + "#visit") else it }
  }

  fun tag(spans: List<Span>, videoApp: String, lectures: List<Pair<Long, Long>>, lecturesFrom: Long, depends: Set<String>, study: Set<String>, isGame: (String) -> Boolean): List<Span> {
    val studied = spans.filter { it.pkg in study }
    val long = HashSet<Span>()
    for ((_, all) in spans.filter { it.pkg in depends }.groupBy { it.pkg }) {
      val visit = mutableListOf<Span>()
      fun close() {
        if (visit.isEmpty()) return
        val near = studied.any { it.end > visit.first().start - NEAR_STUDY && it.start < visit.last().end + NEAR_STUDY }
        if (!near && visit.sumOf { it.end - it.start } >= LONG_VISIT) long.addAll(visit)
        visit.clear()
      }
      for (s in all) { if (visit.isNotEmpty() && s.start - visit.last().end >= SAME_VISIT) close(); visit.add(s) }
      close()
    }
    return spans.flatMap { s ->
      when {
        s.pkg == videoApp -> {
          val out = mutableListOf<Span>()
          var at = s.start
          fun add(to: Long, tag: String) { if (to > at) { out.add(Span(s.pkg + tag, at, to)); at = to } }
          add(minOf(s.end, lecturesFrom), "")
          for ((a, b) in lectures.sortedBy { it.first }) if (b > at && a < s.end) { add(a, "#waste"); add(minOf(b, s.end), "#study") }
          add(s.end, "#waste")
          out
        }
        s in long -> listOf(s.copy(pkg = s.pkg + "#waste"))
        isGame(s.pkg) -> listOf(s.copy(pkg = s.pkg + "#game"))
        else -> listOf(s)
      }
    }
  }
}
