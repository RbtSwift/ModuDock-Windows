/*
 * ModuDock Módulos (Windows) — controles das Configurações.
 * Linhas com rótulo, dica e controle (interruptor, número ou texto) no mesmo
 * estilo para todos os módulos.
 */

import { h } from './dom.js'

export function settingRow({ label, hint = '', control }) {
  return h('div', { class: 'setting-row' },
    h('div', { class: 'setting-text' },
      h('div', { class: 'setting-label', text: label }),
      hint ? h('div', { class: 'setting-hint', text: hint }) : null,
    ),
    h('div', { class: 'setting-control' }, control),
  )
}

export function toggle({ checked, onchange, title = '' }) {
  const input = h('input', { type: 'checkbox', class: 'toggle', title })
  input.checked = Boolean(checked)
  input.addEventListener('change', () => onchange(input.checked))
  return input
}

export function numberInput({ value, min, max, step = 1, onchange, width = '92px', title = '' }) {
  const input = h('input', { type: 'number', class: 'setting-number', title, style: `width: ${width};` })
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.value = String(value)

  const commit = () => {
    let next = Number(input.value)
    if (!Number.isFinite(next)) next = Number(value)
    next = Math.min(max, Math.max(min, Math.round(next)))
    input.value = String(next)
    if (next !== Number(value)) onchange(next)
  }

  input.addEventListener('change', commit)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur()
  })
  return input
}

export function textInput({ value = '', placeholder = '', type = 'text', width = '220px', onchange }) {
  const input = h('input', { type, class: 'setting-text-input', placeholder, style: `width: ${width};` })
  input.value = value
  if (onchange) {
    input.addEventListener('change', () => onchange(input.value))
  }
  return input
}

export function sectionTitle(text) {
  return h('div', { class: 'section-title', text })
}

export function button({ label, onclick, primary = false, icon = false, title = '', className = '' }) {
  return h('button', {
    type: 'button',
    class: `btn${primary ? ' primary' : ''}${icon ? ' icon' : ''}${className ? ` ${className}` : ''}`,
    text: label,
    title,
    onclick,
  })
}
