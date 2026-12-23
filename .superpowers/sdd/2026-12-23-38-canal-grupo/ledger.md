# Ledger 2026-12-23-38, destino em grupo

[Registro](../../../docs/changes/registro/2026-12-23-38.md) · [relatório](report.md)

Branch: `dev/2026-12-23-38-canal-grupo`, sobre a integração do canal. Executora `exec-memoria`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Escolha do bot | `server/event-channels/distribute.test.ts` |
| Composição de lista e de equipe | `server/event-channels/groups.test.ts`, `server/host/event-channel-host.test.ts` |
| Fixação, espera, teto, avisos, mudança de equipe | `server/host/event-channel-group.test.ts` |
| Ligar com um bot apto e dizer quem fica de fora | `server/host/event-channel-group-ready.test.ts`, `server/routes/event-channels.test.ts`, `src/components/event-channels/channels.dom.test.ts` |
| Pausa por acesso do autor, por grupo | `server/host/event-channel-group-ready.test.ts` |
| Opções novas do nó e frase do cartão | `server/event-channels/diff.test.ts`, `card.test.ts` |
| Textos ao autor | `server/host/event-channel-news.test.ts` |
| Servidor inteiro | `server/event-channel-group.e2e.test.ts` |

## Achados no caminho

- Um assunto novo podia pegar o bot que acabou de ficar livre na frente de um que já esperava. Corrigido, com teste.
- Um canal de um bot só que virava grupo perdia o bot dos assuntos abertos. Corrigido, com teste.
- A primeira medida de bytes acusou 225 a mais com três bots. A diferença vinha da lista de bots do servidor, que tinha crescido entre as duas medidas; o teste passou a criar todos antes.

## Regras quebradas de propósito

Cada quebra foi acusada por um teste e desfeita: bot já escolhido contado como livre na mesma passada; lote em curso que não ocupa o bot; bot que saiu do grupo sem terminar o assunto; aviso de espera repetido; fim de turno que não olha a fila. As quebras do lote em curso e do aviso repetido passaram despercebidas na primeira vez, e ganharam testes próprios.
