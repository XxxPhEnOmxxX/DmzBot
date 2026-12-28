# Ledger — 2026-12-27-97, o bot que escreve primeiro

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-bot-que-escreve-primeiro.md`.

| Passo | Estado |
| --- | --- |
| P1 | na `main` (#934); **a primeira prova passou** |
| P2 | feito na branch `dev/2026-12-28-97-contrato`, sobre a do P1 |
| P3 em diante | esperam o P10 da 84, já escrito pela exec-84a |

## Resultado do P1

- Depois do pedido de parar, nada saiu do que estava na fila, esperava a vez do ritmo, ia ser tentado de novo, faltava de uma mensagem em partes ou era áudio em conversão. Vale para usuário e contato, com e sem reinício do servidor no meio.
- Também não saiu o que nenhuma mensagem da pessoa pediu, mesmo quando ela tinha voltado a escrever.
- A resposta a quem volta a escrever sai, e a confirmação do pedido também.
- Com a tabela de pedidos ilegível, nada sai; volta a sair quando ela volta.
- Antes da correção, os mesmos testes reprovaram: 41 casos.
- Doze proteções retiradas uma a uma. Os testes pegaram nove. Duas eram redundantes e saíram do código; para a outra foi escrito um teste, que a pega.

## Decisões e riscos

- Ruling (P1): `Leaving.answering` é a hora em que o servidor **recebeu** a mensagem respondida (`inbox.received_at`), não a do serviço. O pedido pode vir também pela web, e os dois lados precisam do mesmo relógio. O P10 da 84 grava `blocks.at` com o `received_at` da mensagem que pediu.
- Ruling (P1): quem enfileira passa a chave da mensagem, e a fila acha a hora. Chave que não é daquela conversa vale como nenhuma.
- Ruling (P1), diferente do plano: `answers()` continua olhando só a finalidade, para permissão, dono e nova tentativa. A hora só decide diante do pedido de parar. Exigi-la em tudo mudaria quem pode mandar hoje, e isso é do P4.
- Ruling (P1): um turno que começa depois de outro já ter terminado, sem mensagem nova no meio, não nasceu da pessoa. Consequência aceita: para quem pediu para parar e voltou a escrever, o resultado que um colega traz num segundo turno fica só na web.
- Ruling (P1): aviso do servidor sem mensagem dita vale para a última recebida. Só o aviso sem bot sai sobre a própria mensagem que pediu para parar.
- U3 e U4: `stoppedAt`, em `gate.ts`, é o único lugar que diz até onde o pedido alcança. Hoje: o canal, e some com o contato apagado.
- Risco: um turno que terminou sem nenhum texto do bot não deixa marca de fim, e o seguinte passa por resposta. Só importa a quem pediu para parar e escreveu depois. O P4 resolve, com a origem do turno vinda do servidor.
- Não coberto: turno despertado de verdade num servidor inteiro. A regra foi provada sobre o caminho da conversa, e que o despertar não grava linha da pessoa foi lido no código. O reenvio pelo protocolo é do P2 e do P15, e o operador é do P13.

## P2

- `find?`, `mayResend` e `never` como “só a primeira mensagem”. Dez proteções retiradas uma a uma, e os testes pegaram as dez. Aqui os testes e o código foram escritos juntos, sem a rodada vermelha antes; a retirada das proteções é a prova de que eles medem.
- Ruling: depois do pedido de parar, só é reenviado o que foi enfileirado depois dele. É mais estrito que a spec: a linha já enviada não guarda a que respondia, então uma resposta anterior ao pedido, que o aparelho da pessoa não conseguiu abrir, também não volta. O P3 traz a coluna que permite distinguir.
- Ruling: `mayResend` nunca lança. Conexão fechada, banco ilegível ou id desconhecido valem como não. Também não reenvia se o número passou a ser de outra pessoa.
- Ficou para quem usa: `reachOf` e a conferência do formato do telefone, no P7, porque hoje nada os chamaria.
- Efeito visível: a permissão “escrever a contato externo” deixa de aparecer indisponível no Telegram. Nada a usa ainda.
- O caso “`never` recusa quem nunca escreveu” é provado no simulado. O serviço falso do Telegram não o imita ainda (P14). No portão, só passa a existir com o P3, quando puder haver contato que nunca escreveu.

## Do P10 da 84, para os próximos passos

- `blocks.ts` tem `asksToStop`, `asksToReturn`, `wishOf` e `createBlocks`; `blocks.at` não recua. `forgetBlocks`, em `contacts.ts`, é o único ponto que decide o que sobra ao apagar um contato: é onde entra a U4.
- O que o operador escreve sai como `reply`, com `answering` igual à última mensagem do contato, então a regra do P1 já vale para ele. O limite de 24 horas é do P13.
- O botão de sair previsto na spec foi retirado: só texto digitado conta como pedido.
