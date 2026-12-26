import test from 'node:test'
import assert from 'node:assert/strict'

import { encodeQr, QrError, QR_MAX_TEXT_LENGTH } from '../src/renderer/lib/qrEncoder.js'

test('encodeQr: versões e tamanhos', () => {
  const short = encodeQr('Oi')
  assert.equal(short.version, 1)
  assert.equal(short.size, 21)
  assert.equal(short.modules.length, 21)

  const url = encodeQr('https://example.com/')
  assert.equal(url.version, 2)
  assert.equal(url.size, 25)
  assert.equal(QR_MAX_TEXT_LENGTH, 134)
})

test('encodeQr: padrões fixos (localizadores, temporização e módulo escuro)', () => {
  const qr = encodeQr('https://example.com/')
  const { size } = qr

  // Localizadores nos três cantos: anel escuro, borda clara, centro escuro.
  for (const [cx, cy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
    assert.equal(qr.isDark(cx, cy), true)
    assert.equal(qr.isDark(cx + 1, cy + 1), false)
    assert.equal(qr.isDark(cx + 2, cy + 2), true)
    assert.equal(qr.isDark(cx + 3, cy + 3), true)
  }

  // Linha de temporização (índice 6): alterna escuro/claro fora dos localizadores.
  for (let x = 8; x < size - 8; x++) assert.equal(qr.isDark(x, 6), x % 2 === 0)
  for (let y = 8; y < size - 8; y++) assert.equal(qr.isDark(6, y), y % 2 === 0)

  // Módulo escuro fixo.
  assert.equal(qr.isDark(8, size - 8), true)

  // isDark concorda com modules.
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) assert.equal(qr.isDark(x, y), qr.modules[y][x])
})

test('encodeQr: determinístico e respeita máscara fixa', () => {
  const a = encodeQr('https://example.com/pagina?x=1')
  const b = encodeQr('https://example.com/pagina?x=1')
  assert.equal(a.version, b.version)
  assert.equal(a.mask, b.mask)
  assert.deepEqual(a.modules, b.modules)

  const zero = encodeQr('https://example.com/pagina?x=1', { mask: 0 })
  const seven = encodeQr('https://example.com/pagina?x=1', { mask: 7 })
  assert.equal(zero.mask, 0)
  assert.equal(seven.mask, 7)
  assert.notDeepEqual(zero.modules, seven.modules)
})

test('encodeQr: recusa vazio e texto longo demais', () => {
  assert.throws(() => encodeQr(''), QrError)
  assert.throws(() => encodeQr('   '), QrError)
  assert.throws(() => encodeQr('a'.repeat(200)), QrError)
  assert.doesNotThrow(() => encodeQr('a'.repeat(QR_MAX_TEXT_LENGTH)))
})
