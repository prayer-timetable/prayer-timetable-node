import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express, { type Express, type NextFunction, type Request, type Response } from 'express'
import type { AdminConfigResponse } from '../shared/types.js'
import { localDate, TIMEZONE } from '../shared/time.js'
import { buildState, CITIES, cityInfo, currentTimetable } from './cities.js'
import { API_PRESETS } from '../shared/presets.js'
import {
  normalizePrayerSettings,
  normalizePreferences,
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
} from './settings.js'
import { ConfigStore } from './store.js'
import { SettingsSync } from './sync.js'
import { VERSION } from './version.js'

export interface CreateAppOptions {
  dataDir: string
  now?: () => Date
  fetchImpl?: typeof fetch
  startTimers?: boolean
  adminPassword?: string
  publicDir?: string
  logger?: Pick<Console, 'log' | 'warn' | 'error'>
}

export interface AppBundle {
  app: Express
  store: ConfigStore
  sync: SettingsSync
  close: () => void
}

function localIpAddress(): string {
  const interfaces = os.networkInterfaces()
  const preferred = ['wlan0', 'eth0', 'enp0s3', 'enp1s0']
  const candidates: Array<{ name: string; address: string }> = []
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        candidates.push({ name, address: entry.address })
      }
    }
  }
  for (const name of preferred) {
    const match = candidates.find((c) => c.name === name)
    if (match) return match.address
  }
  return candidates[0]?.address ?? '127.0.0.1'
}

function publicCandidates(explicit?: string): string[] {
  const dirname = path.dirname(fileURLToPath(import.meta.url))
  return [
    ...(explicit ? [path.resolve(explicit)] : []),
    path.join(dirname, 'public'),
    path.resolve(dirname, '../../src/web/public'),
    path.resolve(dirname, '../src/web/public'),
    path.resolve(process.cwd(), 'dist/public'),
    path.resolve(process.cwd(), 'src/web/public'),
  ]
}

function resolvePublicDir(explicit?: string): string {
  for (const candidate of publicCandidates(explicit)) {
    if (
      fs.existsSync(path.join(candidate, 'images', 'logo.png')) ||
      fs.existsSync(path.join(candidate, 'index.html'))
    ) {
      return candidate
    }
  }
  return publicCandidates(explicit)[0]!
}

function resolveIndexFile(publicDir: string): string | null {
  const dirname = path.dirname(fileURLToPath(import.meta.url))
  const candidates = [
    path.join(publicDir, 'index.html'),
    path.join(dirname, 'public', 'index.html'),
    path.resolve(dirname, '../../src/web/index.html'),
    path.resolve(dirname, '../src/web/index.html'),
    path.resolve(process.cwd(), 'dist/public/index.html'),
    path.resolve(process.cwd(), 'src/web/index.html'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function requireAdmin(store: ConfigStore) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization
    if (typeof header === 'string' && header.startsWith('Basic ')) {
      const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8')
      const separator = decoded.indexOf(':')
      if (separator >= 0) {
        const username = decoded.slice(0, separator)
        const password = decoded.slice(separator + 1)
        if (store.verifyPassword(username, password)) {
          next()
          return
        }
      }
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Prayer Timetable Admin", charset="UTF-8"')
    res.status(401).json({ error: 'Authentication required' })
  }
}

export function createApp(options: CreateAppOptions): AppBundle {
  const logger = options.logger ?? console
  const now = options.now ?? (() => new Date())
  const store = new ConfigStore(options.dataDir)
  const auth = store.ensureAuth(options.adminPassword)
  if (auth.generatedPassword) {
    logger.warn(
      `No admin password was configured. Generated initial password: ${auth.generatedPassword}`,
    )
    logger.warn('Change it in /admin → Security or run: prayer-timetable --set-password <password>')
  }
  const sync = new SettingsSync(store, {
    fetchImpl: options.fetchImpl,
    now,
    logger,
  })
  if (options.startTimers !== false) {
    sync.start()
  }

  const publicDir = resolvePublicDir(options.publicDir)
  const indexFile = resolveIndexFile(publicDir)
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '3mb' }))
  app.use(express.static(publicDir, { index: false, fallthrough: true }))

  const initialState = (): ReturnType<typeof buildState> => {
    const snapshot = store.snapshot()
    return buildState({
      nowMs: now().getTime(),
      prefs: snapshot.prefs,
      settings: snapshot.settings,
      store,
    })
  }

  const adminConfig = (): AdminConfigResponse => {
    const snapshot = store.snapshot()
    return {
      prefs: snapshot.prefs,
      settings: snapshot.settings,
      syncedAt: snapshot.syncedAt,
      syncError: snapshot.syncError,
      status: {
        version: VERSION,
        dataDir: store.dataDir,
        localIp: localIpAddress(),
        hasCustomLogo: Boolean(snapshot.logoFile),
      },
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      version: VERSION,
      uptime: Math.round(process.uptime()),
    })
  })

  app.get('/api/state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(initialState())
  })

  app.get('/api/cities', (_req, res) => {
    res.json({ cities: CITIES, presets: API_PRESETS })
  })

  const sseClients = new Set<Response>()
  const broadcast = (): void => {
    for (const client of sseClients) {
      try {
        client.write('event: update\ndata: {"type":"config"}\n\n')
      } catch {
        sseClients.delete(client)
      }
    }
  }
  const unsubscribe = store.onChange(broadcast)

  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders()
    res.write(': connected\n\n')
    sseClients.add(res)
    req.on('close', () => {
      sseClients.delete(res)
    })
  })

  const heartbeat = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(': ping\n\n')
      } catch {
        sseClients.delete(client)
      }
    }
  }, 25_000)
  heartbeat.unref?.()

  app.get('/api/logo', (_req, res) => {
    const custom = store.logoPath()
    if (custom && fs.existsSync(custom)) {
      res.setHeader('Content-Type', store.logoMime())
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(custom)
      return
    }
    const defaultLogo = path.join(publicDir, 'images', 'logo.png')
    if (fs.existsSync(defaultLogo)) {
      res.setHeader('Content-Type', 'image/png')
      res.setHeader('Cache-Control', 'public, max-age=3600')
      res.sendFile(defaultLogo)
      return
    }
    res.status(404).json({ error: 'Logo not found' })
  })

  const adminAuth = requireAdmin(store)

  app.get('/api/admin/config', adminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json(adminConfig())
  })

  app.put('/api/admin/config', adminAuth, (req, res) => {
    try {
      const body = (req.body ?? {}) as { prefs?: unknown; settings?: unknown }
      const before = store.getPrefs()
      store.update({ prefs: body.prefs, settings: body.settings })
      const after = store.getPrefs()
      if (after.online && (!before.online || before.url !== after.url)) {
        void sync.maybeSync(true)
      }
      res.json(adminConfig())
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
    }
  })

  app.post('/api/admin/sync', adminAuth, async (_req, res) => {
    try {
      const result = await sync.maybeSync(true)
      res.status(result.ok ? 200 : 502).json(result)
    } catch (error) {
      res.status(500).json({ ok: false, message: (error as Error).message })
    }
  })

  app.post('/api/admin/password', adminAuth, (req, res) => {
    try {
      const body = (req.body ?? {}) as { password?: unknown }
      if (typeof body.password !== 'string' || body.password.length < 4) {
        res.status(400).json({ error: 'Password must be at least 4 characters' })
        return
      }
      store.setPassword(body.password)
      res.json({ ok: true })
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
    }
  })

  app.post('/api/admin/logo', adminAuth, (req, res) => {
    try {
      const body = (req.body ?? {}) as { dataUrl?: unknown }
      store.saveLogo(String(body.dataUrl ?? ''))
      res.json({ ok: true, logoUrl: `/api/logo?sig=${store.logoSig() ?? 'custom'}` })
    } catch (error) {
      res.status(400).json({ error: (error as Error).message })
    }
  })

  app.delete('/api/admin/logo', adminAuth, (_req, res) => {
    store.clearLogo()
    res.json({ ok: true, logoUrl: '/api/logo' })
  })

  // Legacy read-only timetable API: /api, /api/:month, /api/:month/:day, /api/:month/:day/:prayer
  app.get('/api', (_req, res) => {
    const prefs = store.getPrefs()
    const year = localDate(now().getTime(), TIMEZONE).year
    res.json(currentTimetable(prefs.city, year))
  })

  app.get('/api/:month', (req, res) => {
    const prefs = store.getPrefs()
    const year = localDate(now().getTime(), TIMEZONE).year
    const map = currentTimetable(prefs.city, year)
    const month =
      map[String(req.params.month)] ??
      (map as Record<string, unknown>)[String(Number(req.params.month))]
    if (!month) {
      res.status(404).json({ error: 'Month not found' })
      return
    }
    res.json(month)
  })

  app.get('/api/:month/:day', (req, res) => {
    const prefs = store.getPrefs()
    const year = localDate(now().getTime(), TIMEZONE).year
    const map = currentTimetable(prefs.city, year)
    const month = (map[String(req.params.month)] ?? map[String(Number(req.params.month))]) as
      Record<string, unknown> | undefined
    const day = month?.[String(req.params.day)] ?? month?.[String(Number(req.params.day))]
    if (!day) {
      res.status(404).json({ error: 'Day not found' })
      return
    }
    res.json(day)
  })

  app.get('/api/:month/:day/:prayer', (req, res) => {
    const prefs = store.getPrefs()
    const year = localDate(now().getTime(), TIMEZONE).year
    const map = currentTimetable(prefs.city, year)
    const month = (map[String(req.params.month)] ?? map[String(Number(req.params.month))]) as
      Record<string, unknown> | undefined
    const day = (month?.[String(req.params.day)] ?? month?.[String(Number(req.params.day))]) as
      unknown[] | undefined
    const prayerIndex = Number(req.params.prayer)
    if (!day || !Number.isInteger(prayerIndex)) {
      res.status(404).json({ error: 'Prayer not found' })
      return
    }
    const prayer = day[prayerIndex]
    if (prayer === undefined) {
      res.status(404).json({ error: 'Prayer not found' })
      return
    }
    res.json(prayer)
  })

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' })
  })

  const sendIndex = (_req: Request, res: Response): void => {
    if (!indexFile) {
      res.status(503).send('Frontend is not built. Run `npm run build` first.')
      return
    }
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(indexFile)
  }

  app.get(['/', '/timetable', '/simple', '/mobile'], sendIndex)
  app.get(['/admin', '/admin/password', '/settings'], adminAuth, sendIndex)
  app.get('/view', (_req, res) => {
    res.redirect('/admin')
  })

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' && !req.path.startsWith('/api') && req.accepts('html')) {
      sendIndex(req, res)
      return
    }
    next()
  })

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Not found' })
  })

  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    logger.error('[server] error', err)
    if (req.path.startsWith('/api')) {
      res.status(500).json({ error: err.message })
    } else {
      res.status(500).send('Internal server error')
    }
  })

  const close = (): void => {
    unsubscribe()
    sync.stop()
    clearInterval(heartbeat)
    for (const client of sseClients) {
      try {
        client.end()
      } catch {
        // ignore
      }
    }
    sseClients.clear()
  }

  return { app, store, sync, close }
}

export {
  API_PRESETS,
  CITIES,
  ConfigStore,
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
  SettingsSync,
  VERSION,
  buildState,
  cityInfo,
  normalizePrayerSettings,
  normalizePreferences,
}
