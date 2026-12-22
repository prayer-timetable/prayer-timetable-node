import { resolveTheme } from '../../shared/display.js'
import { API_PRESETS } from '../../shared/presets.js'
import { formatTimePair, parseTimePair } from '../../shared/time.js'
import type { AdminConfigResponse, StateResponse, Theme } from '../../shared/types.js'
import { applyTheme } from './theme.js'

type StateFetcher = () => Promise<StateResponse>

interface ToastMessage {
  text: string
  error?: boolean
}

const PRAYER_LABELS = ['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']

const TABS = [
  { id: 'prayer', label: 'Prayer' },
  { id: 'screen', label: 'Display & Theme' },
  { id: 'locale', label: 'Locale & City' },
  { id: 'online', label: 'Online' },
  { id: 'security', label: 'Security' },
] as const

type TabId = (typeof TABS)[number]['id']

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function setAtPath(root: unknown, path: string, value: unknown): void {
  const parts = path.split('.')
  let target = root as Record<string, unknown>
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!
    const next = target[key]
    if (next === undefined || next === null) return
    target = next as Record<string, unknown>
  }
  target[parts[parts.length - 1]!] = value
}

async function fetchAdminConfig(): Promise<AdminConfigResponse> {
  const response = await fetch('/api/admin/config', {
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!response.ok) {
    throw new Error(`Admin config request failed (${response.status})`)
  }
  return (await response.json()) as AdminConfigResponse
}

function timeValue(pair: readonly number[]): string {
  return formatTimePair(pair)
}

function themeSwatches(themes: Theme[], selectedIndex: number): string {
  return themes
    .map((theme, index) => {
      const c = theme.colors
      return `<button type="button" class="theme-swatch${index === selectedIndex ? ' selected' : ''}" data-theme-index="${index}" title="${esc(theme.name)}">
        <span class="theme-preview">
          <span style="background:${c.primary}"></span>
          <span style="background:${c.secondary}"></span>
          <span style="background:${c.surface}"></span>
          <span style="background:${c.primaryContainer}"></span>
        </span>
        <span>${esc(theme.name)}${theme.dark ? ' · dark' : ''}</span>
      </button>`
    })
    .join('')
}

function checkbox(
  label: string,
  scope: 'prefs' | 'settings',
  path: string,
  checked: boolean,
  onlineLock = false,
): string {
  return `<label class="check-row"${onlineLock ? ' data-online-lock' : ''}>
    <input type="checkbox" data-scope="${scope}" data-path="${path}" data-kind="bool"${checked ? ' checked' : ''}${onlineLock ? ' data-online-lock' : ''} />
    <span>${esc(label)}</span>
  </label>`
}

function numberField(
  label: string,
  scope: 'prefs' | 'settings',
  path: string,
  value: number,
  min: number,
  max: number,
  onlineLock = false,
): string {
  return `<div class="field"${onlineLock ? ' data-online-lock' : ''}>
    <label>${esc(label)}</label>
    <input type="number" min="${min}" max="${max}" value="${esc(value)}" data-scope="${scope}" data-path="${path}" data-kind="int"${onlineLock ? ' data-online-lock' : ''} />
  </div>`
}

function timeField(
  label: string,
  scope: 'prefs' | 'settings',
  path: string,
  value: readonly number[],
  onlineLock = false,
): string {
  return `<div class="field"${onlineLock ? ' data-online-lock' : ''}>
    <label>${esc(label)}</label>
    <input type="time" value="${esc(timeValue(value))}" data-scope="${scope}" data-path="${path}" data-kind="pair"${onlineLock ? ' data-online-lock' : ''} />
  </div>`
}

function selectField(
  label: string,
  scope: 'prefs' | 'settings',
  path: string,
  value: string | number,
  options: Array<{ value: string | number; label: string }>,
  onlineLock = false,
): string {
  const opts = options
    .map(
      (opt) =>
        `<option value="${esc(opt.value)}"${String(opt.value) === String(value) ? ' selected' : ''}>${esc(opt.label)}</option>`,
    )
    .join('')
  return `<div class="field"${onlineLock ? ' data-online-lock' : ''}>
    <label>${esc(label)}</label>
    <select data-scope="${scope}" data-path="${path}"${onlineLock ? ' data-online-lock' : ''}>${opts}</select>
  </div>`
}

function prayerTab(config: AdminConfigResponse): string {
  const s = config.settings
  const methods = [
    { value: 'afterthis', label: 'After adhan' },
    { value: 'fixed', label: 'Fixed time' },
    { value: 'beforenext', label: 'Before next prayer' },
  ]
  const rows = PRAYER_LABELS.map((label, index) => {
    if (index === 1) {
      return `<div class="jamaah-row">
        <div class="prayer-label">${esc(label)}</div>
        <div class="jamaah-locked">—</div><div></div><div></div><div></div>
      </div>`
    }
    const method = s.jamaahMethods[index] || 'afterthis'
    const methodOptions = methods
      .map(
        (m) =>
          `<option value="${m.value}"${m.value === method ? ' selected' : ''}>${m.label}</option>`,
      )
      .join('')
    const offset = s.jamaahOffsets[index] ?? [0, 0]
    return `<div class="jamaah-row">
      <div class="prayer-label">${esc(label)}</div>
      <select data-scope="settings" data-path="jamaahMethods.${index}" data-kind="string" data-online-lock>${methodOptions}</select>
      <input type="number" min="0" max="48" value="${offset[0]}" data-scope="settings" data-path="jamaahOffsets.${index}.0" data-kind="int" data-online-lock aria-label="${esc(label)} hours" />
      <input type="number" min="0" max="59" value="${offset[1]}" data-scope="settings" data-path="jamaahOffsets.${index}.1" data-kind="int" data-online-lock aria-label="${esc(label)} minutes" />
      <div class="check-cell"><input type="checkbox" data-scope="settings" data-path="jamaahPerPrayer.${index}" data-kind="bool"${s.jamaahPerPrayer[index] ? ' checked' : ''} data-online-lock aria-label="${esc(label)} jamaah" /></div>
    </div>`
  }).join('')

  const hijriOptions = [-2, -1, 0, 1, 2].map((value) => ({
    value,
    label: value > 0 ? `+${value}` : String(value),
  }))
  if (!hijriOptions.some((o) => o.value === s.hijriOffset)) {
    hijriOptions.push({ value: s.hijriOffset, label: String(s.hijriOffset) })
  }

  return `
  <section class="tab-panel" data-panel="prayer">
    <div class="card">
      <h2>Jamaah calculations</h2>
      ${checkbox('Use online settings (fetch prayer settings from a URL)', 'prefs', 'online', config.prefs.online)}
      <div class="admin-note" data-online-note style="display:${config.prefs.online ? 'block' : 'none'}">
        Online mode is on. Prayer settings are fetched from the configured URL and the fields below are locked.
      </div>
      ${checkbox('Disable jamaah times (iqamah equals adhan)', 'settings', 'noJamaah', s.noJamaah, true)}
      <div class="jamaah-table">
        <div class="jamaah-head">
          <div>Prayer</div><div>Method</div><div>Hours</div><div>Mins</div><div>On</div>
        </div>
        ${rows}
      </div>
      <p class="hint">Method: <strong>After adhan</strong> adds hours:minutes to the adhan; <strong>Fixed time</strong> uses the clock time in hours:minutes; <strong>Before next prayer</strong> counts back from the next prayer (Isha from midnight).</p>
    </div>
    <div class="card">
      <h2>Join prayers &amp; Hijri</h2>
      <div class="field-row">
        ${selectField('Hijri calendar adjustment (days)', 'settings', 'hijriOffset', s.hijriOffset, hijriOptions, true)}
      </div>
      ${checkbox('Join Dhuhr + Asr', 'settings', 'joinDhuhr', s.joinDhuhr, true)}
      ${checkbox('Join Maghrib + Isha', 'settings', 'joinMaghrib', s.joinMaghrib, true)}
    </div>
    <div class="card">
      <h2>Jumu'ah &amp; Taraweeh</h2>
      ${checkbox("Enable Jumu'ah 1 (replaces Dhuhr on Friday)", 'settings', 'jummuah1Enabled', s.jummuah1Enabled, true)}
      <div class="field-row">
        ${timeField("Jumu'ah 1 time", 'settings', 'jummuahTime', s.jummuahTime, true)}
        ${timeField("Jumu'ah 2 time", 'settings', 'jummuahTime2', s.jummuahTime2, true)}
        ${numberField("Jumu'ah length (mins)", 'settings', 'jummuahMinutes', s.jummuahMinutes, 1, 240, true)}
        ${timeField('Taraweeh time', 'settings', 'taraweehTime', s.taraweehTime, true)}
      </div>
      ${checkbox("Enable Jumu'ah 2 (replaces Dhuhr on Friday)", 'settings', 'jummuah2Enabled', s.jummuah2Enabled, true)}
    </div>
  </section>`
}

function screenTab(config: AdminConfigResponse, state: StateResponse): string {
  const p = config.prefs
  const previewSrc = `/api/logo?sig=${encodeURIComponent(state.logoSig ?? 'default')}`
  return `
  <section class="tab-panel" data-panel="screen">
    <div class="card">
      <h2>Theme</h2>
      <p class="hint">13 themes. In Bosnian, the Default theme uses the Dzemat colours.</p>
      <div class="theme-grid">${themeSwatches(state.themes, p.theme)}</div>
    </div>
    <div class="card">
      <h2>Organisation &amp; logo</h2>
      <div class="field">
        <label>Organisation name (shown in the footer)</label>
        <input type="text" maxlength="120" value="${esc(p.orgName)}" data-scope="prefs" data-path="orgName" />
      </div>
      <div class="field">
        <span class="field-label">Logo</span>
        <div class="logo-preview-row">
          <div class="logo-preview-box"><img id="logo-preview" src="${esc(previewSrc)}" alt="Current logo" /></div>
          <input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp,image/svg+xml" />
          <button type="button" class="btn btn-quiet" id="logo-remove">Remove custom logo</button>
        </div>
        <p class="hint">PNG, JPEG, WebP or SVG, up to 2 MB. The default logo is tinted with the active theme; uploaded logos keep their own colours.</p>
      </div>
    </div>
    <div class="card">
      <h2>Screen &amp; overlays</h2>
      <div class="field-row">
        ${selectField('Layout', 'prefs', 'orientation', p.orientation, [
          { value: 'auto', label: 'Auto (screen shape)' },
          { value: 'portrait', label: 'Portrait (1080×1920)' },
          { value: 'landscape', label: 'Landscape (1920×1080)' },
        ])}
      </div>
      ${checkbox('Show "turn off mobile phones" screen during prayer', 'prefs', 'showMobileMessage', p.showMobileMessage)}
      ${checkbox('60-second countdown before prayer / iqamah', 'prefs', 'prePrayerCountdown', p.prePrayerCountdown)}
      ${checkbox('Extra overlay languages (Arabic, Urdu, Bengali)', 'prefs', 'extraOverlayLanguages', p.extraOverlayLanguages)}
      ${checkbox('Power save mode (black screen after Isha until before Fajr)', 'prefs', 'powerSave', p.powerSave)}
      <div class="field-row">
        ${numberField('Power save starts (minutes after Isha)', 'prefs', 'powerSaveAfterIsha', p.powerSaveAfterIsha, 0, 600)}
        ${numberField('Power save ends (minutes before Fajr)', 'prefs', 'powerSaveBeforeFajr', p.powerSaveBeforeFajr, 0, 600)}
      </div>
    </div>
  </section>`
}

function localeTab(config: AdminConfigResponse, state: StateResponse): string {
  const p = config.prefs
  const cityOptions = state.cities.map((city) => ({ value: city.id, label: city.name }))
  return `
  <section class="tab-panel" data-panel="locale">
    <div class="card">
      <h2>Language &amp; city</h2>
      <div class="field-row">
        ${selectField('Language', 'prefs', 'locale', p.locale, [
          { value: 'english', label: 'English' },
          { value: 'bosnian', label: 'Bosnian' },
          { value: 'arabic', label: 'Arabic' },
        ])}
        ${selectField('City timetable', 'prefs', 'city', p.city, cityOptions)}
      </div>
      <p class="hint">28 Irish city timetables are bundled, with normal and leap-year tables selected automatically. The timezone is fixed to Europe/Dublin (Irish Summer Time is applied automatically).</p>
    </div>
  </section>`
}

function onlineTab(config: AdminConfigResponse): string {
  const p = config.prefs
  const presetUrl = API_PRESETS.find((preset) => preset.url === p.url)?.url ?? 'custom'
  const presetOptions = [
    ...API_PRESETS.map((preset) => ({
      value: preset.url,
      label: `${preset.name} (${preset.url})`,
    })),
    { value: 'custom', label: 'Custom URL' },
  ]
    .map(
      (opt) =>
        `<option value="${esc(opt.value)}"${opt.value === presetUrl ? ' selected' : ''}>${esc(opt.label)}</option>`,
    )
    .join('')
  const synced = config.syncedAt ? new Date(config.syncedAt).toLocaleString() : 'Never'
  return `
  <section class="tab-panel" data-panel="online">
    <div class="card">
      <h2>Online settings</h2>
      <p class="hint">When online mode is on, prayer/jamaah/jumu'ah settings are fetched from the URL below and overwrite the local prayer settings. The fetch runs at startup, every hour and on reconnect (minimum 59 minutes between automatic fetches).</p>
      ${checkbox('Enable online mode', 'prefs', 'online', p.online)}
      <div class="field">
        <label>Preset</label>
        <select id="preset-select" data-role="preset">${presetOptions}</select>
      </div>
      <div class="field">
        <label>Settings URL</label>
        <input type="url" id="url-input" value="${esc(p.url)}" data-scope="prefs" data-path="url" />
      </div>
      <div class="field-row">
        <div>
          <button type="button" class="btn btn-quiet" id="sync-now">Fetch now</button>
        </div>
      </div>
      <dl class="kv">
        <dt>Last synced</dt><dd>${esc(synced)}</dd>
        <dt>Status</dt><dd>${config.syncError ? `Error: ${esc(config.syncError)}` : p.online ? 'OK' : 'Offline mode (local settings)'}</dd>
        <dt>Local settings endpoint</dt><dd>http://${esc(config.status.localIp)}:${esc(window.location.port || '80')}/api/state</dd>
      </dl>
    </div>
  </section>`
}

function securityTab(config: AdminConfigResponse): string {
  const adminUrl = `http://${config.status.localIp}:${window.location.port || '80'}/admin`
  const kioskUrl = `http://${config.status.localIp}:${window.location.port || '80'}/`
  return `
  <section class="tab-panel" data-panel="security">
    <div class="card">
      <h2>Change admin password</h2>
      <p class="hint">The admin area uses HTTP Basic Auth (user <strong>admin</strong>). The password is stored as a salted scrypt hash in the data directory. After changing it, the browser will prompt for the new credentials.</p>
      <div class="field-row">
        <div class="field">
          <label>New password</label>
          <input type="password" id="new-password" autocomplete="new-password" />
        </div>
        <div class="field">
          <label>Confirm password</label>
          <input type="password" id="confirm-password" autocomplete="new-password" />
        </div>
      </div>
      <button type="button" class="btn btn-quiet" id="change-password">Update password</button>
    </div>
    <div class="card">
      <h2>Device &amp; version</h2>
      <dl class="kv">
        <dt>Version</dt><dd>${esc(config.status.version)}</dd>
        <dt>Kiosk URL</dt><dd>${esc(kioskUrl)}</dd>
        <dt>Admin URL</dt><dd>${esc(adminUrl)}</dd>
        <dt>Data directory</dt><dd>${esc(config.status.dataDir)}</dd>
        <dt>Custom logo</dt><dd>${config.status.hasCustomLogo ? 'Yes' : 'No (bundled default)'}</dd>
      </dl>
    </div>
  </section>`
}

export function activeTabFromHash(fallback: TabId = 'prayer'): TabId {
  const hash = window.location.hash.replace('#', '')
  const found = TABS.find((tab) => tab.id === hash)
  return found ? found.id : fallback
}

export async function initAdmin(app: HTMLElement, fetchState: StateFetcher): Promise<void> {
  document.body.classList.add('admin-body')
  app.innerHTML = `<div class="admin"><div class="admin-header"><div><h1>Prayer Timetable</h1><p class="sub">Loading…</p></div></div></div>`
  try {
    const [state, config] = await Promise.all([fetchState(), fetchAdminConfig()])
    mountAdmin(app, state, config, activeTabFromHash(), null, fetchState)
  } catch (error) {
    app.innerHTML = `<div class="admin"><div class="admin-header"><div><h1>Prayer Timetable</h1><p class="sub">Admin unavailable</p></div></div>
      <div class="admin-main"><div class="card"><h2>Could not load admin</h2><p class="hint">${esc((error as Error).message)}</p><a class="btn btn-quiet" href="/admin">Retry</a></div></div></div>`
  }
}

function mountAdmin(
  app: HTMLElement,
  state: StateResponse,
  config: AdminConfigResponse,
  activeTab: TabId,
  toast: ToastMessage | null,
  fetchState: StateFetcher,
): void {
  const draftPrefs = structuredClone(config.prefs)
  const draftSettings = structuredClone(config.settings)

  app.innerHTML = `
  <div class="admin" id="admin-root">
    <header class="admin-header">
      <div>
        <h1>Prayer Timetable</h1>
        <p class="sub">${esc(config.prefs.orgName || 'Organisation')} · ${esc(state.cities.find((c) => c.id === config.prefs.city)?.name ?? config.prefs.city)} · v${esc(config.status.version)}</p>
      </div>
      <nav class="admin-nav">
        <a class="btn btn-secondary" href="/" target="_blank" rel="noreferrer">Open kiosk</a>
        <button type="button" class="btn btn-primary" id="save-config">Save changes</button>
      </nav>
    </header>
    <nav class="admin-tabs" role="tablist">
      ${TABS.map((tab) => `<button type="button" class="tab-btn${tab.id === activeTab ? ' active' : ''}" data-tab="${tab.id}" role="tab">${esc(tab.label)}</button>`).join('')}
    </nav>
    <div class="admin-status">
      <div class="toast${toast ? ' show' : ''}${toast?.error ? ' error' : ''}" id="toast">${esc(toast?.text ?? '')}</div>
    </div>
    <main class="admin-main">
      <form id="admin-form" autocomplete="off">
        ${prayerTab(config)}
        ${screenTab(config, state)}
        ${localeTab(config, state)}
        ${onlineTab(config)}
        ${securityTab(config)}
      </form>
    </main>
  </div>`

  const root = document.getElementById('admin-root')!
  applyTheme(root, resolveTheme(state.themes, draftPrefs).colors)

  const form = document.getElementById('admin-form') as HTMLFormElement
  const toastEl = document.getElementById('toast')!

  const showToast = (text: string, error = false): void => {
    toastEl.textContent = text
    toastEl.classList.add('show')
    toastEl.classList.toggle('error', error)
  }

  const setActiveTab = (tabId: TabId): void => {
    root.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId)
    })
    root.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tabId)
    })
    history.replaceState(null, '', `#${tabId}`)
  }
  root.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      setActiveTab(btn.dataset.tab as TabId)
    })
  })
  root.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.panel === activeTab)
  })
  if (window.location.hash !== `#${activeTab}`) {
    history.replaceState(null, '', `#${activeTab}`)
  }

  const lockOnline = (online: boolean): void => {
    root.querySelectorAll<HTMLElement>('[data-online-lock]').forEach((el) => {
      const input = el as HTMLInputElement | HTMLSelectElement
      input.disabled = online
      if (el.classList.contains('field') || el.classList.contains('check-row')) {
        el.style.opacity = online ? '0.55' : ''
      }
    })
    const note = root.querySelector<HTMLElement>('[data-online-note]')
    if (note) note.style.display = online ? 'block' : 'none'
  }
  lockOnline(draftPrefs.online)

  const handleField = (event: Event): void => {
    const target = event.target as HTMLInputElement | HTMLSelectElement | null
    if (!target || !target.dataset.scope) return
    const scope = target.dataset.scope as 'prefs' | 'settings'
    const path = target.dataset.path
    if (!path) return
    const kind = target.dataset.kind
    let value: unknown
    if (target instanceof HTMLInputElement && target.type === 'checkbox') {
      value = target.checked
    } else if (kind === 'int') {
      const number = Number((target as HTMLInputElement).value)
      if (!Number.isFinite(number)) return
      value = Math.trunc(number)
    } else if (kind === 'pair') {
      const parsed = parseTimePair((target as HTMLInputElement).value)
      if (!parsed) return
      value = parsed
    } else {
      value = target.value
    }
    const draft = scope === 'prefs' ? draftPrefs : draftSettings
    setAtPath(draft, path, value)
    if (scope === 'prefs' && path === 'online') {
      lockOnline(Boolean(value))
    }
    if (scope === 'prefs' && path === 'url') {
      const presetSelect = document.getElementById('preset-select') as HTMLSelectElement | null
      if (presetSelect) {
        const match = API_PRESETS.find((preset) => preset.url === value)
        presetSelect.value = match ? match.url : 'custom'
      }
    }
  }
  form.addEventListener('submit', (event) => event.preventDefault())
  form.addEventListener('change', handleField)
  form.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement | null
    if (target?.type === 'checkbox') handleField(event)
  })

  const presetSelect = document.getElementById('preset-select') as HTMLSelectElement | null
  presetSelect?.addEventListener('change', () => {
    if (presetSelect.value === 'custom') return
    draftPrefs.url = presetSelect.value
    const urlInput = document.getElementById('url-input') as HTMLInputElement | null
    if (urlInput) urlInput.value = presetSelect.value
  })

  root.querySelectorAll<HTMLElement>('.theme-swatch').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = Number(btn.dataset.themeIndex)
      draftPrefs.theme = index
      root.querySelectorAll<HTMLElement>('.theme-swatch').forEach((other) => {
        other.classList.toggle('selected', Number(other.dataset.themeIndex) === index)
      })
      applyTheme(root, resolveTheme(state.themes, { ...draftPrefs, theme: index }).colors)
    })
  })

  const logoPreview = document.getElementById('logo-preview') as HTMLImageElement | null
  const logoFile = document.getElementById('logo-file') as HTMLInputElement | null
  logoFile?.addEventListener('change', () => {
    const file = logoFile.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      showToast('Logo image must be under 2 MB', true)
      logoFile.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = async () => {
      try {
        const response = await fetch('/api/admin/logo', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dataUrl: String(reader.result ?? '') }),
        })
        const body = (await response.json()) as { logoUrl?: string; error?: string }
        if (!response.ok) throw new Error(body.error ?? `Upload failed (${response.status})`)
        if (logoPreview && body.logoUrl) logoPreview.src = body.logoUrl
        showToast('Logo saved')
      } catch (error) {
        showToast((error as Error).message, true)
      } finally {
        logoFile.value = ''
      }
    }
    reader.readAsDataURL(file)
  })
  document.getElementById('logo-remove')?.addEventListener('click', async () => {
    try {
      const response = await fetch('/api/admin/logo', {
        method: 'DELETE',
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(`Remove failed (${response.status})`)
      if (logoPreview) logoPreview.src = `/api/logo?sig=${Date.now()}`
      showToast('Custom logo removed')
    } catch (error) {
      showToast((error as Error).message, true)
    }
  })

  const saveButton = document.getElementById('save-config') as HTMLButtonElement | null
  saveButton?.addEventListener('click', async () => {
    saveButton.disabled = true
    try {
      const response = await fetch('/api/admin/config', {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prefs: draftPrefs, settings: draftSettings }),
      })
      const body = (await response.json()) as AdminConfigResponse & { error?: string }
      if (!response.ok) throw new Error(body.error ?? `Save failed (${response.status})`)
      const freshState = await fetchState()
      mountAdmin(app, freshState, body, activeTab, { text: 'Changes saved' }, fetchState)
    } catch (error) {
      showToast((error as Error).message, true)
      if (saveButton) saveButton.disabled = false
    }
  })

  document.getElementById('sync-now')?.addEventListener('click', async () => {
    try {
      showToast('Fetching settings…')
      const response = await fetch('/api/admin/sync', {
        method: 'POST',
        credentials: 'same-origin',
      })
      const body = (await response.json()) as { ok: boolean; message?: string; error?: string }
      if (!body.ok) {
        showToast(body.message ?? body.error ?? 'Fetch failed', true)
        return
      }
      const freshState = await fetchState()
      const freshConfig = await fetchAdminConfig()
      mountAdmin(
        app,
        freshState,
        freshConfig,
        'online',
        { text: body.message ?? 'Settings fetched' },
        fetchState,
      )
    } catch (error) {
      showToast((error as Error).message, true)
    }
  })

  document.getElementById('change-password')?.addEventListener('click', async () => {
    const passwordInput = document.getElementById('new-password') as HTMLInputElement | null
    const confirmInput = document.getElementById('confirm-password') as HTMLInputElement | null
    const password = passwordInput?.value ?? ''
    if (password.length < 4) {
      showToast('Password must be at least 4 characters', true)
      return
    }
    if (password !== (confirmInput?.value ?? '')) {
      showToast('Passwords do not match', true)
      return
    }
    try {
      const response = await fetch('/api/admin/password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const body = (await response.json()) as { ok?: boolean; error?: string }
      if (!response.ok) throw new Error(body.error ?? `Password update failed (${response.status})`)
      if (passwordInput) passwordInput.value = ''
      if (confirmInput) confirmInput.value = ''
      showToast('Password updated')
    } catch (error) {
      showToast((error as Error).message, true)
    }
  })

  // Keep the URL hash in sync when using browser back/forward.
  window.onhashchange = () => {
    const tab = activeTabFromHash(activeTab)
    root.querySelectorAll<HTMLElement>('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab)
    })
    root.querySelectorAll<HTMLElement>('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab)
    })
  }
}
