# Ledger — 2026-12-27-97, o bot que escreve primeiro

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-bot-que-escreve-primeiro.md`.

| Passo | Estado |
| --- | --- |
| P1 | na `main` (#934); **a primeira prova passou** |
| P2 a P8b | na `main` (P7 #1153, P8 #1180, P8b #1194) |
| P9 a P15 | na `mudanca/2026-12-27-97` |
| P16 | ponta a ponta e documentos feitos; prova real com o usuário e gate no fim da fila |

Fecho e limites: [relatório](report.md).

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
- U3 e U4: desde o P3, `reachOf`, em `blocks.ts`, é o único lugar que diz até onde o pedido alcança.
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

## P3

- Ruling: `stops (scope, ref, at)`. O alcance é `org/<tipo>` ou `own/<dono>/<tipo>`, então canal refeito cai no mesmo. O bloqueio do administrador segue em `blocks`, por canal.
- Ruling: uma linha por referência, sem ligar uma à outra. “Voltar” solta só o que a pessoa mostra agora: o identificador e o telefone. Ligadas, quem herdou um número traria de volta quem pediu para parar. Custo aceito: quem é conhecido por identificadores diferentes em dois canais pode ter de escrever “voltar” em cada um.
- Ruling: o telefone é gravado quando a pessoa pede, e completado se o serviço só o disser depois (`seen`).
- Ruling: a migração não conhece os canais, que estão no `identity.db`. O pedido antigo fica com o alcance `channel/<id>` e passa ao da empresa quando a pessoa volta a escrever.
- Ruling: `mayResend` passa a devolver o que já era resposta, mesmo de antes do pedido, como a spec diz. A coluna `answering` permite distinguir.
- Ruling: `contacts` e `conversations` são recriadas para `last_at` nulo, com as referências desligadas só durante a migração.
- Diferente do plano: `held_channels` virou `held_links`, porque a parada por texto igual é da ligação. A marca de restauração é um arquivo, `messengers-restored`, que o script pode deixar sem abrir o banco.
- Para o P5: ligar `createRestored`, com a tela que libera. Sem isso, a marca fica no disco sem efeito.
- Para a 98: o alcance usa o tipo da conexão. Se a API oficial do WhatsApp for outro tipo, os dois são o mesmo serviço e precisam do mesmo alcance.
- Não coberto: o telefone é comparado só pelos algarismos. O mesmo número com e sem o nono dígito não é reconhecido.

## P4

- Ruling: a regra é uma coluna da ligação, `messenger_links.start_rule`, em JSON, como o mandato. A revisão que o plano pedia é a do canal, que toda mudança já confere. Regra ilegível: nada inicia.
- Ruling: uma regra por ligação, para as duas permissões de iniciar, como no plano. A spec pode ser lida como uma por permissão. Automação a contato ainda pede a autorização própria dela (P12).
- Ruling: `perDay` conta só pessoas de fora. Contar também avisos a usuários calaria um aviso à empresa toda. Padrão de 20: número nosso, sem fonte.
- Ruling: tirar as duas permissões apaga a regra, e devolvê-las recomeça em “só ordem”. Desfazer traz a regra de volta.
- Ruling: o portão lê o caminho de `starts`, pela linha da fila. Sem registro, não sai.
- Ruling: turno de contato não inicia nada, como no plano; a spec o admite no assunto dele. Despertado por uma demanda na conversa do contato, vale como o próprio bot. O P9 decide se amplia.
- Ruling: turno despertado é sempre “o próprio bot”, mesmo que a demanda seja de uma pessoa ou de uma automação, que vão junto na origem. O envio marcado e já aprovado (“amanhã às 9h”) é do P7, que o cumpre pelo registro do sim, e não pela origem do turno.
- **Corrigido em 2026-12-28.** O P4 dizia que trabalho repassado por um webhook podia voltar de uma reinicialização como pedido do autor dele. Não volta: quem pediu só é guardado com o trabalho quando o turno não é de automação (`asker`, em `index.ts`, e `requester`, em `acting-person.ts`). O trabalho ficava sem dono, e não iniciava nada. Provado em `server/host/handed-work-restart.test.ts`, com as peças reais e a ligação copiada do `index.ts`; sem essa guarda, o teste reprova. Desde a 2026-12-28-08 ele guarda a automação de que veio, e continua a não ser pedido do autor.
- `createStartOrigin` e `permits` não estão ligados a nada. Quem os liga é o P6 e o P7.
- 29 proteções retiradas uma a uma. Sete sobreviveram à primeira rodada: duas eram redundantes e saíram, e cinco ganharam teste.

## P5

- Ruling: o dia da ligação são as últimas 24 horas, e não o dia do calendário. Conta pessoas distintas, incluídas as que ainda esperam na fila. Pelo calendário, sairiam 40 em poucas horas em volta da meia-noite.
- Ruling: o que pode sair em até 24 horas espera na fila; acima disso é recusado, com a hora em que caberia. Na saída o limite é conferido de novo, com a regra daquele momento.
- Ruling: conta para “sem resposta” o que chegou, o que pode ter chegado e o que chegou em parte. O que o serviço recusou por inteiro não conta.
- Ruling: resposta é qualquer mensagem da pessoa, também em grupo. Vale o relógio do serviço ou o nosso, o mais novo.
- Ruling: `sameTextOf` não recebe idioma, ao contrário do plano. As saudações em português e inglês são retiradas sempre: o bot pode escrever numa língua que não é a do servidor. Outra palavra faz outro texto, e isso não é visto. Arquivos sem texto contam como iguais entre si.
- Ruling: horário (8h às 20h, na hora do servidor) não vale para a ordem de uma pessoa nem para aviso a usuário. O silêncio do usuário é do P6.
- Ruling: envio de que uma parte já saiu vai até o fim, sem parar no horário nem no limite.
- `createStartLimits` está no portão e segura a fila. `createStarts`, que inicia, só tem testes: quem o liga ao servidor é o P6, que precisa dizer também quem edita ou opera o bot (`keeps`).
- Pela web, ainda sem tela: `resume_link_starts` solta a ligação parada por texto igual, e `release_starts` solta os inícios depois de um backup. As duas passam por confirmação. `GET /api/messengers` diz quantos foram iniciados no dia e o que está parado. A web não tem tela de canais.
- **Sem passo no plano:** a lista de inícios por canal, prevista na spec. Precisa de um passo, com a tela de canais.
- Provas por retirada: 42. Nove sobreviveram à primeira rodada. Uma era condição morta e saiu, com o código; oito ganharam teste, e com ele reprovam.

### Achado: trabalho repassado por webhook perdia a autorização ao reiniciar

**Corrigido na [2026-12-28-08](../../../docs/changes/registro/2026-12-28-08.md).** O que segue é o que se viu antes dela.

Provado num servidor inteiro com motor falso (`server/handed-work-restart.e2e.test.ts`). Um webhook autorizado repassa trabalho a outro bot, e o servidor reinicia no meio. A mesma ação, aceita antes (201), passa a ser recusada (403). O trabalho de uma rotina continua com a autorização.

**O que a pessoa vê:** uma linha na conversa do segundo bot. O repasse aparece como concluído, e quem responde pela automação não recebe aviso.

**Quando:** sempre que o primeiro bot já encerrou o turno, que é o comum. Com os dois turnos cortados na queda, depende de qual volta antes: se for o primeiro bot, o trabalho recupera a autorização.

**Causa:** só a rotina de origem fica guardada com o trabalho. Evento de aplicativo e canal de evento também voltam sem dono; isso foi provado só com as peças (`server/host/handed-work-restart.test.ts`). O Chefe decidiu que é defeito e que se corrige à parte, na 2026-12-28-08.

## P6 — Aviso à pessoa pelo canal que ela prefere (2026-12-29)

**Diferença do plano, aceita pelo Chefe:** `message_person` responde 404 no modo servidor. O aviso parte de dois lugares: do relatório que uma automação põe na conversa principal da pessoa, e do turno que o servidor acorda por uma pendência do bot e que termina ali.

**Limite conhecido, mantido por decisão do Chefe:** o turno acordado continua saindo como resposta, sem esperar o silêncio, quando a última mensagem da pessoa naquela conversa veio pelo mensageiro.

- **Caso:** a pessoa escreve ao bot pelo Telegram às 21h e não volta a escrever. Às 3h o servidor acorda o bot por uma pendência dela. O que ele diz sai no Telegram às 3h, mesmo com silêncio até as 8h. Se a última mensagem dela tivesse sido pela web, esperaria até as 8h.
- **Por que fica:** já era assim antes do P6. Tratar esse turno como aviso tiraria a entrega de uma ligação que pode responder e não tem a permissão de avisar.

## P6b — Lista de inícios por canal, rota e contrato (2026-12-29)

- **Bot fora da vista de quem lê:** vem nulo, sem o id, como no resto da API de canais.
- **Envio que a fila já apagou:** `state` e `to` vêm nulos, porque `starts` não guarda nenhum dos dois; o bot sai da ligação, enquanto ela existir.
- **`by`:** `starts` guarda a chave da pessoa, não o id. A rota busca o nome pela chave.

## P7 — Ordem a contato (2026-12-29)

- **Medida:** a ferramenta `write_first` tem 755 bytes de definição. Só entra no catálogo onde alguma ligação do bot aceita ordem de pessoa a contato; nos demais turnos o catálogo é idêntico.
- **Onde o pedido fica:** no próprio cartão, na conversa. Nada vai ao `messengers.db` antes do sim, e o cartão continua valendo depois de reiniciar o servidor.
- **Telefone:** é tratado como alguém novo mesmo que já seja conhecido, porque só se sabe quem é depois da consulta, e ela só acontece depois do sim.
- **Nome:** só acha quem já escreveu e conversa com aquele bot. Dois com o mesmo nome: o bot pede o telefone.
- **Diferença do plano:** dois campos opcionais a mais na ferramenta. `channel`, quando mais de um canal serve, e `at`, a hora marcada.
- **Prazo da mensagem marcada:** a fila desiste do que espera um dia. Esse dia conta da hora marcada, e não da hora do pedido.

**Limites:**

- **O cartão mostra o texto, não a assinatura.** O nome do bot, que o canal acrescenta, ainda não aparece ali. A apresentação e a linha de saída entram no P10, e então o cartão tem de mostrar a mensagem inteira.
- **A resposta do contato** ainda segue a regra de hoje: se a ligação recusa desconhecidos, ele não é atendido. É o P8.
- **Queda entre o sim e o envio:** se o servidor cai enquanto consulta o telefone, o cartão fica respondido e nada sai, sem aviso. A pessoa precisa pedir de novo.
- **Um cartão longo** não cabe no mensageiro e é respondido na web, como os outros.

## P8 — Assunto, resposta e retorno (2026-12-29, **parcial**: falta o P8b)

**Feito.** Quem recebeu um início é atendido mesmo onde a ligação recusa desconhecidos, só sobre aquele assunto: sem memória, skills, conexões nem arquivos, com a ferramenta `messenger` reduzida a `report` e `off_matter`. O retorno vai à conversa de quem pediu, em até 1.200 bytes, com a frase citada. Fora do assunto sai o texto fixo, uma vez por dia, e há o teto de 20 respostas por dia. Com mais de um assunto aberto e sem citação, o servidor pergunta com opções numeradas antes de abrir o turno; o que foi escrito espera, cifrado, junto do assunto mais novo.

**Decisões de detalhe.**

- **A escolha vale até o bot escrever sobre outro assunto.** Perguntar a cada mensagem tornaria a conversa impraticável. A citação troca a escolha a qualquer momento.
- **A pergunta não se repete** por 24 horas; o que chega nesse meio-tempo se soma ao que espera, até 10 mensagens. Evita o pingue-pongue com resposta automática.

**Diferenças do plano.**

- A prova de ponta a ponta está em `server/messenger-order.e2e.test.ts`, e não num arquivo novo.
- A leitura do dono nas linhas de contato do bot pessoal (U1) já tinha vindo da 96.

**Limites.**

- **A sessão não é por assunto.** A conversa do contato é uma só: o histórico dela pode ter o que se falou de outro assunto, mesmo com a nota restrita ao escolhido.
- **O retorno é uma linha na conversa de quem pediu.** Não abre turno nem sai pelo canal preferido da pessoa.
- **Só atende o bot cujo motor roda um turno sem shell nem nada seu.** Nos demais, o contato continua recusado.
- **O assunto fecha só aos 7 dias sem o bot falar.** O resto do fechamento é o P8b.
- **Sem prova no servidor:** a 21ª resposta (provada na unidade), o fechado que volta a ser desconhecido e quem se vincula no meio.

## P8b — Fechar o assunto (2026-12-29)

**Feito.** O assunto fecha a pedido de quem mandou (`write_first` com `close`), quando o bot o conclui (`report` com `done`) e, como antes, aos 7 dias. Uma promessa (`report` com `owes`) o mantém aberto até o bot escrever ali de novo, desfazer a promessa ou o assunto ser fechado.

**Quem pode fechar.** Só quem teve o assunto aberto, num turno de ordem dele, com o mesmo bot; e o próprio bot, no turno de quem respondeu, com um trecho copiado exatamente do que a pessoa escreveu naquela mensagem. Provado retirando cada trava.

**O que se guarda da evidência: nada.** Ficam a hora e o motivo do fechamento (`done`, `asked`, `idle`). A frase vai a quem mandou, no retorno.

**Decisões de detalhe.**

- **A resposta do turno que concluiu ainda sai.** O portão de saída responde por 10 minutos depois do fechamento por conclusão; fechado a pedido de quem mandou, não.
- **Sem esquema novo:** `owes`, `why` e `closed_at` já existiam.

**Limites.**

- Fechar não tira da fila uma mensagem marcada para depois: ela ainda sai.
- A ação de fechar só aparece onde `write_first` aparece. Sem a permissão de escrever a contato, o assunto fecha aos 7 dias.
- A promessa não cumprida segura o assunto sem prazo; quem mandou pode fechá-lo.

## P10 — Apresentação e linha de saída (2026-12-29)

- `server/messengers/introduction.ts` põe em volta do texto, só no que vai a contato, a apresentação (na primeira mensagem) e a linha fixa de saída (na primeira e na primeira depois de 30 dias), sem migração: as datas saem de `starts`. `starts.ts` compara o texto igual e guarda no assunto só o texto do bot.
- O cartão do sim mostra a mensagem como ela sai, e o sim manda exatamente o que foi mostrado (`sends`).
- Bot pessoal é o DmzBot da própria pessoa (`defaultBot.person`). A preferência é `profile.introduction`; o primeiro envio por ordem, sem preferência, pede ao bot que pergunte, uma vez.
- O nome da organização é o nome do servidor (`computerName`), o mesmo que o Studio mostra.
- Ordem por telefone: o cartão acha quem é pelo telefone que o servidor já guarda, sem perguntar ao serviço antes do sim. Contato sem telefone guardado (o serviço o esconde) recebe a apresentação e a linha de novo; o cartão mostra o que sai.
- Modelo aprovado do WhatsApp oficial (95 P9, juntado aqui) sai como o serviço o aprovou: sem apresentação nem linha de saída em volta, e sem a pergunta de como se apresentar. A primeira mensagem por modelo já exige que ele diga como parar; a repetição da linha depois de 30 dias não vale para modelo.
- Caso de borda: telefone que acaba sendo de usuário: o cartão mostra a apresentação e a linha, e o que vai ao usuário é só o texto.

## P14 — Telegram (exec-d, branch `dev/2026-12-27-97-p14-telegram`, 88805ddff2)

403 ou "chat not found" numa conversa de pessoa marca fora de alcance na sessão do canal, e nada mais é pedido ao Telegram para ela até ela escrever; falha de leitura segura a saída. 429 num início vira espera "paced" e não segura resposta. "Quem nunca escreveu" já era recusado no núcleo (`starts.ts`, `never-wrote`), provado por retirada. Falso: `stranger`, `blocks`, `writes`. A recusa de exemplo do teste de contrato passou a recusar só a mensagem.

Pendente, fora do P14: bloquear o bot valer como pedido de parar (spec, seção 6) não existe; o Chefe foi avisado.

## P13 — Operador e quem pediu para parar (exec-c, c23c1727bc)

Resposta só por 24 h depois que a pessoa volta a escrever (sessão aberta ou fechada), conferida de novo na saída da fila; bloqueio do admin corta tudo; escrever com sessão fechada a quem nunca pediu é início por ordem do operador (regra, limite, `starts`); linha assumida segura o início do bot também sem sessão aberta.

## P10 × P13 — o que o operador escreve primeiro (exec-97a)

Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): o texto escrito pelo operador sai sem a apresentação automática e com a linha de saída quando devida (U6); o primeiro início do bot a esse contato leva a apresentação mesmo que o operador já tenha aberto a conversa. Sem coluna nova: início do operador é `way = 'order'` sem assunto (`matter` nulo), e todo início do bot por ordem tem assunto. Assunto apagado junto da conversa faz o bot se apresentar de novo, que é o lado seguro.

## P10 — entrada: D4 a D8 (exec-97a, 31/12)

Do usuário, em 31/12: "Todas recomendações" (vale a recomendação do preparo).

- D4: modelo aprovado sem a palavra de saída não vai a quem está de fora e nunca recebeu um início (`neverStarted`), conferido no cartão, antes do sim, e de novo na saída.
- D5: no canal pessoal, a apresentação e a pergunta "como se apresentar" são as do dono do canal, seja qual for o bot.
- D6: frases fixas como estão. D7 e D8: aceitos; D7 está emendado na spec.

## P14b — Bloquear o bot no Telegram vale como “parar” (2026-12-31)

**Feito.** O conector do Telegram avisa o núcleo (`Incoming` `blocked`) quando a pessoa bloqueia o bot na conversa direta; a conversa fica fora de alcance até ela escrever; a entrada grava o pedido de parar pelo relógio do servidor e encerra o que está aberto com ela. Não sai aviso e não se cria conversa de quem nunca escreveu. Com bloqueio de administrador, nada é encerrado.

**Alcance (J27, decisão do Chefe por delegação de 31/12, confirmada em 31/12: “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”).** O pedido vale para todos os bots da empresa no Telegram, como “parar”. Desbloquear e escrever volta a ser respondido; iniciar só depois de “voltar”.

**Provado retirando:** o aviso no conector, a marca de fora de alcance, o tratamento na entrada, a trava do bloqueio de administrador e a de não criar conversa.

**Conserto da revisão (B1).** Um “voltar” enviado antes do bloqueio e tratado depois levantava o pedido de parar; agora é consumido sem levantar nem avisar. **Decisão do Chefe por delegação de 31/12:** mensagem comum recebida antes do pedido e ainda na fila não vira turno. As duas com teste vermelho sem o conserto.

## P15 — WhatsApp por QR Code (2026-12-31)

**Feito.** A ligação responde quem tem um telefone (`find`): devolve o identificador oculto e a conversa, "ninguém", ou erro quando o WhatsApp não diz. Cada consulta conta um contato novo do dia **antes** de ser feita; o início que vem dela não conta outra vez; no limite do dia ou com a conta limitada, nada é perguntado. O telefone fica só na memória da consulta.

**Provas por retirada.** Perguntar pelo caminho da biblioteca (`getLIDForPN`) grava o telefone na sessão e derruba o teste. Sem contar a consulta em `seek`, caem o teste do limite em `find` e o do ritmo. Consultar o serviço antes do "sim" (em `messenger-order.ts`) derruba 8 testes da ordem. Todas restauradas.

**Decisão.** J28 (executora, por delegação): consultar um número gasta um contato novo do dia, antes de qualquer envio. Segue valendo como está, pendente de confirmação do usuário.

**Limites.**

- Provado só contra o WhatsApp falso. Que um número sem conta volte sem identificador é comportamento do serviço real, a conferir na prova do P16.
- Consulta sem resposta ou com erro também conta.
- A conexão por QR Code ainda não está no registro dos canais (94 e 95): ninguém a alcança pelo produto.


## P11 — Recado ao bot pessoal (2026-12-31, parcial)

**Feito.** No canal de alguém, o desconhecido não é recusado: o servidor guarda o recado, selado, dentro dos limites (3 mensagens e 1.000 caracteres por dia; 20 desconhecidos por dia; do excesso só a contagem; arquivo só tipo e nome; 30 dias, U5) e responde o texto fixo uma vez por dia. O dono é avisado por contagem na caixa pessoal (um por hora, fora do silêncio; um por dia com três dias sem resposta). Sem turno, sem linha de trabalho. `messengers.db` 14, só tabelas novas, sobre o 13 da 96 (2384a17be1). Apagar o contato apaga o recado.

**Decisões do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): o registro é o aviso na caixa pessoal, e ele é só texto do servidor, sem nada do desconhecido (seção 7 emendada); esquema 14; textos do aviso com o ajuste dele; `messenger` listada também no turno do dono de bot pessoal com canal pessoal (ainda não feito).

**Também:** edição e mensagem transferida que ficaram na fila antes do pedido de parar não chegam a bot.

**Achado para o relatório:** a linha da caixa pessoal (`kind: "text"` com `inbox`) entra no contexto do modelo; `isContextMessage` não olha `inbox`. Não mexido aqui.

**Falta:** ações da ferramenta `messenger` (ler, cercado e marcado como leitura de fora; ignorar, bloquear, frequência, desligar), depois da ponta final da 89; responder abre a linha com o recado; transcrição da nota de voz; o aviso de um canal removido não se encerra sozinho.

### P11, ações da ferramenta (sobre a ponta final da 89)

- `messenger` ganha left_read, left_ignore, left_block, left_settings; DMZ_MESSENGER passa a "1", "left" ou "both".
- Listada só na conversa principal do dono com um bot ligado a canal dele; a rota confere de novo a cada chamada e só aceita turno pedido pela própria pessoa (nem automação, nem despertar do servidor).
- A leitura vem cercada, uma linha JSON por recado, e marca a conversa como tendo lido conteúdo de fora.
- Na mesma geração que leu, ignorar, bloquear e mudar a frequência são recusados: o pedido pode ser do desconhecido. O sim para escrever ou agir depois de ler é o da marca de conteúdo de fora que já existe.
- Passagem de outro bot (`passed` na origem) não pede recado.
- Revisão exec-rev2 do parcial: C1 (dois testes), C2 (o código já levava `left_ignored`; faltava o teste), C3 (a varredura apaga o que um canal removido guardava e encerra o aviso; a expiração de 30 dias roda em toda varredura).
- Limite: onde o serviço dá um id que muda por dia, "ignorar" vale para aquele id até o serviço dizer o estável (`who.join`).

## P10 — conserto da revisão (B1) e modelo aprovado (2026-12-31)

**B1.** A apresentação, a linha de saída e a D4 passam a contar só o que saiu (`sent` ou referência do serviço). `starts.left_as` (`free`, `template`, `none`; `messengers.db` 14, coluna da exec-97c em 58825f5904) guarda o que falhou sem sair, para não voltar a contar quando a fila esquece a linha. Linha antiga (NULL) conta como antes; aviso a usuário nasce `none`. Empilhado sobre 58825f5904, que traz o P11 parcial e o grupo A da 96.

**Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): modelo aprovado não conta como apresentação; a primeira mensagem de texto livre leva quem escreve e a linha de saída.

**Limite.** Envio de resultado incerto (`in-doubt`) conta como não saído para a apresentação: ela pode se repetir.

## P9 — O próprio bot (exec-97a, 31/12)

**Achado 1, confirmado.** O turno que o servidor acorda saía como resposta (`purpose: "reply"`, `answering` nulo), sem regra de início. Agora, quando ninguém daquele lado escreveu para aquele turno: a usuário vira aviso (`tellUser`, canal preferido, silêncio respeitado); a contato vira início `own` (`messenger-own-start.ts`), só de demanda daquela linha em que o próximo passo é do bot; em grupo, nada sai. Turno acordado que falha ou é parado não diz nada lá. Quem escreveu durante o turno segue respondido.

**Fora da regra.** A demanda fica aguardando autorização, sem cartão, com quem responde pelo bot quando ela não tem pessoa; sem ninguém, para (`stalled`, motivo de acesso).

**Decisões.** D1(a) e D2(a) pela resposta "Todas recomendações" (31/12). D2: só funciona com a linha única ligada; com ela desligada nada acorda o bot e nada muda. J17 desfeita e J22 mantida pelo Chefe, por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"). Grupo cala: decisão do Chefe pela mesma delegação; a 96 B2 abre a passagem em `messenger-reply.ts` (`started`).

**Limites.** O início do bot não tem assunto (`starts.matter` é de `matters`): a insistência conta junto todos os inícios sem assunto do contato. Depois de reiniciar, resposta acordada a usuário que não tinha saído não é avisada de novo (fica na web). Nota de voz de turno acordado não sai.

## P15 — WhatsApp por QR Code (2026-12-31)

**Feito.** A ligação responde quem tem um telefone (`find`): devolve o identificador oculto e a conversa, "ninguém", ou erro quando o WhatsApp não diz. Cada consulta conta um contato novo do dia **antes** de ser feita; o início que vem dela não conta outra vez; no limite do dia ou com a conta limitada, nada é perguntado. O telefone fica só na memória da consulta.

**Provas por retirada.** Perguntar pelo caminho da biblioteca (`getLIDForPN`) grava o telefone na sessão e derruba o teste. Sem contar a consulta em `seek`, caem o teste do limite em `find` e o do ritmo. Consultar o serviço antes do "sim" (em `messenger-order.ts`) derruba 8 testes da ordem. Todas restauradas.

**Decisão.** J28 (executora, por delegação): consultar um número gasta um contato novo do dia, antes de qualquer envio. Segue valendo como está, pendente de confirmação do usuário.

**Limites.**

- Provado só contra o WhatsApp falso. Que um número sem conta volte sem identificador é comportamento do serviço real, a conferir na prova do P16.
- Consulta sem resposta ou com erro também conta.
- A conexão por QR Code ainda não está no registro dos canais (94 e 95): ninguém a alcança pelo produto.
- D1 (exec-rev2): o bloqueio pela ferramenta passa a ser o da tela (`contacts.block`): auditoria e fim do que está aberto.
- Decisões do Chefe (delegação de 31/12): (a) a leitura vale na conversa direta do dono com o bot, também por mensageiro vinculado, nunca em grupo ou sala; (b) ignorar, bloquear e ajustar depois de ler pedem o sim pelo caminho que já existe (`held-actions.ts`; `left_read` isento), e a trava própria "na mesma volta" saiu; (c) a porta compara a pessoa do turno, não a da conversa principal: fica.


## P15, conserto da revisão — o crédito da consulta vale 24 h (2026-12-31)

- Achado da revisão: o início adiado (ordem com `at`, até 30 dias) saía como conhecido, fora do limite de contatos novos do número. Sonda com limite 3: 6 em 24 h.
- **Decisão** (ordem do Chefe, dentro do J28): "o crédito vale 24 h". Depois disso o envio conta como novo. A marca do crédito é separada de `begun`, para não reabrir quem já recebeu.
- Provado por teste (limite 3, três consultados, cinco dias depois: saem 3) e retirando o prazo (o teste cai).
- Releitura da revisão: a vaga do início pago passa a contar da hora do envio (na virada saíam 6 em 2 h com limite 3); caderno sem a marca é lido com ela vazia. Um teste para cada.

**Conserto da revisão do P9 (exec-rev3).** Em turno acordado só conta como escrita para ele a mensagem chegada depois de o run começar; a anterior, mesmo sem resposta (turno mudo, falho ou parado), não vira resposta.

## Grupo E — telas (2026-12-31)

- **Decisão** (Chefe por delegação): "(a)": campo `left: "free" | "template" | null` em `MessengerStartView` e `start-list.ts`, só quando `state` é `sent`; nulo, a tela diz só "Saiu". Depois do conserto do P10 na branch; só para quem já vê a lista, sem texto nem telefone a mais.
- Protótipo das duas telas antes do código (`starts-preview.html`), à espera da leitura do Chefe.


## P12a — Automação a gente de fora, campo de evento (2026-12-30, **parcial**)

- **Decisão do Chefe, por delegação, revisável:** a prova da fonte é o campo de evento (P12a) e depois o app conectado (P12b). O gate relatar ao servidor e o servidor chamar a ferramenta-fonte não entram: são mudança de arquitetura e do “naquele turno” da spec.
- **Limitação:** rotina que lê de servidor MCP próprio não escreve a contato novo; a saída é um canal de entrada com poll.
- **Respondida (D9, 31/12):** a limitação é aceita (a saída é canal de entrada que consulta o sistema). Citação literal do usuário: “Todas recomendações”.

**O que o P12a entrega:** o campo `writeOutside` no mandato, dado e ampliado só na tela (`server/host/mandate.ts`); a prova da fonte (`server/host/messenger-source.ts`), ainda sem quem a chame; a marca `outside` em cada evento de fora do lote (no que já se grava, sem versão de banco; evento salvo antes não prova nada).

**PARCIAL, o que fica recusado nesta fatia:**

- Webhook simples e evento de app (a spec os cobre como “campo do evento”): o servidor não guarda o evento deles depois de montar o texto. Não cabe no P12b, que é outro mecanismo: pede passo próprio, **P12c**, guardando o evento pelo tempo do run.
- Ferramenta como fonte: P12b (app conectado). Servidor MCP próprio segue recusado.
- O início em si (ferramenta `write_first` para automação, limite do dia, texto não confirmado, repasse, aviso ao responsável): espera o P10, que mexe em `starts.ts` e `messenger-host.ts`.
- A seção no `MandateDialog`: depois, com protótipo se for D3. Até lá só a API da web a grava.


**Para a tela (2026-12-31):** o `GET` do mandato traz `able.writeOutside`, verdadeiro só em canal de entrada (a barreira continua em `check`); o teto de pessoas novas por dia é `WRITE_OUTSIDE_PER_DAY_MAX`. O texto da recusa por tipo de automação mudou por **decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): diz em palavras comuns que só a automação que começa por mensagem recebida num canal pode.

**Provado retirando:** a recusa fora da tela, a fonte ferramenta (ao autorizar e ao provar), a automação sem canal de entrada, o `bots.trust`, a classe “Enviar e pagar”, o run da própria automação, a marca `outside` (na prova e no lote), o valor guardado e a preservação pelo cartão da conversa. Retirar a regra de `narrows` não derrubava nada, porque a recusa da tela vem antes; ganhou teste direto.

## P11, o resto: responder, nota de voz e o cartão (31/12)

**Responder.** Quem deixou recado no canal pessoal passa a ser achado pelo nome na ordem do dono (`messenger-recipient.ts`). A ordem é a de sempre: cartão, sim, apresentação, linha de parar, bloqueio, horário e ritmo; nada do caminho do início mudou. O recado abre a linha do contato e sai da lista só quando a mensagem da ordem sai (`outbox.onOutcome`, `sent`, caminho `order`); falhou ou espera, fica.

**Nota de voz.** A primeira de cada desconhecido no dia é baixada (só `voice`; outro arquivo não), transcrita pelo caminho do produto e apagada; fica só o texto, selado. Até 2 minutos e o tamanho que a conexão aceita.

**Cartão.** `left_block` e `left_ignore` segurados dizem o número, o nome como o desconhecido se apresentou (entre aspas e dito como de fora) e o telefone.

**Decisões por delegação (Chefe, 31/12, “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”):**

- O áudio não se guarda: transcreve e apaga, com sucesso ou falha, sem nova tentativa.
- Sem a permissão `media` numa ligação do canal pessoal, nada é baixado nem transcrito; o dono lê a frase “Deixou uma nota de voz; este canal não recebe arquivos.” na linha.
- Dois desconhecidos com o mesmo nome e sem telefone: o bot diz que há mais de um e não escolhe.
- O texto do cartão e das duas frases da nota de voz.

**Limite para o relatório:** responder é pelo nome; desconhecidos sem nome, ou dois com o mesmo nome num serviço sem telefone, não se respondem por ali.

## P12 — O início pela automação (2026-12-31)

- **Decisões do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”): a automação escreve só a telefone provado pela fonte, também a contato já conhecido; o limite da autorização conta pessoas distintas no dia, não mensagens. A spec foi emendada.
- Decisão de execução: sem `at` (a automação escreve quando roda) e sem `close`.

- **Decisão** (Chefe, relatada pela exec-97b): o limite do mandato conta pessoas distintas no dia; o rótulo da tela é "Pessoas por dia".
- Tela: a lista do que os bots começaram (botão "Começadas por bots", só para quem administra o canal) e, no `MandateDialog`, a autorização de escrever primeiro, só onde o servidor responde `able.writeOutside`. Fonte só por campo do evento até o P12b.
- 31/12 (exec-97d), decisão do Chefe sobre o A1 da revisão das telas: na lista de inícios o nome de quem pediu só vai a quem passa em seesPerson (personByKey); senão a resposta leva by: null e a tela diz "A pedido de uma pessoa". Vermelho visto na rota e na tela antes do conserto.
- 31/12 (exec-97d), autorização de escrever primeiro: o campo diz de que é, o motivo tem caixa de três linhas com o limite do esquema à vista; roteiro de navegador autoriza um canal de entrada de verdade. E2e que tinham falhado sem DMZ_BROWSER_SANDBOX=0: 20 passam com a variável; bot-tools-ui:167 e control-dmz-ui:224 falham igual na base b55a5623a2.
- 31/12 (exec-97d), faltas F2, F6, F4 e F5: quem pede para parar tem os assuntos abertos encerrados (`stopped`), quem pediu o texto é avisado, o que estava marcado para depois não sai (motivo `closed`), e o pedido e a volta ficam na auditoria só com o canal e o id interno do contato. Celular brasileiro com e sem o nono dígito é o mesmo para o "parar"; sem migração.
- **Decisão** por delegação de 31/12 (Chefe): assunto com mensagem marcada para depois não fecha por inatividade; os 7 dias contam a partir do envio da última agendada.
- **Decisão** por delegação de 31/12 (Chefe): assunto de automação ou do próprio bot encerrado pelo "parar" não gera linha; a auditoria registra. Avisar o responsável pela automação fica como possível melhoria no relatório final.

**Recusa de `check_back`/`wait_until` em conversa de contato (releitura do P9).** A barreira é uma só, a marca de contato (`isContactThread`): dela saem `outsideDriven` e `!personStarted`.

**Repasse sem teto (revisão do P9, item b; exec-97a).** Uma mensagem de contato com 5 repasses em cadeia mandava 7 mensagens para fora, com a linha única ligada e desligada, sem regra, limite nem horário. **Decisão** (Chefe, delegação de 31/12, "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): até 2 falas-resposta por mensagem do contato e só por 24 h; daí em diante é início (linha ligada: regra de início; desligada: só na web); sem como contar ou ler a idade, é início. Contado pelas linhas da conversa, sem esquema. Registrado na spec (Emendas de 31/12).

**Idade dos outros caminhos (item c).** Retomada por login: a mesma chave, só até 24 h e sem escrita nova (`sign-in-resume.test`). Falta de memória: uma vez, 30 s, sem escrita nova (`team-notices-retry.test`). Limite do provedor: o reenvio não pega o turno do próprio contato (`peer-limit-resend.test`). Todos passam pela mesma conta de falas e de idade.


## 31/12, F1: cada turno do contato lê e age só sobre o assunto dele (exec-97c)

- **Causa** (preparo D3, limite anotado no P8): a conversa do contato é uma só, e o motor mantinha o processo dela entre os turnos. O que se falou do assunto de uma pessoa chegava ao turno do assunto de outra sem aparecer no pedido.
- **Feito** (desenho aprovado pelo Chefe): a chave de cada mensagem do contato fica no registro selado do assunto, sem coluna; o turno preso a assunto recebe só as linhas do assunto da mensagem que responde (`messenger-matter-context.ts`); quando o assunto muda, a sessão do motor não é retomada; linha sem assunto, resumo e digest ficam de fora; o relato e o "fora do assunto" valem pelo assunto da mensagem do turno.
- **Retiradas:** o filtro, o fim da sessão e o assunto da mensagem, cada uma derruba o e2e de duas pessoas. O `followUp: "queue"` que se acrescentou não derrubava nada (a conversa do contato já é lida por mais de um e põe na fila): retirado.
- **Não verificado:** ao passar a conversa a outro bot, a nota de abertura vem da linha anterior; não há filtro por assunto nela.

## 31/12, anotados da revisão do P11 (exec-97c)

- O áudio convertido fica sob a pasta que a partida apaga, também o que o transcritor converte.
- **Decisão do Chefe:** na hora de baixar não há um "bot que vai ler"; baixa-se se alguma ligação do canal tem `media`, a transcrição fica à parte (`files[].said`, selada) e só vai a bot cuja ligação tem `media`, no `left_read` e na linha que a ordem abre.
- Segunda nota do dia (por pessoa que deixou o recado) e nota de mais de 2 minutos dizem o motivo próprio; textos aprovados pelo Chefe.
- `handed-work-restart`: `passed: true` restringe (o trabalho passado não lê os recados) e é certo seguir depois de reiniciar; só o esperado do teste mudou.

## P12 início, conserto da revisão: o país nunca é adivinhado (2026-12-31)

- Achado B1 (exec-rev2): evento com `27999990001` (sem +55) recusava `+5527999990001` e provava `+27999990001`, outro país.
- **Decisão** (Chefe por delegação): valor com `+` vale como veio; sem `+` só vale se a autorização declarar `writeOutside.defaultCountry`, e o número completo lido com ele é o provado; sem país declarado, recusa com motivo próprio (`no-country`; no registro, `no-country-code`). Pôr ou trocar o país é ampliação (só na tela); tirar é estreitar. O código tem de existir (`shared/calling-codes.ts`).
- Vale para número JSON: nunca traz `+`; o país declarado vai na frente mesmo que o número já comece por esses dígitos.
- A regra mora em `fullNumber` (`server/host/messenger-source.ts`) e vale para as três fontes (evento de canal, app conectado, webhook e evento de app).
- O número lido passa pelo limite do E.164 (15 dígitos no total); acima, recusa `invalid-number`.
- **Limite conhecido (relatório final):** sistema que entrega o número completo sem `+` (ex.: `5527999990001`) não escreve; a saída futura é uma declaração própria (“os números já vêm com o código do país”), fora desta frente. A ajuda do campo diz isso a quem autoriza.
- C1: o e2e manda a segunda mensagem à mesma pessoa e, com limite 2, ainda escreve a outra.
- Tela (rótulo, ajuda do campo): exec-97d.

## P12c — Telefone vindo de webhook simples ou de evento de app (2026-12-31)

- **Decisão por delegação de 31/12** (Chefe, sobre D10(a)): o campo é um caminho de chaves por ponto (ex.: `data.customer.phone`), sem lista nem curinga, até 5 níveis, e o valor nele tem de ser só o telefone. Rodada manual e teste do gatilho não escrevem a telefone de evento; conversa continuada por uma pessoa segue a regra da ordem; valem os limites da automação de canal de entrada.
- **O que se guarda** (`server/routine-sources.ts`): só o valor no caminho declarado, só enquanto o run está aberto (na fila, rodando ou esperando), em `routines.json` à parte do run, que os clientes leem. Sobrevive a reinício com o run na fila. Sem caminho declarado na hora da chegada, nada se guarda. Sem versão de banco.
- **Quem chama** (`server/host/automation-run.ts`): a mesma prova do run de canal (`ownRunOf`); o P12b usa o mesmo fornecedor, também para rotina agendada, e o tipo é recusado pelo mandato.
- **Limite:** evento que chegou antes de a automação ser autorizada não prova nada.

## P12b — Telefone vindo de um app conectado (2026-12-31)

- D11(a), J26: a fonte `{kind:"tool", server:"composio", tool}` passa a provar; a resposta da ferramenta é vista na rota dos apps conectados, guardada só em memória enquanto o run está aberto e só os valores que são telefone (`server/host/messenger-source-tool.ts`). Vale em rotina (também a de hora marcada), webhook, evento de app e canal de entrada. Servidor MCP próprio segue recusado.
- **Barreira:** depois que o run chamou, no app da fonte, qualquer ferramenta que não seja de consulta (`isLookupTool`: marca `readOnlyHint` sem `destructiveHint`; sem a marca, só nome de leitura sem verbo de escrita em posição nenhuma e sem `createHint`/`updateHint`; `COMPOSIO_PROXY_EXECUTE`, workbench e bash remoto valem para qualquer app), a fonte não prova mais número no run (motivo `app-changed`); o lido antes continua valendo. Só a ferramenta chamada prova, e `data.results` só é lido do multi-execute (revisão B1).
- O catálogo vem de `GET /api/v3.1/tools?toolkit_slug=` (forma conferida pelo ctx7), com a chave que o servidor já tem, cache de 5 min; fora do ar, a falha é guardada por 30 s e vale só o nome. **Não provado contra o Composio real.**
- **Revisão B2** (exec-rev2): ferramenta que grava com nome que começa por leitura (`GOOGLESHEETS_FIND_REPLACE`, `*_GET_OR_CREATE_*`) contava como consulta. **Decisão** (Chefe, 31/12): "Fail-closed: na dúvida, não é consulta."
- Mesma regra de país (`fullNumber`).
- `able.writeOutside` passa a ser a lista de fontes aceitas (`"event"`, `"tool"`); a tela só oferece o campo do evento e deixa fonte por app e país como estavam (a opção na tela é da exec-97d).
- **Limites conhecidos:** gravar por outro app que alcança o mesmo dado (Drive sobre a planilha) não suja a fonte; gravar numa execução e ler na seguinte não é barrado; ferramenta de leitura sem a marca do fornecedor e sem nome de leitura não pode ser fonte; um bot a quem o run delega grava na fonte sem ser visto; a spec diz "naquele turno" e vale o run inteiro; `alive` sempre `true` não muda teste (o esquecimento é só memória); fonte de texto livre prova qualquer telefone que esteja lá; o número gravado por caminho que não é app conectado não é visto; reinício do servidor esquece o que o run leu. Ferramenta que o catálogo marca como leitura mas o nome não diz ainda precisa de classe ou reclassificação no mandato para a chamada rodar.

## Tela do P12 e lista de ferramentas (exec-97d, 31/12, decisões do Chefe por delegação de 31/12)

- A ferramenta da fonte se escolhe numa lista, não em texto livre: "(b), lista agora. O critério do usuário é a qualidade da entrega, não a facilidade: ninguém que autoriza uma automação sabe um slug como GOOGLESHEETS_BATCH_GET."
- A lista sai do servidor, "(a). O GET do mandato traz able.sourceTools [{app, tools:[{slug,name}]}], montado no servidor só com o que o(s) bot(s) DESTA automação pode(m) chamar numa execução dela, e só para quem responde por ela e pode autorizar", e o salvar recusa slug fora dela. Substituído no mesmo dia, depois da revisão do P12b: "a FONTE só pode ser ferramenta marcada só-leitura no catálogo"; sem nenhuma, a tela diz "Nenhum app conectado a este bot tem uma ferramenta de consulta."
- Textos aprovados pelo Chefe: ferramenta que sumiu, busca sem resultado, ajuda do seletor e "Conecte um app a este bot para usar esta opção." (com "app", como a tela de apps).
- A caixa da declaração (98, grupo D) vai à parte, sobre o SHA da exec-85a.
- Anotado pela exec-rev nas faltas do "parar", sem conserto: bloqueio já guardado com 12 algarismos não é mais achado pelo telefone, só pelo id (sem produção, não há dado antigo).
- Leitura das capturas (Chefe, 31/12): digitar na busca desfaz a escolha; o campo mostra "nome · aplicativo"; rotina diz de onde vem o número; "Nenhum aplicativo conectado a este bot tem uma ferramenta de consulta." (substitui a frase com "app" acima); falha de leitura com "Tentar de novo". Aceito: aplicativo recém-conectado pode levar até 1 min para aparecer.

## F3 e F7 — decisões aprovadas sem código (exec-97a, 31/12)

**F3 (§6, restaurar cópia).** Enquanto a marca de cópia restaurada existir, o cartão do sim de uma ordem traz a frase `server.messengers.start.afterRestore`, e o atalho do assunto já aberto não vale: a ordem mostra o cartão. **Decisão** (Chefe, por delegação de 31/12), pela recomendação da executora, sobre o atalho.

**F7 (D16(a)).** Entre o sim e o resultado fica um registro em `messenger-orders-pending.json` (diretório de dados), só com ids: pedido, conversa do bot, bot, pessoa e, havendo, conversa e contato. Na subida, quem pediu é avisado e nada é reenviado; o registro sai ao avisar, e na exclusão do contato e do bot. Quem não edita nem opera o bot recebe a versão sem "confira na conversa". **Decisão** (Chefe, por delegação de 31/12): texto aprovado em pt e en.

**Limite.** A queda depois de a mensagem entrar na fila e antes de o registro sair dá o aviso de "não consigo confirmar" para uma mensagem que sai.

## Fonte sumida na tela: o que só estreita salva (exec-97d, 31/12)

- Decisão do Chefe (por delegação de 31/12): "com a lista fora do ar, o aplicativo desconectado ou a ferramenta fora da lista, salvar pela tela passa a aceitar a MESMA fonte já gravada quando o resto só estreita (use `writesNoMore`, a regra que a conversa já usa); ampliar ou trocar de fonte continua recusado." Substitui "salvar recusa slug fora dela" para esse caso. `writesNoMore` passou a `shared/mandate.ts`, usada pelo servidor e pela janela.
- A frase da falha de leitura perde o "Tente de novo.": o botão fica ao lado.

## 31/12, F8: a resposta do contato chega pelo canal preferido (exec-97c)

- **Decisão do usuário** (D17(a), respostas de 31/12, "Todas recomendações"): levar pelo canal preferido de quem pediu, além da linha na conversa.
- O relato do assunto passa por `tellUser` (`host/messenger-host.ts`): mesmas regras do aviso ao usuário (vínculo, `start-user` na ligação, regra de início por ordem, silêncio, só conversa direta). Sem isso, fica na web, com o motivo dito uma vez. Nenhum texto novo.
- A origem é `order` de quem tem o assunto (só ordem abre assunto). O envio vai a essa pessoa também quando ela pediu fora da conversa principal; a resposta dela pelo mensageiro cai na conversa principal.
- Teste: `messenger-order.e2e` (vermelho antes: o relato ficava só na web).

## 31/12, F1: conserto da revisão, assuntos diferentes não dividem turno (exec-97c)

- **Achado 1 (bloqueia).** Mensagem de contato não tem remetente, então duas à espera, de assuntos diferentes, saíam juntas num turno e o relato de uma ia a quem pediu a outra. A fila agora separa pelo assunto do recado (`apart`, injetado no `steer-queue`; `messenger-host.apart`). Nos contatos sem assunto a rajada segue junta.
- **Achado 2.** Um lote do intake com duas citações ia inteiro ao assunto da primeira. `matter.parts` corta o lote onde a citação muda de assunto; recado sem citação segue o anterior, os do começo vão com o primeiro citado, e as edições vão só na primeira parte. Mensagens retidas somadas a uma citação nova ficam como estavam: ali o contato escolheu.
- **Limite.** A rajada sem álbum nem atraso já é entregue uma mensagem por vez; o corte vale para álbum e para o que chegou com o servidor fora.
- Vermelho visto antes em cada um; cada barreira retirada derruba o teste (o e2e de dois assuntos).

## Nome "dito por quem pediu" (§3, passo 5; exec-97a, 31/12)

A marca `said` já era gravada. Agora a lista de contatos a mostra (`nameSaid`, só a quem já lê o contato): "Nome informado por quem pediu a mensagem". Mensagem do serviço sem nome não apaga mais o nome dito; nome vindo do serviço, na mensagem ou na troca de id, tira a marca. Provado por teste e por retirada do conserto.

**A juntar com a 98.** O cadastro por quem administra o canal grava o nome pela mesma função (`reached`), com a marca: na junção, a linha valeria também para ele, a quem ninguém pediu mensagem.

## Turno acordado volta a falar onde a pessoa escreveu (P6 e P9; exec-97a, 31/12)

O P9 mandou o turno acordado a usuário sempre pelo aviso, e quem não escolheu canal deixou de receber pelo mensageiro (vermelho de `server/demands-follow-up.e2e.test.ts`; passa em 5b8f738036, cai em d306dd6da2). Isso desfazia o limite que o P6 manteve. **Decisão** (Chefe, por delegação de 31/12; alternativa A): canal escolhido vale; sem escolha, sai na conversa por onde escreveu; senão web. A escolha mora em `messenger-notify.ts`. A mensagem vai marcada `unprompted`: a saída confere o acesso ao bot, e a espera do silêncio não segura a resposta a mensagem nova. Barreiras provadas por retirada.

**Limite.** A nota de voz do turno acordado não sai, como antes. Texto em branco com arquivo não é enviado por este caminho.

## 31/12, aviso de edição e apagamento entre assuntos (exec-97c)

- **Anotado da releitura do F1.** O aviso de recado mudado ou apagado (`noteChanges`) é uma linha sem assunto. **Não chega ao motor de assunto nenhum:** é linha de atividade, e o que vai ao motor é só texto, widget, app, resumo do dia, compactação e resultado repassado (`isContextMessage`, `delta-context.ts`). Nada mudado no produto.
- Guarda em `messenger-order.e2e`: recado do assunto B editado e apagado sob um turno de A; o turno de A na sessão mantida e o de uma sessão nova não trazem a palavra, o recado de B nem os avisos. Com o aviso gravado como texto, o teste cai (a palavra chega ao turno de A).
- Quem passar a levar o aviso ao motor precisa antes dar a ele o assunto do recado mudado.

## P16 — Ponta a ponta e fechamento (exec-97b, 31/12 e 01/01)

- `server/messenger-starts.e2e.test.ts`: os três exemplos juntos (ordem, automação, próprio bot), o “parar” por automação e por promessa do bot, em outro canal e depois de reiniciar, o servidor morto em cinco pontos do envio, e a varredura de telefone, nome e texto em bancos, log, auditoria e cópia. O resto da matriz do “parar” aponta, no cabeçalho do arquivo, o teste que já cobre. Só no canal simulado.
- **Achado:** a promessa do bot a quem pediu para parar era cancelada calada. **Decisão por delegação de 31/12:** fica parada no quadro, com o motivo `asked-to-stop`; quem pediu aparece só a quem opera o bot.

### Revisão do F11: a demanda parada voltava a ativa (exec-rev, 01/01)

- **Achado que bloqueava:** a demanda `asked-to-stop` subia ao bot de recursos e, encerrada a filha, voltava a ser do bot.
- **Decisão do Chefe por delegação:** a subida fica, uma vez; o pedido diz que ninguém escreva à pessoa; a original nunca volta a ativa: filha concluída a encerra com o resultado, filha falha ou cancelada a deixa parada. Falha ao marcar não deixa o fim da sessão cancelar nada.
- Filha já aberta por outro motivo, só daquele pai, passa a dizer o motivo novo.
- Provas: `demands/escalate.test.ts`, `demands/lifecycle.test.ts` e, num servidor inteiro com bot de recursos, o caso do visitante em `messenger-starts.e2e.test.ts`.

## 01/01, citação entre assuntos (exec-97c)

Decisão (por delegação, 01/01): "citar uma mensagem leva o turno ao assunto dela; se o assunto acabou ou não se sabe, o trecho não entra e o bot só é avisado de que houve uma citação. O trecho citado é sempre só o que a pessoa vê no mensageiro, nunca o texto interno do turno nem a nota de quem pediu."

- **Provado antes.** A citação levava o assunto B ao turno de A, com o texto inteiro do turno de B (a nota de quem pediu junto).
- **Assunto da citada.** O que começou o assunto (a saída do início), a resposta do bot (a linha é guardada no assunto quando sai) e o recado da própria pessoa. Resposta que saiu com palavras fixas no lugar das do modelo não é de assunto nenhum.
- **Trecho.** Só entra quando é do assunto do turno; senão, a linha do servidor "They quoted an earlier message, which is not shown here." (texto aprovado pelo Chefe). O trecho de gente de fora é sempre só o que a pessoa vê, também na fila e no histórico (`replies.ts`). Grupo não usa `replyTo`.
- **`transfer` no turno preso a assunto.** Recusado no portão: só o que a ferramenta lista (`report`, `off_matter`).
- **Anterior à 97.** A moldura dentro da citação também está na `main` (mesmo contato; não cruza pessoas, mas leva texto interno à conversa). Entra na `main` com o gate.
- **Limite.** Linha respondida antes deste conserto não tem assunto guardado: citá-la dá só o aviso.
- **Anotados da revisão, consertados.** (1) A resposta é guardada no assunto do turno que a escreveu (`requestMessageId` da linha), não no da última fala; sem isso na linha, não é guardada e citá-la dá só o aviso. (2) Citar o que não é linha desta conversa, como a abertura, também dá o aviso, e o turno segue o assunto.

## 01/01, o que gente de fora escreve não se aprende (exec-97c)

Só teste (`messenger-order.e2e`): a fala do contato não chega ao pedido da revisão de skill, a skill nem à memória do bot; o controle é a mesma frase na conversa de quem pediu, capturada.

- **Revisão de skill:** a conversa do contato é linha de trabalho: conta com recuperação de falha de ferramenta e recebe só o procedimento. Sem esse corte, a frase aparece no pedido e o teste cai.
- **Memória: duas barreiras independentes**, `threadScoped` e `mayCapture` (que recusa linha de assunto). O teste só cai com as duas fora.
