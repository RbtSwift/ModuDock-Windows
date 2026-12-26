import test from 'node:test'
import assert from 'node:assert/strict'

import { clockTime, dayKey, formatDuration, relativeTime, shorten } from '../src/renderer/lib/format.js'

test('formatDuration', () => {
  assert.equal(formatDuration(0), '00:00')
  assert.equal(formatDuration(65), '01:05')
  assert.equal(formatDuration(3661), '1:01:01')
  assert.equal(formatDuration(-5), '00:00')
})

test('relativeTime e clockTime', () => {
  const now = new Date(2026, 11, 26, 15, 45, 0).getTime()
  assert.equal(relativeTime(now - 30_000, now), 'agora')
  assert.equal(relativeTime(now - 5 * 60_000, now), '5 min')
  assert.equal(relativeTime(now - 2 * 3_600_000, now), '2 h')
  assert.equal(relativeTime(now - 3 * 86_400_000, now), '3 d')
  assert.match(relativeTime(now - 10 * 86_400_000, now), /^\d{2}\/\d{2}$/)
  assert.equal(relativeTime(0, now), '')
  assert.match(clockTime(now), /^\d{2}:\d{2}$/)
  assert.equal(clockTime(0), '')
})

test('shorten e dayKey', () => {
  assert.equal(shorten('abcdefghij', 5), 'abcd…')
  assert.equal(shorten('abc', 5), 'abc')
  assert.equal(dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
})
