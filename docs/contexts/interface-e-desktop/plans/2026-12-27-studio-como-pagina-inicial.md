# Plano — Studio como página inicial (2026-12-27-86)

Mudança [2026-12-27-86](../../../changes/registro/2026-12-27-86.md). [Spec](../specs/2026-12-27-studio-como-pagina-inicial.md). **Aprovado em 2026-12-27 pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** As decisões P1 a P5 estão na spec.

**Objetivo:** a organização como árvore navegável na página inicial, com o chat ao lado. A linha única entra desligada e é ligada no último passo do roadmap.

**Arquitetura:** `src/lib/studio/` guarda funções puras (árvore, disposição, níveis, foco, acontecimentos) e `src/components/studio/` desenha. A câmera vive fora do React. O dado vem de `GET /api/studio` (85) e dos sinais ao vivo que o cliente já recebe. O chat, a lista e os diálogos atuais são reaproveitados.

**Regras de todas as fatias:** TypeScript e React, sem dependência nova. Teste vermelho antes, com a saída lida. `src/state/store.tsx`, `Sidebar.tsx`, `ChatView.tsx` e `server/index.ts` não crescem: código novo em arquivo próprio. `src/components/node-canvas/` não muda (o editor de fluxo o usa). Texto por `t()`, em `en.json` e `pt-br.json` (`pnpm i18n:check`). Só tokens, com `ms-`/`me-`/`start-`/`end-`. Toda animação tem a versão de movimento reduzido. Exemplos de teste com processos diferentes. Verificação: testes dos arquivos tocados e dos que os importam, um lote pequeno por vez, `pnpm typecheck` e `pnpm lint`. Commits `feat(interface-e-desktop): … (2026-12-27-86)`.

Marcas de arquivo disputado, um dono por vez: **[app]** `src/App.tsx`; **[store]** `src/state/store.tsx`; **[sb]** `src/components/Sidebar.tsx`; **[chat]** `src/components/ChatView.tsx`; **[css]** `src/styles.css`; **[loc]** catálogos; **[ds]** `DESIGN.md`; **[srv]** arquivos da 82 no servidor.

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| S1 árvore e disposição | — (contrato da 85 já na `main`) | — |
| S2 câmera e gestos | — | — |
| S3 nós e níveis de detalhe | S1, S2 | loc css |
| S4 foco, visões e linhas | S3 | loc |
| S5 teclado, busca e minimapa | S3 | loc |
| S6 estado, balões e gestos do mascote | S1 | loc css |
| S7 leitura ao vivo | S1; F5 e F6 da 85 na `main` | — |
| S8 página inicial e chat ao lado | S3, S7 | app store loc |
| S9 coluna de ícones e lista | S8 | app sb loc |
| S10 barra de mensagem e resumo | S8 | loc |
| S11 celular | S8, S9 | app loc |
| S12 arrumar e mover | S4, S8; F10 da 85 na `main` | loc |
| S13 paridade do mapa atual | S4, S8 | loc |
| S14 conversa principal, "⋯" e "Em andamento" | S8 | chat loc |
| S15 retirada do mapa antigo | S9 a S13 (P2) | app store loc |
| S16 medição, `DESIGN.md` e fechamento | todas acima | ds |
| Ligar a linha única (último passo do roadmap) | 86 na `main`; P15 da 82 e P15 da 81 | srv loc |

**Em paralelo:** S1 e S2 no primeiro dia. Depois da S3, S4, S5 e S6 têm arquivos próprios; só os catálogos se tocam, e uma delas por vez os junta. Depois da S8, S10, S12, S13 e S14 rodam juntas com a mesma regra; S9, S11 e S15 dividem `App.tsx` e vão em sequência. Todas ficam na branch até a S14, porque só com a S12 e a S13 nada do mapa atual falta.

**Antes da S8 nada aparece ao usuário:** S1 a S7 são módulos sem ligação com o app, conferidos por `studio-preview.html` (padrão das outras páginas de prévia), com dados fictícios.

**Com a 84 em paralelo:** ela disputa os catálogos e, ao ligar a linha única, `server/index.ts`. O Chefe dá a vez.

## Tarefas

### S1 — Árvore e disposição

- **Arquivos:** `src/lib/studio/{tree,layout,opened}.ts` e testes (novos); `src/lib/studio/fixtures.ts` (30, 300 e 1.200 nós).
- **Consome:** `StudioView`, `parseNodeId`, `STUDIO_ROOT` de `shared/studio.ts`.
- **Produz:** `buildTree(view: StudioView): StudioTree`; `TreeNode = { key: string; id: string; kind: string; name: string; parent: string | null; children: string[]; level: number; side?: "left" | "right" }`, em que `key` é o lugar (`<pai>/<id>`) e `id` o nó; `openedByDefault(tree, limit = 60): ReadonlySet<string>`; `layoutTree(tree, opened, sizeOf: (node: TreeNode) => Size): StudioLayout`; `StudioLayout = { boxes: ReadonlyMap<string, Box>; edges: { from: string; to: string }[]; bounds: Box }`; `loadOpened(scope)` e `saveOpened(scope, choice)`, com `scope` de ambiente e pessoa.
- **Teste vermelho:** pessoa em dois setores tem duas `key` e um `id`; bot sem grupo fica sob a empresa; `kind` desconhecido vira nó; lugar com pai ausente fica sob a empresa, e ciclo não trava; ordem e lado gravados são respeitados, e sem lado vai para o mais curto; nenhuma caixa se sobrepõe com 1.200 nós; a mesma entrada dá a mesma saída; a abertura inicial para em 60 e nunca abre itens de bot; `localStorage` ilegível cai no padrão; só ids são gravados.

### S2 — Câmera e gestos

- **Arquivos:** `src/lib/studio/{camera,visible}.ts`, `src/components/studio/{StudioCanvas.tsx,use-camera-gestures.ts}` e testes (novos).
- **Produz:** `createCamera(initial): Camera`, com `get()`, `set(view, { animate? })`, `zoomAt(point, factor)`, `fit(box)`, `subscribe(listener)`; `View = { x: number; y: number; scale: number }`; `MIN_SCALE = 0.26`, `MAX_SCALE = 1.7`; `visibleKeys(layout, view, viewport): string[]`, com teto `MAX_DRAWN = 200`.
- **Teste vermelho:** dez movimentos dentro da mesma área não redesenham componente nenhum (contagem de `src/testing/render-counts.ts`); o ponto sob o cursor fica parado no zoom; pinça com dois ponteiros aproxima no ponto médio, e soltar um dedo não salta; roda com Ctrl aproxima e sem Ctrl desloca; `fit` respeita os limites; movimento reduzido não anima; clique depois de arrastar o fundo não seleciona.

### S3 — Nós e níveis de detalhe [loc] [css]

- **Arquivos:** `src/lib/studio/detail.ts`; `src/components/studio/{StudioTreeView,CompanyNode,UnitNode,BotNode,PersonNode,ItemNode,PlainNode}.tsx` e testes (novos); `studio-preview.html`, `src/studio-preview.tsx`.
- **Consome:** S1, S2, `BotAvatar surface="map"`, `useAdvancedMode`.
- **Produz:** `detailAt(scale: number, previous: Detail): Detail`, com `Detail = 1 | 2 | 3 | 4`, limiares 0,5, 0,78 e 1,16 e folga 0,03; `sizeAt(detail): (node: TreeNode) => Size`; `kindsFor(advanced: boolean, look: StudioLook): (kind: string) => boolean` (P4); `StudioLook = "structure" | "resources" | "links" | "activity"`.
- **Teste vermelho:** 0,51 → 0,49 não troca o nível, e 0,46 troca; o texto de cada nível tem 12 px ou mais no menor zoom dele (calculado, por nível); trocar de nível mantém o ponto sob o cursor; ramo fechado à mão não reabre com zoom, e "Seguir o zoom" esquece; `withheld` diz que não vê, sem contagem; `unavailable` oferece tentar de novo; origem aparece por palavra; item não tem chave; simples não mostra itens; nome de 80 letras não vaza.

### S4 — Foco, visões e linhas [loc]

- **Arquivos:** `src/lib/studio/{focus,lines}.ts`, `src/components/studio/{StudioLines,StudioTopBar,FocusPath}.tsx` e testes (novos).
- **Produz:** `focusOf(tree, links, id): { path: string[]; lit: ReadonlySet<string> }`; `drawnLinks(view, tree, opened, look, focus, inUse): DrawnLink[]`, com `DrawnLink = { from: string; to: string; count: number; state: string; inUse: boolean }`.
- **Teste vermelho:** o foco acende caminho, filhos e bots ligados; pessoa em dois lugares acende nos dois; três ligações entre dois setores fechados são uma com contagem 3, e abrir um lado as reparte; ligação dentro do mesmo setor fechado não aparece; fora de Ligações só as do foco e a em uso; ligação com ponta fora da leitura não é desenhada nem contada; estado da ligação tem palavra e traço, não só cor; o que esmaece continua acessível.

### S5 — Teclado, busca e minimapa [loc]

- **Arquivos:** `src/lib/studio/{keys,search}.ts`, `src/components/studio/{StudioSearch,StudioMinimap}.tsx` e testes (novos).
- **Produz:** `nextKey(tree, opened, from: string, key: string): string | null`; `findNodes(tree, text): string[]`.
- **Teste vermelho:** uma parada de Tab; setas seguem o desenho, inclusive no lado esquerdo e em RTL; o nó focado fora da área entra nela e no DOM antes do foco; `aria-level`, `aria-posinset` e `aria-setsize` contam a árvore, não o DOM; Esc fecha barra, prévia e seleção nessa ordem; busca sem acento acha com acento, abre o ramo e centraliza; digitar na busca não aciona `+`, `-` nem `0`; minimapa só com a árvore maior que a tela, e fora da ordem de Tab.

### S6 — Estado, balões e gestos do mascote [loc] [css]

- **Arquivos:** `src/lib/studio/{bot-state,happenings,idle}.ts`, `src/components/studio/{BotStateMark,Balloon}.tsx` e testes (novos).
- **Consome:** `ipeStatus`, `useTurnLive`, `useHasLiveReply` e a prévia de linha da barra atual.
- **Produz:** `botState(bot, live): BotState`; `BotState = "ready" | "thinking" | "writing" | "working" | "waiting-bot" | "needs-you" | "done" | "failed" | "paused"`; `happeningOf(before: BotState, after: BotState, context): Happening | null`; `shownBalloons(all, visible, max = 3): Happening[]`; `nextIdle(visible, now, random): { id: string; at: number } | null`, de 20 a 40 s.
- **Teste vermelho:** cada linha da tabela de balões da spec, com a duração; a leitura inicial e a reconexão não geram balão; quatro acontecimentos mostram três, na ordem da spec; três pontinhos só em `writing`; balão some do nível 2 para baixo e a marca fica; `settingsOnly` não mostra texto de conversa; segredo na primeira linha sai limpo; um gesto por vez, nunca com a aba escondida nem com movimento reduzido; dois estados nunca diferem só pela cor.

### S7 — Leitura ao vivo

- **Arquivos:** `src/lib/studio/use-studio.ts`, `src/lib/studio/use-map-activity.ts` e testes (novos).
- **Consome:** `GET /api/studio`, quadro `{ kind: "studio" }` por `listenLiveFrames`, `/api/team-map`, `studioViewSchema`.
- **Produz:** `useStudio(): { view: StudioView | null; status: "loading" | "ready" | "stale" | "failed"; reload(): void; hold(): () => void }`; `useMapActivity(shown: boolean): TeamMapSnapshot`.
- **Teste vermelho:** 304 mantém o mesmo objeto; três quadros em 50 ms são uma leitura; falha depois de uma leitura boa mantém a última e dá `stale`; quadros perdidos releem; com `hold` ativo a leitura nova espera e entra ao soltar; resposta antiga que chega depois é descartada; fora do esquema é `failed`, sem quebrar o app; com o mapa escondido `/api/team-map` não é chamado.

### S8 — Página inicial e chat ao lado [app] [store] [loc]

- **Arquivos:** `src/components/studio/{StudioPage,StudioShell}.tsx`, `src/lib/studio/{home,panes}.ts` e testes (novos); `src/App.tsx`, `src/state/store.tsx`, `src/components/lazy-screens.tsx`, `src/lib/{crash-area,place-view}.ts`, `src/state/new-chat.ts`.
- **Produz:** `activeView: "studio"` no lugar de `"team-map"` e a ação `showStudio` no de `showTeamMap`; `homeFor(bots, viewer, saved): { view: "studio" } | { view: "chat"; botId: string }`; `panesFor(width, { chat, expanded, sidePanel, rail, list }): { map: boolean; chat: number | "full" | null }`, com chat 440 e mapa 480.
- **Teste vermelho:** abre no Studio sem chat; quem conversa com um bot só abre com ele, e bot que a pessoa só vê não conta; recarregar a aba volta ao que estava; link e aviso de conversa abrem o chat com o mapa atrás; em 1440 cabem os dois, em 1024 com a lista aberta o chat toma o lugar; painel lateral toma o do mapa e fechar o devolve com a mesma câmera; fechar o chat volta ao mapa com o bot selecionado; **com o chat ao lado e expandido, lido, presença, aviso e anexo seguem como hoje, e com o chat fechado a conversa não é marcada como lida**; falha ao carregar o mapa deixa o chat usável.

### S9 — Coluna de ícones e lista [app] [sb] [loc]

- **Arquivos:** `src/components/studio/StudioRail.tsx`, `src/lib/studio/bot-list-open.ts` e testes (novos); `src/App.tsx`, `src/components/{Sidebar,SidebarFooterNav,SidebarProfileMenu}.tsx`, `src/lib/sidebar-shortcut-order.ts`.
- **Produz:** `useBotListOpen(): [boolean, (open: boolean) => void]`, lembrado no navegador.
- **Teste vermelho:** pastas, fixados, arquivados, busca e menus da lista passam nos testes atuais; aberta, continua aberta ao trocar de bot; fechada, o botão tem ponto sem número e nome acessível que diz o motivo; ⌘1 a ⌘9 seguem a última ordem mostrada com a lista fechada; as âncoras `data-tour` do primeiro uso existem na coluna; na primeira vez a lista vem fechada (Q3), e a preferência antiga de largura da barra não a abre.

### S10 — Barra de mensagem e resumo do envio [loc]

- **Arquivos:** `src/components/studio/{StudioComposer,SendSummary}.tsx`, `src/lib/studio/{send-target,send-summary}.ts` e testes (novos). Reusa `src/lib/map-composer.ts` e `src/lib/default-bot.ts`.
- **Produz:** `sendTarget(text, selection, bots, viewer): { botIds: string[]; why: "tagged" | "selected" | "main"; about: string[] }`; `SendLine = { botId: string; threadId: string; state: "sent" | "queued" | "writing" | "answered" | "failed"; line?: string }`.
- **Teste vermelho:** menção vence seleção, que vence o bot principal; setor selecionado sem menção vai ao principal com o nome dele no texto, removível; sem bot principal e sem destino, o envio fica desabilitado e diz o motivo; Esc e clicar fora com campo vazio fecham, e com texto só Esc fecha, guardando o rascunho; um bot abre a conversa e vários o resumo; uma falha entre três deixa duas linhas certas e uma com tentar de novo, sem reenviar às outras; bot sem `canChat` não é oferecido; `@everyone` e "parar" como hoje; nenhum atalho abre a barra.

### S11 — Celular [app] [loc]

- **Arquivos:** `src/components/studio/StudioList.tsx` e teste (novos); `src/App.tsx`, `src/components/SidebarPhoneBar.tsx`, `src/hooks/use-bot-list-drawer.ts`, `src/lib/phone-back.ts`.
- **Consome:** `StudioTree` da S1, `botState` da S6.
- **Teste vermelho:** abaixo de 768 px a inicial é a lista por equipe, com o mesmo estado do mapa; "Ver mapa" e "Ver lista" a um toque; voltar vai do chat para a lista ou o mapa de onde se veio, e da inicial sai do app; alvos de 40 px ou mais; girar o aparelho não perde o rascunho; a lista existe em toda largura e serve o leitor de tela.

### S12 — Arrumar e mover [loc]

- **Arquivos:** `src/lib/studio/{drag,change-api}.ts`, `src/components/studio/{MovePreview,NodeMenu,UndoNotice}.tsx` e testes (novos).
- **Consome:** `can` dos nós; `POST /api/studio/preview`, `/apply` e `/changes/:id/undo`; as operações `arrange` e `move_bot`.
- **Produz:** `dropAt(tree, layout, moving, point): Drop | null`, com `Drop = { kind: "arrange"; parent: string; after: string | null; side?: "left" | "right" } | { kind: "move"; unit: string | null; allowed: boolean; reason?: string }`.
- **Teste vermelho:** entre irmãos envia `arrange` e em outro setor pede a prévia, sem gravar; destino sem permissão diz o motivo e não envia; quem não arruma não inicia o gesto; ganhos, perdas e aviso oculto aparecem com o texto do servidor; 409 mostra a prévia nova e pede de novo; cancelar e Esc devolvem o nó; clique duplo em "Aplicar" envia uma vez; "Desfazer" recusado diz por quê; leitura nova no meio do gesto espera (`hold`); o mesmo caminho por menu e teclado.

### S13 — Paridade do mapa atual [loc]

- **Arquivos:** `src/components/studio/{ActivityExtras,BotScreen,UnitMenu}.tsx`, `src/components/studio/parity.dom.test.ts` (novos); reusa `map-computers.ts`, `map-browsing.ts`, `CanvasComputers.tsx`, `ComputerNode.tsx`, `AgentLinksDialog`, `GroupContext`, `GeneralContextDialog`, `TeamMemoryDialog`, `ModelPicker`.
- **Teste vermelho:** um caso por linha da matriz da spec, com o perfil que hoje tem a função e um que não tem. As telas de computador só são pedidas na visão Atividade, no nível 4 e com a chave ligada; nunca acordam um computador parado (`team-map-computers-ui.e2e`, adaptado).

### S14 — Conversa principal, "⋯" e "Em andamento" [chat] [loc]

- **Primeiro:** conferir que `GET /api/bots/:id/lines` devolve à pessoa a linha dela. Se não, parar e levar ao Chefe.
- **Arquivos:** `src/components/studio/LineSessions.tsx` e teste (novos); `src/state/thread-navigation.ts`, `src/state/team-chats.ts`, `src/components/{ChatView,ChatMoreMenu}.tsx`.
- **Produz:** `botOpensTo(bot): string`, sempre a conversa principal quando existe; `LineSessions({ botId })`.
- **Teste vermelho:** com a chave desligada, nada da linha única aparece e nenhuma rota `/lines` é chamada; ligada ou desligada, abrir um bot abre a principal nos dois modos, e um aviso de outra conversa abre a outra; "Nova conversa" e "Outras conversas" estão no "⋯" e ⌘T funciona (P5); com as abas ligadas, elas continuam; com a chave ligada: sem sessões, "Em andamento" não ocupa espaço; com sessões, mostra objetivo, situação e bloqueio, e marca o que está atrasado; 404 da rota não mostra erro.

### S15 — Retirada do mapa antigo [app] [store] [loc]

- **Só com a S13 verde (P2).** Refazer `git grep` antes de apagar; o que tiver outro uso fica.
- **Apaga:** `src/components/{TeamMapPage,TeamCanvas,MapComposer}.tsx`, `src/lib/{team-canvas,team-canvas-handoffs,group-map}.ts`, os testes só deles (`TeamMapPage.{edges,groups.dom,unread.dom}`, `TeamCanvas.{gestures,settle}.dom`, `team-canvas`, `team-canvas-handoffs`, `group-map`) e os textos `canvas.*` sem uso. Também `src/components/NewThreadHeaderButton.tsx`, sem uso desde a S14, com o que só ele usa: `useBotHasThreads` (`HeaderThreadTabs.tsx`), `botShowsTabs` (`thread-tabs.ts`) e os casos de teste deles. E os três que ficam sem uso com a retirada: `src/lib/cross-unit-handoff.ts`, o teste dele e `src/lib/team-canvas-computers.ts`; com eles, `teamComputersFor` (`map-computers.ts`) e `teamMapStatus`, `teamMapBotCount` e `TeamMapSection` (`team-map.ts`).
- **Fica:** `team-map.ts`, `map-composer.ts`, `map-computers.ts`, `map-browsing.ts`, `CanvasComputers.tsx`, `ComputerNode.tsx`, `GroupTree.tsx` e `node-canvas/`. De `ComputerNode.tsx` ficam `ComputerScreen` e `computerLabel`. `team-canvas-computers.test.ts` fica com os casos de `map-computers.ts`.
- **Ajusta:** `src/components/BotIdentityAvatars.test.ts`, `src/lib/faded-text.test.ts`, `lazy-screens.test.ts`, `scripts/ci-scope.mjs`, `scripts/testing/{ui-smoke-weights,vitest-shard-weights}.json`, `department-removal-ratchet.test.ts`, `team-canvas-ui.e2e.test.ts` e `team-map-everyone-ui.e2e.test.ts` (passam a abrir o Studio), `docs/verification/teams.md`.
- **Textos:** o que manda a pessoa ao “Team map” passa a mandar ao Studio, nos catálogos, no servidor, em `shared/`, no protocolo do celular e nos guias, com os testes que os fixam (Chefe, 2026-12-27).
- **Teste vermelho:** nenhuma importação dos arquivos apagados; `pnpm i18n:check` sem chave órfã; os e2e adaptados passam.

### S16 — Medição, DESIGN.md e fechamento [ds]

- **Arquivos:** `scripts/testing/studio-ui.e2e.test.ts`, `src/lib/studio/scale.test.ts` (novos); `DESIGN.md`; `docs/contexts/interface-e-desktop/context.md`; `docs/verification/studio.md`; registro, ledger e relatório.
- **Mede:** quadros por segundo ao navegar e tempo de abrir ramo com 30, 300 e 1.200 nós, contra os alvos da spec. Os números vão para o relatório; o teste guarda só o teto de nós no DOM. Abaixo do alvo com 300, parar e voltar à spec.
- **E2e:** abrir, conversar ao lado, enviar a três bots, mover com prévia, desfazer e celular.
- **DESIGN.md:** o texto aprovado na P3, sem outra mudança.

### Ligar a linha única — último passo do roadmap [srv] [loc]

- **Fora da entrega da 86.** Só depois do P15 da 82 e do P15 da 81.
- **Arquivos:** no servidor e na web, todo leitor de `features.singleLine` (refazer `git grep singleLine`) e os testes que a ligam ou a testam desligada. A lista de hoje e o roteiro que faz a retirada estão no ledger, seção S14.
- **Teste vermelho:** `singleLine` só aparece no teste de que uma configuração salva com a chave antiga carrega sem erro e a ignora; quadro, `lines`, `line_act` e o que a 81 pôs atrás da chave valem sem configurar nada; "Operadores" e "Em andamento" aparecem.
- **Goldens:** prompt e catálogo mudam por ligar a chave. A diferença é só a que a 82 e a 81 já aprovaram; qualquer outra para o passo.

## Pontos de atenção na revisão

1. Conversa marcada como lida com o mapa cobrindo o chat, ou o contrário (S8).
2. Rascunho perdido ao abrir painel, expandir, girar ou fechar a barra (S8, S10, S11).
3. Nome ou contagem que denuncie o que o servidor ocultou (S3, S4).
4. Foco do teclado num nó que saiu do DOM (S5).
5. Escolhas no navegador de uma pessoa aparecendo para outra que entra no mesmo aparelho (S1).

## Efeitos e segurança

- **Migração, dependências, serviços, provedores reais e subagentes:** nenhum.
- **Exclusão de arquivos:** só os da S15, com a S13 verde (P2). Confirmada pelo usuário em 2026-12-27. Pergunta do Chefe: “posso apagar os arquivos do mapa antigo na penúltima fatia da 86, depois que o teste de paridade provar que o Studio cobre tudo o que o mapa faz hoje?” Resposta: “Sim, pode.” `NewThreadHeaderButton.tsx` foi confirmado à parte, na mesma data. Pergunta do Chefe: “Posso apagar o arquivo do botão ‘+’ do cabeçalho, que ficou sem uso? É o NewThreadHeaderButton.tsx, mais o que só ele usa. […] Com o seu sim, ele entra na mesma fatia de retirada. Recomendo sim.” Resposta, a esta e a outra pergunta apresentadas juntas: “todas as recomendações aí.” `cross-unit-handoff.ts`, o teste dele e `team-canvas-computers.ts` foram confirmados depois, na mesma data. Pergunta do Chefe: “Ao preparar a retirada, a executora viu que três arquivos ficam sem nenhum uso depois dela e não estavam na lista que você confirmou: cross-unit-handoff.ts e o teste dele; team-canvas-computers.ts. Posso incluí-los na retirada? Recomendo sim […]. Sem o seu sim eles ficam.” Resposta, repassada pelo Chefe: “Prossiga com as recomendações”.
- **O que muda para quem usa:** a página inicial, a barra lateral, o "+" do chat e abrir na conversa principal, tudo na entrega. A linha única só aparece no último passo do roadmap. A ordem de bots guardada no navegador deixa de valer no mapa.
- **Git:** branch da mudança; push e pull request conforme o `AGENTS.md`. S1 a S7 podem entrar na `main` aos poucos. S8 a S14 mudam o que o usuário vê e entram juntas: separadas, a `main` perderia função do mapa entre uma e outra.
- **Entrada na `main`:** S8 a S14 e a paridade verdes com `features.singleLine` desligada e também ligada, em dois servidores.
- **Chave da linha única:** decisão do usuário em 2026-12-27. O Chefe apresentou: “A. O Studio vai à main com a chave ainda desligada; ligar e retirar a chave vira o último passo, depois da 82 e da 81 (recomendo). B. Separar em duas chaves e ligar a 82 sem a 81. C. Segurar o Studio até a 81 terminar.” Resposta, a esta e a outras duas perguntas apresentadas juntas: “Prossiga com as recomendações.” Vale a opção A.

## Verificação e entrega

Por fatia: os testes dela, os que importam os arquivos tocados e as catracas. Na tela, por fatia visível: Marinho e Marfim, simples e avançado, 1440 × 900, 1024 e 390 px, só teclado e movimento reduzido. No fim: os e2e de interface que passam pela barra ou pelo mapa (`git grep -l "Team map\|data-sidebar\|sidebar-bot-row" scripts/testing`), os da 82 e da 85, `pnpm check:contrast`, `pnpm i18n:check`, `pnpm typecheck` e `pnpm lint`. O gate completo só com pedido do usuário. A prova final é o teste dele no ambiente funcional, que é também a primeira vez que a linha única aparece (I11).
