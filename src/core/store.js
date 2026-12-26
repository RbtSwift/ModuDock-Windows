/*
 * ModuDock Módulos (Windows) — armazenamento da configuração em JSON.
 *
 * A gravação é síncrona e atômica (arquivo temporário + rename): um
 * desligamento no meio da escrita não deixa o config pela metade.
 */

import fs from 'node:fs'
import path from 'node:path'

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Junta o que estava salvo sobre os padrões: chaves que não existem mais
 * somem, chaves novas entram com o valor padrão, e valores salvos com o tipo
 * certo são preservados. Chaves desconhecidas são mantidas para não perder
 * dados de uma versão mais nova.
 */
export function mergeConfig(defaults, loaded) {
  if (!isPlainObject(loaded)) return structuredClone(defaults)

  const out = {}
  for (const [key, fallback] of Object.entries(defaults)) {
    const saved = loaded[key]
    out[key] = isPlainObject(fallback) ? mergeConfig(fallback, saved) : saved === undefined ? fallback : saved
  }

  for (const [key, value] of Object.entries(loaded)) {
    if (!(key in out)) out[key] = value
  }

  return out
}

export function createStore(filePath, defaults) {
  let data = load()

  function load() {
    try {
      const raw = fs.readFileSync(filePath, 'utf8')
      return mergeConfig(structuredClone(defaults), JSON.parse(raw))
    } catch {
      return structuredClone(defaults)
    }
  }

  function save() {
    const dir = path.dirname(filePath)
    fs.mkdirSync(dir, { recursive: true })
    const tmp = `${filePath}.tmp`
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    fs.renameSync(tmp, filePath)
  }

  return {
    get() {
      return structuredClone(data)
    },

    /**
     * Aplica um patch raso num módulo (ou em `window`/`app`) e devolve a
     * configuração inteira já gravada.
     */
    update(target, patch) {
      if (!isPlainObject(patch)) return structuredClone(data)

      if (target === 'window') {
        data.window = { ...(data.window ?? {}), ...patch }
      } else {
        data.modules ??= {}
        data.modules[target] = { ...(data.modules[target] ?? {}), ...patch }
      }

      save()
      return structuredClone(data)
    },
  }
}
