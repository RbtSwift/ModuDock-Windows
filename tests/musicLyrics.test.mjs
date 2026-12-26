import test from 'node:test'
import assert from 'node:assert/strict'

import {
  activeLyricIndex,
  formatClock,
  lyricQuery,
  lyricUrl,
  parseLrc,
  pickLyrics,
} from '../src/renderer/lib/musicLyrics.js'

const LRC = `[ar:Artista Teste]
[ti:Música Teste]
[00:12.50]Primeira linha
[00:15.00]Segunda linha
[01:02.999]Terceira linha
[00:05.00][00:20.00]Refrão repetido
`

test('parseLrc: tempos, múltiplas marcas na mesma linha e ordenação', () => {
  const lines = parseLrc(LRC)
  assert.deepEqual(lines, [
    { timeMs: 5000, text: 'Refrão repetido' },
    { timeMs: 12500, text: 'Primeira linha' },
    { timeMs: 15000, text: 'Segunda linha' },
    { timeMs: 20000, text: 'Refrão repetido' },
    { timeMs: 62999, text: 'Terceira linha' },
  ])

  assert.deepEqual(parseLrc(''), [])
  // A marca no meio ou no fim da linha vale; o texto é o que sobra dela.
  assert.deepEqual(parseLrc('sem marca [00:01.00] nenhuma'), [{ timeMs: 1000, text: 'sem marca nenhuma' }])
  assert.deepEqual(parseLrc('sem marca [00:01.00]'), [{ timeMs: 1000, text: 'sem marca' }])
  assert.deepEqual(parseLrc('[00:01.5] meio segundo'), [{ timeMs: 1500, text: 'meio segundo' }])
})

test('activeLyricIndex: antes, durante, entre e depois', () => {
  const lines = parseLrc(LRC)
  assert.equal(activeLyricIndex(lines, 0), -1)
  assert.equal(activeLyricIndex(lines, 4999), -1)
  assert.equal(activeLyricIndex(lines, 5000), 0)
  assert.equal(activeLyricIndex(lines, 13000), 1)
  assert.equal(activeLyricIndex(lines, 15000), 2)
  assert.equal(activeLyricIndex(lines, 20000), 3)
  assert.equal(activeLyricIndex(lines, 999999), 4)
  assert.equal(activeLyricIndex([], 1000), -1)
})

test('lyricQuery e lyricUrl limpam título e separam "Artista - Música"', () => {
  assert.deepEqual(
    lyricQuery('Artista - Música (Official Video)', ''),
    { track_name: 'Música', artist_name: 'Artista' },
  )
  assert.deepEqual(
    lyricQuery('Música [Lyric Video] (Ao Vivo)', 'Artista'),
    { track_name: 'Música (Ao Vivo)', artist_name: 'Artista' },
  )
  assert.deepEqual(lyricQuery('  Só o nome  ', '  '), { track_name: 'Só o nome', artist_name: '' })

  const url = lyricUrl({ title: 'Artista - Música', artist: '', album: 'Álbum (Deluxe)', durationMs: 212_400 })
  assert.match(url, /^https:\/\/lrclib\.net\/api\/get\?/)
  const params = new URL(url).searchParams
  assert.equal(params.get('track_name'), 'Música')
  assert.equal(params.get('artist_name'), 'Artista')
  assert.equal(params.get('album_name'), 'Álbum (Deluxe)')
  assert.equal(params.get('duration'), '212')

  const bare = lyricUrl({ title: 'Música', artist: 'Artista', album: '', durationMs: 0 }, 'https://exemplo/get')
  assert.equal(bare, 'https://exemplo/get?track_name=M%C3%BAsica&artist_name=Artista')
})

test('pickLyrics: sincronizada, simples e nenhuma', () => {
  const synced = pickLyrics({ syncedLyrics: '[00:01.00]Oi\n[00:02.00]Tchau', plainLyrics: 'Oi\nTchau' })
  assert.equal(synced.kind, 'synced')
  assert.equal(synced.lines.length, 2)

  const plain = pickLyrics({ syncedLyrics: '', plainLyrics: 'Só a letra\nem texto' })
  assert.equal(plain.kind, 'plain')
  assert.equal(plain.text, 'Só a letra\nem texto')
  assert.deepEqual(plain.lines, [])

  assert.deepEqual(pickLyrics(null), { kind: 'none', lines: [], text: '' })
  assert.deepEqual(pickLyrics({}), { kind: 'none', lines: [], text: '' })
})

test('formatClock', () => {
  assert.equal(formatClock(0), '0:00')
  assert.equal(formatClock(65_400), '1:05')
  assert.equal(formatClock(600_000), '10:00')
  assert.equal(formatClock('x'), '0:00')
  assert.equal(formatClock(-50), '0:00')
})
