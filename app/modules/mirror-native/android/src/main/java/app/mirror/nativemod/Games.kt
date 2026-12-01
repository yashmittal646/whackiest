package app.mirror.nativemod

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import org.json.JSONObject

/**
 * Games get a different deal from feeds (the same rules as shared/src/sessions.ts): Mirror asks how long you want to
 * play as soon as the game opens, stays completely quiet until then (no nudges, no camera checks), and when the time
 * is up covers the game with "Close it" or one "5 more minutes". Reopening it soon after shows "Time's up" again.
 * Sessions are kept on this phone only, by package, and forgotten 30 minutes after they end.
 */
object Games {
  private const val COOL_MS = 30 * 60_000L
  private const val EXTRA_MS = 5 * 60_000L
  private val CHOICES = listOf(15, 30, 60, 120)

  /** Android marks games itself (the app's own category). */
  fun isGame(c: Context, pkg: String): Boolean = try {
    val info = c.packageManager.getApplicationInfo(pkg, 0)
    (Build.VERSION.SDK_INT >= 26 && info.category == ApplicationInfo.CATEGORY_GAME) || @Suppress("DEPRECATION") (info.flags and ApplicationInfo.FLAG_IS_GAME != 0)
  } catch (e: Exception) { false }

  private fun name(c: Context, pkg: String) = try { c.packageManager.getApplicationLabel(c.packageManager.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { "this game" }

  private class Play(val start: Long, val until: Long, val extended: Boolean)
  private fun plays(c: Context): JSONObject = JSONObject(WatchService.prefs(c).getString("plays", "{}")!!)
  private fun play(c: Context, pkg: String): Play? = plays(c).optJSONObject(pkg)?.let { Play(it.getLong("start"), it.getLong("until"), it.getBoolean("extended")) }
  private fun save(c: Context, pkg: String, p: Play) {
    val all = plays(c)
    val now = System.currentTimeMillis()
    all.keys().asSequence().toList().filter { all.getJSONObject(it).getLong("until") + COOL_MS < now }.forEach { all.remove(it) }
    all.put(pkg, JSONObject().put("start", p.start).put("until", p.until).put("extended", p.extended))
    WatchService.prefs(c).edit().putString("plays", all.toString()).apply()
  }

  /** "ask", "play" or "timeup", as in shared/src/sessions.ts. */
  private fun phase(p: Play?, now: Long): String = when {
    p == null -> "ask"
    now < p.until -> "play"
    now < p.until + COOL_MS -> "timeup"
    else -> "ask"
  }

  /** While a game you chose to play is in front (and for 10 seconds after), nothing may disturb you. */
  fun quiet(c: Context) = System.currentTimeMillis() < WatchService.prefs(c).getLong("quietUntil", 0)

  /** Every 5 seconds while a game is in front. `since` is when this run of the game began. */
  fun check(c: Context, pkg: String, since: Long) {
    val prefs = WatchService.prefs(c)
    val now = System.currentTimeMillis()
    val p = play(c, pkg)
    when (phase(p, now)) {
      "play" -> prefs.edit().putLong("quietUntil", minOf(p!!.until, now + 10_000)).apply()
      "ask" -> {
        // Once per time the game is opened, not every 5 seconds.
        if (prefs.getString("askedFor", "") == "$pkg@$since") return
        prefs.edit().putString("askedFor", "$pkg@$since").apply()
        val game = name(c, pkg)
        val choices = CHOICES.map { m -> Card.Choice(if (m < 60) "$m min" else if (m == 60) "1 hour" else "${m / 60} hours", m == 30, leaves = false) { save(c, pkg, Play(System.currentTimeMillis(), System.currentTimeMillis() + m * 60_000L, false)) } } +
          Card.Choice("Not now", false, leaves = true) { Card.goHome(c) }
        Card.show(c, "Playing $game?", "How long do you want to play? Mirror won't disturb you until then, and lets you know when the time is up.", null, null, false, choices = choices, look = "game") { }
      }
      "timeup" -> {
        // Once a minute at most, so "Close it" can be pressed in peace.
        if (now - prefs.getLong("timeUpAt", 0) < 60_000) return
        prefs.edit().putLong("timeUpAt", now).apply()
        val game = name(c, pkg)
        val mins = ((p!!.until - p.start) / 60_000).toInt()
        val fresh = now - p.until < 5 * 60_000
        val text = if (fresh) "Your $mins minutes of $game are over.${if (p.extended) "" else " Close it now, or take 5 more minutes to finish up."}"
          else "You've had your $mins minutes of $game. Give it a break until ${java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(java.util.Date(p.until + COOL_MS))}."
        val choices = listOf(Card.Choice("Close it", true, leaves = true) { Card.goHome(c) }) +
          (if (!p.extended && fresh) listOf(Card.Choice("5 more minutes", false, leaves = false) { save(c, pkg, Play(p.start, maxOf(p.until, System.currentTimeMillis()) + EXTRA_MS, true)); prefs.edit().putLong("timeUpAt", 0).apply() }) else emptyList())
        Card.show(c, "Time's up", text, null, null, false, choices = choices, look = "timeup") { }
      }
    }
  }
}
