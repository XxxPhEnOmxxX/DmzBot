# Ledger 2026-12-21-14, modelo leve para consulta e aviso entre bots

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-21-modelo-leve-entre-bots.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-21-modelo-leve-entre-bots.md) · [ADR 0018](../../../docs/architecture/decisions/0018-modelo-leve-por-instancia.md) · [grilling](grilling.md)

Branch: `dev/2026-12-21-14-modelo-por-tipo-de-turno` · PR: [#223](https://github.com/XxxPhEnOmxxX/DmzBot/pull/223) · CI: vermelho em 2 shards (`agents-proxy.test.ts`, `agents-claude-defer.test.ts`); correção local, ainda sem nova execução

## Estado

Escopo (Q448): T1–T7, T10 e T11; T8 e T9 (telas) saíram para a 2026-12-21-22. Executora `exec-leve`, orquestrada pelo CHEFE. Pronta para revisão.

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| T1 | `6c8e54821e` | `server/routes/bot-patch.test.ts` › `PATCH /api/bots/:id lightPeerTurns`: `expected undefined to be true` |
| T2 | `359fa854fc` | `server/routes/instances.test.ts` › `an instance's light model`: `PATCH /api/instances/a: expected 400 to be 200`; `server/host/light-model-refusals.test.ts`: módulo ausente |
| T3 | `26512e5eb2` | `server/host/light-route.test.ts`: módulo ausente (`Cannot find module ./light-route.ts`) |
| T4 | `6c62e5f670` | `server/host/consult-thread.test.ts`: módulo ausente (`Cannot find module ./consult-thread.ts`) |
| T5 | `5282e7f2e7` | `server/drivers/agents-call.test.ts` › `passes model_tier on as modelTier`: corpo sem `modelTier`; `agents-catalog-wire.test.ts` antes de regravar (golden, perfis e superfície de equipe). `model_tier` acrescenta 169 bytes a cada `tools/list` compacto (todos os 32 perfis, direto e com ponte); `BUDGET_BASELINE` movido +169 nos dois testes |
| T6 e T7 | `84f9080714` (um commit só, porque dividem `light-peer-turns.ts` e o e2e) | T6: `server/light-peer-turns.e2e.test.ts` › `runs consults and standing notices…`: a consulta rodou no modelo do bot; `bot-patch.test.ts` e `instances.test.ts` › `consult conversations`: nada fechado. T7: `quick-model-fallback.test.ts` › `a light model's turn`: 4 vermelhos (sem nova rodada, sem causa); `light-peer-turns.test.ts`: `light.fallback is not a function` |
| T10 | `7d2fd320f8` | `evals/quality/quality.test.ts`: 4 vermelhos (15 casos em vez de 17, casos leves e check `consultThread` ausentes). Os dois testes offline de `world.test.ts` › `light model` e o e2e `does not repeat a turn that already answered…` foram escritos junto com o código e nasceram verdes; cada caso offline tem o contraste `model_tier: "default"`, que o check acusa |
| T11 | (este) | documentos: ADR 0018 `accepted`, dois charters, spec e plano corrigidos, `docs/verification/light-peer-turns.md`, [relatório](report.md) |
| Correção do CI | (este) | os três do CI, repetidos na VM: `agents-proxy.test.ts` (lista de chaves e mensagem de uso, que só ganhou `model_tier`; o teste mudou) e `agents-claude-defer.test.ts` (`default whole: 4569 bytes against 4400`). Descrição de `model_tier` de 94 para 48 caracteres; goldens regravados e `BUDGET_BASELINE` −46 nos dois testes; base do Claude 4400 → 4523 |

## Decisões de execução

- **Limite `model`:** o motor o diz em `runtime.error` (`limit: "model"`), não em `turn.completed`; o driver do Claude, quando o limite vem antes de qualquer atividade, rejeita o `sendTurn` com `TurnUsageLimitRefusedError`. A queda cobre os dois caminhos. A retenção é a de `limitTakeover.modelHeld`.
- **Turno que já respondeu ou agiu:** o limite que chega depois da primeira saída, pergunta ou ferramenta não repete o turno, para não fazer nada duas vezes; o turno termina como hoje e o modelo fica retido.
- **Aviso e trabalho em curso:** o aviso que responde a uma pergunta do colega, ou que cabe no trabalho em andamento que o remetente lhe deu, segue entregue ali, como hoje (`questionRouting.relay`); só o que sobra vai para a conversa de consulta.
- **Fechamento:** mudar `lightModel`, a instância do bot ou `lightPeerTurns` fecha na hora as conversas de consulta vivas; mudar só o esforço do bot fecha na próxima consulta.
- **CLI falsa:** um gancho novo, `FAKE_CLAUDE_MODEL_PLAYS` (recusa ou limite por modelo).
