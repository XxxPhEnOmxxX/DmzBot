# Ledger 2026-12-22-19, motor e comparação de revisões do canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F1b](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md)

Branch: `dev/2026-12-22-19-canal-motor`, empilhada na ponta da 2026-12-22-17 (`9293133c0d`, PR #261).

## Estado

Implementada, à espera do PR. Executora `exec-canaldoc`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Motor, com `run`, `reads`, `test` e memória nas entradas | `engine.test.ts` |
| Campos do aviso | `notice-fields.test.ts` |
| Comparação de revisões e classificação de cada opção | `diff.test.ts`, `registry/registry.test.ts` |
| Critério 16 | `registry-growth.test.ts` |

## Decisões de execução

- **O motor não para na espera:** soma o tempo e segue até o `wake`, para um valor sem destino aparecer já no registro. Silêncio é conferido de novo pela F3 quando a espera acaba.
- **O grafo do fluxo fica guardado** enquanto o documento existir. Montá-lo custava quase todo o tempo de um evento.
- **Operador com memória exige assunto,** e o validador recusa sem ele.
- **Uma edição, uma linha:** um caso posto antes de vários que protegem é apontado só no primeiro.
