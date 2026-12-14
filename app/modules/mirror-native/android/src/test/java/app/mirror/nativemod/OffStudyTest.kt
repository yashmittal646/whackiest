package app.mirror.nativemod

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.util.TimeZone

/** The phone must judge off-screen study exactly like shared/src/offstudy.ts: the same cases, from shared/offstudy-vectors.json. */
class OffStudyTest {
  private fun shared(name: String): String {
    var d: File? = File("").absoluteFile
    while (d != null && !File(d, "shared/$name").exists()) d = d.parentFile
    return File(d, "shared/$name").readText()
  }

  @Test fun sameAsShared() {
    // The vectors were made in India's time (the day starts at 04:00 local).
    TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kolkata"))
    val cases = JSONObject(shared("offstudy-vectors.json")).getJSONArray("cases")
    for (i in 0 until cases.length()) {
      val c = cases.getJSONObject(i)
      val notes = c.getJSONArray("notes").let { a -> (0 until a.length()).map { OffStudy.note(a.getJSONObject(it))!! } }
      val breaks = c.getJSONArray("breaks").let { a -> (0 until a.length()).map { a.getJSONArray(it).let { b -> Pair(b.getLong(0), b.getLong(1)) } } }
      val st = OffStudy.state(notes, breaks, c.getLong("now"))!!
      val e = c.getJSONObject("expect")
      val got = JSONObject().put("s", OffStudy.json(st.s)).put("running", st.running).put("paused", st.paused ?: JSONObject.NULL).put("endAt", st.endAt ?: JSONObject.NULL)
        .put("why", st.why ?: JSONObject.NULL).put("min", st.min).put("askAt", st.askAt ?: JSONObject.NULL)
      for (k in e.keys()) if (k == "s") { val es = e.getJSONObject("s"); val gs = got.getJSONObject("s"); assertEquals("case $i, s", es.keys().asSequence().toSet(), gs.keys().asSequence().toSet()); for (sk in es.keys()) assertEquals("case $i, s.$sk", es.get(sk).toString(), gs.get(sk).toString()) }
        else assertEquals("case $i, $k", e.get(k).toString(), got.get(k).toString())
    }
  }

  @Test fun ownPauses() {
    var g = OffStudy.track(emptyList(), "waste", 0, 0)
    g = OffStudy.track(g, "other", 60_000, 60_000)
    assertEquals(listOf(OffStudy.Gap(0, 60_000, "waste")), g)
    g = OffStudy.track(g, "other", 180_000, 60_000)
    assertEquals(OffStudy.Gap(60_000, null, "other"), g.last())
    assertEquals(true, OffStudy.track(g, null, 200_000, 0).all { it.to != null })
  }
}
