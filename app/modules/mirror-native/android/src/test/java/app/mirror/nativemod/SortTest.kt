package app.mirror.nativemod

import org.junit.Assert.assertEquals
import org.junit.Test

class SortTest {
  private fun s(pkg: String, a: Int, b: Int) = Span(pkg, a * 60_000L, b * 60_000L)
  private fun tag(vararg x: Span, lectures: List<Pair<Long, Long>> = emptyList(), from: Long = 0) =
    Sort.tag(x.toList(), "yt", lectures, from, setOf("chat"), setOf("notes")) { it == "fifa" }

  @Test fun games() = assertEquals(listOf(s("fifa#game", 0, 13)), tag(s("fifa", 0, 13)))

  @Test fun youtube() {
    assertEquals(listOf(s("yt#waste", 0, 5), s("yt#study", 5, 12), s("yt#waste", 12, 15)), tag(s("yt", 0, 15), lectures = listOf(5 * 60_000L to 12 * 60_000L)))
    assertEquals(listOf(s("yt#study", 2, 8)), tag(s("yt", 2, 8), lectures = listOf(0L to 20 * 60_000L)))
    assertEquals("before lectures were noted, it isn't judged", listOf(s("yt", 0, 4), s("yt#waste", 4, 6)), tag(s("yt", 0, 6), from = 4 * 60_000L))
  }

  @Test fun oneVisitIsStudy() {
    val marks = listOf("insta" to 4 * 60_000L)
    assertEquals("the whole visit, across a short gap", listOf(s("insta#visit", 0, 5), s("notes", 5, 6), s("insta#visit", 6, 10)), Sort.visits(listOf(s("insta", 0, 5), s("notes", 5, 6), s("insta", 6, 10)), marks))
    assertEquals("not the next one", listOf(s("insta#visit", 0, 5), s("insta", 7, 60)), Sort.visits(listOf(s("insta", 0, 5), s("insta", 7, 60)), marks))
    assertEquals("not other apps", listOf(s("reddit", 0, 5)), Sort.visits(listOf(s("reddit", 0, 5)), marks))
    assertEquals("a break doesn't undo it", listOf(s("insta#visit", 0, 5)), Breaks.tag(listOf(s("insta#visit", 0, 5)), listOf(0L to 300_000L)))
  }

  @Test fun breaks() {
    val b = listOf(5 * 60_000L to 10 * 60_000L)
    assertEquals(listOf(s("insta", 0, 5), s("insta#break", 5, 10), s("insta", 10, 12)), Breaks.tag(listOf(s("insta", 0, 12)), b))
    assertEquals(listOf(s("fifa#break", 6, 8), s("yt#study", 8, 9)), Breaks.tag(listOf(s("fifa#game", 6, 8), s("yt#study", 8, 9)), b))
    assertEquals("ended early on one device", listOf(1_000L to 2_000L), Breaks.merge(listOf(1_000L to 9_000L), listOf(1_000L to 2_000L), 3_000L))
  }

  @Test fun dependsOnTheVisit() {
    assertEquals("a quick reply", listOf(s("chat", 0, 3)), tag(s("chat", 0, 3)))
    assertEquals("a long one", listOf(s("chat#waste", 0, 12)), tag(s("chat", 0, 12)))
    assertEquals("pieces of one visit add up", listOf("chat#waste", "chat#waste"), tag(s("chat", 0, 6), Span("chat", 6 * 60_000L + 20_000, 11 * 60_000L)).map { it.pkg })
    assertEquals("separate quick ones don't", listOf("chat", "chat"), tag(s("chat", 0, 6), s("chat", 9, 15)).map { it.pkg })
    assertEquals("next to studying", listOf("notes", "chat"), tag(s("notes", 0, 5), s("chat", 7, 20)).map { it.pkg })
  }
}
