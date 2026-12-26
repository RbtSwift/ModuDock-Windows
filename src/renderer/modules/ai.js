/*
 * ModuDock Módulos (Windows) — Assistente de IA (mini chat).
 *
 * Conversa com qualquer endpoint compatível com OpenAI: Ollama e LM Studio
 * locais (sem chave), OpenAI, Gemini, OpenRouter, Groq, DeepSeek ou uma URL
 * própria. A resposta chega em SSE e vai sendo escrita no balão enquanto o
 * servidor gera o texto; o mesmo botão que envia vira "Parar". A resposta em
 * Markdown (títulos, listas, código, negrito, itálico e links) é montada em
 * elementos da página, sem innerHTML e sem dependência externa.
 */

import { h, clear } from '../lib/dom.js'
import { settingRow, toggle, textInput, sectionTitle } from '../lib/settingsUi.js'
import {
  AI_PRESETS,
  AiClient,
  describeAiError,
  presetById,
  resolvePresetChange,
} from '../lib/aiProviders.js'
import { parseBlocks, parseInline } from '../lib/aiText.js'

const MODULE_NAME = 'Assistente de IA'

/* Ações de "Usar texto copiado": o que está na área de transferência vai junto. */
const SELECTION_ACTIONS = [
  { kind: 'summarize', label: 'Resumir', prompt: 'Resuma o texto a seguir em poucos tópicos, em pt-BR.' },
  { kind: 'translate', label: 'Traduzir para pt-BR', prompt: 'Traduza o texto a seguir para pt-BR. Se já estiver em português, explique o conteúdo.' },
  { kind: 'explain', label: 'Explicar', prompt: 'Explique o texto a seguir em linguagem simples, em pt-BR.' },
  { kind: 'paste', label: 'Colar no campo', prompt: null },
]

const MAX_HISTORY = 12
const STREAM_PAINT_MS = 50

/* ------------------------------------------------------- texto formatado */

function inlineNodes(text) {
  const nodes = []
  for (const token of parseInline(text)) {
    if (token.type === 'code') nodes.push(h('code', { class: 'md-inline', text: token.text }))
    else if (token.type === 'bold') nodes.push(h('strong', {}, inlineNodes(token.text)))
    else if (token.type === 'italic') nodes.push(h('em', {}, inlineNodes(token.text)))
    else if (token.type === 'link') nodes.push(h('span', { class: 'md-link', text: `${token.text} (${token.url})` }))
    else nodes.push(document.createTextNode(token.text))
  }
  return nodes
}

function renderMarkdown(container, text) {
  for (const block of parseBlocks(text)) {
    if (block.kind === 'code') {
      container.append(h('pre', { class: 'md-code', text: block.text }))
    } else if (block.kind === 'heading') {
      container.append(h('div', { class: `md-h md-h${block.level}` }, ...inlineNodes(block.text)))
    } else if (block.kind === 'quote') {
      container.append(h('blockquote', { class: 'md-quote' }, ...inlineNodes(block.text)))
    } else if (block.kind === 'list') {
      container.append(h('div', { class: 'md-list' },
        h('span', { class: 'md-marker', text: block.marker }),
        h('span', {}, ...inlineNodes(block.text)),
      ))
    } else {
      container.append(h('p', { class: 'md-p' }, ...inlineNodes(block.text)))
    }
  }
}

export class AiModule {
  static id = 'ai'
  static label = 'Assistente de IA'
  static icon = '✨'
  static description = 'Mini chat com qualquer API compatível com OpenAI: Ollama e LM Studio locais, OpenAI, Gemini, OpenRouter, Groq e DeepSeek.'

  constructor(ctx) {
    this.ctx = ctx
    this.cfg = ctx.getConfig()
    this.messages = []
    this.busy = false
    this.nextMessageId = 1
    this.streamTarget = null
    this.paintTimer = 0
    this.destroyed = true
  }

  /* --------------------------------------------------------------- ciclo */

  mount(container) {
    this.destroyed = false
    this.busy = false
    this.messages = []
    this.nextMessageId = 1
    this.streamTarget = null
    this.paintTimer = 0

    this.statusEl = h('p', { class: 'status' })
    this.modelSelect = h('select', {
      class: 'chat-model',
      title: 'Modelo',
      onchange: (event) => {
        if (event.target.value) this.ctx.updateConfig({ model: event.target.value })
      },
    })
    this.messagesEl = h('div', { class: 'chat-messages' })
    this.inputEl = h('textarea', {
      class: 'chat-input',
      rows: 3,
      placeholder: 'Pergunte algo…',
      'aria-label': 'Mensagem',
      onkeydown: (event) => this.onInputKey(event),
    })
    this.sendButton = h('button', {
      type: 'button',
      class: 'btn primary',
      text: 'Enviar',
      onclick: () => this.toggleSend(),
    })
    this.hintEl = h('p', { class: 'note' })

    const selectionRow = h('div', { class: 'chat-selection' },
      h('span', { class: 'label', text: 'Usar texto copiado:' }),
      ...SELECTION_ACTIONS.map((action) => h('button', {
        type: 'button',
        class: 'btn',
        text: action.label,
        onclick: () => this.useSelection(action),
      })),
    )

    this.section = h('section', { class: 'view chat-view', dataset: { view: AiModule.id } },
      h('header', { class: 'view-head' },
        h('div', {},
          h('h1', { text: MODULE_NAME }),
          this.statusEl,
        ),
        h('div', { class: 'view-actions' },
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Limpar conversa',
            onclick: () => this.clearConversation(),
          }),
        ),
      ),
      h('div', { class: 'card chat-card' },
        h('div', { class: 'chat-toolbar' },
          h('label', { text: 'Modelo' }),
          this.modelSelect,
          h('button', {
            type: 'button',
            class: 'btn',
            text: 'Buscar modelos',
            onclick: () => this.discoverModels(),
          }),
        ),
        this.messagesEl,
        selectionRow,
        h('div', { class: 'chat-composer' }, this.inputEl, this.sendButton),
        this.hintEl,
      ),
    )

    container.append(this.section)
    this.syncHint()
    this.renderToolbar()
    this.renderMessages()
  }

  unmount() {
    this.destroyed = true
    if (this.busy) {
      this.busy = false
      this.ctx.api.cancelStream().catch(() => {})
    }
    if (this.paintTimer) {
      clearTimeout(this.paintTimer)
      this.paintTimer = 0
    }
    this.streamTarget = null
    this.section?.remove()
    this.section = null
    this.messagesEl = null
    this.sendButton = null
  }

  onShow() {
    this.renderToolbar()
  }

  onConfigChange(cfg) {
    const previous = this.cfg
    this.cfg = cfg
    if (this.destroyed) return

    const selectorChanged =
      previous.preset !== cfg.preset ||
      previous.baseUrl !== cfg.baseUrl ||
      previous.apiKey !== cfg.apiKey ||
      previous.model !== cfg.model ||
      JSON.stringify(previous.models ?? []) !== JSON.stringify(cfg.models ?? [])

    if (selectorChanged) this.renderToolbar()
    if (previous.sendOnEnter !== cfg.sendOnEnter) this.syncHint()
  }

  /* ------------------------------------------------------ preset / modelo */

  preset() {
    return presetById(this.cfg.preset)
  }

  baseUrl() {
    return String(this.cfg.baseUrl ?? '').trim() || this.preset().baseUrl
  }

  apiKey() {
    return String(this.cfg.apiKey ?? '')
  }

  model() {
    return String(this.cfg.model ?? '').trim()
  }

  knownModels() {
    const models = (Array.isArray(this.cfg.models) ? this.cfg.models : [])
      .filter((model) => typeof model === 'string' && model.trim())
    const current = this.model()
    if (current && !models.includes(current)) models.unshift(current)
    return models
  }

  syncHint() {
    if (!this.inputEl) return
    const sendOnEnter = this.cfg.sendOnEnter !== false
    this.inputEl.placeholder = sendOnEnter
      ? 'Pergunte algo… (Enter envia; Shift+Enter quebra linha)'
      : 'Pergunte algo… (Ctrl+Enter envia)'
    this.hintEl.textContent = sendOnEnter
      ? 'Enter envia · Shift+Enter quebra linha.'
      : 'Enter quebra linha · Ctrl+Enter envia (ou clique em Enviar).'
  }

  renderToolbar() {
    if (!this.modelSelect) return

    const preset = this.preset()
    const model = this.model()
    this.statusEl.textContent = `${preset.label} · ${model || 'escolha um modelo'}`

    clear(this.modelSelect)
    const models = this.knownModels()
    if (models.length === 0) {
      this.modelSelect.append(h('option', {
        value: '',
        text: 'Nenhum modelo conhecido — use "Buscar modelos"',
      }))
      this.modelSelect.value = ''
      return
    }

    for (const id of models) this.modelSelect.append(h('option', { value: id, text: id }))
    this.modelSelect.value = models.includes(model) ? model : models[0]
  }

  async discoverModels() {
    this.ctx.toast('Buscando modelos no endpoint…')
    const client = new AiClient({
      streamFetch: (options, onChunk) => this.ctx.api.streamFetch(options, onChunk),
    })

    try {
      const models = await client.listModels({
        baseUrl: this.baseUrl(),
        apiKey: this.apiKey(),
        extraHeaders: this.cfg.extraHeaders ?? '',
      })
      if (this.destroyed) return

      const patch = { models }
      if (!this.model() && models.length > 0) patch.model = models[0]
      await this.ctx.updateConfig(patch)

      if (models.length === 0) {
        this.ctx.toast('O endpoint respondeu, mas não listou modelos. Digite o ID nas configurações.')
        return
      }
      this.ctx.toast(`${models.length} modelo(s) encontrados: ${models.slice(0, 4).join(', ')}${models.length > 4 ? '…' : ''}`)
    } catch (error) {
      this.ctx.toast(
        describeAiError(error, { preset: this.preset(), baseUrl: this.baseUrl() }),
        'error',
      )
    }
  }

  /* ---------------------------------------------------------------- chat */

  onInputKey(event) {
    if (event.key !== 'Enter') return
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      this.toggleSend()
      return
    }
    if (this.cfg.sendOnEnter === false) return
    if (event.shiftKey) return
    event.preventDefault()
    this.toggleSend()
  }

  toggleSend() {
    if (this.busy) {
      this.stop()
      return
    }
    this.send(this.inputEl?.value ?? '')
  }

  stop() {
    this.ctx.api.cancelStream().catch(() => {})
  }

  clearConversation() {
    if (this.busy) this.stop()
    this.messages = []
    this.streamTarget = null
    this.renderMessages()
  }

  buildMessages(replyId) {
    const messages = []
    const systemPrompt = String(this.cfg.systemPrompt ?? '').trim()
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })

    const history = this.messages
      .filter((message) => message.id !== replyId && message.content && !message.error)
      .slice(-MAX_HISTORY)

    for (const message of history)
      messages.push({ role: message.role, content: message.content })

    return messages
  }

  setBusy(busy) {
    this.busy = busy
    if (!this.sendButton) return
    this.sendButton.textContent = busy ? 'Parar' : 'Enviar'
  }

  paintStreaming(reply) {
    if (this.destroyed) return
    this.streamTarget = reply
    if (this.paintTimer) return

    this.paintTimer = setTimeout(() => {
      this.paintTimer = 0
      const target = this.streamTarget
      if (!target || this.destroyed || !this.messagesEl) return
      const node = this.messagesEl.querySelector(`[data-msg-id="${target.id}"] .md-stream`)
      if (node) node.textContent = `${target.content}▍`
      this.scrollToEnd()
    }, STREAM_PAINT_MS)
  }

  async send(text) {
    const content = String(text ?? '').trim()
    if (!content || this.busy || this.destroyed) return

    if (this.inputEl) this.inputEl.value = ''

    const userMessage = { id: this.nextMessageId++, role: 'user', content }
    const reply = { id: this.nextMessageId++, role: 'assistant', content: '', streaming: true }
    this.messages.push(userMessage, reply)

    this.renderMessages()
    this.setBusy(true)

    const client = new AiClient({
      streamFetch: (options, onChunk) => this.ctx.api.streamFetch(options, onChunk),
    })

    try {
      const answer = await client.streamChat({
        baseUrl: this.baseUrl(),
        apiKey: this.apiKey(),
        extraHeaders: this.cfg.extraHeaders ?? '',
        model: this.model(),
        messages: this.buildMessages(reply.id),
        temperature: 0.7,
        stream: this.cfg.stream !== false,
        onToken: (token) => {
          reply.content += token
          this.paintStreaming(reply)
        },
      })

      if (!reply.content && answer) reply.content = answer
      if (!reply.content.trim()) reply.error = 'O provedor não devolveu texto.'
    } catch (error) {
      if (error?.cancelled || error?.kind === 'cancelled') reply.stopped = true
      else reply.error = describeAiError(error, { preset: this.preset(), baseUrl: this.baseUrl() })
    } finally {
      reply.streaming = false
      if (this.paintTimer) {
        clearTimeout(this.paintTimer)
        this.paintTimer = 0
      }
      this.streamTarget = null
      this.setBusy(false)
      if (!this.destroyed) this.renderMessages()
    }
  }

  scrollToEnd() {
    if (!this.messagesEl) return
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight
  }

  renderMessages() {
    if (!this.messagesEl) return

    clear(this.messagesEl)

    if (this.messages.length === 0) {
      this.messagesEl.append(h('div', { class: 'chat-empty' },
        h('div', { text: 'Pergunte algo ou use "Usar texto copiado" para resumir, traduzir ou explicar o que está na área de transferência.' }),
        h('div', { text: `${this.preset().label} · ${this.model() || 'escolha um modelo'}` }),
      ))
      return
    }

    for (const message of this.messages) this.messagesEl.append(this.bubble(message))
    this.scrollToEnd()
  }

  bubble(message) {
    const bubble = h('div', { class: `chat-bubble ${message.role}` })

    if (message.streaming) {
      bubble.append(h('div', { class: 'md-stream', text: message.content || '…' }))
    } else if (message.role === 'assistant' && message.content) {
      const content = h('div', { class: 'md' })
      renderMarkdown(content, message.content)
      bubble.append(content)
    } else if (message.content) {
      bubble.append(h('div', { class: 'chat-text', text: message.content }))
    }

    if (message.error) bubble.append(h('div', { class: 'chat-error', text: `⚠️ ${message.error}` }))
    if (message.stopped) bubble.append(h('div', { class: 'chat-stopped', text: 'Geração interrompida.' }))

    if (message.role === 'assistant' && message.content && !message.streaming) {
      bubble.append(h('div', { class: 'chat-actions' },
        h('button', {
          type: 'button',
          class: 'btn',
          text: 'Copiar',
          onclick: () => this.copyAnswer(message.content),
        }),
      ))
    }

    return h('div', { class: `chat-row ${message.role}`, dataset: { msgId: String(message.id) } }, bubble)
  }

  /* --------------------------------------------------- texto copiado */

  async useSelection(action) {
    const text = String((await this.ctx.api.readClipboard().catch(() => '')) ?? '').trim()
    if (!text) {
      this.ctx.toast('Nada copiado na área de transferência.', 'error')
      return
    }

    if (!action.prompt) {
      if (this.inputEl) {
        this.inputEl.value = text
        this.inputEl.focus()
      }
      return
    }

    this.send(`${action.prompt}\n\n${text}`)
  }

  async copyAnswer(content) {
    await this.ctx.api.writeClipboard(content)
    this.ctx.toast('Resposta copiada.')
  }

  /* -------------------------------------------------------- configurações */

  static renderSettings(container, ctx) {
    const cfg = ctx.getConfig()
    const preset = presetById(cfg.preset)

    container.append(sectionTitle('Provedor'))

    const presetSelect = h('select', {
      class: 'setting-text-input',
      style: 'width: 320px;',
      title: 'Provedor',
      onchange: (event) => {
        const next = presetById(event.target.value)
        const change = resolvePresetChange(cfg.preset, event.target.value, cfg.model)
        const patch = { preset: next.id }
        if (change.baseUrl !== null) patch.baseUrl = change.baseUrl
        if (change.model !== null) patch.model = change.model
        ctx.updateConfig(patch)
      },
    })
    for (const item of AI_PRESETS) presetSelect.append(h('option', { value: item.id, text: item.label }))
    presetSelect.value = preset.id

    container.append(settingRow({
      label: 'Preset',
      hint: 'O preset só escolhe a URL base; chave e modelo continuam editáveis.',
      control: presetSelect,
    }))
    container.append(settingRow({
      label: 'URL base',
      hint: 'Em geral termina em /v1; o app acrescenta /chat/completions e /models.',
      control: textInput({
        value: cfg.baseUrl ?? '',
        placeholder: preset.baseUrl || 'https://…/v1',
        width: '320px',
        onchange: (value) => ctx.updateConfig({ baseUrl: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Chave da API',
      hint: 'Vazia = nenhum cabeçalho Authorization (para Ollama e LM Studio locais).',
      control: textInput({
        value: cfg.apiKey ?? '',
        type: 'password',
        placeholder: 'Opcional',
        width: '280px',
        onchange: (value) => ctx.updateConfig({ apiKey: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Modelo',
      hint: 'ID livre (ex.: llama3.2, gpt-4o-mini, openai/gpt-4o-mini). Use "Buscar modelos" na página.',
      control: textInput({
        value: cfg.model ?? '',
        placeholder: 'llama3.2',
        width: '260px',
        onchange: (value) => ctx.updateConfig({ model: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Cabeçalhos extras (JSON)',
      hint: 'Opcional, para APIs que exigem cabeçalhos próprios. Ex.: {"HTTP-Referer": "https://site"}.',
      control: textInput({
        value: cfg.extraHeaders ?? '',
        placeholder: '{"HTTP-Referer": "https://site"}',
        width: '320px',
        onchange: (value) => ctx.updateConfig({ extraHeaders: value.trim() }),
      }),
    }))

    container.append(sectionTitle('Conversa'))
    container.append(settingRow({
      label: 'Prompt de sistema',
      hint: 'Instrução fixa enviada antes da conversa. Vazio = nenhuma.',
      control: textInput({
        value: cfg.systemPrompt ?? '',
        placeholder: 'Responda sempre em pt-BR de forma objetiva.',
        width: '320px',
        onchange: (value) => ctx.updateConfig({ systemPrompt: value.trim() }),
      }),
    }))
    container.append(settingRow({
      label: 'Resposta em streaming',
      hint: 'Pede a resposta em SSE (stream: true) e escreve palavra por palavra.',
      control: toggle({
        checked: cfg.stream !== false,
        onchange: (value) => ctx.updateConfig({ stream: value }),
      }),
    }))
    container.append(settingRow({
      label: 'Enter envia a mensagem',
      hint: 'Desligado, Enter quebra linha e Ctrl+Enter (ou o botão) envia.',
      control: toggle({
        checked: cfg.sendOnEnter !== false,
        onchange: (value) => ctx.updateConfig({ sendOnEnter: value }),
      }),
    }))

    container.append(h('p', {
      class: 'note',
      text: `${preset.hint} Qualquer endpoint compatível com OpenAI atende; o mesmo código vale para nuvem e para LLM local.`,
    }))
  }
}
