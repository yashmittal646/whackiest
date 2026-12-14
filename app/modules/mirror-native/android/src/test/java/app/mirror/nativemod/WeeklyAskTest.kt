package app.mirror.nativemod

import app.mirror.nativemod.WeeklyAsk.Ask
import java.util.Calendar
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Test

class WeeklyAskTest {
  // 2026-12-13 is a Sunday.
  private fun at(day: Int, h: Int, m: Int = 0): Long {
    TimeZone.setDefault(TimeZone.getTimeZone("Asia/Kolkata"))
    return Calendar.getInstance().apply { clear(); set(2026, Calendar.DECEMBER, day, h, m) }.timeInMillis
  }

  @Test fun sundayEveningCardThenNotificationsThenNothing() {
    assertEquals(Ask.NONE, WeeklyAsk.due(at(12, 21), 0, 0, true))
    assertEquals(Ask.CARD, WeeklyAsk.due(at(13, 18, 30), 0, 0, true))
    assertEquals(Ask.NONE, WeeklyAsk.due(at(13, 18, 30), at(13, 18, 10), 0, true))
    assertEquals(Ask.NONE, WeeklyAsk.due(at(13, 20, 30), 0, at(13, 18, 30), true))
    assertEquals(Ask.NOTIFY, WeeklyAsk.due(at(13, 20, 30), 0, 0, true))
    assertEquals(Ask.NOTIFY, WeeklyAsk.due(at(14, 9, 30), 0, at(13, 20, 30), true))
    assertEquals(Ask.NONE, WeeklyAsk.due(at(14, 9, 45), 0, at(14, 9, 30), true))
    assertEquals(Ask.NONE, WeeklyAsk.due(at(14, 13), 0, 0, true))
    assertEquals(Ask.NONE, WeeklyAsk.due(at(13, 18, 30), 0, 0, false))
    assertEquals(Ask.CARD, WeeklyAsk.due(at(20, 18, 30), at(13, 19), at(13, 18, 30), true))
  }
}
