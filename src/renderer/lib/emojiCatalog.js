/*
 * ModuDock Módulos (Windows) — Seletor de emojis: catálogo.
 *
 * Catálogo em pt-BR vindo do Emojibase (emojibase-data, compact.json), com
 * cache em disco por 7 dias e uma lista de emergência para o primeiro acesso
 * offline. O grupo 2 (componentes de tom de pele) não é categoria e fica fora.
 */

export const EMOJI_SOURCE_URL = 'https://cdn.jsdelivr.net/npm/emojibase-data@latest/pt/compact.json'
export const CACHE_NAME = 'emojis/pt.json'
export const MAX_CACHE_AGE_SECONDS = 7 * 24 * 60 * 60
export const MIN_EMOJI_COUNT = 200
export const MAX_RECENT = 24
export const MAX_SEARCH_RESULTS = 400

/* Grupos oficiais do Unicode usados pelo Emojibase. */
export const GROUPS = [
  { id: 0, label: 'Carinhas e Emoção', tab: 'Carinhas' },
  { id: 1, label: 'Pessoas e Corpo', tab: 'Pessoas' },
  { id: 3, label: 'Animais e Natureza', tab: 'Animais' },
  { id: 4, label: 'Comidas e Bebidas', tab: 'Comidas' },
  { id: 5, label: 'Viagens e Lugares', tab: 'Viagens' },
  { id: 6, label: 'Atividades', tab: 'Atividades' },
  { id: 7, label: 'Objetos', tab: 'Objetos' },
  { id: 8, label: 'Símbolos', tab: 'Símbolos' },
  { id: 9, label: 'Bandeiras', tab: 'Bandeiras' },
]

/* Lista de emergência: só entra quando o primeiro acesso é offline (sem cache e sem rede). */
export const FALLBACK = [
  { group: 0, unicode: '😀', label: 'rosto risonho', tags: ['feliz', 'sorriso', 'alegre'] },
  { group: 0, unicode: '😂', label: 'rosto chorando de rir', tags: ['rindo', 'risada', 'lol'] },
  { group: 0, unicode: '😊', label: 'rosto sorridente com olhos sorridentes', tags: ['feliz', 'tímido'] },
  { group: 0, unicode: '😍', label: 'rosto com olhos de coração', tags: ['amor', 'apaixonado'] },
  { group: 0, unicode: '😎', label: 'rosto com óculos escuros', tags: ['estiloso', 'sol'] },
  { group: 0, unicode: '🤔', label: 'rosto pensativo', tags: ['pensando', 'dúvida'] },
  { group: 0, unicode: '😢', label: 'rosto chorando', tags: ['triste', 'choro'] },
  { group: 0, unicode: '😡', label: 'rosto furioso', tags: ['raiva', 'bravo'] },
  { group: 0, unicode: '🥳', label: 'rosto comemorando', tags: ['festa', 'aniversário'] },
  { group: 1, unicode: '👍', label: 'polegar para cima', tags: ['joinha', 'curtir', 'positivo'] },
  { group: 1, unicode: '👎', label: 'polegar para baixo', tags: ['negativo', 'não'] },
  { group: 1, unicode: '👏', label: 'mãos aplaudindo', tags: ['palmas', 'aplauso'] },
  { group: 1, unicode: '🙏', label: 'mãos juntas', tags: ['obrigado', 'por favor', 'oração'] },
  { group: 1, unicode: '🤝', label: 'aperto de mão', tags: ['acordo', 'parceria'] },
  { group: 1, unicode: '💪', label: 'bíceps flexionado', tags: ['força', 'músculo'] },
  { group: 1, unicode: '👋', label: 'mão acenando', tags: ['oi', 'olá', 'tchau'] },
  { group: 1, unicode: '👀', label: 'olhos', tags: ['olhando', 'ver'] },
  { group: 3, unicode: '🔥', label: 'fogo', tags: ['quente', 'chama'] },
  { group: 3, unicode: '💧', label: 'gota', tags: ['água'] },
  { group: 3, unicode: '🌊', label: 'onda', tags: ['mar', 'água'] },
  { group: 3, unicode: '☀️', label: 'sol', tags: ['dia', 'claro'] },
  { group: 3, unicode: '🌙', label: 'lua crescente', tags: ['noite'] },
  { group: 3, unicode: '🌈', label: 'arco-íris', tags: ['chuva', 'colorido'] },
  { group: 3, unicode: '🌱', label: 'muda de planta', tags: ['broto', 'natureza'] },
  { group: 3, unicode: '🌻', label: 'girassol', tags: ['flor'] },
  { group: 3, unicode: '🐶', label: 'rosto de cachorro', tags: ['cão', 'pet'] },
  { group: 3, unicode: '🐱', label: 'rosto de gato', tags: ['gato', 'pet'] },
  { group: 3, unicode: '🦊', label: 'rosto de raposa', tags: ['animal'] },
  { group: 4, unicode: '☕', label: 'bebida quente', tags: ['café', 'xícara'] },
  { group: 4, unicode: '🍺', label: 'caneca de cerveja', tags: ['cerveja', 'bar'] },
  { group: 4, unicode: '🍕', label: 'fatia de pizza', tags: ['pizza', 'comida'] },
  { group: 4, unicode: '🍔', label: 'hambúrguer', tags: ['lanche'] },
  { group: 4, unicode: '🍣', label: 'sushi', tags: ['japonês'] },
  { group: 4, unicode: '🍰', label: 'fatia de bolo', tags: ['doce', 'aniversário'] },
  { group: 4, unicode: '🍎', label: 'maçã vermelha', tags: ['fruta'] },
  { group: 5, unicode: '🚀', label: 'foguete', tags: ['lançar', 'espaço'] },
  { group: 5, unicode: '✈️', label: 'avião', tags: ['viagem', 'voo'] },
  { group: 5, unicode: '🚗', label: 'carro', tags: ['automóvel'] },
  { group: 5, unicode: '🏠', label: 'casa', tags: ['lar'] },
  { group: 6, unicode: '⚽', label: 'bola de futebol', tags: ['esporte', 'jogo'] },
  { group: 6, unicode: '🎮', label: 'controle de videogame', tags: ['jogo', 'games'] },
  { group: 6, unicode: '🎉', label: 'cone de festa', tags: ['comemoração', 'festa'] },
  { group: 7, unicode: '💡', label: 'lâmpada', tags: ['ideia'] },
  { group: 7, unicode: '📌', label: 'tachinha', tags: ['fixar', 'alfinete'] },
  { group: 7, unicode: '📝', label: 'memorando', tags: ['nota', 'escrever'] },
  { group: 7, unicode: '🔔', label: 'sino', tags: ['notificação'] },
  { group: 7, unicode: '🔒', label: 'cadeado', tags: ['seguro', 'bloqueado'] },
  { group: 7, unicode: '💻', label: 'notebook', tags: ['computador', 'laptop'] },
  { group: 7, unicode: '🎧', label: 'fone de ouvido', tags: ['música', 'áudio'] },
  { group: 7, unicode: '📷', label: 'câmera', tags: ['foto'] },
  { group: 8, unicode: '✅', label: 'marca de seleção', tags: ['certo', 'check', 'ok'] },
  { group: 8, unicode: '❌', label: 'marca de cruz', tags: ['errado', 'xis'] },
  { group: 8, unicode: '⚠️', label: 'aviso', tags: ['atenção'] },
  { group: 8, unicode: '❤️', label: 'coração vermelho', tags: ['amor'] },
  { group: 8, unicode: '✨', label: 'brilhos', tags: ['mágica', 'brilho'] },
  { group: 8, unicode: '⚙️', label: 'engrenagem', tags: ['configuração', 'ajustes'] },
  { group: 9, unicode: '🇧🇷', label: 'bandeira do Brasil', tags: ['brasil'] },
  { group: 9, unicode: '🇺🇸', label: 'bandeira dos Estados Unidos', tags: ['eua'] },
  { group: 9, unicode: '🇵🇹', label: 'bandeira de Portugal', tags: ['portugal'] },
  { group: 9, unicode: '🇦🇷', label: 'bandeira da Argentina', tags: ['argentina'] },
  { group: 9, unicode: '🇪🇸', label: 'bandeira da Espanha', tags: ['espanha'] },
  { group: 9, unicode: '🇫🇷', label: 'bandeira da França', tags: ['frança'] },
  { group: 9, unicode: '🇩🇪', label: 'bandeira da Alemanha', tags: ['alemã'] },
  { group: 9, unicode: '🇮🇹', label: 'bandeira da Itália', tags: ['itália'] },
  { group: 9, unicode: '🇯🇵', label: 'bandeira do Japão', tags: ['japão'] },
  { group: 9, unicode: '🇬🇧', label: 'bandeira do Reino Unido', tags: ['inglaterra'] },
]

/** Minúsculas e sem acento: "coração" e "coracao" acham o mesmo emoji. */
export function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

/**
 * Converte o compact.json do Emojibase na lista usada pelo módulo.
 * Ignora itens sem `group` e o grupo 2 (componentes de tom de pele).
 */
export function parseEmojis(raw, { minCount = MIN_EMOJI_COUNT } = {}) {
  if (!Array.isArray(raw)) throw new Error('Formato inesperado do Emojibase.')

  const known = new Set(GROUPS.map((group) => group.id))
  const items = []

  for (const entry of raw) {
    if (!entry || typeof entry.unicode !== 'string' || !entry.unicode) continue

    const group = Number(entry.group)
    if (!Number.isInteger(group) || group === 2 || !known.has(group)) continue

    const label = String(entry.label ?? '').trim()
    const tags = Array.isArray(entry.tags) ? entry.tags.map((tag) => String(tag)) : []
    const skins = Array.isArray(entry.skins)
      ? entry.skins
        .filter((skin) => typeof skin?.unicode === 'string' && skin.unicode)
        .map((skin) => ({ unicode: skin.unicode, label: String(skin.label ?? '') }))
      : []

    items.push({
      unicode: entry.unicode,
      label,
      group,
      skins,
      search: normalize(`${label} ${tags.join(' ')}`),
    })
  }

  if (items.length < minCount)
    throw new Error('A lista recebida do Emojibase está incompleta.')

  return items
}

/** Itens já convertidos (do cache) → garante os campos e o formato. */
export function normalizeItems(items) {
  if (!Array.isArray(items)) return null
  const out = []
  for (const item of items) {
    if (!item || typeof item.unicode !== 'string' || !item.unicode) continue
    const group = Number(item.group)
    if (!Number.isInteger(group)) continue
    const skins = Array.isArray(item.skins)
      ? item.skins.filter((skin) => typeof skin?.unicode === 'string' && skin.unicode)
      : []
    out.push({
      unicode: item.unicode,
      label: String(item.label ?? '').trim(),
      group,
      skins,
      search: typeof item.search === 'string'
        ? item.search
        : normalize(`${item.label ?? ''} ${(Array.isArray(item.tags) ? item.tags.join(' ') : '')}`),
    })
  }
  return out.length >= MIN_EMOJI_COUNT ? out : null
}

export function buildIndex(items) {
  const byGroup = new Map(GROUPS.map((group) => [group.id, []]))
  const byUnicode = new Map()

  for (const item of items) {
    byGroup.get(item.group)?.push(item)
    byUnicode.set(item.unicode, item)
    for (const skin of item.skins) {
      if (!byUnicode.has(skin.unicode)) byUnicode.set(skin.unicode, item)
    }
  }
  return { byGroup, byUnicode }
}

/** Busca por palavras (todas precisam aparecer), sem acento e sem caixa. */
export function searchEmojis(items, query, limit = MAX_SEARCH_RESULTS) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []

  const results = []
  for (const item of items) {
    if (!words.every((word) => item.search.includes(word))) continue
    results.push({ unicode: item.unicode, item })
    if (results.length >= limit) break
  }
  return results
}

/** Entradas da aba atual: recentes (guardando o tom escolhido) ou um grupo. */
export function categoryEntries(items, index, recent, category) {
  if (category === 'recent') {
    return (Array.isArray(recent) ? recent : [])
      .map((unicode) => {
        const item = index.byUnicode.get(unicode)
        return item ? { unicode, item } : null
      })
      .filter(Boolean)
  }

  const groupItems = index.byGroup.get(Number(category)) ?? []
  return groupItems.map((item) => ({ unicode: item.unicode, item }))
}

export function categoryLabel(id) {
  if (id === 'recent') return 'Recentes'
  return GROUPS.find((group) => String(group.id) === id)?.label ?? null
}

export function relativeAge(seconds) {
  if (seconds === null || seconds === undefined) return null
  if (seconds < 3600) return 'atualizado agora'

  const days = Math.floor(seconds / 86400)
  if (days < 1) return 'atualizado hoje'
  if (days === 1) return 'atualizado ontem'
  if (days < 30) return `atualizado há ${days} dias`

  const months = Math.floor(days / 30)
  return `atualizado há ${months} ${months === 1 ? 'mês' : 'meses'}`
}

export function toneLabel(skin) {
  const label = String(skin?.label ?? '')
  return label.includes(': ') ? label.split(': ').pop() : label
}
