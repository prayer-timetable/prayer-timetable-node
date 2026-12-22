import { parseOnlineSettings } from './settings.js'
import type { ConfigStore } from './store.js'

export interface SyncResult {
  ok: boolean
  skipped?: boolean
  message: string
  syncedAt?: string | null
}

export interface SettingsSyncOptions {
  fetchImpl?: typeof fetch
  now?: () => Date
  timeoutMs?: number
  intervalMs?: number
  logger?: Pick<Console, 'warn' | 'error' | 'log'>
}

export class SettingsSync {
  private readonly store: ConfigStore
  private readonly fetchImpl: typeof fetch
  private readonly now: () => Date
  private readonly timeoutMs: number
  private readonly intervalMs: number
  private readonly logger: Pick<Console, 'warn' | 'error' | 'log'>
  private timer: NodeJS.Timeout | null = null
  private lastAttemptAt = 0
  private inFlight: Promise<SyncResult> | null = null

  constructor(store: ConfigStore, options: SettingsSyncOptions = {}) {
    this.store = store
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => new Date())
    this.timeoutMs = options.timeoutMs ?? 10_000
    this.intervalMs = options.intervalMs ?? 60_000
    this.logger = options.logger ?? console
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => {
      void this.maybeSync()
    }, this.intervalMs)
    this.timer.unref?.()
    void this.maybeSync()
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  maybeSync(force = false): Promise<SyncResult> {
    if (this.inFlight) return this.inFlight
    const prefs = this.store.getPrefs()
    if (!prefs.online) {
      return Promise.resolve({ ok: true, skipped: true, message: 'Online mode is off' })
    }
    const nowMs = this.now().getTime()
    const snapshot = this.store.snapshot()
    if (!force) {
      if (snapshot.syncedAt) {
        const syncedMs = Date.parse(snapshot.syncedAt)
        if (Number.isFinite(syncedMs) && nowMs - syncedMs < 59 * 60_000) {
          return Promise.resolve({
            ok: true,
            skipped: true,
            message: 'Synced recently',
            syncedAt: snapshot.syncedAt,
          })
        }
      }
      if (this.lastAttemptAt && nowMs - this.lastAttemptAt < 5 * 60_000) {
        return Promise.resolve({
          ok: true,
          skipped: true,
          message: 'Retry window not reached',
          syncedAt: snapshot.syncedAt,
        })
      }
    }
    const promise = this.fetchAndApply(prefs.url)
    this.inFlight = promise.finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async fetchAndApply(url: string): Promise<SyncResult> {
    const now = this.now()
    this.lastAttemptAt = now.getTime()
    let target: URL
    try {
      target = new URL(url)
      if (target.protocol !== 'http:' && target.protocol !== 'https:') {
        throw new Error('URL must start with http:// or https://')
      }
    } catch (error) {
      const message = `Invalid settings URL: ${(error as Error).message}`
      this.store.setSyncError(message)
      return { ok: false, message, syncedAt: this.store.snapshot().syncedAt }
    }

    try {
      const response = await this.fetchImpl(target, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      })
      if (!response.ok) {
        throw new Error(`Settings server responded ${response.status}`)
      }
      const payload = (await response.json()) as unknown
      const settings = parseOnlineSettings(payload)
      this.store.replaceOnlineSettings(settings, now)
      const result: SyncResult = {
        ok: true,
        message: 'Successfully fetched settings',
        syncedAt: now.toISOString(),
      }
      this.logger.log(`[sync] settings updated from ${target.origin}${target.pathname}`)
      return result
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'TimeoutError'
          ? 'Settings fetch timed out'
          : (error as Error).message
      this.store.setSyncError(message)
      this.logger.warn(`[sync] failed: ${message}`)
      return { ok: false, message, syncedAt: this.store.snapshot().syncedAt }
    }
  }
}
