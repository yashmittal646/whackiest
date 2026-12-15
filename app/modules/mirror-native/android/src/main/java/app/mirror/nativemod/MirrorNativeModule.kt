package app.mirror.nativemod

import org.json.JSONObject

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

class MirrorNativeModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun b64(b: ByteArray): String = Base64.encodeToString(b, Base64.NO_WRAP)
  private fun raw(s: String): ByteArray = Base64.decode(s, Base64.NO_WRAP)

  override fun definition() = ModuleDefinition {
    Name("MirrorNative")

    // Crypto primitives come from Android itself. Bytes cross as base64.
    Function("random") { n: Int -> b64(ByteArray(n).also { SecureRandom().nextBytes(it) }) }

    AsyncFunction("pbkdf2") { password: String, salt: String, iterations: Int ->
      val chars = String(raw(password), Charsets.UTF_8).toCharArray()
      val spec = PBEKeySpec(chars, raw(salt), iterations, 256)
      b64(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded)
    }

    AsyncFunction("gcm") { encrypt: Boolean, key: String, iv: String, aad: String, data: String ->
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(if (encrypt) Cipher.ENCRYPT_MODE else Cipher.DECRYPT_MODE, SecretKeySpec(raw(key), "AES"), GCMParameterSpec(128, raw(iv)))
      c.updateAAD(raw(aad))
      b64(c.doFinal(raw(data)))
    }

    AsyncFunction("hmac") { key: String, data: String ->
      val m = Mac.getInstance("HmacSHA256")
      m.init(SecretKeySpec(raw(key), "HmacSHA256"))
      b64(m.doFinal(raw(data)))
    }

    Function("hasUsageAccess") { Usage.allowed(context) }

    Function("openUsageSettings") {
      context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    /** Foreground spans between two times. Returned to JS, used in memory, never stored. */
    AsyncFunction("unlocks") { from: Double, to: Double -> Usage.unlocks(context, from.toLong(), to.toLong()).map { it.toDouble() } }
    AsyncFunction("screen") { from: Double, to: Double ->
      Usage.screen(context, from.toLong(), to.toLong()).map { mapOf("start" to it.first.toDouble(), "end" to it.second.toDouble()) }
    }

    AsyncFunction("usage") { from: Double, to: Double ->
      Usage.sorted(context, from.toLong(), to.toLong()).map { mapOf("pkg" to it.pkg, "start" to it.start.toDouble(), "end" to it.end.toDouble()) }
    }

    /** Live nudges. `config` holds the scoring spec and the app categories. */
    AsyncFunction("startWatch") { config: String ->
      WatchService.prefs(context).edit().putString("config", config).putBoolean("on", true).commit()
      WatchService.start(context)
      Unit
    }
    AsyncFunction("stopWatch") { forget: Boolean ->
      val edit = WatchService.prefs(context).edit()
      (if (forget) edit.clear() else edit.putBoolean("on", false)).commit()
      WatchService.stop(context)
    }
    Function("sleepSupported") { SleepSource.supported }
    Function("sleepAllowed") { SleepSource.allowed(context) }
    AsyncFunction("sleep") { from: Double, to: Double, promise: Promise ->
      if (Build.VERSION.SDK_INT >= 34) SleepSource.read(context, from.toLong(), to.toLong(), { promise.resolve(it) }, { promise.reject("SLEEP", it, null) })
      else promise.resolve(emptyList<Any>())
    }
    View(PostureView::class) {
      Events("onLook", "onFace", "onProblem")
      Prop("mode") { view: PostureView, mode: String -> view.mode = mode }
    }
    // The background's own link to your account, for live status while the app is closed.
    Function("setCloud") { json: String -> if (Build.VERSION.SDK_INT >= 26) Cloud.set(context, json) }
    Function("clearCloud") { Cloud.clear(context) }
    Function("cloudSession") { Cloud.session(context) }
    // The sign-in, refreshed if needed. Network, so not on the UI thread.
    AsyncFunction("freshSession") { if (Build.VERSION.SDK_INT >= 26) Cloud.freshSession(context) else null }
    // Your other devices' live notes (decrypted), as a JSON list; empty when not signed in. Network, so not on the UI thread.
    AsyncFunction("liveNotes") { if (Build.VERSION.SDK_INT >= 26 && Cloud.linked(context)) org.json.JSONArray(Cloud.read(context)).toString() else "[]" }
    // "I'm on a break" (shared/src/breaks.ts).
    Function("offStart") { OffStudy.start(context) }
    Function("offStop") { OffStudy.stop(context) }
    Function("offOk") { OffStudy.ok(context) }
    /** This phone's note and the others' last notes, for the app to work out the state with shared/src/offstudy.ts. */
    Function("offNotes") { org.json.JSONArray(OffStudy.notes(context).map { OffStudy.noteJson(it) }).toString() }
    /** The session's state, worked out like shared/src/offstudy.ts (null: none). */
    Function("offState") { OffStudy.now(context)?.let { st -> org.json.JSONObject().put("s", OffStudy.json(st.s)).put("running", st.running).put("paused", st.paused ?: org.json.JSONObject.NULL).put("endAt", st.endAt ?: org.json.JSONObject.NULL).put("why", st.why ?: org.json.JSONObject.NULL).put("min", st.min).put("askAt", st.askAt ?: org.json.JSONObject.NULL).toString() } }
    Function("offDays") { OffStudy.days(context).toString() }
    Function("offAdd") { yesterday: Boolean, min: Int, screenMin: Int -> OffStudy.add(context, yesterday, min, screenMin) }
    Function("eveningAsk") { WatchService.prefs(context).getBoolean("eveningAsk", true) }
    Function("setEveningAsk") { on: Boolean -> WatchService.prefs(context).edit().putBoolean("eveningAsk", on).apply() }
    // Weekly report on WhatsApp: which nudge lines worked (shown, sent back), the Sunday card's request, the setting.
    Function("lineStats") { WatchService.prefs(context).getString("lineStats", "{}") }
    Function("takeReportAsk") { val p = WatchService.prefs(context); p.getBoolean("reportAsk", false).also { if (it) p.edit().remove("reportAsk").apply() } }
    Function("reportOn") { WatchService.prefs(context).getBoolean("reportOn", true) }
    Function("setReportOn") { on: Boolean -> WatchService.prefs(context).edit().putBoolean("reportOn", on).apply() }
    Function("markReportMade") { WatchService.prefs(context).edit().putLong("reportMadeAt", System.currentTimeMillis()).apply() }
    /** Deletes a file the app printed into its own cache (the report PDF once uploaded); nothing outside the cache. */
    Function("forgetCacheFile") { uri: String ->
      val f = java.io.File(android.net.Uri.parse(uri).path ?: "")
      if (f.canonicalPath.startsWith(context.cacheDir.canonicalPath + java.io.File.separator)) f.delete() else false
    }
    Function("breakUntil") { Breaks.until(context).toDouble() }
    Function("breakLeft") { Breaks.left(context) }
    Function("startBreak") { min: Int -> Breaks.start(context, min) }
    Function("endBreak") { Breaks.end(context) }
    Function("nudgeLog") { WatchService.nudgeLog(context) }
    Function("cameraEvery") { WatchService.cameraEvery(context) }
    Function("setCameraEvery") { min: Int -> WatchService.prefs(context).edit().putInt("cameraEvery", min).apply() }
    Function("cameraPaused") { WatchService.prefs(context).getBoolean("cameraPaused", false) }
    Function("followCamera") { until: Double -> WatchService.prefs(context).edit().putLong("followUntil", until.toLong()).apply() }
    Function("voice") { WatchService.voice(context) }
    Function("setVoice") { v: String -> WatchService.prefs(context).edit().putString("voice", v).apply() }
    Function("appNames") { json: String ->
      val pkgs = org.json.JSONArray(json)
      val out = JSONObject()
      for (i in 0 until pkgs.length()) { val p = pkgs.getString(i); try { out.put(p, context.packageManager.getApplicationLabel(context.packageManager.getApplicationInfo(p, 0)).toString()) } catch (e: Exception) { } }
      out.toString()
    }
    Function("batteryFree") { context.getSystemService(android.os.PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName) }
    Function("openBatterySettings") {
      val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, android.net.Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try { context.startActivity(ask) } catch (e: Exception) { context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
    Function("setNudgeFacts") { json: String -> WatchService.prefs(context).edit().putString("facts", json).apply(); MirrorWidget.refresh(context, force = true) }
    Function("takeLook") { val j = SyncTask.pendingLook; SyncTask.pendingLook = null; j }
    Function("card") { kind: String, title: String, text: String -> WatchService.card(context, kind, title, text) }
    // "I'm sitting fine" on a posture card: when it was pressed (0 if not), once.
    Function("takePostureFine") { val p = WatchService.prefs(context); val v = p.getLong("postureFine", 0); p.edit().remove("postureFine").apply(); v.toDouble() }
    Function("watchOn") { WatchService.prefs(context).getBoolean("on", false) }
    Function("testNudge") { WatchService.testNudge(context) }
    Function("canOverlay") { Card.allowed(context) }
    Function("openOverlaySettings") {
      context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
    Function("canSeeMedia") { MediaWatch.allowed(context) }
    Function("openMediaSettings") { context.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    Function("alertsOn") { WatchService.prefs(context).getBoolean("alerts", true) }
    Function("lockOn") { Breaks.lockOn(context) }
    Function("setLockOn") { on: Boolean -> WatchService.prefs(context).edit().putBoolean("lockAfterBreak", on).apply() }
    Function("setAlerts") { on: Boolean -> WatchService.prefs(context).edit().putBoolean("alerts", on).apply() }
  }
}
