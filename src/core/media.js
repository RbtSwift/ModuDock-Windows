/*
 * ModuDock Módulos (Windows) — Player de Música (SMTC no Windows).
 *
 * Lê o player em destaque do sistema e manda comandos de transporte. No
 * Windows 10/11 usa o SMTC (GlobalSystemMediaTransportControlsSessionManager)
 * por um PowerShell com WinRT — sem chave, sem módulo nativo e sem MPris.
 * No Linux (para desenvolvimento), usa o playerctl quando existe; sem ele,
 * devolve { active: false, unavailable: 'playerctl' }.
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const EXEC_TIMEOUT_MS = 8000
const STATE_CACHE_MS = 500
const MAX_ART_BYTES = 900 * 1024
const ACTIONS = new Set(['playpause', 'next', 'previous', 'play', 'pause', 'seek'])

function run(file, args, timeout = EXEC_TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: error?.code ?? 0 })
    })
  })
}

const WIN_AWAIT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) {
  $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $mgr.GetCurrentSession()
`

const WIN_STATE_SCRIPT = `${WIN_AWAIT}
if ($null -eq $session) { Write-Output '{"active":false}'; exit }
$props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
$info = $session.GetPlaybackInfo()
$tl = $session.GetTimelineProperties()
$art = ''
try {
  $ref = $props.Thumbnail
  if ($null -ne $ref) {
    [Windows.Storage.Streams.IRandomAccessStreamReference, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
    $stream = Await ($ref.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $memory = New-Object System.IO.MemoryStream
    $net.CopyTo($memory)
    $bytes = $memory.ToArray()
    if ($bytes.Length -gt 0 -and $bytes.Length -lt ${MAX_ART_BYTES}) { $art = 'data:image/png;base64,' + [Convert]::ToBase64String($bytes) }
  }
} catch { }
$out = @{
  active = $true
  title = [string]$props.Title
  artist = [string]$props.Artist
  album = [string]$props.AlbumTitle
  playing = ([string]$info.PlaybackStatus -eq 'Playing')
  positionMs = [double]$tl.Position.TotalMilliseconds
  durationMs = [double]$tl.EndTime.TotalMilliseconds
  canNext = [bool]$info.Controls.IsNextEnabled
  canPrev = [bool]$info.Controls.IsPreviousEnabled
  source = [string]$session.SourceAppUserModelId
  artUrl = $art
}
$out | ConvertTo-Json -Compress
`

function windowsControlScript(action, positionMs) {
  const seek = Math.max(0, Math.round(Number(positionMs) || 0))
  const body = {
    playpause: 'Await ($session.TryTogglePlayPauseAsync()) ([bool]) | Out-Null',
    next: 'Await ($session.TrySkipNextAsync()) ([bool]) | Out-Null',
    previous: 'Await ($session.TrySkipPreviousAsync()) ([bool]) | Out-Null',
    play: 'Await ($session.TryPlayAsync()) ([bool]) | Out-Null',
    pause: 'Await ($session.TryPauseAsync()) ([bool]) | Out-Null',
    seek: `Await ($session.TryChangePlaybackPositionAsync([long](${seek} * 10000))) ([bool]) | Out-Null`,
  }[action]
  return `${WIN_AWAIT}
if ($null -eq $session) { Write-Output '{"ok":false,"error":"Nenhum player ativo."}'; exit }
${body}
Write-Output '{"ok":true}'
`
}

function emptyState(platform, extra = {}) {
  return {
    active: false,
    playing: false,
    title: '',
    artist: '',
    album: '',
    artUrl: '',
    positionMs: 0,
    durationMs: 0,
    canNext: false,
    canPrev: false,
    source: '',
    platform,
    ...extra,
  }
}

function fileUriToDataUrl(uri) {
  try {
    const file = fileURLToPath(uri)
    const stat = fs.statSync(file)
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_ART_BYTES) return ''
    const ext = path.extname(file).toLowerCase()
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : ext === '.webp' ? 'image/webp'
        : ext === '.gif' ? 'image/gif'
          : 'image/png'
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`
  } catch {
    return ''
  }
}

/* -------------------------------------------------------------- Windows */

async function windowsState() {
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WIN_STATE_SCRIPT])
  if (!result.ok) {
    const detail = (result.stderr || 'Falha no PowerShell.').trim().split('\n')[0]
    return emptyState('win32', { error: detail })
  }
  let data = null
  try {
    data = JSON.parse(result.stdout.trim().split('\n').pop())
  } catch {
    return emptyState('win32', { error: 'Resposta inesperada do SMTC.' })
  }
  if (!data?.active) return emptyState('win32')

  return {
    active: true,
    playing: Boolean(data.playing),
    title: String(data.title ?? ''),
    artist: String(data.artist ?? ''),
    album: String(data.album ?? ''),
    artUrl: typeof data.artUrl === 'string' ? data.artUrl : '',
    positionMs: Math.max(0, Number(data.positionMs) || 0),
    durationMs: Math.max(0, Number(data.durationMs) || 0),
    canNext: Boolean(data.canNext),
    canPrev: Boolean(data.canPrev),
    source: String(data.source ?? '').replace(/^.*!App$/, '').replace(/^.*\\/, '') || 'SMTC',
    platform: 'win32',
  }
}

async function windowsControl(action, positionMs) {
  const result = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', windowsControlScript(action, positionMs)], 6000)
  if (!result.ok) return { ok: false, error: 'Não foi possível falar com o player.' }
  try {
    const data = JSON.parse(result.stdout.trim().split('\n').pop())
    return data?.ok ? { ok: true } : { ok: false, error: String(data?.error ?? 'Nenhum player ativo.') }
  } catch {
    return { ok: false, error: 'Resposta inesperada do player.' }
  }
}

/* ---------------------------------------------------------------- Linux */

const PLAYERCTL_FORMAT = '{{status}}\u001f{{title}}\u001f{{artist}}\u001f{{album}}\u001f{{mpris:length}}\u001f{{position}}\u001f{{mpris:artUrl}}\u001f{{playerName}}'

async function linuxState() {
  const result = await run('playerctl', ['metadata', '--format', PLAYERCTL_FORMAT], 4000)
  if (!result.ok) {
    const missing = result.code === 'ENOENT' || /ENOENT/.test(result.stderr)
    return emptyState('linux', missing ? { unavailable: 'playerctl' } : {})
  }

  const line = result.stdout.replace(/\r?\n$/, '')
  const parts = line.split('\u001f')
  const [status = '', title = '', artist = '', album = '', length = '', position = '', artUrl = '', playerName = ''] = parts
  const lengthMs = Number(length) / 1000
  const positionMs = Number(position) / 1000

  let art = artUrl.trim()
  if (art.startsWith('file://')) art = fileUriToDataUrl(art)
  if (!/^(https?:\/\/|data:image\/)/i.test(art)) art = ''

  return {
    active: true,
    playing: status === 'Playing',
    title: title.trim(),
    artist: artist.trim(),
    album: album.trim(),
    artUrl: art,
    positionMs: Number.isFinite(positionMs) ? Math.max(0, positionMs) : 0,
    durationMs: Number.isFinite(lengthMs) ? Math.max(0, lengthMs) : 0,
    canNext: true,
    canPrev: true,
    source: playerName.trim() || 'playerctl',
    platform: 'linux',
  }
}

async function linuxControl(action, positionMs) {
  const command = {
    playpause: ['play-pause'],
    next: ['next'],
    previous: ['previous'],
    play: ['play'],
    pause: ['pause'],
    seek: ['position', String(Math.max(0, Number(positionMs) / 1000 || 0))],
  }[action]
  if (!command) return { ok: false, error: 'Comando desconhecido.' }
  const result = await run('playerctl', command, 4000)
  if (!result.ok) {
    const missing = result.code === 'ENOENT' || /ENOENT/.test(result.stderr)
    return { ok: false, error: missing ? 'Instale o playerctl para controlar o player neste sistema.' : 'Nenhum player ativo.' }
  }
  return { ok: true }
}

/* -------------------------------------------------------------- serviço */

export function createMedia() {
  let cache = { at: 0, value: null }

  async function state(force = false) {
    const now = Date.now()
    if (!force && cache.value && now - cache.at < STATE_CACHE_MS) return cache.value

    let value
    try {
      value = process.platform === 'win32' ? await windowsState() : await linuxState()
    } catch (error) {
      value = emptyState(process.platform, { error: String(error?.message ?? error) })
    }
    cache = { at: Date.now(), value }
    return value
  }

  async function control(action, positionMs) {
    if (!ACTIONS.has(action)) return { ok: false, error: 'Comando desconhecido.' }
    const result = process.platform === 'win32'
      ? await windowsControl(action, positionMs)
      : await linuxControl(action, positionMs)
    cache = { at: 0, value: null }
    return result
  }

  return { state, control }
}
