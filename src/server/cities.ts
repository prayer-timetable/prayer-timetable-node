import {
  HijriCalendar,
  PrayerTimetable,
  type Prayer,
  type TimetableMap,
} from 'prayer-timetable-lib'
import citiesJson from '../data/cities.json'
import stringsJson from '../data/strings.json'
import themesJson from '../data/themes.json'
import { effectiveJamaah } from '../shared/display.js'
import { dateByAddingDays, isFriday, localDate, TIMEZONE } from '../shared/time.js'
import type {
  CityInfo,
  DayBase,
  HijriParts,
  PrayerSettings,
  Preferences,
  RawPrayer,
  StateResponse,
  StringsFile,
  Theme,
} from '../shared/types.js'
import type { ConfigStore } from './store.js'
import { VERSION } from './version.js'

interface CitiesData {
  cities: CityInfo[]
  normal: Record<string, TimetableMap>
  leap: Record<string, TimetableMap>
}

const data = citiesJson as unknown as CitiesData
export const CITIES: CityInfo[] = data.cities.map((city) => ({ id: city.id, name: city.name }))
export const THEMES: Theme[] = (themesJson as unknown as { themes: Theme[] }).themes
export const STRINGS: StringsFile = stringsJson as unknown as StringsFile

export function cityInfo(cityId: string): CityInfo {
  return (
    CITIES.find((city) => city.id === cityId) ??
    CITIES.find((city) => city.id === 'dublin') ??
    CITIES[0]!
  )
}

export function cityTimetable(cityId: string, year: number): TimetableMap {
  const city = cityInfo(cityId)
  const isLeap = year % 4 === 0
  const source = isLeap ? data.leap : data.normal
  return source[city.id] ?? source.dublin ?? data.normal.dublin!
}

function toRawPrayer(prayer: Prayer): RawPrayer {
  return {
    id: prayer.id,
    name: prayer.name,
    prayerTime: prayer.prayerTime.getTime(),
    jamaahTime: prayer.jamaahTime.getTime(),
    endTime: prayer.endTime.getTime(),
    diff: prayer.diff,
    isCurrent: prayer.isCurrent,
    isNext: prayer.isNext,
    isJamaahPending: prayer.isJamaahPending,
  }
}

function hijriFor(date: { year: number; month: number; day: number }): HijriParts {
  try {
    const converted = HijriCalendar.fromGregorian(date.year, date.month, date.day)
    return {
      year: converted.year,
      month: converted.month,
      day: converted.day,
      lengthOfMonth: converted.lengthOfMonth,
    }
  } catch {
    return { year: 0, month: 0, day: 0, lengthOfMonth: 30 }
  }
}

export interface BuildStateOptions {
  nowMs: number
  prefs: Preferences
  settings: PrayerSettings
  store?: ConfigStore
}

export function buildState(options: BuildStateOptions): StateResponse {
  const { nowMs, prefs, settings, store } = options
  const now = new Date(nowMs)
  const actualDate = localDate(nowMs, TIMEZONE)
  const city = cityInfo(prefs.city)
  const map = cityTimetable(city.id, actualDate.year)
  const effective = effectiveJamaah(settings)

  const timetable = PrayerTimetable.map({
    timezone: TIMEZONE,
    now,
    timetableMap: map,
    hijriOffset: settings.hijriOffset,
    jamaahOn: effective.jamaahOn,
    jamaahPerPrayer: effective.perPrayer,
    jamaahMethods: settings.jamaahMethods,
    jamaahOffsets: settings.jamaahOffsets,
    joinDhuhr: settings.joinDhuhr,
    joinMaghrib: settings.joinMaghrib,
  })

  const adjustedToday = dateByAddingDays(actualDate, settings.hijriOffset)
  const makeDay = (shift: number, prayers: Prayer[]): DayBase => {
    const date = dateByAddingDays(adjustedToday, shift)
    return {
      date,
      isFriday: isFriday(date),
      prayers: prayers.map(toRawPrayer),
    }
  }

  const hijriDate = dateByAddingDays(actualDate, settings.hijriOffset)
  const hijri = hijriFor(hijriDate)

  return {
    version: VERSION,
    now: nowMs,
    timezone: TIMEZONE,
    prefs,
    settings,
    syncedAt: store?.snapshot().syncedAt ?? null,
    syncError: store?.snapshot().syncError ?? null,
    city,
    cities: CITIES,
    themes: THEMES,
    strings: STRINGS,
    days: {
      yesterday: makeDay(-1, timetable.previous),
      today: makeDay(0, timetable.current),
      tomorrow: makeDay(1, timetable.next),
    },
    hijri,
    logoSig: store?.logoSig() ?? null,
  }
}

export function currentTimetable(cityId: string, year: number): TimetableMap {
  return cityTimetable(cityId, year)
}
