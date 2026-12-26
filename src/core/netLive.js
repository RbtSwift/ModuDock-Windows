/*
 * ModuDock Módulos (Windows) — tráfego ao vivo do Rede & Velocidade.
 *
 * Lê os contadores de bytes da rede e devolve a taxa (bytes por segundo) entre
 * duas amostras. No Linux, /proc/net/dev (+ /proc/net/route para achar a
 * interface padrão); no Windows, Get-NetAdapterStatistics pelo PowerShell,
 * somando todos os adaptadores. As funções de parse ficam exportadas para os
 * testes.
 */

import fs from 'node:fs'
import os from 'node:os'
import { execFile } from 'node:child_process'

const PS_TIMEOUT_MS = 6000

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: PS_TIMEOUT_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim() || 'Falha no PowerShell.'))
        else resolve(String(stdout ?? ''))
      },
    )
  })
}

const WIN_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$stats = @(Get-NetAdapterStatistics | Where-Object { $_.ReceivedBytes -ne $null } | ForEach-Object {
  @{ name = $_.Name; rx = [double]$_.ReceivedBytes; tx = [double]$_.SentBytes }
})
$stats | ConvertTo-Json -Compress
`

/** /proc/net/dev → Map(nome → { rx, tx } em bytes). */
export function parseProcNetDev(text) {
  const map = new Map()
  for (const line of String(text ?? '').split('\n')) {
    const match = /^\s*([^:\s]+):\s*(.*)$/.exec(line)
    if (!match) continue
    const fields = match[2].trim().split(/\s+/).map(Number)
    if (fields.length < 9) continue
    map.set(match[1], {
      rx: Number.isFinite(fields[0]) ? fields[0] : 0,
      tx: Number.isFinite(fields[8]) ? fields[8] : 0,
    })
  }
  return map
}

/** /proc/net/route → interface padrão (Destination 00000000). */
export function parseProcRoute(text) {
  for (const line of String(text ?? '').split('\n').slice(1)) {
    const fields = line.trim().split(/\s+/)
    if (fields.length >= 2 && fields[1] === '00000000') return fields[0]
  }
  return ''
}

/** Totais dos adaptadores do Windows (lista ou objeto único do PowerShell). */
export function parseAdapterStats(json) {
  const parsed = typeof json === 'string' ? JSON.parse(json) : json
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : []
  const totals = { rx: 0, tx: 0, names: [] }
  for (const adapter of list) {
    const rx = Number(adapter?.rx ?? adapter?.ReceivedBytes)
    const tx = Number(adapter?.tx ?? adapter?.SentBytes)
    if (Number.isFinite(rx) && rx >= 0) totals.rx += rx
    if (Number.isFinite(tx) && tx >= 0) totals.tx += tx
    if (adapter?.name) totals.names.push(String(adapter.name))
  }
  return totals
}

function localIpv4(interfaceName = '') {
  const interfaces = os.networkInterfaces()
  const candidates = interfaceName && interfaces[interfaceName]
    ? [interfaces[interfaceName]]
    : Object.values(interfaces)
  for (const list of candidates) {
    for (const item of list ?? []) {
      if (item && item.family === 'IPv4' && !item.internal) return item.address
    }
  }
  return ''
}

/** Taxa entre duas amostras de contadores. */
export function rates(prev, curr, elapsedSeconds) {
  if (!prev || !curr || !(elapsedSeconds > 0)) return { down: 0, up: 0, rxDelta: 0, txDelta: 0 }
  const rxDelta = Math.max(0, curr.rx - prev.rx)
  const txDelta = Math.max(0, curr.tx - prev.tx)
  return {
    down: rxDelta / elapsedSeconds,
    up: txDelta / elapsedSeconds,
    rxDelta,
    txDelta,
  }
}

export function createNetLive() {
  let prev = null
  let session = { down: 0, up: 0 }
  let pending = null

  async function readCounters() {
    if (process.platform === 'win32') {
      const output = await runPowerShell(WIN_SCRIPT)
      const totals = parseAdapterStats(output.trim() || '[]')
      return { rx: totals.rx, tx: totals.tx, interfaceName: totals.names[0] ?? 'Rede', localIp: localIpv4() }
    }

    let counters = null
    let interfaceName = ''
    try {
      const map = parseProcNetDev(fs.readFileSync('/proc/net/dev', 'utf8'))
      try {
        interfaceName = parseProcRoute(fs.readFileSync('/proc/net/route', 'utf8'))
      } catch {
        interfaceName = ''
      }

      if (interfaceName && map.has(interfaceName)) {
        counters = map.get(interfaceName)
      } else {
        let rx = 0
        let tx = 0
        for (const [name, value] of map) {
          if (name === 'lo') continue
          rx += value.rx
          tx += value.tx
        }
        counters = { rx, tx }
      }
    } catch {
      counters = null
    }

    if (!counters) return { rx: 0, tx: 0, interfaceName: '', localIp: '' }
    return { rx: counters.rx, tx: counters.tx, interfaceName, localIp: localIpv4(interfaceName) }
  }

  async function sample() {
    if (pending) return pending
    pending = (async () => {
      const now = Date.now()
      const counters = await readCounters()
      const rate = prev ? rates(prev, counters, (now - prev.time) / 1000) : { down: 0, up: 0, rxDelta: 0, txDelta: 0 }
      if (prev) {
        session = { down: session.down + rate.rxDelta, up: session.up + rate.txDelta }
      }
      prev = { ...counters, time: now }
      return {
        interfaceName: counters.interfaceName,
        localIp: counters.localIp,
        down: rate.down,
        up: rate.up,
        sessionDown: session.down,
        sessionUp: session.up,
      }
    })()
    try {
      return await pending
    } finally {
      pending = null
    }
  }

  return { sample }
}
