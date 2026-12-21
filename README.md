# Orbit Space

Painel único para os webapps do dia a dia — WhatsApp, Gmail, Telegram e o que mais você usar — cada um com o próprio perfil isolado.

Em vez de dezenas de abas ou janelas: barra lateral para trocar entre serviços, sessão separada por conta, e a área principal para o serviço ativo (ou dois em split).

## O que oferece

- **Perfis isolados** — cada serviço guarda a própria sessão, ou compartilha o login de outro (ex.: Gmail + Calendar)
- **Presets ou URL** — serviços comuns, team ID (Slack) ou endereço customizado
- **Identidade visual** — nome, cor e ícone por serviço
- **Split** — dois serviços lado a lado, com divisor ajustável
- **Hibernação** — descarrega inativos após o tempo configurado (não corta mídia) e volta na mesma página
- **Carregamento em segundo plano** — os serviços abrem um por vez ao iniciar, para os badges funcionarem sem clicar em cada um
- **Badges** — não lidas via recipes (DOM) ou título da página
- **Não perturbe** — pausa notificações e sons por 1h, 4h, até amanhã ou até reativar (sino na lateral ou bandeja)
- **Horário de trabalho** — por serviço; fora dele, sem notificações
- **Links no serviço certo** — um link para outro serviço que você tem no Orbit abre nele
- **Downloads** — pergunta onde salvar (ou vai direto para `~/Downloads`, nas configurações), com barra de progresso
- **Tray e inicialização** — bandeja, fechar/minimizar para background, abrir ao iniciar o sistema
- **Atalhos** — funcionam com o foco dentro do serviço (veja abaixo)
- **Por serviço** — mute, zoom, ocultar conteúdo das notificações, links externos, proxy, desativar
- **Backup** — exporta e importa a lista de serviços e as preferências (sem senhas)
- **Recuperação** — recarrega sozinho quando a página trava ou a internet cai

## Uso rápido

- **Adicionar:** botão `+` → preset ou URL → nome/cor → perfil novo ou compartilhado com um serviço existente.
- **Trocar:** clique na lateral, `Ctrl+Tab` ou `Ctrl+Shift+Espaço` (busca rápida).
- **Zoom:** `Ctrl +`, `Ctrl -`, `Ctrl 0` (lembrado por serviço). **Navegar:** `Alt+←` / `Alt+→`, `Ctrl+R`; ou ligue a barra de navegação nas configurações do app. **Buscar na página:** `Ctrl+F`. Texto selecionado + botão direito → Copiar.
- **Split:** com um serviço ativo, botão direito noutro → **Abrir em split**. Arraste a linha do meio para ajustar. **Sair do split** no menu de contexto. Focar outro serviço (ou criar um novo) não desfaz o split — o par continua na lateral.
- **Configurar / limpar / desativar / remover:** menu de contexto no serviço.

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
