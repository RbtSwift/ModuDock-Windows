import test from 'node:test'
import assert from 'node:assert/strict'

import {
  jitterOf,
  median,
  parseIpWho,
  parseTrace,
} from '../src/core/speedTest.js'

test('median', () => {
  assert.equal(median([]), 0)
  assert.equal(median([5]), 5)
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 3, 2]), 2.5)
  assert.equal(median([10, NaN, 20, Infinity]), 15)
})

test('jitterOf', () => {
  assert.equal(jitterOf([]), 0)
  assert.equal(jitterOf([10]), 0)
  assert.equal(jitterOf([10, 12, 9]), 2.5)
  assert.equal(jitterOf([10, 10, 10]), 0)
})

test('parseTrace', () => {
  const trace = parseTrace('fl=abc\nh=speed.cloudflare.com\nip=203.0.113.7\ncolo=GRU\nloc=BR\n')
  assert.equal(trace.ip, '203.0.113.7')
  assert.equal(trace.colo, 'GRU')
  assert.equal(trace.loc, 'BR')
  assert.equal(trace['sem igual'], undefined)
  assert.deepEqual(parseTrace(''), {})
})

test('parseIpWho', () => {
  const who = parseIpWho({
    ip: '203.0.113.7',
    success: true,
    city: 'São Paulo',
    region: 'São Paulo',
    region_code: 'SP',
    country: 'Brazil',
    connection: { isp: 'Provedor Exemplo', org: 'Org' },
  })
  assert.deepEqual(who, {
    publicIp: '203.0.113.7',
    isp: 'Provedor Exemplo',
    location: 'São Paulo, SP, Brazil',
  })

  assert.equal(parseIpWho({ success: false }), null)
  assert.equal(parseIpWho(null), null)
  assert.deepEqual(parseIpWho({ ip: '1.2.3.4' }), { publicIp: '1.2.3.4', isp: '', location: '' })
})
