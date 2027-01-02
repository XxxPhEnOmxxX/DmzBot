# Spec — Canais C2: Telegram (2026-12-27-94)

**Aprovada pelo Chefe em 2026-12-27, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md); U2, U3 e U4 respondidas pelo usuário em 2026-12-28.**

Mudança [2026-12-27-94](../../../changes/registro/2026-12-27-94.md). ADR: [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), sem mudança. Base: a [spec da 84](2026-12-27-nucleo-do-modulo-de-canais.md), cujo contrato esta conexão cumpre. Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I).

O contrato foi lido na `main` em `7f89d44860`. A exigência das marcas de nota de voz e de encaminhada na bateria dos drivers (commit `330bd32b5e`) ainda não estava nela, só na branch da 84. Esta spec já conta com essa exigência.

## Perguntas

### Já respondidas pelo grilling

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Long polling ou webhook? | `getUpdates`, sem endereço público. | Q32 |
| Por qual serviço? | Direto na Bot API, sem intermediário. | Q7 |
| O que entra e sai na primeira entrega? | Recebe texto, imagem, documento e áudio transcrito; envia texto, imagem, documento e voz. | Q13 |
| O que se responde por botão? | Sim, não e perguntas simples, uma por vez. Revisão de conteúdo vai por link à web. | Q12, I8 |
| Como a pessoa se vincula? | Pelo id oculto do Telegram, com convite por link ou código de 6 dígitos. | Q9, Q31 |
| Quem conecta, e onde? | Quem tem permissão, só na web. O administrador pode proibir canal pessoal ou deixar só o Telegram. | Q27, Q41, N3 |
| E os grupos? | Ler e responder em grupo é da [96](../../../changes/registro/2026-12-27-96.md). Aqui o grupo só aparece pendente. | Q18, Q19, Q35 |
| De quem é a tela? | O nó e o modal são da [87](../../../changes/registro/2026-12-27-87.md), na mesma fase. | I10 |

### De desenho, decididas pelo Chefe em 2026-12-27

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| T1 | O que fazer quando o bot do Telegram já é usado por outro sistema? | Recusar a conexão e explicar, sem retirar o webhook do outro. Retirá-lo pararia o outro sistema sem aviso. A saída é criar um bot só para o DmzBot. |
| T2 | O contrato pode ganhar três acréscimos pequenos? | Sim: endereço descoberto, recusa “em uso” e mensagem de tipo não aceito (seção 3). Sem eles não há link de convite, a causa da recusa fica errada, e quem manda uma figurinha fica sem resposta. |
| T3 | Texto comum (`sendMessage`) ou mensagem rica (`sendRichMessage`, de junho de 2026)? | Texto comum, com formatação por entidades. A mensagem rica mostraria tabelas de verdade, mas a documentação não diz o que um aplicativo antigo exibe, e a conversão da 84 já transforma tabela em lista ou planilha. Reavaliar depois da prova real. |
| T4 | O que fazer com vídeo, figurinha, localização, contato e enquete? | Vídeo entra como documento. O resto recebe um aviso fixo de que o bot não lê aquele tipo. |

### Do usuário

| Nº | Pergunta | Recomendação |
| --- | --- | --- |
| U1 | Usar uma biblioteca de Telegram? Seria dependência nova. | **Decidida pelo Chefe em 2026-12-27: não usar.** São cerca de dez métodos por HTTPS, o servidor já tem o cliente seguro para isso, e uma biblioteca teria o token nas mãos. Sem biblioteca, não há dependência nova a aprovar. |
| U2 | Fazer a prova final com um bot real? É uso de serviço real. | Sim, com um bot criado pelo usuário só para teste, no ambiente funcional, com o token digitado por ele na web. Nenhum teste automático usa esse bot. |
| U3 | Os termos do Telegram para desenvolvedores exigem que dado de usuário fique “sempre cifrado em repouso”, com a chave guardada à parte. O selo do módulo cobre o banco de canais; a conversa entregue ao bot é guardada como as conversas da web. Isso basta? | Conferir a proteção do disco do servidor antes de ligar canal com contato externo. Não verifiquei se o disco atual é cifrado. |
| U4 | O Telegram deixa encaminhar escondendo o autor. Uma nota de voz passada assim deve chegar sem marca e contar como fala da pessoa. A decisão de 2026-12-27 citava só “aplicativo modificado”. Ela continua valendo? | Sim: a pessoa escolheu mandar aquilo como seu, como quem cola um texto. A prova real (U2) confirma o comportamento, que a documentação não descreve. |

**Respostas do usuário, 2026-12-28, repassadas pelo Chefe.** A seis perguntas apresentadas juntas, ele respondeu: “Todas recomendações”. As três desta spec, como foram perguntadas:

- **U2.** “Prova final do Telegram com um bot real de teste, com o token digitado por você? Recomendo sim, no fim da 94.” Fica liberada para o fim; o token é digitado por ele, na hora combinada pelo Chefe.
- **U3.** “Conferir a cifra do disco antes de ligar canal com contato externo, pelos termos do Telegram? Recomendo sim.” Vira condição: antes de um canal real aceitar contato externo, confere-se a proteção do disco do servidor onde ele roda, e o resultado vai ao usuário.
- **U4.** “Nota de voz encaminhada sem autor conta como fala da pessoa? Recomendo manter.” Mantida.

A quarta que toca esta spec é a do convite: “Convite por link exige confirmação na web? […] Recomendo sim.” Está na seção 6.

## Objetivo e experiência

**Problema.** O módulo de canais existe, mas só com o canal simulado. Ninguém fala com um bot fora da web.

**Resultado.** Quem tem permissão cola na web o token de um bot do Telegram, e as pessoas passam a conversar com os bots ligados a ele. O Telegram vem antes do WhatsApp porque prova o módulo sem risco de banimento.

**Três exemplos, de processos diferentes.**

- *Assistente pessoal.* Lia abre o link do convite, o Telegram mostra “Iniciar”, ela toca, confirma na web e fica vinculada. Manda uma nota de voz: “me lembra o que ficou da reunião”. O bot transcreve, trata como fala dela e responde em texto. A conversa está também na web.
- *Manutenção.* Um técnico vinculado manda três fotos da prensa num álbum, com a legenda “vazando óleo”. O bot recebe tudo num turno só e pergunta “Abro a ordem?”, com os botões Sim e Não. Ele toca Sim, os botões somem e o bot segue.
- *Recebimento de mercadoria.* Uma conferente encaminha o PDF de uma nota, de 3 MB, e pede para comparar com o pedido. O PDF entra como conteúdo de fora. Depois ela manda um vídeo de 45 MB: o Telegram não entrega a bots arquivo acima de 20 MB, e ela recebe o aviso de que o arquivo é grande demais.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta contra um Telegram falso, local, com motor falso.
2. A conexão passa na bateria comum dos drivers (`server/messengers/testing/contract.ts`) sem exceção para ela.
3. Fora de `server/messengers/drivers/` e do registro, nenhum arquivo do núcleo cita o Telegram.
4. O token não aparece em log, erro, resposta de rota, auditoria, arquivo em claro, backup em claro nem argumento de processo.
5. Com o servidor caindo entre receber e gravar, nenhuma mensagem se perde nem vira dois turnos.
6. Nenhum teste chama `api.telegram.org`.

## Escopo

**Entra:** a conexão do Telegram; os três acréscimos do contrato (T2); os textos do modal e dos avisos; o Telegram falso dos testes.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| ler e responder em grupo, modo de privacidade, grupo que vira supergrupo | [96](../../../changes/registro/2026-12-27-96.md) |
| bot que escreve primeiro e recado de desconhecido ao bot pessoal | [97](../../../changes/registro/2026-12-27-97.md) |
| nó, modal e conversa de teste | [87](../../../changes/registro/2026-12-27-87.md) |
| resposta aparecendo aos poucos, tópicos, Telegram Business, chamadas | depois, como decidiu o grilling |
| reagir, enquete, contato, mensagem rica, editar o que o bot enviou | mudança própria, se houver uso |
| servidor local da Bot API, que aceita arquivos maiores | não previsto |

**Travas.** A do plano da 84 (P16), sobre automação com mandato cujo texto muda pelo canal, está atendida: o P7-A entrou na `main` em `7f89d44860`. O Telegram só entra no registro de conexões depois das partes da 84 que ainda faltam: contato externo (P8), bloqueio (P10), transferência (P11), uma pergunta por vez (P12) e operador (P15).

## O que o Telegram oferece

Conferido em 2026-12-27 na documentação oficial, pelo ctx7 (`/websites/core_telegram_bots_api`) e nas páginas [Bot API](https://core.telegram.org/bots/api) (versão 10.5, de 2026-11-22), [Features](https://core.telegram.org/bots/features), [FAQ](https://core.telegram.org/bots/faq) e [termos para desenvolvedores](https://telegram.org/tos/bot-developers). As consultas não levaram dado do projeto.

| Assunto | O que a documentação diz |
| --- | --- |
| Receber | `getUpdates` e webhook se excluem. O Telegram guarda o que não foi lido por até 24 horas. `getUpdates` confirma tudo o que vem antes do `offset`. |
| Numeração | Depois de uma semana sem novidade, o número da próxima atualização é sorteado, não sequencial. |
| Token | Vai no endereço de toda chamada e de todo download. |
| Tamanho | Texto de 1 a 4096 caracteres e legenda até 1024, contados sem a formatação. Baixar: 20 MB. Enviar: 10 MB por foto, 50 MB nos demais. |
| Foto | Largura mais altura até 10000; proporção até 20. |
| Voz | `sendVoice` aceita Ogg/Opus, MP3 e M4A. A pessoa pode proibir voz na privacidade dela. |
| Taxa | Cerca de 1 mensagem por segundo por conversa, 20 por minuto em grupo e 30 por segundo no total. Acima disso vem erro 429, que pode trazer `retry_after`. |
| Primeiro contato | A pessoa abre a conversa. Exceção nova: o dono do bot pode convidar até 10 usuários por vez pelo próprio Telegram. |
| Link | `https://t.me/<bot>?start=<código>`, até 64 caracteres entre letras, números, `_` e `-`. Chega como `/start <código>`. |
| Botão | O dado de volta tem de 1 a 64 bytes. O aplicativo mostra carregamento até o bot chamar `answerCallbackQuery`. O dado pode não corresponder a nenhum botão da mensagem. |
| Encaminhada | Traz `forward_origin`. |
| Edição | Chega como `edited_message`, às vezes por mudança que o bot não usa. |
| Apagada | Só há aviso em conta Business. Em conversa comum, o bot não fica sabendo. |
| Reação | Só chega se o bot for administrador do chat e pedir `message_reaction`. |
| Lida | Marcar como lida só existe em conta Business. |
| Digitando | `sendChatAction`, por até 5 segundos. |
| Grupo | Por padrão, o bot só vê comandos, respostas a ele e mensagens de serviço. Sendo administrador, ou sem o modo de privacidade, vê tudo. |

Não achei na documentação: os códigos de erro de cada recusa (ela avisa que podem mudar), o que acontece com duas leituras simultâneas e o limite do texto de um botão. O falso dos testes assume um comportamento para cada um, e a prova real confere.

## Design

### 1. Peças

| Peça | Responde por |
| --- | --- |
| `drivers/telegram.ts` | a conexão: abrir, ler, enviar, fechar |
| `drivers/telegram-api.ts` | a chamada HTTPS, o prazo e o erro sem endereço |
| `drivers/telegram-text.ts` | de Markdown para texto com entidades, e de volta |
| `drivers/telegram-updates.ts` | o que o Telegram conta, nas palavras do contrato |
| `drivers/telegram-send.ts` | o que sai: método, ritmo, respostas e botões |
| `testing/fake-telegram.ts` | o Telegram falso, local, dos testes |

A conexão usa o `safeFetch` do servidor, sem seguir redirecionamento, sempre para `api.telegram.org`. O endereço é constante no código, sem configuração. Os testes trocam o cliente pela fábrica da conexão.

### 2. Capacidade por capacidade

| Capacidade do contrato | Valor | Como o Telegram cumpre |
| --- | --- | --- |
| `starts` | `never` | A pessoa precisa abrir a conversa. O convite de até 10 pelo dono é feito à mão no Telegram e não muda o valor. **Emenda de 2026-12-28** (Chefe, por delegação; E7 da [spec da 97](2026-12-27-bot-que-escreve-primeiro.md)): `never` quer dizer “só a quem já escreveu para aquele bot”, porque o Telegram proíbe abrir a conversa, não continuá-la. “Escrever a contato externo” deixa de ficar indisponível, com esse limite. Desde o P2 da 97 a permissão pode ser dada; nada a usa até o bot poder iniciar conversa. |
| `replyWindowMs` | `null` | A documentação não põe prazo para responder. |
| `groups` | `existing` | O bot entra em grupo que já existe. |
| `groupReads` | `by-role` | Depende do modo de privacidade e de ser administrador. |
| `choices` | 10 | Um botão por linha. O limite é nosso, para caber na tela. |
| `text` | 4096, `markdown` | O núcleo conta o Markdown, que nunca é menor que o texto final. |
| `media.in` | 20 MB em todos | Limite de `getFile`. |
| `media.out` | imagem 10 MB; os demais 50 MB | Limites de envio. |
| `signals.read` | não | Só em conta Business. |
| `signals.typing` | sim | Um `sendChatAction` por chamada de `show`. Quem chama renova a cada 4 segundos: `server/messengers/typing.ts`, ligado em 2026-12-29 pela 2026-12-27-95, entre o P6 e o P7 dela. Um 429 no sinal cala só o sinal, pelo tempo pedido. Em grupo que já está no limite de mensagens por minuto ele não sai, e nunca gasta esse limite. A documentação do Telegram não diz se o sinal conta. |
| `extras` | `edits` | Edição recebida é tratada. Reação, enquete e contato existem no Telegram, mas só são declarados quando algo os usar. |
| `needsPublicAddress` | não | `getUpdates` parte do servidor. |
| `sameIdOnRetry` | não | Não há chave de repetição: reenviar pode duplicar. |
| `opensBy` | `start-link` | `t.me/<bot>?start=`. |

`setup` tem um campo só, `token`, secreto. `identitySpace` é o mesmo para todos os canais do Telegram, porque o id do usuário não muda de bot para bot: quem se vincula num canal é reconhecido nos outros. Ainda assim precisa tocar em “Iniciar” em cada bot.

### 3. Acréscimos ao contrato (T2)

| Acréscimo | Por quê | Efeito no núcleo |
| --- | --- | --- |
| `DriverContext.address(value)`: a conexão conta o próprio endereço, que `MessengerRef` passa a trazer | `link` precisa do nome do bot, que só se sabe depois de `getMe` | guarda no banco selado, apaga ao trocar o token |
| `RefusedBecause` ganha `in-use` | token válido, mas outro sistema lê as mensagens; “credenciais” mandaria trocar o que está certo | um texto novo no estado e no aviso |
| `message` ganha `unsupported`, com o tipo | sem ele, figurinha ou localização chega vazia e a pessoa não recebe nada | responde com aviso fixo, sem turno |

Nenhum cita o Telegram, e as conexões 95 e 98 podem usá-los.

**Entrega própria, antes da conexão.** Os três entram no núcleo numa entrega só deles, com o canal simulado e a bateria comum exercendo cada um. Quem a faz combina antes com a exec-84a e a exec-84b, donas do contrato hoje. A conexão do Telegram só começa depois que ela estiver na `main`.

O endereço não é segredo, porque aparece em todo convite, mas identifica o canal: fica selado no banco e não vai a log.

### 4. Conectar

1. `getMe` confere o token e traz o id e o nome do bot. Recusa de credencial leva a `refused: credentials`.
2. O id do bot é comparado com os canais já abertos neste servidor. Repetido: `refused: in-use`.
3. `getWebhookInfo` diz se há webhook. Havendo: `refused: in-use` (T1). O endereço do webhook é de outro sistema e não vai a log nem a tela.
4. A conexão informa o endereço e o estado `on`, e começa a ler.

O que ficou esperando no Telegram, até 24 horas, é lido e entra como mensagem atrasada, regra que a 84 já tem. A conexão não altera nenhuma configuração do bot: nome, comandos, privacidade e webhook são do dono.

### 5. Receber

Um laço por canal chama `getUpdates` com espera de 50 segundos e pede sempre os mesmos tipos: `message`, `edited_message`, `callback_query` e `my_chat_member`. A lista vai em toda chamada, porque o Telegram guarda a anterior.

**Ordem e confirmação.** As atualizações são gravadas uma a uma. O `offset` só avança depois de `receive` resolver; se falhar, a mesma é oferecida de novo antes da seguinte.

**Mensagem que não dá para tratar.** São duas causas, com destinos diferentes:

| Causa | O que acontece |
| --- | --- |
| **A conexão não entende a atualização:** forma inesperada ou campo faltando | Não trava o canal. Com conversa, autor e id legíveis, vira `unsupported`, e a pessoa recebe o aviso. Sem isso, só vai ao log o tipo da atualização, sem conteúdo. Nos dois casos o `offset` avança. |
| **O núcleo não consegue gravar:** banco ou disco | Segura a ordem. A mesma atualização é oferecida de novo, com espera crescente; na quinta falha, o canal passa a `down` e o supervisor o reabre. O `offset` não avança, e nada se perde enquanto o Telegram guardar. |

A tabela `refusals` do módulo não serve para a primeira causa: ela registra que o serviço recusou a conta e impede o canal de reabrir.

**Numeração sorteada.** Um `offset` antigo, maior que o número sorteado, confirmaria mensagens sem lê-las. Por isso o `offset` só vai na chamada que confirma o que acabou de ser gravado; as seguintes vão sem ele, e o Telegram devolve a partir da primeira não confirmada. O `cursor` guarda a data, e com mais de 6 dias é ignorado ao abrir. O que voltar repetido é descartado pelo id, como na 84.

**O que vira o quê.**

| Do Telegram | No contrato |
| --- | --- |
| conversa | id do bot mais id do chat. Trocar o token por outro bot recomeça a numeração das mensagens; sem o id do bot, mensagens novas pareceriam repetidas |
| mensagem | `message`, com o `message_id` |
| `/start <código>` | `startToken`, sem texto. `/start` sozinho segue como texto. De quem está vinculado, em conversa direta, a IA recebe no lugar dele uma frase do servidor dizendo que a pessoa tocou em Iniciar e não pediu nada (2027-01-01-18) |
| `text` ou `caption` | `text`. Endereço escondido sob uma palavra aparece entre parênteses, para o bot ver aonde leva |
| `photo` | imagem, no maior tamanho de até 20 MB |
| `voice` | `voice` |
| `audio` | `audio` |
| `document`, vídeo, animação, vídeo redondo | `document` |
| `media_group_id` | `album` |
| `reply_to_message` | `replyTo` |
| `forward_origin`, encaminhamento automático ou `via_bot` | `forwarded: true`. O que veio por outro bot não foi escrito pela pessoa |
| `edited_message` com data de edição | `edit`, com o número da atualização como id |
| toque em botão | `message` com `choice` e o id da pergunta em `replyTo` |
| `my_chat_member`, bot posto em grupo | `joined` com `bot: true` |
| figurinha, localização, contato, enquete, mensagem rica e outros | `unsupported` |

Mensagem de outro bot, de canal ou em nome de um grupo é descartada: não há pessoa por trás. O mesmo vale para o que o próprio grupo conta, como alguém entrar, o nome mudar ou uma mensagem ser fixada: não vira `unsupported`, para o bot não responder a isso.

**Nota de voz.** `voice` sem marca de encaminhada vale como fala da pessoa vinculada (decisão de 2026-12-27). Áudio em `audio` ou `document` é sempre arquivo. O limite conhecido está em U4.

**Apagar.** A pessoa que apaga uma mensagem no Telegram não a tira da fila, porque o bot não é avisado. Editar funciona.

### 6. Convite por link

Valem as regras da 84 (seção da pessoa vinculada), sem mudança. São dois links diferentes:

| | Convite do administrador | Código pedido pela própria pessoa |
| --- | --- | --- |
| O que vai no `start` | sorteio de 128 bits | 6 dígitos |
| Prazo | 72 horas | 10 minutos |
| Como chega | só por e-mail, à pessoa convidada; nem quem convida vê | na web, na sessão dela |
| Confirmação | na web, com senha de novo, até 24 horas depois de aberto | na web, com senha de novo e o nome de quem enviou, antes do sim |

Os dois servem uma vez só. O código não carrega nome, e-mail nem id da pessoa: é um sorteio, guardado no servidor só como referência.

**Quando outra pessoa abre o link:**

- **Convite ainda não usado.** Tocar em “Iniciar” deixa o vínculo pendente. A pessoa convidada confirma na web, com a senha de novo, ou recusa. Até o sim, quem abriu recebe um só aviso fixo e nenhum turno roda. A pendência vale 24 horas a partir da abertura.
- **Convite já aberto, à espera do sim.** Outra conta que abra o mesmo link não toma o lugar da primeira: lê que o convite não serve para ela.
- **Convite já usado ou vencido.** Não vincula. Quem abriu é tratado como desconhecido.
- **Quem abre já está vinculado a outra pessoa.** Recebe “Este convite ou código não serve para esta conta”, e o convite continua valendo.
- **Código de 6 dígitos.** Quem envia não fica vinculado: a web mostra o nome dele, e a pessoa recusa.

**Decidido pelo usuário em 2026-12-28:** o convite por link também exige confirmação na web (“Todas recomendações”). A regra é do núcleo, vale para todos os canais e está na [spec da 84](2026-12-27-nucleo-do-modulo-de-canais.md), que manda em caso de diferença. A conexão do Telegram não muda: entrega o código do link em `startToken`.

### 7. Botões

O dado do botão é só a posição da opção. Ao toque, a conexão lê o texto na própria mensagem que o Telegram devolve, grava a escolha e só então chama `answerCallbackQuery`, que mostra a opção escolhida, e retira os botões. Falha nesses dois últimos não desfaz a escolha. Em grupo os botões ficam: quem tocou pode não ser quem pode responder, e retirá-los tiraria a pergunta de quem pode.

Posição que não existe, ou mensagem a que o bot não tem mais acesso, não vira escolha: aparece um aviso pedindo que a pessoa escreva a resposta. Quem pode responder e se a pergunta ainda vale, o núcleo confere, como faz com texto digitado.

### 8. Enviar

**Texto.** O Markdown vira texto puro com entidades, em vez de Markdown ou HTML do Telegram. Assim nada precisa ser escapado, e o que veio de fora não cria formatação nem link escondido. Título vira negrito; marca sem par sai como está. O texto final nunca fica maior que o original. A prévia de link vai desligada: com ela, o Telegram visitaria os links da web do DmzBot.

**Arquivo.** Segue em partes, sem ficar inteiro na memória.

| Tipo | Método | Se o Telegram recusar o formato |
| --- | --- | --- |
| imagem | `sendPhoto` | `sendDocument` |
| voz | `sendVoice` | `sendDocument` |
| áudio | `sendAudio` em MP3 e M4A; os demais, `sendDocument` | `sendDocument` |
| documento | `sendDocument` | recusa |

Legenda acima de 1024 é recusada antes de sair, como `too-large`.

**Ritmo.** A própria conexão espaça os envios: 1 por segundo por conversa e 30 por segundo no canal. A espera é dela e não gasta as tentativas da saída. Só o 429 vira `later`.

**Respostas do Telegram.**

| O que aconteceu | Resultado |
| --- | --- |
| aceito | `sent`, com o `message_id` |
| 429 | `later`, com o `retry_after`; sem ele, 5 segundos |
| 403 | `refused: blocked` |
| 400 porque a conversa não existe | `refused: gone` |
| 413 | `refused: too-large` |
| 400 na formatação | reenvia uma vez sem entidades |
| outro 400 | `refused: unsupported` |
| 401 | `later`, e o canal passa a `refused: credentials` |
| não chegou a conectar | `later` |
| caiu depois de enviar, passou do prazo ou 5xx | `unknown`. Pode ter chegado; a saída repete uma vez, como na 84 |

### 9. Cair e voltar

- Falha de rede ou 5xx na leitura leva a `down`, e o supervisor reabre com a espera dele, de 1 segundo a 5 minutos.
- 401 leva a `refused: credentials`, e o canal não reabre sozinho.
- 409 é disputa de leitura. No primeiro minuto pode ser a nossa leitura anterior terminando, e a conexão tenta de novo; depois disso, `refused: in-use`.
- Fechar interrompe a leitura, espera o que está sendo gravado e dá o envio sem resposta como `unknown`.
- Servidor parado por mais de 24 horas perde o que chegou antes disso. É limite do Telegram, e o texto do canal avisa.

## Interfaces e UX

Nenhuma rota nova. Conectar usa `POST /api/messengers/:id/connect`, com as permissões da 84. A tela é da 87; esta mudança entrega os textos, em português e inglês:

- **Como criar o bot:** abrir o @BotFather no Telegram, mandar `/newbot`, escolher o nome e colar o token. Um aviso pede um bot só para o DmzBot.
- **Conectado:** mostra o `@nome` do bot.
- **Token recusado:** “O Telegram não aceitou este token. Gere outro no @BotFather e cole aqui.”
- **Em uso:** “Este bot já está ligado a outro sistema. Crie um bot só para o DmzBot.”
- **Tipo não aceito,** a quem escreveu: “Ainda não consigo ler este tipo de mensagem. Pode escrever ou mandar como arquivo?”

O campo do token nunca volta preenchido. Os textos do modal ficam em `messengers.kind.<tipo>.<parte>` (`name`, `how`, `note`, `connected`, `field.<campo>`, `refused.<motivo>`), para o modal da 87 achá-los pelo tipo e pelos campos que `kinds` declara, sem conhecer serviço nenhum.

**Fechar com um envio no ar.** Ao desligar o canal ou parar o servidor, a leitura para na hora e nada novo sai, mas a mensagem que já está a caminho tem até 3 segundos para terminar. Cortada, ninguém saberia se chegou, e o núcleo a mandaria de novo.

**Arquivo que não vem.** Se o Telegram recusa de vez um arquivo (400), a conexão diz isso ao núcleo, que segue sem ele. Sem essa distinção, o núcleo tentaria por três minutos e seguraria as mensagens seguintes da pessoa.

## Segurança e operação

- **Token.** É selado no banco de canais, como toda credencial da 84. Como vai no endereço, a camada de chamada nunca deixa sair o erro original da rede: lança um próprio, com o nome do método e o código.
- **Máscara.** O redator de segredos (`shared/redact.ts`) não reconhecia o token. A correção é uma entrega à parte, `958be1529a`, e cobre o token solto e nos endereços. Desde 2026-12-28, a saída impressa do servidor e os detalhes da auditoria de identidade também passam por ele. O erro próprio do item anterior continua obrigatório: a máscara é a segunda trava, não a primeira.
- **Vazou.** Gerar outro token no @BotFather e colar na web. O antigo é apagado.
- **Conteúdo de fora.** Encaminhada, arquivo e mensagem de outro bot marcam a conversa como tendo lido de fora.
- **Rede.** Um destino só, HTTPS, pelas travas fixas do servidor.
- **Log.** Só tipo de erro, método e id do canal. Nunca texto, nome, id do Telegram ou endereço.
- **Termos do Telegram.** Pedem cifra em repouso (U3: conferir o disco antes de aceitar contato externo), apagar dado a pedido, que “apagar contato” atende, e política de privacidade. Sem política própria, vale a padrão do Telegram; quem opera a instalação confere se ela serve.

## Verificação e mudança

| Prova | O que mostra |
| --- | --- |
| bateria comum contra o Telegram falso | cumpre o contrato, inclusive nota gravada, nota encaminhada e arquivo de som |
| número de atualização menor que o anterior | nada é confirmado sem ser lido |
| atualização malformada no meio de um lote, com e sem autor legível | vira `unsupported` ou só o tipo no log, sem conteúdo; as seguintes entram e o canal continua `on` |
| falha do núcleo ao gravar no meio de um lote | a mesma volta antes da seguinte; na quinta, `down`; ao voltar, nenhuma sumiu |
| os três acréscimos, no simulado e na bateria comum | o núcleo os cumpre sem o Telegram |
| convite aberto por outra pessoa: novo, usado, vencido e por quem já tem vínculo | os quatro resultados da seção 6 |
| troca para outro bot com os mesmos números de mensagem | nenhuma mensagem nova é tida como repetida |
| webhook ativo, 409 passageiro e 409 que dura | recusa, espera e recusa |
| dois canais com o mesmo token | o segundo é recusado, o primeiro continua |
| tabela de respostas da seção 8 | cada caso dá o resultado escrito |
| Markdown quebrado, emoji no limite, HTML no texto | posições das entidades certas e texto literal |
| botão com posição falsa ou mensagem inacessível | não vira escolha |
| erro de rede com o token no endereço | token ausente de log, erro, rota, auditoria, banco lido em bruto e backup |
| os três exemplos, no servidor de teste com motor falso | ponta a ponta |
| guarda do núcleo (`core.guard.test.ts`) | nenhum nome de serviço fora das conexões |
| guarda de rede | teste que tente sair da máquina falha |

**Prova real (U2), antes de fechar.** Num bot de teste: convite por link, texto formatado, foto, documento, nota de voz nos dois sentidos, nota encaminhada com e sem autor, botão, edição, bloqueio pela pessoa, token trocado e duas leituras ao mesmo tempo. O resultado corrige o falso onde ele divergir.

**Migração.** O banco de canais sobe de versão: a tabela `refusals` só aceita hoje três motivos e passa a aceitar `in-use`, e o endereço ganha lugar próprio. Vai na entrega dos acréscimos, sem perder canal nem vínculo. **Desfazer:** tirar a conexão do registro; o cadastro fica, sem conectar. **Documentos:** charter de Integrações e a tabela do contrato na spec da 84.

## Riscos

| Risco | Tratamento |
| --- | --- |
| mensagem duplicada quando a resposta do Telegram se perde | uma repetição só, já decidida na 84; o Telegram não oferece chave |
| códigos de erro mudarem | decisão pelo código, texto só para achar conversa inexistente e erro de formatação; o desconhecido vira `unsupported`, sem repetir |
| o banco não grava e o canal para | é o certo, para não perder mensagem; o canal fica em `down` e o administrador é avisado depois de 10 minutos |
| convite reenviado vincula a pessoa errada | aviso à convidada e desfazer; confirmação na web antes de valer |
| nome do bot mudar e o convite antigo quebrar | `getMe` a cada abertura; convites novos usam o nome atual |
| pessoa bloquear o bot | `blocked` no envio seguinte, sem insistir |
