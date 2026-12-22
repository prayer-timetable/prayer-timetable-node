import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
  normalizePreferences,
  normalizePrayerSettings,
  parseOnlineSettings,
} from '../src/server/settings.js'

describe('settings normalization', () => {
  it('normalizes preferences with defaults and clamps', () => {
    const prefs = normalizePreferences({
      theme: 99,
      orgName: 'Masjid',
      city: 'cork',
      locale: 'bosnian',
      online: 'yes',
      url: 'https://example.test/settings/',
      powerSave: 1,
      powerSaveAfterIsha: 900,
      powerSaveBeforeFajr: -5,
      orientation: 'portrait',
    })
    expect(prefs.theme).toBe(12)
    expect(prefs.orgName).toBe('Masjid')
    expect(prefs.city).toBe('cork')
    expect(prefs.locale).toBe('bosnian')
    expect(prefs.online).toBe(true)
    expect(prefs.powerSave).toBe(true)
    expect(prefs.powerSaveAfterIsha).toBe(600)
    expect(prefs.powerSaveBeforeFajr).toBe(0)
    expect(prefs.orientation).toBe('portrait')
    expect(prefs.showMobileMessage).toBe(true)
  })

  it('merges partial updates over the existing preferences', () => {
    const base = { ...DEFAULT_PREFS, orgName: 'Existing', city: 'galway', theme: 3 }
    const prefs = normalizePreferences({ city: 'limerick' }, base)
    expect(prefs.city).toBe('limerick')
    expect(prefs.orgName).toBe('Existing')
    expect(prefs.theme).toBe(3)
    expect(prefs.locale).toBe('english')
  })

  it('normalizes prayer settings with legacy comma strings', () => {
    const settings = normalizePrayerSettings({
      hijrioffset: '1',
      jummuahtime: '13:30',
      jummuahtime2: '14:45',
      jummuahMinutes: '50',
      join: '1',
      joinDhuhr: 'false',
      jamaahmethods: 'beforenext,,fixed,afterthis,afterthis,afterthis',
      jamaahoffsets: '0:30,,13:15,0:10,0:5,0:20',
      jamaahPerPrayer: '1,0,1,1,1,0',
      jummuah1Enabled: 'true',
      jummuah2Enabled: 0,
    })
    expect(settings.hijriOffset).toBe(1)
    expect(settings.jummuahTime).toEqual([13, 30])
    expect(settings.jummuahTime2).toEqual([14, 45])
    expect(settings.jummuahMinutes).toBe(50)
    expect(settings.joinMaghrib).toBe(true)
    expect(settings.joinDhuhr).toBe(false)
    expect(settings.jamaahMethods).toEqual([
      'beforenext',
      '',
      'fixed',
      'afterthis',
      'afterthis',
      'afterthis',
    ])
    expect(settings.jamaahOffsets).toEqual([
      [0, 30],
      [0, 0],
      [13, 15],
      [0, 10],
      [0, 5],
      [0, 20],
    ])
    expect(settings.jamaahPerPrayer).toEqual([true, false, true, true, true, false])
    expect(settings.jummuah1Enabled).toBe(true)
    expect(settings.jummuah2Enabled).toBe(false)
  })

  it('forces sunrise to have no jamaah', () => {
    const settings = normalizePrayerSettings({
      ...DEFAULT_SETTINGS,
      jamaahPerPrayer: [true, true, true, true, true, true],
      jamaahMethods: ['afterthis', 'fixed', 'afterthis', 'afterthis', 'afterthis', 'afterthis'],
      jamaahOffsets: [
        [0, 5],
        [7, 0],
        [0, 5],
        [0, 5],
        [0, 5],
        [0, 5],
      ],
    })
    expect(settings.jamaahPerPrayer[1]).toBe(false)
    expect(settings.jamaahMethods[1]).toBe('')
    expect(settings.jamaahOffsets[1]).toEqual([0, 0])
  })

  it('parses online payloads in both envelope shapes and camel/lowercase keys', () => {
    const nested = parseOnlineSettings({
      settings: {
        hijrioffset: -1,
        jammuahtime: '13:00',
        jamaahmethods: ['afterthis', '', 'beforenext', 'fixed', 'afterthis', 'afterthis'],
        jamaahoffsets: [
          [0, 10],
          [0, 0],
          [0, 20],
          [15, 30],
          [0, 5],
          [0, 15],
        ],
        jamaahPerPrayer: [true, false, true, true, true, true],
        join: 'off',
        jummuahtime: '13:00',
        jummuah1Enabled: true,
      },
    })
    expect(nested.hijriOffset).toBe(-1)
    expect(nested.jummuahTime).toEqual([13, 0])
    expect(nested.jamaahMethods).toEqual([
      'afterthis',
      '',
      'beforenext',
      'fixed',
      'afterthis',
      'afterthis',
    ])
    expect(nested.joinMaghrib).toBe(false)
    expect(nested.jummuah1Enabled).toBe(true)

    const flat = parseOnlineSettings({
      hijriOffset: 2,
      joinMaghrib: true,
      jamaahPerPrayer: [false, false, false, false, false, false],
      jamaahMethods: ['afterthis', '', 'afterthis', 'afterthis', 'afterthis', 'afterthis'],
      jamaahOffsets: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0],
      ],
    })
    expect(flat.hijriOffset).toBe(2)
    expect(flat.joinMaghrib).toBe(true)
    expect(flat.joinDhuhr).toBe(false)
  })

  it('rejects bad arrays by falling back to defaults', () => {
    const settings = normalizePrayerSettings({
      jamaahOffsets: [[0, 1]],
      jamaahMethods: ['bogus', '', 'nope', 'fixed', 'afterthis', 'afterthis'],
      jamaahPerPrayer: [true],
    })
    expect(settings.jamaahOffsets).toEqual(DEFAULT_SETTINGS.jamaahOffsets)
    expect(settings.jamaahPerPrayer).toEqual(DEFAULT_SETTINGS.jamaahPerPrayer)
    expect(settings.jamaahMethods).toEqual(['', '', '', 'fixed', 'afterthis', 'afterthis'])
  })
})
