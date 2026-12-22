# Relatório 2026-12-14-13, tabelas de dados por pessoa e por sala

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-14-dados-por-camada.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-dados-por-camada.md) · [Ledger](ledger.md)

## Resultado

As tabelas, os resultados e os gráficos de dados de um bot passam a ser de cada pessoa e de cada sala. Antes, eram comuns a quem usava o bot. Vale no turno, na aba Dados, nas páginas, nas atualizações ao vivo, na carga e no export.

- As conversas privadas da mesma pessoa com o bot dividem os dados. O dono e os administradores não alcançam os dos outros.
- Quem conversa com o bot usa a aba inteira na própria conversa, sem permissão administrativa.
- Na sala, o resultado mostra título, SQL e gráfico, sem “Abrir em Dados”, até a 2026-12-22-07.
- A carga lê a pasta da conversa, a caixa de entrada e os anexos dela. O export cai na pasta da conversa; em sala ou em pasta configurada, na da camada.

## Critérios de aceite

Os oito estão cobertos por teste, sete deles em `server/data/per-layer.e2e.test.ts`, no servidor real. Copiado para a `main` de partida, 15 dos 16 casos desse arquivo falham; o que passa é o acesso à própria camada.

## Medidas

- Abertura de camada nova: mediana de 85 e 112 ms; reabertura com 1 milhão de linhas: 63 e 75 ms. O máximo foi 180 ms, abaixo do limite de 500 ms e sem diferença clara da `main`.
- Conversa sem dados, em bot com dados de outra pessoa: 750 bytes a menos por turno.
- Textos das ferramentas de dados: 6.373 → 6.346 bytes (−27: `data_show` −14, `data_export` −13). Instruções 1.885 → 1.883 e guia 910 → 908 (−2 cada). Nada cresceu.
- `server/index.ts`: 12.842 linhas, contando o que veio da `main`; eram 12.845.

## Testes e gate (2026-12-22, com a `main` em `f34bd718d7`)

| Comando | Resultado |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` | saída 0 nos três |
| `server/data/` e os testes focados de todas as tarefas | 70 arquivos, 1.026 passam, 5 pulados |
| catracas e documentos de `scripts/testing`; e2e de identidade, páginas e prompt; stream, exclusão e auditoria | 31 arquivos, 181 passam |
| `scripts/ci-scope.test.ts` | 210 passam e 1 falha na VM, só pelo arquivo de prova de 22/12, que está na pasta sem commit e não vai no PR |

## Não verificado

- `pnpm test` inteiro: fica para o CI.
- Conversa com modelo real.
- `scripts/verify-data.ts --check`: a parte do servidor passa; a da tela para em “First receipt did not mount its Data result”, no mesmo ponto em que para na `main` de partida. As telas foram conferidas por outro roteiro, com 12 fotos.
- As extensões do DuckDB que pedem download (`DMZ_TEST_DUCKDB_EXTENSIONS`).

## O que fica

- Teto de memória das camadas abertas (2026-12-22-06), aba em sala e download (2026-12-22-07), limpeza dos dados de sala e bot apagados (2026-12-22-08), tabelas comuns (2026-12-22-09).
- O banco comum antigo não é lido nem apagado.
