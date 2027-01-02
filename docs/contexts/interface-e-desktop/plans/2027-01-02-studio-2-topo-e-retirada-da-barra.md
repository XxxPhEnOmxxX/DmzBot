# Plano — topo e retirada da barra lateral (2027-01-02-08)

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-studio-2-topo-e-retirada-da-barra.md). Começa com 02, 03 e 06 na `main`. Sem dependência, migração ou serviço real. Caminhos em `src/`.

## Ordem

T1 primeiro. T2, T3 e T4 em paralelo. Depois T5, T6 e T7, nesta ordem. Até a T7 a coluna continua: a `main` fica com os dois caminhos, nunca sem um.

## T1 — Matriz de paridade

- Novo `components/top/parity.dom.test.ts`: uma linha por item da tabela da spec, com perfil (dono, membro, celular) e o seletor do lugar novo. Nasce vermelho nos itens novos. (R1, A1)
- Antes de codar, reconferir a tabela contra `Sidebar.tsx`, `SidebarBotMenu.tsx`, `SidebarProfileMenu.tsx` e `studio/StudioRail.tsx` da `main` daquele dia; item novo entra na tabela.

## T2 — Entradas nos nós

- Novo `lib/studio/places.ts`: `placesFor(input: { node: "company" | "bot"; botId?: string; hasTeam: boolean; skillBurger: boolean }): PlaceEntry[]`, com `PlaceEntry = { key: "automations" | "apps" | "files" | "published" | "skill-burgers"; label: LocaleKey; action: Action }`.
- Ligar no painel do nó entregue pela 03 (nó da empresa e do bot).
- Testes: `lib/studio/places.test.ts` (A6), `components/studio/places.dom.test.ts`.

## T3 — Topo

- Novo `components/top/AppTopBar.tsx`: `AppTopBar(): JSX`, com `data-tour="tools"`, `"nav-apps"`, `"nav-automations"` reapontados em `lib/guided-tour.ts`.
- Novo `components/top/use-top-news.ts`: `useTopNews(): { conversations: "waiting" | "unread" | null; inbox: number; account: "failed" | "news" | null }` (sai de `useBotListNews`).
- Reaproveita `SidebarProfileMenu` (sem os atalhos de lugares), `SidebarInboxButton`, `LiveCallPill`, `StorageNotice`.
- `components/inbox/InboxPanel.tsx`: linha "Automações pedem você".
- Testes: `components/top/AppTopBar.dom.test.ts` (A2), `inbox/InboxPanel.dom.test.ts`.

## T4 — Painel de conversas

- `components/Sidebar.tsx`: passa a ser o painel (`data-sidebar-root` fica), sem `SidebarFooter`, `SidebarPhoneBar`, alça e densidade; rodapé com arquivados e páginas fixadas.
- `lib/studio/bot-list-open.ts`: estado só em memória; ⌘\ e Esc.
- `components/SidebarPopoverMenu.tsx`: posição sem a coluna.
- Não renomear os componentes `Sidebar*`: renomear só gera disputa em dezenas de testes.
- Testes: `components/top/conversations-panel.dom.test.ts` (foco, fechar ao escolher, A5), os `Sidebar.*.test.*` afetados.

## T5 — Busca e atalhos

- `components/CommandPalette.tsx`: grupos "Páginas" (de `placesFor`) e "No mapa" (índice usado por `studio/StudioSearch.tsx`).
- `App.tsx`: ⌘1–9 e ⌘⇧[ ] com o painel escondido.
- Testes: `components/CommandPalette.places.dom.test.ts`, `lib/sidebar-shortcut-order.test.ts`.

## T6 — Tela inicial e celular

- `lib/studio/home.ts`: `homeFor(input: { bots: readonly HomeBot[]; viewer: string | null | undefined; saved: Home | null; phone: boolean; talksOnly: boolean; last: string | null }): Home`, e `Home` ganha `{ view: "list" }`. `talksOnly` é verdadeiro quando a leitura do Studio não traz nenhum `can` além do próprio bot.
- `lib/studio/place.ts`, `App.tsx`, `hooks/use-phone-back.ts`; `hooks/use-bot-list-drawer.ts` passa a valer só para o painel.
- Testes: `lib/studio/home.test.ts` (A3, A4), `App.studio.dom.test.ts`, `hooks/use-bot-list-drawer.dom.test.ts`.

## T7 — Retirada

- Matriz da T1 verde.
- `App.tsx`: sai `StudioRail` e o botão `data-phone-corner`; entra `AppTopBar`.
- Apagar: `components/studio/StudioRail.tsx`, `SidebarFooter.tsx`, `SidebarFooterNav.tsx` (movendo `useAutomationsNeedYou` para `lib/automations.ts`), `SidebarConnectApps.tsx` se sem outro uso, `SidebarPhoneBar.tsx`, `SidebarResizeHandle.tsx`, `SidebarSimpleRail.tsx`, e os testes só deles.
- `--rail-beside`: `styles.css`, `NoticeCard.tsx`, `UndoToast.tsx`, `onboarding/SharedWorkspaceHint.tsx`, `Sidebar.tsx`.
- `DESIGN.md`, `docs/contexts/interface-e-desktop/context.md`, `apps/docs/content/docs/`, locales.
- e2e de `scripts/testing/` que usa a coluna: `studio-ui`, `sidebar-attention-ui`, `published-apps-ui`, `computer-panel-focus-ui`, `bot-tools-ui`, `model-switch-ui`, `control-dmz-ui` e os demais achados por `git grep -l "data-rail\|data-sidebar" scripts`.

## Disputas no Studio 2

`App.tsx` e `Sidebar*`: 02. Painel do nó, `StudioTopBar` e `StudioSearch`: 03 e 04. Engrenagem e menu da foto: 06 (o topo só a hospeda). `InboxPanel`: 06 (fila) e 14. Nó da memória e base: 07 e 09, sem arquivo comum.

## Entrega

Por tarefa: testes focados e vizinhos, guardas, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, e2e tocados, capturas em Marinho e Marfim, larga e estreita. Ledger e relatório em `.superpowers/sdd/2027-01-02-08-studio-2-topo-e-retirada-da-barra/`. Gate completo no fim da fase 6.
