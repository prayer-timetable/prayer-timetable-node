import type { ThemeColors } from '../../shared/types.js'

type RGB = [number, number, number]

function hexToRgb(hex: string): RGB {
  const cleaned = hex.replace('#', '').trim()
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned.padEnd(6, '0').slice(0, 6)
  const value = Number.parseInt(full, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return [h, s, l]
}

function hslToRgb([h, s, l]: [number, number, number]): RGB {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }
  const hue2rgb = (p: number, q: number, t: number): number => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ]
}

function luminance([r, g, b]: RGB): number {
  const convert = (v: number): number => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * convert(r) + 0.7152 * convert(g) + 0.0722 * convert(b)
}

function contrast(a: RGB, b: RGB): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function rgbCss(rgb: RGB): string {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
}

export function overlayPalette(colors: ThemeColors): {
  background: RGB
  foreground: RGB
  accent: RGB
} {
  const primary = hexToRgb(colors.primary)
  const [ph, ps] = rgbToHsl(primary)
  const background = luminance(primary) <= 0.12 ? primary : hslToRgb([ph, Math.min(ps, 0.55), 0.13])
  let foreground = hexToRgb(colors.onPrimary)
  if (contrast(background, foreground) < 4.5) {
    foreground = hslToRgb([ph, Math.max(0, Math.min(ps * 0.25, 0.18)), 0.94])
    if (contrast(background, foreground) < 4.5) foreground = [255, 255, 255]
  }
  const secondary = hexToRgb(colors.secondary)
  const [sh, ss] = rgbToHsl(secondary)
  let accent = hslToRgb([sh, Math.min(ss, 0.4), 0.82])
  if (contrast(background, accent) < 4.5) accent = foreground
  return { background, foreground, accent }
}

export function applyTheme(root: HTMLElement, colors: ThemeColors): void {
  const vars: Array<[string, string]> = [
    ['--primary', colors.primary],
    ['--on-primary', colors.onPrimary],
    ['--secondary', colors.secondary],
    ['--on-secondary', colors.onSecondary],
    ['--primary-container', colors.primaryContainer],
    ['--on-primary-container', colors.onPrimaryContainer],
    ['--secondary-container', colors.secondaryContainer],
    ['--on-secondary-container', colors.onSecondaryContainer],
    ['--surface', colors.surface],
    ['--on-surface', colors.onSurface],
  ]
  for (const [key, value] of vars) root.style.setProperty(key, value)
  const palette = overlayPalette(colors)
  root.style.setProperty('--overlay-bg', rgbCss(palette.background))
  root.style.setProperty('--overlay-fg', rgbCss(palette.foreground))
  root.style.setProperty('--overlay-accent', rgbCss(palette.accent))
}
