import { dayOfWeek, hijriMonthName, monthName, wallTimeMs } from './time.js'
import type {
  AppPrayer,
  DayBase,
  Locale,
  OverlayLine,
  Preferences,
  PrayerSettings,
  StateResponse,
  StringsFile,
  Theme,
  Translation,
} from './types.js'

export const OVERLAY_AFTER_IQAMAH_MS = 10 * 60_000
export const PRE_PRAYER_COUNTDOWN_MS = 60_000

export interface EffectiveJamaah {
  jamaahOn: boolean
  perPrayer: boolean[]
}

export function effectiveJamaah(settings: PrayerSettings): EffectiveJamaah {
  const raw = settings.jamaahPerPrayer ?? [false, false, false, false, false, false]
  if (settings.noJamaah) {
    return { jamaahOn: false, perPrayer: [false, false, false, false, false, false] }
  }
  const jamaahOn =
    Boolean(raw[0]) || Boolean(raw[2]) || Boolean(raw[3]) || Boolean(raw[4]) || Boolean(raw[5])
  return {
    jamaahOn,
    perPrayer: [
      Boolean(raw[0]),
      Boolean(raw[1]),
      Boolean(raw[2]),
      Boolean(raw[3]),
      Boolean(raw[4]),
      Boolean(raw[5]),
    ],
  }
}

export function localeForHijri(locale: Locale): string {
  return locale === 'arabic' ? 'ar' : locale === 'bosnian' ? 'bs' : 'en'
}

export function resolveTheme(themes: Theme[], prefs: Preferences): Theme {
  const base = themes[prefs.theme] ?? themes[0]!
  if (prefs.locale === 'bosnian' && prefs.theme === 0) {
    return themes.find((theme) => theme.id === 'dzematTheme') ?? base
  }
  return base
}

export function translationFor(strings: StringsFile, locale: Locale): Translation {
  return strings.translations[locale] ?? strings.translations.english
}

export function capitalize(value: string): string {
  return value.length > 0 ? value[0]!.toUpperCase() + value.slice(1) : ''
}

function cutoff(prayer: AppPrayer): number {
  return prayer.isJamaahOn ? prayer.jamaahTime : prayer.prayerTime
}

function prayerBeginTime(prayer: AppPrayer): number {
  if (prayer.isJummuah) return prayer.prayerTime
  return prayer.isJamaahOn ? prayer.jamaahTime : prayer.prayerTime
}

export function buildDisplayedPrayers(
  day: DayBase,
  settings: PrayerSettings,
  translation: Translation,
  effective: EffectiveJamaah = effectiveJamaah(settings),
): AppPrayer[] {
  const base = day.prayers
  if (base.length === 0) return []
  const friday = day.isFriday
  const list: AppPrayer[] = []
  const prefix = translation.terms.jummuah
  const jumuah1 = settings.jummuah1Enabled
  const jumuah2 = settings.jummuah2Enabled

  for (let i = 0; i < base.length; i++) {
    const p = base[i]!
    if (i === 2 && friday && (jumuah1 || jumuah2)) {
      if (jumuah1) {
        const start = wallTimeMs(day.date, settings.jummuahTime[0], settings.jummuahTime[1])
        list.push({
          name: jumuah2 ? `${prefix} 1` : prefix,
          prayerTime: start,
          jamaahTime: start + settings.jummuahMinutes * 60_000,
          isJamaahOn: true,
          originalIndex: 2,
          isJummuah: true,
        })
      }
      if (jumuah2) {
        const start = wallTimeMs(day.date, settings.jummuahTime2[0], settings.jummuahTime2[1])
        list.push({
          name: jumuah1 ? `${prefix} 2` : prefix,
          prayerTime: start,
          jamaahTime: start + settings.jummuahMinutes * 60_000,
          isJamaahOn: true,
          originalIndex: 2,
          isJummuah: true,
        })
      }
    } else {
      list.push({
        name: translation.prayerNames[i] ?? p.name,
        prayerTime: p.prayerTime,
        jamaahTime: p.jamaahTime,
        isJamaahOn: Boolean(effective.perPrayer[i]),
        originalIndex: i,
        isJummuah: false,
      })
    }
  }
  return list
}

export interface OverlayLines {
  lines: OverlayLine[]
}

export function prayerBeginLines(
  translation: Translation,
  strings: StringsFile,
  extra: boolean,
): OverlayLine[] {
  if (extra) return strings.overlay.countdown
  const line = localeLine(translation, translation.terms.prayerWillBeginAfter)
  return [line]
}

export function mobileOffMessageLines(
  translation: Translation,
  strings: StringsFile,
  extra: boolean,
): OverlayLine[] {
  if (extra) return strings.overlay.mobileOff
  if (translation.name === 'english') {
    const arabic = strings.translations.arabic
    return [
      localeLine(translation, translation.terms.pleaseTurnOffMobile.toUpperCase()),
      localeLine(arabic, arabic.terms.pleaseTurnOffMobile),
    ]
  }
  const text =
    translation.name === 'bosnian'
      ? translation.terms.pleaseTurnOffMobile.toUpperCase()
      : translation.terms.pleaseTurnOffMobile
  return [localeLine(translation, text)]
}

function localeLine(translation: Translation, text: string): OverlayLine {
  if (translation.name === 'arabic') {
    return { text, fontFamily: 'NotoNaskhArabic', direction: 'rtl' }
  }
  return { text, fontFamily: 'Lato', direction: 'ltr' }
}

export function mobileOffReasonLines(
  activePrayer: AppPrayer | null,
  translation: Translation,
  strings: StringsFile,
  extra: boolean,
): OverlayLine[] {
  if (!activePrayer) return []
  const numberMatch = / (\d+)$/.exec(activePrayer.name)
  const number = numberMatch ? ` ${numberMatch[1]}` : ''
  const isJumuah = activePrayer.isJummuah
  const originalIndex = activePrayer.originalIndex
  const arabic = strings.translations.arabic
  const english = strings.translations.english

  if (extra) {
    const enName = isJumuah
      ? `Jummuah${number}`
      : capitalize(english.prayerNames[originalIndex] ?? '')
    const arName = isJumuah
      ? `${arabic.terms.jummuah}${number}`
      : (arabic.prayerNames[originalIndex] ?? '')
    const urName = isJumuah
      ? `جمعہ${number}`
      : (strings.overlay.urduPrayerNames[originalIndex] ?? '')
    const bnName = isJumuah
      ? `জুমআ${number}`
      : (strings.overlay.bengaliPrayerNames[originalIndex] ?? '')
    const englishText = isJumuah ? `${enName} in progress` : `${enName} prayer in progress`
    return [
      { text: englishText, fontFamily: 'Lato', direction: 'ltr' },
      {
        text: `${arabic.terms.prayer} ${arName} ${arabic.terms.inProgress}`,
        fontFamily: 'NotoNaskhArabic',
        direction: 'rtl',
      },
      { text: `${urName} کی نماز جاری ہے`, fontFamily: 'NotoNaskhArabic', direction: 'rtl' },
      { text: `${bnName} নামাজ চলছে`, fontFamily: 'NotoSansBengali', direction: 'ltr' },
    ]
  }

  const jumuahName = activePrayer.name || `${translation.terms.jummuah}${number}`
  const prayerName = translation.prayerNames[originalIndex] ?? ''
  let text: string
  if (translation.name === 'arabic') {
    text = isJumuah
      ? `${translation.terms.prayer} ${jumuahName} ${translation.terms.inProgress}`
      : `${translation.terms.prayer} ${prayerName} ${translation.terms.inProgress}`
  } else if (isJumuah) {
    text = `${jumuahName} ${translation.terms.inProgress}`
  } else {
    text = `${capitalize(prayerName)} ${translation.terms.prayer} ${translation.terms.inProgress}`
  }
  const lines = [localeLine(translation, text)]
  if (translation.name === 'english') {
    const arName = isJumuah
      ? `${arabic.terms.jummuah}${number}`
      : (arabic.prayerNames[originalIndex] ?? '')
    lines.push(localeLine(arabic, `${arabic.terms.prayer} ${arName} ${arabic.terms.inProgress}`))
  }
  return lines
}

export interface DisplayView {
  theme: Theme
  translation: Translation
  todayDisplayed: AppPrayer[]
  tomorrowDisplayed: AppPrayer[]
  displayed: AppPrayer[]
  tomorrowMode: boolean
  nextIndex: number
  nextPrayer: AppPrayer | null
  isJamaahPending: boolean
  nextPrayerName: string
  countDownMs: number
  countUpMs: number
  percentage: number
  prePrayerCountdownSeconds: number | null
  activeOverlayPrayer: AppPrayer | null
  overlayOn: boolean
  showMobileOverlay: boolean
  powerSaveActive: boolean
  isAfterIsha: boolean
  effective: EffectiveJamaah
  dateParts: { year: number; month: number; day: number }
  hijriText: { month: string; day: number; year: number }
}

export function computeView(state: StateResponse, nowMs: number): DisplayView {
  const { settings, prefs, strings } = state
  const effective = effectiveJamaah(settings)
  const translation = translationFor(strings, prefs.locale)
  const theme = resolveTheme(state.themes, prefs)

  const todayDisplayed = buildDisplayedPrayers(state.days.today, settings, translation, effective)
  const tomorrowDisplayed = buildDisplayedPrayers(
    state.days.tomorrow,
    settings,
    translation,
    effective,
  )

  const todayLast = todayDisplayed[todayDisplayed.length - 1]
  const tomorrowMode = todayLast ? nowMs > cutoff(todayLast) : false
  const displayed = tomorrowMode ? tomorrowDisplayed : todayDisplayed

  let nextIndex = 0
  for (let i = 0; i < displayed.length; i++) {
    if (nowMs < cutoff(displayed[i]!)) {
      nextIndex = i
      break
    }
  }
  const nextPrayer = displayed[nextIndex] ?? null
  const isJamaahPending = Boolean(
    nextPrayer &&
    nextPrayer.isJamaahOn &&
    nowMs > nextPrayer.prayerTime &&
    nowMs < nextPrayer.jamaahTime,
  )

  const nextPrayerName = nextPrayer
    ? localizedNextName(nextPrayer, isJamaahPending, translation)
    : ''

  const target = nextPrayer
    ? nextPrayer.isJamaahOn && isJamaahPending
      ? nextPrayer.jamaahTime
      : nextPrayer.prayerTime
    : nowMs
  const countDownMs = Math.max(0, target - nowMs)

  let countUpMs = 99 * 3_600_000
  let percentage = 0
  if (nextIndex >= 0 && nextIndex < displayed.length) {
    const lastIndex = nextIndex - 1
    if (lastIndex < 0) {
      let lastPassed: AppPrayer | null = null
      for (const p of displayed) {
        if (nowMs > cutoff(p)) {
          if (!lastPassed || cutoff(p) > cutoff(lastPassed)) lastPassed = p
        }
      }
      if (lastPassed) {
        countUpMs = nowMs - cutoff(lastPassed)
      }
    } else {
      countUpMs = nowMs - cutoff(displayed[lastIndex]!)
    }

    let start: number
    if (lastIndex < 0) {
      start = nextPrayer!.prayerTime - 6 * 3_600_000
    } else {
      start = cutoff(displayed[lastIndex]!)
    }
    const end = nextPrayer
      ? nextPrayer.isJamaahOn && isJamaahPending
        ? nextPrayer.jamaahTime
        : nextPrayer.prayerTime
      : start
    const total = Math.trunc((end - start) / 1000)
    if (total > 0) {
      const elapsed = Math.trunc((nowMs - start) / 1000)
      percentage = Math.max(0, Math.min(100, (elapsed / total) * 100))
    }
  }

  const isAfterIsha = (() => {
    const isha = state.days.today.prayers[5]
    if (!isha) return false
    const ishaCutoff = effective.perPrayer[5] ? isha.jamaahTime : isha.prayerTime
    return nowMs > ishaCutoff
  })()

  const activeOverlayPrayer = findActiveOverlayPrayer(state, nowMs, effective)
  const overlayOn = activeOverlayPrayer !== null

  let prePrayerCountdownSeconds: number | null = null
  if (prefs.prePrayerCountdown && !overlayOn && nextPrayer && nextPrayer.originalIndex !== 1) {
    const remaining = prayerBeginTime(nextPrayer) - nowMs
    if (remaining > 0 && remaining < PRE_PRAYER_COUNTDOWN_MS) {
      prePrayerCountdownSeconds = Math.trunc(remaining / 1000)
    }
  }

  const showMobileOverlay =
    overlayOn && prePrayerCountdownSeconds === null && prefs.showMobileMessage

  const powerSaveActive = computePowerSave(state, nowMs, effective)

  const dateParts = state.days.today.date
  const hijriText = {
    month: hijriMonthName(prefs.locale, state.hijri.month, strings.hijriNames),
    day: state.hijri.day,
    year: state.hijri.year,
  }

  return {
    theme,
    translation,
    todayDisplayed,
    tomorrowDisplayed,
    displayed,
    tomorrowMode,
    nextIndex,
    nextPrayer,
    isJamaahPending,
    nextPrayerName,
    countDownMs,
    countUpMs,
    percentage,
    prePrayerCountdownSeconds,
    activeOverlayPrayer,
    overlayOn,
    showMobileOverlay,
    powerSaveActive,
    isAfterIsha,
    effective,
    dateParts,
    hijriText,
  }
}

function localizedNextName(prayer: AppPrayer, pending: boolean, translation: Translation): string {
  if (prayer.isJummuah) {
    return pending ? `${prayer.name} ${translation.terms.iqamah}` : prayer.name
  }
  const localized = translation.prayerNames[prayer.originalIndex] ?? prayer.name
  if (pending && prayer.isJamaahOn && prayer.originalIndex !== 1) {
    return `${localized} ${translation.terms.iqamah}`
  }
  return localized
}

function findActiveOverlayPrayer(
  state: StateResponse,
  nowMs: number,
  effective: EffectiveJamaah,
): AppPrayer | null {
  const { settings, prefs, strings } = state
  const translation = translationFor(strings, prefs.locale)
  const today = state.days.today
  const friday = today.isFriday && dayOfWeek(today.date) === 5

  if (friday) {
    const prefix = translation.terms.jummuah
    const j1 = settings.jummuah1Enabled
    const j2 = settings.jummuah2Enabled
    if (j1) {
      const start = wallTimeMs(today.date, settings.jummuahTime[0], settings.jummuahTime[1])
      const end = start + settings.jummuahMinutes * 60_000 + OVERLAY_AFTER_IQAMAH_MS
      if (nowMs >= start && nowMs < end) {
        return {
          name: j2 ? `${prefix} 1` : prefix,
          prayerTime: start,
          jamaahTime: start + settings.jummuahMinutes * 60_000,
          isJamaahOn: true,
          originalIndex: 2,
          isJummuah: true,
        }
      }
    }
    if (j2) {
      const start = wallTimeMs(today.date, settings.jummuahTime2[0], settings.jummuahTime2[1])
      const end = start + settings.jummuahMinutes * 60_000 + OVERLAY_AFTER_IQAMAH_MS
      if (nowMs >= start && nowMs < end) {
        return {
          name: j1 ? `${prefix} 2` : prefix,
          prayerTime: start,
          jamaahTime: start + settings.jummuahMinutes * 60_000,
          isJamaahOn: true,
          originalIndex: 2,
          isJummuah: true,
        }
      }
    }
  }

  const nextCutoff = (() => {
    const displayed = buildDisplayedPrayers(today, settings, translation, effective)
    let nextIndex = 0
    for (let i = 0; i < displayed.length; i++) {
      if (nowMs < cutoff(displayed[i]!)) {
        nextIndex = i
        break
      }
    }
    const p = displayed[nextIndex]
    return p && p.isJamaahOn && nowMs > p.prayerTime && nowMs < p.jamaahTime
  })()
  if (nextCutoff) return null

  const todayDisplayed = buildDisplayedPrayers(today, settings, translation, effective)
  for (const prayer of todayDisplayed) {
    if (prayer.originalIndex === 1 || prayer.isJummuah) continue
    const start = cutoff(prayer)
    if (nowMs >= start && nowMs < start + OVERLAY_AFTER_IQAMAH_MS) {
      return prayer
    }
  }
  return null
}

function computePowerSave(
  state: StateResponse,
  nowMs: number,
  effective: EffectiveJamaah,
): boolean {
  const { prefs } = state
  if (!prefs.powerSave) return false
  const today = state.days.today.prayers
  const yesterday = state.days.yesterday.prayers
  if (today.length < 6 || yesterday.length < 6) return false
  const ishaToday = effective.perPrayer[5] ? today[5]!.jamaahTime : today[5]!.prayerTime
  const fajrToday = today[0]!.prayerTime
  const ishaYesterday = effective.perPrayer[5] ? yesterday[5]!.jamaahTime : yesterday[5]!.prayerTime
  const startPowerSave = ishaToday + prefs.powerSaveAfterIsha * 60_000
  const endPowerSave = fajrToday - prefs.powerSaveBeforeFajr * 60_000
  const yesterdayStartPowerSave = ishaYesterday + prefs.powerSaveAfterIsha * 60_000
  const eveningActive = nowMs > startPowerSave
  const earlyMorningActive = nowMs < endPowerSave && nowMs > yesterdayStartPowerSave
  return eveningActive || earlyMorningActive
}

/** Hijri date display lines for the kiosk header/clock. */
export function formatDateLines(
  state: StateResponse,
  view: DisplayView,
): {
  dateLines: [string, number, number]
  hijriLines: [string, number, number]
  fullDate: string
  fullHijri: string
} {
  const { date } = state.days.today
  const { prefs } = state
  const month = monthName(prefs.locale, date.month)
  const fullDate = `${date.day} ${month} ${date.year}`
  const fullHijri = `${view.hijriText.day} ${view.hijriText.month} ${view.hijriText.year}`
  return {
    dateLines: [capitalize(month), date.day, date.year],
    hijriLines: [view.hijriText.month, view.hijriText.day, view.hijriText.year],
    fullDate,
    fullHijri,
  }
}

export function localDateFromNow(
  nowMs: number,
  timezone: string,
): { year: number; month: number; day: number } {
  // Shared by client clock: wall-clock date in the target timezone.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs))
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const p = parts.find((entry) => entry.type === type)
    return p ? Number(p.value) : 0
  }
  return { year: read('year'), month: read('month'), day: read('day') }
}
