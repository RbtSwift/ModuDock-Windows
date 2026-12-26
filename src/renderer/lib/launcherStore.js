/*
 * ModuDock Módulos (Windows) — Lançador de comandos: favoritos.
 *
 * Cada favorito mora na configuração como uma linha `Nome | comando | 1`
 * (o 1 no fim abre o comando numa janela de terminal). Aqui ficam as funções
 * puras de leitura, gravação e filtro; a execução fica no processo principal.
 */

export const COMMAND_SEPARATOR = '|'

export const DEFAULT_COMMANDS = [
  'Pasta pessoal|explorer "%USERPROFILE%"|0',
  'Calculadora|calc|0',
]

/** "Nome | comando | 1" → objeto; o nome não pode ter "|". */
export function parseEntry(line) {
  const text = String(line ?? '').trim()
  if (!text) return null

  const first = text.indexOf(COMMAND_SEPARATOR)
  if (first < 0) return { name: text, command: text, terminal: false }

  const last = text.lastIndexOf(COMMAND_SEPARATOR)
  const name = text.slice(0, first).trim()
  const hasFlag = last > first && /^[01]$/.test(text.slice(last + 1).trim())
  const command = text
    .slice(first + 1, hasFlag ? last : undefined)
    .trim()

  if (!name || !command) return null
  return { name, command, terminal: hasFlag && text.slice(last + 1).trim() === '1' }
}

export function serializeEntry(entry) {
  const name = String(entry?.name ?? '').replaceAll(COMMAND_SEPARATOR, '/').trim()
  const command = String(entry?.command ?? '').trim()
  return `${name}${COMMAND_SEPARATOR}${command}${COMMAND_SEPARATOR}${entry?.terminal ? 1 : 0}`
}

export function parseFavorites(list) {
  return (Array.isArray(list) ? list : []).map(parseEntry).filter((entry) => Boolean(entry))
}

/** Filtra por nome ou comando (sem diferenciar maiúsculas) e corta no limite. */
export function filterCommands(entries, query = '', limit = 12) {
  const needle = String(query ?? '').trim().toLowerCase()
  const list = Array.isArray(entries) ? entries : []
  const matches = needle
    ? list.filter(
      (entry) =>
        entry.name.toLowerCase().includes(needle) ||
        entry.command.toLowerCase().includes(needle),
    )
    : list
  const max = Math.max(3, Number(limit) || 12)
  return matches.slice(0, max)
}
