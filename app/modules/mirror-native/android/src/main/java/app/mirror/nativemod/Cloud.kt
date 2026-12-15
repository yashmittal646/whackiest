package app.mirror.nativemod

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The phone's background link to your account, for live status only: publishing what the phone is doing and
 * reading what the laptop is doing, while the app itself is closed. The ONLY Kotlin file allowed to use the
 * network; the build fails otherwise. Records are sealed exactly as shared/src/vault.ts does, so either side
 * can open what the other wrote.
 */
object Seal {
  // Java's Base64 (Android 8+), so these can be checked in plain JVM tests against shared/live-vectors.json.
  private fun raw(s: String): ByteArray = java.util.Base64.getDecoder().decode(s)
  private fun b64(b: ByteArray): String = java.util.Base64.getEncoder().encodeToString(b)

  /** Same as recordId(): the first 16 bytes of HMAC-SHA256(key, "mirror-record:" + name), as hex. */
  fun recordId(key: String, name: String): String {
    val m = Mac.getInstance("HmacSHA256")
    m.init(SecretKeySpec(raw(key), "HmacSHA256"))
    return m.doFinal("mirror-record:$name".toByteArray()).copyOf(16).joinToString("") { "%02x".format(it) }
  }

  /** Same as sealRecord(): JSON padded to 1024 characters, AES-GCM, bound to "user:id". */
  fun seal(key: String, userId: String, id: String, json: String): String {
    val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(raw(key), "AES"), GCMParameterSpec(128, iv))
    c.updateAAD("$userId:$id".toByteArray())
    return b64(iv + c.doFinal(json.padEnd(1024).toByteArray()))
  }

  fun open(key: String, userId: String, id: String, sealed: String): String {
    val b = raw(sealed)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, SecretKeySpec(raw(key), "AES"), GCMParameterSpec(128, b.copyOfRange(0, 12)))
    c.updateAAD("$userId:$id".toByteArray())
    return String(c.doFinal(b.copyOfRange(12, b.size)))
  }
}

object Cloud {
  private const val ALIAS = "mirror-cloud"
  private fun prefs(c: Context) = c.getSharedPreferences("cloud", Context.MODE_PRIVATE)

  /** The data key is kept encrypted by a key that never leaves the Android Keystore. */
  private fun keystoreKey(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    g.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    return g.generateKey()
  }
  private fun lock(plain: String): String {
    val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, keystoreKey())
    return Base64.encodeToString(c.iv + c.doFinal(plain.toByteArray()), Base64.NO_WRAP)
  }
  private fun unlock(locked: String): String {
    val b = Base64.decode(locked, Base64.NO_WRAP)
    val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, b.copyOfRange(0, 12)))
    return String(c.doFinal(b.copyOfRange(12, b.size)))
  }

  /** From the app: { url, apikey, key, session: { access, refresh, expiresAt, userId, email } }. */
  @Synchronized fun set(c: Context, json: String) {
    val j = JSONObject(json)
    val key = j.getString("key")
    j.remove("key")
    // The app may hand over a sign-in it read before the background refreshed it: the newer one wins.
    val mine = session(c)?.let { JSONObject(it) }
    val given = j.getJSONObject("session")
    if (mine != null && mine.optString("userId") == given.optString("userId") && mine.optLong("expiresAt") > given.optLong("expiresAt")) j.put("session", mine)
    prefs(c).edit().putString("account", j.toString()).putString("key", lock(key)).apply()
  }
  @Synchronized fun clear(c: Context) = prefs(c).edit().clear().apply()
  fun signedIn(c: Context) = prefs(c).contains("account")
  /** The session as the background last left it, so the app can pick up a token refreshed here. */
  fun session(c: Context): String? = prefs(c).getString("account", null)?.let { JSONObject(it).optJSONObject("session")?.toString() }

  private class Account(val url: String, val apikey: String, val key: String, val session: JSONObject)
  private fun account(c: Context): Account? {
    val p = prefs(c)
    val j = JSONObject(p.getString("account", null) ?: return null)
    return try { Account(j.getString("url"), j.getString("apikey"), unlock(p.getString("key", "")!!), j.getJSONObject("session")) } catch (e: Exception) { null }
  }

  private fun call(url: String, apikey: String, method: String, token: String?, body: String?, prefer: String? = null): String {
    val h = URL(url).openConnection() as HttpURLConnection
    h.requestMethod = method; h.connectTimeout = 15000; h.readTimeout = 15000; h.instanceFollowRedirects = false
    h.setRequestProperty("apikey", apikey); h.setRequestProperty("content-type", "application/json")
    if (token != null) h.setRequestProperty("authorization", "Bearer $token")
    if (prefer != null) h.setRequestProperty("prefer", prefer)
    if (body != null) { h.doOutput = true; h.outputStream.use { it.write(body.toByteArray()) } }
    val code = h.responseCode
    val text = (if (code < 400) h.inputStream else h.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
    h.disconnect()
    if (code >= 400) throw IllegalStateException("Sync server said $code")
    return text
  }

  /**
   * A session good for at least a minute, refreshing it here if needed. Refresh tokens work once (using one twice signs
   * you out), so this is the only place on the phone that refreshes: under a lock, from the latest saved session.
   */
  @Synchronized private fun fresh(c: Context, a: Account): String {
    val latest = JSONObject(session(c) ?: throw IllegalStateException("Signed out"))
    for (k in latest.keys()) a.session.put(k, latest.get(k))
    if (a.session.getLong("expiresAt") - System.currentTimeMillis() > 60_000) return a.session.getString("access")
    val r = JSONObject(call("${a.url}/auth/v1/token?grant_type=refresh_token", a.apikey, "POST", null, JSONObject().put("refresh_token", a.session.getString("refresh")).toString()))
    a.session.put("access", r.getString("access_token")).put("refresh", r.getString("refresh_token")).put("expiresAt", System.currentTimeMillis() + r.optLong("expires_in", 3600) * 1000)
    val p = prefs(c)
    p.edit().putString("account", JSONObject(p.getString("account", "{}")!!).put("session", a.session).toString()).apply()
    return a.session.getString("access")
  }

  /** For the app: the session, refreshed if needed, as JSON. Null when not signed in here. */
  fun freshSession(c: Context): String? = account(c)?.let { fresh(c, it); it.session.toString() }

  fun linked(c: Context) = prefs(c).contains("account")

  fun publish(c: Context, live: JSONObject) {
    val a = account(c) ?: return
    val token = fresh(c, a)
    val user = a.session.getString("userId")
    val id = Seal.recordId(a.key, "live:${live.getString("device")}")
    val row = JSONObject().put("user_id", user).put("id", id).put("data", Seal.seal(a.key, user, id, live.toString()))
    call("${a.url}/rest/v1/records?on_conflict=user_id,id", a.apikey, "POST", token, JSONArray().put(row).toString(), "resolution=merge-duplicates,return=minimal")
  }

  /** Every device's latest live note. */
  fun read(c: Context): List<JSONObject> {
    val a = account(c) ?: return emptyList()
    val token = fresh(c, a)
    val user = a.session.getString("userId")
    val ids = listOf("browser", "desktop", "phone").map { Seal.recordId(a.key, "live:$it") }
    val rows = JSONArray(call("${a.url}/rest/v1/records?select=id,data&id=in.(${ids.joinToString(",")})", a.apikey, "GET", token, null))
    val notes = (0 until rows.length()).mapNotNull { i ->
      val r = rows.getJSONObject(i)
      try { JSONObject(Seal.open(a.key, user, r.getString("id"), r.getString("data"))).takeIf { it.optInt("live") == 1 } } catch (e: Exception) { null }
    }
    Breaks.learn(c, notes)
    OffStudy.learn(c, notes)
    MirrorWidget.learn(c, notes)
    return notes
  }
}
