# Orbit Space — guia para agentes

Cliente desktop Electron (CommonJS) que agrupa webapps (WhatsApp, Gmail, etc.) com perfil isolado por serviço. UI e textos do produto em **pt-BR**.

## Comandos

```bash
npm ci
npm run dev          # electron . --enable-logging
npm run lint
npm run format
npm run dist         # .deb + pacote Arch em dist/
npm run dist:deb
npm run dist:arch
```

Não há suite de testes automatizada ainda. Validar mudanças de UI/comportamento com `npm run dev`.

## Layout do código

```
src/main/          processo main (IPC, config, sessions, menus nativos, tray)
  index.js         janela, IPC, split, context menu, badges, links externos, atalhos, zoom,
                   DND, links→serviço, memória, export/import
  store.js         load/save ~/.config/orbit-space/config.json
  sessions.js      partitions persist:orbit-<profileId>, permissões, proxy, guest preload,
                   will-download
  presets.js       presets (teamId / customUrl)
  tray.js          bandeja do sistema (+ submenu Não perturbe)
  shortcuts.js     before-input-event → ação
  silence.js       DND global + horário de trabalho por serviço
  downloads.js     downloads (diálogo "salvar como" ou direto em ~/Downloads), progresso
                   para a barra do renderer
  notifications.js notificações do SO dos serviços (clique → foca serviço)
  autostart.js     abrir ao iniciar (XDG autostart no Linux, --hidden)
  icons.js         busca/fetch de ícones
src/recipes/       badge DOM por preset
src/preload/
  index.js         bridge window.orbit (contextBridge)
  webview-guest.js preload: notificações, badge recipe, mídia
src/renderer/
  app.js           UI: lista, webviews, split, badges, atalhos, modais
  index.html / styles.css
```

Config do usuário: `~/.config/orbit-space/config.json` (`services`, `activeServiceId`, `settings`, `split`).

## Arquitetura em uma frase

Main é fonte de verdade da config → `broadcast()` (`config:updated`) → renderer `applyState()` sincroniza lista + webviews. Não inventar estado paralelo no renderer que sobreviva a um broadcast sem passar pelo main.

## Split (comportamento obrigatório)

Estado: `config.split = { leftId, rightId, ratio }` (ratio clampado 0.2–0.8).

- **Criar:** serviço ativo + menu de contexto noutro → `split:with` → left = ativo, right = alvo.
- **Sair:** só via `split:clear` (“Sair do split”) **ou** ao **remover** / **desativar** um dos dois serviços do split.
- **Selecionar um terceiro serviço** ou **adicionar um serviço novo**: **não** limpa o split. Só muda `activeServiceId`. O par continua na lateral; a área principal mostra o serviço focado em tela cheia até voltar a focar um dos do par.
- Na lateral, os dois do split viram **um** controle `is-split-pair` com duas metades clicáveis (`createSplitPairButton`).
- Layout visual: `activeInSplit()` — split só é mostrado na área principal quando o ativo é left ou right.
- `split:ratio` persiste **sem** `broadcast()` (rebuild da sidebar derrubaria o foco UI).

Armadilha já corrigida: `service:add` **não** deve chamar `clearSplit()`.

## Recipes e badges

- Recipes em `src/recipes/` por `presetId` exportam `getBadgeCode` (string JS no contexto da página).
- Guest poll ~2s → `orbit:badge` → main atualiza badges.
- Dono do badge: depois que a recipe reporta > 0 uma vez, ela manda (inclusive o 0) e o título é ignorado — o título atrasa e faria o badge piscar. Antes disso, 0 da recipe é ignorado (seletor pode estar quebrado) e o título decide.
- Renderer não aplica contagem de título otimisticamente: manda `badges:set` e aplica o mapa que o main devolve.
- WhatsApp: IndexedDB `model-storage` é a fonte; título/DOM só se o IDB não puder ser lido.
- Sem recipe: fallback `unreadFromTitle` no renderer.
- Guest também reporta `orbit:media` (áudio/vídeo tocando). Sem dark mode forçado: cada serviço usa o tema próprio.

## Carregamento e hibernação

- Ao iniciar, o ativo carrega primeiro; depois de ~3s `loadInBackground()` monta, **um por vez e na ordem da lateral**, os serviços sem `hibernate` e não desativados (para badges/notificações funcionarem sem abrir cada um).
- Por serviço: `hibernate` (bool). Global: `settings.hibernationStrategy` em segundos (`60|300|600|1800`, default 300).
- Nunca descarregar ativo/split visível (`isServiceInUse`) **nem** se `mediaPlaying`.
- Ao hibernar, `destroyWebview` guarda a URL atual (`lastUrls`) e o serviço acorda nessa página. Remover/desativar usa `keepPage: false`.
- `disabled`: serviço não carrega, não notifica, fica cinza na lateral; ativo desativado mostra `#disabled-view` com “Ativar”. Ctrl+Tab pula desativados.
- Recuperação: `render-process-gone` e `did-fail-load` (main frame, exceto `-3` ERR_ABORTED) → `scheduleRecovery` com backoff 2s/5s/15s/30s/60s, no máximo 5 tentativas em 10 min. Evento `online` recarrega na hora.
- Memória: main checa `app.getAppMetrics()` a cada 60s; acima de 1200 MB por webview manda `orbit:memory-warning` (no máximo 1x/30 min por serviço) → `#notice-bar` com Recarregar / Hibernar agora / Ignorar.

## Notificações e silêncio

- Guest preload troca `window.Notification` e `ServiceWorkerRegistration.showNotification`, consultando `orbitGuest.policy()` (síncrono, do `orbit:guest-config`).
- Quem mostra a notificação do SO é o **main** (`notifications.js`, `orbit:notify`): a notificação web do Chromium não entrega o clique de forma confiável no Linux. A página recebe um substituto (EventTarget) e o clique volta como `orbit:notification-event` → `onclick` da página (abre a conversa) + foco na janela e no serviço. Notificações criadas dentro do próprio service worker (push com a página fechada) não passam por aqui.
- `focusMainWindow` no Linux fixa a janela no topo por ~200ms se o foco não pegar (proteção contra roubo de foco do KWin/GNOME).
- **Silenciado** (`silence.js`): DND global ativo (`settings.dndUntil`: 0 off, -1 até reativar, ou epoch ms) **ou** fora do horário do serviço (`workHoursEnabled`, `workStart`/`workEnd` "HH:MM", aceita virar a meia-noite). Silenciado = notificação vira stub inerte + áudio mutado **só em segundo plano** (o serviço na tela continua com som).
- Main recalcula o conjunto a cada 30s e só empurra (`silence:updated` + `orbit:guest-settings`) quando muda.
- Ocultar conteúdo: `service.hideNotificationContent` ou `settings.hideNotificationContent` → título = nome do serviço, corpo “Nova notificação”, sem ícone/imagem.
- Notificações abertas são fechadas ao focar o serviço (`orbit:clear-notifications` em `service:select` / clique) e quando o badge da recipe vai a 0.

## Links e downloads

- Link (`window.open` ou navegação para outro host) cujo host é **exatamente** o da URL de outro serviço abre nesse serviço (`serviceForUrl` → `service:open-url`). Mesmo host do serviço de origem nunca roteia. Mais de um candidato só resolve dentro do mesmo perfil; senão vai para o navegador (evita conta errada). Com `linksInServices: false` no serviço de origem, esses links também vão para o navegador padrão. Qualquer outro link externo (popup ou navegação para outro site) sempre abre no navegador padrão.
- Downloads: com `settings.askDownloadLocation` (default true) o Electron abre o diálogo nativo (`setSaveDialogOptions`) na última pasta escolhida (`settings.lastDownloadDir`, persistido sem broadcast); a entrada só entra na barra depois de escolher o caminho, e cancelar não deixa rastro. Desligado: salvos direto em `~/Downloads` (nome único). Barra `#downloads-bar` no rodapé do stage com progresso/cancelar/abrir/mostrar na pasta, progresso na taskbar, notificação nativa ao concluir.
- Barras (`#nav-bar`, `#find-bar`, `#notice-bar`, `#downloads-bar`) ficam **no fluxo** do `.stage` (flex column), nunca sobre o webview.

## Settings relevantes

**App:** `startMaximized`, `hibernationStrategy`, `enableTray`, `closeToTray`, `minimizeToTray`, `openAtLogin`, `showNavBar`, `hideNotificationContent`, `askDownloadLocation`, `lastDownloadDir`, `dndUntil`.

**Serviço:** `muted`, `linksInServices` (default true), `disabled`, `zoom` (0.5–2.5), `hideNotificationContent`, `workHoursEnabled`/`workStart`/`workEnd`, `proxyEnabled` + host/port/user/password, spellcheck, ícone/cor.

- `openAtLogin`: Linux escreve `~/.config/autostart/orbit-space.desktop` com `--hidden` (abre só na bandeja se ela estiver ligada). Single instance lock: segunda execução foca a janela.
- Export/import (`config:export` / `config:import`): JSON com `services`, `settings`, `split`; **sem** `proxyPassword`. Importar substitui serviços e preferências; ids iguais mantêm a sessão.

## Atalhos (main, `shortcuts.js`)

Capturados com `before-input-event` na janela **e** em cada webview (teclas digitadas no serviço não chegam ao `window` do renderer). Ações de UI vão ao renderer por `ui:shortcut`; o resto roda no main sobre o serviço focado.

- `Ctrl/Cmd+Tab` / `Ctrl/Cmd+Shift+Tab` — próximo/anterior serviço.
- `Ctrl/Cmd+Shift+Espaço` — quick switch. **Não usar `Ctrl+K`**: Slack, Discord, Gmail e GitHub usam para a própria busca.
- `Ctrl +` / `Ctrl -` / `Ctrl 0` — zoom do serviço (persistido sem broadcast, reaplicado em `did-finish-load`).
- `Ctrl+R` / `F5` recarregar, `Ctrl+Shift+R` sem cache, `Alt+←` / `Alt+→` voltar/avançar.
- `Ctrl+F` — busca na página do serviço focado (`ui:find` → `#find-bar` no renderer, `webview.findInPage`). Enter/Shift+Enter próximo/anterior, Esc fecha. Fecha sozinha ao trocar de serviço ou navegar.
- Menu de contexto dentro do serviço (`context-menu` do webview no main): só aparece com texto selecionado, item “Copiar”. Páginas com menu próprio (cancelam `contextmenu`) não disparam.
- Testar atalhos: CDP `Input.dispatchKeyEvent` **não** passa pelo `before-input-event`; use `webContents.sendInputEvent` no main.

## Perfis (sessões)

- Cada serviço tem `profileId` (default = próprio `id`). Partition: `persist:orbit-<profileId>`.
- Ao adicionar, o usuário pode **compartilhar o perfil** de um serviço existente (`shareProfileWith`): mesma partition, login/logout ao vivo para todos do grupo.
- Campos de sessão (`PROFILE_FIELDS` em `store.js`: proxy, spellcheck) são propagados entre irmãos do mesmo perfil.
- “Limpar dados” limpa o perfil inteiro (avisa quando compartilhado).
- Partition **não** identifica serviço: guest → serviço via `webview:register` (renderer manda `webContentsId` no `did-attach`) → `serviceIdForContents` no main. Fallback por partition só quando há um único dono.

## Webviews

- Cada serviço: `<webview partition="persist:orbit-<profileId>">`.
- Com overlay (modais HTML), webviews inacessíveis (`ui:set-overlay` / `body.is-overlay`). Menu nativo **não** precisa de overlay.
- Mute: `webview.setAudioMuted` a partir de `service.muted` **ou** silenciado em segundo plano (`refreshMutes`).

## Convenções de código

- JavaScript CommonJS no main/preload; renderer em script clássico (sem bundler).
- Prettier: single quotes, semi, trailing comma `es5`, printWidth 100, tabWidth 2.
- ESLint por pasta (`src/main`, `src/preload`, `src/renderer`) — ver `eslint.config.js`.
- IPC novo: registrar em `src/main/index.js` **e** expor em `src/preload/index.js` via `window.orbit`.
- Serviços sempre embutidos (`isolateProfile: true`).
- Preferir mudanças mínimas; textos de UI em pt-BR.

## Packaging

- Linux only por enquanto: deb + Arch via `scripts/package-linux.sh` / electron-builder.
- App id: `app.orbitspace.desktop`; executável: `orbit-space`.
- Incluir `src/recipes/**` no pacote (já coberto por `src/**/*`).

## O que não fazer

- Não limpar split ao focar/adicionar serviço fora do par.
- Não broadcastar em todo `split:ratio` nem a cada passo de zoom.
- Não voltar o quick switch para `Ctrl+K` nem tratar atalhos só no `keydown` do renderer.
- Não exportar senhas (`proxyPassword`) no backup.
- Não misturar sessões entre serviços sem escolha explícita do usuário (compartilhar perfil no modal).
- Não mapear guest → serviço só por partition (pode ser compartilhada).
- Não editar `~/.config/orbit-space/config.json` do usuário como parte do código — só o schema em `store.js`.
- README é para humanos; detalhes operacionais de agente ficam neste arquivo.
