# ModuDock Módulos para Windows

Os **Módulos Extras do ModuDock** em um app próprio para Windows 10/11, sem o
Connect e sem a barra/menu do Zorin. A janela tem uma barra lateral com os
módulos ligados (com contador), a área do módulo aberto e a tela de
Configurações; o ícone na bandeja mantém o app rodando em segundo plano.

O código nasceu do [ModuDock](https://github.com/RbtSwift/ModuDock): os parsers
e clientes puros foram reaproveitados, e a interface (que no Linux é GNOME
Shell/GTK) foi reescrita em HTML/CSS/JS para o Electron.

## Rodar

Precisa de Node.js 20 ou mais novo.

```bash
npm install
npm start
```

No Windows, `npm start` abre o app direto.

### Instalador (Windows 10/11, x64)

```bash
npm run dist
```

O electron-builder gera o instalador NSIS em
`dist/ModuDock-Modulos-Setup-0.1.0.exe` (instalação por usuário, com escolha da
pasta, atalhos na área de trabalho e no menu Iniciar, nome "ModuDock Módulos").
O executável não é assinado, então o SmartScreen pode pedir "Mais informações →
Executar assim mesmo". Para só gerar a pasta portátil (sem instalador), use
`npm run pack`.

## Testes

```bash
npm test
```

Testes puros em Node (`node --test`): fontes e fusão dos Jogos Grátis, parser
RSS/Atom/RDF/OPML (incluindo SHA-1 e charset), cache e mesclagem do Leitor RSS,
configuração em JSON, atalhos do freeapi.so, formatação de tempo, códigos de
clima e rótulo do lugar, pares e linhas de cotações, links de canal e
formatos dos Alertas de Live, presets/SSE/erros do Assistente de IA, blocos
Markdown, codificador de QR (padrões fixos), encurtadores e favoritos do
Lançador de Comandos, histórico da área de transferência (mesclagem, limite e
fixados, busca), catálogo de emojis (conversão do Emojibase, busca sem acento,
recentes e tons de pele), conta-gotas/régua (cores em hex/RGB/HSL e medida),
letra sincronizada (LRC, linha ativa e consulta ao lrclib), notas de qualidade
da conexão, histórico e relatório TXT de velocidade, formatos de taxa e
memória, e os parsers de /proc e dos contadores de rede (CPU, memória,
processos, tráfego e adaptadores do Windows).

## Módulos

Todos os 15 módulos (lotes 1 a 5), sem o Connect:

| Módulo | O que faz |
| --- | --- |
| 🎮 **Jogos Grátis** | Epic Games (site oficial) + freetokeep.gg: "Grátis agora" e "Em breve", capa, loja, plataforma, valor e prazo; clique abre a oferta; contador na barra lateral; notificação de jogo novo uma vez; filtros por loja/plataforma; intervalo de 30–720 min. |
| 📰 **Leitor RSS** | RSS 2.0, RSS 1.0 (RDF), Atom e FeedBurner; cache em disco com lidos e favoritos; busca e filtros (pastas e feeds); assinaturas, OPML pela área de transferência e atalhos `r/subreddit`, `tiktok:@usuario`, `youtube:@canal` com a chave opcional do freeapi.so. |
| 🍅 **Pomodoro** | Foco, pausa curta, pausa longa e cronômetro livre; tempo na barra lateral enquanto roda; ciclos do dia (zeram ao mudar o dia); som do sistema e notificação ao terminar. |
| ⛅ **Previsão do Tempo** | Temperatura atual (também na barra lateral), lugar pelo Nominatim, condição, sensação, umidade, vento e pressão, e previsão de 5 dias. Open-Meteo sem chave; OpenWeatherMap e WeatherAPI.com com chave; intervalo de 5–240 min. |
| 📈 **Finanças** | Ticker e tabela de cotações: moedas pela AwesomeAPI (sem chave) e cripto pelo CoinGecko (chave Demo opcional), com valor, variação do dia e mínima–máxima; pares configuráveis; intervalo de 1–120 min. |
| 🔴 **Alertas de Live** | Twitch (Client ID + Secret, token renovado sozinho), YouTube (API Key; feed público para achar a live) e Kick (sem chave). Link do canal colado ou `twitch:nome`; ao vivo com avatar, jogo, audiência, tempo no ar e título; offline; contador na barra lateral; notificação de entrada ao vivo e de troca de jogo; intervalo de 1–60 min. |
| ✨ **Assistente de IA** | Mini chat com qualquer API compatível com OpenAI: Ollama e LM Studio locais (sem chave), OpenAI, Gemini, OpenRouter, Groq, DeepSeek ou URL própria. Resposta em streaming (SSE) escrita no balão, botão Parar, Markdown simples, copiar resposta, "Buscar modelos" e ações Resumir/Traduzir/Explicar/Colar sobre o texto copiado. |
| 🔗 **Encurtador e QR** | Encurta com is.gd/TinyURL (sem chave) ou Bitly/Dub.co (chave opcional) e desenha o QR Code no próprio app (sem serviço externo), mesmo quando o encurtador falha; copia o link curto. |
| 💻 **Lançador de Comandos** | Favoritos `Nome | comando | 1` com busca, execução por clique/Enter, edição e remoção; roda pelo cmd.exe no Windows, em segundo plano ou numa janela de terminal; nada roda sem clique. |
| 📋 **Histórico da Área de Transferência** | Verifica a área de transferência a cada segundo e guarda textos, links e imagens (até 8 MB) com busca, fixar, copiar de volta, remover e "Limpar não fixados"; contador na barra lateral; limite de 5–200 itens; histórico em cache no disco. |
| 😀 **Seletor de Emojis** | Catálogo em pt-BR do Emojibase em cache por 7 dias (com lista de emergência offline), busca sem acento, abas por categoria, recentes (24), tons de pele com botão direito ou segurando o botão, e clique copia. |
| 🎨 **Conta-gotas e Régua** | Captura a tela principal e abre um overlay: lupa no conta-gotas mostra o pixel e a cor (hex/RGB/HSL, cópia automática); a régua mede largura × altura e distância em pixels com clique-arraste; cores recentes (12); Esc ou botão direito fecha. |
| 🎵 **Player de Música** | Mostra o que está tocando pelo SMTC do Windows (no Linux, playerctl): capa, título, artista, álbum, player, barra de progresso clicável (busca posição), Anterior/Tocar-Pausar/Próxima, indicador ▶ na barra lateral e letra sincronizada do lrclib.net (opcional). |
| 📊 **Gerenciador de Tarefas** | CPU, memória e swap no resumo, e os processos que mais consomem com busca, ordenação (CPU, Memória, Nome) e botão Encerrar; CPU na barra lateral; intervalo de 1–10 s e 3–30 processos. No Windows usa Get-Process/Win32; no Linux, /proc. |
| 🌐 **Rede e Velocidade** | Tráfego ao vivo (download/upload da interface, total da sessão, taxa na barra lateral), teste de velocidade no speed.cloudflare.com (ping ocioso, sob carga, jitter, download e upload, sem chave), quatro notas de qualidade, histórico com detalhes/excluir, relatório TXT em Downloads e limpeza com confirmação. |

O PDF do histórico de velocidade ficou de fora (no Linux era Cairo/Pango); o
relatório em TXT traz resumo, médias, tabela e dados usados.

## Configuração e cache

- Configuração: `%APPDATA%\ModuDock Módulos\modudock.json` (JSON, gravação
  atômica). Cada módulo tem `enabled` e as próprias chaves; a tela
  Configurações escreve nele.
- Cache: `%APPDATA%\ModuDock Módulos\cache\` — `freegames/seen.json` (jogos já
  vistos), `rss/state.json` (manchetes, lidos e favoritos),
  `clipboard/state.json` (histórico da área de transferência),
  `emojis/pt.json` (catálogo do Emojibase) e `net/history.json` (testes de
  velocidade). Os relatórios TXT vão para a pasta Downloads.
- Rede: todo pedido HTTP sai do processo principal (`src/core/http.js`) com
  cache em memória por TTL; imagens voltam como data URL. O renderer fica
  isolado (sem Node, sem CORS).
- Fechar a janela esconde para a bandeja; "Sair" no menu da bandeja encerra. O
  comportamento se ajusta em Configurações → Aplicativo.

## Estrutura

```
src/
  main.js          janela, bandeja, IPC, notificações, links, streaming, comandos
  preload.cjs      ponte segura window.modudock
  core/            defaults.js, store.js (JSON), http.js (rede/cache),
                   systemStats.js (tarefas), netLive.js (tráfego),
                   speedTest.js (teste), media.js (SMTC/playerctl)
  renderer/
    index.html     barra lateral + área de views
    styles.css     tema escuro
    app.js         navegação, configurações, badges
    modules/       freeGames.js, rss.js, pomodoro.js, weather.js,
                   finance.js, live.js, ai.js, qr.js, launcher.js,
                   clipboard.js, emoji.js, colorpicker.js,
                   music.js, taskmanager.js, netmon.js
    lib/           freeGamesSources.js, rssXml.js, rssParsers.js,
                   rssStore.js, freeApi.js, weatherSources.js,
                   financeSources.js, liveSources.js, aiProviders.js,
                   aiText.js, qrEncoder.js, shortener.js, launcherStore.js,
                   clipboardModel.js, emojiCatalog.js, colorTools.js,
                   musicLyrics.js, netQuality.js, netHistory.js, netFormat.js,
                   http.js, sha1.js, dom.js, format.js, settingsUi.js
tests/             testes em Node
assets/            icon.png, icon.ico, tray.png
```

## Verificação visual sem tela

Com um display virtual (no Linux, por exemplo `cage` com backend headless):

```bash
MODUDOCK_SMOKE_SHOT=/tmp/modudock.png MODUDOCK_SMOKE_VIEW=freegames npm start
```

O app espera a janela carregar, opcionalmente troca para a view indicada, grava
uma captura em PNG e sai. Sem `MODUDOCK_SMOKE_VIEW`, captura a primeira view.
