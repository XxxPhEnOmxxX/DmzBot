# Plano — Nós que abrem no lugar e ficha do bot (2026-12-27-87)

Mudança [2026-12-27-87](../../../changes/registro/2026-12-27-87.md). [Spec](../specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md), aprovada pelo Chefe em 2026-12-27. Aprovado pelo Chefe em 2026-12-28, por [delegação](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), com P1 a P4 aceitas. O usuário respondeu U1 e U2 em 2026-12-28 com “Todas recomendações” (perguntas literais na spec): T2 feita, T16 liberada depois da T15, só com a lista abaixo.

**Objetivo:** configurar um bot no próprio mapa, em nós que abrem no lugar e numa ficha sem abas, com tudo o que a janela e o painel de hoje fazem. Depois, demandas e operação; por fim, canais.

**Arquitetura:** `src/lib/studio/config/` guarda o que não desenha: nó aberto, rascunho, desfazer, destino de link e busca. `src/components/studio/open/` tem as peças comuns (moldura, item, cartão, modal), `nodes/` as famílias e `card/` a ficha. O corpo de cada nó, bloco e modal vem dos componentes de `src/components/bot-settings/` e `bot-panel/`, que mudam de casca e não de regra. O servidor ganha duas operações no executor da 85 e, com o sim da U2, um recorte em `memberBot`.

**Regras de todas as fatias:** TypeScript e React, sem dependência nova. Teste vermelho antes, com a saída lida. `src/state/store.tsx`, `ChatView.tsx`, `Sidebar.tsx`, `StudioPage.tsx` e `server/index.ts` não crescem: código novo em arquivo próprio. A tela desenha `can`, `mayChange` e `actions`, e não calcula permissão. Componente reaproveitado continua servindo a janela antiga e o `NewBotDialog` até a T16, e os testes dele seguem verdes. Texto por `t()`, em `en.json` e `pt-br.json` (`pnpm i18n:check`). Só tokens, com `ms-`/`me-`/`start-`/`end-`; animação com versão de movimento reduzido. Exemplos de teste com processos diferentes. Verificação: testes dos arquivos tocados e dos que os importam, um lote pequeno por vez, `pnpm typecheck` e `pnpm lint`. Commits `feat(interface-e-desktop): … (2026-12-27-87)`; no servidor, o contexto dele.

Marcas de arquivo disputado, um dono por vez: **[app]** `src/App.tsx`; **[page]** `src/components/studio/{StudioPage,StudioTreeView}.tsx`; **[top]** `StudioTopBar.tsx` e `src/lib/studio/detail.ts`; **[chat]** `ChatHeadPill.tsx`, `ChatMoreMenu.tsx`; **[loc]** catálogos; **[mat]** a matriz da T1; **[srv]** `server/studio/*` e `server/host/studio-host.ts`; **[ds]** `DESIGN.md`.

## Decisões do plano

| Nº | Ponto | Decisão |
| --- | --- | --- |
| P1 | Nó legível entre os zooms 0,78 e 1 | A árvore reserva a caixa do menor zoom (360 ÷ 0,78). Abaixo de 1, o conteúdo é desenhado na escala inversa e fica com 360 px na tela; acima de 1, cresce com o mapa. Assim o zoom não refaz a disposição. |
| P2 | Onde vive a matriz de paridade | Como dado, em `src/testing/bot-config-matrix.ts`, lida pelo teste do servidor e pelo das telas. A da spec é o texto dela; um teste confere que as linhas são as mesmas. |
| P3 | `side-panel.ts` | **Fica**, ao contrário do que a spec lista em “O que sai”: `ChatHeadPill`, `FilePreviewPanel`, `ThreadSwitcherPill` e o painel da sala o usam. |
| P4 | Janela antiga durante a execução | Continua sendo a única porta até a T13, que troca todas de uma vez. Antes dela, nó e ficha só abrem na página de prévia. |

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| **Entrega 1, configuração** | Studio da 86 na `main` | |
| T1 células em aberto e matriz por perfil | — | mat |
| T2 recorte de quem não configura | T1; U2 com sim | — |
| T3 `set_bot_app` e `set_bot_skill` | T1 | srv loc |
| T4 nó aberto, rascunho e desfazer | — | — |
| T5 moldura, item, cartão e modal | T4 | page loc |
| T6 nó Ferramentas e nó Pastas | T1, T3, T5 | loc |
| T7 nó Memória | T1, T5 | loc |
| T8 nó Skills | T1, T3, T5 | loc |
| T9 nós Rotinas e Ligações | T1, T5 | loc |
| T10 ficha: casca, quem é, como trabalha | T1, T5 | loc |
| T11 ficha: onde trabalha, sozinho, voz | T10 | loc |
| T12 ficha: quem usa, de fora, o que fez | T10 | loc |
| T13 portas, links e busca | T6 a T12 | app page chat loc |
| T14 celular | T13 | app loc |
| T15 setor, empresa e fechamento | T5, T13, T14 | page loc ds |
| T16 retirada | T15 com a paridade verde; U1 com sim | app loc |
| **Entrega 2, demandas e operação** | T13; 81 P10; 82 P11 | |
| T17 visão Demandas | 81 P10 na `main` | top loc |
| T18 visão Operação e linha aberta | 82 P11 na `main` | top app loc |
| **Entrega 3, canais** | T5; 84 P14; 94 | |
| T19 nó de canal e ligação | 84 P14 na `main` | page loc |
| T20 conexão, contatos e conversa de teste | T19; 94 P8b na `main` | loc |
| T20b o grupo do mensageiro no mapa | T19; protótipo aprovado (D3) | page loc |
| T21 responder pelo canal e fechamento | T18, T20; 84 P15 na `main` | loc |

**Em paralelo:** T1 e T4 no primeiro dia; T3 logo após a T1. Depois da T5, T6 a T10 têm arquivos próprios e só os catálogos se tocam: uma por vez os junta. T11 e T12 idem, depois da T10. T13 a T16 vão em sequência. T17 e T18 dividem o seletor do topo e vão em sequência. As entregas 2 e 3 não esperam uma à outra, salvo a T21.

## Tarefas — entrega 1

### T1 — Células em aberto e matriz por perfil [mat]

**Primeiro passo da mudança. Nenhuma tela de uma das 23 linhas começa antes.**

- **Arquivos:** `src/testing/bot-config-matrix.ts`, `server/identity/bot-config-parity.e2e.test.ts` (novos); a spec, em que cada célula aberta recebe a regra exata; o ledger, com o que cada rota respondeu.
- **Produz:** `CONFIG_MATRIX: ConfigRow[]`; `ConfigRow = { id: string; section: string; sees: readonly Profile[]; changes: readonly Profile[]; read?: Call; write?: Call; place: { node?: string; block?: string; modal?: string }; mode?: "advanced" | "simple" }`; `Profile = "owner" | "manager" | "responsible" | "editor" | "chatter" | "viewer" | "connectors" | "operator" | "personal-owner"`, os nove da spec.
- **Como:** para cada uma das 23, ler a rota e a permissão, e exercitá-la num servidor isolado com motor falso e uma pessoa por perfil. As outras linhas entram na mesma tabela e no mesmo teste. O que depende de provedor real (serviço de chamada, app conectado) usa o falso do teste da própria rota; o que nem ele cobre fica anotado no ledger e é dito ao Chefe.
- **Teste vermelho:** com a célula vazia na matriz, o teste falha dizendo a linha; `sees` e `changes` de cada linha batem com a resposta da rota para os nove perfis, nos dois sentidos; linha da spec sem linha no dado, ou o contrário, falha. Divergência entre a spec e a rota para o passo e vai ao Chefe: vale a rota.

### T2 — Recorte de quem não configura (U2: sim, 2026-12-28)

- **Arquivos:** `server/bot-visibility.ts` e teste, `server/identity/visibility-filters.e2e.test.ts`; `src/components/{SetupOffer,ComputerFilesPane,NewTaskFolderDialog}.tsx`, `src/components/use-mention-apps.ts`, `src/lib/{place-view,bot-duplicate}.ts` e testes.
- **Produz:** `CONFIG_ONLY_FIELDS`, a lista da spec, tirada em `memberBot` para quem não edita nem gere; `configHidden(bot): boolean` em `src/lib/bot-config-seen.ts`, para a web distinguir “não veio” de “não tem”.
- **Teste vermelho:** quem conversa e quem só vê não recebem nenhum dos campos em `GET /api/bots`, em `GET /api/bots/:id`, na página de conversa nem no quadro ao vivo, inclusive no quadro que uma edição do dono gera; quem edita, o dono e quem gere recebem tudo; quem perde a edição recebe o bot de novo sem eles, e quem a ganha, com eles; `SetupOffer` não oferece configurar a quem não configura; a lista de `@` não oferece app quando o acesso não veio; o painel de arquivos fica sem o caminho e sem erro. Conferir na tela, com uma pessoa que só conversa.
- **Feito:** como acima, mais a cópia de `alwaysAllow` das conversas e o aviso na janela e no painel de hoje. `place-view`, `NewTaskFolderDialog` e `bot-duplicate` não mudaram de comportamento; o porquê está no ledger. A T10 não mostra esses campos a quem não edita.

### T3 — `set_bot_app` e `set_bot_skill` [srv] [loc]

- **Arquivos:** `server/studio/choice-operations.ts` e teste (novos), `server/studio/items.ts`, `server/host/studio-host.ts`, `server/identity/studio-operations.e2e.test.ts`, `src/locales/*`.
- **Consome:** `OperationFamily`, `FamilyOutcome`, `StudioRefusal` de `server/studio/apply.ts`; as funções que `PATCH /api/bots/:id` e `server/routes/bot-skills.ts` já usam para gravar.
- **Produz:** `choiceFamily(deps): OperationFamily` com `{ op: "set_bot_app"; bot; app; blocked }` e `{ op: "set_bot_skill"; bot; skill; blocked }`; as duas em `can` dos itens de app e de skill.
- **Teste vermelho:** bloquear vale sem sim e desbloquear pede a prévia; cada operação aceita e recusa os mesmos perfis que a rota de hoje (pela matriz); bot que a pessoa não vê é `missing`; desfazer volta o valor só se ninguém mudou depois; bloquear app o tira dos níveis, que resistem ao reinício, e desbloquear devolve o nível e as contas que havia; skill de origem importada só desbloqueia com o texto lido, com a mesma prova que a rota exige; repetir não cria mudança; pela tela deixam o mesmo registro que a rota (o caminho pelo bot é fatia própria, depois, por decisão do Chefe em 2026-12-28: acrescenta as duas operações ao catálogo de `group_setup`). Conferir os goldens de ferramenta: se o catálogo do bot mudar de bytes, parar e avisar o Chefe.

### T4 — Nó aberto, rascunho e desfazer

- **Arquivos:** `src/lib/studio/config/{open-nodes,drafts,field-change}.ts` e testes (novos).
- **Produz:** `createOpenNodes()`, com `open(bot, what)`, `close(bot)`, `of(bot)` e `subscribe`; `OpenWhat = "card" | Family`; `openSize(what, measured, viewport): Size` (P1); `createDrafts()`, com `get(bot, field)`, `set`, `clear` e `any()`, só em memória; `changeField({ read, write, to })`, que devolve `{ undo() }` com `"undone" | "changed-since" | { failed: string }`.
- **Teste vermelho:** abrir outro no mesmo bot fecha o anterior, e em bots diferentes ficam os dois; bot que some da leitura fecha o nó dele, e o rascunho espera; o rascunho sobrevive a fechar, a sair da área desenhada e a trocar de bot, e nada vai para `localStorage` nem `sessionStorage`; desfazer não grava quando outra pessoa mudou o campo; recusa devolve o valor do servidor; duas mudanças seguidas no mesmo campo desfazem só a última.

### T5 — Moldura, item, cartão e modal [page] [loc]

- **Arquivos:** `src/components/studio/open/{OpenNode,ItemRow,ReadingCard,NodeModal,FieldNotice,InlinePreview}.tsx` e testes (novos); `use-escape-layers.ts`, `use-studio-changes.ts`, `src/lib/studio/change-api.ts`, `StudioTreeView.tsx`, `StudioPage.tsx`; `studio-preview.html`, com dados fictícios.
- **Consome:** T4; `layoutTree(tree, opened, sizeOf)`, `carried`, `createCamera`, `UndoNotice`, `reasonText`, `useModalDialog`, `.ui-modal`.
- **Produz:** `<OpenNode bot what title>`; `<ItemRow item onBlock onOpen>`, com nome, origem e chave; `<ReadingCard>`; `<NodeModal steps>`, com “Voltar” no lugar de um segundo modal; `useEscapeLayers({ card, bar, node, preview, selection })`; `StudioOperation` com as quatro operações de item.
- **Teste vermelho:** abrir abaixo do zoom 1 aproxima até 1 com o nó inteiro à vista, e fechar não move a câmera; o nó clicado não sai do lugar quando a árvore abre espaço; nenhuma caixa se sobrepõe com dez abertos; abaixo de 0,78 vira resumo e volta como estava; roda, dois dedos e arrasto dentro do nó não movem o mapa; Esc fecha modal, cartão, barra, nó, prévia e seleção, nessa ordem, um por vez; Enter leva o foco para dentro, Esc o devolve, e setas dentro de um campo não andam na árvore; item sem permissão mostra o motivo no lugar da chave; bloquear oferece Desfazer por 10 s, e desbloquear mostra a prévia do servidor; 409 mostra a prévia nova; modal nunca abre modal; fechar a página com rascunho pede confirmação; falha de um nó não derruba os outros; `withheld` não abre.

### T6 — Nó Ferramentas e nó Pastas [loc]

- **Arquivos:** `src/components/studio/nodes/{ToolsNode,AppModal,FoldersNode}.tsx` e testes (novos); `src/components/bot-settings/AccessSection.tsx`, de onde saem para arquivos próprios o controle de um app, o de MCP e o da pasta, sem mudar comportamento.
- **Consome:** `useBotApps`, `ToolBudgetLine`, `set_bot_servers`, `set_bot_app`.
- **Teste vermelho:** as linhas de app, MCP, orçamento e pasta da matriz, com quem pode e com quem não pode; “usa todos” vira “usa uma lista” ao bloquear, e “Usar todos” pede prévia; bloquear um herdado aparece como “bloqueado aqui”, com a origem só para quem a 85 a diz; app retido não tem chave e diz por quê; ferramentas de um app se acham pela busca; app desconectado durante um turno atualiza o nó no fim dele; pasta fixada em outra diz qual.

### T7 — Nó Memória [loc]

- **Arquivos:** `src/components/studio/nodes/{MemoryNode,MemoryEditor}.tsx` e testes (novos); `src/components/bot-settings/MemorySection.tsx`, dividido em lista, editor e manutenção, sem mudar comportamento. Reusa `use-memory-doc.ts`, `MemoryHistory`, `MemoryModelSetting`, `use-memory-upkeep-status.ts`.
- **Teste vermelho:** as linhas de memória da matriz; ler abre o cartão e “Editar” o troca pelo modal; o bot gravou no meio tempo: recarregar ou sobrescrever, sem perder o texto; arquivo novo no disco aparece no fim do turno; diário recolhido; apagar confirma; a chave de memória fica travada durante o turno, com o motivo; “aprender com salas” diz que vale para todos os bots, e ligar pede prévia; quem configura sem ler conversas não vê as notas da conversa.

### T8 — Nó Skills [loc]

- **Arquivos:** `src/components/studio/nodes/{SkillsNode,SkillCard,AddSkillModal}.tsx` e testes (novos); `src/components/bot-settings/SkillsSection.tsx`, dividido em lista, leitura e adição. Reusa `OrgSkillsCard`, `WriteCommandCard`, `SavedWorkflowsCard`.
- **Teste vermelho:** as linhas de skills da matriz; desligar uma da biblioteca vale na hora, com Desfazer, e diz antes que tira de todos os bots; ligá-la, ou “pôr em todos”, mostra a prévia com quantos bots a recebem e nada grava antes do sim; desfazer o desligamento devolve só a quem a tinha; a do setor sai só deste bot; importada exige leitura antes de ligar; “remover de todos” só com `bots.manage`; importação por endereço usa servidor local de teste.

### T9 — Nós Rotinas e Ligações [loc]

- **Arquivos:** `src/components/studio/nodes/{RoutinesNode,LinksNode,LinkModal}.tsx` e testes (novos). Reusa `bot-panel/Routines.tsx`, o editor de rotina e os diálogos de ligação.
- **Teste vermelho:** as linhas de rotinas e ligações da matriz; ligar uma rotina mostra o mandato em prévia; execução retida e erro têm estado com palavra; os registros abrem no cartão; cada ligação oferece só as `actions` que o servidor mandou; limites e trocas ficam num modal só, com passos; o que entra de fora é só leitura; rotina de outra pessoa não aparece nem conta.

### T10 — Ficha: casca, quem é, como trabalha [loc]

- **Arquivos:** `src/components/studio/card/{BotCard,CardTop,MissingBlock,WhoBlock,HowBlock,FamiliesLine,InstructionsModal}.tsx` e testes (novos). Reusa `AvatarEditorCard`, `SoulField`, `SoulChanges`, `ReplyStyleField`, `ProposalStatus`, `PromptPreview`, `ModelSection`, `BackupAis`, `CheckWorkSetting`, `LightPeerTurnsSetting`, `TryAsking`, `useBotOverview`.
- **Produz:** `CardBlock = { id: string; rows: CardRow[] }`; bloco sem linha para aquela pessoa não é desenhado; `<CardRow id label value>`, com valor, edição no lugar, recusa e `ProposalStatus`.
- **Teste vermelho:** as linhas de resumo, identidade, instruções e modelo da matriz; quem só vê o bot não encontra bloco vazio nem chamada recusada (nenhum 403 na rede); nome e descrição gravam no lugar e desfazem; instruções mudadas fora do app avisam no modal; no simples, a linha das famílias abre cada nó; `settingsOnly` não mostra texto de conversa; o avançado só acrescenta linhas.

### T11 — Ficha: onde trabalha, o que faz sozinho, voz [loc]

- **Arquivos:** `src/components/studio/card/{WhereBlock,AloneBlock,VoiceBlock}.tsx` e os modais de capacidades, lista de comandos, rede, cofre e voz, com testes (novos). Reusa `ComputerTab`, `VpsAliasField`, `browser-logins`, `PermissionsSection`, `CapabilitiesCard`, `CapabilityProfile`, `ToolSelectionCard`, `BotNetworkAllow`, `VoiceSection`.
- **Teste vermelho:** as linhas de acesso, cofre, permissões e voz da matriz; aprovação mais livre pede prévia, e mais restrita não; ligar uma capacidade num perfil diz para quantos bots vale e pede prévia, e desligar vale na hora; alias do VPS só a quem gere; valor de cofre nunca aparece; o que trava durante o turno diz por quê; apagar um segredo confirma dentro do mesmo modal.

### T12 — Ficha: quem usa, de fora para dentro, o que fez [loc]

- **Arquivos:** `src/components/studio/card/{WhoUsesBlock,OutsideBlock,DoneBlock}.tsx` e os modais de pessoas, API, biblioteca e histórico, com testes (novos). Reusa `PersonAccessSection`, `OperatorsSection`, `BotApiCard`, `LibraryTab`, `AllBotsLibrary`, `HistorySection`, `UsageSection`, `MovePreview`.
- **Teste vermelho:** as linhas de pessoas, setor, operadores, API, webhooks, biblioteca, histórico e uso da matriz; abrir a mais pessoas e novo operador pedem prévia, e tirar não; operadores não aparecem no bot pessoal nem com a chave da linha única desligada; mudar de setor usa a prévia da 86; a chave da API aparece uma vez, trocar confirma, e ela não fica no DOM depois de fechar; “não compartilhados” segue a regra fechada na T1.

### T13 — Portas, links e busca [app] [page] [chat] [loc]

- **Arquivos:** `src/lib/studio/config/{targets,find-setting}.ts` e testes (novos); `src/components/bot-panel/panel-link.ts`, `src/App.tsx`, `src/components/{ChatHeadPill,ChatMoreMenu,SidebarBotMenu}.tsx`, `src/components/studio/{StudioPage,StudioSearch,NodeMenu,use-tree-keys}`; `shared/settings-places.ts`, `src/components/settings/settings-index.ts`, `server/app-settings/*` nos textos de `bot-settings`.
- **Produz:** `configTarget(section, { page, anchor }): { bot: string; open: OpenWhat; row?: string; modal?: string }`, no lugar de `SECTION_TARGET`; `findSettings(text, bot): ConfigRow[]`, com os sinônimos de `sections.ts` e os nomes de app. `openBotSettings` mantém a assinatura.
- **Teste vermelho:** as 17 seções e todas as páginas de `PageId` chegam ao campo certo, com o foco nele; o mesmo link duas vezes volta ao lugar; cada um dos chamadores de hoje (`git grep openBotSettings`) tem um caso; F2, “Configurar” e o nome no chat abrem a ficha; com o chat expandido o mapa volta com ela, e “Voltar à conversa” devolve rascunho e rolagem; link para bot que a pessoa não vê não abre nada e diz por quê; linha que ela não vê cai na ficha, sem dizer que a linha existe; “voz” na busca, com um bot em foco, leva ao campo; os textos que o bot diz apontam para o lugar novo. Os textos do servidor mudam prompt ou catálogo? Se os goldens mudarem, só nesses textos; outra diferença para o passo.
- **Critério de aceite, trazido da T6 e da T8** (Chefe, 2026-12-28). A T13 só fecha com tudo isto provado:
  - A ficha “restringir sim, ampliar não” já tirou “Usar todos” e “Leitura e escrita” de quem não tem `connectors.manage`. Antes disso, nenhuma página abre os nós.
  - Os nós Ferramentas, Pastas e Skills funcionam na tela em largura de celular.
  - As proteções principais dos nós Ferramentas e Pastas foram retiradas uma a uma, e um teste pegou cada retirada.
  - Na tela, com servidor real: importar uma skill por endereço, com servidor local de teste, e ligá-la depois de ler o texto; e o item, a chave e o menu de uma skill importada, de uma da IA, de uma do projeto e de uma do setor.
- **Refazer antes:** `git grep -E "bot-(settings|panel)/"` e a lista de quem lê `settingsOpen` na loja.

### T14 — Celular [app] [loc]

- **Arquivos:** `src/components/studio/card/BotCardPage.tsx` e teste (novos); `StudioList` da 86, `src/App.tsx`, `src/lib/phone-back.ts`.
- **Teste vermelho:** abaixo de 768 px a ficha é página cheia, com os mesmos blocos; uma família expandida por vez; cartão e modal ocupam a tela; voltar fecha um nível por vez até a lista ou a conversa de onde se veio; girar mantém o que estava aberto e o rascunho; alvos de 40 px ou mais; teclado virtual não cobre o campo em edição.
- **Aceite que vem da T10** (Chefe, 2026-12-28): a ficha provada no Chrome com servidor real, só por teclado, com movimento reduzido e a 390 px, sem nada além da borda.

### T15 — Setor, empresa e fechamento da entrega [page] [loc] [ds]

- **Arquivos:** `src/components/studio/nodes/{UnitOpen,CompanyOpen,ResourceBotRows}.tsx` e testes (novos); `src/components/studio/config-parity.dom.test.ts` (novo); `scripts/testing/studio-config-ui.e2e.test.ts` (novo); `DESIGN.md`, com as emendas aprovadas na E9; `docs/contexts/interface-e-desktop/context.md`, `docs/verification/studio.md`, registro, ledger e relatório.
- **Teste vermelho:** nome, coordenação, responsáveis, contexto e padrões mudam pelo nó, como nos diálogos de hoje; as três linhas do bot de recurso só aparecem a quem recebe `work`, e nunca com a linha única desligada; `no-resource` aparece com palavra. **Paridade:** um caso por linha da matriz e perfil, na ficha e nos nós: quem vê, quem altera, e nenhum nome, campo ou contagem a mais.
- **Navegador:** os exemplos de compras e jurídico da spec, celular, só teclado e direita para a esquerda.
- **Mede:** abrir um nó em até 200 ms com 300 nós, sem a rede; dez abertos com 50 quadros/s ou mais ao navegar. Os números vão para o relatório. Abaixo do alvo, parar e avisar o Chefe.

### T16 — Retirada (U1: sim, 2026-12-28; depois da T15 verde) [app] [loc]

- **Refazer `git grep` antes de apagar;** o que tiver outro uso fica.
- **Apaga:** `src/components/BotSettingsDialog.tsx`; `src/components/bot-panel/{PanelShell,PanelHero,DetailsTab,SettingsPage,SettingPopup,AdvancedSettingsRow,pages}.tsx` e `page-registry.ts` (o tipo `PageId` passa para `panel-link.ts`); `src/lib/last-bot-section.ts`; os testes só deles (`BotSettingsDialog.*.test.ts`, `PanelShell.dom`, `SettingPopup.dom`, `page-registry`, `last-bot-section`) e os textos sem uso. Em `bot-settings/`, só as cascas de seção que ficarem sem importador; a lista final vai ao Chefe antes, e nome fora da U1 volta ao usuário.
- **Fica:** `side-panel.ts` (P3), `rows.tsx`, `panel-link.ts`, `Conversations`, `bot-actions.ts` e tudo o que nós, ficha, `NewBotDialog` e outras telas usam.
- **Ajusta:** cada caso dos testes apagados que prova comportamento, e não casca, passa antes para o teste do nó ou bloco; o ledger diz para onde foi cada um. `src/testing/bot-settings.tsx`, `lazy-screens`, `crash-area`, `MemoryPage.*.test.ts`, `settings-only-bot`, `delete-own-bot`, `browser-install-opt-in`, `language-switch.render`, `background-turn.render-count`, `department-removal-ratchet`, `scripts/testing/{control-dmz-ui,bot-tools-ui,usage-details-ui}*`, `scripts/ci-scope.mjs` e os pesos dos shards.
- **Teste vermelho:** nenhuma importação dos arquivos apagados; `pnpm i18n:check` sem chave órfã; a paridade da T15 e os e2e adaptados passam.
- **Se a U1 for não:** os arquivos ficam, sem entrada na tela, como a spec diz.

## Tarefas — entrega 2

### T17 — Visão Demandas [top] [loc]

- **Primeiro:** ler as rotas da 81 como estão na `main` e corrigir aqui os nomes que mudaram.
- **Arquivos:** `src/lib/studio/demands.ts`, `src/components/studio/demands/{DemandBoard,DemandCard,DemandActions}.tsx` e testes (novos); `StudioTopBar.tsx`, `src/lib/studio/detail.ts` (`StudioLook` ganha `"demands"` e `"operation"`).
- **Consome:** `packages/phone-protocol/src/demands.ts`, `boardOf` e as rotas do P10 da 81.
- **Teste vermelho:** com a chave desligada a visão não aparece e nenhuma rota é chamada; o foco escolhe o quadro, e sem foco é o da pessoa; demanda só em contorno mostra tipo e estado, sem título nem no nome acessível; “Autorizar” diz a ação e vale uma vez; 409 mostra o estado novo e não repete a ação; concluídas recolhidas; tudo por teclado, sem depender de arrastar; no celular, uma coluna por vez.

### T18 — Visão Operação e linha aberta [top] [app] [loc]

- **Primeiro:** ler `shared/work-lines.ts` e a rota de contagens como estão na `main`.
- **Arquivos:** `src/lib/studio/lines-view.ts`, `src/components/studio/operation/{OperationView,LinePane,LineActions,TakenBar}.tsx` e testes (novos); `StudioTopBar.tsx`, `src/App.tsx`, `src/lib/studio/panes.ts`.
- **Consome:** `LinesPage`, `LineDetail`, `LineActed`, `LineActionName`.
- **Teste vermelho:** a visão desenha exatamente o que a rota devolve: operador vê todas; quem não é vê a própria, a da sala que lê e, se conversa com o bot, a de item; quem só gere não vê nenhuma; e o dono não vê a de outra pessoa; nenhuma linha em nenhum bot, a visão não aparece; contagem só a quem a rota responde; abrir a linha de outra pessoa é um clique próprio, e foco, passagem do mouse e leitura ao vivo nunca pedem o detalhe (contagem de chamadas e de registros de auditoria); ações que o servidor recusa não aparecem para quem não opera; assumida por outra pessoa, o campo fecha e diz quem e desde quando; operador retirado com a linha aberta: a linha fecha e o texto dela sai da tela; mais de 50 linhas paginam. No navegador, o exemplo do suporte.

## Tarefas — entrega 3

### T19 — Nó de canal e ligação [page] [loc]

- **Primeiro:** ler as rotas e operações do P14 da 84 como estão na `main`.
- **Arquivos:** `src/components/studio/channels/{ChannelNode,ChannelLink,ChannelFamily,ChannelPolicy}.tsx` e testes (novos); `families.ts`, `StudioTreeView.tsx`.
- **Consome:** as sete operações da 84, `POST /api/studio/preview`, `kinds`.
- **Teste vermelho:** canal caído ou recusado muda de estado e diz o motivo; as seis permissões têm uma chave cada, e a que o tipo não cumpre não tem chave e diz por quê; ampliar permissão ou aceitar desconhecidos mostra o mandato e pede o sim; quem não vê o canal não vê nó, linha nem contagem, nem na família da ficha; canal de bot pessoal só ao dono; remover diz que não tem desfazer; canal de evento abre o editor de hoje.

### T20 — Conexão, contatos e conversa de teste [loc]

- **Arquivos:** `src/components/studio/channels/{ConnectModal,ContactsModal,TestChat,LinkMine}.tsx` e testes (novos).
- **Grupos:** o nó do grupo e “procurar grupos” não são daqui; são da T20b.
- **Telegram (emenda do Chefe, 2026-12-28):** a conferência do modal no Chrome contra o Telegram falso, com captura, sai do P8 da 94 e é feita aqui. Este passo depende só do P8b da 94; a prova com bot real (P9 da 94) vem depois.
- **WhatsApp (emenda do Chefe, 2026-12-28):** a conferência do modal no Chrome contra o WhatsApp falso, com captura, também sai do P9 da 95 e é feita aqui.
- **Texto do convite recusado:** quem tem conta e nunca abriu a web ainda não tem o próprio DmzBot, e o convite do canal é recusado com `server.messengers.refused.person`, que não diz o motivo. O texto precisa dizer. O P9 da 95 tem a mesma linha: quem chegar primeiro muda, e o outro confere.
- **Confirmação do mensageiro (na `main` desde o #903, com prazo de 24 h; até esta tela existir, só se confirma pela rota):** `GET /api/me/messengers` devolve `{ linked, codes, channels }`. Cada pendência em `codes` tem `id`, `channel`, `kind`, `name`, `how` (`code` ou `invite`), `by`, `at`, `until` e `from: { name, phoneEnd }`, com nulos possíveis. `LinkMine` mostra cada uma como “aguardando sua confirmação”: Confirmar é `POST …/codes/<id>/confirm`, e Recusar é `DELETE …/codes/<id>`, sem senha. A senha segue a reautenticação que já existe (401 `reauth_required`, depois repete). A tela trata também 403 com `until`, 409 com `needs: "email"` e os erros `serverError.messengers.code` (recarrega a lista) e `.taken`. Outra conta que toque no mesmo link não aparece nem substitui a primeira. Sem evento ao vivo: usa `until` e recarrega ao focar.
- **Teste vermelho:** o modal desenha os campos que `kinds` declara, sem conhecer tipo nenhum (um tipo inventado no teste funciona); segredo digitado não volta à tela, não fica no DOM, em rascunho nem em log; pareamento que expira oferece recomeçar; contatos sem conteúdo de conversa; apagar contato diz o que some e confirma; conversa de teste só em canal simulado; vincular pede a senha de novo e mostra quem enviou antes do sim.

### T20b — O grupo do mensageiro no mapa [page] [loc]

Emenda de 2026-12-29 (exec-84a, a pedido do Chefe). A [2026-12-27-96](../../../changes/registro/2026-12-27-96.md) entregou as operações e deixou o desenho para cá ([spec da 96](../../integracoes-e-servicos/specs/2026-12-27-canais-em-grupo.md#interfaces-e-ux)), mas nenhum passo deste plano o tinha.

**Nível visual: D3.** Nó, janela de decisão e apagar com confirmação são interação nova sobre o nó de canal da T19. **O código só começa com o protótipo aprovado pelo usuário**, pelo [protocolo](../../../../.harness/design/protocol.md).

- **Depende de:** T19 na `main`. Cada ação aparece quando o servidor a tiver: apagar, com o P10 da 96; Acompanha e Atua, quando o produto os aceitar (P8 liberado e P11).
- **Primeiro:** ler na `main` `MessengerGroupView` e `GroupBot` (`shared/messengers.ts`), `server/messengers/group-operations.ts`, `server/routes/messengers.ts` e a leitura `GET /api/messengers/:id/groups`.
- **Arquivos:** `src/components/studio/channels/{GroupNode,GroupDecisionModal,FindGroups}.tsx` e testes (novos); `ChannelNode.tsx`; `families.ts`, `StudioTreeView.tsx`; catálogos.
- **Consome:** `activate_messenger_group`, `change_messenger_group`, `stop_messenger_group`, `refuse_messenger_group`, `take_out_messenger_group`, `resume_messenger_initiative`, `resend_messenger_presentation`, `add_messenger_group`, a de apagar do P10, e `POST /api/studio/preview`. Nenhuma rota nova.
- **O que há:** sob o canal, um nó por grupo com nome, estado, modo, bot, quem responde por ele, se o serviço deixa ler tudo, se dá para escrever, quantidade pendente e última atividade; nunca texto de mensagem. “Procurar grupos” no nó do canal, só onde o serviço lista. A decisão escolhe bot, modo, conexões com a marca de cada uma e o lote, e mostra antes, pela prévia do servidor, o que o bot passa a ler e a fazer e que qualquer membro lê as respostas.
- **Quem vê:** a tela desenha o que a leitura manda e não calcula permissão. Hoje `viewOf` só manda grupos a quem administra o canal (`manages`); a spec da 96 diz que o responsável do setor também os vê, sem decidir. **Divergência a resolver pelo Chefe antes do código**; até lá, quem não administra não vê nó nenhum.
- **Teste vermelho:** pendente não mostra como ativo e nada fica ligado sem o sim; o nome do grupo, escrito por gente de fora, entra como texto e não como marcação, numa linha cortada; bot com `why` não se escolhe e diz o motivo; modo recusado pelo servidor diz o motivo; `readsAll` falso em Acompanha e Atua mostra os dois caminhos; revisão velha recarrega sem aplicar; “procurar grupos” não aparece onde o serviço não lista, e nada da lista fica depois de fechar; recusar, tirar e apagar pedem confirmação que diz o que acontece; apagar em andamento não aceita segundo clique, e saída que falha pergunta de novo; canal desligado ou caído diz o estado e não oferece o que depende da conexão; com `hidden`, a tela avisa e não envia `bots` nem `tools`, para não apagar o que ela não vê.
- **Proteções a provar por retirada:** sem `manages` não há nó, contagem nem “procurar grupos” (inclusive na família da ficha); botão só com a operação que a leitura permite; nome de fora sempre como texto; `hidden` não envia listas; confirmação antes de recusar, tirar e apagar; nenhum texto de mensagem no DOM.
- **Casos do protótipo:**

| Eixo | Casos |
| --- | --- |
| Quem olha | quem administra o canal (da organização, de um setor, e o dono no pessoal); quem só vê o canal (responsável do setor); quem está de fora, que não vê canal nem grupo |
| Estado do grupo | pendente (novo, e de volta com o modo anterior lembrado); ativo em Chamado, em Acompanha e em Atua (com a iniciativa pausada a pedido); parado (por alguém, e por quem respondia ter perdido a permissão); recusado; fora |
| Ação em curso | decidindo, com a prévia; aplicando; recusado pelo servidor (revisão velha, modo indisponível, bot sem permissão ou motor que não serve); apagando, e o bot que não consegue sair |
| Serviço | canal desligado; caído; só administradores escrevem; o bot ainda não lê tudo; apresentação que não saiu; serviço sem lista de grupos; lista vazia; muitos grupos; nome longo, vazio ou com marcação |
| Tela | Midnight e Daylight, 1440 e 390 px, teclado, movimento reduzido, inglês e português |

### T21 — Responder pelo canal e fechamento [loc]

- **Arquivos:** `src/components/studio/operation/LinePane.tsx`; `scripts/testing/studio-channels-ui.e2e.test.ts` (novo); `docs/verification/studio.md`, charter, registro, ledger e relatório.
- **Teste vermelho:** só quem assumiu escreve, por `POST …/lines/:line/reply`; repetir o envio com o mesmo `sendId` não duplica; contato bloqueado não recebe e a tela diz; devolver tira o campo. No navegador, com o canal simulado: conectar, ligar um bot, receber, assumir, responder e devolver.

## Pontos de atenção na revisão

1. Campo, nome ou contagem que a tela nova mostra e a de hoje escondia, em especial a quem edita sem gerir e a quem gere sem ler conversas (T1, T15).
2. Texto perdido: nó que sai da área desenhada, bot que muda de setor com o editor aberto, leitura nova no meio da digitação (T4, T5, T7).
3. Desfazer que pisa na mudança de outra pessoa, ou que amplia acesso sem prévia (T3, T4, T8).
4. Segredo no DOM, no rascunho ou na página de prévia (T11, T12, T20).
5. Leitura de linha de outra pessoa registrada sem clique, ou não registrada (T18).
6. Roda, toque ou tecla que escapa do nó para o mapa (T5, T14).
7. Função que só existia num teste da janela apagada (T16).

## Efeitos e segurança

- **Migração, dependências, serviços, provedores reais e subagentes:** nenhum.
- **Exclusão de arquivos:** só na T16, só com o sim do usuário à U1. Até lá nada é apagado.
- **Quem recebe o quê:** muda só na T2, só com o sim à U2. Nenhuma outra fatia altera permissão.
- **O que muda para quem usa:** na entrega 1, a janela e o painel do bot dão lugar à ficha e aos nós. As visões Demandas e Operação só aparecem com `features.singleLine` ligada, que é o último passo do roadmap.
- **Git:** branch da mudança; push e pull request conforme o `AGENTS.md`. T1 a T12 podem entrar na `main` aos poucos, porque nada delas aparece (P4), salvo a T2 e a T3, que valem no servidor ao entrar. T13 a T15 entram juntas: separadas, a `main` teria uma porta sem página no celular ou sem paridade provada. A T16 entra depois, sozinha. Cada uma das entregas 2 e 3 entra inteira.
- **Volta atrás:** até a T16, reverter a T13 devolve a janela de hoje.

## Verificação e entrega

Por fatia: os testes dela, os que importam os arquivos tocados e as catracas. Na tela, por fatia visível: Marinho e Marfim, simples e avançado, 1440 × 900, 1024 e 390 px, só teclado, movimento reduzido e direita para a esquerda. Por entrega: os e2e de interface que passam pela configuração do bot (`git grep -lE "bot-settings|bot panel|Bot settings" scripts/testing`), os da 82, 85 e 86, `pnpm check:contrast`, `pnpm i18n:check`, `pnpm typecheck` e `pnpm lint`. O gate completo só com pedido do usuário. A prova final é o teste dele no ambiente funcional.
