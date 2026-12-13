package app.mirror.nativemod

import org.json.JSONObject

data class Act(val kind: String, val label: String)

/** The same sorting as phoneActivity in shared/src/phone.ts, from shared/phone-apps.json. */
class Apps(private val phone: JSONObject, private val categories: JSONObject, private val rules: JSONObject = JSONObject()) {
  private val study = phone.getJSONObject("study")
  private val names = phone.getJSONObject("names")
  private val studyWords = Regex(phone.getString("studyWords"), RegexOption.IGNORE_CASE)
  private val topicWords = Regex(phone.getString("topicWords"), RegexOption.IGNORE_CASE)
  private val wasteWords = Regex(phone.getString("wasteWords"), RegexOption.IGNORE_CASE)
  val videoApp: String = phone.getString("videoApp")

  /** Same as judgeTitle in shared/src/activity.ts: "study", "waste" or "unsure". */
  fun judge(title: String, boost: Boolean = false): String {
    if (studyWords.containsMatchIn(title)) return "study"
    if (wasteWords.containsMatchIn(title)) return "waste"
    val topics = topicWords.findAll(title).map { it.value.lowercase() }.toSet().size
    return if (topics >= 2 || (topics == 1 && boost)) "study" else "unsure"
  }

  /** `tagged`: the package, with a tag from Sort.kt when the span was sorted by how the app was used. */
  fun kind(tagged: String, title: String?): Act {
    val pkg = tagged.substringBefore('#')
    val tag = tagged.substringAfter('#', "")
    val auto = rules.optString(pkg) == "auto"
    // Your corrections win (made in the app's Teach Mirror screen).
    if (tag == "visit") return Act("study", "Studying: ${names.optString(pkg, "this app")}")
    if (tag == "break" && rules.optString(pkg) != "study" && !study.has(pkg)) return Act("other", "On a break")
    if (rules.has(pkg) && !auto) return Act(rules.getString(pkg), "${names.optString(pkg).ifEmpty { study.optString(pkg).ifEmpty { "This app" } }} (your rule)")
    if (study.has(pkg)) return Act("study", "Studying: ${study.getString(pkg)}")
    if (tag == "study") return Act("study", "Learning on YouTube")
    if (tag == "game") return Act("waste", names.optString(pkg, "A game"))
    if (tag == "waste") return Act("waste", names.optString(pkg, "This app"))
    if (auto) return Act("other", "")
    if (pkg == videoApp) {
      if (title == null) return Act("other", "YouTube")
      // Only the title is visible on the phone, and unsure is not study.
      return when (judge(title)) {
        "study" -> Act("study", "Learning on YouTube")
        "waste" -> Act("waste", "YouTube: entertainment")
        else -> Act("waste", "Watching YouTube")
      }
    }
    val category = categories.optString(pkg, "neutral")
    if (category == "neutral") return Act("other", "")
    return Act(if (category == "news") "news" else "waste", names.optString(pkg, "A feed"))
  }

  fun studyName(pkg: String): String? = if (study.has(pkg)) study.getString(pkg) else null
}
