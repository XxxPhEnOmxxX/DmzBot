# Spec — memória só para leitura por turno (2026-12-22-01)

| Campo | Valor |
| --- | --- |
| Mudança | 2026-12-22-01 (feature, Servidor e conversas; toca Provedores e ferramentas) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-22-01-memoria-so-leitura/grilling.md), Q548 a Q552 e Q554 |
| Plano | [plano](../plans/2026-12-22-memoria-so-leitura.md) |

## Objetivo e experiência

Numa sala, quem não gerencia bots pode pedir ao bot que lembre de algo, dentro de um teto por turno: 5 gravações e 2.000 caracteres. O teto vale na ferramenta `memory_update`. Com um comando de shell, o bot grava quanto quiser no arquivo da memória.

Resultado: nesses turnos, a pasta da memória da sala fica só para leitura dentro da caixa. O bot continua lendo tudo e gravando pela ferramenta. A mesma regra deixa pronta a conversa de assunto do canal de entrada, que lê a memória comum e não grava nela: só guarda as notas da própria conversa.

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
| Outra conversa que não é de uma pessoa | como sala: escrita só se quem pede gerencia bots; na dúvida, só leitura | como hoje | como hoje |
| Fechada (assunto do canal) | **só leitura** | **só as notas da própria conversa**; o resto é recusado | **não gravam** |

- **“Gerencia”** é a regra `manages` da ferramenta, reusada e não copiada: quem pediu e o dono do bot têm `bots.manage`. Rotina, webhook e evento de app contam pelo autor. Turno sem autor conhecido é só leitura.
- **A resposta vale pelo turno inteiro.** Se outra pessoa escreve durante o turno, vale quem o pediu, como já acontece na ferramenta.
- **Na dúvida, só leitura.** Antes de o primeiro turno decidir, a camada de uma sala é só leitura. Se não há resposta sobre a conversa ser fechada, ela conta como fechada, também para a ferramenta, a captura e o diário. A da conversa privada é de escrita, porque só a pessoa dela pede turnos ali.

### Conversa fechada

A política recebe uma função `closed(threadId)`. Nesta mudança nenhuma conversa é fechada, e a função responde sempre não. A F5 do canal a liga à audiência criada na F5a.

Numa conversa fechada, `memory_update` grava só as notas da própria conversa (Q552). São recusados:

- a memória de longo prazo, `scope: "everywhere"`, `prefer` e `forget`;
- a mudança de um trecho que não está nas notas, que hoje cairia no `MEMORY.md`;
- `memory_log`.

A captura automática não recebe o turno, e o fim do turno não escreve a linha do diário. O motivo é o da Q526: a camada é comum a todos os assuntos do bot, e a busca dele levaria o dado de um a outro.

**Requisitos da F5 do canal, para as notas existirem:**

1. as notas moram numa pasta só daquele assunto, fora da camada comum;
2. a busca do bot não atravessa assuntos, nem em notas nem em mensagens.

Enquanto a conversa fechada não tiver esse lugar próprio, a política recusa também as notas.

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

O processo compartilhado entre conversas (`sharedThreadsKey`) também inclui a camada. A chave traz junto a permissão de editar arquivos da equipe, que Codex e Pi também não comparavam. Isso não tem efeito hoje, porque esses arquivos estão desligados no servidor.

**Custo:** na sala, o motor já reinicia hoje quando muda a pessoa que pede, até entre dois membros que não gerenciam bots. Medido no Claude, em dez alternâncias numa conversa curta: mediana de 2,10 s a mais e pior caso de 2,91 s. Um pedido de quem gerencia seguido do de quem não gerencia já paga esse reinício, e a mudança usa o mesmo. Ela só reinicia a mais quando a mesma pessoa ganha ou perde a gestão, ou quando o reinício de hoje deixar de existir. A causa dele é investigada em mudança à parte (Q555).

**Limite de latência (Q554).** A mudança não aumenta o tempo da troca em relação à `main`. As duas versões são medidas com o mesmo método e na mesma máquina, na fatia 6. Este critério substitui o limite de 2 s e 5 s aprovado antes, que o reinício de hoje já passava na mediana. Se a troca ficar mais lenta, a execução para e volta ao usuário.

**Tokens.** O reinício não pode mudar o começo da requisição, para o cache do provedor continuar valendo. A parte fixa do prompt fica igual para quem gerencia e para quem não gerencia.

### Aviso no prompt

Num turno de sala com a pasta só para leitura e a caixa ligada, a seção `memory` ganha uma frase. O texto proposto, em inglês como o resto do prompt, tem 149 bytes:

> The files in this conversation's memory are read-only in this turn, topic notes included. If you have memory_update, save with it, one short line at a time.

- O teto é de 200 bytes, fixado em teste.
- A frase vai na parte variável do prompt, nunca na fixa.
- Os outros turnos não ganham nenhum byte.
- Com a caixa desligada a frase não aparece, porque seria falsa.
- Numa conversa fechada, a F5 do canal traz um texto próprio: o bot guarda as notas da conversa e não grava na memória de longo prazo. A forma que já existe para turno sem gravação (`noWrites`) não serve, porque diz que não há ferramenta de memória.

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
5. Na alternância, cada motor troca de processo; sem alternância, reaproveita. Vale para Claude, ACP, Codex e Pi. Na sala, a alternância é entre quem gerencia e quem não gerencia; a troca de pessoa já reinicia o Claude hoje.
6. Um motor iniciado antes da primeira mensagem de uma conversa privada tem a camada com escrita e é aproveitado pelo primeiro turno.
7. A conversa privada se comporta como hoje.
8. Uma conversa marcada como fechada, no teste, grava pela ferramenta só as notas dela, e nem isso quando não tem lugar próprio para elas. Não grava pela pasta, pela captura nem pelo diário, e nada chega à camada comum.
9. A frase do prompt cabe em 200 bytes, só aparece onde deve, e a parte fixa do prompt é idêntica nos dois casos.
10. O tempo da troca de pessoa não aumenta em relação à `main`, medido nas duas com o mesmo método.
11. `server/index.ts` não cresce.

**Documentos que mudam com o código:** o charter de Servidor e conversas (quem grava na camada da sala e o limite sem caixa), `docs/bot-box.md` (a linha da camada e o limite) e `docs/verification/memory-layer.md` (os testes novos). Não há ADR: a regra de audiência da ADR 0011 continua a mesma, com uma restrição a mais.
