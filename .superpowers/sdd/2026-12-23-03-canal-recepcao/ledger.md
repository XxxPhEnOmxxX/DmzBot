# Ledger 2026-12-23-03, recepção por webhook do canal

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F4](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md)

Branch: `dev/2026-12-23-03-canal-recepcao`, empilhada na ponta da 2026-12-22-21 (`8e42f36ed5`, PR #267), com a main trazida por merge depois dele.

## Estado

Implementada, à espera do PR. Executora `exec-canaldoc`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Receber, autenticar, verificar o endereço, decidir e gravar | `ingress.test.ts`, 18 casos |
| Teto da contagem de recusas | `ingress.test.ts`, com o teto levantado |

O caso da conferência igual sem canal e o dos limites do receptor foram escritos com o código, e não antes.

## Decisões de execução

- **O corpo é lido antes de procurar o canal,** e o canal que não existe segue o mesmo código, com fonte e segredo fictícios.
- **`server/webhook-ingress.ts`** só passa a exportar a leitura dos bytes do corpo.
- **O que vem depois da gravação** (`stored`) não desfaz o evento quando falha.
