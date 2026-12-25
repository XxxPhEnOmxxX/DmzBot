# Ledger: 2026-12-22-08, limpeza das camadas de dados

[Registro e plano](../../../docs/changes/registro/2026-12-22-08.md). Trilha ajuste.

| Fatia | Estado | PR | Data na `main` |
| --- | --- | --- | --- |
| Plano revisto | na `main` | #346 | 2026-12-24 |
| Servidor, com a chave `DMZ_DATA_CLEANUP` desligada (`5c9577d1d5`, `94e03ed2c3`) | na `main` | #392 | 2026-12-24 |
| Ligar a limpeza, com os textos de confirmação (Q766, Q834) | por fazer | | |

A mudança segue `em andamento`: com a chave desligada, nada é apagado.

## Verificação da fatia de servidor

Do #392, na branch juntada: 28 arquivos de teste, 413 testes, com DuckDB real em pasta temporária e as guardas de catraca e de ambiente; typecheck 0; lint 0. Não rodados a suíte inteira nem o gate completo.
