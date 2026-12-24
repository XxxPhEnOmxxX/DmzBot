# Ledger 2026-12-23-01, audiência e isolamento entre assuntos

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F5a](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../docs/architecture/decisions/0020-canal-de-entrada.md) · [registro](../../../docs/changes/registro/2026-12-23-01.md)

Branch: `dev/2026-12-23-01-canal-audiencia`.

## Estado

Entregue na `main` pelo [PR #275](https://github.com/XxxPhEnOmxxX/DmzBot/pull/275), em 2026-12-23. [Relatório](report.md). Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Tipo `subject:<conversa>`, leitura, camada e origem da conversa | `server/audience.test.ts`, `server/host/subject-audience.test.ts` |
| Quem lê, por nível; as duas leituras no trabalho aberto em outro bot | `server/host/subject-audience.test.ts` |
| Dados, navegador e casa do motor | `server/data/layer.test.ts`, `server/browser/audience.test.ts`, `server/engine-homes/layout.test.ts` |
| Turno sem navegador; sem captura de memória; perguntas a ninguém | `server/host/browser.test.ts`, `server/memory-layers.test.ts`, `server/ask-routing.test.ts` |
| Caixa real, com e sem processo compartilhado | `server/host/subject-box.linux.test.ts` |
| API, busca, stream e ferramentas do turno no servidor real | `server/host/subject-audience.e2e.test.ts` |

## Decisões de execução

- **O e2e marca duas conversas no disco,** com o servidor parado, porque nada no produto cria uma.
- **Mutação:** com todos os assuntos numa chave só, o e2e falha; o isolamento vem da chave.
- **Custo da regra:** a origem da conversa passa a ser lida antes de quem a iniciou. Sem o índice `taskIn`, percorrer 5.000 conversas ia de 9 para 542 ms; com ele, 12 ms.
- **Backup:** a exportação não leva o tipo `channel`, para uma importação não criar conversa de assunto (`server/team-backup.ts`).

## Pendências para a F5

As do [registro](../../../docs/changes/registro/2026-12-23-01.md#requisitos-para-a-f5).
