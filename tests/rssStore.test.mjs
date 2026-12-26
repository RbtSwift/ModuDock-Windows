import test from 'node:test'
import assert from 'node:assert/strict'

import { RssStore, mergeArticles } from '../src/renderer/lib/rssStore.js'

test('mergeArticles: preserva lido/favorito, mantém favoritos fora do feed e ordena por data', () => {
  const existing = [
    { id: 'a', title: 'A', ts: 100, read: true, starred: true },
    { id: 'b', title: 'B', ts: 200, read: false, starred: true },
  ]
  const incoming = [
    { id: 'a', title: 'A novo', ts: 300 },
    { id: 'c', title: 'C', ts: 250 },
    { id: 'd', title: 'D', ts: 150 },
  ]

  const merged = mergeArticles(existing, incoming, 1)
  assert.deepEqual(merged.map((item) => item.id), ['a', 'c', 'b'])
  assert.equal(merged[0].read, true)
  assert.equal(merged[0].starred, true)
  assert.equal(merged[1].read, false)
  assert.equal(merged[1].starred, false)
  assert.equal(merged[2].starred, true)
})

test('RssStore: grava e lê o estado pelo cache do app', async () => {
  const writes = []
  const stored = new Map()
  const api = {
    cacheRead: async (name) => (stored.has(name) ? JSON.parse(JSON.stringify(stored.get(name))) : null),
    cacheWrite: async (name, data) => {
      writes.push({ name, data })
      stored.set(name, data)
      return true
    },
  }

  const store = new RssStore(api)
  assert.deepEqual(await store.read(), { feeds: {}, items: {} })

  const state = {
    feeds: { 'https://a.example/rss': { title: 'A', etag: 'x', lastModified: '', lastFetch: 10, error: 'falhou' } },
    items: { 'https://a.example/rss': [{ id: '1', title: 'T', link: 'https://a.example/1', summary: '', date: '', ts: 5, read: true, starred: false }] },
  }

  store.flush(state)
  await new Promise((resolve) => setTimeout(resolve, 0))

  assert.equal(writes.length, 1)
  assert.equal(writes[0].name, 'rss/state.json')
  assert.equal(writes[0].data.version, 1)
  assert.equal(writes[0].data.feeds['https://a.example/rss'].error, undefined)

  const loaded = await store.read()
  assert.equal(loaded.feeds['https://a.example/rss'].title, 'A')
  assert.equal(loaded.feeds['https://a.example/rss'].error, null)
  assert.equal(loaded.items['https://a.example/rss'][0].read, true)
  assert.equal(loaded.items['https://a.example/rss'][0].starred, false)
})

test('RssStore: cache corrompido ou com lixo vira estado vazio/limpo', async () => {
  const api = {
    cacheRead: async () => ({
      feeds: { bad: null, 'https://x/rss': { title: 5, etag: null, lastFetch: 'x' } },
      items: { 'https://x/rss': [{ id: 'ok', title: 'T' }, { semId: true }, null] },
    }),
    cacheWrite: async () => true,
  }

  const store = new RssStore(api)
  const state = await store.read()
  assert.deepEqual(Object.keys(state.feeds), ['https://x/rss'])
  assert.equal(state.feeds['https://x/rss'].title, '5')
  assert.equal(state.feeds['https://x/rss'].lastFetch, 0)
  assert.equal(state.items['https://x/rss'].length, 1)
  assert.equal(state.items['https://x/rss'][0].id, 'ok')
})
