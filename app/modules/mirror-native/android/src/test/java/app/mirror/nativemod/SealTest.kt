package app.mirror.nativemod

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** The phone must read and write live notes exactly as the laptop does (shared/src/vault.ts). */
class SealTest {
  private val v = JSONObject(run {
    var d: File? = File("").absoluteFile
    while (d != null && !File(d, "shared/live-vectors.json").exists()) d = d.parentFile
    File(d, "shared/live-vectors.json").readText()
  })

  @Test fun sameRecordIdAsTheLaptop() = assertEquals(v.getString("id"), Seal.recordId(v.getString("key"), v.getString("name")))

  @Test fun opensWhatTheLaptopSealed() {
    val got = JSONObject(Seal.open(v.getString("key"), v.getString("userId"), v.getString("id"), v.getString("sealed")))
    assertEquals(v.getJSONObject("live").toString(), got.toString())
  }

  @Test fun sealsInTheSameFormat() {
    val key = v.getString("key"); val user = v.getString("userId"); val id = v.getString("id")
    val sealed = Seal.seal(key, user, id, v.getJSONObject("live").toString())
    // Same size as the laptop's (12-byte nonce + 1024 padded + 16-byte tag), and it opens.
    assertEquals(v.getString("sealed").length, sealed.length)
    assertEquals(v.getJSONObject("live").toString(), JSONObject(Seal.open(key, user, id, sealed)).toString())
  }
}

/** Same cases and words as shared/test/live.test.ts. */
class LiveTest {
  private val now = 1795873800000L
  private fun note(device: String, kind: String, label: String, agoMin: Int) = JSONObject().put("live", 1).put("device", device).put("kind", kind).put("label", label).put("at", now - agoMin * 60_000L)

  @Test fun lectureOnTheLaptopThenThePhone() = assertEquals("You were studying on your laptop 2 min ago (Learning on YouTube (Education)).",
    Live.cross(listOf(note("browser", "study", "Learning on YouTube (Education)", 2), note("phone", "waste", "Instagram", 0)), now))

  @Test fun oldNotesSayNothingAndTwoScreensIsNamed() {
    assertEquals(null, Live.cross(listOf(note("browser", "study", "Reading a PDF", 20)), now))
    assertEquals("Your computer is on YouTube Shorts too: two screens at once.", Live.cross(listOf(note("desktop", "waste", "YouTube Shorts", 1)), now))
  }
}
