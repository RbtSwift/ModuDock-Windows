import test from 'node:test'
import assert from 'node:assert/strict'

import {
  freeApiShortcut,
  freeApiSourceTitle,
  handleOf,
  parseFreeApiSource,
  postIdOf,
  rowsOf,
  youtubeVideoIdFrom,
} from '../src/renderer/lib/freeApi.js'

test('freeApiShortcut entende r/, tiktok:@, youtube:@ e links de perfil', () => {
  assert.equal(freeApiShortcut('r/gnome'), 'freeapi://reddit/gnome')
  assert.equal(freeApiShortcut('https://www.reddit.com/r/gnome/'), 'freeapi://reddit/gnome')
  assert.equal(freeApiShortcut('reddit: r/gnome'), 'freeapi://reddit/gnome')
  assert.equal(freeApiShortcut('https://www.reddit.com/r/gnome/.rss'), '')
  assert.equal(freeApiShortcut('tiktok:@fulano'), 'freeapi://tiktok/@fulano')
  assert.equal(freeApiShortcut('https://www.tiktok.com/@fulano'), 'freeapi://tiktok/@fulano')
  assert.equal(freeApiShortcut('https://www.tiktok.com/@fulano/video/123'), '')
  assert.equal(freeApiShortcut('youtube:@canal'), 'freeapi://youtube/@canal')
  assert.equal(freeApiShortcut('https://www.youtube.com/@canal/videos'), 'freeapi://youtube/@canal')
  assert.equal(freeApiShortcut('https://www.youtube.com/channel/UC1234567890abcdefghij'), 'freeapi://youtube/UC1234567890abcdefghij')
  assert.equal(freeApiShortcut('https://example.com/feed.xml'), '')
  assert.equal(freeApiShortcut(''), '')
})

test('parseFreeApiSource e freeApiSourceTitle', () => {
  const reddit = parseFreeApiSource('freeapi://reddit/gnome')
  assert.deepEqual(reddit, { platform: 'reddit', name: 'gnome', handle: 'gnome', source: 'freeapi://reddit/gnome' })

  const youtube = parseFreeApiSource('freeapi://youtube/@canal')
  assert.equal(youtube.platform, 'youtube')
  assert.equal(youtube.name, 'canal')
  assert.equal(youtube.handle, '@canal')
  assert.equal(youtube.source, 'freeapi://youtube/@canal')

  assert.equal(parseFreeApiSource('https://x.com'), null)
  assert.equal(freeApiSourceTitle(reddit), 'r/gnome · Reddit')
  assert.equal(freeApiSourceTitle(youtube), '@canal · YouTube')
})

test('handleOf, postIdOf e youtubeVideoIdFrom', () => {
  assert.equal(handleOf('r/gnome'), 'gnome')
  assert.equal(handleOf('https://www.youtube.com/@canal/videos'), 'canal')
  assert.equal(handleOf('https://www.reddit.com/user/fulano'), 'fulano')
  assert.equal(handleOf('tiktok: @fulano'), 'fulano')

  assert.equal(youtubeVideoIdFrom('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(youtubeVideoIdFrom('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(youtubeVideoIdFrom('dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(youtubeVideoIdFrom('nada'), '')

  assert.equal(postIdOf('youtube', 'https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
  assert.equal(postIdOf('tiktok', 'https://www.tiktok.com/@x/video/123456'), '123456')
  assert.equal(postIdOf('reddit', 'https://reddit.com/r/x/comments/abc123/titulo/'), 'abc123')
})

test('rowsOf encontra a lista em respostas comuns', () => {
  assert.equal(rowsOf({ videos: [{ a: 1 }, { a: 2 }] }).length, 2)
  assert.equal(rowsOf({ output: { data: { results: [{ x: 1 }] } } }).length, 1)
  assert.equal(rowsOf({ lista: [{ id: 1 }] }).length, 1)
  assert.deepEqual(rowsOf(null), [])
  assert.deepEqual(rowsOf({}), [])
})
