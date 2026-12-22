# Ledger: tabelas de dados por pessoa e por sala (2026-12-14-13)

Plano: [2026-12-14-dados-por-camada](../../../docs/contexts/servidor-e-conversas/plans/2026-12-14-dados-por-camada.md), aprovado pela Q485. Branch `dev/2026-12-14-13-dados-por-camada-exec`, criada da `main` em `1d3242be6f`.

## Tarefa 0: base (2026-12-22)

- A 2026-12-22-03 está na `main` (PR #237).
- Provas de 22/12 refeitas nesse código, na fixture isolada. A prova do servidor passou a carregar o CSV da pasta do bot, porque a 22-03 recusa os outros lugares.
  - Arquivos: verdes. As 4 de página, inclusive por VIEW gravada, e as 2 do servidor (SQL do turno e rota `run`).
  - Camadas: 4 vermelhas, como esperado (tabelas e cartões na aba, linhas, ferramenta do turno, stream).

### Ajustes do plano depois da 22-03

Nenhuma tarefa deixou de valer.

| Tarefa | Ajuste |
| --- | --- |
| 2 e 4 | Toda instância abre em `BotDb.openNow`, que chama `lockBotInstance`; a da camada passa pelo mesmo lugar. Entra um teste: a instância de cada camada recusa arquivo, `SET` e o banco de outra camada. |
| 4 | O texto do `data_load` já não oferece Downloads. Resta o do `data_export`, que muda na Tarefa 7, junto com o comportamento. |
| 7 | A carga recebe `dataFiles(turnFile(…))`. `server/data/folders.ts` entrega as pastas sem a comum do bot, só para os dados: `attach_file` continua como está. O teste da 22-03 que carrega da pasta do bot passa a cobrar a recusa. |
| 8 | A medição inclui a trava e a pasta de passagem, que a de 22/12 não tinha. |
