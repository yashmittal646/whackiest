package app.mirror.nativemod

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Starts the watcher again after the phone restarts or Mirror is updated, if you had it on. Without this,
 * nudges and auto sync stayed off until you opened Mirror.
 */
class Restart : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    if (i.action != Intent.ACTION_BOOT_COMPLETED && i.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    revive(c)
  }

  companion object {
    /** Only when it isn't running: starting it again from the background would cost it the camera. */
    fun revive(c: Context) {
      if (WatchService.running || !WatchService.prefs(c).getBoolean("on", false)) return
      try { WatchService.start(c) } catch (e: Exception) { android.util.Log.w("Mirror", "Watcher could not restart", e) }
    }
  }
}
