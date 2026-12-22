import { describe, expect, it } from 'vitest'
import { buildState, CITIES, cityTimetable } from '../src/server/cities.js'
import { DEFAULT_PREFS, DEFAULT_SETTINGS } from '../src/server/settings.js'
import { localDateTime, localToInstant, TIMEZONE } from '../src/shared/time.js'

describe('bundled Irish timetable data', () => {
  it('has 28 complete cities with normal and leap-year tables', () => {
    expect(CITIES).toHaveLength(28)
    expect(CITIES.map((city) => city.id)).toContain('dublin')
    expect(CITIES.map((city) => city.id)).toContain('wexford')

    const failures: string[] = []
    for (const city of CITIES) {
      for (const year of [2026, 2028]) {
        const map = cityTimetable(city.id, year)
        if (Object.keys(map).length !== 12) failures.push(`${city.id} ${year}: months`)
        for (let month = 1; month <= 12; month++) {
          const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
          const monthMap = map[String(month)] ?? map[month]
          if (!monthMap) {
            failures.push(`${city.id} ${year}-${month}: missing month`)
            continue
          }
          const keyCount = Object.keys(monthMap).length
          if (month === 2 && year !== 2028) {
            // Non-leap February maps normally carry 28 days (Dublin keeps a
            // duplicate 29th row from the source data, never looked up).
            if (keyCount < 28) failures.push(`${city.id} ${year}-${month}: ${keyCount} days`)
          } else if (keyCount !== daysInMonth) {
            failures.push(`${city.id} ${year}-${month}: ${keyCount} days != ${daysInMonth}`)
          }
          for (let day = 1; day <= daysInMonth; day++) {
            const dayTimes = monthMap[String(day)] ?? monthMap[day]
            if (!dayTimes || dayTimes.length !== 6) {
              failures.push(`${city.id} ${year}-${month}-${day}: prayer count`)
              continue
            }
            for (const pair of dayTimes) {
              if (
                pair.length !== 2 ||
                !Number.isInteger(pair[0]) ||
                !Number.isInteger(pair[1]) ||
                pair[0] < 0 ||
                pair[0] > 23 ||
                pair[1] < 0 ||
                pair[1] > 59
              ) {
                failures.push(
                  `${city.id} ${year}-${month}-${day}: bad time ${JSON.stringify(pair)}`,
                )
              }
            }
          }
        }
      }
    }
    expect(failures.slice(0, 20)).toEqual([])
  })

  it('selects leap-year tables using the Dart/Kotlin year % 4 rule', () => {
    const normalMap = cityTimetable('dublin', 2025)
    const leapMap = cityTimetable('dublin', 2028)
    const normalFeb = normalMap[String(2)] ?? normalMap[2]!
    const leapFeb = leapMap[String(2)] ?? leapMap[2]!
    expect(Object.keys(normalFeb).length).toBeGreaterThanOrEqual(28)
    expect(Object.keys(leapFeb)).toHaveLength(29)
    // Leap-year Feb 29 has its own times; the non-leap extra row duplicates Feb 28.
    expect(normalFeb[String(29)] ?? normalFeb[29]).toEqual(normalFeb[String(28)] ?? normalFeb[28])
    expect(leapFeb[String(29)] ?? leapFeb[29]).not.toEqual(normalFeb[String(28)] ?? normalFeb[28])
  })

  it('applies the Irish DST +1 hour adjustment in summer', () => {
    const winter = buildState({
      nowMs: localToInstant({ year: 2026, month: 1, day: 15, hour: 12, minute: 0, second: 0 }),
      prefs: { ...DEFAULT_PREFS, city: 'dublin' },
      settings: structuredClone(DEFAULT_SETTINGS),
    })
    const winterMap = cityTimetable('dublin', 2026)
    const janFajr = (winterMap[String(1)] ?? winterMap[1])![String(15)]![0]!
    const winterFajrLocal = localDateTime(winter.days.today.prayers[0]!.prayerTime, TIMEZONE)
    expect(winterFajrLocal.hour).toBe(janFajr[0])
    expect(winterFajrLocal.minute).toBe(janFajr[1])
    expect(winter.days.today.prayers[4]!.prayerTime).toBeLessThan(
      winter.days.today.prayers[5]!.prayerTime,
    )

    const summer = buildState({
      nowMs: localToInstant({ year: 2026, month: 7, day: 15, hour: 12, minute: 0, second: 0 }),
      prefs: { ...DEFAULT_PREFS, city: 'dublin' },
      settings: structuredClone(DEFAULT_SETTINGS),
    })
    const summerMap = cityTimetable('dublin', 2026)
    const julFajr = (summerMap[String(7)] ?? summerMap[7])![String(15)]![0]!
    const summerFajrLocal = localDateTime(summer.days.today.prayers[0]!.prayerTime, TIMEZONE)
    expect(summerFajrLocal.hour).toBe(julFajr[0] + 1)
    expect(summerFajrLocal.minute).toBe(julFajr[1])
  })

  it('produces valid ordered prayers for every city across DST/leap/solstice dates', () => {
    const dates = [
      { year: 2026, month: 1, day: 15 },
      { year: 2026, month: 3, day: 29 }, // Dublin spring forward
      { year: 2026, month: 6, day: 26 }, // Friday / summer
      { year: 2026, month: 10, day: 25 }, // Dublin fall back
      { year: 2028, month: 2, day: 29 }, // leap day
    ]
    for (const city of CITIES) {
      for (const date of dates) {
        const nowMs = localToInstant({ ...date, hour: 12, minute: 0, second: 0 })
        const state = buildState({
          nowMs,
          prefs: { ...DEFAULT_PREFS, city: city.id },
          settings: structuredClone(DEFAULT_SETTINGS),
        })
        for (const key of ['yesterday', 'today', 'tomorrow'] as const) {
          const prayers = state.days[key].prayers
          expect(prayers, `${city.id} ${JSON.stringify(date)} ${key}`).toHaveLength(6)
          for (let i = 1; i < prayers.length; i++) {
            expect(prayers[i]!.prayerTime).toBeGreaterThan(prayers[i - 1]!.prayerTime)
          }
          for (const prayer of prayers) {
            expect(prayer.jamaahTime).toBeGreaterThanOrEqual(prayer.prayerTime)
            expect(prayer.endTime).toBeGreaterThan(prayer.prayerTime)
          }
        }
        expect(state.hijri.year).toBeGreaterThan(1400)
        expect(state.hijri.month).toBeGreaterThanOrEqual(1)
        expect(state.hijri.month).toBeLessThanOrEqual(12)
      }
    }
  })

  it('handles a city id that no longer exists by falling back to Dublin', () => {
    const state = buildState({
      nowMs: localToInstant({ year: 2026, month: 1, day: 15, hour: 12, minute: 0, second: 0 }),
      prefs: { ...DEFAULT_PREFS, city: 'atlantis' },
      settings: structuredClone(DEFAULT_SETTINGS),
    })
    expect(state.city.id).toBe('dublin')
  })
})
