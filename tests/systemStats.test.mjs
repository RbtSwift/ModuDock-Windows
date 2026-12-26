import test from 'node:test'
import assert from 'node:assert/strict'

import {
  cpuUsage,
  parseMeminfo,
  parseProcStat,
  parseProcStatLine,
} from '../src/core/systemStats.js'
import {
  parseAdapterStats,
  parseProcNetDev,
  parseProcRoute,
  rates,
} from '../src/core/netLive.js'

const PROC_STAT = `cpu  100 0 50 800 50 0 0 0 0 0
cpu0 50 0 25 400 25 0 0 0 0 0
`

test('parseProcStat e cpuUsage', () => {
  const first = parseProcStat(PROC_STAT)
  assert.deepEqual(first, { total: 1000, idle: 850 })
  assert.equal(parseProcStat('intr 1 2 3'), null)

  const second = parseProcStat('cpu  150 0 70 880 50 0 0 0 0 0')
  // total 1150 (delta 150), idle 930 (delta 80) → uso 70/150.
  assert.ok(Math.abs(cpuUsage(first, second) - 70 / 150) < 1e-9)
  assert.equal(cpuUsage(null, second), 0)
  assert.equal(cpuUsage(second, first), 0)
  assert.equal(cpuUsage(first, first), 0)
})

test('parseMeminfo', () => {
  const memory = parseMeminfo(`MemTotal:       16307244 kB
MemFree:         1024000 kB
MemAvailable:    8192000 kB
Buffers:          100000 kB
Cached:          4000000 kB
SwapTotal:       2097152 kB
SwapFree:        1048576 kB
`)
  assert.deepEqual(memory, {
    total: 16307244,
    available: 8192000,
    swapTotal: 2097152,
    swapFree: 1048576,
  })

  const fallback = parseMeminfo('MemTotal: 1000 kB\nMemFree: 400 kB\nBuffers: 100 kB\nCached: 200 kB\n')
  assert.equal(fallback.available, 700)
  assert.equal(fallback.swapTotal, 0)
})

test('parseProcStatLine com nome entre parênteses e espaços', () => {
  // Campos depois do ") ": state(0) ppid(1) ... utime(11) stime(12) ... rss(21)
  const rest = new Array(52).fill('0')
  rest[0] = 'S'
  rest[11] = '30'
  rest[12] = '12'
  rest[21] = '256'
  const line = `1234 (Meu (app) legal) ${rest.join(' ')}`
  const parsed = parseProcStatLine(line, 1234)
  assert.deepEqual(parsed, { pid: 1234, name: 'Meu (app) legal', ticks: 42, memory: 256 * 4096 })
  assert.equal(parseProcStatLine('sem parenteses', 1), null)

  const unnamed = parseProcStatLine(`5 () ${rest.join(' ')}`, 5)
  assert.equal(unnamed.name, '5')
})

const PROC_NET_DEV = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 1000000    1200    0    0    0     0          0         0  1000000    1200    0    0    0     0       0          0
  eth0: 5000    10    0    0    0     0          0         0  7000    12    0    0    0     0       0          0
 wlan0: 900    1    0    0    0     0          0         0  300    2    0    0    0     0       0          0
`

test('parseProcNetDev e parseProcRoute', () => {
  const map = parseProcNetDev(PROC_NET_DEV)
  assert.equal(map.size, 3)
  assert.deepEqual(map.get('eth0'), { rx: 5000, tx: 7000 })
  assert.deepEqual(map.get('wlan0'), { rx: 900, tx: 300 })
  assert.deepEqual(map.get('lo'), { rx: 1000000, tx: 1000000 })

  const route = parseProcRoute(`Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT
eth0\t00000000\t0101A8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0
eth0\t0001A8C0\t00000000\t0001\t0\t0\t100\t00FFFFFF\t0\t0\t0
`)
  assert.equal(route, 'eth0')
  assert.equal(parseProcRoute('Iface\tDestination\neth0\t0001A8C0\n'), '')
})

test('parseAdapterStats aceita lista, objeto único e JSON', () => {
  const sum = parseAdapterStats('[{"name":"Ethernet","rx":1000,"tx":400},{"name":"Wi-Fi","rx":50,"tx":20}]')
  assert.deepEqual(sum, { rx: 1050, tx: 420, names: ['Ethernet', 'Wi-Fi'] })

  const single = parseAdapterStats({ name: 'Wi-Fi', rx: 10, tx: 5 })
  assert.deepEqual(single, { rx: 10, tx: 5, names: ['Wi-Fi'] })

  assert.deepEqual(parseAdapterStats('[]'), { rx: 0, tx: 0, names: [] })
  assert.deepEqual(parseAdapterStats(null), { rx: 0, tx: 0, names: [] })
})

test('rates entre amostras', () => {
  const rate = rates({ rx: 1000, tx: 500 }, { rx: 3000, tx: 1500 }, 2)
  assert.equal(rate.down, 1000)
  assert.equal(rate.up, 500)
  assert.equal(rate.rxDelta, 2000)

  // Contador que zerou (adaptador reiniciou) não gera taxa negativa.
  const reset = rates({ rx: 9000, tx: 9000 }, { rx: 100, tx: 50 }, 1)
  assert.deepEqual(reset, { down: 0, up: 0, rxDelta: 0, txDelta: 0 })

  assert.deepEqual(rates(null, { rx: 1, tx: 1 }, 1), { down: 0, up: 0, rxDelta: 0, txDelta: 0 })
  assert.deepEqual(rates({ rx: 1, tx: 1 }, { rx: 2, tx: 2 }, 0), { down: 0, up: 0, rxDelta: 0, txDelta: 0 })
})
