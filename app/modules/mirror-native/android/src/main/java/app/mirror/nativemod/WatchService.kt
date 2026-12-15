package app.mirror.nativemod

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import androidx.core.content.ContextCompat
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject

/** Checks once a minute, while the screen is on, whether a nudge is due. Stores no app names. */
class WatchService : Service() {
  companion object {
    private const val WATCH = 1
    @Volatile var running = false
      private set
    private const val NUDGE = 2
    private const val INTENT = "app.mirror.INTENT"
    private const val STUDY = "app.mirror.STUDY"
    private const val LOOK_BACK = 90 * 60_000L

    fun prefs(c: Context) = c.getSharedPreferences("watch", MODE_PRIVATE)
    /** Minutes between automatic camera checks; 0 is off, -1 not chosen yet (the app turns it on once a good posture is saved). */
    fun cameraEvery(c: Context) = prefs(c).getInt("cameraEvery", -1)
    /**
     * A nudge about you rather than the app (posture, eyes, drowsiness): its own buttons, "Done" and "Not for an
     * hour" (which mutes that kind), and not counted as a scrolling nudge.
     */
    fun card(c: Context, kind: String, title: String, text: String): Boolean {
      val p = prefs(c)
      // Not counted against the three scrolling nudges an hour: posture has its own wait (app/src/autolook.ts).
      if (System.currentTimeMillis() < p.getLong("mute_$kind", 0)) return held(c, kind, "muted for an hour")
      if (Games.quiet(c)) return held(c, kind, "playing a game")
      val muteHour = { p.edit().putLong("mute_$kind", System.currentTimeMillis() + 60 * 60_000L).apply() }
      val fine = if (kind == "posture") ({ p.edit().putLong("postureFine", System.currentTimeMillis()).apply(); Unit }) else null
      if (!Card.show(c, title, text, null, null, false, care = muteHour, look = if (kind == "posture") "posture" else "eyes", fine = fine) { }) channels(c).notify(NUDGE + 1, Notification.Builder(c, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle(title).setContentText(text).setContentIntent(open(c)).setAutoCancel(true).build())
      return true
    }
    fun start(c: Context) = c.startForegroundService(Intent(c, WatchService::class.java))
    fun stop(c: Context) {
      c.stopService(Intent(c, WatchService::class.java))
      c.getSystemService(NotificationManager::class.java).cancel(NUDGE)
    }

    private fun channels(c: Context) = c.getSystemService(NotificationManager::class.java).apply {
      createNotificationChannel(NotificationChannel("watch", "Watching", NotificationManager.IMPORTANCE_LOW))
      createNotificationChannel(NotificationChannel("nudge", "Nudges", NotificationManager.IMPORTANCE_HIGH))
      createNotificationChannel(NotificationChannel("praise", "Praise and weekly summary", NotificationManager.IMPORTANCE_DEFAULT))
    }
    private fun open(c: Context): PendingIntent =
      PendingIntent.getActivity(c, 0, c.packageManager.getLaunchIntentForPackage(c.packageName)!!, PendingIntent.FLAG_IMMUTABLE)

    /** Mirror's day key: the date of the day that started at 04:00. */
    /**
     * The nudge's words, from your own data (shared/nudge-lines.json): what you were studying and for how long, how long
     * you've been on this app, time-wasting today, your limit, last night's sleep.
     */
    fun message(c: Context, app: String, since: Long?, a: Apps, elsewhere: String?): NudgeText.Text? = try {
      val p = prefs(c)
      val lines = p.getString("config", null)?.let { JSONObject(it).optJSONObject("lines") }
      if (lines == null) null else {
        val now = System.currentTimeMillis()
        val cal = java.util.Calendar.getInstance()
        val studyAt = p.getLong("studyAt", 0)
        val studyPkg = p.getString("studyPkg", null)
        val study = studyPkg != null && now - studyAt < 30 * 60_000
        val facts = JSONObject(p.getString("facts", "{}")!!)
        val today = dayKey(now)
        // Time-wasting today on this phone, from Android's usage log (the day starts at 04:00).
        val start = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.ROOT).parse("$today 04:00")!!.time
        val waste = Usage.sorted(c, start, now).filter { a.kind(it.pkg, null).kind == "waste" }.sumOf { it.end - it.start }
        val log = JSONObject(nudgeLog(c)).optJSONArray(today)
      val st = JSONObject(p.getString("lineStats", "{}")!!)
      val stats = st.keys().asSequence().associateWith { k -> st.getJSONArray(k).let { Pair(it.getInt(0), it.getInt(1)) } }
        val allWaste = (waste / 60_000).toInt() + othersWaste(c, today)
        NudgeText(lines).pick(NudgeText.Facts(
          app, cal.get(java.util.Calendar.HOUR_OF_DAY), cal.get(java.util.Calendar.MINUTE),
          minutesHere = since?.let { ((now - it) / 60_000).toInt() }, wasteToday = allWaste,
          studyLabel = if (!study) null else if (studyPkg == a.videoApp) "your lecture on YouTube" else p.getString("studyName", null),
          studyMin = if (study) maxOf(1, ((studyAt - p.getLong("studyStart", studyAt)) / 60_000).toInt()) else null,
          studyAgoMin = if (study) ((now - studyAt) / 60_000).toInt() else null,
          limit = facts.optInt("goal").takeIf { it > 0 }, usedToday = allWaste, // live total on all devices, not the snapshot from the last app open
          sleepMin = facts.optInt("sleepMin").takeIf { it > 0 }, elsewhere = elsewhere, nudgesToday = log?.getInt(0) ?: 0, voice = voice(c), stats = stats,
        ))
      }
    } catch (e: Exception) { Log.w("Mirror", "Nudge words failed", e); null }
    /** The phone's app sorting, from the settings the app handed over. */
    /** How nudges speak; the old tough-love switch (on unless turned off) becomes blunt or plain. */
    fun voice(c: Context): String = when (val v = prefs(c).getString("voice", null)) {
      null -> if (prefs(c).getBoolean("blunt", true)) "blunt" else "plain"
      "plain", "blunt", "friend" -> v
      else -> "plain" // shayari, removed 2026-12-14
    }
    /** Why a nudge was held back, to the phone's log (adb logcat -s Mirror). No app names. Once a minute per reason. */
    private val heldAt = HashMap<String, Long>()
    fun held(c: Context, kind: String, why: String): Boolean {
      val now = System.currentTimeMillis()
      if (now - (heldAt[why] ?: 0) >= 60_000) { heldAt[why] = now; Log.i("Mirror", "Nudge held back ($kind): $why") }
      return false
    }
    /** Three scrolling nudges an hour at most (game questions and "time's up" don't count). Records this one if it fits. */
    fun budget(c: Context): Boolean {
      val p = prefs(c)
      val now = System.currentTimeMillis()
      val old = org.json.JSONArray(p.getString("nudgeTimes", "[]"))
      val recent = (0 until old.length()).map { old.getLong(it) }.filter { now - it < 3_600_000 }
      if (recent.size >= 3) return false
      p.edit().putString("nudgeTimes", org.json.JSONArray(recent + now).toString()).apply()
      return true
    }
    fun appsFrom(c: Context): Apps? = prefs(c).getString("config", null)?.let { val j = JSONObject(it); if (j.has("phone")) Apps(j.getJSONObject("phone"), j.getJSONObject("apps"), j.optJSONObject("rules") ?: JSONObject()) else null }
    /** "Try a nudge": the real wording, from your real data, as if Instagram had just been opened. */
    fun testNudge(c: Context) {
      val m = appsFrom(c)?.let { message(c, "Instagram", System.currentTimeMillis() - 3 * 60_000, it, null) }
      nudge(c, true, m?.title ?: "Taking a break?", m?.text ?: "Instagram for 25 seconds.")
    }

    fun dayKey(t: Long): String = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).format(java.util.Date(t - 4 * 3_600_000L))

    /**
     * Counts for the report, per day: scrolling nudges shown, and how many were followed by a study app within
     * 3 minutes. Kept for two weeks. Read by the app through nudgeLog().
     */
    fun logNudge(c: Context, back: Boolean) {
      val p = prefs(c)
      val now = System.currentTimeMillis()
      val log = JSONObject(p.getString("nudgeLog", "{}")!!)
      val key = dayKey(now)
      val day = log.optJSONArray(key) ?: org.json.JSONArray(listOf(0, 0))
      if (back) { day.put(1, day.getInt(1) + 1); p.getString("lastLine", null)?.let { noteLine(c, it, worked = true) } } else day.put(0, day.getInt(0) + 1)
      log.put(key, day)
      val old = log.keys().asSequence().toList().sorted().dropLast(14)
      old.forEach { log.remove(it) }
      p.edit().putString("nudgeLog", log.toString()).apply { if (back) remove("nudgedAt") else putLong("nudgedAt", now) }.apply()
    }
    /** Per message: shown, and how often it sent you back to study. Kept on this phone; used to pick messages. */
    fun noteLine(c: Context, id: String, worked: Boolean) {
      val p = prefs(c)
      val st = JSONObject(p.getString("lineStats", "{}")!!)
      val a = st.optJSONArray(id) ?: org.json.JSONArray(listOf(0, 0))
      if (worked) a.put(1, a.getInt(1) + 1) else a.put(0, a.getInt(0) + 1)
      st.put(id, a)
      p.edit().putString("lineStats", st.toString()).apply { if (worked) remove("lastLine") else putString("lastLine", id) }.apply()
    }
    /** A gentle note (not a card), at most two a day. */
    fun praise(c: Context, title: String, text: String): Boolean {
      val p = prefs(c)
      val today = dayKey(System.currentTimeMillis())
      val n = if (p.getString("praiseDay", "") == today) p.getInt("praiseCount", 0) else 0
      if (n >= 2) return false
      p.edit().putString("praiseDay", today).putInt("praiseCount", n + 1).apply()
      channels(c).notify(NUDGE + 2, Notification.Builder(c, "praise").setSmallIcon(R.drawable.mirror_eye).setContentTitle(title).setContentText(text)
        .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open(c)).setAutoCancel(true).build())
      return true
    }
    /** The weekly summary: Sunday from 19:00, once a week, with the words the app worked out (setNudgeFacts). */
    fun weekly(c: Context) {
      val cal = java.util.Calendar.getInstance()
      if (cal.get(java.util.Calendar.DAY_OF_WEEK) != java.util.Calendar.SUNDAY || cal.get(java.util.Calendar.HOUR_OF_DAY) < 19) return
      val p = prefs(c)
      val today = dayKey(System.currentTimeMillis())
      if (p.getString("weeklySent", "") == today) return
      val w = JSONObject(p.getString("facts", "{}")!!).optJSONObject("weekly") ?: return
      // A summary from an old opening of the app is a stale or partial week.
      if (JSONObject(p.getString("facts", "{}")!!).optString("day") < dayKey(System.currentTimeMillis() - 2 * 86_400_000L)) return
      p.edit().putString("weeklySent", today).apply()
      val text = w.optString("text")
      channels(c).notify(NUDGE + 3, Notification.Builder(c, "praise").setSmallIcon(R.drawable.mirror_eye).setContentTitle(w.optString("title", "Your week"))
        .setContentText(text).setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open(c)).setAutoCancel(true).build())
    }
    /** "3 days in a row within your limit": once a day from 07:00, from what the app worked out (setNudgeFacts). */
    fun streakNote(c: Context) {
      val p = prefs(c)
      val now = System.currentTimeMillis()
      val today = dayKey(now)
      if (p.getString("streakNoted", "") == today || java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY) < 7) return
      val f = JSONObject(p.getString("facts", "{}")!!)
      val days = if (f.optString("day") == today) f.optInt("streak") else 0
      p.edit().putString("streakNoted", today).apply()
      if (days >= 1) praise(c, "$days day${if (days == 1) "" else "s"} in a row", "${if (days == 1) "Yesterday you stayed" else "You've stayed"} within your daily limit. Keep it going today.")
    }
    fun nudgeLog(c: Context): String = prefs(c).getString("nudgeLog", "{}")!!

    /** True when the app in front is a streaming app (Netflix and the like): a break offered there lasts an hour. */
    private fun streaming(c: Context): Boolean {
      val pkg = try { Usage.spans(c, System.currentTimeMillis() - 60_000, System.currentTimeMillis()).lastOrNull()?.pkg } catch (e: Exception) { null } ?: return false
      val list = prefs(c).getString("config", null)?.let { JSONObject(it).optJSONObject("phone")?.optJSONArray("streaming") } ?: return false
      return (0 until list.length()).any { list.getString(it) == pkg }
    }
    private fun setIntent(c: Context, streaming: Boolean = false) {
      val ms = if (streaming) 60 * 60_000L else prefs(c).getString("config", null)?.let { JSONObject(it).getJSONObject("spec").getJSONObject("nudge").getLong("intentMin") * 60_000 } ?: 1_200_000
      prefs(c).edit().putLong("intentUntil", System.currentTimeMillis() + ms).apply()
    }

    /** Minutes of break a nudge offers (breakOffer in shared/src/breaks.ts): always 30, even past the day's 2 hours. */
    /** The longest break a nudge's wheel offers (shared/src/breaks.ts breakOffer). */
    private fun offer(c: Context) = 30 // always a break on offer: Mirror guides, it doesn't enforce (breakOffer)
    /** Your laptop's and computer's time-wasting today (from their live notes), so a nudge says the same total as the widget. */
    private fun othersWaste(c: Context, today: String): Int =
      JSONObject(prefs(c).getString("othersToday", "{}")!!).takeIf { it.optString("day") == today }?.optInt("waste") ?: 0
    /** The notification has no room for a wheel: 15 minutes, or what's left. */
    /** What the notification's break button starts: an hour on films, otherwise 15 minutes (or what's left). */
    private fun pauseMin(c: Context) = if (streaming(c)) Breaks.now(c) else minOf(15, offer(c))
    /** That button on the notification: a break, or just no nudges for a while once today's breaks are used up. */
    private fun pause(c: Context) { val min = pauseMin(c); if (min > 0) Breaks.start(c, min) }

    /** The card over the current app when allowed, otherwise a pop-up notification. */
    /** Another device (laptop, computer) nudged you in the last 2 minutes: one nudge is enough. */
    private fun nudgedElsewhere(c: Context): Boolean =
      Build.VERSION.SDK_INT >= 26 && Cloud.linked(c) && try { Live.nudgedElsewhere(Cloud.read(c), System.currentTimeMillis()) } catch (e: Exception) { false }
    /** "This is study": this visit to the app, until you've been away from it two minutes. Rules are made in Teach Mirror. */
    fun markStudy(c: Context, pkg: String) {
      val now = System.currentTimeMillis()
      Usage.noteVisit(c, pkg, now)
      visitPkg = pkg; visitAt = now
      prefs(c).edit().remove("wasteSince").apply()
    }
    @Volatile private var visitPkg: String? = null
    @Volatile private var visitAt = 0L
    private fun studying(pkg: String?, now: Long) = pkg != null && pkg == visitPkg && now - visitAt < Sort.VISIT_GAP
    private fun front(c: Context): String? = if (Usage.allowed(c)) Usage.spans(c, System.currentTimeMillis() - 60_000, System.currentTimeMillis()).lastOrNull()?.pkg else null

    fun nudge(c: Context, test: Boolean, title: String = "Taking a break?", text: String = "You've been scrolling for a while.", back: String? = null, backName: String? = null, line: String? = null) {
      if (!test && Games.quiet(c)) { held(c, "scroll", "playing a game"); return }
      // Reading the other devices' notes also tells the phone of a break started on one of them.
      if (!test && nudgedElsewhere(c)) { held(c, "scroll", "another device nudged you just now"); return }
      if (!test && Breaks.on(c)) { held(c, "scroll", "on a break"); return }
      if (!test && !budget(c)) { held(c, "scroll", "three nudges in the last hour"); return }
      if (!test) prefs(c).edit().putLong("liveNudgedAt", System.currentTimeMillis()).apply()
      val here = if (test) null else front(c)
      if (!test) logNudge(c, back = false)
      if (!test && line != null) noteLine(c, line, worked = false)
      if (Card.show(c, title, text, back, backName, test, study = here?.let { { markStudy(c, it) } }, breakMax = offer(c), breakNow = if (!test && streaming(c)) Breaks.now(c) else 0, onBreak = { if (!test) Breaks.start(c, it) }) { if (!test) setIntent(c, streaming(c)) }) return
      val b = Notification.Builder(c, "nudge").setSmallIcon(R.drawable.mirror_eye)
        .setContentTitle(if (test) "Mirror (test)" else "Mirror")
        .setContentText("$title $text")
        .setContentIntent(open(c)).setAutoCancel(true)
      if (!test) {
        val on = PendingIntent.getService(c, 1, Intent(c, WatchService::class.java).setAction(INTENT), PendingIntent.FLAG_IMMUTABLE)
        // No "Not now": the way past a nudge is closing the app, a break, or ("This is study").
        pauseMin(c).let { if (it > 0) b.addAction(Notification.Action.Builder(null, "I'm on a break ($it min)", on).build()) }
        if (here != null) {
          val st = PendingIntent.getService(c, 2, Intent(c, WatchService::class.java).setAction(STUDY).putExtra("pkg", here), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
          b.addAction(Notification.Action.Builder(null, "This is study", st).build())
        }
      }
      channels(c).notify(NUDGE, b.build())
    }
  }

  private lateinit var thread: HandlerThread
  private lateinit var handler: Handler
  private val tick = object : Runnable {
    override fun run() {
      try { check() } catch (e: Exception) { Log.e("Mirror", "Check failed", e) }
      try { limitCheck() } catch (e: Exception) { Log.w("Mirror", "Limit check failed", e) }
      try { OffStudy.minute(this@WatchService); evening() } catch (e: Exception) { Log.w("Mirror", "Off-screen study failed", e) }
      // Auto sync while the phone is in use (SyncTask decides whether one is due).
      if (getSystemService(android.os.PowerManager::class.java).isInteractive) SyncTask.kick(this@WatchService)
      try { cameraCheck() } catch (e: Exception) { Log.w("Mirror", "Camera check failed", e) }
      // The home-screen widget, and on Sunday evening the weekly summary.
      try { if (getSystemService(android.os.PowerManager::class.java).isInteractive) MirrorWidget.refresh(this@WatchService); weekly(this@WatchService) } catch (e: Exception) { Log.w("Mirror", "Widget or summary failed", e) }
      try { weeklyReport() } catch (e: Exception) { Log.w("Mirror", "Weekly report ask failed", e) }
      handler.postDelayed(this, 60_000)
    }
  }
  private val quick = object : Runnable {
    override fun run() {
      if (now30()) try { cameraCheck() } catch (e: Exception) { Log.w("Mirror", "Camera check failed", e) }
      try { switchCheck() } catch (e: Exception) { Log.e("Mirror", "Switch check failed", e) }
      try { if (Breaks.justEnded(this@WatchService)) breakOver() } catch (e: Exception) { Log.w("Mirror", "Break end failed", e) }
      try { tellOthers() } catch (e: Exception) { Log.e("Mirror", "Live status failed", e) }
      try { Breaks.idle(this@WatchService, wasteNow) } catch (e: Exception) { Log.w("Mirror", "Break check failed", e) }
      // While games are locked, look more often, so a reopened game closes at once.
      handler.postDelayed(this, if (Games.locked(this@WatchService)) 2_000 else 5_000)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = true
    thread = HandlerThread("mirror-watch").apply { start() }
    handler = Handler(thread.looper)
    if (!prefs(this).contains("lecturesFrom")) prefs(this).edit().putLong("lecturesFrom", System.currentTimeMillis()).apply()
    // Putting the phone down is the natural moment to send the latest, like stepping away from the laptop.
    registerReceiver(screenOff, android.content.IntentFilter(Intent.ACTION_SCREEN_OFF))
  }
  private val screenOff = object : android.content.BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { SyncTask.kick(c, soon = true) }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    channels(this)
    // The text says what is true: camera checks only run when Android let the camera type start.
    fun note(text: String) = Notification.Builder(this, "watch").setSmallIcon(R.drawable.mirror_eye)
      .setContentTitle("Mirror is watching the scroll").setContentText(text).setContentIntent(open(this)).setOngoing(true).build()
    // The camera type is only allowed when started while Mirror is on screen (Android's rule); otherwise it waits
    // until the next time you open Mirror, and camera checks pause until then.
    val withCamera = cameraEvery(this) > 0 && ContextCompat.checkSelfPermission(this, android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED
    val on = note(if (withCamera) "Camera checks every ${cameraEvery(this)} min while the screen is on. Nothing is recorded." else "Nudge checks stay on this phone.")
    val waiting = note("Camera checks wait until you open Mirror. Nothing is recorded.")
    cameraReady = false
    if (Build.VERSION.SDK_INT >= 34) {
      if (withCamera) try { startForeground(WATCH, on, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA); cameraReady = true }
      catch (e: Exception) { Log.i("Mirror", "Camera checks wait until Mirror is opened"); startForeground(WATCH, waiting, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) }
      else startForeground(WATCH, on, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else if (Build.VERSION.SDK_INT >= 30 && withCamera) { startForeground(WATCH, on, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA); cameraReady = true }
    else { startForeground(WATCH, on); cameraReady = withCamera }
    prefs(this).edit().putBoolean("cameraPaused", withCamera && !cameraReady).apply()
    if (!prefs(this).getBoolean("on", false)) { stopSelf(); return START_NOT_STICKY }
    if (intent?.action == INTENT) {
      pause(this)
      getSystemService(NotificationManager::class.java).cancel(NUDGE)
    }
    if (intent?.action == STUDY) {
      intent.getStringExtra("pkg")?.let { markStudy(this, it) }
      getSystemService(NotificationManager::class.java).cancel(NUDGE)
    }
    handler.removeCallbacks(tick)
    handler.removeCallbacks(quick)
    handler.post(tick)
    handler.postDelayed(quick, 5_000)
    return START_STICKY
  }

  // ---- Automatic camera checks ------------------------------------------------------------------
  private var camera: CameraCheck? = null
  private var cameraReady = false

  /**
   * Every few minutes (your setting, default every minute) while the screen is on: a few seconds of posture, eyes
   * and face; every 20 minutes a 20-second look that also counts blinks. Skipped during calls and whenever
   * another app has the front camera.
   */
  private fun now30() = System.currentTimeMillis() < prefs(this).getLong("followUntil", 0)

  private fun cameraCheck() {
    val every = cameraEvery(this)
    if (every <= 0 || !cameraReady || !getSystemService(android.os.PowerManager::class.java).isInteractive || Games.quiet(this)) return
    val audio = getSystemService(android.media.AudioManager::class.java)
    if (audio.mode == android.media.AudioManager.MODE_IN_CALL || audio.mode == android.media.AudioManager.MODE_IN_COMMUNICATION) return
    val p = prefs(this)
    val now = System.currentTimeMillis()
    // While a slouch is being confirmed, every 30 seconds; otherwise your setting.
    val following = now < p.getLong("followUntil", 0)
    if (now - p.getLong("camLast", 0) < (if (following) 30_000L else every * 60_000L) - 3_000) return
    val cam = camera ?: CameraCheck(this).also { camera = it }
    if (cam.busy || !cam.allowed()) return
    val blink = !following && now - p.getLong("blinkLast", 0) >= 20 * 60_000L
    p.edit().putLong("camLast", now).apply { if (blink) putLong("blinkLast", now) }.apply()
    cam.run(if (blink) 20 else 8) { json -> SyncTask.look(this, json) }
  }

  override fun onDestroy() {
    running = false
    camera?.close(); camera = null
    try { unregisterReceiver(screenOff) } catch (_: Exception) {}
    thread.quit()
    super.onDestroy()
  }

  private fun engine(): Score? = prefs(this).getString("config", null)?.let { val j = JSONObject(it); Score(j.getJSONObject("spec"), j.getJSONObject("apps")) }

  private fun check() {
    if (!getSystemService(PowerManager::class.java).isInteractive || !Usage.allowed(this)) return
    val p = prefs(this)
    val now = System.currentTimeMillis()
    val s = engine() ?: return
    if (now < p.getLong("intentUntil", 0) || now - p.getLong("lastNudge", 0) < s.cooldownMs) return
    val to = now / 60_000 * 60_000
    if (Games.quiet(this)) return
    val counted = Breaks.tag(Sort.visits(Usage.spans(this, to - LOOK_BACK, to), Usage.visits(this)), Breaks.all(this)).filterNot { it.pkg.endsWith("#break") || it.pkg.endsWith("#visit") }
    if (s.doomMinutes(counted, to - LOOK_BACK, to) < s.sustain) return
    // Offer the way back to whatever you were studying, if that was recent.
    val recent = Usage.spans(this, now - 30 * 60_000, now)
    val here = recent.lastOrNull()?.pkg
    // Minutes are judged whole, so a scroll that just ended still counts: nudge only if a time-waster is in front now.
    val a = apps()
    if (here == null || studying(here, now) || (a != null && kindNow(a, here, now).kind != "waste")) return
    p.edit().putLong("lastNudge", now).apply()
    val study = recentStudy(now, here)
    // When this stretch on the app began, joining brief interruptions.
    var since = recent.lastOrNull()?.start
    if (since != null) for (sp in recent.dropLast(1).reversed()) { if (sp.pkg == here && since!! - sp.end < 3_000) since = sp.start else break }
    val m = if (a != null) message(this, kindNow(a, here, now).label.ifEmpty { "this app" }, since, a, null) else null
    nudge(this, false, m?.title ?: "Taking a break?", m?.text ?: "You've been scrolling for a while.${study?.let { " ${it.said}" } ?: ""}", study?.pkg, study?.name, m?.id)
  }


  /**
   * Daily limit (shared/src/live.ts limitReached): once a day, when time-wasting today on this phone plus what your
   * other devices reported reaches your limit, and no device has said so today. Looked at every 5 minutes.
   */
  private var limitLooked = 0L
  private fun limitCheck() {
    val now = System.currentTimeMillis()
    if (Games.quiet(this) || now - limitLooked < 5 * 60_000 || Build.VERSION.SDK_INT < 26 || !Usage.allowed(this)) return
    limitLooked = now
    val p = prefs(this)
    val goal = JSONObject(p.getString("facts", "{}")!!).optInt("goal")
    val today = dayKey(now)
    if (goal <= 0 || p.getString("limitDay", null) == today) return
    val a = apps() ?: return
    // Only over a time-waster: on the home screen or in a study app it reads like a nudge for nothing. Tried again in 5 minutes.
    val front = Usage.spans(this, now - 15 * 60_000, now).lastOrNull()
    if (front == null || front.end < now - 2_000 || kindNow(a, front.pkg, now).kind != "waste") return
    val start = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).parse(today)!!.time + 4 * 3_600_000L
    val mine = Usage.sorted(this, start, now).filter { a.kind(it.pkg, null).kind == "waste" }.sumOf { it.end - it.start } / 60_000
    val notes = if (Cloud.linked(this)) try { Cloud.read(this) } catch (e: Exception) { emptyList() } else emptyList()
    val others = notes.filter { it.optString("device") != "phone" }
    if (others.any { it.optString("limitDay") == today }) return
    val total = mine + others.filter { dayKey(it.optLong("at")) == today }.sumOf { it.optLong("wasteToday") }
    if (total < goal) return
    p.edit().putString("limitDay", today).apply()
    liveSig = ""
    val h = { m: Long -> if (m < 60) "$m minute${if (m == 1L) "" else "s"}" else "${m / 60} h ${String.format(java.util.Locale.ROOT, "%02d", m % 60)} min" }
    val text = "${h(total)} on time-wasters today across your devices: ${if (total > goal) "that's over your daily limit of" else "that's your daily limit of"} ${h(goal.toLong())}. Anything more is over it."
    if (!Card.show(this, "Daily limit reached", text, null, null, false, choices = listOf(Card.Choice("OK", true, false) {}), look = "break") {})
      channels(this).notify(NUDGE + 2, Notification.Builder(this, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle("Daily limit reached").setContentText(text).setContentIntent(open(this)).setAutoCancel(true).build())
  }

  private class Study(val pkg: String, val name: String, val said: String)
  /** The study app you were last really in, if it was in the last 15 minutes and isn't the app in front now. */
  private fun recentStudy(now: Long, notPkg: String?): Study? {
    val p = prefs(this)
    val pkg = p.getString("studyPkg", null) ?: return null
    val at = p.getLong("studyAt", 0)
    if (pkg == notPkg || now - at > 15 * 60_000) return null
    val min = ((now - at) / 60_000).toInt()
    val ago = if (min < 2) "a moment ago" else "$min minutes ago"
    return Study(pkg, p.getString("studyName", "studying")!!, "You were ${p.getString("studyWhat", "studying")} $ago.")
  }

  /** What the app in front is right now: the visit's tag (YouTube, "Depends" apps) and the playing title, like the minutes counted. */
  private fun kindNow(a: Apps, pkg: String, now: Long = System.currentTimeMillis()): Act {
    // One read of the sorted usage log per 5-second tick, shared by every check (it is not cheap).
    if (now - sortedAt > 4_000) { sortedSpans = Usage.sorted(this, now - 30 * 60_000, now); sortedAt = now }
    val tagged = sortedSpans.lastOrNull { it.pkg.substringBefore('#') == pkg }?.pkg?.takeUnless { it.endsWith("#break") } ?: pkg
    val title = if (pkg == a.videoApp) MediaWatch.title(this, pkg) else null
    // A lecture title on screen beats the "#waste" tail Sort adds after the last noted lecture.
    return a.kind(if (title != null && tagged.endsWith("#waste")) pkg else tagged, title)
  }
  private var sortedAt = 0L
  private var sortedSpans: List<Span> = emptyList()

  private fun apps(): Apps? = prefs(this).getString("config", null)?.let { val j = JSONObject(it); if (j.has("phone")) Apps(j.getJSONObject("phone"), j.getJSONObject("apps"), j.optJSONObject("rules") ?: JSONObject()) else null }

  /**
   * Every 5 seconds: has the person been on a time-waster for 25 seconds since arriving there?
   * Looks at the last 15 minutes of app switches; app names stay in memory.
   */
  private fun switchCheck() {
    val p = prefs(this)
    if (!getSystemService(PowerManager::class.java).isInteractive || !Usage.allowed(this)) return
    val a = apps() ?: return
    val spec = JSONObject(p.getString("config", "{}")!!).getJSONObject("spec")
    val now = System.currentTimeMillis()
    val spans = Usage.spans(this, now - 15 * 60_000, now)
    val cur = spans.lastOrNull() ?: return
    // The card stays over whatever comes next, so a nudge you swiped away from sat on the home screen.
    if (Card.showing == "scroll" && cur.pkg != packageName && kindNow(a, cur.pkg, now).kind != "waste") Card.leftApp(this)
    if (cur.end < now - 2_000 || cur.pkg == packageName) return
    // Games: ask how long first, stay quiet while you play, then time's up. No other nudges for games.
    // Reopened during the lock: close it again, without stacking cards.
    val locked = Breaks.lockedPkg(this, cur.pkg)
    if (locked > 0 && cur.pkg != packageName) {
      if (Card.showing != "break") lockCard(cur.pkg, Breaks.lockedText(appName(cur.pkg), locked))
      return
    }
    if (Games.isGame(this, cur.pkg)) { Games.check(this, cur.pkg, cur.start); return }
    if (studying(cur.pkg, now)) { visitAt = now; return }
    val act = a.kind(cur.pkg, if (cur.pkg == a.videoApp) MediaWatch.title(this, cur.pkg) else null)
    if (cur.pkg == a.videoApp && act.kind == "study") Usage.noteLecture(this, now)
    // Praise: left a time-waster for study on your own (5+ minutes there, no nudge in the last 5).
    // Counts only time actually there: a gap of 2+ minutes (screen off, overnight) starts a new stretch.
    val wasteSince = p.getLong("wasteSince", 0)
    val wasteLast = p.getLong("wasteLast", 0)
    val fresh = now - wasteLast < 2 * 60_000
    if (act.kind == "waste") p.edit().putLong("wasteSince", if (wasteSince == 0L || !fresh) now else wasteSince).putLong("wasteLast", now).putString("wasteApp", appName(cur.pkg)).apply()
    if (act.kind == "study" && wasteSince > 0) {
      p.edit().putLong("wasteSince", 0).apply()
      val min = (wasteLast - wasteSince) / 60_000
      if (fresh && min >= 5 && now - p.getLong("nudgedAt", 0) >= 5 * 60_000) praise(this, "Nice. You did that yourself.", "You left ${p.getString("wasteApp", "the time-waster")} after $min minutes and went back to work, no nudge needed. That's the whole habit.")
    }
    // The streak note: once a day, from 07:00, when yesterday stayed within your limit.
    streakNote(this)
    if (act.kind == "study") {
      // The study app you were really in, for "Back to …" on the next nudge. A YouTube lecture counts.
      // A gap of over 3 minutes starts a new study run (for "you were 18 minutes into …").
      val runStart = if (now - p.getLong("studyAt", 0) > 3 * 60_000) now else p.getLong("studyStart", now)
      p.edit().putLong("studyStart", runStart).putString("studyPkg", cur.pkg).putString("studyName", a.studyName(cur.pkg) ?: "YouTube")
        .putString("studyWhat", if (cur.pkg == a.videoApp) "watching a lecture on YouTube" else "in ${a.studyName(cur.pkg)}").putLong("studyAt", now).apply()
      // Back to study within 3 minutes of a nudge: the nudge worked.
      val nudgedAt = p.getLong("nudgedAt", 0)
      if (nudgedAt > 0 && now - nudgedAt <= 3 * 60_000) logNudge(this, back = true)
    }
    if (!p.getBoolean("alerts", true)) return
    if (Breaks.on(this)) { if (act.kind == "waste") held(this, "switch", "on a break"); return }
    // Arrival: where this app's run began, joining brief interruptions such as the notification shade.
    var since = cur.start
    for (s in spans.dropLast(1).reversed()) { if (s.pkg == cur.pkg && since - s.end < 3_000) since = s.start else break }
    if (now - since < spec.getLong("switchAlertSec") * 1000 || p.getLong("alertedSince", 0) == since) return
    if (act.kind != "waste") return
    if (now < p.getLong("intentUntil", 0)) { held(this, "switch", "Not now, a few minutes ago"); return }
    if (now - p.getLong("lastAlert", 0) < spec.getLong("switchAlertGapMin") * 60_000) { held(this, "switch", "another nudge under 2 minutes ago"); return }
    p.edit().putLong("alertedSince", since).putLong("lastAlert", now).apply()
    val study = recentStudy(now, cur.pkg)
    // What your laptop or computer was doing says more than this phone alone.
    val elsewhere = if (study == null && Build.VERSION.SDK_INT >= 26 && Cloud.linked(this)) try { Live.cross(Cloud.read(this), now) } catch (e: Exception) { null } else null
    val was = if (study != null) " ${study.said}" else if (elsewhere != null) " $elsewhere" else ""
    val m = message(this, act.label, since, a, elsewhere)
    nudge(this, false, m?.title ?: "Taking a break?", m?.text ?: "${act.label} for ${spec.getLong("switchAlertSec")} seconds.$was", study?.pkg, study?.name, m?.id)
  }

  // ---- Live status for your other devices -----------------------------------------------------
  private var liveSig = ""
  private var liveAt = 0L

  private fun appName(pkg: String) = try { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { "This app" }
  /** The "closed" card over a locked app, and the app goes away even if the card can't show. */
  private fun lockCard(pkg: String, t0: Pair<String, String>) {
    // Without the overlay permission Android won't let the phone jump home from the background, so don't say it's closed.
    val t = if (Card.allowed(this)) t0 else Pair(t0.first, t0.second.replace(" is closed until ", " is locked until ").replace(Regex("\\. Time-wasters count again from now\\.$"), ". Please close it."))
    if (!Card.show(this, t.first, t.second, null, null, false, choices = listOf(Card.Choice("OK", true, true) { Card.goHome(this) }), look = "break") {})
      channels(this).notify(NUDGE + 3, Notification.Builder(this, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle(t.first).setContentText(t.second).setContentIntent(open(this)).setAutoCancel(true).build())
    Card.sendHome(this)
  }

  private fun breakOver() {
    // The lock: the time-waster in front when a break runs out is closed for 25 minutes (never games).
    val screenOn = getSystemService(PowerManager::class.java).isInteractive
    val pkg = if (screenOn && Breaks.lockOn(this)) front(this) else null
    if (pkg != null && pkg != packageName && !Games.isGame(this, pkg) && apps()?.let { kindNow(it, pkg).kind } == "waste") {
      Breaks.lock(this, pkg)
      lockCard(pkg, Breaks.lockText(appName(pkg), System.currentTimeMillis() + Breaks.LOCK_MS))
      return
    }
    val title = "Break's over"
    val text = "Hope that helped. Time-wasters count again from now."
    if (getSystemService(PowerManager::class.java).isInteractive && Card.show(this, title, text, null, null, false, choices = listOf(Card.Choice("OK", true, false) {}), look = "break") {}) return
    channels(this).notify(NUDGE + 3, Notification.Builder(this, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle(title).setContentText(text).setContentIntent(open(this)).setAutoCancel(true).build())
  }

  /**
   * Once a day, 20:00-22:00: if today's study is under an hour and the phone sat unused for 45+ minutes at a stretch
   * (08:00-22:00), ask whether that was off-screen study. The app lists the stretches; nothing counts unless ticked.
   */
  private fun evening() {
    val now = System.currentTimeMillis()
    val cal = java.util.Calendar.getInstance().apply { timeInMillis = now }
    val h = cal.get(java.util.Calendar.HOUR_OF_DAY)
    val p = prefs(this)
    if (h !in 20..21 || p.getString("eveningAsked", "") == dayKey(now) || !p.getBoolean("eveningAsk", true) || !Usage.allowed(this)) return
    val a = apps() ?: return
    val from = cal.apply { set(java.util.Calendar.HOUR_OF_DAY, 8); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0) }.timeInMillis
    val spans = Usage.sorted(this, from - 6 * 3_600_000L, now)
    val study = spans.filter { it.end > from && a.kind(it.pkg, null).kind == "study" }.sumOf { it.end - maxOf(it.start, from) } / 60_000 + OffStudy.today(this)
    if (study >= 60 || OffStudy.now(this)?.running == true) return
    var at = from
    var free = false
    for (sp in spans.sortedBy { it.start } + Span("", now, now)) { if (sp.start - at >= 45 * 60_000) free = true; at = maxOf(at, sp.end) }
    if (!free) return
    p.edit().putString("eveningAsked", dayKey(now)).apply()
    val text = "Your phone sat unused for long stretches today. If you were studying from books or notes then, Mirror can count it."
    val open = PendingIntent.getActivity(this, 8, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    channels(this).notify(NUDGE + 7, Notification.Builder(this, "nudge").setSmallIcon(R.drawable.mirror_eye).setContentTitle("Studied off-screen today?").setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build())
  }

  /** Sunday evening: offer the weekly report on WhatsApp (WeeklyAsk decides when). Only when signed in: the report is sent through the account. */
  private fun weeklyReport() {
    if (!WeeklyAsk.ON) return
    val p = prefs(this)
    val now = System.currentTimeMillis()
    val ask = WeeklyAsk.due(now, p.getLong("reportMadeAt", 0), p.getLong("reportShownAt", 0), p.getBoolean("reportOn", true))
    if (ask == WeeklyAsk.Ask.NONE || !Cloud.linked(this)) return
    val title = "Your week is ready"
    val text = "See it on WhatsApp: your days, nights and next week's challenge."
    if (ask == WeeklyAsk.Ask.CARD) {
      // Like the daily-limit card: only over a time-waster, never over study or the home screen.
      val a = apps() ?: return
      if (!getSystemService(PowerManager::class.java).isInteractive || Breaks.on(this)) return
      val front = Usage.spans(this, now - 15 * 60_000, now).lastOrNull()
      if (front == null || front.end < now - 2_000 || kindNow(a, front.pkg, now).kind != "waste") return
      if (Card.show(this, title, text, null, null, false, choices = listOf(Card.Choice("Get my report", true, true) { WeeklyAsk.open(this) }, Card.Choice("Later", false, false) {}), look = "report") {})
        p.edit().putLong("reportShownAt", now).apply()
      return
    }
    p.edit().putLong("reportShownAt", now).apply()
    val tap = PendingIntent.getActivity(this, 9, Intent(this, ReportActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    channels(this).notify(NUDGE + 8, Notification.Builder(this, "praise").setSmallIcon(R.drawable.mirror_eye).setContentTitle(title).setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(tap).setAutoCancel(true).build())
  }

  /** Whether a time-waster is in front now (null: screen off or unknown), for ending a break you've left (Breaks.idle). */
  private var wasteNow: Boolean? = null
  /** Publishes what the phone is doing when it changes, every two minutes while in use, and "away" when the screen goes off. */
  private fun tellOthers() {
    wasteNow = null
    if (Build.VERSION.SDK_INT < 26 || !Usage.allowed(this)) return
    val a = apps() ?: return
    val now = System.currentTimeMillis()
    val on = getSystemService(PowerManager::class.java).isInteractive
    val spans = if (on) Usage.spans(this, now - 15 * 60_000, now) else emptyList()
    val cur = spans.lastOrNull()?.takeIf { it.end >= now - 2_000 && it.pkg != packageName }
    val raw = if (!on) Act("away", "") else cur?.let { if (studying(it.pkg, now)) a.kind("${it.pkg}#visit", null) else if (Games.isGame(this, it.pkg)) a.kind("${it.pkg}#game", null) else kindNow(a, it.pkg, now) } ?: Act("other", "")
    wasteNow = if (on) raw.kind == "waste" else null
    val act = if (on && cur != null && raw.kind != "study" && Breaks.on(this)) Act("other", "On a break") else raw
    // Off-screen study: what's in front pauses it (works signed out too, on this phone alone).
    OffStudy.step(this, if (act.kind == "away") null else if (act.kind == "study" || act.kind == "waste") act.kind else "other")
    if (!Cloud.linked(this)) return
    val off = OffStudy.liveJson(this)
    val sig = "${act.kind}|${act.label}|${Breaks.json(this)}|${off?.let { JSONObject(it.toString()).apply { remove("at") } }}"
    val nudgedAt = prefs(this).getLong("liveNudgedAt", 0)
    if (sig == liveSig && nudgedAt <= liveAt && (act.kind == "away" || now - liveAt < Live.HEARTBEAT_MS)) return
    liveSig = sig; liveAt = now
    // Minutes on time-wasters since 04:00, so the laptop can say how long you were away.
    val day = java.util.Calendar.getInstance().apply {
      timeInMillis = now; if (get(java.util.Calendar.HOUR_OF_DAY) < 4) add(java.util.Calendar.DATE, -1)
      set(java.util.Calendar.HOUR_OF_DAY, 4); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
    }.timeInMillis
    val today = Usage.sorted(this, day, now)
    val waste = today.filter { a.kind(it.pkg, null).kind == "waste" }.sumOf { it.end - it.start } / 60_000
    val study = today.filter { a.kind(it.pkg, null).kind == "study" }.sumOf { it.end - it.start } / 60_000
    Cloud.publish(this, org.json.JSONObject().put("live", 1).put("device", "phone").put("kind", act.kind).put("label", act.label).put("score", 0).put("wasteToday", waste).put("studyToday", study + OffStudy.today(this)).put("at", now)
      .put("breaks", Breaks.json(this))
      .apply { prefs(this@WatchService).getLong("wasteAt", 0).takeIf { it > 0 }?.let { put("wasteAt", it) } }
      .apply { if (off != null) put("offStudy", off) }
      .apply { if (nudgedAt > 0) put("nudgedAt", nudgedAt); prefs(this@WatchService).getString("limitDay", null)?.let { put("limitDay", it) } })
    // Hear of a session started, stopped or paused on another device.
    if (on) try { Cloud.read(this) } catch (e: Exception) { Log.w("Mirror", "Live read failed", e) }
  }
}
