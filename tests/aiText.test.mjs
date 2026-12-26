import test from 'node:test'
import assert from 'node:assert/strict'

import { parseBlocks, parseInline } from '../src/renderer/lib/aiText.js'

test('parseBlocks separa título, lista, citação, código e parágrafo', () => {
  const text = [
    '# Título',
    '',
    'Um parágrafo',
    'em duas linhas.',
    '',
    '- item um',
    '* item dois',
    '1. primeiro',
    '2) segundo',
    '> citação',
    '```',
    'const x = 1',
    '```',
    'fim',
  ].join('\n')

  const blocks = parseBlocks(text)
  assert.deepEqual(blocks.map((block) => block.kind), [
    'heading', 'paragraph', 'list', 'list', 'list', 'list', 'quote', 'code', 'paragraph',
  ])
  assert.equal(blocks[0].level, 1)
  assert.equal(blocks[0].text, 'Título')
  assert.equal(blocks[1].text, 'Um parágrafo\nem duas linhas.')
  assert.equal(blocks[2].marker, '•')
  assert.equal(blocks[2].text, 'item um')
  assert.equal(blocks[4].marker, '1.')
  assert.equal(blocks[5].marker, '2.')
  assert.equal(blocks[6].text, 'citação')
  assert.equal(blocks[7].text, 'const x = 1')
  assert.equal(blocks[8].text, 'fim')
})

test('parseBlocks fecha bloco de código aberto no fim e ignora linhas vazias', () => {
  const blocks = parseBlocks('antes\n```\nlinha 1\nlinha 2')
  assert.deepEqual(blocks, [
    { kind: 'paragraph', text: 'antes' },
    { kind: 'code', text: 'linha 1\nlinha 2' },
  ])
  assert.deepEqual(parseBlocks(''), [])
})

test('parseInline reconhece código, negrito, itálico e link', () => {
  assert.deepEqual(parseInline('use `npm test` e **isso** *aquilo* [site](https://x.com)'), [
    { type: 'text', text: 'use ' },
    { type: 'code', text: 'npm test' },
    { type: 'text', text: ' e ' },
    { type: 'bold', text: 'isso' },
    { type: 'text', text: ' ' },
    { type: 'italic', text: 'aquilo' },
    { type: 'text', text: ' ' },
    { type: 'link', text: 'site', url: 'https://x.com' },
  ])
})

test('parseInline deixa asterisco solto e texto comum como texto', () => {
  assert.deepEqual(parseInline('2 * 3 = 6'), [{ type: 'text', text: '2 * 3 = 6' }])
  assert.deepEqual(parseInline('a *b* c'), [
    { type: 'text', text: 'a ' },
    { type: 'italic', text: 'b' },
    { type: 'text', text: ' c' },
  ])
  assert.deepEqual(parseInline('`sem fechar'), [{ type: 'text', text: '`sem fechar' }])
  assert.deepEqual(parseInline('[texto](com espaço)'), [{ type: 'text', text: '[texto](com espaço)' }])
})
