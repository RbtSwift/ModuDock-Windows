/*
 * ModuDock Módulos (Windows) — teste de velocidade (Rede & Velocidade).
 *
 * Mede contra o speed.cloudflare.com, sem chave: ping ocioso e jitter em 11
 * amostras de /cdn-cgi/trace (as 2 primeiras aquecem TCP/TLS), download com 4
 * conexões paralelas de /__down e upload com 4 conexões de /__up. Os primeiros
 * 1 s de cada transferência ficam fora da conta (TCP slow start). Durante o
 * download e o upload, pings periódicos dão a latência sob carga.
 *
 * O progresso sai por onProgress({ phase, percent, downloadMbps, uploadMbps,
 * pingMs }) e o cancelamento por AbortSignal. As contas puras (median,
 * jitterOf, parseTrace, parseIpWho) são exportadas para os testes.
 */

export const TRACE_URL = 'https://speed.cloudflare.com/cdn-cgi/trace'
export const DOWNLOAD_URL = 'https://speed.cloudflare.com/__down?bytes='
export const UPLOAD_URL = 'https://speed.cloudflare.com/__up'
export const IP_LOOKUP_URL = 'https://ipwho.is/'

export const DOWNLOAD_CHUNK_BYTES = 5_000_000
export const UPLOAD_CHUNK_BYTES = 1024 * 1024
export const DOWNLOAD_STREAMS = 4
export const UPLOAD_STREAMS = 4
export const DOWNLOAD_WINDOW_MS = 6000
export const UPLOAD_WINDOW_MS = 5000
export const WARMUP_MS = 1000
export const PING_SAMPLES = 11
export const PING_WARMUPS = 2
const PING_GAP_MS = 60
const PING_TIMEOUT_MS = 5000
const LOADED_PING_EVERY_MS = 700
const LOADED_PING_TIMEOUT_MS = 3000
const TICK_MS = 200

function round1(value) {
  return Math.round(Number(value) * 10) / 10
}

export function median(values = []) {
  const list = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b)
  if (list.length === 0) return 0
  const middle = Math.floor(list.length / 2)
  return list.length % 2 === 1 ? list[middle] : (list[middle - 1] + list[middle]) / 2
}

export function jitterOf(samples = []) {
  const list = samples.filter((value) => Number.isFinite(value))
  if (list.length < 2) return 0
  let sum = 0
  for (let index = 1; index < list.length; index++) sum += Math.abs(list[index] - list[index - 1])
  return sum / (list.length - 1)
}

export function parseTrace(text) {
  const result = {}
  for (const line of String(text ?? '').split('\n')) {
    const index = line.indexOf('=')
    if (index > 0) result[line.slice(0, index).trim()] = line.slice(index + 1).trim()
  }
  return result
}

export function parseIpWho(payload) {
  if (!payload || typeof payload !== 'object' || payload.success === false) return null
  const city = String(payload.city ?? '').trim()
  const region = String(payload.region_code ?? payload.region ?? '').trim()
  const country = String(payload.country ?? '').trim()
  const place = [city, region && region !== city ? region : '', country].filter(Boolean).join(', ')
  return {
    publicIp: String(payload.ip ?? '').trim(),
    isp: String(payload.connection?.isp ?? payload.connection?.org ?? '').trim(),
    location: place,
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('cancelado'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('cancelado'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function timeoutSignal(ms, outer) {
  const timeout = AbortSignal.timeout(ms)
  return outer ? AbortSignal.any([outer, timeout]) : timeout
}

async function pingOnce(signal) {
  const start = performance.now()
  const response = await fetch(TRACE_URL, {
    cache: 'no-store',
    headers: { 'cache-control': 'no-cache' },
    signal: timeoutSignal(PING_TIMEOUT_MS, signal),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  await response.text()
  return performance.now() - start
}

async function measurePing(onRtt) {
  const samples = []
  for (let index = 0; index < PING_SAMPLES + PING_WARMUPS; index++) {
    let rtt = null
    try {
      rtt = await pingOnce()
    } catch {
      rtt = null
    }
    if (rtt !== null && index >= PING_WARMUPS) {
      samples.push(rtt)
      onRtt?.(rtt)
    }
    if (index < PING_SAMPLES + PING_WARMUPS - 1) await sleep(PING_GAP_MS)
  }
  return samples
}

async function collectMetadata(signal) {
  const meta = { publicIp: '', isp: '', location: '', colo: '' }

  try {
    const response = await fetch(TRACE_URL, { cache: 'no-store', signal: timeoutSignal(5000, signal) })
    const trace = parseTrace(await response.text())
    if (trace.ip) meta.publicIp = trace.ip
    if (trace.colo) {
      meta.colo = trace.colo
      meta.location = `Cloudflare ${trace.colo}`
    }
    if (trace.loc) meta.country = trace.loc
  } catch {
    /* segue com o ipwho.is */
  }

  try {
    const response = await fetch(IP_LOOKUP_URL, { cache: 'no-store', signal: timeoutSignal(6000, signal) })
    if (response.ok) {
      const who = parseIpWho(await response.json())
      if (who) {
        if (who.publicIp) meta.publicIp = who.publicIp
        if (who.isp) meta.isp = who.isp
        if (who.location) meta.location = who.location
      }
    }
  } catch {
    /* fica só com o trace */
  }

  return meta
}

/**
 * Roda o teste completo. Devolve o objeto de resultado (campos já prontos
 * para virar uma entrada do histórico). Lança erro se cancelado ou sem rede.
 */
export async function runSpeedTest({ onProgress = () => {}, signal } = {}) {
  const cancelled = () => signal?.aborted === true

  const emit = (payload) => {
    try {
      onProgress(payload)
    } catch {
      /* o progresso nunca derruba o teste */
    }
  }

  const phaseController = new AbortController()
  const onOuterAbort = () => phaseController.abort()
  signal?.addEventListener('abort', onOuterAbort, { once: true })

  emit({ phase: 'ping', percent: 0, downloadMbps: 0, uploadMbps: 0, pingMs: 0 })

  try {
    const metadataPromise = collectMetadata(signal)
    const trace = await fetch(TRACE_URL, { cache: 'no-store', signal: timeoutSignal(6000, signal) })
    if (!trace.ok) throw new Error(`O servidor de teste respondeu ${trace.status}.`)
    await trace.text()

    emit({ phase: 'ping', percent: 3, downloadMbps: 0, uploadMbps: 0, pingMs: 0 })
    const pingSamples = await measurePing((rtt) => emit({ phase: 'ping', percent: 10, downloadMbps: 0, uploadMbps: 0, pingMs: round1(rtt) }))
    if (cancelled()) throw new Error('cancelado')
    if (pingSamples.length === 0) throw new Error('Sem resposta do speed.cloudflare.com. Verifique a conexão.')

    const pingIdleMs = median(pingSamples)
    const jitterMs = jitterOf(pingSamples)

    /* ------------------------------------------------------- download */

    let downloadBytes = 0
    let downloadMbps = 0
    const downloadPings = []
    {
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      phaseController.signal.addEventListener('abort', onAbort, { once: true })
      const startedAt = performance.now()
      const deadline = startedAt + DOWNLOAD_WINDOW_MS
      let steady = null
      let pingStopped = false

      const ticker = setInterval(() => {
        const now = performance.now()
        if (!steady && now - startedAt >= WARMUP_MS) steady = { time: now, bytes: downloadBytes }
        if (steady) {
          downloadMbps = ((downloadBytes - steady.bytes) * 8) / 1e6 / ((now - steady.time) / 1000)
        }
        const percent = 10 + Math.min(1, (now - startedAt) / DOWNLOAD_WINDOW_MS) * 45
        emit({ phase: 'download', percent, downloadMbps: round1(downloadMbps), uploadMbps: 0, pingMs: round1(pingIdleMs) })
      }, TICK_MS)

      const loadedPinger = setInterval(() => {
        if (pingStopped) return
        pingOnce(controller.signal).then((rtt) => downloadPings.push(rtt)).catch(() => {})
      }, LOADED_PING_EVERY_MS)

      async function downloadWorker() {
        while (!controller.signal.aborted && performance.now() < deadline) {
          try {
            const response = await fetch(`${DOWNLOAD_URL}${DOWNLOAD_CHUNK_BYTES}`, { cache: 'no-store', signal: controller.signal })
            if (!response.ok) {
              await sleep(300, controller.signal)
              continue
            }
            const reader = response.body?.getReader()
            if (!reader) {
              downloadBytes += (await response.arrayBuffer()).byteLength
              continue
            }
            while (true) {
              const { done, value } = await reader.read()
              if (done) break
              downloadBytes += value.byteLength
            }
          } catch {
            if (controller.signal.aborted) break
            await sleep(150, controller.signal).catch(() => {})
          }
        }
      }

      const endTimer = setTimeout(() => controller.abort(), Math.max(0, deadline - performance.now()))
      try {
        await Promise.all(Array.from({ length: DOWNLOAD_STREAMS }, () => downloadWorker().catch(() => {})))
      } finally {
        clearTimeout(endTimer)
        clearInterval(ticker)
        pingStopped = true
        clearInterval(loadedPinger)
        phaseController.signal.removeEventListener('abort', onAbort)
      }

      const endedAt = performance.now()
      if (steady) {
        downloadMbps = ((downloadBytes - steady.bytes) * 8) / 1e6 / Math.max(0.2, (endedAt - steady.time) / 1000)
      }
      if (cancelled()) throw new Error('cancelado')
      if (downloadBytes <= 0) throw new Error('Não foi possível baixar dados do speed.cloudflare.com.')
    }

    /* --------------------------------------------------------- upload */

    let uploadBytes = 0
    let uploadMbps = 0
    const uploadPings = []
    {
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      phaseController.signal.addEventListener('abort', onAbort, { once: true })
      const startedAt = performance.now()
      const deadline = startedAt + UPLOAD_WINDOW_MS
      const payload = new Uint8Array(UPLOAD_CHUNK_BYTES)
      for (let index = 0; index < payload.length; index += 4096) payload[index] = index % 251
      let steady = null
      let pingStopped = false

      const ticker = setInterval(() => {
        const now = performance.now()
        if (!steady && now - startedAt >= WARMUP_MS) steady = { time: now, bytes: uploadBytes }
        if (steady) {
          uploadMbps = ((uploadBytes - steady.bytes) * 8) / 1e6 / ((now - steady.time) / 1000)
        }
        const percent = 55 + Math.min(1, (now - startedAt) / UPLOAD_WINDOW_MS) * 45
        emit({ phase: 'upload', percent, downloadMbps: round1(downloadMbps), uploadMbps: round1(uploadMbps), pingMs: round1(pingIdleMs) })
      }, TICK_MS)

      const loadedPinger = setInterval(() => {
        if (pingStopped) return
        pingOnce(controller.signal).then((rtt) => uploadPings.push(rtt)).catch(() => {})
      }, LOADED_PING_EVERY_MS)

      async function uploadWorker() {
        while (!controller.signal.aborted && performance.now() < deadline) {
          try {
            const response = await fetch(UPLOAD_URL, {
              method: 'POST',
              body: payload,
              cache: 'no-store',
              signal: controller.signal,
            })
            if (!response.ok) {
              await sleep(300, controller.signal)
              continue
            }
            await response.text().catch(() => {})
            uploadBytes += payload.byteLength
          } catch {
            if (controller.signal.aborted) break
            await sleep(150, controller.signal).catch(() => {})
          }
        }
      }

      const endTimer = setTimeout(() => controller.abort(), Math.max(0, deadline - performance.now()))
      try {
        await Promise.all(Array.from({ length: UPLOAD_STREAMS }, () => uploadWorker().catch(() => {})))
      } finally {
        clearTimeout(endTimer)
        clearInterval(ticker)
        pingStopped = true
        clearInterval(loadedPinger)
        phaseController.signal.removeEventListener('abort', onAbort)
      }

      const endedAt = performance.now()
      if (steady) {
        uploadMbps = ((uploadBytes - steady.bytes) * 8) / 1e6 / Math.max(0.2, (endedAt - steady.time) / 1000)
      }
      if (cancelled()) throw new Error('cancelado')
    }

    const metadata = await Promise.race([
      metadataPromise.catch(() => null),
      sleep(1500, undefined).then(() => null).catch(() => null),
    ]).catch(() => null)

    if (cancelled()) throw new Error('cancelado')

    emit({ phase: 'done', percent: 100, downloadMbps: round1(downloadMbps), uploadMbps: round1(uploadMbps), pingMs: round1(pingIdleMs) })

    return {
      timestamp: new Date().toISOString(),
      connectionType: 'Cabo',
      interfaceName: '',
      networkName: '',
      isp: metadata?.isp ?? '',
      publicIp: metadata?.publicIp ?? '',
      serverLocation: metadata?.location ?? 'Cloudflare',
      downloadMbps: round1(downloadMbps),
      uploadMbps: round1(uploadMbps),
      pingIdleMs: round1(pingIdleMs),
      pingDownloadMs: round1(median(downloadPings)),
      pingUploadMs: round1(median(uploadPings)),
      jitterMs: round1(jitterMs),
      downloadBytes: Math.round(downloadBytes),
      uploadBytes: Math.round(uploadBytes),
    }
  } finally {
    signal?.removeEventListener('abort', onOuterAbort)
  }
}
