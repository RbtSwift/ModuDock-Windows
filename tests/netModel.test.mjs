import test from 'node:test'
import assert from 'node:assert/strict'

import { QUALITY_LABELS, qualityTone, scoreSpeed } from '../src/renderer/lib/netQuality.js'
import {
  MAX_ENTRIES,
  buildTextReport,
  chronological,
  contextOf,
  dataSize,
  historyPayload,
  longDate,
  normalizeHistory,
  sanitizeEntry,
  shortDate,
  suggestedFileName,
  summarize,
} from '../src/renderer/lib/netHistory.js'
import {
  formatBits,
  formatBytesRate,
  formatCompact,
  formatMemory,
  formatPercent,
  formatRate,
  formatTotal,
} from '../src/renderer/lib/netFormat.js'

test('scoreSpeed: sem teste zera tudo e sem notas inventadas', () => {
  const empty = scoreSpeed({})
  assert.deepEqual(empty.scores, { browse: 0, gaming: 0, streaming: 0, videoCall: 0 })
  assert.deepEqual(empty.tons, { browse: 'neutral', gaming: 'neutral', streaming: 'neutral', videoCall: 'neutral' })
  assert.match(empty.reasons.browse, /Sem teste/i)

  assert.equal(qualityTone(null), 'neutral')
  assert.equal(qualityTone(80), 'good')
  assert.equal(qualityTone(79), 'fair')
  assert.equal(qualityTone(50), 'fair')
  assert.equal(qualityTone(49), 'bad')
  assert.deepEqual(Object.keys(QUALITY_LABELS), ['browse', 'gaming', 'streaming', 'videoCall'])
})

test('scoreSpeed: conexão boa tira notas altas; conexão ruim tira notas baixas', () => {
  const good = scoreSpeed({
    downloadMbps: 300,
    uploadMbps: 100,
    pingIdleMs: 8,
    pingDownloadMs: 15,
    pingUploadMs: 20,
    jitterMs: 1,
  })
  assert.equal(good.scores.browse, 100)
  assert.equal(good.scores.streaming, 100)
  assert.equal(good.scores.gaming, 100)
  assert.equal(good.scores.videoCall, 100)
  assert.equal(good.tons.browse, 'good')
  assert.match(good.reasons.streaming, /4K em várias telas/)

  const bad = scoreSpeed({
    downloadMbps: 1,
    uploadMbps: 0.5,
    pingIdleMs: 400,
    pingDownloadMs: 800,
    pingUploadMs: 700,
    jitterMs: 120,
  })
  for (const score of Object.values(bad.scores)) assert.ok(score < 25, `nota baixa demais? ${score}`)
  assert.match(bad.reasons.gaming, /bufferbloat alto/)

  // Ping alto com download de fibra puxa a nota de navegar para baixo.
  const bufferbloated = scoreSpeed({ downloadMbps: 100, uploadMbps: 20, pingIdleMs: 60, pingDownloadMs: 350, pingUploadMs: 300, jitterMs: 20 })
  assert.ok(bufferbloated.scores.gaming < 70)
  assert.ok(bufferbloated.scores.browse > bufferbloated.scores.gaming)
})

test('formatos de taxa, totais e memória', () => {
  assert.equal(formatBits(0), '0 b/s')
  assert.equal(formatBits(950), '950 b/s')
  assert.equal(formatBits(1500), '1,5 kb/s')
  assert.equal(formatBits(150_000_000), '150 Mb/s')
  assert.equal(formatBits(1_500_000_000), '1,5 Gb/s')
  assert.equal(formatBytesRate(0), '0 B/s')
  assert.equal(formatBytesRate(2048), '2,0 kB/s')
  assert.equal(formatBytesRate(5 * 1024 * 1024), '5,0 MB/s')
  assert.equal(formatRate(125_000, 'bits'), '1,0 Mb/s')
  assert.equal(formatRate(125_000, 'bytes'), '122 kB/s')
  assert.equal(formatCompact(1_250_000, 'bits'), '10Mbps')
  assert.equal(formatCompact(0, 'bytes'), '0,0B/s')
  assert.equal(formatTotal(0), '0,0 B')
  assert.equal(formatTotal(1024), '1,0 kB')
  assert.equal(formatTotal(3 * 1024 ** 3), '3,0 GB')
  assert.equal(formatMemory(1572864), '1,5 GB')
  assert.equal(formatMemory(262144), '256 MB')
  assert.equal(formatPercent(0.126), '13%')
  assert.equal(formatPercent(2), '100%')
  assert.equal(formatPercent('x'), '0%')
})

test('sanitizeEntry, normalizeHistory e historyPayload', () => {
  assert.equal(sanitizeEntry(null), null)
  assert.equal(sanitizeEntry({ id: 'a' }), null)

  const entry = sanitizeEntry({
    id: 't1',
    timestamp: '2026-12-25T12:00:00.000Z',
    downloadMbps: 123.456,
    uploadMbps: -5,
    pingIdleMs: 12.34,
    jitterMs: 0.06,
    downloadBytes: 1234.6,
    uploadBytes: -1,
    isp: 'Provedor X',
    scores: { browse: 91.6, gaming: 200, streaming: -1, videoCall: '55' },
  })
  assert.equal(entry.downloadMbps, 123.5)
  assert.equal(entry.uploadMbps, 0)
  assert.equal(entry.pingIdleMs, 12.3)
  assert.equal(entry.jitterMs, 0.1)
  assert.equal(entry.downloadBytes, 1235)
  assert.equal(entry.uploadBytes, 0)
  assert.equal(entry.connectionType, 'Cabo')
  assert.deepEqual(entry.scores, { browse: 92, gaming: 100, streaming: 0, videoCall: 55 })

  const list = normalizeHistory([
    { ...entry, id: 'old', timestamp: '2026-12-01T10:00:00.000Z' },
    { ...entry, id: 'new', timestamp: '2026-12-20T10:00:00.000Z' },
    { id: 'broken' },
    null,
  ])
  assert.deepEqual(list.map((item) => item.id), ['new', 'old'])
  assert.equal(historyPayload(list).version, 1)
  assert.equal(MAX_ENTRIES, 500)
})

test('summarize, contextOf, datas e nome do relatório', () => {
  const entries = [
    { timestamp: '2026-12-01T10:00:00', downloadMbps: 100, uploadMbps: 20, pingIdleMs: 10, downloadBytes: 1000, uploadBytes: 500, isp: 'A', connectionType: 'Cabo' },
    { timestamp: '2026-12-02T10:00:00', downloadMbps: 200, uploadMbps: 60, pingIdleMs: 30, downloadBytes: 2000, uploadBytes: 1000, isp: 'A', connectionType: 'Cabo' },
    { timestamp: '2026-12-03T10:00:00', downloadMbps: 300, uploadMbps: 40, pingIdleMs: 0, downloadBytes: 3000, uploadBytes: 500, isp: 'B', connectionType: 'Wi-Fi' },
  ]
  const summary = summarize(entries)
  assert.equal(summary.count, 3)
  assert.deepEqual(summary.download, { average: 200, max: 300, min: 100 })
  assert.deepEqual(summary.upload, { average: 40, max: 60, min: 20 })
  // ping ignora zero
  assert.deepEqual(summary.ping, { average: 20, max: 30, min: 10 })
  assert.deepEqual(summary.data, { download: 6000, upload: 2000 })
  assert.deepEqual(summarize([]), { count: 0 })

  assert.deepEqual(contextOf(entries), { isp: 'A / B', connection: 'Cabo / Wi-Fi' })
  assert.deepEqual(contextOf([]), { isp: 'Não informado', connection: 'Não informada' })

  assert.deepEqual(chronological(entries).map((entry) => entry.downloadMbps), [100, 200, 300])
  assert.equal(shortDate('não é data'), '—')
  assert.match(shortDate('2026-12-03T10:05:00'), /^03\/12 \d\d:05$/)
  assert.match(longDate('2026-12-03T10:05:00'), /^03\/12\/2026 \d\d:05$/)
  assert.equal(dataSize(0), '—')
  assert.equal(dataSize(1024 * 1024), '1,0 MB')
  assert.equal(dataSize(500 * 1024 * 1024), '500 MB')
  assert.equal(dataSize(2 * 1024 ** 3), '2,0 GB')

  const name = suggestedFileName('txt', new Date(2026, 11, 5))
  assert.equal(name, 'ModuDock_Velocidade_2026-12-05.txt')
})

test('buildTextReport: vazio e com testes', () => {
  const empty = buildTextReport([], { generatedAt: new Date('2026-12-25T15:00:00') })
  assert.match(empty, /RELATÓRIO DE VELOCIDADE DE INTERNET/)
  assert.match(empty, /Nenhum teste de velocidade salvo/)

  const entry = sanitizeEntry({
    id: 't1',
    timestamp: '2026-12-25T12:00:00',
    downloadMbps: 150.4,
    uploadMbps: 55.2,
    pingIdleMs: 12.6,
    jitterMs: 1.2,
    downloadBytes: 80 * 1024 * 1024,
    uploadBytes: 30 * 1024 * 1024,
    isp: 'Provedor X',
    scores: { browse: 100, gaming: 88, streaming: 100, videoCall: 90 },
  })
  const report = buildTextReport([entry], { generatedAt: new Date('2026-12-25T15:00:00') })
  assert.match(report, /Testes:    1/)
  assert.match(report, /Provedor:\s+Provedor X/)
  assert.match(report, /Download\s+150,4\s+150,4\s+150,4/)
  assert.match(report, /Dados:\s+↓ 80 MB · ↑ 30 MB/)
  assert.match(report, /Cabo\s+150,4\s+55,2\s+13\s+1,2\s+80 MB\s+30 MB\s+100%\s+88%\s+100%\s+90%/)
})
