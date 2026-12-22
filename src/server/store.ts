import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PrayerSettings, Preferences } from '../shared/types.js'
import {
  DEFAULT_PREFS,
  DEFAULT_SETTINGS,
  normalizePreferences,
  normalizePrayerSettings,
} from './settings.js'

interface PersistedConfig {
  version: number
  prefs: Preferences
  settings: PrayerSettings
  syncedAt: string | null
  syncError: string | null
  logoFile: string | null
}

interface PersistedAuth {
  username: string
  salt: string
  hash: string
}

export interface StoreSnapshot {
  prefs: Preferences
  settings: PrayerSettings
  syncedAt: string | null
  syncError: string | null
  logoFile: string | null
}

const LOGO_TYPES: Record<string, string> = {
  png: 'png',
  jpeg: 'jpg',
  jpg: 'jpg',
  webp: 'webp',
  'svg+xml': 'svg',
}

export class ConfigStore {
  readonly dataDir: string
  private readonly configPath: string
  private readonly authPath: string
  private prefs: Preferences
  private settings: PrayerSettings
  private syncedAt: string | null = null
  private syncError: string | null = null
  private logoFile: string | null = null
  private auth: PersistedAuth | null = null
  private listeners = new Set<() => void>()

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir)
    this.configPath = path.join(this.dataDir, 'config.json')
    this.authPath = path.join(this.dataDir, 'auth.json')
    fs.mkdirSync(this.dataDir, { recursive: true })
    this.prefs = { ...DEFAULT_PREFS }
    this.settings = structuredClone(DEFAULT_SETTINGS)
    this.load()
  }

  private load(): void {
    if (fs.existsSync(this.configPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as Partial<PersistedConfig>
        this.prefs = normalizePreferences(raw.prefs, DEFAULT_PREFS)
        this.settings = normalizePrayerSettings(raw.settings, DEFAULT_SETTINGS)
        this.syncedAt = typeof raw.syncedAt === 'string' ? raw.syncedAt : null
        this.syncError = typeof raw.syncError === 'string' ? raw.syncError : null
        this.logoFile =
          typeof raw.logoFile === 'string' && fs.existsSync(path.join(this.dataDir, raw.logoFile))
            ? raw.logoFile
            : null
      } catch {
        // Corrupt config: keep defaults; a fresh save repairs it.
        this.prefs = { ...DEFAULT_PREFS }
        this.settings = structuredClone(DEFAULT_SETTINGS)
      }
    }
    if (fs.existsSync(this.authPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(this.authPath, 'utf8')) as Partial<PersistedAuth>
        if (
          typeof parsed.username === 'string' &&
          typeof parsed.salt === 'string' &&
          typeof parsed.hash === 'string'
        ) {
          this.auth = {
            username: parsed.username,
            salt: parsed.salt,
            hash: parsed.hash,
          }
        }
      } catch {
        this.auth = null
      }
    }
  }

  private atomicWrite(file: string, content: string, mode = 0o600): void {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
    const fd = fs.openSync(temp, 'w', mode)
    try {
      fs.writeFileSync(fd, content, 'utf8')
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    fs.renameSync(temp, file)
    this.adoptOwner(file)
  }

  /**
   * When running as root against a service-owned data directory (for example
   * `sudo prayer-timetable --set-password`), keep files owned by the directory
   * owner so the unprivileged service can read them.
   */
  private adoptOwner(file: string): void {
    if (typeof process.getuid !== 'function' || process.getuid() !== 0) return
    try {
      const dir = fs.statSync(this.dataDir)
      if (dir.uid === 0 && dir.gid === 0) return
      fs.chownSync(file, dir.uid, dir.gid)
    } catch {
      // Best effort; permission errors are surfaced by the caller later.
    }
  }

  private persist(): void {
    const persisted: PersistedConfig = {
      version: 1,
      prefs: this.prefs,
      settings: this.settings,
      syncedAt: this.syncedAt,
      syncError: this.syncError,
      logoFile: this.logoFile,
    }
    this.atomicWrite(this.configPath, JSON.stringify(persisted, null, 2))
  }

  snapshot(): StoreSnapshot {
    return {
      prefs: structuredClone(this.prefs),
      settings: structuredClone(this.settings),
      syncedAt: this.syncedAt,
      syncError: this.syncError,
      logoFile: this.logoFile,
    }
  }

  getPrefs(): Preferences {
    return structuredClone(this.prefs)
  }

  getSettings(): PrayerSettings {
    return structuredClone(this.settings)
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch {
        // A broken SSE client must not break the store.
      }
    }
  }

  update(input: { prefs?: unknown; settings?: unknown }): StoreSnapshot {
    const before = JSON.stringify({ prefs: this.prefs, settings: this.settings })
    if (input.prefs !== undefined) {
      this.prefs = normalizePreferences(input.prefs, this.prefs)
    }
    if (input.settings !== undefined) {
      this.settings = normalizePrayerSettings(input.settings, this.settings)
    }
    const after = JSON.stringify({ prefs: this.prefs, settings: this.settings })
    if (before !== after) {
      this.persist()
      this.emit()
    }
    return this.snapshot()
  }

  replaceOnlineSettings(settings: PrayerSettings, syncedAt: Date): StoreSnapshot {
    this.settings = normalizePrayerSettings(settings, DEFAULT_SETTINGS)
    this.syncedAt = syncedAt.toISOString()
    this.syncError = null
    this.persist()
    this.emit()
    return this.snapshot()
  }

  setSyncError(message: string | null): void {
    if (this.syncError === message) return
    this.syncError = message
    this.persist()
    this.emit()
  }

  hasAuth(): boolean {
    return this.auth !== null
  }

  ensureAuth(preferredPassword?: string): { created: boolean; generatedPassword?: string } {
    if (this.auth) return { created: false }
    const envPassword = process.env.PRAYER_ADMIN_PASSWORD
    if (preferredPassword) {
      this.setPassword(preferredPassword)
      return { created: true }
    }
    if (envPassword) {
      this.setPassword(envPassword)
      return { created: true }
    }
    const generated = crypto.randomBytes(9).toString('base64url')
    this.setPassword(generated)
    return { created: true, generatedPassword: generated }
  }

  setPassword(password: string): void {
    if (typeof password !== 'string' || password.length < 4) {
      throw new Error('Password must be at least 4 characters')
    }
    const salt = crypto.randomBytes(16)
    const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    this.auth = {
      username: 'admin',
      salt: salt.toString('base64'),
      hash: hash.toString('base64'),
    }
    this.atomicWrite(
      this.authPath,
      JSON.stringify(
        {
          username: this.auth.username,
          salt: this.auth.salt,
          hash: this.auth.hash,
        },
        null,
        2,
      ),
    )
  }

  verifyPassword(username: string, password: string): boolean {
    if (!this.auth) return false
    if (username !== this.auth.username) return false
    try {
      const salt = Buffer.from(this.auth.salt, 'base64')
      const expected = Buffer.from(this.auth.hash, 'base64')
      const actual = crypto.scryptSync(password, salt, expected.length, {
        N: 16384,
        r: 8,
        p: 1,
      })
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
    } catch {
      return false
    }
  }

  logoPath(): string | null {
    if (!this.logoFile) return null
    return path.join(this.dataDir, this.logoFile)
  }

  logoSig(): string | null {
    const logo = this.logoPath()
    if (!logo || !fs.existsSync(logo)) return null
    try {
      const stat = fs.statSync(logo)
      return `${stat.size}-${Math.round(stat.mtimeMs)}`
    } catch {
      return null
    }
  }

  saveLogo(dataUrl: string): string {
    if (typeof dataUrl !== 'string') throw new Error('Logo data URL required')
    const match = /^data:image\/([a-z0-9+.-]+);base64,(.+)$/i.exec(dataUrl.trim())
    if (!match) throw new Error('Logo must be a base64 image data URL')
    const mime = match[1]!.toLowerCase()
    const ext = LOGO_TYPES[mime]
    if (!ext) throw new Error('Logo must be PNG, JPEG, WebP or SVG')
    const buffer = Buffer.from(match[2]!.replace(/\s+/g, ''), 'base64')
    if (buffer.length === 0) throw new Error('Logo image is empty')
    if (buffer.length > 2 * 1024 * 1024) throw new Error('Logo image must be under 2 MB')
    for (const file of fs.readdirSync(this.dataDir)) {
      if (/^logo\.(png|jpg|webp|svg)$/.test(file)) {
        fs.rmSync(path.join(this.dataDir, file), { force: true })
      }
    }
    const filename = `logo.${ext}`
    const target = path.join(this.dataDir, filename)
    const temp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`
    fs.writeFileSync(temp, buffer, { mode: 0o644 })
    fs.renameSync(temp, target)
    this.adoptOwner(target)
    this.logoFile = filename
    this.persist()
    this.emit()
    return filename
  }

  clearLogo(): void {
    if (!this.logoFile) return
    const target = path.join(this.dataDir, this.logoFile)
    fs.rmSync(target, { force: true })
    this.logoFile = null
    this.persist()
    this.emit()
  }

  logoMime(): string {
    if (!this.logoFile) return 'image/png'
    if (this.logoFile.endsWith('.jpg')) return 'image/jpeg'
    if (this.logoFile.endsWith('.webp')) return 'image/webp'
    if (this.logoFile.endsWith('.svg')) return 'image/svg+xml'
    return 'image/png'
  }
}
