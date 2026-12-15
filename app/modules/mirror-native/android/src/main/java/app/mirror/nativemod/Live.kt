package app.mirror.nativemod

import org.json.JSONObject
import kotlin.math.max
import kotlin.math.roundToLong

/** The phone's copy of crossContext() in shared/src/live.ts: same rules, same words. */
object Live {
  const val FRESH_MS = 10 * 60_000L
  const val HEARTBEAT_MS = 2 * 60_000L
  private val NAME = mapOf("browser" to "laptop", "desktop" to "computer", "phone" to "phone")

  private fun ago(now: Long, at: Long): String { val m = max(0L, ((now - at) / 60_000.0).roundToLong()); return if (m < 1) "just now" else "$m min ago" }

  /** Same as nudgedElsewhere() in shared/src/live.ts: another device nudged you in the last 2 minutes. */
  fun nudgedElsewhere(notes: List<JSONObject>, now: Long): Boolean =
    // A clock ahead by more than 30 s (a future nudgedAt) must not silence this phone for good, as in shared/src/live.ts.
    notes.any { it.optString("device") != "phone" && it.has("nudgedAt") && it.optLong("nudgedAt") - now < 30_000L && now - it.optLong("nudgedAt") < 2 * 60_000L }

  /** What to add when you arrive at a time-waster on this phone, from what your other devices were doing. */
  fun cross(notes: List<JSONObject>, now: Long): String? {
    val others = notes.filter { it.optString("device") != "phone" && now - it.optLong("at") < FRESH_MS }
    others.filter { it.optString("kind") == "study" }.maxByOrNull { it.optLong("at") }?.let {
      return "You were studying on your ${NAME[it.optString("device")]} ${ago(now, it.optLong("at"))} (${it.optString("label").removePrefix("Studying: ").replace(Regex(" \\(.*\\)$"), "")})."
    }
    others.firstOrNull { it.optString("kind") == "waste" && now - it.optLong("at") < 3 * 60_000L }?.let {
      return "Your ${NAME[it.optString("device")]} is on ${it.optString("label")} too: two screens at once."
    }
    return null
  }
}
