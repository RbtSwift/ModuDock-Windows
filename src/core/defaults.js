/*
 * ModuDock Módulos (Windows) — configuração padrão.
 *
 * Tudo fica num único JSON em %APPDATA%/ModuDock Módulos/modudock.json (o
 * caminho real vem de app.getPath('userData') em cada sistema). Os módulos
 * novos entram aqui com `enabled: true` para aparecerem de cara; o usuário
 * desliga o que não quiser em Configurações.
 */

export const DEFAULT_CONFIG = {
  version: 1,
  window: {
    closeToTray: true,
  },
  modules: {
    freegames: {
      enabled: true,
      showEpic: true,
      showPrime: true,
      showGog: true,
      showSteam: true,
      showMobile: true,
      showOther: false,
      showCount: true,
      notify: true,
      refreshMinutes: 180,
    },
    rss: {
      enabled: true,
      feeds: [],
      refreshMinutes: 20,
      maxItems: 40,
      freeapiKey: '',
    },
    pomodoro: {
      enabled: true,
      focus: 25,
      shortBreak: 5,
      longBreak: 15,
      playSound: true,
      cycles: 0,
      cyclesDate: '',
    },
    weather: {
      enabled: true,
      provider: 'openmeteo',
      apiKey: '',
      city: 'Itapevi, BR',
      useCoords: false,
      lat: -23.5489,
      lon: -46.9333,
      unit: 'metric',
      refreshMinutes: 15,
    },
    finance: {
      enabled: true,
      assets: ['USD-BRL', 'EUR-BRL', 'BTC-USD'],
      coingeckoKey: '',
      refreshMinutes: 5,
    },
    live: {
      enabled: true,
      twitchClientId: '',
      twitchClientSecret: '',
      twitchToken: '',
      youtubeKey: '',
      channels: [],
      notify: true,
      refreshMinutes: 3,
      hideReruns: false,
      notifyGameChange: false,
    },
    ai: {
      enabled: true,
      preset: 'ollama',
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'llama3.2',
      models: [],
      systemPrompt: 'Responda sempre em pt-BR de forma objetiva.',
      extraHeaders: '',
      stream: true,
      sendOnEnter: true,
    },
    qr: {
      enabled: true,
      service: 'isgd',
      apiKey: '',
    },
    launcher: {
      enabled: true,
      commands: [
        'Pasta pessoal|explorer "%USERPROFILE%"|0',
        'Calculadora|calc|0',
      ],
      maxItems: 12,
    },
    clipboard: {
      enabled: true,
      historyLimit: 30,
      captureImages: true,
    },
    emoji: {
      enabled: true,
      recent: [],
    },
    colorpicker: {
      enabled: true,
      format: 'hex',
      copyAuto: true,
      history: [],
    },
    music: {
      enabled: true,
      intervalSeconds: 2,
      showBadge: true,
      showLyrics: false,
    },
    taskmanager: {
      enabled: true,
      intervalSeconds: 2,
      processCount: 10,
      showBadge: true,
    },
    netmon: {
      enabled: true,
      intervalSeconds: 2,
      unit: 'bits',
      showBadge: true,
    },
  },
}
