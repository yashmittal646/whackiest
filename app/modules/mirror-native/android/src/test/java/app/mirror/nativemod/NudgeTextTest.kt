package app.mirror.nativemod

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** The phone must word nudges exactly like shared/src/nudgetext.ts: the same cases, from shared/nudge-vectors.json. */
class NudgeTextTest {
  private fun shared(name: String): String {
    var d: File? = File("").absoluteFile
    while (d != null && !File(d, "shared/$name").exists()) d = d.parentFile
    return File(d, "shared/$name").readText()
  }

  @Test fun sameAsTheLaptop() {
    val n = NudgeText(JSONObject(shared("nudge-lines.json")))
    val cases = JSONObject(shared("nudge-vectors.json")).getJSONArray("cases")
    for (i in 0 until cases.length()) {
      val c = cases.getJSONObject(i)
      val f = c.getJSONObject("facts")
      fun int(k: String) = if (f.has(k)) f.getInt(k) else null
      val facts = NudgeText.Facts(
        f.getString("app"), f.getInt("hour"), f.getInt("minute"), int("minutesHere"), int("wasteToday"),
        f.optString("studyLabel").ifEmpty { null }, int("studyMin"), int("studyAgoMin"), int("limit"), int("usedToday"), int("sleepMin"),
        f.optString("elsewhere").ifEmpty { null }, int("nudgesToday"), f.optBoolean("blunt", false),
        f.optString("voice").ifEmpty { null },
        f.optJSONObject("stats")?.let { s -> s.keys().asSequence().associateWith { k -> s.getJSONArray(k).let { Pair(it.getInt(0), it.getInt(1)) } } },
      )
      val e = c.getJSONObject("expect")
      assertEquals(f.toString(), NudgeText.Text(e.getString("id"), e.getString("title"), e.getString("text")), n.pick(facts))
    }
  }
}
