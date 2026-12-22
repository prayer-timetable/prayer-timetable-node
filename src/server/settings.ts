import type {
  JamaahMethod,
  Locale,
  OrientationPreference,
  PrayerPair,
  PrayerSettings,
  Preferences,
} from '../shared/types.js'

export const DEFAULT_PREFS: Preferences = {
  theme: 0,
  orgName: '',
  city: 'dublin',
  locale: 'english',
  online: false,
  url: 'http://127.0.0.1/',
  showMobileMessage: true,
  prePrayerCountdown: false,
  extraOverlayLanguages: false,
  powerSave: false,
  powerSaveAfterIsha: 30,
  powerSaveBeforeFajr: 30,
  orientation: 'auto',
}

export const DEFAULT_SETTINGS: PrayerSettings = {
  hijriOffset: 0,
  noJamaah: false,
  jummuahTime: [13, 15],
  jummuahTime2: [14, 0],
  jummuahMinutes: 45,
  taraweehTime: [22, 15],
  jamaahPerPrayer: [true, false, true, true, true, true],
  jamaahMethods: ['afterthis', '', 'afterthis', 'afterthis', 'afterthis', 'afterthis'],
  jamaahOffsets: [
    [0, 5],
    [0, 0],
    [0, 5],
    [0, 5],
    [0, 5],
    [0, 5],
  ],
  joinMaghrib: false,
  joinDhuhr: false,
  jummuah1Enabled: false,
  jummuah2Enabled: false,
}

export const PRAYER_COUNT = 6

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pick(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (key in record && record[key] !== undefined && record[key] !== null) return record[key]
  }
  return undefined
}

function toInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return Math.trunc(parsed)
  }
  return fallback
}

function toBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (['1', 'true', 'on', 'yes'].includes(normalized)) return true
    if (['0', 'false', 'off', 'no', ''].includes(normalized)) return false
  }
  return fallback
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function pair(value: unknown, fallback: PrayerPair, hourMax = 23): PrayerPair {
  if (!Array.isArray(value) || value.length < 2) return [...fallback]
  const a = toInt(value[0], fallback[0])
  const b = toInt(value[1], fallback[1])
  return [clamp(a, 0, hourMax), clamp(b, 0, 59)]
}

function parseTimeString(value: unknown, fallback: PrayerPair): PrayerPair {
  if (typeof value !== 'string') return [...fallback]
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!match) return [...fallback]
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return [...fallback]
  return [hour, minute]
}

function parsePrayerPair(value: unknown, fallback: PrayerPair): PrayerPair {
  if (typeof value === 'string') return parseTimeString(value, fallback)
  return pair(value, fallback)
}

function parseListOfPairs(value: unknown, fallback: PrayerPair[]): PrayerPair[] {
  if (typeof value === 'string') {
    // Legacy settings format: "0:15,,13:0,0:15,0:5,0:30"
    const parts = value.split(',')
    if (parts.length === PRAYER_COUNT) {
      const result: PrayerPair[] = []
      for (let i = 0; i < PRAYER_COUNT; i++) {
        const part = parts[i]!.trim()
        if (part === '') {
          result.push([...fallback[i]!])
        } else {
          const parsed = parseTimeString(part, fallback[i]!)
          result.push(parsed)
        }
      }
      return result
    }
    return fallback.map((p) => [...p])
  }
  if (!Array.isArray(value) || value.length !== PRAYER_COUNT) {
    return fallback.map((p) => [...p])
  }
  const result: PrayerPair[] = []
  for (let i = 0; i < PRAYER_COUNT; i++) {
    const entry = value[i]
    const fb = fallback[i] ?? [0, 0]
    if (Array.isArray(entry) && entry.length >= 2) {
      result.push(pair(entry, fb, 48))
    } else if (typeof entry === 'string' && entry.includes(':')) {
      result.push(parseTimeString(entry, fb))
    } else {
      result.push([...fb])
    }
  }
  return result
}

function parseBoolList(value: unknown, fallback: boolean[]): boolean[] {
  let entries: unknown[]
  if (typeof value === 'string') {
    const parts = value.split(',').map((part) => part.trim())
    if (parts.length !== PRAYER_COUNT) return [...fallback]
    entries = parts
  } else if (Array.isArray(value) && value.length === PRAYER_COUNT) {
    entries = value
  } else {
    return [...fallback]
  }
  return entries.map((entry, index) => toBool(entry, Boolean(fallback[index])))
}

function normalizeMethod(value: string): JamaahMethod {
  const lower = value.trim().toLowerCase()
  if (lower === 'afterthis' || lower === 'fixed' || lower === 'beforenext') return lower
  return ''
}

function parseMethods(value: unknown, fallback: JamaahMethod[]): JamaahMethod[] {
  let raw: string[]
  if (typeof value === 'string') {
    raw = value.split(',').map((part) => part.trim())
  } else if (Array.isArray(value) && value.length === PRAYER_COUNT) {
    raw = value.map((entry) => String(entry ?? ''))
  } else {
    return [...fallback]
  }
  if (raw.length !== PRAYER_COUNT) return [...fallback]
  return raw.map((entry, index) => {
    if (index === 1) return ''
    return normalizeMethod(entry)
  })
}

export function normalizePreferences(
  input: unknown,
  base: Preferences = DEFAULT_PREFS,
): Preferences {
  const record = isRecord(input) ? input : {}
  const locale = pick(record, 'locale')
  const orientation = pick(record, 'orientation')
  const normalizedLocale: Locale =
    locale === 'english' || locale === 'bosnian' || locale === 'arabic' ? locale : base.locale
  const normalizedOrientation: OrientationPreference =
    orientation === 'auto' || orientation === 'portrait' || orientation === 'landscape'
      ? orientation
      : base.orientation
  return {
    theme: clamp(toInt(pick(record, 'theme'), base.theme), 0, 12),
    orgName: String(pick(record, 'orgName') ?? base.orgName).slice(0, 120),
    city: String(pick(record, 'city') ?? base.city),
    locale: normalizedLocale,
    online: toBool(pick(record, 'online'), base.online),
    url: String(pick(record, 'url') ?? base.url).slice(0, 500),
    showMobileMessage: toBool(pick(record, 'showMobileMessage'), base.showMobileMessage),
    prePrayerCountdown: toBool(pick(record, 'prePrayerCountdown'), base.prePrayerCountdown),
    extraOverlayLanguages: toBool(
      pick(record, 'extraOverlayLanguages'),
      base.extraOverlayLanguages,
    ),
    powerSave: toBool(pick(record, 'powerSave'), base.powerSave),
    powerSaveAfterIsha: clamp(
      toInt(pick(record, 'powerSaveAfterIsha'), base.powerSaveAfterIsha),
      0,
      600,
    ),
    powerSaveBeforeFajr: clamp(
      toInt(pick(record, 'powerSaveBeforeFajr'), base.powerSaveBeforeFajr),
      0,
      600,
    ),
    orientation: normalizedOrientation,
  }
}

export function normalizePrayerSettings(
  input: unknown,
  base: PrayerSettings = DEFAULT_SETTINGS,
): PrayerSettings {
  const record = isRecord(input) ? input : {}
  const perPrayer = parseBoolList(pick(record, 'jamaahPerPrayer'), base.jamaahPerPrayer)
  perPrayer[1] = false
  const methods = parseMethods(pick(record, 'jamaahMethods', 'jamaahmethods'), base.jamaahMethods)
  methods[1] = ''
  const offsets = parseListOfPairs(
    pick(record, 'jamaahOffsets', 'jamaahoffsets'),
    base.jamaahOffsets,
  )
  offsets[1] = [0, 0]
  const joinRaw = pick(record, 'joinMaghrib')
  const legacyJoin = pick(record, 'join')
  const joinMaghrib =
    joinRaw !== undefined
      ? toBool(joinRaw, base.joinMaghrib)
      : legacyJoin !== undefined
        ? toBool(legacyJoin, base.joinMaghrib)
        : base.joinMaghrib

  return {
    hijriOffset: clamp(
      toInt(pick(record, 'hijriOffset', 'hijrioffset'), base.hijriOffset),
      -10,
      10,
    ),
    noJamaah: toBool(pick(record, 'noJamaah'), base.noJamaah),
    jummuahTime: parsePrayerPair(pick(record, 'jummuahTime', 'jummuahtime'), base.jummuahTime),
    jummuahTime2: parsePrayerPair(pick(record, 'jummuahTime2', 'jummuahtime2'), base.jummuahTime2),
    jummuahMinutes: clamp(
      toInt(pick(record, 'jummuahMinutes', 'jummumahMinutes'), base.jummuahMinutes),
      1,
      240,
    ),
    taraweehTime: parsePrayerPair(
      pick(record, 'taraweehTime', 'taraweehtime', 'taraweeh'),
      base.taraweehTime,
    ),
    jamaahPerPrayer: perPrayer,
    jamaahMethods: methods,
    jamaahOffsets: offsets,
    joinMaghrib,
    joinDhuhr: toBool(pick(record, 'joinDhuhr'), base.joinDhuhr),
    jummuah1Enabled: toBool(pick(record, 'jummuah1Enabled'), base.jummuah1Enabled),
    jummuah2Enabled: toBool(pick(record, 'jummuah2Enabled'), base.jummuah2Enabled),
  }
}

export function parseOnlineSettings(payload: unknown): PrayerSettings {
  if (isRecord(payload) && isRecord(payload.settings)) {
    return normalizePrayerSettings(payload.settings, DEFAULT_SETTINGS)
  }
  return normalizePrayerSettings(payload, DEFAULT_SETTINGS)
}
