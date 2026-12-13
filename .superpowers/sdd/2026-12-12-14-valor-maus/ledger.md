# Ledger — 2026-12-12-14, valor `computer` e usuário `dmzbot`

Branch: `dev/2026-12-12-14-valor-maus` · PR: [#25](https://github.com/XxxPhEnOmxxX/DmzBot/pull/25) · CI: ver o PR

[Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-13-valor-maus.md) · [plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-13-valor-maus.md) · [grilling](grilling.md). Plano aprovado em 2026-12-13: “Sim execute tudo”. Execução inline, sem subagentes.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Preparar | `1f417a8c90`, `d323059231` | — (documentação) |
| 1. Valor gravado e ferramenta | `b17751f9a9` | 13 falhas em seis arquivos: `"computer"` recusado e `"maus"` aceito |
| 2. Arquivo antigo de times | `fd330eebfb` | 10 falhas em `share-github`, `team-library` e vizinhos |
| 3. Usuário Linux | `b1f5c5d44b` | 2 falhas em `scripts/docker-image.test.ts` |
| 4. Nomes internos e documentação | `c0569525a6` | — (renomeação, coberta pelos testes existentes) |
| 5. Verificar e entregar | o commit que cria o relatório | — |

[Relatório](report.md), com os desvios do plano.
