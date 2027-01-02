# 2027-01-02-14 — Plano: nó Humano

**Situação:** aprovada pelo usuário em 2027-01-02.

[Spec](../specs/2027-01-02-studio-2-no-humano.md). TDD, drivers falsos, migração só aditiva, sem dependência nova, sem subagentes. Cinco entregas, cada uma com branch, PR para a `main`, testes focados, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, charters e ledger. Depende de 03 (painel), 04 (“+”) e 05 (herança).

## Entrega A — um nó por pessoa (depois da 03)

1. **Nó único e privacidade** (R1, A1). `server/studio/structure.ts`, `people.ts`, `person-channels.ts`, `view.ts`, `shared/studio.ts`. Interface: `StudioNode.availability?: "available" | "quiet" | "awaiting" | "off"`, `StudioNode.botId?: string` (só ao dono). Teste: `server/studio/structure.test.ts` “another person's node carries name, role and availability only”.
2. **Órfãos ao desativar** (R2, A2). Novo `server/identity/left-behind.ts`; `server/routes/identity-admin.ts`; `route-permissions.ts`. `leftBehind(personId): { bots; units; automations; links; personLinks; calls }`. Teste: `server/identity/left-behind.test.ts` “lists what has nobody else”.
3. **Tela.** `src/components/studio/PersonNode.tsx`, `StudioList.tsx`, `src/lib/studio/tree.ts`, confirmação de desativar, `src/locales/*`, `DESIGN.md` 18. Testes `.dom` ao lado; capturas D3.

## Entrega B — ligação, dúvida e tarefa (depois de A, 04 e 05; só tem efeito com a U1)

4. **Contrato e tabela** (R3). Novo `shared/person-link.ts`, `server/identity/person-links.ts`, `identity/db.ts` (próxima versão livre), `audit-events.ts`.
   - `type Ask = "doubt" | "approval" | "task" | "conversation"`; `type Command = "order" | "task"`
   - `PersonLink { id; person; end: {kind:"bot"|"unit"; id}; asks: Ask[]; commands: Command[]; authority: Authority[]; hours: number; position: number; interrupt: boolean; interruptOffByPerson?: true; approveVia: Partial<Record<ActionClass, "channel">> }`
   - `chain(botId, ask): { person: string; link: string | null; skipped?: "invited" | "disabled" }[]`

   Teste: `server/identity/person-links.test.ts` “a unit's link reaches bots below, own links come first”.
5. **Rotas, operações e ferramenta** (A3). Novos `server/routes/person-links.ts`, `server/studio/person-link-operations.ts`; `studio/apply.ts`, `impact.ts`, `link-operations.ts`, `action-class.ts` (`grant-access`), `route-permissions.ts`, ADR nova e notas. Testes: `server/routes/person-links.test.ts` “only who may creates; nobody else reads”.
6. **Chamadas** (R4, R5). Novos `shared/person-call.ts`, `server/demands/calls.ts`, `server/routes/calls.ts`; `demands/store.ts`, `clock.ts`, `lifecycle.ts`, `view.ts`, `drivers/agents-demands-tool.ts`, `routes/internal-demands.ts`, `host/demands-host.ts`.
   - `PersonCall { id; demand; bot; kind: Ask; pending?: string; called: {person; at; deadline}[]; answeredBy?: string; state: "open"|"answered"|"exhausted"|"cancelled"; version }`
   - `open()`, `due(now)`, `act(id, by, CallAction): { ok: true } | { ok: false; refused: "missing" | "answered" | "bad" }`

   Testes: `server/demands/calls.test.ts` “silence walks the chain and authorizes nothing”, “the first of two answers wins”, “declining, forwarding, snoozing keeps the deadline”; e2e `server/demands-calls.e2e.test.ts` “a background bot asks and goes on with the answer”, com reinício.
7. **Recurso opcional** (R8, A10). `demands/escalate.ts`, `host/demand-raises.ts`, `identity/unit-work.ts`, `studio/structure.ts` (`missingOf`), `AssemblyNote.tsx`. Teste: `escalate.test.ts` “a linked person replaces the raise, none keeps it”.
8. **Avisos e formato** (R6, R12). `person-preferences.ts` (`summaryAt?: string[]`, `requestStyle?: string`), `app-settings/registry-preferences.ts`, `app-settings/permissions.ts`, novo `server/host/call-notices.ts`, `host/person-inbox.ts`, `demands/wake-prompt.ts`. Teste: `call-notices.test.ts` “only a link that may interrupt breaks the quiet hours”, “the rest go together at their times”.
9. **Tela.** Linha e painel da ligação, cartão da chamada na caixa de entrada, espera na demanda: `StudioLines.tsx`, novos `src/components/studio/PersonLinkPanel.tsx` e `src/components/CallCard.tsx`, componentes atuais da caixa. Testes `.dom`; capturas.

## Entrega C — alçada (depois de B)

10. **Descrever a espera** (R7). `shared/mandate.ts`, `server/host/mandate-action.ts`, `mandate-store.ts`, `mandate.ts`, `mandate-gate.ts`.
    - `PendingAction.delegable?: { shown: string; money: boolean }` (ausente: comando, lote, proxy, vários atos, cortado); apagado ao fechar.

    Teste: `mandate-action.test.ts` “a batch, a command or a cut body is not delegable”.
11. **Cobertura e sim** (A7, A8). Novo `server/demands/authority-cover.ts`; `authority.ts`, `mandate.ts`.
    - `Authority { cls: ActionClass; tool?: {server?: string; name: string}; value?: {arg: string; max: number; currency?: {arg: string; is: string}} }`
    - `covers(authority, pending): { ok: true; value?: number } | { ok: false; why: "type" | "unchecked" | "over" }`
    - `mandates.answer(id, allow, person, via?: { link: string })`; o uso reconfere.

    Testes: `authority-cover.test.ts` “what cannot be checked is not covered”; `authority.test.ts` “a delegated yes runs once and never beyond either person”.
12. **Registro e web** (A9). `audit-events.ts`, `routes/calls.ts`, `host/messenger-asks.ts` (cartão de chamada só para classe com o canal ligado em `approveVia`; a leitura da resposta é da entrega D da 2027-01-02-21, feita junto), `PersonLinkPanel.tsx`, `CallCard.tsx`. Teste: e2e `server/demands-delegated-yes.e2e.test.ts` “recorded; from a messenger only for a class the link opens; a doubt or a condition does nothing”.

## Entrega D — conversa, ordens, regra, assuntos (depois de B)

13. **Passagem** (R9, A11). `work-lines/access.ts`, `actions.ts`, `hold.ts`, `demands/calls.ts`. Teste: `access.test.ts` “the accepted handoff opens that line alone, until returned”.
14. **Ordens e regra** (R10, A12). `demands/commands.ts`, `wake-prompt.ts`, `calls.ts`, `profile-revision.ts`, ferramenta. Testes: `calls.test.ts` “a conflict stops and calls the unit's responsible”, “three equal answers propose, approvals never”.
15. **Assuntos liberados** (R11, A13). `person-preferences.ts` (`releasedTopics?: string[]`), `host/representative.ts`, `host/person-inbox.ts`. Teste: `representative.test.ts` “a call is left to the person unless the topic was released”.

## Entrega E — recursos pela conversa (depois de A e da 05; não depende de B nem da U1)

16. **Ligações** (R13, A15). `server/identity/person-resources.ts`, `identity/db.ts`, `audit-events.ts`; operação `set_person_resource` com prévia. `type ResourceLevel = "consult" | "contribute" | "care"`; `levelOf(person, resource): { level: ResourceLevel; via: "member" | "members-link" | "person-link" } | null`. Teste: `person-resources.test.ts` “a member consults and contributes by default, and loses it on leaving”.
17. **Ferramenta do bot pessoal** (R14, R15, A16, A17). `server/drivers/agents-catalog.ts` e goldens (`sector`), `server/routes/internal-sector.ts`, `server/host/person-sector-host.ts`. Cada ação chama a rota ou operação que já existe, com a autoridade da pessoa do turno; Informações entram com a 09. Testes: `internal-sector.test.ts` “only the person's own turn”, “outside content never acts”, “replacing asks first”; e2e `server/person-sector.e2e.test.ts`.
18. **Tela.** Nível no painel da ligação e no painel do setor (“Membros podem”): `PersonLinkPanel.tsx`, novo `panel/MembersMay.tsx`. Quarto filtro de Conexões, `"person-resource"` em `StudioPrefs.links` (`shared/studio-prefs.ts`, `lib/studio/views.ts`, `StudioTopBar.tsx`), com as linhas recortadas no servidor. Testes `.dom` e `person-resources.test.ts` “only the person and who manages the resource read a link”; capturas. (R16, A18)

## Ordem e paralelo

A: 1 → 3; 2 em paralelo. B: 4 → 5 e 6 em paralelo → 7 e 8 em paralelo → 9. C: 10 → 11 → 12. D: 13, 14 e 15 depois de B, com 13 e 14 em sequência (`calls.ts`); D não espera C. E: 16 → 17 e 18 em paralelo, junto de B.

## Disputas com outras mudanças do Studio 2

- `shared/studio.ts`, `server/studio/{structure,view,apply,impact,link-operations}.ts`: 03, 04, 05, 06.
- `src/components/studio/*`, `src/lib/studio/*`, `DESIGN.md` 18: 03, 04, 05, 06, 08.
- `server/identity/db.ts` (número da versão), `audit-events.ts`, `route-permissions.ts`: 05, 06, 09.
- `server/person-preferences.ts` e `src/locales/*`: 2027-01-01-02 (e-mail das pessoas), 06, 08.
- `server/demands/*`: 06 (fila e suplente, que usa `chain()`).

## Efeitos

Migrações aditivas: `person_links` (`identity.db`), `person_calls` (`runtime.db`). Nenhum serviço real nem gravação externa nos testes. Desfazer: reverter o PR; tabelas ficam. Provas com canal real ficam para o usuário.
