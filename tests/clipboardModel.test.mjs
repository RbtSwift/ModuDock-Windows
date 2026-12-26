import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_LIMIT,
  MAX_TEXT_LENGTH,
  clampLimit,
  filterHistory,
  formatBytes,
  isUrlText,
  mergeHistory,
  searchText,
  trimHistory,
} from '../src/renderer/lib/clipboardModel.js'

const textEntry = (id, text, extra = {}) => ({ id, kind: 'text', text, size: text.length, ts: 1, ...extra })

test('clampLimit: faixa 5–200 e padrão em valor inválido', () => {
  assert.equal(clampLimit(undefined), DEFAULT_LIMIT)
  assert.equal(clampLimit('abc'), DEFAULT_LIMIT)
  assert.equal(clampLimit(1), 5)
  assert.equal(clampLimit(999), 200)
  assert.equal(clampLimit('12'), 12)
  assert.equal(clampLimit(12.6), 13)
})

test('mergeHistory: novo no topo, vazio ignorado e texto gigante cortado', () => {
  let state = mergeHistory([], textEntry('a', 'primeiro'), 30)
  assert.equal(state.changed, true)
  assert.equal(state.items[0].text, 'primeiro')

  state = mergeHistory(state.items, textEntry('b', '   '), 30)
  assert.equal(state.changed, false)
  assert.equal(state.items.length, 1)

  state = mergeHistory(state.items, textEntry('c', 'segundo'), 30)
  assert.equal(state.items[0].text, 'segundo')
  assert.equal(state.items[1].text, 'primeiro')

  const huge = 'x'.repeat(MAX_TEXT_LENGTH + 50)
  state = mergeHistory([], textEntry('d', huge), 30)
  assert.equal(state.items[0].text.length, MAX_TEXT_LENGTH)
  assert.equal(state.items[0].size, MAX_TEXT_LENGTH)
})

test('mergeHistory: repetido volta ao topo e preserva o fixado', () => {
  let items = [textEntry('a', 'um', { pinned: true }), textEntry('b', 'dois'), textEntry('c', 'três')]
  const same = mergeHistory(items, textEntry('a', 'um'), 30)
  assert.equal(same.changed, false)
  assert.equal(same.items[0].id, 'a')

  const moved = mergeHistory(items, textEntry('c', 'três'), 30)
  assert.equal(moved.changed, true)
  assert.deepEqual(moved.items.map((item) => item.id), ['c', 'a', 'b'])

  const pinnedMove = mergeHistory(items, textEntry('a', 'um'), 30)
  assert.equal(pinnedMove.items[0].pinned, true)
})

test('mergeHistory: imagens exigem dataUrl e entram com texto vazio', () => {
  const bad = mergeHistory([], { id: 'img', kind: 'image' }, 30)
  assert.equal(bad.changed, false)

  const ok = mergeHistory([], {
    id: 'img',
    kind: 'image',
    dataUrl: 'data:image/png;base64,AAAA',
    mimetype: 'image/png',
    size: 2048,
  }, 30)
  assert.equal(ok.changed, true)
  assert.equal(ok.items[0].text, '')
  assert.equal(ok.items[0].kind, 'image')
  assert.equal(ok.items[0].dataUrl, 'data:image/png;base64,AAAA')
})

test('mergeHistory: limite conta só os não fixados e nunca remove fixados', () => {
  let items = []
  for (let i = 0; i < 7; i++) items = mergeHistory(items, textEntry(`t${i}`, `texto ${i}`), 5).items
  assert.equal(items.length, 5)
  assert.deepEqual(items.map((item) => item.id), ['t6', 't5', 't4', 't3', 't2'])

  const pinned = items.map((item) => item.id === 't2' ? { ...item, pinned: true } : item)
  const next = mergeHistory(pinned, textEntry('novo', 'novo texto'), 5).items
  assert.equal(next.length, 5)
  assert.equal(next.some((item) => item.id === 't2' && item.pinned), true)
  assert.equal(next.some((item) => item.id === 't3'), false)

  // Todos fixados: passa do limite, mas nada é removido.
  const allPinned = next.map((item) => ({ ...item, pinned: true }))
  const kept = trimHistory(allPinned, 5)
  assert.equal(kept.length, 5)
  assert.equal(trimHistory(allPinned.concat({ ...textEntry('extra', 'extra'), pinned: true }), 1).length, 6)
  // Com nenhum fixado, o limite mínimo (5) vale mesmo pedindo 1.
  assert.equal(trimHistory(allPinned.concat(textEntry('extra', 'extra')), 1).length, 5)
})

test('filterHistory, searchText, isUrlText e formatBytes', () => {
  const items = [
    textEntry('a', 'Olá Mundo'),
    { id: 'img', kind: 'image', text: '', dataUrl: 'data:image/png;base64,AAAA', size: 4096 },
    textEntry('url', 'https://example.com/page'),
  ]

  assert.equal(filterHistory(items, '').length, 3)
  assert.equal(filterHistory(items, '  mundo ')[0].id, 'a')
  assert.equal(filterHistory(items, 'imagem')[0].id, 'img')
  assert.equal(filterHistory(items, 'nada').length, 0)

  assert.equal(searchText(items[1]), 'Imagem copiada')
  assert.equal(searchText(items[0]), 'Olá Mundo')
  assert.equal(searchText(null), '')

  assert.equal(isUrlText('https://example.com'), true)
  assert.equal(isUrlText('  http://a.b/c '), true)
  assert.equal(isUrlText('https://example.com e mais'), false)
  assert.equal(isUrlText('ftp://example.com'), false)

  assert.equal(formatBytes(512), '1 kB')
  assert.equal(formatBytes(2048), '2 kB')
})
