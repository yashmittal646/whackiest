package app.mirror.nativemod

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews
import org.json.JSONObject

/**
 * The home-screen widget: today's minutes on time-wasters and studying, from Android's usage log (the same sorting as
 * the app). Refreshed by WatchService every few minutes; tapping it opens Mirror.
 */
class MirrorWidget : AppWidgetProvider() {
  override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) = draw(c, manager, ids)

  companion object {
    private var lastCount = 0L

    /** Counts today and redraws every Mirror widget. At most once a minute; does nothing without widgets. */
    fun refresh(c: Context, force: Boolean = false) {
      val manager = AppWidgetManager.getInstance(c)
      val ids = manager.getAppWidgetIds(ComponentName(c, MirrorWidget::class.java))
      if (ids.isEmpty()) return
      val now = System.currentTimeMillis()
      if (!force && now - lastCount < 60_000) return
      lastCount = now
      try {
        val apps = WatchService.appsFrom(c)
        if (apps != null && Usage.allowed(c)) {
          val today = WatchService.dayKey(now)
          val start = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.ROOT).parse("$today 04:00")!!.time
          var waste = 0L
          var study = 0L
          for (s in Usage.sorted(c, start, now)) when (apps.kind(s.pkg, null).kind) { "waste" -> waste += s.end - s.start; "study" -> study += s.end - s.start }
          WatchService.prefs(c).edit().putString("widget", JSONObject().put("waste", waste / 60_000).put("study", study / 60_000).toString()).apply()
        }
      } catch (e: Exception) { android.util.Log.w("Mirror", "Widget count failed", e) }
      draw(c, manager, ids)
    }

    private fun draw(c: Context, manager: AppWidgetManager, ids: IntArray) {
      val w = JSONObject(WatchService.prefs(c).getString("widget", "{}")!!)
      val views = RemoteViews(c.packageName, R.layout.mirror_widget)
      views.setTextViewText(R.id.widget_waste, if (w.has("waste")) w.getLong("waste").toString() else "–")
      views.setTextViewText(R.id.widget_study, if (w.has("study")) "${w.getLong("study")} min studying" else "Open Mirror to start")
      c.packageManager.getLaunchIntentForPackage(c.packageName)?.let { views.setOnClickPendingIntent(R.id.widget_root, PendingIntent.getActivity(c, 7, it, PendingIntent.FLAG_IMMUTABLE)) }
      manager.updateAppWidget(ids, views)
    }
  }
}
