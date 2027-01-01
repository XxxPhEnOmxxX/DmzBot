# Ledger — 2026-12-27-96, canais em grupo

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canais-em-grupo.md`.

| Passo | Estado (2026-12-31, em `mudanca/2026-12-27-96`, 978198687d) |
| --- | --- |
| P1 a P7 | na `main`; **a primeira prova (P1) passou** |
| P8, Acompanha | código completo, **ligado no produto** em 01/01 (`WHOLE_READS = true` em `shared/messengers.ts`) |
| P8, o apagado depois de lido | na branch da mudança (`messengers.db` 13); emenda da spec aprovada em 2026-12-31 |
| P9, prazo | na `main` (#1172); o nome de quem é de fora, na branch (grupo C) |
| P10, apagar grupo | na `main` (#1184, #1220); a saída anotada e os avisos, na branch |
| P11, Atua | na `main` (#1207, #1208), ligado em 01/01 pela mesma constante; a palavra de parar, na branch |
| P12, Telegram | na `main`; o registro de conexões do produto só tem o canal simulado |
| P13 e P13b, WhatsApp | na `main` (#1171, #1190) |
| "procurar grupos" | na `main` (#1165); fora de canal Telegram, na branch |
| P14, ponta a ponta local | na branch, em Chamado (`server/messenger-groups.e2e.test.ts`) |
| Prova com o Claude real (96.3) | feita em 2026-12-31, canal simulado, 10 de 10; o roteiro está na branch |
| P14, prova com serviços reais | não feita; é do usuário |
| Fechamento | [`report.md`](report.md) |

## Resultado do P1

- Sete situações sem autorização (sem decisão, pendente, parado, recusado, fora, desconhecida e ilegível): sobra uma linha em `conversations`, com id oculto e nome do grupo selados. O texto, o nome e o telefone de quem escreveu e o id e o nome do grupo foram procurados em bruto em todos os arquivos da pasta, WAL incluído, e no log: nenhum achado.
- O mesmo num servidor de verdade com o canal simulado, em toda a pasta de dados, `messages.db` incluído, depois de o servidor já ter tratado uma mensagem posterior.
- Processo morto com SIGKILL no momento da decisão: nem a linha do grupo fica.
- Dezenove proteções do P1 e do P2 retiradas uma a uma. Os testes pegaram dezessete. Depois do ajuste de `readsSince`, mais três, todas pegas. As outras duas são redundantes: sem o estado `active` não há modo conhecido, e a referência da mensagem já leva a conversa.
- Não coberto: despejo de memória do processo e serviço real.

## Decisões e riscos

- Ruling (P1): o texto plantado na leitura em bruto prova pouco dos campos selados, porque selado não aparece. Por isso o teste também conta as linhas de todas as tabelas.
- Ruling (P1): `keepsOf` recebe também `known`. Edição e exclusão só são guardadas se a original foi. Sem isso, editar uma mensagem descartada gravaria o texto dela.
- Ruling (P1): encaminhada nunca chama, nem como resposta ao bot. Em Acompanha e Atua ela entra no lote.
- Ruling (P1): `standing` que lança avisa uma vez no log, só com o tipo do erro, até voltar a ser lido.
- Ruling (P1): do que se guarda, saem telefone e outros ids de quem escreveu, e o nome do grupo. No lote sai também o que a mensagem responde, porque pode ser fala de alguém bloqueado ou anterior à apresentação.
- Ruling (P1): `resume` só acorda conversa direta. Mensagem de grupo guardada espera o P5; até lá ninguém autoriza grupo, então nada é guardado.
- Risco para o P5: em Chamado, `quoted` pode trazer texto de alguém bloqueado. O P5 decide antes de entregar ao modelo.
- Ruling (P1): `readsSince` nulo descarta tudo em Acompanha e Atua, que esperam a apresentação, e não em Chamado, que não tem apresentação. Quando o serviço não deixa ler tudo, quem monta `standing` diz o modo `called` (P8).
- Risco para o P3: `readsSince` cobre também a época em que o canal ou o grupo esteve parado. Retomar tem de avançá-lo, inclusive em Chamado.
- Ruling (P2): os testes de grupo da bateria são pulados, e ditos como pulados, em conexão cuja montagem não traz `groups`. A do Telegram só passa a ser coberta quando a montagem dela os trouxer (P12).
- Corrigido: `server/identity/messengers.test.ts`, “is recorded once…”, procurava `5511` também em hashes e ids sorteados. Agora procura nos detalhes, sem os ids. Vinte rodadas seguidas sem falha.
- `messengers.db`: a versão 4 é do P8 da 84; a 5 fica para o P4 desta, combinado com a exec-84a.

## P3

- Provas: 34 proteções retiradas uma a uma; 33 pegas. A que sobrou, listar as ferramentas de uma conexão para quem não pode decidir, ganhou teste, que falha sem ela.
- Ruling: nada é ligado no servidor antes do P5 (`judgeWith`, família de operações, leitor, avisos). O P5 e o P6 trazem a lista de conexões do bot, que o P6 inventaria.
- Ruling: quem não vê o canal recebe 404 em tudo, inclusive a pessoa vinculada comum; o plano dizia 403 para ela e 404 para canal que não se vê. O responsável do setor, que vê, recebe 403.
- Ruling: o responsável do setor que cadastrou o canal não recebe avisos de grupo, porque não os resolve; vão a quem administra canais.
- Ruling: a perda de permissão é gravada na leitura do estado pela entrada, e não na leitura da tela, que só a mostra. Quem perde e recupera a permissão sem nenhuma mensagem no meio não é parado.
- Ruling: a lista de leituras gravada é a mesma da prévia; se mudou, a tela pede o sim de novo.
- Ruling: desligar e religar o canal avança `readsSince`. Queda do serviço, sem desligar, não avança.
- Ruling: “tirar o bot” veio para o P3, junto de “recusar”: os dois saem pela mesma chamada. Ao P7 ficam `left` do serviço, turno em andamento, fila e `moved`.
- Risco para o P7: `back` põe em pendente também um grupo ativo, porque a saída pode não ter sido avisada. Entrega repetida do mesmo “entrou” desligaria o grupo: o P7 precisa descartá-la antes.
- Risco para o P5: o aviso de pendentes sai no primeiro do dia, com a contagem daquela hora. O Chefe recusou assim: os que chegam depois vão no aviso do ciclo seguinte, mesmo que nenhum outro chegue. O P5 resolve com `group_notices`.

## P4

- Ruling: `label` é um número por grupo, que distingue dois membros com o mesmo nome. Do membro só fica o nome selado; nem o id nem o telefone.
- Ruling: grupo se acha por `group_ids`. Mensagem atrasada pelo id antigo não troca o id nem o nome atuais.
- Ruling: `group_notices (channel, at, owed)` entra já na versão 5, para o P5 cumprir a decisão do Chefe sem outra versão.
- Risco para o P10: apagar um contato não alcança a referência da mesma pessoa em grupos; é outra referência, de propósito.
- `memberOf`, `groupIs` e `groupReads` ainda não têm quem os chame: a entrada passa a usá-los no P5.

## Telegram sem grupos até o P6 (Chefe, 2026-12-28)

- A conexão do Telegram declarava grupos desde o P6 da 94. Ligada assim, quem administra canais poderia dar a permissão antes de existir a regra do que um turno de grupo alcança. Agora ela declara “none”, e só os testes ligam grupos (`createTelegram({ groups: true })`). **O P6 desta mudança decide quando o produto passa a declarar.**
- Prova em servidor real, com o Telegram falso, a conexão declarando grupos e a permissão dada (`server/messenger-telegram-groups.e2e.test.ts`): entrada do bot, menção, comando, resposta ao bot, foto, edição e toque em botão num grupo sem decisão não abrem turno, não gravam nada na fila e não baixam o arquivo. Fica uma linha do grupo em `conversations`, selada, como no P1.
- O que se guarda é selado, então procurar a palavra em bruto não bastava: um mutante que guardava as mensagens só foi pego depois que o teste passou a contar as linhas da fila.

## P12 — Telegram (2026-12-28)

- Provas: a bateria comum roda agora os seis testes de grupo contra o Telegram falso. Treze proteções retiradas uma a uma: os testes pegaram doze, e a que sobrou (sair de uma conversa direta) ganhou conferência.
- **Prova devida (Chefe, 2026-12-28):** `moved`, `left` e `leave` no servidor, com o núcleo. Paga-se no P7; os três exemplos de ponta a ponta, no P14.
- Ruling: uma entrada dá duas notícias, `joined` e `group`. As duas são gravadas antes de confirmar a leitura; caindo no meio, as duas voltam com o mesmo id, e o núcleo reconhece a repetida.
- Ruling: grupo que mudou de id, visto no erro de envio, não é seguido pela conexão. Ela avisa o núcleo e devolve `later`, porque é o núcleo que decide se o id novo é o mesmo grupo. Custo: até o P7, a resposta a um grupo assim espera e vence. Nada chega a isso antes do P5.
- Ruling: os dois avisos da troca saem iguais e com o mesmo id, seja qual for o lado de onde vieram.
- Ruling: `quoted` só em grupo. Em conversa direta a citação não teria uso, e seria texto guardado a mais.
- Ruling: em tópico de fórum, mensagem que não responde a ninguém chega como resposta ao começo do tópico. A conexão não a conta como resposta.
- Ruling: mais de vinte mensagens por minuto num grupo voltam como `later` com `paced`, sem chamar o Telegram e sem ocupar lugar. A contagem é da conexão: ao reiniciar, recomeça, e aí quem segura é o 429.
- Ruling: 403 e “chat not found” ao sair contam como “já não está”.
- Risco (P14): quando o grupo inteiro só deixa administradores escreverem, o papel do bot continua “membro” e `writes` sai verdadeiro. O envio é recusado como `unsupported`. Conferir na prova real o que o Telegram diz.
- Risco (P14): o falso não entrega `@bot` solto com o modo de privacidade ligado, porque a lista do Telegram não o cita. Se o real entregar, corrigir o falso; a conexão já reconhece a menção.
- Para o P14 da 97: 403 e “chat not found” do envio são traduzidos num lugar só, em `send` de `telegram-send.ts`.

## P5 — peças sem ligação (2026-12-28)

- Ruling: resposta à mensagem de um bot é atendida por ele, se segue liberado no grupo; o nome de outro no começo vence. A spec só diz do nome. Custo se errado: o bot principal do grupo deixa de receber essas respostas.
- Ruling: o nome conta só no começo, depois da menção ou do comando, sem acento e sem maiúscula; entre dois nomes que servem, o mais longo.
- Ruling: vinculado sem acesso ao bot chega como `person: null`, igual a quem é de fora. Assim nem o bot sabe a diferença, e não pode dizê-la.
- Ruling: o freio de dez respostas fica na memória. Reiniciar recomeça a conta; custo: até dez respostas a mais a outro robô.
- Ruling: a sessão de grupo abre com `openedBy.kind: "contact"`, que quer dizer “alguém de fora escreve aqui”. Tudo o que já é fechado para contato fica fechado para grupo, sem lista nova a manter. Quem distingue é a origem da linha: na ligação, conferir todo uso de `isContactThread` e de `contacts` em `messenger-host.ts`, para grupo não ser tratado como conversa direta.
- Ruling: a sessão do dia é decidida pelo registro das linhas (`openedAt`), e não por `group_marks`, para não haver duas fontes. Não vira com turno rodando nem com a linha pausada ou assumida.
- Ruling: aviso de pendentes a cada 24 horas desde o último, e não por data. Sem ninguém a quem avisar, continua devendo e tenta no dia seguinte.
- Na ligação: `pending` grava a dívida antes de avisar; chamar na mesma transação que cria a linha do grupo, ou uma queda entre as duas perde o aviso. `start()` depois de haver caixa de entrada, e `close()` ao parar.
- Falta decidir na ligação: `quoted` de alguém bloqueado sai antes de guardar.

## P6 — por onde uma ferramenta chega a um turno (levantado por leitura em 2026-12-28, na `main` dd76a00fce; nada foi rodado)

| Caminho | Porta em que o servidor recusa | Situação |
| --- | --- | --- |
| ferramentas próprias (`agents`), navegador, computador, dados, e-mail, aplicativos ligados, arquivos e memória | todas chamam `/api/internal/*`, e toda chamada, de qualquer método, passa por `internalTurnGate.refusal` antes da rota | **porta única.** A lista fechada de grupo entra ali. `mandateGate.route` não serve: só vê `POST` das rotas que conhece |
| servidor MCP próprio, sim ou não | `/api/internal/mcp-call`, perguntada antes de cada chamada, pelo motor, por gancho (Claude) ou por processo nosso | há porta, na mesma `internalTurnGate` |
| servidor MCP próprio, **resultado** em “só agir” | nenhuma garantida: a porta só responde antes. No Claude o resultado vai do servidor da pessoa ao motor; no Codex, quando é ele quem inicia o servidor, também | **falta.** Proposta: em grupo a chamada marcada é feita pelo servidor (`GateServers.open`, `connector-gate.ts`), e o motor não monta esses servidores |
| comandos, arquivos e busca do próprio motor | `guestConfined`: Claude, Codex e os de API de chat. No Claude sobram leitura e escrita na pasta da conversa, e a busca na web | os demais motores (ACP, Pi e outros sem `guestTurns: "confined"`) **não têm porta** |
| dweb | nenhuma: o processo fala direto com o serviço local | **não tem porta** |
| configuração MCP e ganchos da própria pessoa no Claude (`mcpFromUserConfig`) | nenhuma do servidor | não montar em grupo; conferir se a sessão mantida aberta não traz a de outro turno |

A conferir no P6, com teste: que pasta o turno confinado lê, porque arquivo de outra conversa não pode estar nela.

### Respostas do Chefe (2026-12-28)

- **Pendente do usuário:** se o turno da pessoa vinculada também fica confinado em grupo (recomendado), ou se ela pode usar comandos e arquivos com o sim a cada um, como diz a seção 5 da spec. Até lá: confinar todo turno de grupo, que é a base das duas; não emendar a seção 5; não dar por definitivo o texto que oferece a conversa direta.
- Aceito: motores sem confinamento e o dweb ficam fora de grupos. A rota diz quais motores podem e por quê; a tela é a T21 da 87.
- Aceito: em “só agir”, o servidor faz a chamada ao MCP próprio e o bot recebe só “feito”. Exige teste de que o resultado não chega ao motor.
- **Antes de ligar:** a tabela de caminhos precisa de prova rodada em cada motor, e não só de leitura.

### Quais bots podem estar em grupo (2026-12-28)

- `groups.botsFor(channel)` dá os bots ligados ao canal, cada um com o que o impede: `permission` ou `engine` (`GroupBot`, em `shared/messengers.ts`). Falta a rota devolver isso no canal, na ligação do P5: é o que a T21 da 87 lê.
- Ativar com um bot de motor sem confinamento é recusado (`engine`). Se o motor mudar depois, o bot deixa de valer no grupo na mensagem seguinte e volta quando o motor voltar; o grupo não muda de estado.
- Na ligação: `confines(bot)` lê `guestTurns === "confined"` do motor do bot, como `confinedEngine` de `agent-link-turns.ts`; conferir também o motor escolhido só para a conversa.

### A regra do que uma chamada pode (`messenger-group-reach.ts`, 2026-12-28; sem ligação)

- A lista fechada é por rota interna, e não por nome de ferramenta: é a rota que passa pela porta única. A catraca é o teste que exige uma decisão para cada linha de `INTERNAL_ROUTES`.
- Ruling: abertas a qualquer turno de grupo só o transporte, `skills`, `skill-read` e `memory`. **A provar na ligação:** `memory` só grava nas anotações da própria linha, e não lê memória de pessoa.
- Ruling: busca na web, imagem, voz, arquivo, e-mail e dados ficam fechados, também para a pessoa vinculada, porque nenhuma marca os nomeia. Custo se errado: o bot faz menos no grupo do que poderia; abrir depois é uma linha.
- Ruling: a recusa é uma frase só, igual para quem é de fora, vinculado sem acesso e conexão não marcada.
- A conta conectada por aplicativo (`connectors/mcp`) conta como conexão; falta conferir se o inventário do P3 a lista e com que nome.

### A saída em grupo (`gate.ts`, `outbox.ts`, 2026-12-28)

- `gate` recebe `groups.standing`, opcional: sem ele, ou se não se lê, nada sai em grupo. A coluna `pending` deixou de contar na saída. Aviso do próprio servidor também exige grupo ativo com algum bot liberado.
- `OutItem.quotes` é o id do serviço da mensagem respondida, selado na fila; vai só na primeira parte. **Falta de onde tirá-lo:** a entrada esquece a mensagem ao entregá-la. Precisa de tabela nova no `messengers.db`, **versão 9**: a 7 é da exec-82a e a 8 da exec-84a (95 P5b). Avisar o Chefe antes de usar.
- Opções nunca viram botão em grupo: vão escritas. O que passa de três partes já ia como arquivo.
- Risco para a ligação: membro bloqueado entre a mensagem e a resposta. O portão não sabe a qual membro responde; quem monta a resposta precisa conferir, ou a tabela nova guarda a referência dele.
- Risco para a ligação: link do DmzBot escrito pelo modelo no texto. O portão só garante o que o servidor acrescenta.

### A porta única recusa em grupo (`internal-turn-gate.ts`, 2026-12-28; sem ligação)

- `inGroup(threadId)`: em grupo só passam as rotas "open", por qualquer método e antes de ler o corpo. Conversa que não se lê conta como grupo. A recusa não nomeia permissão nem chama `onRefused`: nada diz de quem pediu.
- Rotas "connection" (`mcp-call`, `connectors/mcp`) ficam fechadas até existir a chamada pelo servidor com `mayInGroup`.
- `memory`, conferido **por leitura**: a linha abre como `contact`, então é `isSubject` e a política só deixa gravar as notas da própria conversa. Falta a prova rodada no servidor.
- Falta ligar em `index.ts` (linha do `createInternalTurnGate`), depois da exec-82a: `inGroup` lê a origem da linha.

### O que o motor recebe num turno de grupo (`messenger-group-turn.ts`, 2026-12-28; sem ligação)

- `GROUP_TURN`: `ask`, `guestConfined`, sem imagem do motor e sem `files`, `web` e `subagents`. Só `guestConfined` deixava no Claude seis ferramentas próprias (arquivos da pasta e busca) e no Codex os ajudantes.
- Prova rodada com os três motores FALSOS (Claude, Codex, API de chat): conferem o que mandamos ao motor, não o que o motor real faz com isso. A prova com CLI real fica devida. Cinco retiradas, cinco pegas.
- `builtInsOff` vai direto, sem passar por `builtInsOff()` de `tool-groups.ts`, que tira do Codex o que o interruptor da pessoa não alcança.
- `ask_user` e `mcpFromUserConfig`: resolvidos na tabela por motor, no fim deste arquivo.

### A chamada marcada, feita pelo servidor (`messenger-group-call.ts`, 2026-12-28; sem ligação)

- `createGroupCalls(...).call(turn, { connection, tool, args })` devolve o texto que o modelo recebe. Abre a conexão por `GateServers.open`, com a do bot (`person` nulo), só depois de saber que quem pediu pode. Ação espera o sim; depois dele tudo é relido, e a chamada só sai se pessoa, classe e marca seguem as mesmas. Os valores são copiados na entrada.
- Em "só agir": frases fixas (feito, não foi feito, enviado e não se sabe). Nem o erro do serviço chega ao modelo. Teste com valor plantado na resposta, no erro e na exceção.
- Ruling: resposta que não veio a tempo é "enviado, não se sabe", e o bot é mandado não repetir. Custo se errado: uma ação não feita que alguém terá de conferir.
- Doze mutantes: onze pegos; o outro dá o mesmo resultado (nulo estoura e cai em "não foi feito").
- Falta: aplicativo conectado (`connectors/mcp`) por este caminho; quem monta a ferramenta que o modelo chama no lugar do MCP próprio; `askAside`, que responde `ask`; ligar `classOf` com a classe salva pela pessoa e o que o servidor declara.

### O sim fora do grupo (`messenger-group-asks.ts`, 2026-12-28; sem ligação)

- Ruling: a chamada que espera o sim **não prende o turno**. Devolve na hora o aviso de confirmação pedida (`GROUP_WAITS`), e o fim chega por `settled`, para o bot dizer no grupo. O mesmo pedido, com os mesmos valores, não é perguntado duas vezes enquanto espera. Por isso `reachOf(turn)` tem de responder também depois do turno encerrado.
- O cartão nasce na conversa direta da pessoa com o bot, com o campo `groupRequest` (o nome terminado em `Request` já o esconde do bot em `turn-taint.ts`). Só ela responde, uma vez, em nove minutos. Apagar e dar acesso: `web: true`, só na tela.
- Ruling: se os valores não cabem inteiros no cartão (4.000 caracteres), a resposta é não; ninguém aprova o que não viu. Custo: pedido com texto muito longo não se faz pelo grupo.
- Em memória: reiniciar encerra o cartão e nada roda.
- Oito mutantes, oito pegos.
- Falta na ligação: `trust-answers.ts` chamar `resolve` com a pessoa e a via (web ou mensageiro); `messenger-asks.ts` levar o cartão à conversa direta do mensageiro, porque hoje ele só leva cartão nascido de mensagem de lá; dizer no cartão de que grupo veio o pedido (texto novo); conferir como a web desenha o cartão com `groupRequest`; `src/state/store.tsx` tem tipo próprio de cartão.

### A resposta ao cartão (2026-12-28; sem ligação)

- `messenger-asks.ts` leva o cartão com `groupRequest` só aonde `aside(thread, request)` disser (conversa direta de quem pediu, naquele canal); nunca aonde a última mensagem lida veio. Sem ela, fica na web.
- `groupAsks.answer({ threadId, requestId, behavior, auth })` entra na lista `answerOrgCard` de `index.ts`, junto de `pageLinkTool.answer`: `trust-answers.ts` não muda. A via (web ou mensageiro) sai de `narrowedHere`.
- `groupAsks.whose(thread, request)` dá pessoa, linha e bot: é de onde a ligação tira o canal para responder `aside`.

### Confinamento da pessoa vinculada: decidido (Chefe, por delegação, 2026-12-28)

- Opção (a): todo turno de grupo é confinado. Substitui o "Pendente do usuário" das respostas do Chefe, acima. Seção 5 da spec, plano (P6) e registro emendados.
- `framed` diz ao bot para oferecer a conversa direta, com as mesmas palavras a quem quer que peça, para a oferta não dizer quem tem conta.

### Tabela de caminhos, provada por motor com motores falsos (2026-12-28)

| Caminho | Claude | Codex | API de chat |
| --- | --- | --- | --- |
| comando, arquivo, busca, imagem e ajudante do motor | nenhum na lista que o CLI recebe | desligados no comando e sem ambiente | não há nenhum |
| MCP próprio do bot | não é montado | não é montado | não é montado |
| MCP da configuração da máquina | configuração estrita; onde o servidor herda a configuração da pessoa, o turno **não roda** | desligado, e o Codex confere que não sobrou outro antes de enviar | não lê nenhuma |
| se um MCP próprio fosse montado e a porta recusasse | o gancho para a chamada (`mcp-door-hook.test.ts`) | responde "decline" (`codex-door.test.ts`) | não executa (`chat-mcp-tools.test.ts`) |
| pergunta à pessoa | não é oferecida | **o Codex pode abrir por conta própria** | não é oferecida |

- **Furo achado e fechado:** `GROUP_TURN` sem seleção deixava montar o MCP do bot e o da máquina nos motores que os têm. Agora é `groupTurn(seleção do bot, motor)`: só `agents`, nunca mais do que a seleção do bot, e `mcpFromUserConfig: false`.
- O que isto prova é o que mandamos ao motor. O que o CLI real faz com isso é a prova devida.
- **Falta na ligação:** (1) toda pergunta ou pedido de permissão aberto num turno de grupo é recusado na hora pelo servidor, senão o turno do Codex fica parado; (2) `confines(bot)` diz não para Claude com `DMZ_CLAUDE_INHERIT_USER_CONFIG=1`, para o grupo recusar na ativação em vez de falhar no turno; (3) a ferramenta das conexões marcadas tem de ser do servidor `agents`, o único montado.

### A origem `group` tem três fontes (2026-12-28, aviso da espec-99)

- Demanda (`demands`, `demands:give-out`), canal de evento cujo assunto é um grupo (`source` = id do canal) e grupo de mensageiro. `groups.of` olhava só a origem e tomava as três por grupo de mensageiro. Agora a linha do mensageiro tem a fonte `messenger:<canal>`, e só ela conta.
- **Na ligação:** `inGroup` (porta única e `messenger-start-origin.ts`) sai de `groups.of`, nunca de `origin === "group"`. `of` devolve null também quando as linhas não se leem: quem liga precisa tratar esse caso como grupo.

### Dívida recebida da 84 (exec-82a, 2026-12-28)

- Provar em servidor real: o bot A passa a conversa de um contato ao bot B, que já tem sessão aberta com ele. A primeira mensagem depois da passagem chega a B com "Another bot handed this over to you. Its session:" e o estado final da sessão de A, uma vez só e sem notas. Hoje só há prova em unidade (`messenger-contact.test.ts`, "is told how it stood also in a session the other has open already…").
- Partir de `server/messenger-transfer.e2e.test.ts`. Esperar o estado da sessão de A existir antes de passar; B precisa ter falado antes com o contato, com a sessão ainda aberta. Se a porta de grupos não permitir montar o caso, avisar o Chefe.

### Nomes das operações de grupo (2026-12-28, pedido do Chefe; achado da exec-88)

- `change_group` já é a operação de setor. As de grupo de mensageiro passam a ser `activate_messenger_group`, `change_messenger_group`, `stop_messenger_group`, `refuse_messenger_group`, `take_out_messenger_group` e `resume_messenger_initiative`. A família não estava montada: nenhuma linha gravada com o nome antigo.

### Ligação de P5+P6 (2026-12-28)

- Fatias 1 a 3 feitas: `group-rounds.ts` (entrada), `messenger-group-host.ts` (conversa, arquivos, avisos, de quem foi a chamada), saída e resposta em `messenger-host.ts`.
- Ruling: quem chama o bot com arquivo, ou respondendo a um arquivo, tem o arquivo aberto como na conversa de contato (G7), se o canal tem a permissão de mídia. Custo se errado: o bot vê um arquivo que alguém do grupo lhe mostrou de propósito.
- Ruling: membro bloqueado enquanto o bot já responde ainda recebe essa última resposta, que é do grupo todo. Custo: uma resposta a mais.
- Ruling: link do DmzBot escrito pelo modelo não é filtrado, igual a contato; o servidor nunca o acrescenta em grupo.
- Motor escolhido só na conversa do grupo e sem confinamento: o turno é recusado no despacho, não na ativação.

### Fatia 4a: de quem é o turno e o pedido de confirmação (2026-12-28)

- `group_calls` (versão 9 do `messengers.db`) guarda por 7 dias de quem foi cada chamada e a mensagem a citar; vale depois de reinício.
- Turno com palavras de duas pessoas, ou com linha que não veio do mensageiro, não é de ninguém: nada das conexões marcadas.
- O fim do que esperou um "sim" volta ao grupo num turno sem dono, que não pode chamar nada.
- Achado: a definição da ferramenta trazia as dicas em `annotations` e era lida crua; leitura surgida depois da marcação contaria como ação. Corrigido com `hintsOf` (mcp-probe.ts), com teste.

### Fatias 4b e 5: cerca, ligação e prova no servidor (2026-12-28)

- Cerca do turno (`messenger-group-fence.ts`): ferramentas e partes do pedido por lista fechada; linha de contato que não se lê conta como grupo; pedido do motor é recusado na hora.
- Ruling: o Telegram declara grupos por padrão, como o Chefe decidiu para o P6. Nada muda para quem não ativa um grupo.
- Ruling: conexão marcada vai sempre pela conexão do próprio bot, e a lista da marcação sai do mesmo caminho da chamada. Custo se errado: uma conexão pessoal exposta.
- Ruling: a pergunta fora do grupo só vai à conversa direta que é daquele bot; se outro bot a tem, vai à web, com aviso. Custo: a pessoa precisa abrir a web.
- Ruling: a memória comum entra no grupo (spec, seção 6), sem o aviso da pasta compartilhada: ali não há arquivo, e o caminho do servidor não interessa a quem é de fora.
- Aceito: o Telegram data em segundos, então a mensagem escrita no mesmo segundo da ativação conta como anterior e não é lida.
- Aceito: com dois bots no grupo, uma resposta do outro depois da chamada pode impedir a retomada de uma resposta após reinício (`saidSince`). Custo: a pessoa chama de novo.
- Uso: o turno conta para quem chamou, quando é vinculado, e para o responsável pelo grupo quando a chamada é de fora.
- Achado na prova: a resposta ao cartão pelo chat não dizia quem respondeu (`index.ts`, `passAnswered`); os tipos o pegaram. Corrigido.
- Achado na prova: o motor falso lia `--tools ""` como todas as ferramentas; o verdadeiro lê como nenhuma. Corrigido no falso.
- Dívida da exec-82a paga em `messenger-transfer.e2e.test.ts`. Passar adiante encerra a sessão de quem passa, então “já aberta” só acontece quando o bot deixa de atender por um tempo e a conversa vai ao padrão do canal.
- **Fica para o P7 (feito em 2026-12-29):** tratar as notícias `left`, `moved` e `group`.
- **Quem ligar `createStartOrigin` (97)** passa `inGroup: groupFence.holds`.
- Mutantes: 35 nas quatro peças (cerca, turnos, chamadas guardadas, pedidos). Sobram vivos os redundantes: leitura das dicas (equivalente), memória só de turnos de grupo, a conferência da conversa do cartão (coberta por `lineOf`), a marca de bloco na resposta e, em `asks`, o lugar do pedido (coberto em `turns`).

## P9 — levantamento antes do código (exec-d, 2026-12-29; por leitura, nada rodado)

Só entra em grupo motor que confina (`guestTurns: "confined"`): Claude, Codex e os de API de chat.

| Motor | Onde fica o histórico de uma sessão encerrada | `delete-leftovers.ts` apaga? | Exclusão |
| --- | --- | --- | --- |
| API de chat | nenhum arquivo do motor; o pedido é remontado do `messages.db` | não precisa | pelos registros do servidor |
| Claude | `projects/<pasta>/<sessão>.jsonl` e a pasta dela; `file-history`, `session-env`, `todos`, `debug` | sim | pela forma das pastas; CLI real fica para o P14 |
| Codex | rollout em `sessions/`; `state_*.sqlite` (`title`, `first_user_message`, `preview`); `logs_*.sqlite` por sessão | só o rollout | **não provada** |

- Colunas do Codex conferidas nas migrações de `openai/codex` `rust-v0.169.0`; o `thread/delete` do app-server existe nessa versão.
- Pela regra do plano, o Codex não entra em Acompanha nem em Atua. Se sai também do Chamado: pergunta 1 ao Chefe, recomendação “sai”.
- **Provado com o codex real** (0.177.4, sem credencial, rede só de loopback, pasta descartável; roteiro em `orquestracao/prova-codex-exec-d.mjs`): depois do `delete-leftovers` real, o rollout some e ficam `state_5.sqlite` `threads.title`, `first_user_message` e `preview`, e `thread_history_1.sqlite` `thread_items.item_json` (mensagem e resposta). `logs_*.sqlite` sem a marca. `thread/delete` não testado.
- Ruling (Chefe, por delegação, 2026-12-29, revisável): o Codex fica fora de grupos em todos os modos até haver exclusão provada. O `thread/delete` não entra no P9.

## P9 — o prazo (exec-d, 29/12)

- Feito: `server/host/messenger-group-expiry.ts` (`cutsOf` puro; `expire()` na partida e de hora em hora; ligado no
  `index.ts`, sem linha no `messenger-host.ts` além do `queues` que expõe o banco do módulo); `forgetSessions` em
  `delete-leftovers.ts`; `forgetThreadCopies` em `message-db.ts`; `cutMessage` e `forgetResumeCursors` no `Store`;
  Codex fora dos grupos (`confinesGroups`).
- Ruling: de quem é cada mensagem vem dos cabeçalhos que o servidor escreve fora dos blocos (`linked` / `from
  outside`), sem tabela nova; texto de membro não abre nem fecha bloco (`defuse`). Custo se errado: texto fora do prazo.
- Ruling: o que foi citado sai em todo turno, também no de pessoa vinculada (spec: "inclusive o que foi citado").
- Ruling: de toda sessão de grupo com 30 dias saem inteiros o histórico do motor e os registros técnicos (frase da
  spec); na conversa o corte é por mensagem. A sessão aberta é encerrada um dia antes; a com turno em andamento espera
  a passada seguinte.
- Ruling: a resposta a alguém de fora sai junto com a pergunta, ainda que escrita minutos depois.
- Ruling: o `inbox` de grupo parado há 30 dias é esvaziado, de qualquer remetente (nada ali é "dirigido ao bot" ainda
  entregue); o `outbox` já esvazia ao assentar.
- Pergunta ao Chefe: os nomes de membros (`group_members`, selados) não são citados pela spec nem pelo plano como
  apagados no prazo. Padrão: ficam (saem com "apagar grupo", P10).
- Para o P8 (exec-84b): o lote só cai no prazo se usar o mesmo `framed`.

## P7 — sair, voltar, trocar de id; operador e dono (2026-12-29)

Branch `dev/2026-12-29-96-saida-e-volta`. Sem tabela nem versão nova de banco.

- **Peças:** `group-moves.ts` (ids e troca), `intake.ts` (`heardOf`, `empty`), `messenger-group-host.ts` (`outOf`, `gone`, `accountChanged`), `messenger-operator.ts` (`groupOf`), `work-lines/access.ts` (`owns`), `typing.ts` (`placesOf`).
- **Teste que falhou primeiro:** cada peça no teste dela. No servidor, `messenger-group-moves.e2e.test.ts` e o último caso de `work-lines-access.e2e.test.ts`.
- **Paga a prova que o P12 deixou:** `left`, `leave` e `moved` com a conexão do Telegram, a troca também pelo erro de envio, com a resposta que esperava saindo no grupo novo.

### Decisões

- Ruling: `left` vale só pelo id atual do grupo. O aviso sai se ele estava ativo ou parado, um por revisão, gravado antes da saída. Custo se errado: um aviso a mais ou a menos.
- Ruling: `joined` só reabre um grupo que está fora, porque há serviço que o repete a cada conexão. Custo: um `left` perdido deixa o grupo como estava.
- Ruling: cada id de um grupo tem numeração própria de mensagens. O que foi escrito pelo id antigo não é citado no novo. Custo: uma resposta sem citação, logo após a troca.
- Ruling: `moved` para um grupo já decidido não funde. O antigo sai, com aviso próprio. Se nada foi decidido no outro, os dois viram um. Custo: decidir de novo.
- Ruling: `moved` para um id que o grupo já teve não é nada. Custo: se um serviço voltasse mesmo ao id antigo, o grupo pararia de responder.
- Ruling: “ainda consta no grupo” é o estado parado, sem campo novo: quem sai vira fora. Em recusado não se distingue. Custo: a tela da 87 não diz, de um recusado, se o serviço deixou sair.
- Ruling: parar o turno não é esperado, e falha só vai ao log. A saída já está fechada e nada pode ser chamado. Custo: um turno que gasta até acabar.
- Ruling: número trocado põe todos os grupos do canal em fora, sem um aviso por grupo. Custo: quem responde por eles só vê na página do canal.
- Ruling: com um operador na linha, a contagem de conversa sem fim não corre.
- Ruling (U4): o dono do bot pessoal lê grupo de mensageiro e contato externo, só na web, com registro antes de cada leitura. Grupo que vem de um canal de evento fica de fora: a emenda da ADR 0034 fala de mensageiro. Nenhum turno ganha essa leitura, nem o do próprio dono.
- Ruling: “digitando” aparece em grupo só no turno que alguém de lá chamou. O turno que conta o fim de uma ação não mostra.

### Para as outras frentes

- 90 T4 (desfazer vínculo): `groupTurns.letGo({ channel, person })` está pronto. Quem entrar por último na `main` o chama depois de `unlinkFrom`, se a pessoa não tiver outra conta no canal.

### Mutantes

Cerca de 40 mutantes em ids, entrada, saída, host, turnos, operador, leitura pelo dono, “digitando” e nas três ligações em `messenger-host.ts`. Os que sobreviveram ganharam teste (grupo que volta a um id antigo, conversa e citação na troca de id, fila do grupo que se junta, ordem do aviso, bot que não se alcança, pedido de outro grupo).
- Achado no e2e: o registro da execução (`runtime.db`, `assignments`) cita o pedido. O prazo o apaga pela mesma função
  da conversa excluída (`coordinator.forgetThreads`, `bursts.forgetThreads`), antes de cortar.
- Ruling: o cabeçalho que diz quem falou só vale colado à abertura do bloco, e o último: a introdução da linha (anotações
  do bot) vem antes e pode imitar um cabeçalho (vermelho lido).
- O e2e prova o corte em todos os bytes dos dados com o motor falso, que não grava arquivo de sessão: o arquivo do motor
  é provado em `delete-leftovers.test.ts`; CLI real no P14.


## P8 — Acompanha (2026-12-29)

- Feito: `group-batches.ts` (quando o lote fecha), leitura em `group-rounds.ts`, `read` no host, `group-presentation.ts`, operação `resend_messenger_presentation`. `wholeReads()` segue falso.
- Ruling: o turno de leitura é de ninguém e marcado `silent` em `group_calls` (citação vazia, sem migrar o banco); o que o bot escreve no fim dele fica na linha e é a anotação do lote. Custo se errado: criar uma escrita própria de anotações.
- Ruling: o não lido entra no turno da chamada antes dela, na mesma numeração de `framed` (o corte do P9 o reconhece).
- Ruling: queda entre o serviço aceitar e o servidor gravar repete a apresentação uma vez ao subir; uma recusada também é tentada de novo ao subir.
- Para liberar (trocar `wholeReads`): P9 na `main` (o Codex já sai dos grupos lá) e, junto, um e2e com Telegram falso que prove que nada do turno de leitura sai no grupo e que a instrução escondida no lote não age.
- Devido: baixar para Chamado com a apresentação na fila não a cancela; exclusão depois de lida não chega ao modelo nem sai da linha (o prazo é o que apaga); a tela ainda não diz por que não começou quando o serviço não mostra tudo (87, `readsAll` já vai no leitor).
- Mutantes: 18 nas barreiras; os cinco que sobreviveram ganharam teste e foram revistos mortos.

## P13: grupos no WhatsApp por QR Code (2026-12-29, exec-84a)

Toca `server/messengers/drivers/whatsapp-qr*.ts`, o falso, e, por decisão do Chefe e combinado com as frentes da Acompanha e da 98, `driver.ts`, `supervisor.ts`, `intake.ts` e `messenger-host.ts`.

- Ruling (Chefe, por delegação, revisável): `context.keeps?(conversa)`, fechado por padrão. O diário só grava o que o núcleo diz que pode guardar (grupo ativo, qualquer modo); o resto vai direto. Custo: mensagem de grupo não autorizado se perde numa queda.
- Ruling: a lista de participantes fica em memória por 5 minutos; quem já recebeu a chave da conta (`sender-key-memory`) também só em memória. Custo: reabrir o canal manda a chave de novo.
- Ruling: o telefone de quem escreve no grupo é tirado do nó antes de a biblioteca ler, para ela não gravar o par telefone e identificador. A conexão o entrega em `from.phone`, e o núcleo o descarta.
- Ruling: a parte que só entrega a chave de remetente não vai ao diário, e a chave é gravada na mesma transação que a abre. Achado da prova de queda: antes, morto entre uma e outra, o texto não abria mais.
- Ruling: mensagem de grupo repetida vira `MISSING_KEYS_ERROR_TEXT`, como a biblioteca faz na conversa direta e não faz no grupo (7.3.1). Achado da prova de queda.
- Limite: a biblioteca 7.3.1 não emite `groups.delete`; o formato do aviso bruto não foi conferido num serviço real, e não foi inventado.
- Limite: apagar por administrador mensagem de outra pessoa não é reconhecido.
- Ruling (Chefe, 2026-12-29, por delegação, revisável): `sender-key/<grupo>::…` e `message-secret/<grupo>_…` de grupo não autorizado ficam só em memória (`whatsapp-qr-group-keys.ts`). Teto: 64 grupos; por grupo, 256 `sender-key` e 64 `message-secret`; passado o teto sai o escrito há mais tempo; a memória vai embora com a conexão. Autorizado o grupo, o que está em memória é gravado no ato (`regroup`, chamado pela família de grupos); deixando de estar, sai do disco.
- Primeiras mensagens: autorizado sem reinício no meio, abrem. Se o servidor reiniciou antes da autorização, a chave se foi: a mensagem não abre e a conexão pede o reenvio (provado até o pedido; o falso não reenvia a chave, e o WhatsApp real não foi provado).
- A conexão reconfere sozinha a cada 60 segundos (Chefe, 2026-12-29): quem responde pelo grupo perder a permissão não avisa ninguém, e sem isso um grupo quieto ficava com as chaves em disco até o canal reabrir. Efeito: o grupo caducado passa a parado em até 60 segundos, e não só na primeira mensagem. Com o canal desligado, sai ao religar. Grupo ativo sem bot (permissão de grupos retirada) segue contando como autorizado.
- Limite aceito pelo Chefe (a levar ao usuário): A conta guarda, selada, a sessão de cifra com aparelhos de pessoas que só apareceram em grupos não autorizados; não diz de que grupo vieram; some quando o canal é removido (desligar o canal não apaga).
- Outro desenho, não feito: marcar em memória a sessão par a par nascida de grupo não autorizado e só gravá-la quando houver conversa direta. É frágil: a sessão é uma só por aparelho e a Baileys não diz para que a abriu; num reinício ela se perde, o aparelho da pessoa segue usando a antiga, e a primeira direta dela só chega se o reenvio funcionar.
- P9: as chaves não têm texto e o prazo não as apaga. P10: apagar o grupo tem de remover `sender-key` e `message-secret` do grupo ativo (listar por `names` e remover); a prova abre o cofre e lê os nomes, porque nos bytes eles não aparecem.
- G13 (procurar grupos): a conexão expõe `groups`; a operação é da frente da Acompanha.
- Retirada (cada teste falha sem a proteção): `keeps` no diário e no supervisor, conta própria por LID e por telefone, telefone escondido da biblioteca, quem tem a chave só em memória, lista em memória, `keeps` por id antigo e novo, menção.
- Verificação na junção com a `main` 79524e989e: `server/messengers`, `server/host/messenger*`, catracas, preflight e `server-lines` (2532 verdes, 93 pulados), `pnpm lint`, `pnpm typecheck` e `check-context.sh`. O typecheck achou erros de tipo no falso e no teste do diário, corrigidos; um teste caía por acaso, ao procurar "Bia" em chaves aleatórias, e passou a usar um nome que o base64 não forma.

## Procurar grupos (2026-12-29)

- Feito: `listed` e `meet` em `messenger-group-host.ts`; leitura `GET /api/messengers/:id/groups`; operação `add_messenger_group`.
- Ruling: a busca é rota e não operação, porque o executor do Studio não devolve dados. A chave `found` é a referência selada do id do serviço (a mesma de `group_ids`); o id do serviço não sai do servidor. A escolha pergunta a lista de novo e recusa o que não está nela.
- Ruling: o escolhido entra como um grupo em que o bot acabou de ser posto, sem aviso (quem escolheu está na tela). Sem revisão esperada: não há o que comparar antes de ele existir.

## P10 — apagar grupo (exec-d, 29/12)

- Feito: operação `forget_messenger_group` (só tela; o plano dizia `forget_group`, mas `change_group` já é a de setor);
  `messenger-group-forget.ts` (ordem); `forgettable`/`forget` em `identity/messenger-groups.ts`; `linesOf` e `gone` no
  host; `line-ending.ts`, tirado de `messenger-contact.ts` para servir ao contato e ao grupo; recusa `leave`; auditoria
  `agents.messenger-group-forgotten`, sem nome.
- Ruling: sem saída do grupo, nada é apagado; a ação falha e se repete (“a tela pergunta de novo”). Custo se errado:
  com o canal desconectado não se apaga até reconectar.
- Ruling: de grupo que já não existe, a operação não faz nada e não falha.
- Ruling: ordem sair → fila → conversas de todos os bots → decisão (`identity.db`) → linha do grupo (`messengers.db`).
  O que falha no meio deixa o grupo lá para pedir de novo.
- Provado: e2e com servidor real e Telegram falso, por bytes (texto, resposta, nome do grupo); com o passo das
  conversas retirado, ele cai. Unitário: sem a barreira da saída, cai.
- **Fica fora** (não está na lista do plano): avisos já entregues na caixa das pessoas, que citam o nome do grupo
  (saiu, parado, silenciado); auditoria; registros só com ids; o que um bot gravou num sistema ligado; cópias de
  segurança.
- Decisão do Chefe (por delegação, revisável): os nomes de membros não caem no prazo; ficam até “apagar grupo”.
- Para a 99 P10: `forget_messenger_group` ainda não percorre as linhas dos gatilhos nem os repasses, nem
  `trigger_events` do lugar (`events.forget({ place })`); hoje nada disso existe, porque `word` e `newcomer` não ligam.
- P13 na `main` antes: o caminho do `forget_messenger_group` chama `regrouped()`, também quando para no meio. Prova em
  três partes: a operação chama (vermelho lido); o grupo apagado some de `group_ids` e `conversations`, que é o que o
  `keeps` lê; e a conexão tira do disco as chaves do grupo que deixou de ser aceito (`whatsapp-qr-groups.test.ts`, P13,
  lendo os nomes no cofre aberto). Não há prova única de ponta a ponta com o WhatsApp falso. Canal desligado com o
  bot já fora: a chave fica até reabrir.
- **Canal desconectado (feito, decisão do usuário relatada pelo Chefe: “apaga o local e sai ao reconectar”).** Apaga na
  hora o que é local; `group_leaves` (`messengers.db` 12) guarda canal, referência e o id do grupo no serviço, selado, sem
  nome nem membros. Até sair, o que o serviço conta do grupo é descartado; a saída é pedida quando o canal volta, e de
  novo ao se ouvir o grupo. Depois de sair, a linha fica um dia com a hora, para descartar o que foi escrito antes e chega
  atrasado. Canal removido, ou com outra conta, leva a pendência. A confirmação avisa antes do sim.
  Limite: se o canal não voltar, ou o serviço recusar sempre, a linha fica até o canal ser removido, e o bot continua no
  grupo; entre reconectar e sair, a conta recebe o que for escrito, sem gravar.

## P11 — Atua (2026-12-29, exec-84b)

- Ruling: o que o bot fala por iniciativa sai num bloco `[SAY TO THE GROUP]` do texto final do turno de leitura (não numa ferramenta: o turno segue sem porta nenhuma e vale em qualquer motor). Custo se errado: ferramenta própria e uma linha em GROUP_ROUTES.
- Ruling: o pedido de silêncio é reconhecido pelo modelo, que escreve `[SILENCE ASKED]` numa linha, no turno de leitura ou na resposta a uma chamada; o servidor tira a linha, pausa só onde o grupo está em Atua e avisa uma vez. Qualquer membro pode pedir (G11), e a marca só cala.
- Ruling: o teto conta por `due_at` as mensagens `to-group` (apresentação e iniciativa) da última hora que saíram ou podem sair. `say` da 99 recebe `limit`; a fala do turno de leitura espera a vaga. Vence 1 h depois de posta na fila.
- A barreira de saída (`gate.initiative`) pergunta de novo: modo, pausa, hora e canal limitado. Sem ela, nada de iniciativa sai.
- `speak(group, bot, text)` é a assinatura que a 99 (P9) usa; a leitura continua desligada em produto (`wholeReads` falso) até a liberação.

Mutantes (retirada de cada barreira, uma por vez, 2026-12-29): 10 de 10 mortos — no ritmo, modo, silêncio pedido, limite por hora, permissão na saída e validade de 1 h; no gate, a recusa antecipada e o fechado quando a dependência falta; no host, fala só de turno silencioso e a linha de silêncio só em conversa de grupo; na identidade, silêncio só em grupo que atua.

Junção com a 99 P9 (#1188): o `speak` do grupo foi ligado nos gatilhos (`speech.speak` em `messenger-host.ts`). Só o typecheck confere essa linha: com `wholeReads` falso nenhum grupo entra em Atua, então não há teste que a atravesse; o e2e da liberação deve cobrir um gatilho que fala.

## Depois do P11 (2026-12-30; levantado dos commits já na `main`)

- #1208: o grupo lê o lote que quem o ativou escolheu (`identity/messenger-groups.ts`); antes, não. E2e do modo Atua com o Telegram falso (`server/messenger-group-acts.e2e.test.ts`).
- #1218: a apresentação na fila não sai do grupo que passou a só atender quem chama (devido do P8). E2e do modo Acompanha, no mesmo arquivo.
- Os dois e2e ligam o modo direto no banco, porque o produto o recusa. A ativação pela operação só se prova com `WHOLE_READS` ligado.

## Exclusão depois de lida (2026-12-30, exec-84b)

- Decisão do Chefe (por delegação, revisável): índice próprio (`group_blocks`, messengers.db 13): id oculto da mensagem, conversa, sessão, envio e posição; nenhum texto, nome ou número. Sai no prazo de 30 dias e com o grupo.
- A exclusão corta o bloco da linha (e a citação dele em outra), com o `cutMessage` do prazo, e faz a sessão ser relida em vez de retomada. Vale também em grupo parado. Uma exclusão que chega antes da linha ser gravada é guardada e aplicada depois.
- Limite declarado (spec, seção 3, emenda, e a tela de grupo da 87, chave `studio.groups.deletedLimit`, fora de canal Telegram): respostas e anotações do bot não são retiradas pela exclusão; o histórico do motor fica por até 30 dias. O Telegram não avisa exclusão.
- Edição depois de lida segue como antes: entra como correção.
- A emenda da seção 3 está aprovada pelo usuário em 2026-12-31: "Todas recomendações", decisão 96.1, opção a (resposta à lista de decisões em aberto).

## Palavra fixa para pedir silêncio (2026-12-31, exec-96a)

- O usuário, em 2026-12-31: "Todas recomendações" (96.4: somar um jeito fixo que o servidor reconhece).
- Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): a lista é a que o servidor já reconhece nas conversas diretas (`messengers/blocks.ts`); vale em grupo que Atua, de qualquer membro, quando a mensagem chama o bot e o texto sem as menções é uma das frases; o turno segue; retoma-se na web. Textos da apresentação e da spec (seção 8) aprovados por ele.
- A auditoria guarda quando e quem: a conta, se vinculada, e o número do membro no grupo; nunca nome. Não há tela que mostre quem pediu: o nó do grupo continua a dizer só que está em pausa.

## Conserto da revisão do apagado depois de lido (2026-12-31, exec-96a; `revisao-96-a.md` da exec-rev3)

- Conserto 1: o anexo que só o bloco cortado citava entra na lista devida do prazo (`group-expiry.json`) antes do corte; a passagem de hora em hora o remove, se nada mais o cita.
- Decisões do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): mensagem na fila do bot é cortada na própria fila, antes de ir ao motor; o corte roda também quando o envio falha; as cópias nos registros técnicos do servidor ficam até o prazo e são declaradas na emenda (o recolhimento por sessão pede ligação nova no `server/index.ts`, fora deste conserto). O item 4 da revisão (quem pode apagar é o que o serviço disser) fica anotado.

## Acompanha e Atua prontos e desligados (2026-12-31, exec-96a)

- Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): o B2 sai em duas partes. A primeira traz testes e registro com `WHOLE_READS` ainda `false` e pode entrar; a segunda só liga, e espera o sim do usuário à estimativa da prova com o Claude real e a prova passar.
- Nos testes, os modos são ligados só no processo de teste (`server/testing/group-whole-reads-hooks.mjs`, carregado com `--import`); `scripts/testing/whole-reads-hook-ratchet.test.ts` falha se o produto nomear o gancho ou atribuir a constante em outro lugar.
- Turno acordado em grupo: o de demanda é calado pelo P9 da 97; um turno de grupo não marca lembrete, espera nem demanda (o servidor responde 403 `not_in_group` ao token do próprio turno, provado no e2e dos modos), por isso nada novo foi recusado aqui.
- Do membro de fora, a auditoria guarda só o número dele no grupo, junto do canal (o nome dado pelo administrador) e do id interno do grupo; apagado o grupo, nada liga o número a alguém (provado no mesmo e2e).

## Grupo C: textos, endereço na saída, nomes e o que cada um vê (2026-12-31, exec-96d)

Decisões do usuário de 31/12 ("Todas recomendações", respostas 96.5 a 96.10) e do Chefe pela delegação do mesmo dia ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"), que fixou os textos.

- 96.5 (decisão do usuário, exceção à recomendação do preparo): quem só responde pelo setor vê os grupos, sem botões. O corte é no servidor: recebe nome, estado, modo, bot e quem responde.
- 96.6: o endereço público do DmzBot escrito pelo bot num grupo sai como "(endereço não mostrado aqui)". Vale na resposta e na fala por iniciativa. Não vale para a conversa direta, para o que um operador escreve nem para a nota de voz.
- 96.7: três avisos na janela de autorizar e de mudar o grupo.
- 96.8: o nome de quem é de fora e não escreve há 30 dias é apagado; a linha do membro fica, com o número dele. A marca de vinculado vai dentro do selo, sem coluna nova; linha sem marca conta como de fora.
- 96.10: "Procurar grupos" não aparece em canal do Telegram.

Retiradas (uma vez, juntas, cada uma num teste diferente): sem o corte na rota, sem a troca do endereço e sem o apagar do nome, 4 testes ficam vermelhos.

## Limites da saída devida, a levar ao report (31/12, exec-96d, releitura da exec-rev)

- A saída cancelada enquanto a de outro grupo é pedida não é mais pedida (teste em `group-leaves.test.ts`).
- Com o pedido de saída já enviado ao serviço, autorizar o grupo não o segura: respondido o pedido, o grupo passa a "fora" e a tela diz por quê (decisão do Chefe por delegação, 31/12; coluna `conversations.bot_was_leaving`, passo 13 do `messengers.db`). Base de desenvolvimento já na versão 13 ou acima não ganha a coluna. Se o serviço não confirmar a saída e só avisar o "left", o grupo fica "fora" sem a explicação.
- Grupo que o serviço renumerou ("moved") com saída devida: o cancelamento usa o id guardado no grupo, não o novo; só importa se autorizarem depois que o canal voltar e antes de a renumeração chegar ao grupo. Visto por leitura.
- Tela: alargar a janela de 390 para 1440 fecha o painel do grupo aberto (visto nas capturas; fica como limite). Sem a 2026-12-29-31 o painel não abre em tela larga.

## Saída na tela, falha isolada e fecho (2026-12-31, exec-96d)

- A saída anotada diz que o bot ainda está no grupo e oferece “Autorizar…” também com o canal desligado, porque autorizar cancela a saída (e2e para tirar e para recusar). Recusado, fora e saída anotada não mostram como o bot participa.
- Falha isolada de `messenger-group-forget.e2e` (“has the bot leave, and leaves in no byte…”): caiu 1 vez em 7, não se repetiu em 20 rodadas, causa não encontrada. O teste passou a tratar como inexistente o arquivo que some entre a listagem e a leitura, e as checagens do fim têm rótulo.

## Skill do MCP pessoal do dono em conversa vinda de fora (31/12, exec-96a)

- Decisão do Chefe: a skill importada do MCP pessoal do dono fica fora de toda conversa que um canal abre (contato, grupo, canal de entrada, demanda, canal caído) e de tudo que dela sai (`outsideBorn`), inclusive o que uma entrega de webhook abre. O dono também não a vê ao escrever ele mesmo numa dessas conversas.
- Limite: a regra é um fato do nascimento da conversa; uma execução de webhook que escreve numa conversa já existente do bot não é alcançada. Visto por leitura.

## Acompanha e Atua ligados (2027-01-01)

- Decisão do usuário, à pergunta de ligar os dois modos: “Todas recomendações”. Entra `WHOLE_READS = true`, só com o canal simulado no registro de conexões do produto. `features.singleLine` não foi perguntada e segue desligada. Substitui o “desligado” das entradas anteriores. A prova 96.3 é a mesma: 10 de 10 com o Claude real, mas no passo 8 o modelo recusou sem tentar, e a versão commitada do roteiro não foi repetida com o real.

## Acompanha → Atua reapresenta (2027-01-01)

- Decisão do Chefe, pela delegação de 31/12: é subir de modo. O bot sai do ler até o serviço aceitar a apresentação de Atua; Atua → Acompanha segue na hora.
- A linha de saída diz o modo do texto (`presentation` ou `presentation-acts`): texto de outro modo não sai, o aceite dele não libera e a falha dele não avisa. Sem mudança de esquema.
- Limite: Acompanha → Atua → Acompanha antes do aceite se apresenta de novo no Acompanha antes de ler.
- Tela e prévia (ordem do Chefe): o nó do grupo diz que aguarda a apresentação (`presenting`, sem data, também a quem só vê o canal) e a prévia de ativar ou mudar diz que o bot se apresenta antes, só onde o serviço entrega tudo.
