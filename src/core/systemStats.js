/*
 * ModuDock Módulos (Windows) — dados do Gerenciador de Tarefas.
 *
 * No Windows, CPU sai de os.cpus() e memória/processos de um PowerShell
 * (Get-CimInstance Win32_OperatingSystem + Get-Process); no Linux, de /proc
 * (/proc/stat, /proc/meminfo e /proc/<pid>/stat), como no ModuDock original.
 * As funções puras de /proc ficam exportadas para os testes.
 *
 * Unidades: memória do sistema em kB, memória de cada processo em bytes.
 * CPU: 0 a 1 no total e 0 a 100 por processo (porcentagem da máquina toda,
 * somando todos os núcleos — a soma dos processos fica coerente com o total).
 */

import fs from 'node:fs'
import os from 'node:os'
import { execFile } from 'node:child_process'

const PAGE_SIZE = 4096
const PS_TIMEOUT_MS = 8000

function runPowerShell(script) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: PS_TIMEOUT_MS, windowsHide: true, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim() || 'Falha no PowerShell.'))
        else resolve(String(stdout ?? ''))
      },
    )
  })
}

/* ------------------------------------------------------------ /proc (Linux) */

/** Primeira linha de /proc/stat: total e ocioso (idle + iowait). */
export function parseProcStat(text) {
  const line = String(text ?? '').split('\n', 1)[0].trim()
  if (!line.startsWith('cpu')) return null

  const values = line.split(/\s+/).slice(1).map((value) => {
    const number = Number(value)
    return Number.isFinite(number) ? number : 0
  })
  return {
    total: values.reduce((sum, value) => sum + value, 0),
    idle: (values[3] ?? 0) + (values[4] ?? 0),
  }
}

/** Uso de CPU (0 a 1) entre duas amostras de /proc/stat. */
export function cpuUsage(prev, curr) {
  if (!prev || !curr) return 0
  const total = curr.total - prev.total
  if (total <= 0) return 0
  const idle = curr.idle - prev.idle
  return Math.max(0, Math.min(1, 1 - idle / total))
}

export function parseMeminfo(text) {
  const info = {}
  for (const line of String(text ?? '').split('\n')) {
    const match = /^(\w+):\s+(\d+)/.exec(line)
    if (match) info[match[1]] = Number(match[2])
  }

  const total = info.MemTotal ?? 0
  const available = info.MemAvailable ?? (info.MemFree ?? 0) + (info.Buffers ?? 0) + (info.Cached ?? 0)
  return {
    total,
    available: Math.min(total, available),
    swapTotal: info.SwapTotal ?? 0,
    swapFree: info.SwapFree ?? 0,
  }
}

/** Uma linha de /proc/<pid>/stat: nome, jiffies de CPU e RSS em bytes. */
export function parseProcStatLine(text, pid) {
  const stat = String(text ?? '')
  const close = stat.lastIndexOf(')')
  const open = stat.indexOf('(')
  if (close < 0 || open < 0) return null

  const name = stat.slice(open + 1, close)
  const rest = stat.slice(close + 2).split(' ')
  const ticks = (Number(rest[11]) || 0) + (Number(rest[12]) || 0)
  const rssPages = Number(rest[21]) || 0

  return {
    pid: Number(pid),
    name: name || String(pid),
    ticks,
    memory: Math.max(0, rssPages) * PAGE_SIZE,
  }
}

/* --------------------------------------------------------- Windows (PowerShell) */

const WIN_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$os = Get-CimInstance Win32_OperatingSystem
$procs = @(Get-Process | ForEach-Object {
  @{ pid = $_.Id; name = $_.ProcessName; cpuSec = [double]$_.CPU; mem = [double]$_.WorkingSet64 }
})
$out = @{
  totalKB = [double]$os.TotalVisibleMemorySize
  freeKB = [double]$os.FreePhysicalMemory
  swapTotalKB = [double]($os.TotalVirtualMemorySize - $os.TotalVisibleMemorySize)
  swapFreeKB = [double]($os.FreeVirtualMemory - $os.FreePhysicalMemory)
  procs = $procs
  selfPid = $PID
}
$out | ConvertTo-Json -Compress -Depth 4
`

function cpuTimesSnapshot() {
  const totals = { idle: 0, total: 0 }
  for (const cpu of os.cpus()) {
    const times = cpu.times
    totals.idle += times.idle
    totals.total += times.user + times.nice + times.sys + times.idle + times.irq
  }
  return totals
}

/* ------------------------------------------------------------------ serviço */

export function createSystemStats() {
  let prev = {
    cpu: null,
    totalDelta: 0,
    ticks: new Map(),
    winCpuSec: new Map(),
    time: 0,
  }
  let pending = null

  function linuxSample() {
    let current = null
    try {
      current = parseProcStat(fs.readFileSync('/proc/stat', 'utf8'))
    } catch {
      current = null
    }
    if (!current) return null

    const totalDelta = prev.cpu && current.total > prev.cpu.total ? current.total - prev.cpu.total : 0
    const usage = cpuUsage(prev.cpu, current)

    let memory = { total: 0, available: 0, swapTotal: 0, swapFree: 0 }
    try {
      memory = parseMeminfo(fs.readFileSync('/proc/meminfo', 'utf8'))
    } catch {
      /* mantém zeros */
    }

    const ticks = new Map()
    const processes = []
    let names = []
    try {
      names = fs.readdirSync('/proc')
    } catch {
      names = []
    }

    for (const entry of names) {
      if (!/^\d+$/.test(entry)) continue
      let text = ''
      try {
        text = fs.readFileSync(`/proc/${entry}/stat`, 'utf8')
      } catch {
        continue
      }
      const parsed = parseProcStatLine(text, entry)
      if (!parsed) continue

      const previous = prev.ticks.get(parsed.pid) ?? 0
      ticks.set(parsed.pid, parsed.ticks)
      let cpu = 0
      if (previous > 0 && totalDelta > 0 && parsed.ticks >= previous) {
        cpu = ((parsed.ticks - previous) / totalDelta) * 100
      }

      processes.push({
        pid: parsed.pid,
        name: parsed.name,
        cpu: Math.max(0, cpu),
        memory: parsed.memory,
      })
    }

    prev = { ...prev, cpu: current, totalDelta, ticks, time: Date.now() }
    return { cpu: usage, cores: os.cpus().length, memory, processes }
  }

  async function windowsSample() {
    const output = await runPowerShell(WIN_SCRIPT)
    let data = null
    try {
      data = JSON.parse(output)
    } catch {
      throw new Error('Resposta inesperada do PowerShell.')
    }

    const snapshot = cpuTimesSnapshot()
    const usage = cpuUsage(prev.cpu, snapshot)
    const now = Date.now()
    const elapsedSec = prev.time > 0 ? Math.max(0.1, (now - prev.time) / 1000) : 0
    const cores = os.cpus().length || 1
    const list = Array.isArray(data.procs) ? data.procs : data.procs ? [data.procs] : []

    const cpuSec = new Map()
    const processes = []
    for (const proc of list) {
      const pid = Number(proc?.pid)
      if (!Number.isInteger(pid) || pid <= 0) continue
      const seconds = Number(proc.cpuSec)
      const previous = prev.winCpuSec.get(pid)
      cpuSec.set(pid, Number.isFinite(seconds) ? seconds : 0)

      let cpu = 0
      if (elapsedSec > 0 && previous !== undefined && Number.isFinite(seconds) && seconds >= previous) {
        cpu = ((seconds - previous) / (elapsedSec * cores)) * 100
      }

      processes.push({
        pid,
        name: String(proc.name ?? pid),
        cpu: Math.max(0, cpu),
        memory: Math.max(0, Number(proc.mem) || 0),
      })
    }

    const memory = {
      total: Math.max(0, Number(data.totalKB) || 0),
      available: Math.max(0, Number(data.freeKB) || 0),
      swapTotal: Math.max(0, Number(data.swapTotalKB) || 0),
      swapFree: Math.max(0, Number(data.swapFreeKB) || 0),
    }

    prev = { ...prev, cpu: snapshot, totalDelta: 0, winCpuSec: cpuSec, time: now }
    return { cpu: usage, cores, memory, processes }
  }

  async function sample() {
    if (pending) return pending
    pending = (async () => {
      const base = process.platform === 'win32' ? await windowsSample() : linuxSample()
      if (!base) return { cpu: 0, cores: os.cpus().length, memory: { total: 0, available: 0, swapTotal: 0, swapFree: 0 }, processes: [], selfPid: process.pid, platform: process.platform }
      return { ...base, selfPid: process.pid, platform: process.platform }
    })()
    try {
      return await pending
    } finally {
      pending = null
    }
  }

  async function kill(pid) {
    const target = Number(pid)
    if (!Number.isInteger(target) || target <= 0) return { ok: false, error: 'PID inválido.' }
    if (target === process.pid) return { ok: false, error: 'O app não encerra a si mesmo.' }

    if (process.platform === 'win32') {
      try {
        await new Promise((resolve, reject) => {
          execFile('taskkill.exe', ['/PID', String(target), '/T', '/F'], { timeout: 6000, windowsHide: true }, (error, stdout, stderr) => {
            if (error) reject(new Error(String(stderr || stdout || error.message).trim()))
            else resolve()
          })
        })
        return { ok: true }
      } catch (error) {
        const message = String(error?.message ?? error)
        if (/not found|não encontrado/i.test(message)) return { ok: false, error: 'Processo não encontrado (já foi encerrado).' }
        if (/access is denied|acesso negado/i.test(message)) return { ok: false, error: 'Acesso negado: o processo pertence a outro usuário ou ao sistema.' }
        return { ok: false, error: message }
      }
    }

    try {
      process.kill(target, 'SIGTERM')
      return { ok: true }
    } catch (error) {
      if (error?.code === 'ESRCH') return { ok: false, error: 'Processo não encontrado (já foi encerrado).' }
      if (error?.code === 'EPERM') return { ok: false, error: 'Sem permissão: o processo pertence a outro usuário ou ao sistema.' }
      return { ok: false, error: String(error?.message ?? error) }
    }
  }

  return { sample, kill }
}
