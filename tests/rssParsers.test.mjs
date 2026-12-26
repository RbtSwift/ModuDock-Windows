import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import { sha1Hex } from '../src/renderer/lib/sha1.js'
import {
  FeedParseError,
  buildOpml,
  decodeEntities,
  decodeFeedBytes,
  describeParseFailure,
  discoverFeedUrl,
  feedDisplayTitle,
  hostOf,
  normalizeUrl,
  parseFeed,
  parseOpml,
  plainTitle,
  resolveUrl,
} from '../src/renderer/lib/rssParsers.js'

test('sha1Hex bate com o crypto do Node', () => {
  const samples = ['', 'abc', 'https://example.com/ação?x=1', 'a'.repeat(1000), 'Notícia — 日本語']
  for (const sample of samples) {
    const expected = crypto.createHash('sha1').update(sample, 'utf8').digest('hex')
    assert.equal(sha1Hex(sample), expected)
  }
})

test('parseFeed: RSS 2.0 com CDATA, entidades e link relativo', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>G1 &amp; Cia</title>
    <link>https://g1.globo.com</link>
    <description>Notícias</description>
    <item>
      <title><![CDATA[Notícia <b>boa</b>]]></title>
      <link>/noticia/1</link>
      <description><![CDATA[Resumo &amp; <b>detalhes</b>]]></description>
      <pubDate>Fri, 26 Dec 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Sem link</title>
      <guid>https://g1.globo.com/noticia/2</guid>
    </item>
  </channel>
</rss>`

  const feed = parseFeed(xml, 'https://g1.globo.com/rss')
  assert.equal(feed.title, 'G1 & Cia')
  assert.equal(feed.link, 'https://g1.globo.com/')
  assert.equal(feed.items.length, 2)

  const first = feed.items[0]
  assert.equal(first.title, 'Notícia boa')
  assert.equal(first.link, 'https://g1.globo.com/noticia/1')
  assert.equal(first.summary, 'Resumo & detalhes')
  assert.equal(first.ts, Date.parse('2026-12-26T10:00:00Z'))
  assert.equal(first.id, sha1Hex('https://g1.globo.com/noticia/1'))

  const second = feed.items[1]
  assert.equal(second.title, 'Sem link')
  assert.equal(second.link, 'https://g1.globo.com/noticia/2')
})

test('parseFeed: Atom', () => {
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Blog</title>
  <link rel="alternate" href="https://blog.example/"/>
  <entry>
    <title>Post</title>
    <link rel="alternate" href="/post/1"/>
    <updated>2026-12-25T08:00:00Z</updated>
    <summary>Oi</summary>
  </entry>
</feed>`

  const feed = parseFeed(xml, 'https://blog.example/feed')
  assert.equal(feed.title, 'Blog')
  assert.equal(feed.link, 'https://blog.example/')
  assert.equal(feed.items.length, 1)
  assert.equal(feed.items[0].link, 'https://blog.example/post/1')
  assert.equal(feed.items[0].ts, Date.parse('2026-12-25T08:00:00Z'))
})

test('parseFeed: RSS 1.0 (RDF)', () => {
  const xml = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
  <channel rdf:about="https://site.example/">
    <title>RDF Feed</title>
    <link>https://site.example/</link>
  </channel>
  <item rdf:about="https://site.example/a">
    <title>Item RDF</title>
    <link>https://site.example/a</link>
    <dc:date xmlns:dc="http://purl.org/dc/elements/1.1/">2026-12-24T12:00:00Z</dc:date>
  </item>
</rdf:RDF>`

  const feed = parseFeed(xml, '')
  assert.equal(feed.title, 'RDF Feed')
  assert.equal(feed.items.length, 1)
  assert.equal(feed.items[0].title, 'Item RDF')
  assert.equal(feed.items[0].ts, Date.parse('2026-12-24T12:00:00Z'))
})

test('parseFeed: erro para HTML e vazio', () => {
  assert.throws(() => parseFeed('', ''), FeedParseError)
  assert.throws(() => parseFeed('<!doctype html><html><body>Oi</body></html>', ''), FeedParseError)
  assert.equal(describeParseFailure('<html><body>x</body></html>'), 'O endereço devolveu uma página, não um feed')
  assert.equal(describeParseFailure(''), 'Resposta vazia do servidor')
})

test('decodeFeedBytes: charset do cabeçalho, latin-1 declarado e BOM', () => {
  const latin1 = new Uint8Array([0x43, 0x61, 0x66, 0xe9])
  assert.equal(decodeFeedBytes(latin1, 'text/xml; charset=iso-8859-1'), 'Café')

  const xmlLatin = new TextEncoder().encode('<?xml version="1.0" encoding="ISO-8859-1"?><rss/>')
  const mixed = new Uint8Array(xmlLatin.length + 1)
  mixed.set(xmlLatin)
  mixed[mixed.length - 1] = 0xe9
  assert.ok(decodeFeedBytes(mixed, 'text/xml').endsWith('é'))

  const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x74, 0x65, 0x73, 0x74])
  assert.equal(decodeFeedBytes(bom, 'application/rss+xml'), 'test')
})

test('descoberta de feed em página HTML', () => {
  const html = `<html><head>
    <link rel="alternate" type="application/rss+xml" title="Feed" href="/feed.xml">
  </head></html>`
  assert.equal(discoverFeedUrl(html, 'https://example.com/noticias'), 'https://example.com/feed.xml')
  assert.equal(discoverFeedUrl('<html><head></head></html>', 'https://example.com'), '')
})

test('OPML: leitura, geração e roundtrip', () => {
  const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Assinaturas</title></head>
  <body>
    <outline text="Tecnologia">
      <outline text="G1" type="rss" xmlUrl="https://g1.globo.com/rss.xml"/>
      <outline text="Blog &amp; Cia" type="rss" xmlUrl="https://blog.example/feed?x=1&amp;y=2"/>
    </outline>
    <outline text="Solo" type="rss" xmlUrl="https://solo.example/rss"/>
  </body>
</opml>`

  const feeds = parseOpml(opml)
  assert.equal(feeds.length, 3)
  assert.deepEqual(feeds[0], { url: 'https://g1.globo.com/rss.xml', title: 'G1', folder: 'Tecnologia' })
  assert.deepEqual(feeds[1], { url: 'https://blog.example/feed?x=1&y=2', title: 'Blog & Cia', folder: 'Tecnologia' })
  assert.deepEqual(feeds[2], { url: 'https://solo.example/rss', title: 'Solo', folder: '' })

  const built = buildOpml(feeds)
  assert.match(built, /<opml version="2.0">/)
  assert.match(built, /xmlUrl="https:\/\/blog.example\/feed\?x=1&amp;y=2"/)
  assert.deepEqual(parseOpml(built), feeds)
  assert.deepEqual(parseOpml('não é opml'), [])
})

test('utilidades de URL, texto e entidades', () => {
  assert.equal(resolveUrl('https://a.com/x/y', '../z'), 'https://a.com/z')
  assert.equal(resolveUrl('', 'exemplo.com/feed'), 'https://exemplo.com/feed')
  assert.equal(normalizeUrl('exemplo.com/feed'), 'https://exemplo.com/feed')
  assert.equal(normalizeUrl('https://exemplo.com'), 'https://exemplo.com')
  assert.equal(hostOf('https://www.example.com/a'), 'www.example.com')
  assert.equal(feedDisplayTitle({ url: 'https://example.com/rss', title: '' }, 'Título do Feed'), 'Título do Feed')
  assert.equal(feedDisplayTitle({ url: 'https://example.com/rss', title: 'Meu Nome' }, 'Outro'), 'Meu Nome')
  assert.equal(feedDisplayTitle({ url: 'https://example.com/rss', title: '' }, ''), 'example.com')

  assert.equal(plainTitle('5 < 6 e 7 > 3'), '5 < 6 e 7 > 3')
  assert.equal(plainTitle('<b>Título</b> &amp; mais'), 'Título & mais')
  assert.equal(decodeEntities('&amp; &lt; &#65; &#x42; &desconhecida;'), '& < A B &desconhecida;')
})
