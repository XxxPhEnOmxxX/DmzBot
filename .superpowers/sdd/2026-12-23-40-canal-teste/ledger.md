# Ledger 2026-12-23-40, teste de evento e arquivo na tela do canal

[spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [grilling](../2026-12-22-15-canal-de-entrada/grilling.md) · [registro](../../../docs/changes/registro/2026-12-23-40.md) · [relatório](report.md)

Branch: `dev/2026-12-23-40-canal-teste`, sobre a integração do canal.

## Estado

As duas entregas estão na integração do canal, à espera do marco. Executora `exec-quadro`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Teste de evento, aviso de rascunho e o que falta ao salvar (até `591a8d85ef`) | `src/components/event-channels/flow-test.dom.test.ts`, `src/state/flow-draft.dom.test.ts` |
| Importar e exportar (`1460c58a2d`) | `src/components/event-channels/channel-file.dom.test.ts` |
