import test from 'node:test'
import assert from 'node:assert/strict'

import {
  DEFAULT_COMMANDS,
  filterCommands,
  parseEntry,
  parseFavorites,
  serializeEntry,
} from '../src/renderer/lib/launcherStore.js'

test('parseEntry entende "Nome | comando | 1"', () => {
  assert.deepEqual(parseEntry('Pasta pessoal|explorer "%USERPROFILE%"|0'), {
    name: 'Pasta pessoal',
    command: 'explorer "%USERPROFILE%"',
    terminal: false,
  })
  assert.deepEqual(parseEntry('Prompt | cmd /k | 1'), {
    name: 'Prompt',
    command: 'cmd /k',
    terminal: true,
  })
  assert.deepEqual(parseEntry('Git | git log | head -5'), {
    name: 'Git',
    command: 'git log | head -5',
    terminal: false,
  })
  assert.deepEqual(parseEntry('só o comando'), {
    name: 'só o comando',
    command: 'só o comando',
    terminal: false,
  })
  assert.equal(parseEntry(''), null)
  assert.equal(parseEntry('   '), null)
  assert.equal(parseEntry('|comando|0'), null)
  assert.equal(parseEntry('Nome||0'), null)
})

test('serializeEntry faz o caminho de volta e troca "|" do nome', () => {
  assert.equal(serializeEntry({ name: 'A', command: 'echo oi', terminal: false }), 'A|echo oi|0')
  assert.equal(serializeEntry({ name: 'A', command: 'cmd', terminal: true }), 'A|cmd|1')
  assert.equal(serializeEntry({ name: 'A|B', command: 'cmd', terminal: false }), 'A/B|cmd|0')
  assert.deepEqual(
    parseEntry(serializeEntry({ name: 'Teste', command: 'ping 8.8.8.8 -t', terminal: true })),
    { name: 'Teste', command: 'ping 8.8.8.8 -t', terminal: true },
  )
})

test('parseFavorites ignora linhas inválidas e os padrões são válidos', () => {
  assert.equal(parseFavorites(null).length, 0)
  assert.equal(parseFavorites(['ok|echo 1|0', '', '|x|0', 'B|echo 2|1']).length, 2)
  assert.equal(parseFavorites(DEFAULT_COMMANDS).length, DEFAULT_COMMANDS.length)
})

test('filterCommands busca por nome ou comando e respeita o limite', () => {
  const entries = [
    { name: 'Pasta pessoal', command: 'explorer "%USERPROFILE%"', terminal: false },
    { name: 'Calculadora', command: 'calc', terminal: false },
    { name: 'Ping', command: 'ping 8.8.8.8 -t', terminal: false },
    { name: 'Prompt', command: 'cmd /k', terminal: true },
  ]

  assert.equal(filterCommands(entries, '').length, 4)
  assert.deepEqual(filterCommands(entries, 'PING').map((entry) => entry.name), ['Ping'])
  assert.deepEqual(filterCommands(entries, 'cmd').map((entry) => entry.name), ['Prompt'])
  assert.equal(filterCommands(entries, 'nada').length, 0)
  assert.equal(filterCommands(entries, '', 3).length, 3)
  assert.equal(filterCommands(entries, '', 1).length, 3)
})
