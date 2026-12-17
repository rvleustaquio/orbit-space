# Orbit Space

Um painel único para os webapps do dia a dia — WhatsApp, Gmail, Telegram e o que mais você usar — cada um com o próprio perfil isolado.

## Ideia

Em vez de dezenas de abas ou janelas, o Orbit Space junta os serviços num só lugar: barra lateral para trocar entre eles, sessão separada por conta, e a área principal só para o serviço ativo.

## Layout

### Estrutura geral

```
┌────────┬──────────────────────────────────────┐
│        │                                      │
│ Lateral│           Área do serviço            │
│        │         (sempre em tela cheia        │
│        │          nesta região)               │
│        │                                      │
│  [+]   │                                      │
└────────┴──────────────────────────────────────┘
```

- **Lateral (esquerda):** lista de serviços + ação de adicionar. Fixa, estreita, sempre visível.
- **Área do serviço (direita):** ocupa todo o restante. Mostra o webapp ativo (ou dois em split), ou o estado vazio se não houver serviços.

Menus, diálogos e configurações do Orbit Space ficam **acima** da área do serviço — nunca por baixo dela.

### Lateral

- Um botão por serviço (ícone ou iniciais + cor).
- Indicador visual do serviço ativo.
- Badge de não lidas, quando disponível.
- Indicador discreto se o serviço hiberna ao sair.
- Clique: ativa o serviço (em split, só troca o foco entre os dois).
- Clique com botão direito (ou gesto equivalente): menu do serviço (configurações, **abrir em split** / **sair do split**, recarregar, limpar dados, remover).
- Em split, os dois serviços continuam com **ícone próprio** na lateral (marca de painel esquerda/direita). A barra ativa indica qual está em foco; o menu de contexto é por serviço.
- Rodapé: botão **adicionar** serviço + configurações do app.

### Área do serviço

- Em modo normal: só o serviço **ativo** aparece aqui.
- Em **split**: dois serviços lado a lado; a linha divisória no meio pode ser arrastada para um lado ou outro.
- Serviços fora do ativo/split não cobrem nem interceptam cliques nesta região.
- Estado vazio (sem serviços): mensagem curta + CTA para adicionar o primeiro.

### Camadas (ordem de cima para baixo)

1. Diálogos e menus do Orbit Space (adicionar, configurações, ícones, menu de contexto)
2. Área do serviço ativo
3. Lateral (sempre acessível; não fica coberta pelo serviço)

Quando um diálogo ou menu do Orbit Space está aberto, a área do serviço fica inacessível até fechar — para não “comer” cliques da interface.

### Fluxos principais

**Adicionar serviço**  
Preset ou URL → nome → cor → opcionalmente importar cookies do navegador → confirma. O serviço sempre abre **embutido** no Orbit.

**Configurar serviço**  
Nome, cor, ícone, hibernar ao inativar, preferências locais. Não mistura sessão com outros.

**Trocar de serviço**  
Clique na lateral. O ativo preenche a área da direita; os demais seguem a regra de hibernação. Clicar num terceiro serviço enquanto há split encerra o split.

**Split**  
Com um serviço ativo, botão direito noutro → **Abrir em split**. Os dois ficam lado a lado; arraste a linha do meio para ajustar. Botão direito → **Sair do split**.

**Hibernação**

- Ligada: ao sair do serviço, ele desliga de imediato.
- Desligada: sobe com o app (se configurado para iniciar) e pode permanecer quente por um tempo ocioso antes de desligar.

## O que oferece

- **Perfis isolados** — cada serviço guarda a própria sessão
- **Vários serviços** — presets comuns ou URL customizada
- **Identidade visual** — nome, cor e ícone por serviço
- **Hibernação** — alivia uso quando o serviço não está ativo
- **Badges** — não lidas na lateral, quando o site expõe
- **Configuração por serviço** — preferências sem misturar contas
- **Split** — dois serviços lado a lado, com divisor ajustável

## Para quem é

Quem vive em webapps e quer algo mais organizado do que um navegador cheio de abas — vários serviços, um painel, sessões separadas.

## Desenvolvimento

```bash
npm ci
npm run dev
npm run lint
npm run format
```

## Instalar (Linux)

Por enquanto só **deb** (Debian/Ubuntu) e **Arch** (`.pkg.tar.zst`).

```bash
npm ci
npm run dist          # gera .deb + pacote Arch em dist/
# ou:
npm run dist:deb
npm run dist:arch
```

**Debian / Ubuntu**

```bash
sudo apt install ./dist/orbit-space-*-amd64.deb
```

**Arch Linux**

```bash
sudo pacman -U ./dist/orbit-space-*-x86_64.pkg.tar.zst
```

Alternativa: `npm run dist:dir && cd packaging/arch && makepkg -si`.

Dados do usuário ficam em `~/.config/orbit-space/`.
