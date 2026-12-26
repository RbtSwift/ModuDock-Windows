/*
 * ModuDock Módulos (Windows) — Rede & Velocidade: histórico e relatório TXT.
 *
 * Portado do netHistory.js e do netReport.js do ModuDock, sem GLib/Cairo: só
 * as partes puras — sanitizar entradas, resumir, ordenar, formatar datas e
 * montar o relatório em texto puro. O PDF ficou de fora (no Linux era Cairo).
 */

export const MAX_ENTRIES = 500
const FILE_VERSION = 1

function text(value, fallback = '') {
  if (value === null || value === undefined) return fallback
  return String(value)
}

function bounded(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 0
  return Math.max(0, Math.round(parsed * 10) / 10)
}

function bytes(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.round(parsed)
}

function score(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 0
  return Math.min(100, Math.max(0, Math.round(parsed)))
}

/** Uma entrada válida, com os campos que a lista e o relatório leem. */
export function sanitizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null

  const id = text(raw.id)
  const timestamp = text(raw.timestamp)
  if (!id || !timestamp) return null

  const scores = raw.scores && typeof raw.scores === 'object' ? raw.scores : {}

  return {
    id,
    timestamp,
    connectionType: text(raw.connectionType, 'Cabo'),
    interfaceName: text(raw.interfaceName),
    networkName: text(raw.networkName),
    isp: text(raw.isp),
    publicIp: text(raw.publicIp),
    serverLocation: text(raw.serverLocation),
    downloadMbps: bounded(raw.downloadMbps),
    uploadMbps: bounded(raw.uploadMbps),
    pingIdleMs: bounded(raw.pingIdleMs),
    pingDownloadMs: bounded(raw.pingDownloadMs),
    pingUploadMs: bounded(raw.pingUploadMs),
    jitterMs: bounded(raw.jitterMs),
    downloadBytes: bytes(raw.downloadBytes),
    uploadBytes: bytes(raw.uploadBytes),
    scores: {
      browse: score(scores.browse),
      gaming: score(scores.gaming),
      streaming: score(scores.streaming),
      videoCall: score(scores.videoCall),
    },
  }
}

/** Lista sanitizada, do mais novo para o mais antigo, no máximo MAX_ENTRIES. */
export function normalizeHistory(entries) {
  return (Array.isArray(entries) ? entries : [])
    .map(sanitizeEntry)
    .filter((entry) => entry !== null)
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, MAX_ENTRIES)
}

export function historyPayload(entries) {
  return { version: FILE_VERSION, entries: normalizeHistory(entries) }
}

/** Nome de arquivo sugerido para o relatório. */
export function suggestedFileName(extension, date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `ModuDock_Velocidade_${day}.${extension}`
}

/* --------------------------------------------------------------- formatação */

function value(input, digits = 1) {
  const parsed = Number(input)
  if (!Number.isFinite(parsed)) return '—'
  return parsed.toFixed(digits).replace('.', ',')
}

/** Consumo de dados em MB/GB/TB. */
export function dataSize(input) {
  const total = Math.max(0, Number(input) || 0)
  if (total <= 0) return '—'

  const units = ['MB', 'GB', 'TB']
  let size = total / (1024 * 1024)
  let index = 0
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index++
  }
  return `${value(size, size < 10 ? 1 : 0)} ${units[index]}`
}

export function percent(input) {
  const parsed = Number(input)
  if (!Number.isFinite(parsed)) return '—'
  return `${Math.round(parsed)}%`
}

/** "10/12 — 14:20" (curto: cabe na lista). */
export function shortDate(timestamp) {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (input) => String(input).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** "10/12/2026 14:20" (relatório). */
export function longDate(timestamp) {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (input) => String(input).padStart(2, '0')
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Mais antigo primeiro: a tabela e o gráfico do relatório são cronológicos. */
export function chronological(entries = []) {
  return [...entries].sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)))
}

/** Médias, picos, mínimos e dados usados de uma lista. */
export function summarize(entries = []) {
  const list = (entries ?? []).filter(Boolean)
  if (list.length === 0) return { count: 0 }

  const stats = (key, { ignoreZero = false } = {}) => {
    const values = list
      .map((entry) => Number(entry[key]))
      .filter((input) => Number.isFinite(input) && (!ignoreZero || input > 0))
    if (values.length === 0) return { average: 0, max: 0, min: 0 }

    return {
      average: Math.round((values.reduce((sum, input) => sum + input, 0) / values.length) * 10) / 10,
      max: Math.round(Math.max(...values) * 10) / 10,
      min: Math.round(Math.min(...values) * 10) / 10,
    }
  }

  const totalBytes = (key) =>
    list.reduce((sum, entry) => sum + Math.max(0, Number(entry[key]) || 0), 0)

  return {
    count: list.length,
    download: stats('downloadMbps'),
    upload: stats('uploadMbps'),
    ping: stats('pingIdleMs', { ignoreZero: true }),
    data: { download: totalBytes('downloadBytes'), upload: totalBytes('uploadBytes') },
    first: list[0],
    last: list[list.length - 1],
  }
}

/** Provedor e tipo de conexão dominantes na lista. */
export function contextOf(entries = []) {
  const list = (entries ?? []).filter(Boolean)
  const ispCount = new Map()
  const typeCount = new Map()

  for (const entry of list) {
    if (entry.isp) ispCount.set(entry.isp, (ispCount.get(entry.isp) ?? 0) + 1)
    if (entry.connectionType) typeCount.set(entry.connectionType, (typeCount.get(entry.connectionType) ?? 0) + 1)
  }

  const top = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, 2)

  return {
    isp: top(ispCount).join(' / ') || 'Não informado',
    connection: top(typeCount).join(' / ') || 'Não informada',
  }
}

/* -------------------------------------------------------------------- TXT */

/** Relatório em texto puro, com colunas de largura fixa. */
export function buildTextReport(entries = [], { generatedAt = new Date() } = {}) {
  const list = chronological(entries)
  const summary = summarize(list)
  const context = contextOf(list)
  const period = list.length > 0
    ? `${longDate(list[0].timestamp)} → ${longDate(list[list.length - 1].timestamp)}`
    : 'Nenhum teste salvo'

  const lines = []
  const rule = '='.repeat(108)

  lines.push(rule)
  lines.push('RELATÓRIO DE VELOCIDADE DE INTERNET — MODUDOCK')
  lines.push(rule)
  lines.push(`Gerado em: ${longDate(generatedAt.toISOString())}`)
  lines.push(`Período:   ${period}`)
  lines.push(`Testes:    ${summary.count}`)
  lines.push(`Provedor:  ${context.isp}`)
  lines.push(`Conexão:   ${context.connection}`)
  lines.push('')

  if (summary.count === 0) {
    lines.push('Nenhum teste de velocidade salvo até agora.')
    lines.push('Abra Rede e Velocidade no ModuDock, aba Teste, e clique em Iniciar.')
    lines.push('')
    return lines.join('\n')
  }

  lines.push('RESUMO (Mbps para download e upload; ms para ping)')
  lines.push('           Média      Pico      Mínimo')
  for (const [label, stat] of [
    ['Download', summary.download],
    ['Upload', summary.upload],
    ['Ping', summary.ping],
  ]) {
    lines.push(
      `${label.padEnd(10)} ${value(stat.average).padStart(8)} ` +
        `${value(stat.max).padStart(9)} ${value(stat.min).padStart(10)}`,
    )
  }
  lines.push(`Dados:     ↓ ${dataSize(summary.data.download)} · ↑ ${dataSize(summary.data.upload)}`)
  lines.push('')

  lines.push('TESTES (do mais antigo para o mais recente)')
  const header =
    'Data/Hora'.padEnd(19) +
    'Conexão'.padEnd(9) +
    'Down'.padStart(8) +
    'Up'.padStart(8) +
    'Ping'.padStart(7) +
    'Jitter'.padStart(8) +
    'MB ↓'.padStart(9) +
    'MB ↑'.padStart(9) +
    'Nav.'.padStart(6) +
    'Jogar'.padStart(7) +
    'Assist.'.padStart(9) +
    'Chamada'.padStart(9)
  lines.push(header)
  lines.push('-'.repeat(header.length))

  for (const entry of list) {
    const connection = entry.connectionType === 'Wi-Fi' ? 'Wi-Fi' : 'Cabo'
    lines.push(
      longDate(entry.timestamp).padEnd(19) +
        connection.padEnd(9) +
        value(entry.downloadMbps).padStart(8) +
        value(entry.uploadMbps).padStart(8) +
        value(entry.pingIdleMs, 0).padStart(7) +
        value(entry.jitterMs).padStart(8) +
        dataSize(entry.downloadBytes).padStart(9) +
        dataSize(entry.uploadBytes).padStart(9) +
        percent(entry.scores?.browse).padStart(6) +
        percent(entry.scores?.gaming).padStart(7) +
        percent(entry.scores?.streaming).padStart(9) +
        percent(entry.scores?.videoCall).padStart(9),
    )
  }

  lines.push('')
  lines.push('Notas: Nav. = Navegar · Jogar · Assist. = Assistir · Chamada = Videochamada.')
  lines.push('Medição: speed.cloudflare.com (ping ocioso, download, upload e pings sob carga).')
  lines.push('')
  return lines.join('\n')
}
