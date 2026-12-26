# Ledger: 2026-12-22-08, limpeza das camadas de dados

[Registro e plano](../../../docs/changes/registro/2026-12-22-08.md). Trilha ajuste.

| Fatia | Estado | PR | Data na `main` |
| --- | --- | --- | --- |
| Plano revisto | na `main` | #346 | 2026-12-24 |
| Servidor, com a chave `DMZ_DATA_CLEANUP` desligada (`5c9577d1d5`, `94e03ed2c3`) | na `main` | #392 | 2026-12-24 |
| Ligar a limpeza, com os textos de confirmação (Q766, Q834) | na `main` | #472 | 2026-12-25 |

A limpeza vem ligada desde o #472 (`DMZ_DATA_CLEANUP=off` desliga) e a mudança está `entregue`. O que a fatia de ligar rodou está no [registro](../../../docs/changes/registro/2026-12-22-08.md#verificação-da-fatia-de-ligar).

## Verificação da fatia de servidor

Do #392, na branch juntada: 28 arquivos de teste, 413 testes, com DuckDB real em pasta temporária e as guardas de catraca e de ambiente; typecheck 0; lint 0. Não rodados a suíte inteira nem o gate completo.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passaram os passos 1, 3 e 5 (pasta em disco não conferida no 3; no 5 o cartão veio aprovado sozinho em Acesso total, não investigado). Passos 2 e 4 são de tela e não foram feitos.
