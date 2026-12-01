package app.mirror.nativemod

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Process

object Usage {
  fun allowed(context: Context): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    @Suppress("DEPRECATION")
    return ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName) == AppOpsManager.MODE_ALLOWED
  }

  /** Foreground spans between two times, in memory only. */
  fun spans(context: Context, start: Long, end: Long): List<Span> {
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    // Look back two hours so an app already open at the start is seen.
    val events = manager.queryEvents(start - 2 * 3600_000L, end)
    val out = mutableListOf<Span>()
    var pkg: String? = null
    var since = 0L
    fun close(at: Long) {
      val p = pkg
      if (p != null && at > start && at > since) out.add(Span(p, maxOf(since, start), at))
      pkg = null
    }
    val e = UsageEvents.Event()
    while (events != null && events.hasNextEvent()) {
      events.getNextEvent(e)
      when (e.eventType) {
        UsageEvents.Event.ACTIVITY_RESUMED -> if (e.packageName != pkg) {
          close(e.timeStamp)
          pkg = e.packageName
          since = e.timeStamp
        }
        UsageEvents.Event.ACTIVITY_PAUSED -> if (e.packageName == pkg) close(e.timeStamp)
        UsageEvents.Event.SCREEN_NON_INTERACTIVE, UsageEvents.Event.KEYGUARD_SHOWN, UsageEvents.Event.DEVICE_SHUTDOWN -> close(e.timeStamp)
      }
    }
    close(end)
    return out
  }

  /**
   * When the screen was on between two times, from Android's own screen events (Android 9 and later).
   * Used to estimate sleep from time away from the phone. No app names are involved.
   */
  fun screen(context: Context, start: Long, end: Long): List<Pair<Long, Long>> {
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    // Look back half a day to learn whether the screen was already on at the start.
    val events = manager.queryEvents(start - 12 * 3600_000L, end)
    val out = mutableListOf<Pair<Long, Long>>()
    var since: Long? = null
    fun close(at: Long) { val s = since; if (s != null && at > start) out.add(Pair(maxOf(s, start), at)); since = null }
    val e = UsageEvents.Event()
    while (events != null && events.hasNextEvent()) {
      events.getNextEvent(e)
      when (e.eventType) {
        UsageEvents.Event.SCREEN_INTERACTIVE -> if (since == null) since = e.timeStamp
        UsageEvents.Event.SCREEN_NON_INTERACTIVE, UsageEvents.Event.DEVICE_SHUTDOWN -> close(e.timeStamp)
      }
    }
    close(end)
    return out
  }

  /** When the phone was unlocked (the lock screen dismissed): pickups, not every time a notification lit the screen. */
  fun unlocks(context: Context, start: Long, end: Long): List<Long> {
    val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val events = manager.queryEvents(start, end)
    val out = mutableListOf<Long>()
    val e = UsageEvents.Event()
    while (events != null && events.hasNextEvent()) {
      events.getNextEvent(e)
      if (e.eventType == UsageEvents.Event.KEYGUARD_HIDDEN) out.add(e.timeStamp)
    }
    return out
  }
}
