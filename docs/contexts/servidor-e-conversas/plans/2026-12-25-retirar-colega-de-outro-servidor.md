# Plano — Retirar o colega de outro servidor (2026-12-25-04)

Spec: [2026-12-25-retirar-colega-de-outro-servidor](../specs/2026-12-25-retirar-colega-de-outro-servidor.md) · ADR: [0029](../../../architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md). **Aprovado pelo usuário em 2026-12-25** (Q869, “Sim”, relatado pelo Chefe).

Branch `dev/2026-12-25-04-retirar-colega-de-fora`, sobre a emenda da 13-14. **Restrições:** TDD; `server/index.ts` só diminui; um dono por vez em `server/index.ts`, `route-permissions.ts` e `src/locales`; sem dependência nova, sem migração, sem serviço real. Entra antes da L7b da 13-14.

## Tarefa 1 — testes vermelhos

- Novo `server/no-other-instance.e2e.test.ts`: servidor isolado com `remote-teammates.json` semeado apontando para um servidor falso. (a) `list_bots` de um bot não traz `remote-`; (b) `coordinate_bots` para `remote-<id>` e para o nome dele é recusado; (c) `GET` e `POST /api/remote-teammates` como administrador: 403 `route_undeclared`; (d) o servidor falso não recebe nada; (e) a API do bot daqui continua respondendo a uma chave válida (guarda do que fica, verde desde já).
- Nova catraca `scripts/testing/no-other-instance-ratchet.test.ts`: em `server/`, `shared/`, `src/` e `scripts/`, nenhum arquivo nomeia `remote-teammate`, `RemoteTeammate`, `remoteHandoff` nem `REMOTE_PREFIX` de colega (fora ela e o e2e acima).

## Tarefa 2 — servidor

- **Apagar:** `server/remote-teammates.ts` e `.test.ts`; `server/routes/remote-teammates.ts`; `server/host/remote-teammate-handoff.ts` e `.test.ts`; `server/remote-teammate-outside.e2e.test.ts`.
- **`server/index.ts`:** o import; em 2905 sai `remoteTeammates`/`remoteHandoff` (a mesma linha cria `handoffFiles`, que fica); 2927, o `host` deixa de ser embrulhado; 7849, a rota; 7901 e 7902, o nome de colega de fora; 10926, `list_bots`; 11504, `coordinate`; em 2250, `eventTurn` se ficar sem uso.
- `server/identity/route-permissions.ts`: a linha de `/api/remote-teammates/*`.
- `server/peer-delivery.ts`: `withTargetsHere`, se só o repasse de fora a usar em produção, com os testes dela; `server/host/outside-lineage.ts`: `eventTurn`, do mesmo modo. Conferir antes de tirar.

## Tarefa 3 — tela e textos

- **Apagar:** `src/components/RemoteTeammatesSettings.tsx` e `.dom.test.ts`.
- `src/components/settings/pages/BotsPage.tsx`, `settings-index.ts`, `shared/settings-places.ts` (gerado por `scripts/gen-settings-places.ts`), e as referências em `settings-permissions.test.ts`, `admin-rows.dom.test.ts` e `TeammateSkillsSettings.dom.test.ts`.
- `src/locales`: as chaves `settings.remoteTeammates.*` em `en`, `pt-br` e `source-hashes.json`.

## Tarefa 4 — ponta `external` das ligações

- `shared/agent-link.ts` e `shared/agent-link-view.ts` (o tipo sai), `server/agent-links/{policy,fixtures}.ts`, `managesExternals` em `server/host/agent-link-facts.ts`, `shared/mandate.ts` (`mayAsk`), o comentário em `server/agent-links/turn.ts`, e os casos em `policy.test.ts`, `reach.test.ts` e `agent-link-facts.test.ts`.
- **Fica:** o `CHECK` de `identity.db`, que ainda aceita `external` (tirar seria migração); `WorkSubject "external-agent"`, que é o runtime externo.

## Tarefa 5 — documentos

- `docs/bot-api.md`: sai “bot to bot across servers”; entra que a API é para programas e **não é para ligar uma instalação do DmzBot a outra** (Q868).
- `docs/runtime-contract.md`: a linha do colega de outro servidor.
- `context.md` de Servidor e conversas; registro e ledger da mudança; relatório. `announcements/releases.json` e registros antigos são histórico e não mudam.

## Efeitos e segurança

Apaga código e testes (lista acima); nenhum dado. Muda o que o produto faz: quem cadastrou colega de fora o perde. Sem subagentes e sem operação Git além de commits locais; push, PR e junção são do Chefe.

## Verificação e entrega

`vt run` do e2e novo, da catraca, das catracas de `scripts/testing/` (rotas e tamanho do `index.ts` podem pedir o novo teto), `scripts/changes.test.ts`, `server/user-errors.test.ts`, `server/peer-delivery.test.ts`, `server/skill-burger/partial-delegation.test.ts`, `server/host/outside-lineage.test.ts`, `server/agent-links/`, `server/host/mandate.test.ts`, `server/bot-api*.test.ts`, `server/external-runtime*.test.ts`, `server/identity/`, `src/components/settings/`, `src/locales/`; `tc`, lint e `i18n:check`; Ajustes → Bots conferido em 1440 e 390 px, duas aparências. A trilha remoção pede o gate completo, que só roda com o sim do usuário: no goal, o do fim.

Commits: `test(servidor): …`, `refactor(servidor): …`, `refactor(interface): …`, `docs(changes): …`, todos com `(2026-12-25-04)`.
