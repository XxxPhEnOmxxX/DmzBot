# Ledger 2026-12-22-21, banco do canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F3](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md)

Branch: `dev/2026-12-22-21-canal-banco`, empilhada na ponta da 2026-12-22-19 (`7204f6a1ff`, PR #265), com a main trazida por merge depois dele.

## Estado

Implementada, à espera do PR. Executora `exec-canaldoc`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Chave, cifra e HMAC por finalidade | `seal.test.ts` |
| Canais e revisões; evento, assunto, lote, tetos, registro, prazos e apagar | `store.test.ts` |
| Limite de lotes por passada | `store.test.ts`, “a backlog” |
| Permissão 0600 dos dois arquivos | `secret-modes.test.ts`, escrito com o código |

A marca do que a pausa segurou, o destino que muda com a execução na fila, o lote liberado antes de um reinício e os itens com o mesmo id ganharam teste junto com o código, e não antes.

## Decisões de execução

- **`store.ts` é a única porta,** e decidir e gravar são uma transação só.
- **Lote liberado que ninguém pôs na fila** volta na próxima partida. O que já tem execução é da fila, na F5.
- **Assunto com lote não terminado não encerra por tempo.**
- **A marca da pausa sobrevive ao silêncio e ao encerramento por tempo.** Só o próximo turno ou um evento que encerra a tira; se o tempo a tirasse, o aviso perdido sumiria sem ninguém saber. Sai com 90 dias.
- **Uma passada olha até 200 lotes.** Com 10.000 vencidos de uma vez, a passada única parava o servidor por 1,9 s.
