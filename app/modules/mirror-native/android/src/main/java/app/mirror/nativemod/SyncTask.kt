package app.mirror.nativemod

import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Runs Mirror's own sync code (app/src/background.ts) without opening the app. Started by WatchService.
 * The data is counted and encrypted by the same code as when the app is open; nothing new leaves the phone.
 */
class SyncTask : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
    // Up to a minute, allowed while the app is open too (then it simply runs alongside it).
    // "MirrorLook" judges an automatic camera check with the app's own posture and face code.
    HeadlessJsTaskConfig(if (intent?.getBooleanExtra("look", false) == true) "MirrorLook" else "MirrorSync", Arguments.createMap(), 60_000, true)

  companion object {
    /** The latest automatic camera check, waiting for the app to judge it (landmark points only, in memory). */
    @Volatile var pendingLook: String? = null

    fun look(c: Context, json: String) {
      pendingLook = json
      try { c.startService(Intent(c, SyncTask::class.java).putExtra("look", true)); acquireWakeLockNow(c) }
      catch (e: Exception) { android.util.Log.w("Mirror", "Camera check could not be judged", e) }
    }

    private const val EVERY_MS = 15 * 60_000L
    private const val SOON_MS = 5 * 60_000L

    /**
     * Starts a background sync if one is due: every 15 minutes while in use, or (with `soon`, when the screen
     * goes off) if the last one was over 5 minutes ago. Does nothing without an account. Offline, the sync
     * itself fails quietly and the next one tries again. Never throws: it must not take the watcher down.
     */
    fun kick(c: Context, soon: Boolean = false) = try { tryKick(c, soon) } catch (e: Exception) { android.util.Log.w("Mirror", "Auto sync check failed", e) }

    private fun tryKick(c: Context, soon: Boolean) {
      val p = WatchService.prefs(c)
      if (!Cloud.signedIn(c)) { android.util.Log.i("Mirror", "Auto sync skipped: not signed in"); return }
      val now = System.currentTimeMillis()
      val last = p.getLong("lastKick", 0)
      if (now - last < (if (soon) SOON_MS else EVERY_MS)) return
      p.edit().putLong("lastKick", now).apply()
      try {
        c.startService(Intent(c, SyncTask::class.java))
        acquireWakeLockNow(c)
        android.util.Log.i("Mirror", "Auto sync started")
      } catch (e: Exception) { android.util.Log.w("Mirror", "Background sync could not start", e) }
    }
  }
}
