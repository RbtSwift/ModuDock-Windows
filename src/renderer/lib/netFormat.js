/*
 * ModuDock Módulos (Windows) — Rede & Velocidade: formatos de taxa e totais.
 * Mesmas regras do netMonitor.js do ModuDock: bits com 1000 (kb/s, Mb/s) e
 * bytes com 1024 (kB/s, MB/s), vírgula decimal.
 */

/** Uma casa decimal no padrão brasileiro. */
export function decimal(value, digits = 1) {
  return Number(value).toFixed(digits).replace('.', ',')
}

/** Velocidade "de verdade": 1000 bits por kb/s. */
export function formatBits(bitsPerSecond) {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) return '0 b/s'
  const units = ['b/s', 'kb/s', 'Mb/s', 'Gb/s']
  let value = bitsPerSecond
  let index = 0
  while (value >= 1000 && index < units.length - 1) {
    value /= 1000
    index++
  }
  return `${decimal(value, value >= 100 ? 0 : 1)} ${units[index]}`
}

/** Velocidade em bytes: 1024 por kB (a que aparece nos downloads). */
export function formatBytesRate(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s'
  const units = ['B/s', 'kB/s', 'MB/s', 'GB/s']
  let value = bytesPerSecond
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }
  return `${decimal(value, value >= 100 ? 0 : 1)} ${units[index]}`
}

export function formatRate(bytesPerSecond, unit) {
  return unit === 'bytes' ? formatBytesRate(bytesPerSecond) : formatBits(bytesPerSecond * 8)
}

/** Versão curta da barra: "12,4Mbps" (sem espaço). */
export function formatCompact(bytesPerSecond, unit) {
  const bits = unit !== 'bytes'
  const suffix = bits ? 'bps' : 'B/s'
  const base = bits ? 1000 : 1024
  const steps = ['', 'k', 'M', 'G']
  let value = bits ? Math.max(0, Number(bytesPerSecond) || 0) * 8 : Math.max(0, Number(bytesPerSecond) || 0)
  let index = 0
  while (value >= base && index < steps.length - 1) {
    value /= base
    index++
  }
  const text = value >= 10 ? String(Math.round(value)) : decimal(value, 1)
  return `${text}${steps[index]}${suffix}`
}

export function formatTotal(bytes) {
  const units = ['B', 'kB', 'MB', 'GB', 'TB']
  let value = Math.max(0, Number(bytes) || 0)
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }
  return `${decimal(value, value >= 100 ? 0 : 1)} ${units[index]}`
}

/** Memória do Gerenciador de Tarefas: kB → "1,2 GB" ou "512 MB". */
export function formatMemory(kilobytes) {
  const bytes = Math.max(0, Number(kilobytes) || 0) * 1024
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1).replace('.', ',')} GB`
  const mb = bytes / 1024 ** 2
  return `${Math.round(mb)} MB`
}

export function formatPercent(fraction) {
  const value = Number(fraction)
  if (!Number.isFinite(value)) return '0%'
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`
}
