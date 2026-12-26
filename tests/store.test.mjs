import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { DEFAULT_CONFIG } from '../src/core/defaults.js'
import { createStore, mergeConfig } from '../src/core/store.js'

test('mergeConfig: completa padrões, preserva valores salvos e chaves extras', () => {
  const loaded = {
    modules: {
      pomodoro: { focus: 50, extra: 'sim' },
      antigo: { enabled: true },
    },
    extraTop: true,
  }

  const merged = mergeConfig(DEFAULT_CONFIG, loaded)
  assert.equal(merged.modules.pomodoro.focus, 50)
  assert.equal(merged.modules.pomodoro.shortBreak, 5)
  assert.equal(merged.modules.pomodoro.extra, 'sim')
  assert.equal(merged.modules.freegames.enabled, true)
  assert.deepEqual(merged.modules.antigo, { enabled: true })
  assert.equal(merged.extraTop, true)
  assert.equal(merged.window.closeToTray, true)

  const fresh = mergeConfig(DEFAULT_CONFIG, null)
  assert.deepEqual(fresh, DEFAULT_CONFIG)
  assert.notEqual(fresh.modules, DEFAULT_CONFIG.modules)
})

test('createStore: grava, recarrega e atualiza módulos e janela', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modudock-win-'))
  const file = path.join(dir, 'modudock.json')

  try {
    const store = createStore(file, DEFAULT_CONFIG)
    assert.equal(store.get().modules.pomodoro.focus, 25)

    const updated = store.update('pomodoro', { focus: 30 })
    assert.equal(updated.modules.pomodoro.focus, 30)
    assert.equal(updated.modules.pomodoro.shortBreak, 5)

    store.update('window', { closeToTray: false })

    const reloaded = createStore(file, DEFAULT_CONFIG).get()
    assert.equal(reloaded.modules.pomodoro.focus, 30)
    assert.equal(reloaded.window.closeToTray, false)

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    assert.equal(raw.modules.pomodoro.focus, 30)

    const unknown = store.update('moduloNovo', { enabled: true })
    assert.equal(unknown.modules.moduloNovo.enabled, true)

    const copy = store.get()
    copy.modules.pomodoro.focus = 99
    assert.equal(store.get().modules.pomodoro.focus, 30)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('createStore: arquivo inválido volta aos padrões', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'modudock-win-'))
  const file = path.join(dir, 'modudock.json')

  try {
    fs.writeFileSync(file, '{ isso não é json', 'utf8')
    const store = createStore(file, DEFAULT_CONFIG)
    assert.equal(store.get().modules.freegames.refreshMinutes, 180)
    store.update('freegames', { refreshMinutes: 60 })
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).modules.freegames.refreshMinutes, 60)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
