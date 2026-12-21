# Ledger 2026-12-21-14, modelo leve para consulta e aviso entre bots

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-21-modelo-leve-entre-bots.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-21-modelo-leve-entre-bots.md) · [ADR 0018](../../../docs/architecture/decisions/0018-modelo-leve-por-instancia.md) · [grilling](grilling.md)

Branch: `dev/2026-12-21-14-modelo-por-tipo-de-turno` · PR: nenhum · CI: nenhum

## Estado

Escopo (Q448): T1–T7, T10 e T11; T8 e T9 (telas) saíram para a 2026-12-21-22. Executora `exec-leve`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| T1 | `6c8e54821e` | `server/routes/bot-patch.test.ts` › `PATCH /api/bots/:id lightPeerTurns`: `expected undefined to be true` |
| T2 | `359fa854fc` | `server/routes/instances.test.ts` › `an instance's light model`: `PATCH /api/instances/a: expected 400 to be 200`; `server/host/light-model-refusals.test.ts`: módulo ausente |
| T3 | `26512e5eb2` | `server/host/light-route.test.ts`: módulo ausente (`Cannot find module ./light-route.ts`) |
| T4 | `6c62e5f670` | `server/host/consult-thread.test.ts`: módulo ausente (`Cannot find module ./consult-thread.ts`) |
| T5 | (este) | `server/drivers/agents-call.test.ts` › `passes model_tier on as modelTier`: corpo sem `modelTier`; `agents-catalog-wire.test.ts` antes de regravar (golden, perfis e superfície de equipe). `model_tier` acrescenta 169 bytes a cada `tools/list` compacto (todos os 32 perfis, direto e com ponte); `BUDGET_BASELINE` movido +169 nos dois testes |
