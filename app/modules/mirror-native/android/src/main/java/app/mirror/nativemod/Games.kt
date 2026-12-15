package app.mirror.nativemod

import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import org.json.JSONObject

/**
 * Games get a different deal from feeds (the same rules as shared/src/sessions.ts): Mirror asks how long you want to
 * play as soon as the game opens, stays completely quiet until then (no nudges, no camera checks), and when the time
 * is up covers the game with "Close it" or one "5 more minutes". Then every game is locked for an hour: opening one sends you home.
 * One session covers all games. Sessions are kept on this phone only and forgotten an hour after they end.
 */
object Games {
  private const val COOL_MS = 60 * 60_000L
  private const val EXTRA_MS = 5 * 60_000L
  private val CHOICES = listOf(15, 30, 60, 120)

  /** Android marks games itself (the app's own category). */
  private val known = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
  fun isGame(c: Context, pkg: String): Boolean = known.getOrPut(pkg) { try {
    val info = c.packageManager.getApplicationInfo(pkg, 0)
    (Build.VERSION.SDK_INT >= 26 && info.category == ApplicationInfo.CATEGORY_GAME) || @Suppress("DEPRECATION") (info.flags and ApplicationInfo.FLAG_IS_GAME != 0)
  } catch (e: Exception) { false } }

  private fun name(c: Context, pkg: String) = try { c.packageManager.getApplicationLabel(c.packageManager.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { "this game" }

  private class Play(val start: Long, val until: Long, val extended: Boolean)
  private fun plays(c: Context): JSONObject = JSONObject(WatchService.prefs(c).getString("plays", "{}")!!)
  /** The session that counts, and the game it was for. Switching games doesn't buy more time. */
  private fun play(c: Context): Pair<String, Play>? {
    val all = plays(c)
    return all.keys().asSequence().map { k -> all.getJSONObject(k).let { Pair(k, Play(it.getLong("start"), it.getLong("until"), it.getBoolean("extended"))) } }.maxByOrNull { it.second.until }
  }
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

  /** While a game you chose to play is in front (and for 10 seconds after), or you're on a break, nothing may disturb you. */
  fun quiet(c: Context) = Breaks.on(c) || System.currentTimeMillis() < WatchService.prefs(c).getLong("quietUntil", 0)

  /** Games are locked: the time you chose ran out less than an hour ago. */
  fun locked(c: Context) = phase(play(c)?.second, System.currentTimeMillis()) == "timeup"

  /** The game needs a moment to go away; until then it still looks like it is in front. */
  @Volatile private var left = 0L
  private fun leave(c: Context) { left = System.currentTimeMillis(); Card.goHome(c) }

  /** Every few seconds while a game is in front. `since` is when this run of the game began. */
  fun check(c: Context, pkg: String, since: Long) {
    val prefs = WatchService.prefs(c)
    val now = System.currentTimeMillis()
    if (now - left < 2_500) return
    val (played, p) = play(c) ?: Pair(pkg, null)
    when (phase(p, now)) {
      "play" -> prefs.edit().putLong("quietUntil", minOf(p!!.until, now + 10_000)).apply()
      "ask" -> {
        if (Card.showing == "game") return
        val choices = CHOICES.map { m -> Card.Choice(if (m < 60) "$m min" else if (m == 60) "1 hour" else "${m / 60} hours", m == 30, leaves = false) { save(c, pkg, Play(System.currentTimeMillis(), System.currentTimeMillis() + m * 60_000L, false)) } } +
          Card.Choice("Close it", false, leaves = true) { leave(c) }
        Card.show(c, "Playing ${name(c, pkg)}?", "How long do you want to play? Mirror won't disturb you until then, and lets you know when the time is up.", null, null, false, choices = choices, look = "game") { }
      }
      "timeup" -> {
        if (Card.showing == "timeup") return
        val game = name(c, played)
        val mins = ((p!!.until - p.start) / 60_000).toInt()
        val back = java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(java.util.Date(p.until + COOL_MS))
        val more = !p.extended && now - p.until < 5 * 60_000
        val m = "$mins minute${if (mins == 1) "" else "s"}"
        val text = if (more) "Your $m of $game are over. Close it now, or take 5 more minutes to finish up."
          else "You've had your $m of $game. All games are locked until $back."
        val choices = listOf(Card.Choice("Close it", true, leaves = true) { leave(c) }) +
          (if (more) listOf(Card.Choice("5 more minutes", false, leaves = false) { save(c, played, Play(p.start, maxOf(p.until, System.currentTimeMillis()) + EXTRA_MS, true)) }) else emptyList())
        Card.show(c, "Time's up", text, null, null, false, choices = choices, look = "timeup") { }
        // Opened after the time was up: straight back home. A game still running closes with the button.
        if (!more && since > p.until) Card.sendHome(c)
      }
    }
  }
}
