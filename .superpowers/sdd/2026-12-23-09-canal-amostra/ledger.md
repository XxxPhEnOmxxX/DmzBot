# Ledger 2026-12-23-09, amostra e modo de teste do canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F6](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md)

Branch: `dev/2026-12-23-09-canal-amostra`, empilhada na ponta da 2026-12-23-03 (`dcf1c9f8c5`, PR #271).

## Estado

Implementada, à espera do PR. Executora `exec-canaldoc`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Forma de um corpo, sem valor | `sample.test.ts` |
| Modo de teste | `simulate.test.ts` |
| Só observar e coleta | `store.test.ts` |

Escritos com o código, e não antes: prazo da amostra, tentativa recusada fora dela, conferência da amostra coletada, chave perdida em “só observar” e o critério 16 no modo de teste.

## Decisões de execução

- **As 24 horas contam do primeiro evento de cada tipo.** Se o sistema continua mandando, uma amostra nova começa depois.
- **Um nó que divide uma lista diz onde ela está** (`itemsAt`, no registro), para a conferência da amostra não citar tipo nenhum.
- **Nome só de dígitos, ou com oito dígitos ou mais,** conta como dado de alguém e fica de fora.
