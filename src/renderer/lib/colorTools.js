/*
 * ModuDock Módulos (Windows) — Conta-gotas e régua: cores e medidas.
 *
 * Funções puras: conversão hexadecimal ↔ RGB ↔ HSL, formatação no formato
 * escolhido e o cálculo/rótulo da régua (largura × altura em pixels e a
 * distância em linha reta). O overlay que desenha a captura da tela fica no
 * módulo.
 */

export const COLOR_FORMATS = [
  { id: 'hex', label: 'Hexadecimal (#RRGGBB)' },
  { id: 'rgb', label: 'RGB' },
  { id: 'hsl', label: 'HSL' },
]

export function clampByte(value) {
  return Math.max(0, Math.min(255, Math.round(Number(value) || 0)))
}

export function hexToRgb(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (!match) return null

  const value = match[1]
  return {
    r: parseInt(value.slice(0, 2), 16) / 255,
    g: parseInt(value.slice(2, 4), 16) / 255,
    b: parseInt(value.slice(4, 6), 16) / 255,
  }
}

export function rgbToHex(r, g, b) {
  return `#${[r, g, b]
    .map((value) => clampByte(value).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`
}

export function toHex(color) {
  return rgbToHex((color?.r ?? 0) * 255, (color?.g ?? 0) * 255, (color?.b ?? 0) * 255)
}

export function toRgbText(color) {
  return `rgb(${clampByte(color.r * 255)}, ${clampByte(color.g * 255)}, ${clampByte(color.b * 255)})`
}

export function toHslText(color) {
  const r = color.r
  const g = color.g
  const b = color.b
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  const delta = max - min

  let hue = 0
  let saturation = 0

  if (delta > 0.0001) {
    saturation = delta / (1 - Math.abs(2 * lightness - 1))
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue *= 60
    if (hue < 0) hue += 360
  }

  return `hsl(${Math.round(hue)}, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%)`
}

export function formatColor(color, format) {
  if (format === 'rgb') return toRgbText(color)
  if (format === 'hsl') return toHslText(color)
  return toHex(color)
}

/** Color a partir de bytes RGBA (0–255) lidos de um pixel da captura. */
export function colorFromBytes(r, g, b) {
  return { r: clampByte(r) / 255, g: clampByte(g) / 255, b: clampByte(b) / 255 }
}

/** Medida entre dois pontos: deslocamento e distância em pixels. */
export function measurement(start, current) {
  if (!start || !current) return { dx: 0, dy: 0, distance: 0 }
  const dx = Math.round(current[0] - start[0])
  const dy = Math.round(current[1] - start[1])
  return { dx, dy, distance: Math.round(Math.hypot(dx, dy)) }
}

/** Rótulo da régua, igual ao do ModuDock: "3 × 4 px · 5 px". */
export function rulerLabel(start, current) {
  const { dx, dy, distance } = measurement(start, current)
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax === 0 && ay === 0) return ''
  return `${ax > 0 ? `${ax} × ` : ''}${ay} px · ${distance} px`
}
