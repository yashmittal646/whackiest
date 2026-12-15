package app.mirror.nativemod

import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as "a break ends after 2 minutes away" in shared/test/breaks.test.ts. */
class BreaksTest {
  private val noon = 1_765_000_000_000L
  private val min = 60_000L
  private val b = listOf(Pair(noon, noon + 56 * min))

  @Test fun endsAfterTwoMinutesAway() {
    assertEquals(false, Breaks.away(b, noon + min, 0, noon + 2 * min))
    assertEquals(true, Breaks.away(b, noon + 10 * min, 0, noon + 12 * min))
    assertEquals(true, Breaks.away(b, noon + 10 * min, 0, noon + 44 * min))
    assertEquals(false, Breaks.away(b, 0, 0, noon + min))
    assertEquals(false, Breaks.away(b, noon + 10 * min, noon + 40 * min, noon + 44 * min))
    assertEquals(false, Breaks.away(emptyList(), 0, 0, noon + 44 * min))
  }
  @Test fun twoHourBreaksAreKept() {
    assertEquals(1, Breaks.parse(org.json.JSONArray("[[$noon, ${noon + 120 * min}]]")).size)
  }
  @Test fun filmsBreakIsCappedByWhatIsLeft() {
    assertEquals(60, Breaks.cap(120))
    assertEquals(20, Breaks.cap(20))
    assertEquals(0, Breaks.cap(0))
  }
  @Test fun lockEndsExactlyAndCoversOneApp() {
    val until = noon + 25 * min
    assertEquals(until, Breaks.lockedAt("com.instagram.android", until, "com.instagram.android", noon + 24 * min))
    assertEquals(0L, Breaks.lockedAt("com.instagram.android", until, "com.instagram.android", until))
    assertEquals(0L, Breaks.lockedAt("com.instagram.android", until, "com.google.android.youtube", noon + min))
    assertEquals(0L, Breaks.lockedAt(null, 0, "com.instagram.android", noon))
  }
  @Test fun lockWordsMatchTheSharedOnes() {
    assertEquals("Break's over", Breaks.lockText("Instagram", noon).first)
    assert(Breaks.lockText("Instagram", noon).second.matches(Regex("Instagram is closed until \\d\\d:\\d\\d\\. Time-wasters count again from now\\.")))
    assert(Breaks.lockedText("Instagram", noon).second.matches(Regex("Instagram opens again at \\d\\d:\\d\\d\\.")))
  }
}
