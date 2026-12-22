import './style.css'
import {
  capitalize,
  computeView,
  mobileOffMessageLines,
  mobileOffReasonLines,
  prayerBeginLines,
  type DisplayView,
} from '../../shared/display.js'
import {
  dateKey,
  formatHHmm,
  localDate,
  localDateTime,
  monthName,
  pad2,
  printDuration,
} from '../../shared/time.js'
import type { StateResponse } from '../../shared/types.js'
import { initAdmin } from './admin.js'
import { applyTheme } from './theme.js'

const app = document.getElementById('app')!

function htmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function qs<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const el = root.querySelector(selector)
  if (!el) throw new Error(`Missing element: ${selector}`)
  return el as T
}

// ---- shared fetch / SSE helpers ---------------------------------------------

async function fetchState(): Promise<StateResponse> {
  const response = await fetch('/api/state', { cache: 'no-store' })
  if (!response.ok) throw new Error(`State request failed (${response.status})`)
  return (await response.json()) as StateResponse
}

function connectEvents(onUpdate: () => void): EventSource {
  const source = new EventSource('/api/events')
  source.addEventListener('update', () => onUpdate())
  return source
}

// ---- kiosk ------------------------------------------------------------------

let state: StateResponse | null = null
let overlaySignature = ''
let hideOverlayTimer: number | undefined
let lastActualDateKey = ''
let clockSkew = 0
let loading = false
let kioskElements: {
  root: HTMLElement
  overlay: HTMLElement
  timetable: HTMLElement
  clockMain: HTMLElement
  clockSec: HTMLElement
  fullDate: HTMLElement
  fullHijri: HTMLElement
  dateLines: HTMLElement[]
  hijriLines: HTMLElement[]
  countName: HTMLElement
  countTime: HTMLElement
  progressFill: HTMLElement
  footerDay: HTMLElement
  footerOrg: HTMLElement
  logoSlots: HTMLElement[]
} | null = null

function kioskTemplate(): string {
  return `
  <div class="kiosk layout-portrait" id="kiosk">
    <div class="bg" aria-hidden="true">
      <div class="bg-base"></div>
      <div class="bg-pattern"></div>
      <div class="bg-left"></div>
      <div class="bg-arches">
        <div class="arch arch-main"></div>
        <div class="arch arch-top"></div>
        <div class="arch arch-border"></div>
      </div>
    </div>
    <div class="screen-content">
      <header class="header">
        <div class="header-left">
          <div class="stack date-stack">
            <div class="stack-small" data-date-line="0"></div>
            <div class="stack-large" data-date-line="1"></div>
            <div class="stack-small" data-date-line="2"></div>
          </div>
        </div>
        <div class="header-center"><div class="logo-slot header-logo"></div></div>
        <div class="header-right">
          <div class="stack hijri-stack">
            <div class="stack-small" data-hijri-line="0"></div>
            <div class="stack-large" data-hijri-line="1"></div>
            <div class="stack-small" data-hijri-line="2"></div>
          </div>
        </div>
      </header>
      <main class="home">
        <div class="left-col">
          <div class="logo-left"><div class="logo-slot panel-logo"></div></div>
          <div class="clock-block">
            <div class="full-date" data-full-date></div>
            <div class="clock-time">
              <span class="clock-main" data-clock-main></span><span class="clock-sec" data-clock-sec></span>
            </div>
            <div class="full-hijri" data-full-hijri></div>
          </div>
          <div class="countdown">
            <div class="countdown-text">
              <span class="countdown-name" data-count-name></span>
              <span class="countdown-time" data-count-time></span>
            </div>
            <div class="progress-track"><div class="progress-fill" data-progress-fill></div></div>
          </div>
        </div>
        <div class="right-col">
          <div class="bismillah-wrap">
            <div class="bismillah-icon" aria-hidden="true"></div>
          </div>
          <div class="timetable-wrap" data-timetable></div>
        </div>
      </main>
      <footer class="footer">
        <div class="footer-left">
          <a class="footer-city" href="/admin#locale" data-footer-day></a>
        </div>
        <div class="footer-center" data-org></div>
        <div class="footer-right">
          <a class="footer-menu" href="/admin" aria-label="Settings" title="Settings">
            <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M4 6h16M4 12h16M4 18h16"/>
            </svg>
          </a>
        </div>
      </footer>
    </div>
    <div class="overlay-root" id="overlay-root" data-overlay="none"></div>
  </div>`
}

function layoutFor(state: StateResponse): 'portrait' | 'landscape' {
  const pref = state.prefs.orientation
  if (pref === 'portrait' || pref === 'landscape') return pref
  return window.innerHeight >= window.innerWidth ? 'portrait' : 'landscape'
}

function renderLogoSlots(s: StateResponse): void {
  if (!kioskElements) return
  const url = s.logoSig ? `/api/logo?sig=${encodeURIComponent(s.logoSig)}` : '/api/logo'
  for (const slot of kioskElements.logoSlots) {
    slot.innerHTML = s.logoSig
      ? `<img class="logo-img" src="${url}" alt="Logo" />`
      : `<div class="logo-mask" style="-webkit-mask-image:url('${url}');mask-image:url('${url}')"></div>`
  }
}

function buildTimetable(s: StateResponse, view: DisplayView): void {
  if (!kioskElements) return
  const container = kioskElements.timetable
  const hasJamaah = view.effective.jamaahOn
  const terms = view.translation.terms
  const settings = s.settings
  const table = document.createElement('div')
  table.className = `timetable${hasJamaah ? ' has-jamaah' : ''}`

  const header = document.createElement('div')
  header.className = 'timetable-header'
  const headerCells: string[] = [terms.prayer, terms.adhan]
  if (hasJamaah) headerCells.push(terms.iqamah)
  for (const label of headerCells) {
    const cell = document.createElement('div')
    cell.className = 'tt-head-cell'
    cell.textContent = label.toUpperCase()
    header.appendChild(cell)
  }
  table.appendChild(header)

  const rows = document.createElement('div')
  rows.className = 'timetable-rows'
  view.displayed.forEach((prayer, index) => {
    const row = document.createElement('div')
    row.className = 'prayer-row'
    row.dataset.rowIndex = String(index)

    const joinMaghrib = prayer.originalIndex === 5 && settings.joinMaghrib
    const joinDhuhr = prayer.originalIndex === 3 && settings.joinDhuhr
    const isJoin = joinMaghrib || joinDhuhr
    const label = prayer.name

    const nameCell = document.createElement('div')
    nameCell.className = 'tt-name'
    nameCell.textContent = label.toUpperCase()
    row.appendChild(nameCell)

    const adhanTime = formatHHmm(prayer.prayerTime, s.timezone)
    const jamaahTime = formatHHmm(prayer.jamaahTime, s.timezone)

    const adhanCell = document.createElement('div')
    adhanCell.className = 'tt-time tt-adhan'
    if (isJoin) {
      if (hasJamaah) {
        adhanCell.textContent = terms.join.toUpperCase()
      } else {
        adhanCell.textContent = terms.join.toUpperCase()
        adhanCell.classList.add('tt-join-solo')
      }
    } else {
      adhanCell.textContent = adhanTime
    }
    row.appendChild(adhanCell)

    if (hasJamaah) {
      const jamaahCell = document.createElement('div')
      jamaahCell.className = 'tt-time tt-jamaah'
      jamaahCell.textContent = isJoin ? ' ' : jamaahTime
      row.appendChild(jamaahCell)
    }

    rows.appendChild(row)
  })
  table.appendChild(rows)
  container.replaceChildren(table)
}

function updateRowHighlights(view: DisplayView): void {
  if (!kioskElements) return
  const rows = kioskElements.timetable.querySelectorAll<HTMLElement>('.prayer-row')
  rows.forEach((row) => {
    const index = Number(row.dataset.rowIndex)
    row.classList.toggle('is-next', index === view.nextIndex)
  })
}

function updateOverlay(s: StateResponse, view: DisplayView, nowMs: number): void {
  if (!kioskElements) return
  const root = kioskElements.overlay
  let type: 'none' | 'countdown' | 'message' | 'powersave' = 'none'
  if (view.prePrayerCountdownSeconds !== null) type = 'countdown'
  else if (view.showMobileOverlay) type = 'message'
  else if (view.powerSaveActive) type = 'powersave'

  let signature = type
  if (type === 'countdown') {
    signature += `|${view.prePrayerCountdownSeconds}|${s.prefs.locale}|${s.prefs.extraOverlayLanguages}`
  } else if (type === 'message') {
    signature += `|${formatHHmm(nowMs, s.timezone)}|${s.prefs.locale}|${s.prefs.extraOverlayLanguages}|${view.activeOverlayPrayer?.name ?? ''}|${view.activeOverlayPrayer?.isJummuah ? 1 : 0}|${view.activeOverlayPrayer?.originalIndex ?? -1}`
  } else if (type === 'powersave') {
    signature += `|${s.prefs.locale}`
  }

  if (signature === overlaySignature) return
  overlaySignature = signature
  root.dataset.overlay = type
  root.classList.toggle('is-shown', type !== 'none')
  root.classList.remove('is-active')
  if (type === 'none') {
    root.innerHTML = ''
    return
  }

  const settingsButton = `<a class="overlay-settings" href="/admin" aria-label="Settings" title="Settings">
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.08a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.08a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03z"/>
    </svg>
  </a>`

  if (type === 'powersave') {
    root.innerHTML = settingsButton
    return
  }

  const linesHtml = (
    lines: Array<{ text: string; fontFamily: string; direction: string }>,
  ): string =>
    lines
      .map(
        (line) =>
          `<div class="overlay-line" dir="${line.direction}" style="font-family:'${htmlEscape(line.fontFamily)}','Lato',sans-serif">${htmlEscape(line.text)}</div>`,
      )
      .join('')

  if (type === 'countdown') {
    const lines = prayerBeginLines(view.translation, s.strings, s.prefs.extraOverlayLanguages)
    root.innerHTML = `
      ${settingsButton}
      <div class="overlay-center">
        <div class="overlay-lines">${linesHtml(lines)}</div>
        <div class="overlay-count">${view.prePrayerCountdownSeconds ?? 0}</div>
      </div>`
    return
  }

  if (type === 'message') {
    const lines = mobileOffMessageLines(view.translation, s.strings, s.prefs.extraOverlayLanguages)
    const reasons = mobileOffReasonLines(
      view.activeOverlayPrayer,
      view.translation,
      s.strings,
      s.prefs.extraOverlayLanguages,
    )
    root.innerHTML = `
      ${settingsButton}
      <div class="overlay-clock">${formatHHmm(nowMs, s.timezone)}</div>
      <div class="overlay-center">
        <svg class="phone-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="6" y="2.5" width="12" height="19" rx="2.5"/>
          <path d="M11 18.5h2"/>
          <path d="M9.5 5.5h5"/>
        </svg>
        <div class="overlay-lines">${linesHtml(lines)}</div>
      </div>
      ${reasons.length > 0 ? `<div class="overlay-reasons">${linesHtml(reasons)}</div>` : ''}`
  }
}

function tickKiosk(): void {
  if (!state || !kioskElements) return
  const nowMs = Date.now() + clockSkew
  const view = computeView(state, nowMs)
  const s = state
  const el = kioskElements

  const desiredLayout = layoutFor(s)
  el.root.classList.toggle('layout-portrait', desiredLayout === 'portrait')
  el.root.classList.toggle('layout-landscape', desiredLayout === 'landscape')

  const nowParts = localDateTime(nowMs, s.timezone)
  el.clockMain.textContent = `${pad2(nowParts.hour)}:${pad2(nowParts.minute)}`
  el.clockSec.textContent = `:${pad2(nowParts.second)}`

  const actualDate = localDate(nowMs, s.timezone)
  const month = monthName(s.prefs.locale, actualDate.month)
  const dateLines = [capitalize(month), String(actualDate.day), String(actualDate.year)]
  el.dateLines.forEach((node, index) => {
    node.textContent = dateLines[index] ?? ''
  })
  el.hijriLines.forEach((node, index) => {
    node.textContent =
      [view.hijriText.month, String(view.hijriText.day), String(view.hijriText.year)][index] ?? ''
  })
  el.fullDate.textContent = `${actualDate.day} ${month} ${actualDate.year}`.toUpperCase()
  el.fullHijri.textContent =
    `${view.hijriText.day} ${view.hijriText.month} ${view.hijriText.year}`.toUpperCase()

  // Ensure season/leap rollover data stays fresh.
  const key = dateKey(actualDate)
  if (lastActualDateKey && key !== lastActualDateKey) {
    lastActualDateKey = key
    void loadKioskState()
  }

  el.countName.textContent = view.nextPrayerName.toUpperCase()
  el.countTime.textContent = printDuration(view.countDownMs)
  el.progressFill.style.width = `${Math.max(0, Math.min(100, view.percentage))}%`

  const terms = view.translation.terms
  const dayLabel = view.isAfterIsha ? terms.tomorrow : terms.today
  el.footerDay.textContent = `${capitalize(dayLabel)} @ ${s.city.name}`
  el.footerOrg.textContent = s.prefs.orgName || ''

  updateRowHighlights(view)
  updateOverlay(s, view, nowMs)
}

function renderKioskState(s: StateResponse): void {
  if (!kioskElements) return
  const nowMs = Date.now() + clockSkew
  const view = computeView(s, nowMs)
  applyTheme(kioskElements.root, view.theme.colors)
  renderLogoSlots(s)
  buildTimetable(s, view)
  const elements = kioskElements
  // Keep theme/palette in sync for overlays and re-render them if needed.
  overlaySignature = ''
  updateRowHighlights(view)
  void elements
  tickKiosk()
}

async function loadKioskState(): Promise<void> {
  if (loading) return
  loading = true
  try {
    const fresh = await fetchState()
    clockSkew = fresh.now - Date.now()
    state = fresh
    lastActualDateKey = dateKey(localDate(Date.now() + clockSkew, fresh.timezone))
    renderKioskState(fresh)
  } catch (error) {
    console.error('[kiosk] failed to load state', error)
  } finally {
    loading = false
  }
}

async function initKiosk(): Promise<void> {
  document.body.classList.add('kiosk-body')
  app.innerHTML = kioskTemplate()
  const root = qs<HTMLElement>(app, '#kiosk')
  const overlay = qs<HTMLElement>(app, '#overlay-root')
  kioskElements = {
    root,
    overlay,
    timetable: qs(app, '[data-timetable]'),
    clockMain: qs(app, '[data-clock-main]'),
    clockSec: qs(app, '[data-clock-sec]'),
    fullDate: qs(app, '[data-full-date]'),
    fullHijri: qs(app, '[data-full-hijri]'),
    dateLines: Array.from(app.querySelectorAll<HTMLElement>('[data-date-line]')).sort(
      (a, b) => Number(a.dataset.dateLine) - Number(b.dataset.dateLine),
    ),
    hijriLines: Array.from(app.querySelectorAll<HTMLElement>('[data-hijri-line]')).sort(
      (a, b) => Number(a.dataset.hijriLine) - Number(b.dataset.hijriLine),
    ),
    countName: qs(app, '[data-count-name]'),
    countTime: qs(app, '[data-count-time]'),
    progressFill: qs(app, '[data-progress-fill]'),
    footerDay: qs(app, '[data-footer-day]'),
    footerOrg: qs(app, '[data-org]'),
    logoSlots: Array.from(app.querySelectorAll<HTMLElement>('.logo-slot')),
  }

  overlay.addEventListener('mousemove', () => {
    overlay.classList.add('is-active')
    if (hideOverlayTimer) window.clearTimeout(hideOverlayTimer)
    hideOverlayTimer = window.setTimeout(() => overlay.classList.remove('is-active'), 3000)
  })
  window.addEventListener('resize', () => tickKiosk())

  await loadKioskState()
  window.setInterval(tickKiosk, 1000)
  window.setInterval(() => void loadKioskState(), 30_000)
  connectEvents(() => void loadKioskState())
}

// ---- boot -------------------------------------------------------------------

function boot(): void {
  const p = window.location.pathname
  if (p === '/admin' || p.startsWith('/admin/') || p === '/settings' || p === '/view') {
    void initAdmin(app, fetchState)
  } else {
    void initKiosk()
  }
}

boot()
