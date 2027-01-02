# Plano — uma interface só (2027-01-02-02)

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-studio-2-uma-interface-so.md). Remover o modo por grupo de telas e só no fim a chave. Sem dependência, migração ou serviço real. Caminhos relativos a `src/components/`, salvo indicação.

## Ordem

T1, depois T2 a T5 em paralelo (arquivos disjuntos), depois T6. Uma entrega na `main` por tarefa; a chave antiga existe até a T6, sem efeito nos grupos já entregues. Cada tarefa começa pelo teste vermelho e atualiza os testes dos arquivos dela, trocando o par de casos por um só, sem perder asserção de função. Catálogos `src/locales/*`: cada tarefa só acrescenta chaves; a limpeza é da T6.

## T1 — "Detalhes"

- Novo `Details.tsx`: `Details({ anchor, openFor, children }: { anchor?: string; openFor?: boolean; children: ReactNode })`.
- Chave `details.title`.
- Teste `Details.dom.test.ts`: nasce recolhido; abre por `openFor`; sem filhos não desenha. (R3)

## T2 — Conversa, sala e composer

- `ChatView`, `ChatMarkdown`, `ChatMoreMenu`, `ChatEmptyState`, `BubbleEditor`, `CodeBlock`, `RichTable`, `RoomTextMessage`, `MessageBoundary`, `ActivityRun`, `ToolActivity`, `SubagentActivity`, `CardHint`, `Composer`, `ComposerPlusMenu`, `ComposerContextMenu`, `ModelPicker`, `FailedTurnFix`, `FirstReplyRescueRow`, `GroupView`, `GroupCallView` (`.tsx`), `room-feed/RoomFeedView.tsx`, `../lib/room-panel.ts` (`simpleRoomHeader` deixa de receber `advanced`), `../App.tsx`.
- Testes: novo `ChatView.one-look.test.ts` (A2), `ChatMoreMenu.test.ts` (inspetor, uso, atividade), `Composer.phone.test.ts`, `ModelPicker.test.ts` (visão completa alcançável).

## T3 — Painéis do bot, ficha e Studio

- `ComputerPanel.tsx`, `../lib/computer-panel-view.ts` (`computerPanelTabs(): ComputerPanelView[]`, cinco abas).
- `bot-panel/{ComputerTab,Conversations,Routines,TryAsking,rows}.tsx`, `bot-settings/{CapabilitiesCard,MemoryModelSetting,VoiceSection}.tsx`, `SoulField.tsx`, `app/PageTools.tsx`, `event-channels/ChannelPanel.tsx`.
- `studio/{StudioPage,StudioList,StudioTreeView,StudioTopBar}.tsx`, `studio/card/{AloneBlock,DoneBlock,HowBlock,VoiceBlock,WhereBlock,WhoBlock}.tsx`, `studio/card/use-asker.ts`, `studio/nodes/MemoryUpkeep.tsx`, `studio/people/{PersonNodeOpen,PersonOpen}.tsx`.
- `../lib/studio/detail.ts` (`kindsFor(look)`, `treeAt`, `structureOf(tree)` sem `advanced`), `../lib/studio/config/find-setting.ts`.
- Testes: `studio/parity.dom.test.ts` (quatro visões; membro sem botão de administrar, A4), `studio/card/BotCard.dom.test.ts` (linhas e "Detalhes"), `studio/channels/channels.dom.test.ts` (Conectar, Renomear, Remover), `../lib/studio/detail.test.ts`.

## T4 — Configurações e páginas

- `settings/{settings-index,settings-context,settings-places,settings-pages}.ts`, `settings/{AdvancedSection,SettingsNav,SettingsWindow}.tsx`, `settings/pages/{AppPages,AiPage,BotsPage,DataPages,DesktopsPage,FeaturesPage,OverviewPage,AccountPages}.tsx`.
- `AppSettingsRows`, `DefaultBotControls`, `EngineAccounts`, `EnginesSettings`, `LightModelSetting`, `LiveCallSettings`, `McpServerEditor`, `OpenAiCompatCustomHeaders`, `OpenAiCompatServerList`, `SkillsSection`, `VaultSettings`, `VoiceSettings`, `RoutineCalendarPage`, `TriggersPage`, `NewBotDialog`, `DmzBotWelcome` (`.tsx`).
- `skill-burger/{SavedWorkflowsCard,SkillBurger,SkillBurgersPage}.tsx`, `inbox/InboxPanel.tsx`, `onboarding/{FirstConversationTour,GuidedTour}.tsx`, `../lib/guided-tour.ts` (`tourSteps()`).
- "Sobre você" (`BotsPage.tsx`) aparece a todos, e `server/config-permissions.ts` exige `server.manage` para `profile`: conferir por onde `ProfileFields` grava para um membro antes de decidir quem vê a linha.
- A chave do rodapé fica até a T6.
- Testes: `SettingsModal.search.test.ts` (A5), `settings/settings-permissions.test.ts` (A6, com a recusa 403 no e2e da rota de configuração), `settings/settings-index.test.ts` ("general" redireciona), `RoutineCalendarPage.simple.test.ts`.

## T5 — Barra lateral

- `Sidebar`, `SidebarBotMenu`, `SidebarConversationRow`, `SidebarFooter`, `SidebarFooterNav`, `SidebarProfileMenu`, `SidebarThreadRow`, `SidebarWorkingStep`, `NewBotItems`, `BotMenuDelete` (`.tsx`), `sidebar-preview.ts`, `../lib/failed-turn.ts`, `../lib/sidebar-fold.ts`.
- `../lib/thread-preferences.ts`: `settleThreadsChoice(): void`; `useShowThreads()` passa a ser a escolha salva.
- As três opções de aparência seguem a resposta do usuário.
- Testes: novo `Sidebar.one-menu.test.ts` (A3, lista dos itens), `../lib/thread-preferences.test.ts` (A7), `Sidebar.plus-menu.test.ts`.

## T6 — Retirada

- Apagar (`../lib/`): `interface-mode.ts`, `new-look.ts`, `simple-mode-prompt.ts`, `simple-only.ts` e seus testes; `SimpleModePrompt.tsx`, `NewLookNotice.tsx` e testes.
- Editar: `AppNotices.tsx`, `notice-dialogs.ts`, `ComputerPanel.tsx`, `settings/{SettingsNav,SettingsWindow}.tsx`, `../main.tsx`, `../lib/{window-prefs,place-view}.ts`, as 11 prévias `src/*-preview*.tsx`, locales.
- Raiz: `packages/phone-protocol/src/{app-settings,place-view}.ts`, `server/app-settings/{registry,registry-window,places,host}.ts`, `shared/settings-places.ts`, `server/{user-errors,cli-usage}.ts`, `server/headless/client.ts`, textos de ferramenta em `server/drivers/` com os goldens, `DESIGN.md`, `../context.md`, `apps/docs/content/docs/`.
- Testes: novo `src/one-interface.guard.test.ts` (A1), `server/app-settings/host.test.ts` (A8; ajuste desconhecido é ignorado), `server/app-settings/places.test.ts`, `settings/settings-places.test.ts` e goldens do catálogo.
- Conferir por busca: `git grep -iE "advanced mode|simple mode|modo avançado|modo simples"` só acha histórico.

## Disputas no Studio 2

Esta vai antes. `studio/**` e `lib/studio/detail.ts`: 03 e 07. Ficha, `SkillsSection`, `McpServerEditor`, `NewBotDialog`: 04. `settings/**`: 06. `Sidebar*` e `App.tsx`: 08. `DESIGN.md` e charter: 03 em diante.

## Entrega

Por tarefa: testes focados e vizinhos, guardas `src/**/*.guard.test.ts`, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, e2e de interface que toca a tela, capturas em Marinho e Marfim, larga e estreita. Ledger e relatório em `.superpowers/sdd/2027-01-02-02-studio-2-uma-interface-so/`. Gate completo no fim da fase 3.
