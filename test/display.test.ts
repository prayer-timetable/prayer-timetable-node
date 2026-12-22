import { describe, expect, it } from 'vitest'
import { buildState } from '../src/server/cities.js'
import { DEFAULT_PREFS, DEFAULT_SETTINGS } from '../src/server/settings.js'
import {
  computeView,
  effectiveJamaah,
  mobileOffMessageLines,
  mobileOffReasonLines,
  prayerBeginLines,
  resolveTheme,
} from '../src/shared/display.js'
import { localToInstant, TIMEZONE } from '../src/shared/time.js'
import type { PrayerSettings, Preferences } from '../src/shared/types.js'

function makeState(
  now: { year: number; month: number; day: number; hour: number; minute?: number; second?: number },
  overrides: { prefs?: Partial<Preferences>; settings?: Partial<PrayerSettings> } = {},
) {
  const nowMs = localToInstant(
    {
      year: now.year,
      month: now.month,
      day: now.day,
      hour: now.hour,
      minute: now.minute ?? 0,
      second: now.second ?? 0,
    },
    TIMEZONE,
  )
  const prefs = { ...DEFAULT_PREFS, ...overrides.prefs }
  const settings: PrayerSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...overrides.settings,
  }
  const state = buildState({ nowMs, prefs, settings })
  return { state, nowMs }
}

describe('effective jamaah and theme', () => {
  it('turns all jamaah off when noJamaah is set or none are enabled', () => {
    const settings = structuredClone(DEFAULT_SETTINGS)
    expect(effectiveJamaah(settings).jamaahOn).toBe(true)
    expect(effectiveJamaah({ ...settings, noJamaah: true }).jamaahOn).toBe(false)
    expect(
      effectiveJamaah({
        ...settings,
        jamaahPerPrayer: [false, false, false, false, false, false],
      }).jamaahOn,
    ).toBe(false)
  })

  it('uses the Dzemat theme for Bosnian when Default is selected', () => {
    const { state } = makeState({ year: 2026, month: 1, day: 15, hour: 12 })
    const dzemat = resolveTheme(state.themes, { ...DEFAULT_PREFS, locale: 'bosnian' })
    expect(dzemat.id).toBe('dzematTheme')
    const english = resolveTheme(state.themes, { ...DEFAULT_PREFS, locale: 'english' })
    expect(english.id).toBe('defaultTheme')
    expect(state.themes).toHaveLength(13)
  })
})

describe('computeView', () => {
  it('builds the six daily prayers with display switch after Isha', () => {
    const afternoon = makeState({ year: 2026, month: 1, day: 15, hour: 12 })
    const view = computeView(afternoon.state, afternoon.nowMs)
    expect(view.displayed).toHaveLength(6)
    expect(view.tomorrowMode).toBe(false)
    expect(view.isAfterIsha).toBe(false)
    expect(view.nextPrayerName).toBe('dhuhr')
    expect(view.nextIndex).toBe(2)
    expect(view.countDownMs).toBeGreaterThan(0)
    expect(view.percentage).toBeGreaterThanOrEqual(0)
    expect(view.percentage).toBeLessThanOrEqual(100)
    expect(view.translation.name).toBe('english')

    const night = makeState({ year: 2026, month: 1, day: 15, hour: 23, minute: 30 })
    const nightView = computeView(night.state, night.nowMs)
    expect(nightView.isAfterIsha).toBe(true)
    expect(nightView.tomorrowMode).toBe(true)
    expect(nightView.nextPrayerName).toBe('fajr')
    expect(nightView.nextIndex).toBe(0)
    expect(nightView.dateParts.day).toBe(15)
  })

  it('replaces Dhuhr with Jumuah on Friday and handles pending iqamah', () => {
    // 2026-06-26 is a Friday.
    const settings: Partial<PrayerSettings> = {
      jummuah1Enabled: true,
      jummuah2Enabled: true,
      jummuahTime: [13, 15],
      jummuahTime2: [14, 15],
      jummuahMinutes: 45,
    }
    const before = makeState({ year: 2026, month: 6, day: 26, hour: 12, minute: 0 }, { settings })
    const viewBefore = computeView(before.state, before.nowMs)
    expect(viewBefore.displayed).toHaveLength(7)
    expect(viewBefore.displayed[2]!.name).toBe('Jummuah 1')
    expect(viewBefore.displayed[3]!.name).toBe('Jummuah 2')
    expect(viewBefore.displayed[2]!.isJummuah).toBe(true)
    expect(viewBefore.displayed[2]!.originalIndex).toBe(2)
    expect(viewBefore.displayed[2]!.isJamaahOn).toBe(true)

    const pending = makeState({ year: 2026, month: 6, day: 26, hour: 13, minute: 30 }, { settings })
    const viewPending = computeView(pending.state, pending.nowMs)
    expect(viewPending.nextPrayerName).toBe('Jummuah 1 iqamah')
    expect(viewPending.isJamaahPending).toBe(true)
    expect(viewPending.countDownMs).toBe(30 * 60_000)
    expect(viewPending.activeOverlayPrayer?.name).toBe('Jummuah 1')
    expect(viewPending.activeOverlayPrayer?.isJummuah).toBe(true)

    const after = makeState({ year: 2026, month: 6, day: 26, hour: 14, minute: 5 }, { settings })
    const viewAfter = computeView(after.state, after.nowMs)
    expect(viewAfter.nextPrayerName).toBe('Jummuah 2')
    expect(viewAfter.nextPrayerName).not.toContain('iqamah')

    const single = makeState(
      { year: 2026, month: 6, day: 26, hour: 12, minute: 0 },
      { settings: { ...settings, jummuah2Enabled: false } },
    )
    const viewSingle = computeView(single.state, single.nowMs)
    expect(viewSingle.displayed).toHaveLength(6)
    expect(viewSingle.displayed[2]!.name).toBe('Jummuah')

    const saturday = makeState({ year: 2026, month: 6, day: 27, hour: 12, minute: 0 }, { settings })
    expect(computeView(saturday.state, saturday.nowMs).displayed[2]!.name).toBe('dhuhr')
  })

  it('shows the pre-prayer countdown in the final minute before iqamah', () => {
    const base = makeState(
      { year: 2026, month: 1, day: 15, hour: 12, minute: 24, second: 1 },
      { prefs: { prePrayerCountdown: true } },
    )
    const dhuhr = base.state.days.today.prayers[2]!
    const jamaahMs = dhuhr.jamaahTime
    const view = computeView(base.state, jamaahMs - 59_000)
    expect(view.prePrayerCountdownSeconds).toBe(59)
    expect(view.overlayOn).toBe(false)
    expect(view.showMobileOverlay).toBe(false)
    expect(view.nextPrayerName).toBe('dhuhr iqamah')

    // Exactly 60 seconds before -> not shown.
    const at60 = computeView(base.state, jamaahMs - 60_000)
    expect(at60.prePrayerCountdownSeconds).toBeNull()

    // Disabled preference -> never shown.
    const disabled = makeState(
      { year: 2026, month: 1, day: 15, hour: 12 },
      { prefs: { prePrayerCountdown: false } },
    )
    expect(computeView(disabled.state, jamaahMs - 59_000).prePrayerCountdownSeconds).toBeNull()

    // Sunrise is skipped.
    const sunriseMs = base.state.days.today.prayers[1]!.prayerTime
    expect(computeView(base.state, sunriseMs - 30_000).prePrayerCountdownSeconds).toBeNull()
  })

  it('shows the during-prayer overlay after iqamah and can hide it', () => {
    const base = makeState({ year: 2026, month: 1, day: 15, hour: 12 })
    const jamaahMs = base.state.days.today.prayers[2]!.jamaahTime
    const shown = computeView(base.state, jamaahMs + 60_000)
    expect(shown.activeOverlayPrayer?.originalIndex).toBe(2)
    expect(shown.showMobileOverlay).toBe(true)
    expect(shown.prePrayerCountdownSeconds).toBeNull()

    const afterWindow = computeView(base.state, jamaahMs + 10 * 60_000 + 1000)
    expect(afterWindow.activeOverlayPrayer).toBeNull()

    const hidden = makeState(
      { year: 2026, month: 1, day: 15, hour: 12 },
      { prefs: { showMobileMessage: false } },
    )
    const viewHidden = computeView(hidden.state, jamaahMs + 60_000)
    expect(viewHidden.overlayOn).toBe(true)
    expect(viewHidden.showMobileOverlay).toBe(false)
  })

  it('activates power save after Isha and before Fajr', () => {
    const prefs = { powerSave: true, powerSaveAfterIsha: 30, powerSaveBeforeFajr: 30 }
    const late = makeState({ year: 2026, month: 1, day: 15, hour: 23, minute: 30 }, { prefs })
    const isha = late.state.days.today.prayers[5]!
    expect(computeView(late.state, isha.jamaahTime + 31 * 60_000).powerSaveActive).toBe(true)
    expect(computeView(late.state, isha.jamaahTime + 5 * 60_000).powerSaveActive).toBe(false)

    const early = makeState({ year: 2026, month: 1, day: 16, hour: 4, minute: 0 }, { prefs })
    const fajr = early.state.days.today.prayers[0]!
    expect(computeView(early.state, fajr.prayerTime - 29 * 60_000).powerSaveActive).toBe(false)
    expect(computeView(early.state, fajr.prayerTime - 31 * 60_000).powerSaveActive).toBe(true)

    const off = makeState(
      { year: 2026, month: 1, day: 15, hour: 23, minute: 30 },
      { prefs: { ...prefs, powerSave: false } },
    )
    expect(computeView(off.state, isha.jamaahTime + 60 * 60_000).powerSaveActive).toBe(false)
  })

  it('supports beforenext jamaah and joined prayer labels', () => {
    const beforenext = makeState(
      { year: 2026, month: 1, day: 15, hour: 12 },
      {
        settings: {
          jamaahMethods: ['beforenext', '', 'afterthis', 'afterthis', 'afterthis', 'beforenext'],
          jamaahOffsets: [
            [0, 10],
            [0, 0],
            [0, 5],
            [0, 5],
            [0, 5],
            [0, 30],
          ],
        },
      },
    )
    const fajr = beforenext.state.days.today.prayers[0]!
    const sunrise = beforenext.state.days.today.prayers[1]!
    expect(fajr.jamaahTime).toBe(sunrise.prayerTime - 10 * 60_000)
    const midnight = localToInstant({
      year: 2026,
      month: 1,
      day: 16,
      hour: 0,
      minute: 0,
      second: 0,
    })
    const isha = beforenext.state.days.today.prayers[5]!
    expect(isha.jamaahTime).toBe(midnight - 30 * 60_000)

    const joined = makeState(
      { year: 2026, month: 1, day: 15, hour: 12 },
      { settings: { joinDhuhr: true, joinMaghrib: true } },
    )
    const dhuhr = joined.state.days.today.prayers[2]!
    const asr = joined.state.days.today.prayers[3]!
    expect(asr.prayerTime).toBe(dhuhr.jamaahTime + 10 * 60_000)
    const maghrib = joined.state.days.today.prayers[4]!
    const ishaJoined = joined.state.days.today.prayers[5]!
    expect(ishaJoined.prayerTime).toBe(maghrib.jamaahTime + 10 * 60_000)
  })
})

describe('overlay lines', () => {
  it('builds localized and extra-language overlay lines', () => {
    const { state } = makeState({ year: 2026, month: 1, day: 15, hour: 12 })
    const view = computeView(state, state.now)
    const en = view.translation
    const strings = state.strings
    expect(prayerBeginLines(en, strings, false)[0]!.text).toBe('Prayer will begin after:')
    expect(prayerBeginLines(en, strings, true)).toHaveLength(4)
    expect(mobileOffMessageLines(en, strings, false)).toHaveLength(2)
    expect(mobileOffMessageLines(en, strings, false)[1]!.direction).toBe('rtl')
    expect(mobileOffMessageLines(strings.translations.bosnian, strings, false)[0]!.text).toContain(
      'MOBILNE',
    )
    expect(mobileOffMessageLines(en, strings, true)).toHaveLength(4)
    const prayer = view.todayDisplayed[2]!
    expect(mobileOffReasonLines(prayer, en, strings, false)[0]!.text).toBe(
      'Dhuhr prayer in progress',
    )
    expect(mobileOffReasonLines(prayer, en, strings, false)).toHaveLength(2)
    expect(mobileOffReasonLines(prayer, en, strings, true)).toHaveLength(4)
  })
})
