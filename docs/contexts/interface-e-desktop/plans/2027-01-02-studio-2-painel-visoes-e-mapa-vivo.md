# 2027-01-02-03 — Plano: painel único, visões, nós de conexão, layouts e mapa vivo

**Situação:** aprovada pelo usuário em 2027-01-02.

[Spec](../specs/2027-01-02-studio-2-painel-visoes-e-mapa-vivo.md). React, SVG e canvas nativos; nenhuma dependência, migração ou exclusão de dados. Começa depois da 2027-01-02-02.

## Regras

TDD; só testes focados, guardas de `src/` e catracas (`scripts/testing/*ratchet.test.ts`). Texto novo em `src/locales/en.json` e `pt-br`, com `pnpm i18n:check`. Lógica de servidor em módulos novos, não em `server/index.ts`. Rota nova pede linha em `server/identity/route-permissions.ts`. Cinco entregas, cada uma com PR próprio para a `main`, com tela conferida em Marinho e Marfim, larga e estreita, com dados de teste. Charter e `DESIGN.md` entram na entrega que muda o assunto.

## Entrega 1 — painel único (R1)

- **T1** `src/components/studio/panel/StudioPanel.tsx`, `StudioShell.tsx`: abas Conversa e Configurar, conversa sempre montada. Interface: `PanelTarget = { node: string; tab: "chat" | "config" }`; `StudioShell` recebe `config: ReactNode`. Teste: `panel/StudioPanel.dom.test.ts`, “the draft survives a change of tab”.
- **T2** `panel/PanelBody.tsx` (por espécie), reaproveitando `card/`, `nodes/`, `open/`, `channels/`, `people/`; `StudioPage.tsx` (um `onChoose`). Teste: `StudioPage.dom.test.ts`, “a click on any kind of node opens the panel”.
- **T3** celular e limpeza: `StudioTreeView.tsx`, `open/OpenNode.tsx`, `open/use-open-places.ts`, `lib/studio/config/open-tree.ts`, `card/BotCardPage.tsx`, `StudioPeek.tsx` deixam de abrir nó. Excluir arquivos entra na aprovação deste plano. Teste: `panel/StudioPanel.dom.test.ts`, “on a phone the panel is the page”.
- Documentos: `DESIGN.md` 2 e 18; charter de Interface.

## Entrega 2 — zoom sem detalhe e canvas (R6)

- **T4** `lib/studio/detail.ts` (saem níveis e `createDetail`), `visible.ts` (sai `MAX_DRAWN`), os nós (um tamanho só, no formato de T22). Teste: `detail.test.ts`, “the zoom changes no node”.
- **T5** novo `components/studio/map/MapCanvas.tsx` e `lib/studio/paint.ts`: `paint(ctx, scene: PaintScene, view: View): void`; DOM até 350 visíveis; lotes abaixo de 0,16; nó em foco em DOM; minimapa intacto. Teste: `lib/studio/paint.test.ts`, “above 350 in view nothing is left out”; `StudioCanvas.dom.test.ts`, “the focused node stays in the page”.
- **T6** `StudioList.tsx`: famílias, itens, linhas sob demanda e “Ver em lista”. Teste: `StudioList.dom.test.ts`, “every node is reachable by keyboard”.
- **T7** medida: `scripts/testing/studio-scale.test.ts` com 2.269 e 11.336 nós; registrar os milissegundos no ledger (aceite: todos os nós; tempo é registro, não gate).

## Entrega 3 — visões, layouts, ordem, formato e preferências (R2 a R4, R9)

- **T8** `shared/studio-prefs.ts`: `StudioPrefs { view: "structure"|"units"|"bots"|"links"|"resources"; layout: "lr"|"tb"|"mm"|"blocks"; sort: "manual"|"name"|"action"; links: ("bot-bot"|"bot-person"|"person-person")[]; hidden: StudioType[]; activity: "full"|"soft"|"off"; shapes: NodeShapes }`, com `NodeShapes = Partial<Record<"units"|"agents"|"resources", "ball"|"square">>`; grupo ausente segue a empresa. Teste: `studio-prefs.test.ts`.
- **T9** `server/person-preferences.ts`, `server/routes/me.ts`, `route-permissions.ts`, `server/app-settings/registry-preferences.ts`. Teste: `server/routes/me-studio.test.ts`, “only one's own, and no script token”; e em `registry-preferences` o ajuste pela conversa. Padrão da empresa: `studio.nodeShapes` em `config.ts` e `registry-config.ts`, `org.manage` em `app-settings/permissions.ts`; o `GET` responde `{ prefs, company: NodeShapes }`. Teste: “the company's shape takes org.manage”.
- **T10** `lib/studio/views.ts`: `viewTree(tree, view, prefs): StudioTree` e `orderTree(tree, sort, urgency)`. Teste: `views.test.ts`, “each view, filter and switch”; “hidden unit keeps its children”.
- **T11** `lib/studio/layout.ts`, `curves.ts`, `areas.ts`, `drag.ts`: `layoutTree(tree, opened, sizeOf, kind)`. Teste: `layout.test.ts`, “no two boxes overlap in the four layouts”.
- **T12** `StudioTopBar.tsx`, `StudioViews.tsx`, novo `lib/studio/use-studio-prefs.ts`. Teste: `StudioViews.dom.test.ts`, “the choice comes back”.

- **T22** `lib/studio/shape.ts`: `shapeOf(kind: StudioType, own: NodeShapes, company: NodeShapes): "ball"|"square"` e `shapeBox(box, kind, label: "below"|"beside"): { x; y; side }`, usados pelos nós, `curves.ts`, `paint.ts` e `ActivityLayer.tsx`. Entra na entrega 2, com o formato de fábrica; o botão **Formato** (`StudioTopBar.tsx`) entra com a T12. Teste: `shape.test.ts`, “own choice, then the company's, then the factory's”; “a line ends on the edge of both shapes”; `StudioTopBar.dom.test.ts`, “changing the shape moves no node”.

## Entrega 4 — seis nós e capacidades (R5)

- **T13** extrair `engineBrought(bot, driver): ConnectionId[]` para `server/host/bot-connections.ts` e usar em `server/studio/items.ts` (estado `engine`); `server/index.ts` só passa `engineOf`. Teste: `items.test.ts`, “what the engine brings shows and cannot be disconnected”.
- **T14** `server/studio/branches.ts`, `shared/studio.ts`: `StudioNode.inherited?: Record<string, string[]>`. Teste: `branches.test.ts`.
- **T15** esperas como itens `wait` em `server/studio/automations.ts`, para quem já as lê. Antes, conferir a rota que hoje as lista; sem rota por perfil, parar e reportar. Teste: `automations.test.ts`, “a wait shows to who reads it today”.
- **T16** `lib/studio/tree.ts` (as seis famílias), `components/studio/families.ts`, `ItemNode.tsx`. Teste: `tree.test.ts`, “six families, only with content”.
- **T17** `use-studio.ts`: sem `open` acima de 50 bots abertos. Teste: `use-studio.dom.test.ts`.

## Entrega 5 — base do mapa vivo (R7, R8)

- **T18** `shared/studio-activity.ts`: `StudioAct { id: string; bot: string; target: string | null; link?: string; phase: "start"|"end"; ok?: boolean; label?: string; count: number }`. `server/studio/activity.ts`: `createStudioActivity(deps): { onEvent(event: RuntimeEvent): void; close(): void }`. Teste: `activity.test.ts`, “each call lights its node”, “no input ever leaves”, “the rate ceiling”.
- **T19** `server/studio/activity-audience.ts`: `actsFor(viewer, acts): StudioAct[]`, usando os mesmos predicados de `items.ts` (exportá-los). Teste: `activity-audience.test.ts`, “another person's own bot says nothing”.
- **T20** envio: `server/host/stream-authority.ts` (`studio-act` só para pessoa), `server/index.ts` (assinar e difundir sem `replayBuffer`). Teste: `server/studio/activity.e2e.test.ts`, com motor falso, “only who reads the item receives it”.
- **T21** `lib/studio/activity.ts` (`createActivity(): { push(acts); at(node); subscribe }`), `components/studio/map/ActivityLayer.tsx`, seção “Agora” no painel, `use-map-activity.ts`. Teste: `lib/studio/activity.test.ts`, “a closed branch lights the one above”; `map/ActivityLayer.dom.test.ts`, “reduced motion and off do not move”.
- Documentos: `DESIGN.md` 10; charter de Servidor e conversas.

## Ordem e paralelo

1 → 2 → 3 → 4 → 5 na junção. Podem ser escritos em paralelo, sem disputar arquivo: T8 e T9; T11; T13 a T15; T18 e T19; T5, depois da T22. T1 a T3, T4, T12, T16 e T21 mexem nas mesmas telas e vão em série.

## Disputa com outras mudanças do Studio 2

| Arquivo | Mudanças |
| --- | --- |
| `StudioPage.tsx`, `StudioTreeView.tsx`, `detail.ts` | 02 (antes), 04, 08 |
| `StudioTopBar.tsx`, `StudioShell.tsx` | 02, 06, 08 |
| `shared/studio.ts`, `server/studio/items.ts`, `view.ts` | 04, 05, 09, 14 |
| `panel/` | 04, 05, 06, 07, 14 (só começam depois da entrega 1) |
| `server/studio/activity.ts` | 04, 07, 14 (acrescentam tipos) |
| `DESIGN.md`, locales, charters, `server/index.ts` | todas |

## Cobertura

R1→A1→T1–T3; R2→A2→T8, T10, T12; R3→A3→T10, T11; R4→A4→T8, T9, T12; R5→A5→T13–T17; R6→A6→T4–T7; R7→A7→T18–T21; R8→A8→T18, T21; R9→A9→T8, T9, T11, T12, T22.

## Entrega final

Por entrega: testes focados, revisão do diff, ledger, PR. No fim da fase 3, o gate completo e a troca do site de testes, já permitidos no roadmap. A mudança só vira `entregue` com as cinco entregas na `main`.
