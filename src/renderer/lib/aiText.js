/*
 * ModuDock Módulos (Windows) — texto do Assistente de IA.
 *
 * A resposta vem em Markdown. Em vez de um renderizador completo (e de uma
 * dependência a mais), o texto é dividido em blocos simples — título, lista,
 * citação, código e parágrafo — e as marcas inline (`code`, **negrito**,
 * *itálico*, [texto](url)) viram tokens que a página monta como elementos.
 */

/** Divide o Markdown em blocos: título, lista, citação, código, texto. */
export function parseBlocks(text) {
  const blocks = []
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  let paragraph = []
  let code = null

  const flush = () => {
    if (!paragraph.length) return
    blocks.push({ kind: 'paragraph', text: paragraph.join('\n') })
    paragraph = []
  }

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (code !== null) {
        blocks.push({ kind: 'code', text: code.join('\n') })
        code = null
      } else {
        flush()
        code = []
      }
      continue
    }

    if (code !== null) {
      code.push(line)
      continue
    }

    if (!line.trim()) {
      flush()
      continue
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/)
    if (heading) {
      flush()
      blocks.push({ kind: 'heading', level: heading[1].length, text: heading[2].trim() })
      continue
    }

    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) {
      flush()
      blocks.push({ kind: 'quote', text: quote[1] })
      continue
    }

    const bullet = line.match(/^\s*[-*+]\s+(.*)$/)
    if (bullet) {
      flush()
      blocks.push({ kind: 'list', marker: '•', text: bullet[1] })
      continue
    }

    const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/)
    if (ordered) {
      flush()
      blocks.push({ kind: 'list', marker: `${ordered[1]}.`, text: ordered[2] })
      continue
    }

    paragraph.push(line)
  }

  if (code !== null) blocks.push({ kind: 'code', text: code.join('\n') })
  flush()
  return blocks
}

/**
 * Marcas inline: `código`, **negrito**, *itálico* (no começo ou depois de
 * espaço/parêntese) e [texto](url). Devolve tokens em ordem.
 */
export function parseInline(text) {
  const value = String(text ?? '')
  const tokens = []
  let buffer = ''

  const flush = () => {
    if (buffer) {
      tokens.push({ type: 'text', text: buffer })
      buffer = ''
    }
  }

  let index = 0
  while (index < value.length) {
    const char = value[index]

    if (char === '`') {
      const end = value.indexOf('`', index + 1)
      const inner = end > index + 1 ? value.slice(index + 1, end) : ''
      if (end > index + 1 && !inner.includes('\n')) {
        flush()
        tokens.push({ type: 'code', text: inner })
        index = end + 1
        continue
      }
    }

    if (char === '*' && value[index + 1] === '*') {
      const end = value.indexOf('**', index + 2)
      const inner = end > index + 2 ? value.slice(index + 2, end) : ''
      if (end > index + 2 && !inner.includes('\n')) {
        flush()
        tokens.push({ type: 'bold', text: inner })
        index = end + 2
        continue
      }
    }

    if (char === '*' && (index === 0 || /[\s(]/.test(value[index - 1]))) {
      const end = value.indexOf('*', index + 1)
      const inner = end > index + 1 ? value.slice(index + 1, end) : ''
      if (end > index + 1 && !inner.includes('\n')) {
        flush()
        tokens.push({ type: 'italic', text: inner })
        index = end + 1
        continue
      }
    }

    if (char === '[') {
      const close = value.indexOf(']', index + 1)
      if (close > index + 1 && value[close + 1] === '(') {
        const urlEnd = value.indexOf(')', close + 2)
        const url = urlEnd > close + 2 ? value.slice(close + 2, urlEnd) : ''
        if (url && !/\s/.test(url)) {
          flush()
          tokens.push({ type: 'link', text: value.slice(index + 1, close), url })
          index = urlEnd + 1
          continue
        }
      }
    }

    buffer += char
    index++
  }

  flush()
  return tokens
}
