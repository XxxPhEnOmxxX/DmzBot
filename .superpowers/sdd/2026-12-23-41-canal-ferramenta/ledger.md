# Ledger 2026-12-23-41, ferramenta do bot e cartão do canal

[Registro](../../../docs/changes/registro/2026-12-23-41.md) · [relatório](report.md)

Branch: `dev/2026-12-23-41-canal-ferramenta`, sobre a integração do canal.

## Estado

Implementada, à espera do marco. Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Ações da ferramenta, recusas e segredo fora das respostas | `server/routes/event-channel-tool.test.ts` |
| Cartão, resposta, validade, recibo e desfazer | `server/routes/event-channel-tool.test.ts` |
| Definição, capacidade desligada, chamada | `server/drivers/agents-event-channel-tool.test.ts` |

O desfazer entrou nos testes depois do primeiro vermelho, ao reler a Q523. Os testes da tela, em `src/components/ApprovalCard.test.ts`, e o `server/event-channel-tool.e2e.test.ts` foram escritos depois do código. O da tela falhou quando a ordem das frases mudou; o e2e passou na primeira rodada.
