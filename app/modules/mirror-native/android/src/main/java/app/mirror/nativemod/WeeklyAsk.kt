package app.mirror.nativemod

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import java.util.Calendar

/**
 * When to offer the weekly report: a card over a time-waster on Sunday 18:00-20:00; otherwise a notification from 20:00,
 * and once more Monday 09:00-12:00. Nothing once this week's report is made, or with the setting off.
 */
object WeeklyAsk {
  enum class Ask { NONE, CARD, NOTIFY }
  /** Paused 2026-12-14 with the app side (weekreport.ts REPORTS_READY): no Sunday card or reminders. */
  const val ON = false
  private const val H = 3_600_000L

  /** The most recent Sunday 18:00 (local time) at or before `now`. */
  fun weekStart(now: Long): Long {
    val c = Calendar.getInstance().apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 18); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
    while (c.get(Calendar.DAY_OF_WEEK) != Calendar.SUNDAY || c.timeInMillis > now) c.add(Calendar.DAY_OF_MONTH, -1)
    return c.timeInMillis
  }

  fun due(now: Long, madeAt: Long, shownAt: Long, on: Boolean): Ask {
    val w = weekStart(now)
    if (!on || madeAt >= w) return Ask.NONE
    val t = now - w
    return when {
      t < 2 * H -> if (shownAt < w) Ask.CARD else Ask.NONE
      t < 10 * H -> if (shownAt < w) Ask.NOTIFY else Ask.NONE
      t in 15 * H until 18 * H -> if (shownAt < w + 15 * H) Ask.NOTIFY else Ask.NONE
      else -> Ask.NONE
    }
  }

  /** "Get my report": the app makes it as soon as it opens (takeReportAsk). */
  fun open(c: Context) = c.startActivity(Intent(c, ReportActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** No screen of its own: notes the request, opens Mirror, closes. (A notification can open an activity, not set a pref.) */
class ReportActivity : Activity() {
  override fun onCreate(saved: Bundle?) {
    super.onCreate(saved)
    WatchService.prefs(this).edit().putBoolean("reportAsk", true).apply()
    packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)) }
    finish()
  }
}
