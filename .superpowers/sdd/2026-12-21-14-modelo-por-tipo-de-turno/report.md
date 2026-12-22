# Relatório 2026-12-21-14, modelo leve para consulta e aviso entre bots

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-21-modelo-leve-entre-bots.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-21-modelo-leve-entre-bots.md) · [Ledger](ledger.md) · [Verificação](../../../docs/verification/light-peer-turns.md)

T1 a T7, T10 e T11 (Q448). As telas (T8 e T9) são a 2026-12-21-22.

## Resultado

Com `lightModel` na instância e `lightPeerTurns` no bot, a consulta e o aviso que ele recebe rodam no modelo leve, numa conversa própria. Se esse modelo é recusado ou bate no limite dele, o turno sai uma vez no modelo do bot, com aviso. Nada liga a função: sem os dois campos, a entrega é a de hoje. A função se liga só pela API.

## Medidas

- `tools/list` compacto: +123 bytes em cada um dos 32 perfis diretos e dos 32 com ponte, ligada ou não a função (perfil padrão 63.975 → 64.098; com ponte 17.984 → 18.107). Eram +169 antes da correção do CI, que encurtou a descrição. O Antigravity CLI ganha só o `enum`, sem descrição.
- Começo de todo turno do Claude de um Chefe: 4.400 → 4.523 bytes (+2,8%; eram 4.569). Num bot que não é Chefe não muda: `coordinate_bots` fica adiado.
- `server/index.ts`: 12.850 linhas antes e depois. `server/store.ts` não mudou.
- Qualidade, custo e latência com modelo real: **não medidos**. Previsão do runner para a passada dos 17 casos: ~35 turnos, ~US$ 3,45. Cada rodada pede autorização.

## Testes e gate (2026-12-21)

| Comando | Resultado |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` | saída 0 nos três |
| `vitest run evals/quality server/light-peer-turns.e2e.test.ts` | 4 arquivos, 34 testes passam |
| testes focados da T1 à T7, goldens, quatro catracas e `src/locales` | 34 arquivos, 428 passam, 3 `todo` |
| `server/direct-coordination.e2e.test.ts`, 12 casos escolhidos por nome (aviso, retomada, conversa ocupada, trabalho paralelo) | 12 passam |

O `direct-coordination.e2e` inteiro **não foi concluído na VM**: uma rodada passou de 10 minutos sem resultado e foi interrompida. Fica para o CI.

## Correção do CI do PR #223

O CI acusou três testes que a VM não tinha rodado. A mensagem de uso de `coordinate_bots` manteve tudo o que ensinava e só ganhou `model_tier`: ali mudou o teste, que agora também recusa um `model_tier` inválido. O orçamento do Claude pediu a descrição mais curta: "consult/notice: light unless default (own model)", 48 caracteres em vez de 94.

| Comando | Resultado |
| --- | --- |
| `pnpm lint`, `pnpm typecheck` | saída 0 nos dois |
| catálogo, ponte, orçamentos, chamada e proxy (9 arquivos) | 431 passam |
| demais testes, fora os e2e, que citam `coordinate_bots` ou o catálogo (74 arquivos) | 1.759 passam |
| e2e `light-peer-turns`, `handoff-in-my-folder`, `agents-bridge` | 11 passam |

Os outros e2e que citam `coordinate_bots` não foram repetidos na VM; ficam para o CI.

## Conferência pela fixture isolada

Motor falso, `DMZ_DATA_DIR` temporário. Padrão: os dois campos ausentes. Ligada pela API:

- duas consultas caíram na mesma conversa `kind: "consult"`, no modelo leve;
- com o modelo leve recusado: uma resposta só, a linha "The lighter model … was not available, so … answers instead.", conversa fechada, `lightModelRefused: true` e uma linha no log;
- a consulta seguinte foi para a conversa de trabalho, no modelo do bot;
- a conversa de consulta e a linha de aviso apareceram também no feed (`/api/events`).

## Critérios da spec

| Critério | Prova |
| --- | --- |
| 1, 4 (como hoje) | `light-peer-turns.e2e` › `sends a consult as today…`; `light-route.test.ts`, condições negadas uma a uma |
| 2, 3, 7, 10 | `light-peer-turns.e2e` › `runs consults and standing notices…`; `consult-thread.test.ts` (audiências) |
| 5, 6 | `light-peer-turns.e2e`, recusa, limite e limite depois da resposta; `quick-model-fallback.test.ts` (`engine` e `credits` não trocam) |
| 8 | goldens regravados, só com a propriedade nova |
| 9 | conferência acima |

## Desvios do plano

- O limite `model` chega em `runtime.error` ou na rejeição do `sendTurn`, não em `turn.completed`; a retenção é de `limitTakeover`. Spec e plano corrigidos.
- Limite depois de qualquer saída ou ferramenta não repete o turno; aviso que responde a uma pergunta ou cabe no trabalho em curso segue como hoje. Escritos na spec.
- T6 e T7 num commit só. Dois testes offline da T10 e o e2e do limite depois da resposta nasceram junto com o código, sem vermelho próprio.
- `server/testing/fake-claude-cli.ts` ganhou um gancho, `FAKE_CLAUDE_MODEL_PLAYS`.

## Pendências

- Autorizar a medida com modelo real (`chefe-consulta`, `chefe-consulta-leve`, `chefe-aviso-leve`) e, com o resultado, decidir a 2026-12-21-22.
