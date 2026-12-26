import test from 'node:test'
import assert from 'node:assert/strict'

import {
  LiveClient,
  PLATFORM_NAMES,
  channelUrl,
  chunk,
  formatUptime,
  formatViewers,
  kickStartedAt,
  normalizeChannels,
  parseChannelInput,
} from '../src/renderer/lib/liveSources.js'

test('parseChannelInput: links da Twitch', () => {
  assert.deepEqual(parseChannelInput('https://www.twitch.tv/CanalX?foo=1'), { platform: 'twitch', name: 'canalx' })
  assert.deepEqual(parseChannelInput('twitch.tv/canal'), { platform: 'twitch', name: 'canal' })
  assert.deepEqual(parseChannelInput('m.twitch.tv/canal/videos'), { platform: 'twitch', name: 'canal' })
  assert.equal(parseChannelInput('https://twitch.tv/directory'), null)
  assert.equal(parseChannelInput('https://twitch.tv/'), null)
})

test('parseChannelInput: links do YouTube', () => {
  assert.deepEqual(parseChannelInput('https://www.youtube.com/@Handle/videos'), { platform: 'youtube', name: 'Handle' })
  assert.deepEqual(parseChannelInput('https://youtube.com/channel/UCabcdefghijklmnopqrstuv'), {
    platform: 'youtube',
    name: 'UCabcdefghijklmnopqrstuv',
  })
  assert.deepEqual(parseChannelInput('https://youtube.com/c/Nome'), { platform: 'youtube', name: 'Nome' })
  assert.deepEqual(parseChannelInput('https://youtube.com/user/Nome'), { platform: 'youtube', name: 'Nome' })
  assert.equal(parseChannelInput('https://youtube.com/watch?v=abc'), null)
  assert.equal(parseChannelInput('https://youtube.com/shorts/abc'), null)
})

test('parseChannelInput: links da Kick e formato antigo', () => {
  assert.deepEqual(parseChannelInput('https://kick.com/Canal'), { platform: 'kick', name: 'canal' })
  assert.equal(parseChannelInput('https://kick.com/categories'), null)
  assert.deepEqual(parseChannelInput('twitch:Canal'), { platform: 'twitch', name: 'Canal' })
  assert.deepEqual(parseChannelInput('youtube:@handle'), { platform: 'youtube', name: 'handle' })
  assert.deepEqual(parseChannelInput('kick:nome'), { platform: 'kick', name: 'nome' })
  assert.equal(parseChannelInput('exemplo.com/canal'), null)
  assert.equal(parseChannelInput(''), null)
})

test('channelUrl monta o endereço do canal', () => {
  assert.equal(channelUrl({ platform: 'twitch', name: 'canal' }), 'https://twitch.tv/canal')
  assert.equal(channelUrl({ platform: 'kick', name: 'canal' }), 'https://kick.com/canal')
  assert.equal(channelUrl({ platform: 'youtube', name: 'handle' }), 'https://youtube.com/@handle')
  assert.equal(
    channelUrl({ platform: 'youtube', name: 'UCabcdefghijklmnopqrstuv' }),
    'https://youtube.com/channel/UCabcdefghijklmnopqrstuv',
  )
})

test('normalizeChannels valida, preserva a linha e tira repetidos', () => {
  const channels = normalizeChannels(['twitch:A', 'https://twitch.tv/a', 'youtube:@x', 'lixo'])
  assert.equal(channels.length, 2)
  assert.deepEqual(
    channels.map(({ platform, name }) => `${platform}:${name}`),
    ['twitch:A', 'youtube:x'],
  )
  assert.equal(channels[1].line, 'youtube:@x')
  assert.deepEqual(normalizeChannels(null), [])
})

test('chunk divide a lista em blocos', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(chunk([], 100), [])
})

test('formatViewers e formatUptime', () => {
  assert.equal(formatViewers(950), '950')
  assert.equal(formatViewers(1234), '1,2 mil')
  assert.equal(formatViewers(12345), '12 mil')
  assert.equal(formatViewers(1240000), '1,2 mi')
  assert.equal(formatViewers(null), null)
  assert.equal(formatViewers('abc'), null)

  const start = '2026-12-26T10:00:00Z'
  const at = (iso) => new Date(iso).getTime()
  assert.equal(formatUptime(start, at('2026-12-26T10:37:00Z')), '37min')
  assert.equal(formatUptime(start, at('2026-12-26T12:14:00Z')), '2h14')
  assert.equal(formatUptime(start, at('2026-12-26T12:00:00Z')), '2h')
  assert.equal(formatUptime(null), null)
  assert.equal(formatUptime('não é data'), null)
})

test('kickStartedAt põe o Z quando a Kick manda UTC sem fuso', () => {
  assert.equal(kickStartedAt('2026-11-30 18:05:00'), '2026-11-30T18:05:00Z')
  assert.equal(kickStartedAt('2026-11-30T18:05:00Z'), '2026-11-30T18:05:00Z')
  assert.equal(kickStartedAt('2026-11-30T18:05:00+00:00'), '2026-11-30T18:05:00+00:00')
  assert.equal(kickStartedAt(null), null)
})

test('LiveClient: token manual, token de aplicativo e cache', async () => {
  const client = new LiveClient({ fetchJson: async () => { throw new Error('não devia chamar') } })

  await assert.rejects(() => client.twitchToken('id', { secret: '', manualToken: '' }))
  assert.equal(await client.twitchToken('id', { secret: '', manualToken: 'tok' }), 'tok')

  const calls = []
  const fake = new LiveClient({
    fetchJson: async (url, options) => {
      calls.push({ url, options })
      return { access_token: 'novo', expires_in: 3600 }
    },
  })

  assert.equal(await fake.twitchToken('cid', { secret: 'seg' }), 'novo')
  assert.equal(await fake.twitchToken('cid', { secret: 'seg' }), 'novo')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'https://id.twitch.tv/oauth2/token')
  assert.equal(calls[0].options.method, 'POST')
  assert.match(calls[0].options.body, /grant_type=client_credentials/)

  fake.forgetToken()
  assert.equal(await fake.twitchToken('cid', { secret: 'seg' }), 'novo')
  assert.equal(calls.length, 2)
})

test('LiveClient.fetchTwitch junta /streams e /users', async () => {
  const client = new LiveClient({
    fetchJson: async (url) => {
      if (url.includes('/streams?')) {
        return {
          data: [{
            id: '1', user_login: 'canal', user_name: 'canal', title: 'Live', game_name: 'Jogo',
            viewer_count: 500, started_at: '2026-12-26T10:00:00Z', type: 'live',
          }],
        }
      }
      if (url.includes('/users?')) {
        return { data: [{ login: 'canal', display_name: 'Canal', profile_image_url: 'https://img/a.png' }] }
      }
      throw new Error(`URL inesperada: ${url}`)
    },
  })

  const result = await client.fetchTwitch(
    [{ platform: 'twitch', name: 'canal' }, { platform: 'twitch', name: 'outro' }],
    { clientId: 'cid', secret: '', manualToken: 'tok' },
  )

  assert.equal(result.live.length, 1)
  assert.equal(result.live[0].channel, 'Canal')
  assert.equal(result.live[0].game, 'Jogo')
  assert.equal(result.live[0].viewers, 500)
  assert.equal(result.live[0].rerun, false)
  assert.equal(result.live[0].url, 'https://twitch.tv/canal')
  assert.equal(result.offline.length, 1)
  assert.equal(result.offline[0].channel, 'outro')
  assert.equal(PLATFORM_NAMES.twitch, 'Twitch')
})

test('LiveClient.fetchKick: ao vivo, offline e 404', async () => {
  const client = new LiveClient({
    fetchJson: async (url) => {
      if (url.endsWith('/canal')) {
        return {
          livestream: {
            is_live: true, id: 7, session_title: 'Sessão', viewer_count: 1234,
            created_at: '2026-12-26 10:00:00', categories: [{ name: 'Jogo' }],
          },
          user: { username: 'Canal', profile_pic: 'https://img/a.png' },
          slug: 'canal',
        }
      }
      if (url.endsWith('/fora')) return { livestream: null, user: { username: 'Fora' }, slug: 'fora' }
      const error = new Error('não existe')
      error.status = 404
      throw error
    },
  })

  const result = await client.fetchKick([
    { platform: 'kick', name: 'canal' },
    { platform: 'kick', name: 'fora' },
    { platform: 'kick', name: 'sumido' },
  ])

  assert.equal(result.live.length, 1)
  assert.equal(result.live[0].channel, 'Canal')
  assert.equal(result.live[0].game, 'Jogo')
  assert.equal(result.live[0].startedAt, '2026-12-26T10:00:00Z')
  assert.equal(result.live[0].url, 'https://kick.com/canal')
  assert.equal(result.offline.length, 2)
  assert.deepEqual(result.offline.map((entry) => entry.channel), ['Fora', 'sumido'])
})
