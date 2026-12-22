# Grilling — memória da sala só para leitura (2026-12-22)

**Pedido:** a Q478, na [análise das abertas](../../../docs/changes/decisions/2026-12-22-analise-das-abertas.md), abriu esta mudança: o bot não deve passar do teto da ferramenta escrevendo direto no arquivo. A Q526 do [canal de entrada](../2026-12-22-15-canal-de-entrada/grilling.md) pede o mesmo nas conversas de assunto: “o bot lê a memória comum e não grava nela”.

**Mudanças relacionadas:** 2026-12-17-28, 2026-12-17-31, 2026-12-14-28 e 2026-12-22-15.

**Recomendações:** aceitas nas quatro perguntas. O orquestrador levou as perguntas ao usuário e trouxe a resposta.

## Fatos levantados

Lidos no código em `9f08c41388` ou medidos com motor falso, dados sintéticos e pasta temporária.

- A cada turno, o servidor empresta à caixa a camada de memória da conversa com escrita, seja quem for que pediu (`botBox.lend`, `server/index.ts:6591` e `:8445`). A pasta comum do bot já é só leitura nesses turnos.
- Com `bubblewrap` real e o `BoxRunner` do código, um shell gravou 40 linhas na camada da sala (8.359 bytes). Com a camada montada só para leitura, gravou zero, e a leitura continuou. Também falharam criar tópico e trocar ou apagar o arquivo (medido).
- A caixa existe e funciona. O compose do instalador a exige (`DMZ_BOT_BOX=required`); a imagem do servidor a tenta por padrão; rodando do código-fonte, ela fica desligada. Da 2026-12-14-28 falta o servidor recusar a partida sem caixa.
- Quem pediu o turno já é conhecido antes da montagem, na conversa direta e na sala. A ferramenta usa a regra `manages` (`server/room-memory.ts`): quem pediu e o dono do bot gerenciam bots.
- O processo do motor continua vivo entre turnos com a montagem antiga. Claude e ACP comparam a chave de audiência da caixa, que não inclui a camada; Codex e Pi não a comparam.
- Antes do primeiro turno de uma conversa, a camada não está na caixa, e a chave é a mesma antes e depois do empréstimo (medido). Um motor iniciado antes da primeira mensagem parte sem ela.
- O servidor também grava na camada, fora da caixa: a captura automática e a linha do diário no fim do turno.

## Decisões

Citação: “Pode prosseguir com as recomendações”, em 2026-12-22, em resposta às quatro perguntas, cada uma com a recomendação “sim”.

| Q | Decisão |
| --- | --- |
| Q548 | A mudança é feita já, sem esperar a 2026-12-14-28. Num servidor sem a caixa, a escrita direta continua possível, e isso fica documentado. |
| Q549 | Na sala, a pasta da memória fica só para leitura quando quem pede não gerencia bots, com a mesma regra da ferramenta. Em rotina, webhook e evento de app, vale o autor. O reinício do motor ao alternar quem pede é aceito, com a medida do tempo no plano. |
| Q550 | Nesses turnos o bot deixa de criar e editar notas de tópico (`memory/<tópico>.md`), e o prompt o avisa. A captura automática, se ligada, continua criando tópicos. |
| Q551 | Nas conversas de assunto do canal, fecham também a captura automática e a linha do diário. A regra nasce aqui, e a F5 do canal a liga. |

**Q552, em aberto.** Pergunta do orquestrador: permitir as notas da própria conversa nos assuntos do canal, com a recomendação “sim”. O usuário respondeu “Aprovo”, com a premissa de que essas notas não passam a outros assuntos. A premissa caiu na conferência do código: as notas e a busca entre conversas do mesmo bot atravessariam assuntos. A pergunta volta ao usuário, e o isolamento entre assuntos vira requisito do canal. A resposta não muda as fatias 1 a 3.

## Fora do escopo

- Recusar a partida do servidor sem caixa (2026-12-14-28).
- Dar notas de tópico à ferramenta `memory_update`.
- Mudar os tetos da 2026-12-17-28.
- Criar a audiência e a conversa do canal (F5a e F5 da 2026-12-22-15).

## Confirmação

2026-12-22: “Pode prosseguir com as recomendações”.

Aprovação da spec e do plano, em 2026-12-22: “Aprovo”, em resposta a “Aprovar a spec e o plano (PR #260), com o limite de latência de 2 e 5 segundos”. A Q552 segue em aberto.
