import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createApp, type CreateAppOptions } from '../src/server/index.js'
import { ConfigStore } from '../src/server/store.js'
import { VERSION } from '../src/server/version.js'
import type { AdminConfigResponse, StateResponse } from '../src/shared/types.js'

const FIXED_NOW = new Date('2026-01-15T12:00:00.000Z')
const ADMIN = 'test-password'
const authHeader = (username = 'admin', password = ADMIN): string =>
  `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`

const silentLogger = { log: () => {}, warn: () => {}, error: () => {} }

interface TestServer {
  base: string
  bundle: ReturnType<typeof createApp>
  dataDir: string
  close: () => Promise<void>
}

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop()!
    await cleanup()
  }
})

async function startTestServer(options: Partial<CreateAppOptions> = {}): Promise<TestServer> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prayer-timetable-test-'))
  const bundle = createApp({
    dataDir,
    now: () => FIXED_NOW,
    startTimers: false,
    adminPassword: ADMIN,
    publicDir: path.resolve(process.cwd(), 'src/web/public'),
    logger: silentLogger,
    ...options,
  })
  const server = http.createServer(bundle.app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const close = async (): Promise<void> => {
    bundle.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
    fs.rmSync(dataDir, { recursive: true, force: true })
  }
  cleanups.push(close)
  return { base: `http://127.0.0.1:${port}`, bundle, dataDir, close }
}

async function getJson<T>(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await fetch(url, { headers })
  const body = (await response.json()) as T
  return { status: response.status, body, headers: response.headers }
}

describe('server API', () => {
  it('serves health and public state', async () => {
    const srv = await startTestServer()
    const health = await getJson<{ ok: boolean; version: string }>(`${srv.base}/api/health`)
    expect(health.status).toBe(200)
    expect(health.body.ok).toBe(true)
    expect(health.body.version).toBe(VERSION)

    const state = await getJson<StateResponse>(`${srv.base}/api/state`)
    expect(state.status).toBe(200)
    expect(state.body.version).toBe(VERSION)
    expect(state.body.timezone).toBe('Europe/Dublin')
    expect(state.body.now).toBe(FIXED_NOW.getTime())
    expect(state.body.days.today.prayers).toHaveLength(6)
    expect(state.body.days.today.prayers[0]!.prayerTime).toBeGreaterThan(0)
    expect(state.body.days.today.isFriday).toBe(false)
    expect(state.body.city.id).toBe('dublin')
    expect(state.body.cities).toHaveLength(28)
    expect(state.body.themes).toHaveLength(13)
    expect(state.body.themes[0]!.id).toBe('defaultTheme')
    expect(state.body.strings.translations.english.prayerNames).toContain('dhuhr')
    expect(state.body.hijri.year).toBeGreaterThan(1400)
    expect(state.body.syncedAt).toBeNull()
    expect(state.body.syncError).toBeNull()
    expect(state.body.logoSig).toBeNull()
  })

  it('protects admin endpoints with Basic Auth', async () => {
    const srv = await startTestServer()
    const unauth = await getJson<{ error: string }>(`${srv.base}/api/admin/config`)
    expect(unauth.status).toBe(401)
    expect(unauth.headers.get('www-authenticate')).toContain('Basic realm')

    const wrong = await getJson(`${srv.base}/api/admin/config`, {
      authorization: authHeader('admin', 'wrong-password'),
    })
    expect(wrong.status).toBe(401)

    const ok = await getJson<AdminConfigResponse>(`${srv.base}/api/admin/config`, {
      authorization: authHeader(),
    })
    expect(ok.status).toBe(200)
    expect(ok.body.prefs.city).toBe('dublin')
    expect(ok.body.settings.jamaahPerPrayer).toHaveLength(6)
    expect(ok.body.status.version).toBe(VERSION)
    expect(ok.body.status.dataDir).toBe(srv.dataDir)
    expect(ok.body.status.hasCustomLogo).toBe(false)
    expect(ok.body.status.localIp.length).toBeGreaterThan(0)
  })

  it('saves settings, normalizes them and persists across restarts', async () => {
    const srv = await startTestServer()
    const update = await fetch(`${srv.base}/api/admin/config`, {
      method: 'PUT',
      headers: {
        authorization: authHeader(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        prefs: {
          orgName: 'Test Masjid',
          city: 'cork',
          theme: 4,
          locale: 'bosnian',
          orientation: 'landscape',
          showMobileMessage: false,
          powerSave: true,
        },
        settings: {
          hijriOffset: 999,
          jummuah1Enabled: true,
          jamaahMethods: ['beforenext', '', 'afterthis', 'afterthis', 'afterthis', 'fixed'],
          jamaahOffsets: [
            [0, 10],
            [0, 0],
            [0, 5],
            [0, 5],
            [0, 5],
            [22, 30],
          ],
        },
      }),
    })
    expect(update.status).toBe(200)
    const updated = (await update.json()) as AdminConfigResponse
    expect(updated.prefs.orgName).toBe('Test Masjid')
    expect(updated.prefs.city).toBe('cork')
    expect(updated.prefs.locale).toBe('bosnian')
    expect(updated.prefs.orientation).toBe('landscape')
    expect(updated.settings.hijriOffset).toBe(10)
    expect(updated.settings.jummuah1Enabled).toBe(true)
    expect(updated.settings.jamaahMethods[0]).toBe('beforenext')
    expect(updated.settings.jamaahMethods[5]).toBe('fixed')

    const state = await getJson<StateResponse>(`${srv.base}/api/state`)
    expect(state.body.prefs.orgName).toBe('Test Masjid')
    expect(state.body.city.id).toBe('cork')
    expect(state.body.settings.jummuah1Enabled).toBe(true)
    expect(state.body.days.today.date.day).toBe(25) // 15 Jan + 10 day hijri offset

    const reopened = new ConfigStore(srv.dataDir)
    expect(reopened.getPrefs().orgName).toBe('Test Masjid')
    expect(reopened.getSettings().jamaahOffsets[5]).toEqual([22, 30])
    expect(reopened.verifyPassword('admin', ADMIN)).toBe(true)
  })

  it('changes the admin password', async () => {
    const srv = await startTestServer()
    const change = await fetch(`${srv.base}/api/admin/password`, {
      method: 'POST',
      headers: {
        authorization: authHeader(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password: 'new-secret' }),
    })
    expect(change.status).toBe(200)
    const old = await getJson(`${srv.base}/api/admin/config`, { authorization: authHeader() })
    expect(old.status).toBe(401)
    const fresh = await getJson(`${srv.base}/api/admin/config`, {
      authorization: authHeader('admin', 'new-secret'),
    })
    expect(fresh.status).toBe(200)

    const short = await fetch(`${srv.base}/api/admin/password`, {
      method: 'POST',
      headers: {
        authorization: authHeader('admin', 'new-secret'),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ password: 'abc' }),
    })
    expect(short.status).toBe(400)
  })

  it('uploads, serves and removes a custom logo', async () => {
    const srv = await startTestServer()
    // 1x1 transparent PNG
    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l5P4qgAAAABJRU5ErkJggg=='
    const upload = await fetch(`${srv.base}/api/admin/logo`, {
      method: 'POST',
      headers: {
        authorization: authHeader(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ dataUrl: `data:image/png;base64,${pngBase64}` }),
    })
    expect(upload.status).toBe(200)
    const uploadBody = (await upload.json()) as { ok: boolean; logoUrl: string }
    expect(uploadBody.ok).toBe(true)
    expect(uploadBody.logoUrl).toContain('/api/logo?sig=')

    const logo = await fetch(`${srv.base}/api/logo`)
    expect(logo.status).toBe(200)
    expect(logo.headers.get('content-type')).toContain('image/png')
    expect(Buffer.from(await logo.arrayBuffer()).equals(Buffer.from(pngBase64, 'base64'))).toBe(
      true,
    )

    const config = await getJson<AdminConfigResponse>(`${srv.base}/api/admin/config`, {
      authorization: authHeader(),
    })
    expect(config.body.status.hasCustomLogo).toBe(true)
    const state = await getJson<StateResponse>(`${srv.base}/api/state`)
    expect(state.body.logoSig).not.toBeNull()

    const invalid = await fetch(`${srv.base}/api/admin/logo`, {
      method: 'POST',
      headers: {
        authorization: authHeader(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({ dataUrl: 'not-an-image' }),
    })
    expect(invalid.status).toBe(400)

    const remove = await fetch(`${srv.base}/api/admin/logo`, {
      method: 'DELETE',
      headers: { authorization: authHeader() },
    })
    expect(remove.status).toBe(200)
    const after = await getJson<AdminConfigResponse>(`${srv.base}/api/admin/config`, {
      authorization: authHeader(),
    })
    expect(after.body.status.hasCustomLogo).toBe(false)
    const defaultLogo = await fetch(`${srv.base}/api/logo`)
    expect(defaultLogo.status).toBe(200)
    expect(defaultLogo.headers.get('content-type')).toContain('image/png')
  })

  it('syncs settings from an online endpoint and stores errors', async () => {
    const payload = {
      settings: {
        hijrioffset: '2',
        jamaahmethods: 'beforenext,,afterthis,fixed,afterthis,afterthis',
        jamaahoffsets: '0:20,,0:10,13:30,0:5,0:25',
        jamaahPerPrayer: [true, false, true, true, true, true],
        join: '1',
        jummuahtime: '13:45',
        jummuahtime2: '14:30',
        jummuahMinutes: 55,
        jummuah1Enabled: true,
      },
    }
    let calls = 0
    const fakeFetch = (async () => {
      calls++
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof fetch

    const srv = await startTestServer({ fetchImpl: fakeFetch })
    srv.bundle.store.update({ prefs: { online: true, url: 'https://example.test/settings/' } })
    const sync = await fetch(`${srv.base}/api/admin/sync`, {
      method: 'POST',
      headers: { authorization: authHeader() },
    })
    expect(sync.status).toBe(200)
    const result = (await sync.json()) as { ok: boolean; message: string; syncedAt: string }
    expect(result.ok).toBe(true)
    expect(calls).toBe(1)
    expect(result.syncedAt).toBeTruthy()

    const settings = srv.bundle.store.getSettings()
    expect(settings.hijriOffset).toBe(2)
    expect(settings.jamaahMethods[0]).toBe('beforenext')
    expect(settings.jamaahMethods[3]).toBe('fixed')
    expect(settings.jamaahOffsets[5]).toEqual([0, 25])
    expect(settings.joinMaghrib).toBe(true)
    expect(settings.jummuahTime).toEqual([13, 45])
    expect(settings.jummuahMinutes).toBe(55)
    expect(settings.jummuah1Enabled).toBe(true)

    const state = await getJson<StateResponse>(`${srv.base}/api/state`)
    expect(state.body.syncedAt).toBe(result.syncedAt)
    expect(state.body.syncError).toBeNull()

    // Already synced recently; automatic maybeSync skips, forced fetch runs.
    const skipped = await srv.bundle.sync.maybeSync(false)
    expect(skipped.skipped).toBe(true)
    expect(calls).toBe(1)
    const forced = await srv.bundle.sync.maybeSync(true)
    expect(forced.ok).toBe(true)
    expect(calls).toBe(2)

    // Error path on a separate server.
    const failingFetch = (async () =>
      new Response('nope', { status: 500 })) as unknown as typeof fetch
    const failing = await startTestServer({ fetchImpl: failingFetch })
    failing.bundle.store.update({ prefs: { online: true, url: 'https://example.test/settings/' } })
    const fail = await fetch(`${failing.base}/api/admin/sync`, {
      method: 'POST',
      headers: { authorization: authHeader() },
    })
    expect(fail.status).toBe(502)
    const failBody = (await fail.json()) as { ok: boolean; message: string }
    expect(failBody.ok).toBe(false)
    expect(failBody.message).toContain('500')
    const failedState = await getJson<StateResponse>(`${failing.base}/api/state`)
    expect(failedState.body.syncError).toContain('500')
  })

  it('returns skipped sync when online mode is off', async () => {
    const srv = await startTestServer()
    const response = await fetch(`${srv.base}/api/admin/sync`, {
      method: 'POST',
      headers: { authorization: authHeader() },
    })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { ok: boolean; skipped: boolean; message: string }
    expect(body.ok).toBe(true)
    expect(body.skipped).toBe(true)
    expect(body.message).toMatch(/Online mode is off/)
  })

  it('serves the legacy read-only timetable API', async () => {
    const srv = await startTestServer()
    const all = await getJson<Record<string, unknown>>(`${srv.base}/api`)
    expect(all.status).toBe(200)
    expect(Object.keys(all.body)).toContain('1')
    const month = await getJson<Record<string, unknown>>(`${srv.base}/api/1`)
    expect(month.status).toBe(200)
    expect(Object.keys(month.body)).toContain('1')
    const day = await getJson<number[][]>(`${srv.base}/api/1/1`)
    expect(day.status).toBe(200)
    expect(day.body).toHaveLength(6)
    const prayer = await getJson<number[]>(`${srv.base}/api/1/1/0`)
    expect(prayer.status).toBe(200)
    expect(prayer.body).toHaveLength(2)
    expect((await getJson(`${srv.base}/api/13`)).status).toBe(404)
    expect((await getJson(`${srv.base}/api/1/99`)).status).toBe(404)
    expect((await getJson(`${srv.base}/api/1/1/99`)).status).toBe(404)
  })

  it('serves the SPA and protects /admin', async () => {
    const srv = await startTestServer()
    const home = await fetch(`${srv.base}/`)
    expect(home.status).toBe(200)
    expect(await home.text()).toContain('<div id="app"></div>')
    const mobile = await fetch(`${srv.base}/mobile`)
    expect(mobile.status).toBe(200)

    const adminUnauth = await fetch(`${srv.base}/admin`)
    expect(adminUnauth.status).toBe(401)
    const adminAuth = await fetch(`${srv.base}/admin`, { headers: { authorization: authHeader() } })
    expect(adminAuth.status).toBe(200)
    expect(await adminAuth.text()).toContain('main.ts')

    const view = await fetch(`${srv.base}/view`, { redirect: 'manual' })
    expect(view.status).toBe(302)
    expect(view.headers.get('location')).toBe('/admin')

    const missing = await getJson(`${srv.base}/api/does-not-exist/nope`)
    expect(missing.status).toBe(404)
  })

  it('streams SSE updates when settings change', async () => {
    const srv = await startTestServer()
    const controller = new AbortController()
    const response = await fetch(`${srv.base}/api/events`, {
      headers: { accept: 'text/event-stream' },
      signal: controller.signal,
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/event-stream')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    const readUntil = async (needle: string, timeoutMs = 3000): Promise<string> => {
      const started = Date.now()
      while (!buffer.includes(needle)) {
        if (Date.now() - started > timeoutMs) {
          throw new Error(`Timed out waiting for ${needle}; got: ${buffer}`)
        }
        const chunk = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('SSE read timeout')), timeoutMs),
          ),
        ])
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
      }
      return buffer
    }

    try {
      await readUntil(': connected')
      expect(srv.bundle.store.update({ prefs: { orgName: 'SSE Masjid' } }).prefs.orgName).toBe(
        'SSE Masjid',
      )
      const received = await readUntil('event: update')
      expect(received).toContain('event: update')
      expect(received).toContain('"type":"config"')
    } finally {
      controller.abort()
      await reader.cancel().catch(() => {})
    }
  })

  it('generates and logs an initial password when none is configured', async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prayer-timetable-auth-'))
    const warnings: string[] = []
    const bundle = createApp({
      dataDir,
      now: () => FIXED_NOW,
      startTimers: false,
      publicDir: path.resolve(process.cwd(), 'src/web/public'),
      logger: {
        log: () => {},
        warn: (message: string) => warnings.push(message),
        error: () => {},
      },
    })
    cleanups.push(async () => {
      bundle.close()
      fs.rmSync(dataDir, { recursive: true, force: true })
    })
    expect(bundle.store.hasAuth()).toBe(true)
    const line = warnings.find((entry) => entry.includes('Generated initial password'))
    expect(line).toBeTruthy()
    const password = /Generated initial password: (\S+)/.exec(line!)![1]!
    expect(bundle.store.verifyPassword('admin', password)).toBe(true)
  })
})
