export type Locale = 'english' | 'bosnian' | 'arabic'
export type OrientationPreference = 'auto' | 'portrait' | 'landscape'

export type JamaahMethod = 'afterthis' | 'fixed' | 'beforenext' | ''

export type PrayerPair = [number, number]

export interface ThemeColors {
  primary: string
  onPrimary: string
  secondary: string
  onSecondary: string
  primaryContainer: string
  onPrimaryContainer: string
  secondaryContainer: string
  onSecondaryContainer: string
  surface: string
  onSurface: string
}

export interface Theme {
  id: string
  name: string
  dark: boolean
  colors: ThemeColors
}

export interface Preferences {
  theme: number
  orgName: string
  city: string
  locale: Locale
  online: boolean
  url: string
  showMobileMessage: boolean
  prePrayerCountdown: boolean
  extraOverlayLanguages: boolean
  powerSave: boolean
  powerSaveAfterIsha: number
  powerSaveBeforeFajr: number
  orientation: OrientationPreference
}

export interface PrayerSettings {
  hijriOffset: number
  noJamaah: boolean
  jummuahTime: PrayerPair
  jummuahTime2: PrayerPair
  jummuahMinutes: number
  taraweehTime: PrayerPair
  jamaahPerPrayer: boolean[]
  jamaahMethods: JamaahMethod[]
  jamaahOffsets: PrayerPair[]
  joinMaghrib: boolean
  joinDhuhr: boolean
  jummuah1Enabled: boolean
  jummuah2Enabled: boolean
}

export interface TranslationTerms {
  prayer: string
  adhan: string
  iqamah: string
  today: string
  tomorrow: string
  jamaah: string
  join: string
  online: string
  pleaseTurnOffMobile: string
  prayerWillBeginAfter: string
  inProgress: string
  jummuah: string
  afterAdhan: string
  fixedTime: string
  sermonDuration: string
  jummuahLength: string
  keyboard: string
  confirm: string
  cancel: string
  areYouSureAppWillClose: string
  cannotChangeOnline: string
  urlReset: string
  urlCleared: string
  saved: string
  newValue: string
  nameReset: string
  nameCleared: string
  logoSaved: string
  imageUploadFailed: string
  refreshed: string
  deviceLocalIp: string
  hours: string
  mins: string
  method: string
  on: string
  jamaahCalculations: string
  hijriCalendar: string
  joinPrayers: string
  jummuahPrayers: string
  screenOptions: string
  organisationName: string
  langEnglish: string
  langArabic: string
  langBosnian: string
  powerSave: string
  powerSaveAfterIsha: string
  powerSaveBeforeFajr: string
  prePrayerCountdown: string
  extraOverlayLanguages: string
  [key: string]: string
}

export interface Translation {
  name: string
  prayerNames: string[]
  terms: TranslationTerms
}

export interface OverlayLine {
  text: string
  fontFamily: string
  direction: 'ltr' | 'rtl'
}

export interface StringsFile {
  translations: Record<Locale, Translation>
  overlay: {
    countdown: OverlayLine[]
    mobileOff: OverlayLine[]
    urduPrayerNames: string[]
    bengaliPrayerNames: string[]
  }
  hijriNames: Record<
    string,
    {
      monthNames?: Record<string, string>
      monthShortNames?: Record<string, string>
      arMonthNames?: Record<string, string>
      arMonthShortNames?: Record<string, string>
      bsMonthNames?: Record<string, string>
      bsMonthShortNames?: Record<string, string>
    }
  >
}

export interface CityInfo {
  id: string
  name: string
}

export interface DateParts {
  year: number
  month: number
  day: number
}

export interface RawPrayer {
  id: number
  name: string
  prayerTime: number
  jamaahTime: number
  endTime: number
  diff: number
  isCurrent: boolean
  isNext: boolean
  isJamaahPending: boolean
}

export interface DayBase {
  date: DateParts
  isFriday: boolean
  prayers: RawPrayer[]
}

export interface HijriParts {
  year: number
  month: number
  day: number
  lengthOfMonth: number
}

export interface StateResponse {
  version: string
  now: number
  timezone: string
  prefs: Preferences
  settings: PrayerSettings
  syncedAt: string | null
  syncError: string | null
  city: CityInfo
  cities: CityInfo[]
  themes: Theme[]
  strings: StringsFile
  days: {
    yesterday: DayBase
    today: DayBase
    tomorrow: DayBase
  }
  hijri: HijriParts
  logoSig: string | null
}

export interface AdminConfigResponse {
  prefs: Preferences
  settings: PrayerSettings
  syncedAt: string | null
  syncError: string | null
  status: {
    version: string
    dataDir: string
    localIp: string
    hasCustomLogo: boolean
  }
}

export interface AppPrayer {
  /** Display name (localized, or `Jummuah`). */
  name: string
  prayerTime: number
  jamaahTime: number
  isJamaahOn: boolean
  originalIndex: number
  isJummuah: boolean
}
