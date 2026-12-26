import test from 'node:test'
import assert from 'node:assert/strict'

import {
  FALLBACK,
  GROUPS,
  MAX_RECENT,
  buildIndex,
  categoryEntries,
  categoryLabel,
  normalize,
  normalizeItems,
  parseEmojis,
  relativeAge,
  searchEmojis,
  toneLabel,
} from '../src/renderer/lib/emojiCatalog.js'

const RAW = [
  { group: 0, unicode: '😀', label: 'rosto risonho', tags: ['feliz', 'sorriso'] },
  { group: 0, unicode: '👍', label: 'polegar para cima', tags: ['curtir'], skins: [
    { unicode: '👍🏻', label: 'polegar para cima: tom de pele claro' },
    { unicode: '👍🏿', label: 'polegar para cima: tom de pele escuro' },
  ] },
  { group: 2, unicode: '🏻', label: 'componente', tags: [] },
  { group: 99, unicode: '❓', label: 'grupo desconhecido', tags: [] },
  { group: 3, unicode: '🔥', label: 'fogo', tags: ['quente'] },
  { group: 0 },
  null,
]

test('normalize: minúsculas e sem acento', () => {
  assert.equal(normalize('Coração FELIZ'), 'coracao feliz')
  assert.equal(normalize(null), '')
})

test('parseEmojis: converte, ignora grupo 2 e monta busca e tons', () => {
  const items = parseEmojis(RAW, { minCount: 0 })
  assert.deepEqual(items.map((item) => item.unicode), ['😀', '👍', '🔥'])

  const thumbs = items[1]
  assert.equal(thumbs.search, 'polegar para cima curtir')
  assert.equal(thumbs.skins.length, 2)
  assert.equal(thumbs.skins[1].unicode, '👍🏿')

  assert.throws(() => parseEmojis('não é lista'), /inesperado/i)
  assert.throws(() => parseEmojis(RAW), /incompleta/i)
  assert.throws(() => parseEmojis(FALLBACK), /incompleta/i)
  assert.equal(parseEmojis(FALLBACK, { minCount: 0 }).length, FALLBACK.length)
})

test('normalizeItems: aceita cache completo e rejeita lista pequena', () => {
  assert.equal(normalizeItems('nada'), null)
  assert.equal(normalizeItems([{ unicode: '😀', label: 'a', group: 0 }]), null)

  const raw = [RAW[1], RAW[0]]
  for (let i = 2; i < 205; i++) raw.push({ group: 3, unicode: `e${i}`, label: `emoji ${i}`, tags: ['teste'] })

  const parsed = parseEmojis(raw, { minCount: 0 })
  const items = normalizeItems(JSON.parse(JSON.stringify(parsed)))
  assert.equal(items.length, 205)
  assert.equal(items[0].skins.length, 2)
  assert.equal(items[1].search, 'rosto risonho feliz sorriso')

  // Item sem search é recomposto a partir de label/tags.
  const rebuilt = normalizeItems(parsed.map(({ search, ...rest }, index) =>
    index === 1 ? { ...rest, tags: ['teste'] } : rest))
  assert.equal(rebuilt[1].search, 'rosto risonho teste')
})

test('buildIndex e busca', () => {
  const items = parseEmojis(RAW, { minCount: 0 })
  const index = buildIndex(items)

  assert.equal(index.byGroup.get(0).length, 2)
  assert.equal(index.byGroup.get(3).length, 1)
  assert.equal(index.byUnicode.get('👍🏿').unicode, '👍')

  // Busca sem acento e com todas as palavras.
  const found = searchEmojis(items, 'coracao feliz', 10)
  assert.equal(found.length, 0)
  assert.equal(searchEmojis(items, 'FELIZ', 10)[0].unicode, '😀')
  assert.equal(searchEmojis(items, 'quente', 10)[0].unicode, '🔥')
  assert.equal(searchEmojis(items, '   ', 10).length, 0)

  // Limite de resultados.
  const many = parseEmojis(FALLBACK, { minCount: 0 })
  assert.equal(searchEmojis(many, 'a', 5).length, 5)
})

test('categoryEntries: grupo, recentes com tom de pele e desconhecido', () => {
  const items = parseEmojis(RAW, { minCount: 0 })
  const index = buildIndex(items)

  const group = categoryEntries(items, index, [], '0')
  assert.deepEqual(group.map((entry) => entry.unicode), ['😀', '👍'])

  const recent = categoryEntries(items, index, ['👍🏿', '🔥', '🤷'], 'recent')
  assert.deepEqual(recent.map((entry) => entry.unicode), ['👍🏿', '🔥'])
  assert.equal(recent[0].item.unicode, '👍')

  assert.equal(categoryEntries(items, index, [], '99').length, 0)
  assert.equal(categoryEntries(items, index, [], 'recent').length, 0)
})

test('categoryLabel, relativeAge, toneLabel e constantes', () => {
  assert.equal(categoryLabel('recent'), 'Recentes')
  assert.equal(categoryLabel('0'), 'Carinhas e Emoção')
  assert.equal(categoryLabel('9'), 'Bandeiras')
  assert.equal(categoryLabel('99'), null)

  assert.equal(relativeAge(null), null)
  assert.equal(relativeAge(10), 'atualizado agora')
  assert.equal(relativeAge(7200), 'atualizado hoje')
  assert.equal(relativeAge(90000), 'atualizado ontem')
  assert.equal(relativeAge(3 * 86400), 'atualizado há 3 dias')
  assert.equal(relativeAge(60 * 86400), 'atualizado há 2 meses')
  assert.equal(relativeAge(30 * 86400), 'atualizado há 1 mês')

  assert.equal(toneLabel({ label: 'polegar para cima: tom de pele escuro' }), 'tom de pele escuro')
  assert.equal(toneLabel({ label: 'tom padrão' }), 'tom padrão')
  assert.equal(toneLabel(null), '')

  assert.equal(MAX_RECENT, 24)
  assert.equal(GROUPS.length, 9)
  assert.equal(GROUPS.some((group) => group.id === 2), false)
})
