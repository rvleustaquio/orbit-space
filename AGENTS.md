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
  credentials.js   login salvo por serviço (safeStorage), fora da config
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

Config do usuário: `~/.config/orbit-space/config.json` (`services`, `activeServiceId`, `settings`, `splits`).

## Arquitetura em uma frase

Main é fonte de verdade da config → `broadcast()` (`config:updated`) → renderer `applyState()` sincroniza lista + webviews. Não inventar estado paralelo no renderer que sobreviva a um broadcast sem passar pelo main.

## Split (comportamento obrigatório)

Estado: `config.splits = [{ ids, ratio, rowRatio }, …]` — **vários splits coexistem**; cada serviço está em no máximo um (`normalizeSplits`: o primeiro que o lista ganha). `ids` com **2 a 4** serviços (`SPLIT_MAX`), na ordem das partes; `ratio` = divisão de colunas, `rowRatio` = divisão de linhas (clampados 0.2–0.8). Configs antigas com um só `config.split` (ou `{ leftId, rightId }`) são migradas no `loadConfig`/import; `normalizeSplit` descarta ids inexistentes/desativados (menos de 2 → `null`). Main: `splitOf(id)` acha o split de um serviço; toda mudança passa por `replaceSplit(base, next)`, que tira os ids de `next` dos outros splits (sobrando 1, aquele split acaba) e mantém o resto. Renderer: `splitOf(id)`; `splitIds()` = split **na tela** (o do ativo).

Layouts (geometria em CSS: `:is(.views-root, .split-drop).split-nN > [data-split-slot]`, vars `--split-ratio` / `--split-row`):

- 2: lado a lado. 3: parte 0 à esquerda inteira, 1 e 2 empilhadas à direita. 4: grade 2×2 (0 1 / 2 3).
- Divisor vertical (`#split-divider`) sempre; horizontal (`#split-divider-row`) com 3 ou 4 partes (na coluna direita com 3).

Regras:

- **Criar / adicionar:** menu de contexto noutro serviço → `split:with`. Se o ativo está no split e há < 4 partes → “Adicionar ao split” (vai para o fim). Se o ativo não está em split → “Abrir em split” = novo split [ativo, alvo]; os outros splits **continuam**. Só oferecido para alvo que não está em nenhum split.
- **Arrastar:** ao arrastar um serviço da lateral aparece `#split-drop` sobre o stage (acima dos webviews, que engoliriam o drag) com zonas no layout resultante (`splitDropPlan`): substituir uma parte, “Adicionar ao split” (parte nova, se < 4), ou “Abrir em split” quando só um serviço está na tela. Quadrante de um split que **não** está na tela não mostra zonas (desmontaria aquele split). Arrastar um **quadrante** sobre a área do split na tela troca as partes; soltar um quadrante sobre **outro quadrante do mesmo ícone** na lateral também troca (`swapTarget` / `swapPanes`, funciona mesmo com o split fora da tela). Soltar → `split:set { ids, focusId }`: main edita o split na tela se `ids` o tocam, senão o split que contém todos os `ids`, senão cria um novo; só muda o ativo se `focusId` estiver em `ids`.
- **Remover uma parte:** “Remover do split” (`split:remove`, só com > 2), remover ou desativar o serviço. Ficando 1, o split acaba.
- **Sair:** `split:clear(serviceId)` (“Sair do split”) desfaz só o split daquele serviço.
- **Selecionar um serviço fora do split** ou **adicionar um serviço novo**: **não** limpa o split. Só muda `activeServiceId`; a área principal mostra o focado em tela cheia até voltar a focar um membro.
- Na lateral, o split vira **um** controle `is-split-pair split-nN` desenhado no mesmo layout do stage, com uma célula clicável (e arrastável) por serviço (`createSplitPairButton` / `createHalf`).
- Reordenar: arrastar na lateral (HTML5 DnD em `setupListReorder`) → `services:reorder` com todos os ids na nova ordem; o split inteiro se move junto (fica adjacente). Main valida que é uma permutação, persiste e faz `broadcast()`. A ordem da lateral também define a ordem do carregamento em segundo plano e do `Ctrl+Tab`.
- Layout visual: `activeInSplit()` — split só aparece na área principal quando o ativo é membro.
- `split:ratio` (`{ ratio, rowRatio }`, do split na tela) persiste **sem** `broadcast()` (rebuild da sidebar derrubaria o foco UI).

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
- Webviews inativos ficam fora da tela (`left: -120vw`), não `display: none`. Ao voltar para a tela eles podem precisar repintar e o stage pisca vazio (preto): sempre ao entrar/sair de um split (várias partes de uma vez) e, sem split, numa página pesada escondida há muito tempo. Duas defesas:
  - `keepPaneSize`: membro de split fora da tela mantém o tamanho da sua parte (inline `width`/`height` em %), senão voltaria de tela cheia para a parte e teria que refazer o layout.
  - `stageReveal`: o que estava na tela fica fixo por cima (`.is-leaving`, posição/tamanho anteriores em px inline) enquanto quem entra repinta no lugar por baixo (`.is-preparing`), até 2 rAF de cada guest ou 300ms. Sempre quando há split de um dos lados; de um serviço para outro só se o novo ficou escondido ≥ 10s (`STAGED_REVEAL_AFTER_MS`).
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

## Login salvo (credenciais)

- `credentials.js`: usuário + senha por serviço, criptografados com `safeStorage` (KWallet / libsecret) em `userData/credentials.json` (modo 600). **Nunca** em `config.json`, **nunca** no export, apagados ao remover o serviço.
- Sem cofre do sistema (`isEncryptionAvailable` falso ou backend `basic_text` no Linux) → recusa salvar e a UI mostra o motivo.
- A senha **nunca** volta para o renderer: `credentials:summary` dá só `username` + `hasPassword`; senha vazia no formulário = manter a salva.
- Preenchimento: guest (`autofillLogin` em `webview-guest.js`, a cada ~2s) procura formulário de login e pede `orbit:credentials-fill`. Main só responde para o webview do próprio serviço (`serviceIdForContents`), frame principal e `https:`. Só preenche campo vazio, uma vez por campo; ignora formulários com 2+ campos de senha (cadastro/troca) e campos de busca. Etapa só de usuário (ex.: Google) exige `autocomplete=username`, `type=email` ou name/id de login.

## Links e downloads

- Link (`window.open` ou navegação para outro host) cujo host é **exatamente** o da URL de outro serviço abre nesse serviço (`serviceForUrl` → `service:open-url`). Mesmo host do serviço de origem nunca roteia. Mais de um candidato só resolve dentro do mesmo perfil; senão vai para o navegador (evita conta errada). Com `linksInServices: false` no serviço de origem, esses links também vão para o navegador padrão. Qualquer outro link externo (popup ou navegação para outro site) sempre abre no navegador padrão.
- Exceção: login/OAuth (`isAuthUrl`: `accounts.google.com`, Apple, Microsoft, ou URL com `redirect_uri`/`client_id`+`response_type`/caminho `oauth|authorize|sso|saml`) fica **dentro** do serviço — navegação no próprio webview; link de login que abriria aba (`disposition` ≠ `new-window`, ex.: “Sign in” da landing page) carrega no próprio webview; só popup de verdade (`window.open` com tamanho) vira janela filha com a mesma sessão (`attachAuthPopup`). Popup que volta para o host do próprio serviço e fica lá ~1,5s (login inteiro feito no popup) é levado para o webview do serviço e fechado. No navegador o login nunca volta para o app. Enquanto está numa página de login, qualquer navegação é permitida, e voltar para o site do próprio serviço (`service.url`) também.
- Downloads: com `settings.askDownloadLocation` (default true) o Electron abre o diálogo nativo (`setSaveDialogOptions`) na última pasta escolhida (`settings.lastDownloadDir`, persistido sem broadcast); a entrada só entra na barra depois de escolher o caminho, e cancelar não deixa rastro. Desligado: salvos direto em `~/Downloads` (nome único). Barra `#downloads-bar` no rodapé do stage com progresso/cancelar/abrir/mostrar na pasta, progresso na taskbar, notificação nativa ao concluir.
- Barras (`#nav-bar`, `#find-bar`, `#notice-bar`, `#downloads-bar`) ficam **no fluxo** do `.stage` (flex column), nunca sobre o webview.

## Settings relevantes

**App:** `startMaximized`, `hibernationStrategy`, `enableTray`, `closeToTray`, `minimizeToTray`, `openAtLogin`, `showNavBar`, `hideNotificationContent`, `askDownloadLocation`, `lastDownloadDir`, `dndUntil`.

**Serviço:** `muted`, `linksInServices` (default true), `disabled`, `zoom` (0.5–2.5), `hideNotificationContent`, `workHoursEnabled`/`workStart`/`workEnd`, `proxyEnabled` + host/port/user/password, spellcheck, ícone/cor.

- `enableTray: false` = sem ícone na bandeja e o X **encerra o app** (`window-all-closed` → `app.quit`); `closeToTray`/`minimizeToTray` só valem com a bandeja ligada (na UI ficam escondidas, `#tray-options`).
- `openAtLogin`: Linux escreve `~/.config/autostart/orbit-space.desktop` com `--hidden` (abre só na bandeja se ela estiver ligada). Single instance lock: segunda execução foca a janela.
- Export/import (`config:export` / `config:import`): JSON com `services`, `settings`, `splits` (aceita o `split` antigo); **sem** `proxyPassword`. Importar substitui serviços e preferências; ids iguais mantêm a sessão.

## Atalhos (main, `shortcuts.js`)

Capturados com `before-input-event` na janela **e** em cada webview (teclas digitadas no serviço não chegam ao `window` do renderer). Ações de UI vão ao renderer por `ui:shortcut`; o resto roda no main sobre o serviço focado.

- `Ctrl/Cmd+Tab` / `Ctrl/Cmd+Shift+Tab` — próximo/anterior serviço.
- `Ctrl/Cmd+Shift+Espaço` — quick switch. **Não usar `Ctrl+K`**: Slack, Discord, Gmail e GitHub usam para a própria busca.
- `Ctrl +` / `Ctrl -` / `Ctrl 0` — zoom do serviço (persistido sem broadcast, reaplicado em `did-finish-load`).
- `Ctrl+R` / `F5` recarregar, `Ctrl+Shift+R` sem cache, `Alt+←` / `Alt+→` voltar/avançar.
- `Ctrl+F` — busca na página do serviço focado (`ui:find` → `#find-bar` no renderer, `webview.findInPage`). Enter/Shift+Enter próximo/anterior, Esc fecha. Fecha sozinha ao trocar de serviço ou navegar.
- Menu de contexto dentro do serviço (`context-menu` do webview no main): palavra com erro de ortografia → até 5 sugestões (`replaceMisspelling`) + “Adicionar ao dicionário”; texto selecionado → “Copiar”; campo editável → “Recortar”/“Colar” conforme `editFlags`. Sem nenhum item, não abre. Páginas com menu próprio (cancelam `contextmenu`) não disparam.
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

- Não limpar split ao focar/adicionar serviço fora dele.
- Não passar de 4 partes no split nem deixar split com menos de 2.
- Não broadcastar em todo `split:ratio` nem a cada passo de zoom.
- Não voltar o quick switch para `Ctrl+K` nem tratar atalhos só no `keydown` do renderer.
- Não exportar senhas (`proxyPassword`, login salvo) no backup nem mandar a senha do login salvo ao renderer.
- Não misturar sessões entre serviços sem escolha explícita do usuário (compartilhar perfil no modal).
- Não mapear guest → serviço só por partition (pode ser compartilhada).
- Não editar `~/.config/orbit-space/config.json` do usuário como parte do código — só o schema em `store.js`.
- README é para humanos; detalhes operacionais de agente ficam neste arquivo.
