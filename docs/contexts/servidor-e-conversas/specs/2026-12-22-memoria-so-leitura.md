# Spec — memória só para leitura por turno (2026-12-22-01)

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-22-01 (feature, Servidor e conversas; toca Provedores e ferramentas) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-22-01-memoria-so-leitura/grilling.md), Q548 a Q551 |
| Plano | [plano](../plans/2026-12-22-memoria-so-leitura.md) |

## Objetivo e experiência

Numa sala, quem não gerencia bots pode pedir ao bot que lembre de algo, dentro de um teto por turno: 5 gravações e 2.000 caracteres. O teto vale na ferramenta `memory_update`. Com um comando de shell, o bot grava quanto quiser no arquivo da memória.

Resultado: nesses turnos, a pasta da memória da sala fica só para leitura dentro da caixa. O bot continua lendo tudo e gravando pela ferramenta. A mesma regra deixa pronta a conversa de assunto do canal de entrada, que lê a memória e nunca grava nela.

Para as pessoas, muda pouco:

- “lembre disso” numa sala funciona como hoje;
- quem gerencia bots continua podendo pedir ao bot que edite os arquivos da memória;
- a pedido de quem não gerencia, o bot deixa de criar e editar notas de tópico (Q550).

## Escopo

**Incluído:** a regra que decide, por turno, quem grava na memória; a montagem da camada na caixa; o reuso do processo em Claude, ACP, Codex e Pi; o aviso no prompt; a regra da conversa fechada, ainda sem nenhuma conversa que a use.

**Excluído:** recusar a partida sem caixa; tópicos pela ferramenta; mudar os tetos; criar a audiência do canal; mudar a tela de memória. Pessoas continuam editando a memória pela tela, com as permissões de hoje.

**Migração:** nenhuma. Não mudam banco, formato de arquivo, permissão nem contrato de fio.

## Design

### Quem decide

Um módulo novo, `server/memory-write-policy.ts`, responde por turno a três perguntas: a pasta aceita escrita, a ferramenta grava, o servidor grava sozinho.

| Conversa | Pasta na caixa | `memory_update` e `memory_log` | Captura e diário |
| --- | --- | --- | --- |
| Privada de uma pessoa | escrita, como hoje | como hoje | como hoje |
| Sala, quem pede gerencia bots | escrita, como hoje | sem teto, como hoje | como hoje |
| Sala, quem pede não gerencia | **só leitura** | com teto, como hoje | como hoje |
| Fechada (assunto do canal) | **só leitura** | **recusadas** | **não gravam** |

- **“Gerencia”** é a regra `manages` da ferramenta, reusada e não copiada: quem pediu e o dono do bot têm `bots.manage`. Rotina, webhook e evento de app contam pelo autor. Turno sem autor conhecido é só leitura.
- **A resposta vale pelo turno inteiro.** Se outra pessoa escreve durante o turno, vale quem o pediu, como já acontece na ferramenta.
- **Na dúvida, só leitura.** Antes de o primeiro turno decidir, a camada de uma sala é só leitura. A da conversa privada é de escrita, porque só a pessoa dela pede turnos ali.

### Conversa fechada

A política recebe uma função `closed(threadId)`. Nesta mudança nenhuma conversa é fechada, e a função responde sempre não. A F5 do canal a liga à audiência criada na F5a.

Numa conversa fechada, `memory_update` é recusada em todas as ações, inclusive `prefer`, `forget` e as notas da própria conversa, e `memory_log` também. A captura automática não recebe o turno, e o fim do turno não escreve a linha do diário. O motivo é o da Q526: a camada é comum a todos os assuntos do bot, e a busca dele levaria o dado de um a outro.

**Q552 em aberto:** se as notas da própria conversa ficam permitidas depende de isolar um assunto do outro, o que é requisito do canal. Até a resposta, vale o que está acima: a conversa fechada recusa tudo.

### Montagem

A camada passa a fazer parte da regra de audiência da caixa (`BoxAudience`), como já acontece com os arquivos da equipe. Ela ganha um campo com a pasta e a direção, e o empréstimo por conversa (`lend`) sai.

- `planBox` monta a camada com escrita ou só para leitura. A linha de só leitura vem depois de todas as de escrita, para nenhuma outra liberar a pasta.
- A pasta existe antes da montagem, como hoje.
- A pasta de trabalho do turno não muda.

Isso corrige um defeito achado na análise. Hoje, um motor iniciado antes da primeira mensagem parte sem a camada, porque só o turno a empresta. O bot então não consegue abrir as próprias notas de tópico naquele processo.

### Reuso do processo

A montagem é fixada quando o processo nasce, e o motor o reaproveita entre turnos. Por isso a direção entra na chave de audiência, e os quatro motores que mantêm processo a comparam:

| Motor | Hoje | Depois |
| --- | --- | --- |
| Claude e ACP | comparam a chave, que não inclui a camada | a chave inclui a camada e a direção |
| Codex e Pi | não comparam a chave | passam a compará-la |

O processo compartilhado entre conversas (`sharedThreadsKey`) também inclui a camada. No Codex e no Pi, a chave traz junto a permissão de editar arquivos da equipe, que hoje eles também não percebem mudar.

**Custo:** o motor reinicia quando, na mesma sala, um pedido de quem gerencia segue o de quem não gerencia, ou o contrário. A conversa é retomada, e o histórico não se perde. Sem alternância não há reinício.

**Limite de latência.** O tempo a mais de um turno com reinício, contra um com o motor quente, vai de o pedido chegar ao motor até a primeira requisição ao modelo. O limite é mediana de até 2 s e pior caso de até 5 s, em dez alternâncias por motor. Não há medida anterior que sirva de base; o usuário aprovou os valores com esta spec. Se um motor passar, a execução para e volta ao usuário com a alternativa da Q549: só leitura para todos na sala, sem reinício, ao custo de quem gerencia perder a edição de tópicos pelo bot.

**Tokens.** O reinício não pode mudar o começo da requisição, para o cache do provedor continuar valendo. A parte fixa do prompt fica igual para quem gerencia e para quem não gerencia.

### Aviso no prompt

Num turno de sala com a pasta só para leitura e a caixa ligada, a seção `memory` ganha uma frase. O texto proposto, em inglês como o resto do prompt, tem 149 bytes:

> The files in this room's memory are read-only in this turn, topic notes included. If you have memory_update, save with it, one short line at a time.

- O teto é de 200 bytes, fixado em teste.
- A frase vai na parte variável do prompt, nunca na fixa.
- Os outros turnos não ganham nenhum byte.
- Com a caixa desligada a frase não aparece, porque seria falsa.
- Numa conversa fechada, o prompt usa a forma que já existe para turno sem gravação (`noWrites`).

## Segurança e operação

**O limite vale só com a caixa ligada (Q548).** Num servidor sem caixa, um comando de shell ainda grava na memória da sala e passa do teto. O histórico continua dizendo quem pediu (2026-12-17-31). O instalador exige a caixa; quem roda do código-fonte ou a desliga fica com esse limite, escrito em `docs/bot-box.md` e no charter.

Outros limites:

- Um comando deixado em segundo plano por um turno de quem gerencia mantém a escrita até o motor reiniciar ou fechar. O turno seguinte de quem não gerencia encerra esse processo antes de começar o novo.
- Quem perde `bots.manage` no meio de um turno mantém a pasta com escrita até o fim dele. A ferramenta confere a cada chamada.
- O teto da ferramenta não muda, e a captura automática da sala, quando ligada, continua gravando por fora dele.

**Falha:** se a política não consegue responder, a pasta é só leitura. O turno não é recusado por isso.

## Verificação e mudança

Critérios de aceite:

1. Com a caixa real, um turno de sala pedido por quem não gerencia não grava, não cria, não troca e não apaga nada na camada, e lê `MEMORY.md` e os tópicos.
2. No mesmo turno, `memory_update` grava dentro do teto.
3. Pedido por quem gerencia, o turno edita a camada por arquivo.
4. Rotina de autor que não gerencia, e turno sem autor, têm a pasta só para leitura.
5. Na alternância, cada motor troca de processo; sem alternância, reaproveita. Vale para Claude, ACP, Codex e Pi.
6. Um motor iniciado antes da primeira mensagem de uma conversa privada tem a camada com escrita e é aproveitado pelo primeiro turno.
7. A conversa privada se comporta como hoje.
8. Uma conversa marcada como fechada, no teste, não grava pela pasta, pela ferramenta, pela captura nem pelo diário.
9. A frase do prompt cabe em 200 bytes, só aparece onde deve, e a parte fixa do prompt é idêntica nos dois casos.
10. O tempo de reinício cabe no limite de latência.
11. `server/index.ts` não cresce.

**Documentos que mudam com o código:** o charter de Servidor e conversas (quem grava na camada da sala e o limite sem caixa), `docs/bot-box.md` (a linha da camada e o limite) e `docs/verification/memory-layer.md` (os testes novos). Não há ADR: a regra de audiência da ADR 0011 continua a mesma, com uma restrição a mais.
