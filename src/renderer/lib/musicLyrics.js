/*
 * ModuDock Módulos (Windows) — Player de Música: letra sincronizada.
 *
 * Funções puras para a letra do lrclib.net: limpar o título/artista que vêm do
 * player, converter o LRC ([mm:ss.xx] texto) em linhas com tempo e achar a
 * linha ativa pela posição. Sem rede aqui — o módulo faz a consulta.
 */

/** Converte um LRC em [{ timeMs, text }] ordenado por tempo. */
export function parseLrc(text) {
  const lines = []
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]
    if (stamps.length === 0) continue

    const content = raw.replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim()
    if (!content) continue

    for (const stamp of stamps) {
      const minutes = Number(stamp[1]) || 0
      const seconds = Number(stamp[2]) || 0
      const fractionText = stamp[3] ?? ''
      const fraction = fractionText ? Number(fractionText) / 10 ** fractionText.length : 0
      lines.push({
        timeMs: Math.round((minutes * 60 + seconds + fraction) * 1000),
        text: content,
      })
    }
  }
  lines.sort((a, b) => a.timeMs - b.timeMs)
  return lines
}

/** Índice da última linha cujo tempo já passou (-1 antes da primeira). */
export function activeLyricIndex(lines, positionMs) {
  if (!Array.isArray(lines) || lines.length === 0) return -1
  const position = Number(positionMs) || 0
  let low = 0
  let high = lines.length - 1
  let found = -1

  while (low <= high) {
    const middle = (low + high) >> 1
    if (lines[middle].timeMs <= position) {
      found = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return found
}

/** Limpa marcações de vídeo/qualidade comuns em títulos do YouTube. */
function cleanTag(text) {
  return String(text ?? '')
    .replace(/\((?:[^)]*(?:official|oficial|video|vídeo|clipe|lyric|letra|audio|áudio|mv|hd|4k|visualizer)[^)]*)\)/gi, ' ')
    .replace(/\[(?:[^\]]*(?:official|oficial|video|vídeo|clipe|lyric|letra|audio|áudio|mv|hd|4k|visualizer)[^\]]*)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Título e artista para consultar o lrclib. Títulos "Artista - Música" sem
 * artista preenchido são separados; o resto só perde as marcações de vídeo.
 */
export function lyricQuery(title, artist) {
  let track = cleanTag(title)
  let name = cleanTag(artist)

  if (!name && / - /.test(track)) {
    const index = track.indexOf(' - ')
    name = track.slice(0, index).trim()
    track = track.slice(index + 3).trim()
  }

  return { track_name: track, artist_name: name }
}

/** URL da consulta do lrclib (com duração quando o player informa). */
export function lyricUrl({ title, artist, album, durationMs }, base = 'https://lrclib.net/api/get') {
  const query = lyricQuery(title, artist)
  const params = new URLSearchParams()
  if (query.track_name) params.set('track_name', query.track_name)
  if (query.artist_name) params.set('artist_name', query.artist_name)
  if (album) params.set('album_name', cleanTag(album))
  const seconds = Math.round((Number(durationMs) || 0) / 1000)
  if (seconds > 0) params.set('duration', String(seconds))
  return `${base}?${params.toString()}`
}

/**
 * Escolhe o que mostrar da resposta do lrclib:
 * { kind: 'synced' | 'plain' | 'none', lines, text }.
 */
export function pickLyrics(payload) {
  if (!payload || typeof payload !== 'object') return { kind: 'none', lines: [], text: '' }

  if (typeof payload.syncedLyrics === 'string' && payload.syncedLyrics.trim()) {
    const lines = parseLrc(payload.syncedLyrics)
    if (lines.length > 0) return { kind: 'synced', lines, text: '' }
  }

  if (typeof payload.plainLyrics === 'string' && payload.plainLyrics.trim()) {
    return { kind: 'plain', lines: [], text: payload.plainLyrics.trim() }
  }

  return { kind: 'none', lines: [], text: '' }
}

export function formatClock(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
