import test from 'node:test'
import assert from 'node:assert/strict'

import {
  SHORTEN_SERVICES,
  ShortenerClient,
  serviceLabel,
  validateUrl,
} from '../src/renderer/lib/shortener.js'

test('validateUrl exige http:// ou https://', () => {
  assert.deepEqual(validateUrl(' https://exemplo.com/a '), {
    ok: true, url: 'https://exemplo.com/a', error: '',
  })
  assert.equal(validateUrl('').ok, false)
  assert.match(validateUrl('exemplo.com').error, /http:\/\/ ou https:\/\//)
})

test('serviceLabel e lista de serviços', () => {
  assert.equal(serviceLabel('isgd'), 'is.gd')
  assert.equal(serviceLabel('tinyurl'), 'TinyURL')
  assert.equal(serviceLabel('bitly'), 'Bitly')
  assert.equal(serviceLabel('dub'), 'Dub.co')
  assert.equal(serviceLabel('outro'), 'is.gd')
  assert.deepEqual(
    SHORTEN_SERVICES.filter((service) => service.needsKey).map((service) => service.id),
    ['bitly', 'dub'],
  )
})

test('ShortenerClient: is.gd e TinyURL (sem chave)', async () => {
  const calls = []
  const client = new ShortenerClient({
    fetchText: async (url, options) => {
      calls.push({ url, options })
      return ' https://is.gd/abc \n'
    },
  })

  assert.equal(await client.shorten('isgd', 'https://exemplo.com/a b'), 'https://is.gd/abc')
  assert.match(calls[0].url, /^https:\/\/is\.gd\/create\.php\?format=simple&url=https%3A%2F%2Fexemplo\.com%2Fa%20b$/)
  assert.equal(calls[0].options.ttl, 0)

  const tiny = new ShortenerClient({ fetchText: async () => 'https://tinyurl.com/xyz' })
  assert.equal(await tiny.shorten('tinyurl', 'https://exemplo.com'), 'https://tinyurl.com/xyz')

  const bad = new ShortenerClient({ fetchText: async () => 'Error: rate limited' })
  await assert.rejects(() => bad.shorten('isgd', 'https://exemplo.com'), /rate limited/)
  const badTiny = new ShortenerClient({ fetchText: async () => 'nada' })
  await assert.rejects(() => badTiny.shorten('tinyurl', 'https://exemplo.com'), /TinyURL/)
})

test('ShortenerClient: Bitly e Dub.co exigem chave e mandam Authorization', async () => {
  const calls = []
  const client = new ShortenerClient({
    fetchJson: async (url, options) => {
      calls.push({ url, options })
      if (url.includes('bitly')) return { link: 'https://bit.ly/abc' }
      return { shortLink: 'https://dub.co/xyz' }
    },
  })

  await assert.rejects(() => client.shorten('bitly', 'https://exemplo.com', ''), /token do Bitly/)
  await assert.rejects(() => client.shorten('dub', 'https://exemplo.com', '  '), /chave do Dub\.co/)

  assert.equal(await client.shorten('bitly', 'https://exemplo.com', 'tok'), 'https://bit.ly/abc')
  assert.equal(calls[0].url, 'https://api-ssl.bitly.com/v4/shorten')
  assert.equal(calls[0].options.method, 'POST')
  assert.equal(calls[0].options.headers.Authorization, 'Bearer tok')
  assert.equal(calls[0].options.contentType, 'application/json')
  assert.deepEqual(JSON.parse(calls[0].options.body), { long_url: 'https://exemplo.com' })

  assert.equal(await client.shorten('dub', 'https://exemplo.com', 'key'), 'https://dub.co/xyz')
  assert.equal(calls[1].url, 'https://api.dub.co/links')
  assert.equal(calls[1].options.headers.Authorization, 'Bearer key')
  assert.deepEqual(JSON.parse(calls[1].options.body), { url: 'https://exemplo.com' })
})

test('ShortenerClient: resposta sem link cai na URL original', async () => {
  const client = new ShortenerClient({ fetchJson: async () => ({}) })
  assert.equal(await client.shorten('bitly', 'https://exemplo.com', 'tok'), 'https://exemplo.com')
  assert.equal(await client.shorten('dub', 'https://exemplo.com', 'tok'), 'https://exemplo.com')
})
