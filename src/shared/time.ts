import type { DateParts } from './types.js'

export const TIMEZONE = 'Europe/Dublin'

export interface LocalDateTimeParts extends DateParts {
  hour: number
  minute: number
  second: number
}

const DAY_MS = 86_400_000
const formatters = new Map<string, Intl.DateTimeFormat>()

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    formatters.set(timeZone, formatter)
  }
  return formatter
}

export function localDateTime(instantMs: number, timeZone = TIMEZONE): LocalDateTimeParts {
  const parts = formatterFor(timeZone).formatToParts(new Date(instantMs))
  const read = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find((entry) => entry.type === type)
    return part ? Number(part.value) : 0
  }
  let hour = read('hour')
  if (hour === 24) hour = 0
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour,
    minute: read('minute'),
    second: read('second'),
  }
}

export function localDate(instantMs: number, timeZone = TIMEZONE): DateParts {
  const { year, month, day } = localDateTime(instantMs, timeZone)
  return { year, month, day }
}

export function offsetMs(instantMs: number, timeZone = TIMEZONE): number {
  const base = Math.floor(instantMs / 1000) * 1000
  const parts = localDateTime(base, timeZone)
  const wall = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return wall - base
}

/**
 * Wall-clock → instant with Dart's `timezone` package rules: ambiguous
 * fall-back times resolve to the later instant, gaps shift forward.
 */
export function localToInstant(parts: LocalDateTimeParts, timeZone = TIMEZONE): number {
  const wall = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    Math.max(0, Math.min(59, parts.minute)),
    Math.max(0, Math.min(59, parts.second)),
  )
  const offsets = Array.from(
    new Set([
      offsetMs(wall, timeZone),
      offsetMs(wall - DAY_MS, timeZone),
      offsetMs(wall + DAY_MS, timeZone),
    ]),
  )
  const matches = (candidate: number): boolean => {
    const p = localDateTime(candidate, timeZone)
    return (
      p.year === parts.year &&
      p.month === parts.month &&
      p.day === parts.day &&
      p.hour === parts.hour &&
      p.minute === parts.minute &&
      p.second === parts.second
    )
  }
  const candidates = offsets.map((offset) => wall - offset).filter(matches)
  if (candidates.length > 0) return Math.max(...candidates)
  const before = offsetMs(wall - DAY_MS, timeZone)
  return wall - before
}

export function dateByAddingDays(date: DateParts, days: number): DateParts {
  const shifted = new Date(Date.UTC(date.year, date.month - 1, date.day + days))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

export function wallTimeMs(
  date: DateParts,
  hour: number,
  minute: number,
  timeZone = TIMEZONE,
): number {
  return localToInstant({ ...date, hour, minute, second: 0 }, timeZone)
}

export function dayOfWeek(date: DateParts): number {
  return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay()
}

export function isFriday(date: DateParts): boolean {
  return dayOfWeek(date) === 5
}

export function dateKey(date: DateParts): string {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
}

export function formatHHmm(instantMs: number, timeZone = TIMEZONE): string {
  const p = localDateTime(instantMs, timeZone)
  return `${pad2(p.hour)}:${pad2(p.minute)}`
}

export function formatHHmmss(instantMs: number, timeZone = TIMEZONE): string {
  const p = localDateTime(instantMs, timeZone)
  return `${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`
}

export function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function monthName(locale: string, month: number): string {
  const intlLocale = locale === 'arabic' ? 'ar' : locale === 'bosnian' ? 'bs' : 'en'
  return new Intl.DateTimeFormat(intlLocale, { month: 'long' }).format(
    new Date(Date.UTC(2024, month - 1, 15)),
  )
}

export function weekdayName(locale: string, date: DateParts): string {
  const intlLocale = locale === 'arabic' ? 'ar' : locale === 'bosnian' ? 'bs' : 'en'
  return new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(date.year, date.month - 1, date.day)),
  )
}

export function hijriMonthName(
  locale: string,
  month: number,
  hijriNames: Record<
    string,
    {
      monthNames?: Record<string, string>
      arMonthNames?: Record<string, string>
      bsMonthNames?: Record<string, string>
    }
  >,
): string {
  const key = locale === 'arabic' ? 'ar' : locale === 'bosnian' ? 'bs' : 'en'
  const names = hijriNames[key]
  if (!names) return String(month)
  return (
    names.monthNames?.[String(month)] ??
    names.arMonthNames?.[String(month)] ??
    names.bsMonthNames?.[String(month)] ??
    String(month)
  )
}

/** `HH:MM:SS` countdown formatting (hours zero-padded to two digits). */
export function printDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.trunc(durationMs / 1000))
  const hours = Math.trunc(totalSeconds / 3600)
  const minutes = Math.trunc(totalSeconds / 60) % 60
  const seconds = totalSeconds % 60
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
}

export function formatTimePair(pair: readonly number[]): string {
  return `${pad2(pair[0] ?? 0)}:${pad2(pair[1] ?? 0)}`
}

export function parseTimePair(value: string): [number, number] | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return [hour, minute]
}
