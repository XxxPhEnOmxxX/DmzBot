# 2026-12-23 — Relevância das mudanças abertas diante da visão do produto

- **Pedido do usuário:** “Analise todas as mudanças abertas e verifique se realmente essas mudanças realmente têm a necessidade de implementarmos e se realmente a gente vai ter algum ganho. Faça uma análise e, se caso tiver alguma mudança que não tenha nenhuma relevância, não tenha nenhum ganho, nada significativo, me diga para que a gente cancele.”
- **Análise:** só leitura do registro e do código da `main`, sem teste, modelo ou serviço. Das 27 mudanças abertas, 4 saem por falta de ganho, 1 se funde a outra e 1 tem o resumo reescrito; as demais ficam como estão.
- **Citação:** “Sim”, em resposta a “Quer que eu marque as cinco como `descartada` e aplique os ajustes de texto na 12-06, na 13-11 e na 22-15?”.

## Decisões

- **Encerrar sem código:** [2026-12-17-15](../registro/2026-12-17-15.md) (chamada de voz pelo Codex), [2026-12-17-33](../registro/2026-12-17-33.md) (cartão “Conectar GitHub”), [2026-12-21-05](../registro/2026-12-21-05.md) (login com a conta Boat) e [2026-12-14-23](../registro/2026-12-14-23.md) (agent-browser no modo servidor) ficam `descartada`. O motivo de cada uma está no arquivo dela.
- **Fundir:** a [2026-12-17-40](../registro/2026-12-17-40.md) deixa de ser mudança própria e passa a item da [2026-12-13-11](../registro/2026-12-13-11.md), como a Q477 já previa.
- **Reescrever:** a [2026-12-12-06](../registro/2026-12-12-06.md) deixa de citar o app de desktop e passa a tratar da atualização dos servidores das instalações.
- **Canal de entrada:** a [2026-12-22-15](../registro/2026-12-22-15.md) registra que atende eventos de sistemas; a conversa de uma pessoa com o bot por mensageiro fica para uma mudança irmã, ainda sem registro.

## O que fica para depois

- Sem ordem de execução até nova decisão: 2026-12-21-03, 2026-12-14-17, 2026-12-22-07 e 2026-12-22-09. Continuam `aberta`.
- A 2026-12-13-13 (prompt injection) segue sem plano enquanto o canal de entrada avança; a ordem entre as duas é decisão a levar ao usuário.
- O código que as mudanças encerradas deixam sem uso (`raiseGithubSignInCard`, `server/live-codex.ts`) não foi retirado; a retirada, se houver, é mudança à parte.
