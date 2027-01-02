# 2027-01-02-05 — Plano: herança personalizável e “Por que ele tem isto?”

**Situação:** proposta, espera a aprovação do usuário.

[Spec](../specs/2027-01-02-studio-2-heranca-personalizavel.md). TDD; só testes focados, catracas e guardas; texto novo em `en.json` e `pt-br` com `pnpm i18n:check`. Lógica em módulos novos, não em `server/index.ts`. Migração aditiva. Começa depois da entrega 1 da 03 (painel) e antes da 14. Duas entregas, cada uma com PR: **E1** (T1–T7), sem mudança de comportamento; **E2** (T8–T16).

## Tarefas

**E1 — uma função só**

1. `server/item-access.ts`: `ItemKey`, `NodeRef`, `Reach = "here"|"below"|"chosen"`, `ItemSnapshot { units; bots; links; rules; offs }`, `Verdict { has: boolean; via?: NodeRef; reach?: Reach; required?: boolean; off?: NodeRef; limit?: string }`, `resolveItem(snapshot, botId, item): Verdict`. Teste: `item-access.test.ts`, uma linha por regra e conflito (A2).
2. `server/identity/db.ts` (próxima versão) e `server/identity/item-rules.ts`: `createItemRules(db)` com `list`, `setRule`, `setOff`, `forget(item|node)`, `subscribe`; ligado em `server/identity/service.ts`. Teste: `item-rules.test.ts`, “an old base gains no row and reads as today”.
3. Retrato de hoje: `server/host/item-access-host.ts` monta `ItemSnapshot` de `resource_grants`, `group-skills.json`, opt-outs, unidades e bots. Teste: `item-access.parity.test.ts`, respostas iguais às de hoje (A3).
4. Ferramentas: `server/identity/resource-grants.ts` (`granted`, `atOnce`, `regrouped`, `gains`, `losses` delegam), `server/unit-grants.ts`, `server/company-apps.ts`, `server/host/mcp-servers-host.ts`, `team-connections-host.ts`, `server-connections.ts`, `mcp-share-host.ts`, `connection-asks-host.ts`. Teste: os existentes e a paridade.
5. Escolha do bot: `effectiveToolChoice(bot, verdicts)` em `server/item-access.ts`, consumida por quem hoje lê a lista para decidir acesso (`connector-gate.ts`, `connector-app-tools.ts`, `connector-verdict.ts`, `email/host.ts`, `host/connector-cards.ts`, `host/mcp-chat.ts`, `new-bot-start.ts`, `routes/mcp-servers.ts`, `routes/resource-grants.ts`). Os que só gravam, exportam ou importam ficam como estão, na lista permitida. Teste: `scripts/testing/item-access-ratchet.test.ts` (A1).
6. Skills: `server/skill-library.ts`, `server/department-skills.ts`, `server/routes/bot-skills.ts`. Teste: `skill-library.test.ts` e paridade.
7. Memória e instruções: `server/team-memory.ts` (`promptSelection` e `search` com lista de escopos; escrita só no próprio), `server/unit-context.ts` (`composeInstructions(snapshot, botId): Part[]`, `Part { from: NodeRef; text: string; required: boolean }`), chamadas em `server/index.ts`. Teste: `unit-context.test.ts`, “an untouched base writes the same prompt”.

**E2 — o que o usuário vê**

8. Operações: `server/studio/inheritance-operations.ts` (`set_item_reach`, `set_item_required`, `set_item_use`, `set_instructions_replace`), registro em `operations.ts`, tipos em `shared/studio.ts`, recusa 409 em `resource-operations.ts` e `choice-operations.ts`, `routes/bot-patch.ts`. Teste: `inheritance-operations.test.ts`, “a subgroup manager only reduces” (A4, A5).
9. Ligação nova grava “abaixo” (memória não): `server/resource-release.ts`, `server/skill-library.ts`, `resource-operations.ts`; arquivar e remover limpam em `host/org-setup-host.ts` e `host/mcp-grants.ts`. Teste: `inheritance-operations.test.ts`, “a new link goes below, an old one stays”.
10. Prévia: `server/studio/impact.ts`, `server/routes/bot-unit.ts`, `host/org-setup-host.ts` comparam dois retratos pelas quatro famílias. Teste: `impact.test.ts`, “the preview is the effect” (A8).
11. Aviso e corte: `host/item-access-host.ts` publica ganhos e perdas por bot para `mcp-servers-host`, `resource-revoked-news.ts` e audiência de skill. Teste: `server/item-revocation.e2e.test.ts`, motor falso (A10).
12. Leituras: `server/studio/items.ts` (`why`), `packages/phone-protocol/src/studio.ts`, `server/routes/studio.ts` (`GET /api/studio/instructions/:node`), `route-permissions.ts`. Teste: `items.test.ts` e `routes/studio.test.ts`, “no reader learns more” (A9).
13. Respostas e MCP interno: `routes/internal-mcp-release.ts`, `team-setup-requests.ts`, `host/studio-tool-host.ts` (ferramenta e mandato “Dar acesso”). Teste: `server/mcp-share.e2e.test.ts`, “who has it agrees with what each bot gets” (A10).
14. Memória e instruções herdadas ligadas no turno e na busca. Teste: `server/team-memory-scope.test.ts`, “an inherited memory is read only” (A6); `unit-context.test.ts`, “replace keeps the mandatory ones” (A7).
15. Tela: `src/components/studio/panel/InheritanceSection.tsx`, `WhyRow.tsx`, `InstructionsSection.tsx`, `src/lib/studio/why-words.ts`, locales. Teste: `panel/InheritanceSection.dom.test.ts`, “the options follow what the reader may do”.
16. Nova ADR, notas nas ADRs 0014 e 0025, charters de Identidade e acesso e Servidor e conversas, `DESIGN.md` seção 18, fixture de verificação, capturas.

## Ordem e paralelo

- T1 e T2 juntas; depois T3.
- T4–T5, T6 e T7 em paralelo (arquivos distintos; `server/index.ts` só na T7).
- E2: T8 antes de T9 e T10; T11, T12 e T14 em paralelo; T13 depois de T8; T15 depois de T12; T16 no fim.

## Disputa com outras mudanças do Studio 2

| Arquivos | Com |
| --- | --- |
| `server/identity/db.ts` (número da versão) | toda mudança com migração (06, 14) |
| `server/studio/items.ts`, `view.ts`, `shared/studio.ts`, `phone-protocol/src/studio.ts` | 03, 04, 09, 14 |
| `server/studio/operations.ts`, `resource-operations.ts`, `choice-operations.ts` | 04, 14 |
| `skill-library.ts`, `mcp-servers-host.ts`, `internal-mcp-release.ts` | 04 |
| `team-memory.ts`, `unit-context.ts` | 07, 09 |
| `panel/` | 03, 04, 06, 07, 14 |
| `server/index.ts`, `route-permissions.ts`, locales, `DESIGN.md`, charters | todas |

## Efeitos

Duas tabelas novas; nada apagado nem convertido; sem dependência, serviço real ou gravação externa.
