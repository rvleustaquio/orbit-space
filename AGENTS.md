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
  index.js         janela, IPC, split, context menu, badges, trap links
  store.js         load/save ~/.config/orbit-space/config.json
  sessions.js      partitions persist:orbit-<id>, permissões, proxy, guest preload
  presets.js       presets (teamId / customUrl)
  tray.js          bandeja do sistema
  browser-import.js / browser-launch.js  importar cookies do browser
  icons.js         busca/fetch de ícones
src/recipes/       badge DOM + dark CSS opcional por preset
src/preload/
  index.js         bridge window.orbit (contextBridge)
  webview-guest.js preload: notificações, badge recipe, mídia, dark mode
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
- **Sair:** só via `split:clear` (“Sair do split”) **ou** ao **remover** um dos dois serviços do split.
- **Selecionar um terceiro serviço** ou **adicionar um serviço novo**: **não** limpa o split. Só muda `activeServiceId`. O par continua na lateral; a área principal mostra o serviço focado em tela cheia até voltar a focar um dos do par.
- Na lateral, os dois do split viram **um** controle `is-split-pair` com duas metades clicáveis (`createSplitPairButton`).
- Layout visual: `activeInSplit()` — split só é mostrado na área principal quando o ativo é left ou right.
- `split:ratio` persiste **sem** `broadcast()` (rebuild da sidebar derrubaria o foco UI).

Armadilha já corrigida: `service:add` **não** deve chamar `clearSplit()`.

## Recipes e badges

- Recipes em `src/recipes/` por `presetId` exportam `getBadgeCode` (string JS no contexto da página).
- Guest poll ~2s → `orbit:badge` → main atualiza badges (prioridade sobre título).
- Sem recipe: fallback `unreadFromTitle` no renderer.
- Guest também reporta `orbit:media` (áudio/vídeo tocando) e aplica dark mode.

## Hibernação

- Por serviço: `hibernate` (bool).
- Global: `settings.hibernationStrategy` em segundos (`60|300|600|1800`, default 300).
- Nunca descarregar ativo/split visível (`isServiceInUse`) **nem** se `mediaPlaying`.

## Settings relevantes

**App:** `startMaximized`, `hibernationStrategy`, `enableTray`, `closeToTray`, `minimizeToTray`.

**Serviço:** `muted`, `darkMode`, `trapLinks` (default true), `proxyEnabled` + host/port/user/password, spellcheck, ícone/cor.

## Atalhos (renderer)

- `Ctrl/Cmd+Tab` / `Ctrl/Cmd+Shift+Tab` — próximo/anterior serviço.
- `Ctrl/Cmd+K` — quick switch.

## Webviews

- Cada serviço: `<webview partition="persist:orbit-<id>">`.
- Com overlay (modais HTML), webviews inacessíveis (`ui:set-overlay` / `body.is-overlay`). Menu nativo **não** precisa de overlay.
- Mute: `webview.setAudioMuted` a partir de `service.muted`.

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
- Não broadcastar em todo `split:ratio`.
- Não misturar sessões entre serviços (partitions separados).
- Não editar `~/.config/orbit-space/config.json` do usuário como parte do código — só o schema em `store.js`.
- README é para humanos; detalhes operacionais de agente ficam neste arquivo.
