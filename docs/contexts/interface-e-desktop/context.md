# Interface

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `interface-e-desktop` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Entrega tudo o que a pessoa vê e toca: o app React de chat e os assets estáticos, servidos pelo servidor ao navegador. O app não guarda regra de negócio do servidor: envia comandos por HTTP e recebe o estado ao vivo por um stream (WebSocket num navegador pareado direto, senão SSE). O nome e o slug `interface-e-desktop` ficam porque renomear a pasta é do passo 7 da 2026-12-14-26; o contexto não tem mais desktop.

**Sem desktop.** Pela decisão de 2026-12-18 ([sem desktop e celular](../../changes/decisions.md#sem-desktop-e-celular)), o produto é o servidor com a interface web (e o CLI). O shell Electron, a ponte `window.ogb`, as capabilities, o instalador do Windows e o empacotamento saíram da árvore pelo passo 6 da [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md); a pasta `electron/` não existe mais e `scripts/testing/no-desktop-ratchet.test.ts` impede que volte. Sobram em `src/` leitores de `window.ogb` (`src/lib/desktop.ts`, `src/types/ogb.d.ts` e `src/types/desktop-bridge.d.ts`) que, num navegador, só recebem a resposta "sem ponte"; a catraca deixa a contagem só descer e o passo 7 os tira.

**Um modo só.** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), a interface fala sempre com um servidor da empresa: não há servidor embutido nem rail (`rail.html` saiu). As telas que ainda carregam rastros do modo local saem no passo 7.

Fica fora: o estado canônico de conversas, threads e turnos ([Servidor e conversas](../servidor-e-conversas/context.md)); drivers e o contrato das ferramentas de agente ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); protocolos de relay, telefone e Cloud ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)); empacotamento, atualização e CI ([Distribuição e operação](../distribuicao-e-operacao/context.md)).

## Linguagem e invariantes

- **Lugar (place):** servidor ou Cloud para onde a interface aponta (`src/lib/place*.ts`, `src/lib/places*.ts`). A lista vinha do rail do desktop; sem ele (`src/lib/places.ts` lê o estado de `desktop-bridge`) ela fica vazia, e o que sobra do conceito é do passo 7.
- **Studio:** a organização como árvore num mapa, página inicial do app (`src/components/studio/`, `src/lib/studio/`; mudança 2026-12-27-86, [spec](specs/2026-12-27-studio-como-pagina-inicial.md)).
  - O dado vem de `GET /api/studio` ([Servidor e conversas](../servidor-e-conversas/context.md)) e dos sinais ao vivo; a tela não infere o que a leitura não trouxe, e os gestos só oferecem o que `can` permite. A atividade vem de `/api/team-map`, só com o mapa à vista.
  - `activeView: "studio"` é o mapa sem conversa; `"chat"` continua sendo “há conversa na tela”, com o mapa ao lado quando cabem os dois (`StudioShell.tsx`). Abrir um bot abre a conversa principal dele.
  - A câmera vive fora do React (`camera.ts`); entram no DOM só os nós perto da tela, no máximo 200 (`visible.ts`), e as linhas são cortadas na região em volta dela (`curves.ts`).
  - **Nova pessoa** (2026-12-27-90), no menu da empresa, do setor e de Outras pessoas, convida com setor, papel e canais; o envio é o sim a tudo o que a janela diz.
  - **Pessoas no mapa** (2026-12-27-90): o mapa diz com palavras o papel, inclusive “recebe o que o bot não resolve” no lugar sob o bot de recurso, a conta convidada e o estado de cada canal; Outras pessoas nasce fechado, e o lugar sob o bot é folha.
  - O simples mostra empresa, setores, bots e pessoas; o avançado, também os recursos e as visões Recursos e Ligações. Linha é permissão; só a Atividade desenha o repasse em andamento e na fila.
  - Ficam no navegador só ids abertos, zoom e área, por ambiente e pessoa.
- **Sidebar:** a coluna de ícones de 56 px (`src/components/studio/StudioRail.tsx`) e a lista de bots e threads, que ela abre ao lado e fica aberta até ser fechada (`src/components/Sidebar.tsx`, `src/lib/sidebar-*`). Abaixo de 768 px não há coluna: a inicial é a lista por equipe, e o mapa fica a um toque.
- **Grupos na interface:** a barra mostra a árvore de grupos e as pastas pessoais, sem cabeçalho de departamento; no Studio o grupo é um setor da árvore, com os bots sem grupo sob a empresa, e levar um bot a outro setor mostra ganhos e perdas antes de aplicar, com desfazer; Automações e Meu trabalho filtram por grupo (`src/components/GroupFilterSelect.tsx`); a administração fica em Ajustes → Grupos (`src/identity/GroupsPage.tsx`).
- **Pedir ao bot pelo Studio** (2026-12-27-91): sob a mensagem fica a etiqueta “Sobre …” com o que estava selecionado. O que o bot mudou a pedido da pessoa aparece no mapa e na lista com contorno e “Mudou agora” (no nó aberto, no próprio cartão), e um aviso por pedido diz o que mudou, com “Desfazer” e “Ver no mapa”. Na conversa, o que se aplicou na hora, e o cartão de estrutura respondido com sim que se desfaz, são uma linha com “Desfazer”.
- **Room feed e room panel:** feed e painel de uma sala (`src/components/room-feed/`, `src/components/room-panel/`). Os dados da sala abrem num painel próprio no lugar do dela (`RoomDataPanel`), pelo cartão do resultado (nos dois modos) ou pela linha “Dados” do painel, um bot por vez e sem trocar a conversa selecionada (2026-12-22-07). Com esse painel aberto, a mensagem escrita na sala leva o resultado olhado ao bot dono dele, e só a ele (`server/data/room-viewing.ts`).
- **Inbox:** itens que pedem atenção (`src/components/inbox/`, `src/state/inbox.ts`).
- **Ficha e nós do bot** (2026-12-27-87, [spec](specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md)): um bot se configura no mapa do Studio. A ficha (`src/components/studio/card/`) tem o que é do bot; o que ele tem (ferramentas, memória, pastas, skills, rotinas, ligações) abre em nós no próprio mapa (`studio/nodes/`), um aberto por bot; no celular, a ficha é página inteira. A ficha lista as conexões, cada uma com a origem em palavras, com chave só para quem pode, e o que falta, com “Conectar”; o “+” do setor abre uma janela curta que diz o que o bot novo vai poder usar; o mapa avisa pedidos abertos só a quem configura o bot; o painel de computador de um bot sem computador diz que falta conectar, sem criar nem acordar máquina (2026-12-27-89). O nó de um setor tem nome, pessoas, responsáveis, coordenação, bot de recurso, instruções e padrões; o da empresa, instruções gerais, padrões para novos bots, ligações, alcance entre grupos e a política de canais. O resto do setor fica em Ajustes → Grupos. Cada coisa pede a mesma permissão que a tela anterior pedia; a tela desenha `can` e não calcula permissão. Os corpos vêm de `src/components/bot-settings/`; a janela e o painel antigos de configuração saíram; em `src/components/bot-panel/` ficam peças que a ficha e os nós usam.
- **Mudanças com consequência no mapa** (2026-12-27-88, [spec](specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md)): o que dá ou tira acesso mostra ganhos e perdas (concedido, encaminhado, atribuído) antes do sim, e a prévia se refaz se algo mudar. Setor entra em setor arrastando ou por “Mover para”; ferramenta solta num setor, na empresa ou num bot vira a liberação do recurso (`release_resource`). A ligação se puxa de um nó a outro, ou por “Link to…”; o servidor diz os destinos e o motivo dos recusados. Grupo novo aparece “em montagem”, com o que falta, e se ativa pelo nó, pela lista ou pela página do grupo. O topo tem **Histórico** (`StudioHistory.tsx`): mudanças da mais nova para a mais antiga, filtradas pelo nó em foco, com desfazer por linha. O cartão de um bot que já não desfaz leva à linha da mudança.
  - O nó de canal (`src/components/studio/channels/`) conecta e pareia, lista contatos e grupos, faz a conversa de teste, vincula a conta da própria pessoa e diz quem o conectou; canal novo nasce pelo nó do setor, da empresa ou “Canais” do bot. Cada ligação mostra os gatilhos dela, com estado, quem responde e, quando o gatilho deixou de falar num grupo, desde quando e por quê (2026-12-27-99). O canal de evento é um nó da mesma família: endereço só ao abrir, para onde vai, filtro em frase e “Editar filtro”, que abre o editor no passo dele sem sair do Studio.
  - Com a linha única ligada, o topo do Studio ganha **Demandas** (o quadro da pessoa, do bot ou do setor) e **Operação** (as linhas, sem o texto até o clique). Quem assumiu uma linha responde dali pelo canal.
- **Provedores:** o cartão de cada IA em Configurações → IA guarda o token do Claude ou a chave e o endereço, só de escrita (`src/components/ProviderKey.tsx`), e mostra por que ela não roda; avisa do login em arquivo no servidor e, com a caixa desligada, não aceita o token (2026-12-14-27).
- **Cartão Capacidades:** as chaves do que o bot faz, com o uso de 30 dias e o que se perde ao desligar, no lugar dos grupos de ferramentas (`src/components/bot-settings/CapabilitiesCard.tsx`). Nos modos Simples e Avançado; o peso em tokens, só no Avançado.
- **Perfis de capacidades:** escolha e ajuste no cartão do bot e, para vários bots, em Configurações > Você e seus bots (`src/components/settings/CapabilityProfilesSettings.tsx`), só para `bots.manage`. A tela só oferece perfil medido; um não medido em uso mostra só a saída ([spec](../provedores-e-ferramentas/specs/2026-12-22-catalogo-de-capacidades.md)).
- **Ligações entre agentes:** a lista (`src/components/agent-links/`) aparece no nó Ligações do bot, no Studio (menu do bot e da empresa, nos dois modos, e visão Ligações do avançado) e na página do grupo. A ligação da administração traz a marca “Da administração”, na lista e na linha do mapa; nela, assumir, ampliar e retomar pedem confirmação (2026-12-27-88). O ajuste da instalação fica em Ajustes → Segurança. A tela só oferece o que o servidor devolveu em `actions` e nos candidatos; entre agentes de pessoas não há botão que crie, aceite ou desfaça ([Servidor e conversas](../servidor-e-conversas/context.md)).
- **Transcript:** a conversa renderizada (`src/lib/transcript-*`).
- **Dados por pessoa:** a interface está sempre no modo servidor, em que os dados são separados por pessoa (2026-12-14-26, passos 4b e 7); `src/state/per-person.ts` já saiu e restam só as simulações de `usePerPerson` em alguns testes de tela. As superfícies de pessoa não perguntam a `config.team`, que fica para o que é do Cloud. Nelas:
  - a lista de conversas de um bot traz só as da pessoa, sem o seletor “Só eu” / “Equipe” e sem conversa compartilhada;
  - aparecem a faixa de pessoas com presença, as menções a pessoas nas salas, “Precisa de você” e o “Sobre você” de cada uma, com iniciais no lugar da foto;
  - o dono do bot é mostrado e trocado pelo menu do bot, só por quem tem `bots.manage` (`src/components/TeamOwner.tsx`);
  - “Quem pode ver”, nas configurações do bot, é o nível de “Todos” e a lista de níveis por pessoa, só para `bots.manage`; cada pessoa aparece com o maior entre o de “Todos” e o dela, como o servidor conta (`src/components/bot-settings/PersonAccessSection.tsx`);
  - não aparece nenhum controle de compartilhar bot ou conversa, nem o pedido de acesso;
  - um bot sem conversa da pessoa abre vazio, e só convida a escrever quem pode conversar (`src/components/ChatEmptyState.tsx`);
  - quem só vê um bot, ou o gerencia sem ler as conversas dele (`settingsOnly` na cópia do bot), não recebe oferta de conversa: a regra é `canChat` (`src/lib/can-chat.ts`), e no lugar do campo de mensagem há uma linha que diz o porquê (2026-12-14-30).
- **Atualização manual:** a origem de atualização é `none` (ver [Distribuição e operação](../distribuicao-e-operacao/context.md)). Configurações → Atualizações mostra `settings.updates.manual`, sem botão nem switch automático; a linha do servidor mostra `sidebar.update.manual` quando `/api/updates/check` responde `manual: true`.

Invariantes:

- A interface não infere suporte pela plataforma, pelo user agent ou pela presença de uma ponte: onde um recurso depende do ambiente, ela pergunta ao servidor ou degrada para a resposta "indisponível" ([CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Platform rules).
- A marca é a da MegaDmz: skins `midnight` (Marinho) e `daylight` (Marfim) em `src/lib/skins.ts`, texto em Avenir Next ou Arial sem fonte embutida, e ícones do PWA gerados de `src/assets/brand/*.svg` por `src/assets/brand/render.mjs`, junto da assinatura do web. As regras visuais estão no [DESIGN.md](../../../DESIGN.md).
- Existem só dois idiomas na interface: `en` (catálogo-base, fonte em `src/locales/en.json`, fallback universal) e `pt-br` (`pt-*` vai para ele). Cada tradução fica presa ao hash do inglês em `src/locales/source-hashes.json`, e `pnpm i18n:check` falha se o hash ficar defasado ([docs/localization.md](../../localization.md), [ADR 0008](../../architecture/decisions/0008-idiomas-da-interface.md)). Um terceiro idioma exige decisão nova.
- Esconder um controle não é a proteção: o servidor recusa o mesmo pedido, e o cliente nunca recebe a conversa de outra pessoa.
- Mudanças de interface seguem o [DESIGN.md](../../../DESIGN.md) e são conferidas em Marinho e Marfim, em largura ampla e estreita.

## Dados e segurança

Possuídos:

- Estado do cliente em `src/state/store.tsx` e 50 módulos em `src/state/` (fila otimista de envio, prefetch de threads, inbox, status de turno). Preferências de tela ficam em `localStorage`; não há IndexedDB.

Telemetria: o build não tem destino de eventos de uso (`ANALYTICS_TARGET = null` em `src/lib/analytics-target.ts`). As telas não carregam o `posthog-js`, e nada é enviado: nem etapas de abertura nem check-in diário, nem ids para eles. O switch de dados de uso continua valendo para ícones de sites e o pedido aos engines para desligarem a própria telemetria. `scripts/testing/upstream-analytics-key.test.ts` impede a chave do PostHog do projeto de origem em todo o repositório. Sem biblioteca de times no build (`repositoryUrl: null`), a galeria de modelos diz isso e esconde o link do repositório.

Consumidos: snapshot inicial e frames ao vivo do servidor; nenhum dado de conversa é fonte de verdade no cliente. Credenciais nunca aparecem em log, captura ou argumento de processo.

## Contratos e relações

- **Leitores da ponte (a sair):** `src/lib/desktop.ts` e os tipos `src/types/ogb.d.ts` e `src/types/desktop-bridge.d.ts` ainda existem, sem o shell que os alimentava; num navegador devolvem "sem ponte" (passo 7).
- **Casca da página do bot:** o servidor entrega `GET /app-frame-shell` (`shared/app-frame/shell.ts`, `server/static-files.ts`), com `frame-src 'none'`; o app a enquadra e ela enquadra o `srcdoc` da página, de modo que a página não navega sozinha no navegador (mudança 2026-12-19-01, [spec](specs/2026-12-19-guarda-da-pagina-do-bot.md)).
- **HTTP:** `src/state/api.ts` (erros, leituras em segundo plano, Cloud dormindo) e `src/lib/relay-server.ts`.
- **Stream ao vivo:** `src/lib/live-events.ts` (caminho `/api/events`, fases de conexão) e `src/lib/websocket-events.ts`; indicador em `src/components/LiveConnectionStrip.tsx`.
- **Frames consumidos:** `ServerFrame` de `packages/phone-protocol/src/wire.ts`, reexportado por `shared/wire.ts` (`hello`, `message`, `message.patch`, `thread`, `bot`, `routine`, `notify`, entre outros), mais os eventos de runtime de `packages/phone-protocol/src/runtime-events.ts` que chegam dentro do frame `runtime`.
- **Dependência invertida conhecida:** o servidor importa módulos de `src/`: `src/lib/composer-attachments.ts`, `src/lib/citations.ts`, `src/lib/receipts.ts`, `src/lib/peer-message.ts` e os catálogos `src/locales/*.json` (via `server/server-lines.ts` e `server/server-line-packs.ts`). Nenhum contrato aceito define essa direção.

## Operação e implementação

Pontos de entrada:

- `index.html` → `src/main.tsx` → `src/App.tsx`.
- Páginas de protótipo `*-preview.html` na raiz, cada uma com o `src/*-preview.tsx` dela (18 delas).
- Desenvolvimento: `pnpm dev` (Vite) e `pnpm dev:server` (servidor de desenvolvimento).

Organização:

- `src/components/`: cerca de 540 arquivos de componente soltos na raiz (fora os testes) e 25 subpastas por tela (`src/components/bot-settings/`, `src/components/bot-panel/`, `src/components/settings/`, `src/components/inbox/`, `src/components/room-feed/`, `src/components/room-panel/`, `src/components/onboarding/`, `src/components/routines/`, `src/components/published-apps/`, `src/components/skill-burger/`, `src/components/automations/`, `src/components/cloud-buy/`, entre outras).
- `src/lib/`: plano, agrupado por prefixo (`bot-*`, `cloud-*`, `room-*`, `app-*`, `team-*`, `live-*`, `sidebar-*`, `place-*`, `browser-*`, `computer-*`, `composer-*`, `transcript-*`).
- Outras pastas: `src/hooks/`, `src/identity/` (telas de conta do modo servidor), `src/assets/`, `src/types/`, `src/testing/`; assets do PWA em `public/`.

Testes: Vitest colocalizado em `src/` (`*.test.ts`, `*.dom.test.ts`).

Dívida conhecida, travada por `scripts/testing/file-size-ratchet.test.ts`:

- `src/state/store.tsx` tem 3.162 linhas.
- Componentes acima de 1.000 linhas: `src/components/ComputerPanel.tsx`, `src/components/Sidebar.tsx`, `src/components/RoutineCalendarPage.tsx`, `src/components/LocalComputerSection.tsx`, `src/components/ChatView.tsx`, `src/components/PhoneSetupFlow.tsx`, `src/components/CursorAvatar.tsx`, `src/components/ChatMarkdown.tsx`.
- Pastas planas grandes (`src/components/`, `src/lib/`) e 18 páginas `*-preview.html` de protótipo na raiz do repositório.

## Trabalho vigente e índices

Mudança 2026-12-12-19: os avatares dos bots são os 18 da coleção Estação Ipê, com artes e manifestos em `src/assets/bot-avatars/estacao-ipe/` e movimento em `src/lib/ipe-motion/`. `BotAvatar`, em `src/components/Avatar.tsx`, escolhe entre a foto e o personagem. `CursorAvatar.tsx` ficou só para as telas institucionais, até a mudança 2026-12-12-23. Para criar um avatar, siga o [guia](guia-avatares.md). Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-13-04, dados por pessoa: [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) e [spec](../servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md); regras visuais no [DESIGN.md](../../../DESIGN.md) §17 e galeria em `people-preview.html`.

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). O desktop já saiu (passo 6); a interface perde os rastros do modo local no passo 7.

Nenhuma ADR própria deste contexto. Entregue: 2026-12-10-08, rebranding MegaDmz ([spec](specs/2026-12-10-rebranding-megadmz.md), [plano](plans/2026-12-10-rebranding-megadmz.md), [relatório](../../../.superpowers/sdd/2026-12-10-08-rebranding-megadmz/report.md)). Mudança entregue: 2026-12-09-01, remoção da menção à licença na tela Sobre (commit `76be2af`). Entregue: 2026-12-09-04, estado de atualização manual (commit `f4ce0fe`, [relatório](../../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/report.md)). Entregue: 2026-12-09-05, telemetria das telas sem destino (commit `b7dbd3a`). Estado de todas no [registro de mudanças](../../changes/README.md).

<!-- unidades: src/ public/ -->
