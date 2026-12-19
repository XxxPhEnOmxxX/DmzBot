# Interface e desktop

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `interface-e-desktop` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Entrega tudo o que a pessoa vê e toca: o app React de chat, e os assets estáticos; o shell Electron que o hospedava foi retirado pelo passo 6 da 2026-12-14-26 (o nome e o slug do contexto ficam). O app não guarda regra de negócio do servidor: envia comandos por HTTP e recebe o estado ao vivo por um stream (WebSocket num navegador pareado direto, senão SSE). A ponte `window.ogb` (fala, captura de tela, janelas, rail, tray e pastas) é do shell retirado pelo passo 6; as descrições dela abaixo valem até a pasta `electron/` sair da árvore.

**Sem desktop (passo 6 da 2026-12-14-26).** Pela decisão de 2026-12-18 ([sem desktop e celular](../../changes/decisions.md#sem-desktop-e-celular)), o produto é o servidor com a interface web. O shell Electron, a ponte `window.ogb`, as capabilities, o instalador do Windows e o empacotamento são retirados pelo passo 6 da [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md), que junta os antigos 6a e 6b; a descrição de cliente do parágrafo seguinte vira história. O código do desktop ainda existe na árvore até o fim do passo.

**Um modo só (em curso).** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), o desktop vira cliente do servidor da empresa: não sobe servidor, abre só `https:` (`http://localhost` e `http://127.0.0.1` só fora do empacotado), guarda a lista de servidores e uma sessão por servidor, e o instalador do Windows é o único artefato. **O app ainda embute o servidor** e o que gira em torno dele (o lease da pasta de dados, o rail e os lugares, o CUA, a voz, o companion, os alvos de macOS e Linux); isso sai pela mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) nos passos 6a (remoção) e 6b (cliente), e as telas que sobrarem no passo 7. A descrição do shell neste charter (ponte `window.ogb`, capabilities e `remoteKeys`) muda nesses passos, não agora.

Fica fora: o estado canônico de conversas, threads e turnos ([Servidor e conversas](../servidor-e-conversas/context.md)); drivers e o contrato das ferramentas de agente ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); protocolos de relay, telefone e Cloud ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)); empacotamento, feeds de atualização e CI ([Distribuição e operação](../distribuicao-e-operacao/context.md)).

Regra de divisão dentro de `electron/`: janela, rail, IPC, concessões locais e UI de consentimento são desta área; o protocolo e o serviço remoto que um módulo do shell usa pertencem à área dona desse protocolo. O daemon local de computer-use (`electron/cua*`, `electron/screen-control.mjs`) é hospedado aqui, e o contrato da ferramenta é de Provedores e ferramentas. O mecanismo de atualização em runtime (`electron/updater*`, `electron/update-all*`) é daqui; a publicação e o feed são de Distribuição e operação.

## Linguagem e invariantes

- **Rail:** faixa de lugares na borda esquerda, página própria (`rail.html`, `src/rail.tsx`) numa view separada; só a janela principal troca de lugar (`electron/chrome-rail.mjs`).
- **Lugar (place):** servidor, Cloud ou computador para onde o app aponta (`electron/home-places.mjs`, `electron/place-*`).
- **Sidebar:** lista de bots e threads de um lugar (`src/components/Sidebar.tsx`, `src/lib/sidebar-*`).
- **Room feed e room panel:** feed e painel de uma sala (`src/components/room-feed/`, `src/components/room-panel/`).
- **Inbox:** itens que pedem atenção (`src/components/inbox/`, `src/state/inbox.ts`).
- **Bot panel e bot settings:** painel e configuração de um bot (`src/components/bot-panel/`, `src/components/bot-settings/`).
- **Transcript:** a conversa renderizada (`src/lib/transcript-*`).
- **Capabilities:** o que o desktop sabe fazer em cada plataforma (`electron/capabilities.cjs`, tipo `DesktopCapabilities` em `src/types/ogb.d.ts`).
- **Dados por pessoa:** `usePerPerson()` (`src/state/per-person.ts`) diz se o servidor separa os dados por pessoa, isto é, se está no modo servidor; com o modo local retirado, passa a ser sempre verdadeiro (2026-12-14-26, passos 4b e 7). As superfícies de pessoa perguntam a ele, não a `config.team`, que fica para o que é do Cloud. Com ele ligado:
  - a lista de conversas de um bot traz só as da pessoa, sem o seletor “Só eu” / “Equipe” e sem conversa compartilhada;
  - aparecem a faixa de pessoas com presença, as menções a pessoas nas salas, “Precisa de você” e o “Sobre você” de cada uma, com iniciais no lugar da foto;
  - o dono do bot é mostrado e trocado pelo menu do bot, por quem é dono ou tem `bots.manage` (`src/components/TeamOwner.tsx`);
  - “Quem pode ver”, nas configurações do bot, é a lista de níveis por pessoa, só para `bots.manage` (`src/components/bot-settings/PersonAccessSection.tsx`);
  - não aparece nenhum controle de compartilhar bot ou conversa, nem o pedido de acesso;
  - um bot sem conversa da pessoa abre vazio, e só convida a escrever quem pode conversar (`src/components/ChatEmptyState.tsx`).
- **Atualização manual:** estado `manual` do atualizador (`UpdaterState.status`), quando o build não tem origem de atualização (`electron/update-source.mjs`). Configurações → Atualizações mostra `settings.updates.manual`, sem botão nem switch automático, e o menu do perfil esconde a linha do app; a linha do servidor mostra `sidebar.update.manual` quando `/api/updates/check` responde `manual: true`.

Invariantes:

- O renderer consome o contrato de capabilities e não infere suporte pela plataforma, pelo user agent ou pela presença da ponte ([CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Platform rules).
- Páginas remotas recebem só um subconjunto de `window.ogb` (`remoteKeys` em `electron/preload.cjs`); `electron/bridge-contract.json` fixa os caminhos da ponte e `electron/preload-contract.node-test.mjs` o verifica.
- A marca é a da MegaDmz: skins `midnight` (Marinho) e `daylight` (Marfim) em `src/lib/skins.ts`, texto em Avenir Next ou Arial sem fonte embutida, e ícones gerados de `build/brand/*.svg` por `build/brand/render.mjs`; a assinatura do web fica em `src/assets/brand/`. As regras visuais estão no [DESIGN.md](../../../DESIGN.md).
- Existem só dois idiomas na interface: `en` (catálogo-base, fonte em `src/locales/en.json`, fallback universal) e `pt-br` (`pt-*` vai para ele). Cada tradução fica presa ao hash do inglês em `src/locales/source-hashes.json`, e `pnpm i18n:check` falha se o hash ficar defasado ([docs/localization.md](../../localization.md), [ADR 0008](../../architecture/decisions/0008-idiomas-da-interface.md)). Um terceiro idioma exige decisão nova.
- Esconder um controle não é a proteção: o servidor recusa o mesmo pedido, e o cliente nunca recebe a conversa de outra pessoa.
- Mudanças de interface seguem o [DESIGN.md](../../../DESIGN.md) e são conferidas em Marinho e Marfim, em largura ampla e estreita.

## Dados e segurança

Possuídos:

- Estado do cliente em `src/state/store.tsx` e 48 módulos em `src/state/` (fila otimista de envio, prefetch de threads, inbox, status de turno). Preferências de tela ficam em `localStorage`; não há IndexedDB.
- No Electron, em `userData`: estado de janela (`electron/window-state-file.mjs`), preferências do desktop (`electron/desktop-prefs.mjs`), ambientes (`electron/environments-file.mjs`) e credenciais cifradas em `credentials.bin` (`electron/secure-credentials.mjs`).
- O lease do diretório de dados do servidor (`shared/data-dir-lease.mjs`) impede dois processos sobre o mesmo `~/.dmzbot`. Sai com o servidor embutido (2026-12-14-26, passo 6a).

Telemetria: o build não tem destino de eventos de uso (`ANALYTICS_TARGET = null` em `src/lib/analytics-target.ts` e `electron/analytics-target.mjs`). As telas não carregam o `posthog-js`, e o desktop não envia as etapas de abertura nem o check-in diário, nem cria ids para eles. O switch de dados de uso continua valendo para ícones de sites e o pedido aos engines para desligarem a própria telemetria. `scripts/testing/upstream-analytics-key.test.ts` impede a chave do PostHog do projeto de origem em todo o repositório. Sem biblioteca de times no build (`repositoryUrl: null`), a galeria de modelos diz isso e esconde o link do repositório.

Consumidos: snapshot inicial e frames ao vivo do servidor; nenhum dado de conversa é fonte de verdade no cliente. Credenciais nunca aparecem em log, captura ou argumento de processo.

## Contratos e relações

- **Ponte desktop:** `electron/preload.cjs` expõe `window.ogb`; tipos em `src/types/ogb.d.ts`; uso no app via `src/lib/desktop.ts`. Preloads auxiliares: `electron/startup-screen-preload.cjs`, `electron/talk-panel-preload.cjs`.
- **Casca da página do bot:** o servidor entrega `GET /app-frame-shell` (`shared/app-frame/shell.ts`, `server/static-files.ts`), com `frame-src 'none'`; o app a enquadra e ela enquadra o `srcdoc` da página, de modo que a página não navega sozinha no navegador (mudança 2026-12-19-01, [spec](specs/2026-12-19-guarda-da-pagina-do-bot.md)).
- **HTTP:** `src/state/api.ts` (erros, leituras em segundo plano, Cloud dormindo) e `src/lib/relay-server.ts`.
- **Stream ao vivo:** `src/lib/live-events.ts` (caminho `/api/events`, fases de conexão) e `src/lib/websocket-events.ts`; indicador em `src/components/LiveConnectionStrip.tsx`.
- **Frames consumidos:** `ServerFrame` de `packages/phone-protocol/src/wire.ts`, reexportado por `shared/wire.ts` (`hello`, `message`, `message.patch`, `thread`, `bot`, `routine`, `notify`, entre outros), mais os eventos de runtime de `packages/phone-protocol/src/runtime-events.ts` que chegam dentro do frame `runtime`.
- **Dependência invertida conhecida:** o servidor importa módulos de `src/`: `src/lib/composer-attachments.ts`, `src/lib/citations.ts`, `src/lib/receipts.ts`, `src/lib/peer-message.ts` e os catálogos `src/locales/*.json` (via `server/server-lines.ts` e `server/server-line-packs.ts`). Nenhum contrato aceito define essa direção.

## Operação e implementação

Pontos de entrada:

- `index.html` → `src/main.tsx` → `src/App.tsx`.
- `rail.html` → `src/rail.tsx`.
- `electron/boot.mjs` → `electron/main.mjs`.
- Desenvolvimento: `pnpm dev` (Vite) e `pnpm dev:desktop`.

Organização:

- `src/components/`: 619 arquivos soltos na raiz e 28 subpastas por tela (`src/components/bot-settings/`, `src/components/bot-panel/`, `src/components/settings/`, `src/components/inbox/`, `src/components/room-feed/`, `src/components/onboarding/`, `src/components/routines/`, `src/components/published-apps/`, `src/components/skill-burger/`, `src/components/automations/`, `src/components/cloud-buy/`, entre outras).
- `src/lib/`: plano, agrupado por prefixo (`bot-*`, `cloud-*`, `room-*`, `app-*`, `team-*`, `live-*`, `sidebar-*`, `place-*`, `browser-*`, `computer-*`, `composer-*`, `transcript-*`), com `src/lib/e2e/` para a cripto do relay.
- Outras pastas: `src/hooks/`, `src/pair/`, `src/assets/`, `src/types/`, `src/testing/`; assets do PWA em `public/`.

Testes: Vitest colocalizado em `src/` (`*.test.ts`, `*.dom.test.ts`); `node --test` em `electron/` (`*.node-test.mjs`, `pnpm test:electron`).

Dívida conhecida, travada por `scripts/testing/file-size-ratchet.test.ts`:

- `src/state/store.tsx` tem 3.240 linhas e `electron/main.mjs` tem 3.107.
- Componentes acima de 1.000 linhas: `src/components/ComputerPanel.tsx`, `src/components/Sidebar.tsx`, `src/components/RoutineCalendarPage.tsx`, `src/components/LocalComputerSection.tsx`, `src/components/ChatView.tsx`, `src/components/PhoneSetupFlow.tsx`, `src/components/CursorAvatar.tsx`, `src/components/ChatMarkdown.tsx`.
- Pastas planas grandes (`src/components/`, `src/lib/`) e 24 páginas `*-preview.html` de protótipo na raiz do repositório.

## Trabalho vigente e índices

Mudança 2026-12-12-19: os avatares dos bots são os 18 da coleção Estação Ipê, com artes e manifestos em `src/assets/bot-avatars/estacao-ipe/` e movimento em `src/lib/ipe-motion/`. `BotAvatar`, em `src/components/Avatar.tsx`, escolhe entre a foto e o personagem. `CursorAvatar.tsx` ficou só para as telas institucionais, até a mudança 2026-12-12-23. Para criar um avatar, siga o [guia](guia-avatares.md). Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-13-04, dados por pessoa: [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) e [spec](../servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md); regras visuais no [DESIGN.md](../../../DESIGN.md) §17 e galeria em `people-preview.html`.

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). O passo 1 é só documentação; o desktop muda nos passos 6a e 6b, e a interface no 7.

Nenhuma ADR própria deste contexto. Entregue: 2026-12-10-08, rebranding MegaDmz ([spec](specs/2026-12-10-rebranding-megadmz.md), [plano](plans/2026-12-10-rebranding-megadmz.md), [relatório](../../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/report.md)). Mudança entregue: 2026-12-09-01, remoção da menção à licença na tela Sobre (commit `76be2af`). Entregue: 2026-12-09-04, estado `manual` do atualizador (commit `f4ce0fe`, [relatório](../../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/report.md)). Entregue: 2026-12-09-05, telemetria das telas e do desktop sem destino (commit `b7dbd3a`). Estado de todas no [registro de mudanças](../../changes/README.md).

<!-- unidades: src/ electron/ public/ -->
