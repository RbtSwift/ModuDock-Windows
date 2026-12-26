/*
 * ModuDock Módulos (Windows) — Histórico da área de transferência: regras.
 *
 * Cada entrada é texto OU imagem (data URL), com `id` igual ao hash do
 * conteúdo. O topo da lista é o mais recente; itens fixados nunca saem quando
 * o limite é aplicado. Aqui ficam as funções puras — juntar, cortar, filtrar
 * e formatar — para os testes.
 */

export const MAX_TEXT_LENGTH = 20000
export const MAX_ROWS = 60
export const MIN_LIMIT = 5
export const MAX_LIMIT = 200
export const DEFAULT_LIMIT = 30

export function clampLimit(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.round(number)))
}

export function searchText(item) {
  if (item?.kind === 'image') return 'Imagem copiada'
  return String(item?.text ?? '')
}

export function isUrlText(text) {
  return /^https?:\/\/\S+$/i.test(String(text ?? '').trim())
}

export function formatBytes(size) {
  const bytes = Number(size) || 0
  return `${Math.max(1, Math.round(bytes / 1024))} kB`
}

/** Mantém o limite do histórico; entradas fixadas nunca saem. */
export function trimHistory(items, limit) {
  const list = Array.isArray(items) ? [...items] : []
  const max = clampLimit(limit)

  while (list.length > max) {
    const index = list.findLastIndex((item) => !item?.pinned)
    if (index < 0) break
    list.splice(index, 1)
  }
  return list
}

/**
 * Junta uma entrada nova (ou já vista) ao histórico:
 * - texto vazio é ignorado e texto gigante é cortado;
 * - repetida só volta para o topo, preservando o "fixado";
 * - nova entra no topo e o limite é aplicado.
 */
export function mergeHistory(items, incoming, limit) {
  const list = Array.isArray(items) ? [...items] : []
  if (!incoming || typeof incoming !== 'object' || !incoming.id)
    return { items: list, changed: false }

  const entry = { ...incoming, pinned: false }

  if (entry.kind === 'image') {
    if (!entry.dataUrl) return { items: list, changed: false }
    entry.text = ''
  } else {
    const text = String(entry.text ?? '')
    if (!text.trim()) return { items: list, changed: false }
    entry.text = text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) : text
    entry.kind = 'text'
    entry.size = entry.text.length
    delete entry.dataUrl
  }

  const existing = list.findIndex((item) => item.id === entry.id)
  if (existing === 0) return { items: list, changed: false }

  if (existing > 0) {
    const [item] = list.splice(existing, 1)
    list.unshift(item)
    return { items: list, changed: true }
  }

  list.unshift(entry)
  return { items: trimHistory(list, limit), changed: true }
}

export function filterHistory(items, query) {
  const list = Array.isArray(items) ? items : []
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) return list
  return list.filter((item) => searchText(item).toLowerCase().includes(needle))
}
