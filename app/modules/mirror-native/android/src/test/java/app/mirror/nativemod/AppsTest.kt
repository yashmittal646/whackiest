package app.mirror.nativemod

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

/** The phone's watcher must sort apps exactly like shared/src/phone.ts does. */
class AppsTest {
  private fun shared(name: String): String {
    var d: File? = File("").absoluteFile
    while (d != null && !File(d, "shared/$name").exists()) d = d.parentFile
    return File(d, "shared/$name").readText()
  }
  private val a = Apps(JSONObject(shared("phone-apps.json")), JSONObject("""{"com.instagram.android":"social","com.netflix.mediaclient":"video","com.ndtv.india":"news"}"""))

  @Test fun sorts() {
    assertEquals(Act("study", "Studying: Google Drive"), a.kind("com.google.android.apps.docs", null))
    assertEquals(Act("waste", "Instagram"), a.kind("com.instagram.android", null))
    assertEquals(Act("waste", "Netflix"), a.kind("com.netflix.mediaclient", null))
    assertEquals(Act("news", "A feed"), a.kind("com.ndtv.india", null))
    assertEquals(Act("other", "YouTube"), a.kind("com.google.android.youtube", null))
    assertEquals(Act("study", "Learning on YouTube"), a.kind("com.google.android.youtube", "Thermodynamics Lecture 3 | JEE"))
    assertEquals(Act("waste", "YouTube: entertainment"), a.kind("com.google.android.youtube", "Best fails 2026"))
    assertEquals(Act("other", ""), a.kind("com.android.chrome", null))
  }

  @Test fun tagged() {
    assertEquals(Act("waste", "A game"), a.kind("com.ea.gp.fifamobile#game", null))
    assertEquals(Act("waste", "YouTube"), a.kind("com.google.android.youtube#waste", null))
    assertEquals("study", a.kind("com.google.android.youtube#study", null).kind)
    val r = Apps(JSONObject(shared("phone-apps.json")), JSONObject(), JSONObject("""{"com.whatsapp":"auto","com.chess":"study"}"""))
    assertEquals(listOf("other", "waste", "study"), listOf("com.whatsapp", "com.whatsapp#waste", "com.chess#game").map { r.kind(it, null).kind })
    assertEquals("study", r.kind("com.instagram.android#visit", null).kind)
    assertEquals(listOf("other", "study"), listOf("com.instagram.android#break", "com.chess#break").map { r.kind(it, null).kind })
  }

  /** The same examples the TypeScript rules are tested on, from shared/judge-vectors.json. */
  @Test fun judgesLikeTheLaptop() {
    val v = JSONObject(shared("judge-vectors.json"))
    val titles = v.getJSONArray("titles")
    for (i in 0 until titles.length()) { val t = titles.getJSONArray(i); assertEquals(t.getString(0), t.getString(1), a.judge(t.getString(0))) }
    val phone = v.getJSONArray("phone")
    for (i in 0 until phone.length()) { val t = phone.getJSONArray(i); assertEquals(t.getString(0), Act(t.getString(1), t.getString(2)), a.kind("com.google.android.youtube", t.getString(0))) }
  }
}
