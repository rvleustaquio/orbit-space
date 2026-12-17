# Orbit Space

Painel único para os webapps do dia a dia — WhatsApp, Gmail, Telegram e o que mais você usar — cada um com o próprio perfil isolado.

Em vez de dezenas de abas ou janelas: barra lateral para trocar entre serviços, sessão separada por conta, e a área principal para o serviço ativo (ou dois em split).

## O que oferece

- **Perfis isolados** — cada serviço guarda a própria sessão
- **Presets ou URL** — serviços comuns, team ID (Slack) ou endereço customizado
- **Identidade visual** — nome, cor e ícone por serviço
- **Split** — dois serviços lado a lado, com divisor ajustável
- **Hibernação** — descarrega inativos após o tempo configurado (não corta mídia)
- **Badges** — não lidas via recipes (DOM) ou título da página
- **Tray** — ícone na bandeja, fechar/minimizar para background
- **Atalhos** — `Ctrl+Tab` troca serviço; `Ctrl+K` busca rápida
- **Por serviço** — mute, dark mode, links externos, proxy

## Uso rápido

- **Adicionar:** botão `+` → preset ou URL → nome/cor → opcionalmente importar cookies do navegador.
- **Trocar:** clique na lateral, `Ctrl+Tab` ou `Ctrl+K`.
- **Split:** com um serviço ativo, botão direito noutro → **Abrir em split**. Arraste a linha do meio para ajustar. **Sair do split** no menu de contexto. Focar outro serviço (ou criar um novo) não desfaz o split — o par continua na lateral.
- **Configurar / hibernar / limpar / remover:** menu de contexto no serviço.

Dados do usuário: `~/.config/orbit-space/`.

## Desenvolvimento

```bash
npm ci
npm run dev
npm run lint
npm run format
```

Detalhes de arquitetura, IPC, split e convenções para agentes: ver [`AGENTS.md`](./AGENTS.md).

## Instalar (Linux)

Por enquanto só **deb** (Debian/Ubuntu) e **Arch** (`.pkg.tar.zst`).

```bash
npm ci
npm run dist          # .deb + pacote Arch em dist/
# ou: npm run dist:deb | npm run dist:arch
```

```bash
# Debian / Ubuntu
sudo apt install ./dist/orbit-space-*-amd64.deb

# Arch
sudo pacman -U ./dist/orbit-space-*-x86_64.pkg.tar.zst
```

Alternativa: `npm run dist:dir && cd packaging/arch && makepkg -si`.
