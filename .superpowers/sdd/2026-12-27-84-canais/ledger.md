# Ledger 2026-12-27-84, núcleo do módulo de canais

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) · [Plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-nucleo-do-modulo-de-canais.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../docs/changes/registro/2026-12-27-84.md)

## Passos da exec-84a (P1 a P7, primeira parte)

Branch `dev/2026-12-27-84-contrato`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P1 | feito | `server/messengers/{abilities,registry}.test.ts`, `core.guard.test.ts` e `drivers/simulated.test.ts` (módulos ausentes). A bateria foi conferida contra nove defeitos plantados numa cópia do canal simulado: cada um derrubou o teste dele. |
| P2 | feito | `server/messengers/{db,seal}.test.ts` e `server/doctor/checks/secret-modes.test.ts` (módulos ausentes); `server/bot-box/credential-ratchet.test.ts` (a caixa mostrava `messengers-key`, `messengers.db` e o `-wal`); depois, o caso do diário sem banco, que abria sem recusar |
| P3 | feito | `server/identity/messengers.test.ts` (módulo ausente), `db.test.ts` (sem as tabelas, versão 9), `src/identity/audit-text.test.ts` (evento sem frase) e a versão fixada em `bot-operators.test.ts` e `resource-grants.test.ts` |
| P4 | feito | `server/identity/messenger-people.test.ts`, `server/messengers/invites.test.ts` e `server/routes/my-messengers.test.ts` (módulos ausentes), a bateria da conexão (sem `link`), `mail-templates.test.ts` (três e-mails a mais) e `audit-text.test.ts`; depois, o convite que voltava a valer com a pessoa reativada. Treze defeitos plantados em cópias: doze derrubaram um teste na primeira vez, e o que passou (convite usado, reapresentado por outra conta da mesma pessoa) ganhou o teste dele |
| P5 | feito | `server/messengers/{attend,intake}.test.ts` (módulos ausentes); depois, a mudança contada a um bot que nunca teve a mensagem e o nome que vira o texto. Onze defeitos plantados em cópias, cada um derrubou um teste |
| P6 | feito | `server/messengers/{convert,gate,outbox}.test.ts` (módulos ausentes) e a guarda do envio em `core.guard.test.ts`; depois, a mensagem posta no instante em que a conversa termina, a conversa que parava após um erro próprio e textos feitos para demorar. Vinte e um defeitos plantados em cópias, cada um derrubou um teste |

### Decisões dentro do plano

- P1: `DriverContext` ganhou `channel`, além do que a spec escreve. Sem ele a conexão não sabe de que canal é nem lê os campos de cadastro que não são segredo (`MessengerRef.settings`).
- P1: permissão que a conexão não cumpre. “Escrever a contato externo” falta onde o serviço nunca escreve primeiro. “Iniciar conversa com usuário” só falta se, além disso, a resposta tem prazo: a pessoa vinculada já escreveu ao menos uma vez, então um serviço como o da 94 consegue avisá-la. Grupos e administrar grupo faltam sem grupos; mídia, só quando nenhum arquivo entra nem sai.
- P1: o tipo `MessengerPermission` mora em `server/messengers/abilities.ts` até o P3 criar `shared/messengers.ts`, que passa a ser o dono da lista.
- P1: conexão que caiu ou foi recusada não religa sozinha; o núcleo a fecha e abre outra (P13). Fechada, ela responde `later` a um envio, e o envio que estava sem resposta termina em `unknown`.
- P1: o ponto de busca do canal simulado traz a identidade daquela partida do servidor: depois de reiniciar, um ponto velho não esconde mensagens novas.
- P1: a bateria usa `testing/profiles.ts`, com os três perfis da tabela da spec. O canal simulado do produto usa um perfil próprio, o mais largo.
- P2: além das oito tabelas do plano, `meta` guarda um valor selado que confere a chave. Com a chave de outro servidor, o módulo abriria sem erro e deixaria de reconhecer todo mundo em silêncio.
- P2: a própria tabela recusa texto onde vai valor selado (coluna BLOB em tabela STRICT) e identificador cru onde vai a referência (43 caracteres), e aceita uma só pergunta aberta por conversa.
- P2: `open` devolve bytes, porque segredo de conexão não é sempre texto, e `null` para o que não abre.
- P2: some só o banco e a chave fica: o banco nasce de novo com a mesma chave, porque os vínculos do `identity.db` dependem dela. Some o banco e fica o diário (`-wal`): recusado, porque o SQLite aplicaria o diário velho sobre o arquivo novo.
- P2: até o P7 ninguém abre o banco em execução. Os passos P5 a P13 ainda podem ajustar as tabelas sem versão nova; a partir do P7, mudança de tabela pede versão e conversão, porque o arquivo nunca recomeça vazio.
- P3: cada evento novo da auditoria exige frase nos dois catálogos e o nome do canal em `src/identity/audit-text.ts`. O plano não marca o P3 como passo de catálogo; a mexida é só essa.
- P3: a auditoria leva o nome do canal sem o que possa ser telefone (sete dígitos ou mais), porque há quem chame o canal pelo número. Os campos de cadastro nunca vão; a linha só diz que mudaram.
- P3: o módulo recebe do servidor os bots, o bot pessoal de cada pessoa e as permissões que o tipo não cumpre (`judgeWith`). Sem isso, nada se cadastra e nenhuma ligação serve. Quem liga isso, e quem chama `botGone`, é o P7.
- P3: o bot pessoal de alguém não se liga pelo nome a um canal da organização; ele entra só pela ligação “bot pessoal de cada um”. Sem essa recusa, o canal da empresa entregaria a conversa de todos ao bot de uma pessoa.
- P3: aceitar desconhecidos vale só na ligação com um bot em canal da organização. A ligação “bot pessoal de cada um” não tem bot para um desconhecido, e o canal pessoal não atende por mandato.
- P3: quem abre a ligação a desconhecidos ou muda o mandato passa a responder por ela; mudar só as permissões não troca o responsável.
- P3: ligação que servia deixa de servir na leitura, sem escrita, se o bot muda de dono, se o dono do canal pessoal é desativado ou se o bot some.
- P3: bot apagado leva as ligações. O canal que fica sem nenhuma é desligado; o que perde só o padrão segue ligado e espera alguém escolher outro.
- P3: política ilegível no banco vale como “proibir”. Canal desligado pela política não religa sozinho quando ela abre.
- P3: `messenger_people`, `messenger_codes` e `person_email_proofs` nascem sem quem as grave; o P4 e o P5 as usam.
- P4: `MessengerDriver` ganhou `link(channel, text)`, o endereço que abre a conversa com o código ou o convite pronto. O plano pede o link e só a conexão sabe montá-lo. Sem endereço ainda, devolve `null`: o código segue valendo sem link, e o convite não sai.
- P4: o primeiro que envia o código certo fica como quem a pessoa vai ver e confirmar. Um segundo não toma o lugar, senão o sim valeria para alguém diferente do que a tela mostrou.
- P4: sem código aberto no canal, seis dígitos são uma mensagem comum e não contam tentativa. Remetente no limite não gasta as tentativas do canal.
- P4: o convite do mensageiro só sai por e-mail. Se o envio falha, ele é apagado e o administrador não recebe o link: quem o tem vira a pessoa. A linha “convidou” da auditoria fica, como já fica a do convite de conta.
- P4: aceitar o convite prova o e-mail. Troca de e-mail e desativação da pessoa apagam os convites abertos.
- P4: `links.new_email` do convite de conta guarda para onde ele foi, e é esvaziado quando o link vai para a mão do administrador. É o que separa os dois casos sem versão nova do banco.
- P4: o código por e-mail é pedido na própria confirmação (409 com `needs: "email"`), sem rota a mais. São cinco tentativas, que um código novo não devolve, e um envio por minuto.
- P4: vínculo à mão é recusado sobre o dono ou quem tem permissão acima da de quem vincula, em canal pessoal e para pessoa sem e-mail provado. Sem isso, um administrador falaria como o dono.
- P4: todo vínculo novo avisa a pessoa por e-mail, e não só o feito à mão (risco “celular perdido” da spec). O aviso na web sai por `tell`, que o P7 liga.
- P4: o mesmo remetente que reapresenta o convite já usado recebe a mesma resposta, porque uma mensagem pode ser entregue duas vezes. É o que conserta uma queda entre os dois bancos.
- P4, emenda aprovada pelo Chefe: pedir o código e confirmar o vínculo exigem reautenticação (`messenger.link` no catálogo de ações sensíveis), pelo mesmo mecanismo do token de script. Teste vermelho em `my-messengers.test.ts` e `shared/identity/types.test.ts`. O convite e o vínculo à mão, do administrador, são rotas do P14: convidar pessoa já é ação sensível, e o P14 decide se estes também são.
- P4: as rotas de `my-messengers.ts` não estão ligadas ao servidor; o P7 as liga com o banco do módulo.
- P5: `inbox` ganhou a coluna `batch`. Sem ela, uma queda no meio da entrega de várias mensagens juntas voltaria com outra divisão, e o P7 não reconheceria a repetida. Rejeitar a entrega desfaz o grupo; cair a mantém.
- P5: “mais de 20 por minuto se juntam” conta entregas por conversa. Passadas 20, a conversa espera a mais antiga completar um minuto e entrega tudo o que juntou de uma vez.
- P5: partes de um álbum, e o que chegou com o canal fora, esperam 1,5 s umas pelas outras, até 30 s. O formato `receive(channel, message, { missed })` foi combinado com a exec-84b.
- P5: a edição ou exclusão de mensagem já entregue vai à parte, em `changes`, para a conversa mostrar, e só ao bot que a teve.
- P5: a ordem dono, nome, padrão vale também quando um candidato recusa: passa ao seguinte. Dois bots citados na mesma mensagem não escolhem nenhum.
- P5: em canal pessoal só o dono é pessoa; qualquer outro é desconhecido, mesmo vinculado.
- P5: `whoIs` do plano virou `linkedTo` (`who.ts`) mais o `as` de `Attend`, porque a mesma pessoa pode ser conhecida para um bot e desconhecida para outro.
- P5: o contato é gravado também para quem é vinculado, porque é dele que sai o vínculo à mão e a hora da última recusa.
- P5: `intake` não confere bloqueio. O P10 o põe no começo de `handle`, antes de código e convite.
- P5: canal desligado com mensagem à espera ainda entrega; é a saída (P6) que segura a resposta.
- P6: “seguram o envio” é falha definitiva, com motivo. Canal desligado por alguém falha; canal ligado e com a conexão caída espera. Religar um canal dias depois não solta respostas velhas.
- P6: além da ordem da spec, a saída confere que a conversa ainda é da pessoa para quem se escreveu (`not-linked`) e que a ligação ainda aceita desconhecidos, quando quem lê é contato.
- P6: aviso do servidor sem bot só exige canal ligado e que o administrador não tenha bloqueado. Sem isso, a recusa e o “código recebido” não sairiam, porque ainda não há quem atenda.
- P6: pergunta e aviso contam como resposta na dúvida (repetem uma vez). Só o que o bot inicia não se repete.
- P6: a conversão é guardada quando a mensagem começa a sair, e refeita enquanto nada dela saiu. Cada parte tem id próprio e é conferida de novo; a que já saiu não se repete.
- P6: espera entre tentativas de 2, 6, 18, 54 e 162 segundos, ou o prazo do serviço, se maior.
- P6: `convert(message, can, to)`: o `link` do plano veio junto da permissão de mídia, da assinatura e das palavras. `link: null` é quem não tem web, e recebe tudo em texto.
- P6: tabela grande vira CSV; texto acima de três mensagens vira um `.md` com a resposta inteira, tabelas incluídas. Célula que uma planilha leria como fórmula ganha apóstrofo.
- P6: o servidor traduz negrito, itálico, riscado, título e link para o estilo declarado pela conexão. A spec não diz quem faz; aqui, cada conexão nova não precisa refazer.
- P6: imagem acima do limite de imagem vai como documento, se couber.
- P6: o que saiu ou falhou fica 30 dias em `outbox`, sem conteúdo, como na entrada.
- P6, para o P7: ligar `connectionOf`, `changed` do supervisor em `outbox.changed`, `notices.say` no `notice` da entrada, `webOf`, `fileOf`; na parada, chamar `outbox.close()` antes de `supervisor.stop()` e esperar as duas. O bloqueio do P10 usa em `blocks.ref` a mesma referência de `contacts.ref`.

- P7, primeira parte: feito sem a 82. Vermelhos primeiro: `turn-actor`, `acting-person`, `people-directory`, `peer-provenance`, `automation-authority`, `internal-turn-gate`, `messenger-person` e `messenger-reply` (função ausente ou resposta errada). Treze defeitos plantados: dez caíram logo; dois sobreviveram e ganharam teste; o do servidor real caiu na prova de ponta a ponta. `turn-origin`, `messenger-host` e a prova de ponta a ponta foram escritos depois do código e nasceram verdes.
- P7: o corte da D4 vale por pedido interno (`narrowRequest`), e não em `turn-authority.ts`, porque outras rotas leem as permissões da pessoa sem passar por ele. A conferência das automações da pessoa ignora o corte: sem isso, um turno do canal pausaria rotinas dela.
- P7: o turno conta como vindo do canal se qualquer mensagem do canal o abriu ou entrou nele, e isso segue no que o continua e no trabalho repassado, também depois de reiniciar (`handed-people.json`, `messenger: true`).
- P7: a recusa ao bot diz para mandar a pessoa à web, com o endereço, só para o que ela teria na web.
- P7: até o P8, quem não está vinculado recebe a recusa mesmo em ligação que aceita desconhecidos.
- P7: até o P9, arquivo recebido vira uma frase que diz que veio e não pôde ser aberto.
- P7: bot pausado e reinício seguram a mensagem, a pausa com um aviso só; teto de gasto falha na hora; outro erro, na terceira tentativa.
- P7: mudança ou exclusão depois de entregue vira uma linha de aviso na conversa, e nada se refaz.
- P7: `messengers.db` ilegível deixa o módulo fechado, com o motivo no log e 503 nas rotas; o servidor segue.
- P7: bot apagado fecha a conexão do canal que ficou sem ninguém. Teste vermelho em `messenger-host.test.ts`: a conexão seguia recebendo mensagens.
- P7: `/api/messengers` faltava em `AREAS` de `server/request-context.ts` desde o P14, e `request-context.test.ts` ficava vermelho com a `main` junta.
- P7, falta: a ligação do P14. As rotas exigem `block`, `unblock` e `forgetContact`, que são do P10; perguntado ao Chefe.
- P7, em aberto: rotina criada num turno do canal roda depois com a autoridade inteira do autor. Decidir no P12, quando o cartão puder ser respondido pelo canal.

## Passos da exec-84b (P13, P14 e P9)

Branch `dev/2026-12-27-84-supervisor`.

| Passo | Estado | Teste que falhou primeiro |
| --- | --- | --- |
| P13 | feito | `server/messengers/{secrets,pairing,supervisor}.test.ts` e `server/host/messenger-outage.test.ts` (módulos ausentes); `person-inbox.test.ts` (sem `tellOnce` e `over`); `identity/messengers.test.ts` (sem `toTell`); depois, o relógio que ficava armado quando um canal caía junto com a parada do servidor. Dez defeitos plantados em cópias do supervisor derrubaram cada um o seu teste. |
| P14 | feito | `server/messengers/operations.test.ts`, `server/studio/channels.test.ts` e `server/routes/messengers.test.ts` (módulos ausentes); depois, o fechamento da conexão que recebia argumentos a mais. Dezessete defeitos plantados em cópias derrubaram cada um o seu teste. |
| P9, só o áudio | feito, sem ligar ao servidor | `server/messengers/audio.test.ts` e `server/tts/ogg-opus.test.ts` (módulos ausentes); `server/tts/hearing.test.ts` (sem `hearingOf`; depois, o cancelamento que Fish e Scribe ignoravam); `scripts/docker-image.test.ts` (sem `ffmpeg`). |
| P9, o resto | feito | `server/messengers/media.test.ts` (módulo ausente); `messenger-person`, `messenger-reply`, `reply-voice-notes`, `intake`, `outbox`, `attachments`, `audio` e `hearing` (função ausente ou resposta errada). E2e novo: `server/messenger-files.e2e.test.ts`. |
| P12 | feito | `server/messengers/{answer-words,asks}.test.ts`, `server/host/{messenger-asks,messenger-authority}.test.ts` (módulos ausentes); `server/person-replies.test.ts` (a resposta tardia não aceitava id); `server/messengers/trace.test.ts` (`sentAt` ausente); `server/messenger-asks.e2e.test.ts` (a pergunta não chegava ao canal). |

### Decisões dentro do plano

- P13, **correção do plano, decidida pelo Chefe em 2026-12-27:** `server/index.ts` sai do passo, e o P7 liga o supervisor, porque até lá ninguém abre o `messengers.db` em execução. O supervisor entrega cada mensagem com `{ missed }`, verdadeiro quando ela foi escrita antes de a conexão ficar ligada; o P5 junta as marcadas da mesma conversa, e o P7 prova o turno único.
- P13: a tabela `refusals` guarda a recusa do serviço, também aprovada pelo Chefe. Sem ela, reiniciar o servidor religaria sozinho uma conta banida. Só `connect` a apaga.
- P13: `connect` só abre canal já ligado no cadastro. Direito, política e campos que não são segredo são do cadastro, e quem chama (P14) os grava antes. A política que desliga canais, a remoção e o bot apagado pedem `disconnect` de cada canal desligado; se ninguém chamar, a conexão aberta segue até cair.
- P13: credencial nova apaga, de uma vez, a antiga, a sessão, o ponto de busca e a recusa, porque pode ser de outra conta. Ela troca inteira: metade nova com metade antiga é recusada. `connect` sem campo secreto reabre com o que já está guardado.
- P13: sessão encerrada pelo serviço apaga a sessão e o ponto, e deixa o que alguém digitou.
- P13: a espera volta a 1 segundo só depois de um minuto ligado. Sem isso, uma conexão que liga e cai na hora seria reaberta a cada segundo.
- P13: conexão já fechada não alcança mais segredo, ponto nem entrada, para não gravar a sessão velha por cima da credencial nova.
- P13: o log leva só o tipo do erro e o id do canal, porque o texto do erro pode citar um endereço com o token.
- P13: `pairingOf` mostra o passo a quem pode conectar o canal (`mayManage`). O passo fica só em memória e é apagado quando vence.
- P13: os dez minutos contam desde a queda ou desde a abertura, incluído o pareamento que ninguém terminou.
- P13: a recusa depois do aviso de queda gera um aviso novo e encerra o anterior, porque pede outra ação da pessoa.
- P13: “avisa uma vez” vale também depois de reiniciar o servidor e depois de a pessoa marcar o aviso como feito: a linha da caixa guarda de que se trata (`about`) até o canal voltar.
- P13: recebe o aviso quem cadastrou, se ainda pode ver o canal; se não, quem administra canais e o vê. A spec diz “se essa pessoa não está ativa”; quem perdeu a permissão também não poderia agir. De canal pessoal com o dono desativado ninguém é avisado, porque a existência dele é só do dono.
- P14: as sete operações são uma família própria do executor (`messengerFamily`), com `paths: ["screen"]`. O plano citava `OPERATION_PATHS`, mas aquela tabela é só das operações de grupo; cada família declara os seus caminhos, como a de arrumar já fazia. A spec lista sete nomes, e o plano dizia seis.
- P14: cada operação vai sozinha na chamada e leva a `revision` que a pessoa viu (a política leva `was`). O desfazer guarda a revisão de depois da mudança: se alguém mexeu no canal desde então, é recusado como `stale`.
- P14: a prévia roda a operação numa transação e a desfaz. Por isso ela mostra exatamente o que aplicar faria, com as mesmas recusas.
- P14: ligar e desligar o canal, e os campos que não são segredo, ficam nas rotas `connect` e `disconnect`, junto da credencial. `change_channel` só muda nome, lugar e bot padrão.
- P14: `Messengers.connect` é novo. Grava os campos e liga na mesma transação em que o supervisor confere a credencial, então campo errado não deixa o canal ligado sem conexão. Credencial nova em canal já ligado também gera auditoria e revisão.
- P14: quem desfaz o fim de uma ligação que aceitava desconhecidos passa a responder pelo mandato (`mandateBy`), pela regra do P3.
- P14: não têm desfazer: remover canal, a primeira ligação de um canal que ficou sem nenhuma, e a troca de padrão num canal que estava sem padrão. Desfazer a política não religa os canais que ela desligou, e a prévia diz isso.
- P14: a prévia da política diz quantos canais pessoais desliga, e não quais, porque só o dono sabe do dele.
- P14: bot fora da vista de quem pede responde como bot que não existe. Na leitura, a ligação com ele some; na rota, `hidden: true` avisa que há mais, sem contar.
- P14: no Studio, a ligação “bot pessoal de quem escreve” é uma linha do canal para a empresa, do tipo `channel-own`, porque não há nó de um bot só. As seis permissões vêm sempre como itens, com `on`, `off` ou `unavailable` e o motivo.
- P14: em `contacts`, o responsável do grupo vê nome e fim do telefone e que há vínculo, mas não de quem, para não saber de pessoas de outro grupo.
- P14: `simulate` recusa o contato fictício que já esteja vinculado a outra pessoa; senão, quem administra o canal escreveria como ela. A rota só escreve: a resposta do bot é lida na linha.
- P14: as rotas de bloquear, liberar e apagar contato chamam `block`, `unblock` e `forgetContact`, com as assinaturas do plano. Quem as cumpre é o P10. Pela rota, o motivo é sempre `admin`, e liberar não desfaz o pedido da própria pessoa.
- P14: nada está ligado ao servidor. O P7 passa `messengers` a `createStudioHost`, monta `createMessengerRoutes` e dá `studioChanged` ao `changed` do supervisor.

### P9: quem transcreve e o que cada um recebe

Conferido em 2026-12-27 no código (`server/tts/hearing.ts`) e na documentação de cada serviço. São três, escolhidos nesta ordem: Scribe, se a pessoa o escolheu e tem chave própria; DeepSeek, se é a voz configurada; Fish Audio; e, sem ele, Scribe com chave própria.

| Transcritor | Ogg/Opus | Outros formatos | Limite usado | Fonte |
| --- | --- | --- | --- | --- |
| Fish Audio (`transcribe-1-pro`) | sim, sem converter | WAV, MP3, AAC, M4A/MP4, FLAC, Ogg/Vorbis, WebM, MOV; não aceita AMR, AIFF, CAF, WMA nem PCM sem cabeçalho | 12 MiB, nosso | `docs.fish.audio/features/speech-to-text` |
| ElevenLabs Scribe (`scribe_v2`) | sim, por inferência: a página diz “todos os formatos principais de áudio e vídeo”, sem listar o Ogg | os mesmos do Fish, por prudência | 12 MiB, nosso | `elevenlabs.io/docs/api-reference/speech-to-text/convert` |
| DeepSeek ASR | sim, sem converter | só WAV PCM de 16 bits | 8 MiB e 120 s, do serviço | `api-docs.deepseek.com/guides/asr` |

Consequência: a nota de voz que chega em Ogg/Opus nunca precisa de `ffmpeg` hoje. Na entrada, ele só serve ao DeepSeek com outro formato (MP3, M4A, Ogg/Vorbis) e ao AMR. Na saída como nota de voz, é sempre preciso. Nenhum serviço real foi chamado: a aceitação vem da documentação.

O nosso código não aceitava o que a documentação aceita: o DeepSeek recusava tudo que não fosse WAV, e Fish e Scribe mandavam qualquer áudio com o nome `speech.wav`. Os dois pontos foram corrigidos.

### P9: decisões dentro do plano

- P9: `hearingOf(cfg)` devolve o transcritor escolhido, com o que ele aceita, os limites e a chamada. A rota `/api/tts/transcribe` passou a usá-lo e continua só com WAV.
- P9: com o DeepSeek, o conteúdo decide se vai sem converter, porque o tipo `audio/ogg` também cobre Vorbis. Isso não toca a regra de segurança: o leitor do `ffmpeg` sai sempre do tipo que o servidor aceitou.
- P9: o `ffmpeg` lê só arquivo local, recebe só o `PATH` do ambiente e tem 20 s. A entrada vai até 32 MiB. O que passa do limite de bytes ou de segundos é recusado, nunca cortado, para um pedaço não passar por áudio inteiro.
- P9: a falta do `ffmpeg` aparece na hora do uso (`no-converter`), sem sondagem ao ligar. `hear` não lança: devolve o texto ou o motivo. `toVoice` lança `AudioRefused`, e o áudio segue como arquivo.
- P9: não há limite de conversões ao mesmo tempo. Cada uma usa uma thread de decodificação; o limite por contato é do P10.
- P9: com o `ffmpeg` na imagem, os quadros de vídeo de `server/turn-video.ts`, que já o procuravam no `PATH`, também passam a funcionar no servidor.
- P9, combinado com a exec-84a, para quem terminar o passo: a entrada chama `hear` em `messenger-person.deliver`, no lugar de `fileNotRead`. A entrega é tentada até três vezes, então o texto precisa ficar guardado, para não transcrever e pagar de novo. A saída entra em `outbox.ts`, antes de `convert()`, e não em `messenger-reply.ts`; a nota convertida precisa de `ref` próprio, para o reenvio mandar o mesmo arquivo.
- P9: quando o transcritor recusa o formato que a documentação dizia aceitar (400, 415 ou 422), `hear` converte para WAV e tenta uma vez mais. Pedido do Chefe, porque no Scribe “aceita Ogg” é inferência.
- P9: `createMedia(...).take(item)` guarda o que baixou e o que transcreveu junto da mensagem, selado, até a entrega. Assim a nova tentativa e o reinício não baixam nem pagam de novo. Não há coluna nova: é um campo a mais no conteúdo selado de `inbox`.
- P9: falha ao baixar devolve a mensagem para nova tentativa por três minutos; depois ela segue sem o arquivo, com o motivo. Cada download tem dois minutos.
- P9: mensagem que no fim não é de ninguém (apagada antes da entrega, sem quem atenda, recusada de vez) leva junto os arquivos que já tinham sido guardados.
- P9: depois de baixar, o servidor confere de novo se a pessoa ainda tem aquele bot por aquela ligação, porque o download pode demorar.
- P9: sem a permissão de mídia, nada é baixado e a pessoa recebe um aviso fixo. Só com arquivo, não há turno; com texto junto, o bot sabe que veio um arquivo e não foi baixado.
- P9: arquivo e transcrição marcam a conversa como tendo lido de fora, menos a nota de voz da própria pessoa (abaixo). O áudio encaminhado ou anexado é apresentado como fala de alguém desconhecido.
- P9, **nota de voz da própria pessoa, decidida pelo usuário em 2026-12-27** (pergunta e resposta na spec, seção da pessoa vinculada): vale como fala dela. A decisão está só em `bringsOutside`, de `server/host/messenger-person.ts`. O P8 precisa manter toda mensagem de contato como conteúdo de fora, porque a regra é só de pessoa vinculada.
- P9: marca de anexo escrita no texto, na transcrição ou no nome é neutralizada: só é anexo o arquivo que veio. É isso que impede uma linha de abrir o arquivo de outra pelo canal.
- P9: imagem só vai como imagem se os bytes forem PNG, JPEG, GIF ou WebP. Além de 10 imagens ou 40 MB por turno, o resto vai como arquivo comum, para o turno não ser recusado.
- P9: a nota de voz convertida fica selada na linha de `outbox`, com até 4 MB, e some quando a mensagem sai. O reenvio manda o mesmo arquivo. Depois de converter, a saída confere de novo se a mensagem pode sair.
- P9: “nota de voz em toda resposta” fica pronta depois de a resposta sair; agora segue como outra mensagem, para onde a resposta foi. De turno que falhou não vai nota.
- P9, **defeito do P7 corrigido:** a saída abria os anexos com `openAttachment`, que só serve imagem, MP3 e WAV. PDF, planilha e qualquer outro arquivo do bot sumiam sem aviso. Entrou `openStoredFile`.
- P9, **conversão real provada** em 2026-12-27 na VM, com o `ffmpeg` 8.0.1 que o usuário autorizou instalar: WAV, MP3, M4A, AAC, FLAC, WebM e Ogg viram WAV e nota de voz; o que passa dos limites é recusado. A lista de reprodução com nome `.ogg` é recusada; de controle, sem o leitor fixo o mesmo arquivo foi aceito. AMR não foi provado. A imagem usa o `ffmpeg` do Debian bookworm, outra versão, e não foi construída.
- P12: o que se pergunta pelo canal é escolhido pelo que o cartão tem, e não pelo que ele não é: só permissão do motor e pergunta de uma parte. Todo cartão do próprio servidor, também um tipo novo, vai como link para a web. Isso cobre o cartão que liga canal de entrada, como a exec-84a pediu.
- P12: em vez dos ganchos de `request.opened` e `request.resolved`, o módulo ouve as mudanças do `store`. Cartão nasce e se resolve por vários caminhos, e aqueles dois eventos não veem todos. **Ajuste do plano.**
- P12: “curtas” é até 60 caracteres por opção e 1.000 no texto todo; acima disso, link. Pergunta sem opção nenhuma aceita as palavras da pessoa, como na web.
- P12: resposta por botão ou citação só vale se for à pergunta aberta; toque em pergunta antiga não aprova a nova. Texto solto só vale se foi escrito depois de a pergunta sair. Se o relógio do servidor estiver adiantado, uma resposta por texto pode virar mensagem comum.
- P12: quem responde pelo canal age com a autoridade que tem na hora, com o corte da D4. O que esse corte não deixa responder vai como link.
- P12: pergunta respondida depois de o turno acabar abre um turno novo com a marca do canal, e por isso com o corte.
- P12: “sim” gravado em nota de voz é mensagem, e não resposta: só texto e toque respondem.
- P12, limite: se o servidor cair entre responder o cartão e esquecer a mensagem, a mesma mensagem volta e segue como mensagem comum. Não responde a pergunta seguinte, que saiu depois dela.
- P12: o DmzBot próprio nasce sem pedir permissão, então pelo canal só aparecem pedidos de quem escolheu “perguntar”, dos bots que perguntam e as perguntas do próprio bot.
- P4, emenda de 2026-12-28 (convite confirmado na web; pergunta e resposta na spec, seção 5):
  - A pendência fica na própria linha de `messenger_codes`, como a do código. Não há migração.
  - Prazo do sim: 24 horas desde a abertura. **Decisão minha**: o usuário pediu que expirasse, sem dizer quando.
  - A recusa encerra o convite inteiro, e não só aquela conta: o link vazou. A pessoa pode pedir um código na web ou outro convite.
  - A conversa passa ao bot do convite só na confirmação, dentro da mesma transação do vínculo. Se o servidor cair entre os dois bancos, a conversa pode já ter dono sem haver vínculo, e a pessoa confirma de novo.
  - Repetir o sim devolve o mesmo vínculo enquanto ele existir. Serve ao clique duplo e à outra aba.
- Chefe (2026-12-27): a ligação do P14 ao servidor sai do P7 e vai para o P10, que fornece `block`, `unblock` e `forgetContact`.
- P7, corrigido depois da entrega: a mensagem que o servidor reenvia sozinho (troca de motor por cota e retomada depois do login) perdia a marca do canal. O turno repetido voltava a ter a autoridade inteira da pessoa, contra a D4, e a resposta ficava só na web. `sentAgainAs` mantém a marca do canal; mensagem da web continua sem id no reenvio. Repetir ou editar pela web é ato na web e fica como está.
- P7, corrigido depois da entrega: o aviso “não consegui terminar” saía antes de outro motor assumir e responder. O aviso agora espera a troca. Se a mensagem foi reenviada, nada é dito; se espera o login do motor, sai o aviso de espera; se nada mais vem, sai o de falha.
- P7: na web, com canal existente e pessoa vinculada, o que o motor recebe (argumentos, prompt, instruções e configuração das ferramentas) é idêntico ao de antes do canal. A comparação é entre duas pessoas novas de mesma permissão, sem o que nunca se repete: ids, tokens, pastas temporárias e hora. O catálogo do servidor `agents` é função desse ambiente. As listas de `browser` e `data`, respondidas pelo servidor, não foram comparadas à parte.
- P7: com 20 trabalhos abertos, a pessoa é respondida pelo canal sem que nenhum precise acabar.
- P8, **decisão do Chefe (2026-12-28), opção A:** a sessão da conversa de um contato não encerra porque a demanda fechou. Encerra na transferência, no cancelamento por operador e, no P10, no bloqueio ou na remoção.
- P8: não existe na linha única encerramento de sessão por inatividade; as varreduras dela só tratam de quem assumiu a linha e do relógio das demandas. Faltaria uma varredura que encerrasse a sessão de contato sem mensagem nem demanda aberta há um prazo a decidir. O Chefe leva à 82.
- P8: a ligação aberta a desconhecidos é uma automação do tipo `messenger`, cujo responsável é quem a ligou. O mandato é lido da própria ligação e não se dá pela tela de automações.
- P8: `outside: "wait"` vale como recusa em todo turno de contato: comum, despertado pelo servidor ou que publica página. **Decisão minha**, dentro da spec: ninguém responde naquela conversa.
- P8: turno despertado (81) na conversa de um contato tem a autoridade da ligação, e não a da automação ou da pessoa da demanda.
- P8: a nota da própria linha dava 403 `bots.manage`, com um endereço da web que o contato não pode usar. Agora só as notas da linha se gravam, e a recusa não manda o contato à web.
- P8: turno de contato não disputa a vaga do bot e tem o limite de trabalho sem ninguém olhando.
- P8: o texto do contato aparece cercado também na tela do operador, como nos canais de entrada.
- P8: `messengers.db` na versão 4 (`pauses`); a 3 é da 95, já na main.
- P7, segunda parte: cada tipo de conexão registra o que a saída não mostra. Tabela e cartão nunca vão como tais, porque a conversão os troca; anexo depende do que o serviço aceita. A linha guarda o tipo da conexão, e não o canal: canais do mesmo tipo mostram o mesmo, e o nome dado ao canal não vai ao banco das linhas.
- P7, segunda parte: vale quando a mensagem entra na conversa, e não quando fica na fila. Referência que o módulo não conhece não muda nada.
- P7, segunda parte, limite: a nota não olha a permissão de mídia da ligação. Sem ela, o bot só sabe que o arquivo não foi quando a saída o barra.
- P10, lado da linha: `contacts.end(channel, contact, person)` para o turno, descarta a fila da conversa e encerra a sessão em todos os bots do canal, pelo mesmo caminho do cancelamento por operador. Se uma falha, as outras encerram, e quem pediu fica sabendo. Falta chamá-lo no bloqueio e na remoção, depois do P1 da 97.

## Automação com mandato (decidida: opção A, P7-A)

Achado da conferência pedida pelo Chefe, em servidor de teste com motor falso, com o mesmo resultado em todas as rodadas. Nada foi corrigido.

- **Caminho.** Na web, a pessoa dá a uma rotina o mandato `write`. Pelo canal, `trigger` com `update` troca as instruções dela (201, sem cartão), e `run_now` a executa (201). O turno da rotina fez `mcp-servers add` (201); no turno do canal, a mesma chamada dá 403. O mandato fica preso à automação e ao autor, não ao texto.
- **Não passam:** rotina nova pelo canal, que nasce sem mandato (409); ampliar mandato pelo canal, que pede cartão na web; `check-back` (403, mantém o corte); `wait` (403, turno sem autor).
- **Sobra menor:** leituras administrativas, como `mcp-servers tools`, passam em rotina sem mandato.
- **Não testado:** troca de texto de webhook, de app e de canal de entrada com mandato. Pelo código, a regra é a mesma. Webhook novo pelo canal se aplica na hora.
- **Opções levadas ao usuário pelo Chefe:** A (recomendada), a automação guarda que o texto veio do canal e roda com o corte até a pessoa confirmar na web; B, recusar pelo canal mudança em automação com mandato; C, aceitar.
- **Trava:** nenhum canal real antes de a decisão estar implementada (P16).

### P7-A: decisão e escolhas

- **Usuário (2026-12-27, repassado pelo Chefe):** “Prossiga com as recomendações.”, em resposta a três perguntas juntas; vale a opção A. Citação e regra na emenda da ADR 0021.
- Uma marca só (`unconfirmed`) serve ao canal e à linha de item ou evento (caso da exec-82d). A pergunta fica em `server/host/unconfirmed-words.ts`: palavras de mensageiro no turno, turno de evento de fora ou linha de trabalho aberta de fora, inclusive por repasse a sala ou a outro bot (`createTurnLine`, da exec-82d). Linha de pessoa ou de sala não conta; tipo desconhecido conta.
- O corte é o das permissões administrativas. O mandato continua liberando enviar e escrever, como a opção A diz.
- Vale a marca da execução ou a da automação: confirmar não libera a execução que já levava o texto antigo, e marcar alcança a que estava na fila.
- Reenvio: a troca de motor no fim do turno e a retomada depois do login só reenviam pedido da própria pessoa, nunca turno de automação. A troca no começo do turno mantém o id da execução, e o e2e prova o corte com o outro motor.
- Marcado ao lado: continuação depois do limite de uso, quando o turno parado tinha palavras de mensageiro; desfazer uma exclusão devolve a marca; backup leva a marca.
- `wait` não leva autor à execução, e `check-back` guarda a origem com a marca: nenhum dos dois precisou mudar.
- P12 (avisado à exec-84b): o cartão de ligar canal de entrada não pode ser respondido pelo mensageiro sem passar a origem, porque o sim tira a marca.
- A trava de forma do banco dos canais de entrada recebeu valor novo, com a versão 3 mantida: as colunas entram onde faltam e nenhum canal se perde (testado com um arquivo sem elas).
- P7-A, prova regra a regra (2026-12-28): 90 regras desligadas uma por vez; todas têm teste que falha. Pelo menos 25 não tinham teste de unidade que falhasse e ganharam; parte das outras só foi medida depois de escritos os testes novos. O campo `undoes` do `Editor` não fazia nada, porque o desfazer já escreve como bot (`cardEditor`), e saiu. De ponta a ponta: linha de item, sala e outro bot criam automação com a marca; a execução dá 403 até o autor confirmar. A linha não enxerga nem altera automação, só cria.

## P10 e trechos juntos (2026-12-28)

- Ruling (Chefe): “parar” de pessoa vinculada com trabalho em andamento interrompe e explica; com a opção na pergunta aberta, é resposta; senão bloqueia. Contato de fora: sempre bloqueia. Emendado na spec, seção 11.
- Ruling (Chefe): bloqueio do administrador e pedido da pessoa seguem a mesma resposta pendente do usuário ao apagar contato; até lá, os dois são apagados (`forgetBlocks`).
- Ruling: “voltar” sem pedido anterior é mensagem comum. “Parar” repetido sem nada no meio não ganha segunda confirmação; se a pessoa escreveu depois do pedido, ganha.
- Ruling: pergunta que aceita qualquer texto não engole “parar”, como na web; a mensagem segue e interrompe o trabalho.
- Ruling: o texto do aviso de interrupção não diz “de novo”, porque também sai quando o trabalho é interrompido na web. Custo se errado: trocar uma frase.
- Ruling: só o que quem assumiu digita na web vai ao interlocutor. Texto que um bot escreveu a pedido da pessoa, de outro operador ou de outro bot fica só na conversa. Quem não tem nome cadastrado assina “Alguém da equipe”.
- Aberto: conta vinculada a uma pessoa continua vinculada depois de “apagar contato”; o vínculo tem a própria tela.
- Fechado no P15: quando a saída barra o que o operador escreveu, o contrato diz o motivo (`out`); a tela é da 87.
- Ruling: `gate.ts` continua o único lugar que decide o que sai depois de um pedido ou de um bloqueio; o P10 só grava em `blocks` e encerra as sessões.
- Ruling: o registro da 82 (`line_events`) sobrevive à linha e, ao apagar contato, fica: não tem conteúdo nem identificador do contato, só ids internos, tipo, autor e hora.
- A catraca da auditoria dos canais passou a ver `recordAudit`, que escapava dela.

## Apagar contato, decisão do usuário (2026-12-28)

- Decisão do usuário, repassada pelo Chefe: a marca do pedido de parar e a do bloqueio ficam; a pasta de arquivos da conversa sai. Emenda na spec, seção 11.
- Ruling: a marca é a própria linha de `blocks`; não há tabela nova. A 97 (P3) leva as `asked` para o alcance da empresa e acrescenta a referência pelo telefone; as `admin` seguem por canal. Combinado com a exec-95.
- Ruling: a pasta sai mesmo que outra conversa cite um arquivo dela ou trabalhe nela, ao contrário da limpeza de instalações. Custo se errado: a outra conversa perde o arquivo.
- Ruling: a pasta sai antes da conversa, que é o que diz quais arquivos são dela; se não puder sair, nada mais é apagado e a ação pode ser repetida.
- Aberto (Chefe): `runtime.db`, tabela `assignments`, guarda o registro de execução de cada turno com o texto do contato até a poda, 30 dias depois; vale para toda conversa apagada. `messages.db` e `runtime.db` não usam `secure_delete`.

## Releitura das regras da opção A (2026-12-28)

- 101 regras: as 90, mais 11 vindas da 81, do P8 e do #944. Nenhuma das 90 perdeu o teste. D02, D03 e D05 (demanda acordada) não tinham teste que falhasse e ganharam. Tabela em `orquestracao/prova-opcao-a-84.md`.

## P16, prova de quedas: dois defeitos (2026-12-28)

- `crash.test.ts` mata o processo antes de cada escrita, e também depois das que são seguidas de algo fora dos arquivos, da chegada à resposta; `messengers.e2e.test.ts` mata um servidor real em nove pontos, com os três exemplos da spec antes, cada canal com um perfil de capacidade. O repasse entre bots fica para o P11.
- Defeito: a confirmação de “parar” e de “voltar” se perdia, e o “voltar” podia chegar ao bot como mensagem. O aviso do servidor passa a ser gravado na mesma transação que esquece a mensagem.
- Defeito: resposta pronta não saía se o servidor morresse antes de pô-la na fila. Ao ligar, o servidor confere as conversas diretas em que alguém escreveu nas 24 horas anteriores ao último movimento do banco dos canais.
- Ruling: se depois da resposta já existe algo do bot ou um aviso sobre o trabalho dele na fila de saída, ela não é retomada. Custo se errado: silêncio num caso raro, em vez de resposta trocada.
- Aberto: turno que falhou, com o servidor morto antes do aviso de falha: o aviso não é retomado. O mesmo vale para a nota de voz feita depois da resposta, para resposta só com arquivos e para grupos.

## P16, medida de carga (2026-12-28)

`scripts/messenger-load.mjs`, motor falso com turno de 3 s, VM de desenvolvimento com carga entre 41 e 45. Uma rodada de cada, com a VM carregada: é indicação, não número de alvo.

| Contatos | Porta | Cadência | Respondidos | Repetidas | Resposta: primeira, metade, última | Maior silêncio do servidor | Pico de memória | Processos |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | desligada | antes | 20 | 0 | 23 a 25 s | 10,9 s | não anotado | não anotado |
| 20 | desligada | depois | 20 | 0 | 15, 22 e 33 s | 2,1 s | 1.309 MB | 18 |
| 50 | ligada | antes | 50 | 0 | 65, 86 e 118 s | não medido | 1.826 MB | 29 |
| 50 | ligada | depois | 50 | 0 | 15, 64 e 104 s | 3,2 s | 1.017 MB | 13 |
| 50 | desligada | antes | 50 | 0 | 51 a 55 s | não medido | 3.820 MB | 54 |
| 200 | ligada | depois | 200 | 0 | 16, 197 e 449 s | 4,4 s | 1.213 MB | 15 |
| 200 | desligada | depois | 200 | 0 | 15, 107 e 241 s | 3,1 s | 1.495 MB | 21 |

- Ruling: a cadência deixa duas voltas do laço de eventos entre uma conversa e a seguinte. Sem a porta, a última resposta demora mais (33 s contra 25 s), e o servidor atende o resto nesse tempo. Custo se errado: segundos a mais numa rajada.
- Os 200 cabem com e sem a porta, então não há ajuste a propor. A memória é a do motor falso, um processo pequeno: o motor real ocupa várias vezes mais, e a porta existe por causa dele. Nas duas rodadas a VM ficou com mais de 8 GB livres.
- Medida para a decisão sobre o agente de fora (Chefe, 2026-12-28: não tocar, está congelado até o usuário decidir a retirada): `externalPerson` levou 2.157 ms em 20 turnos, cerca de 108 ms por turno. Dentro dele, 926 ms (46 ms por turno) são só de `fromFile`, em `server/host/external-agents.ts`. Vem de um perfil de CPU com 20 contatos, sem a porta e antes da cadência; o perfilador e a carga da VM aumentam os números, que servem como indicação. O custo existe também sem nenhum agente de fora registrado, que é o caso desta medida.
- Ordem do mesmo contato (pergunta do Chefe): `wake` não abre um segundo laço para uma conversa que já tem um (`running`), e o laço espera a entrega terminar antes de escolher a próxima mensagem. A cadência só adia o começo dentro desse laço, então não muda a ordem. “Entregue” é o que `deliver` promete; o fim do turno continua sendo assunto da fila da conversa do bot. O mesmo contato em dois canais são duas conversas, como já eram antes.

## P11 — transferência e ferramenta `messenger` (exec-82a, 2026-12-28)

- Ruling (Chefe): trabalho repassado continua; o texto final do bot antigo vai ao dono atual como informação. Pessoa vinculada lê o resultado na conversa dela com o bot antigo.
- Ruling (Chefe): demanda aberta fecha como `transferred`; a nova guarda `continues` e herda prazo e cobranças. Possível conversão para a troca de dono do P13 da 81, se servir melhor.
- Ruling (Chefe): “assumir” e transferir: só quem assumiu a linha pode transferir; a transferência devolve a antiga, e a nova nasce sem ninguém.
- Ruling: notas não passam entre bots, só o estado final, como dizem a spec, o plano e a ADR 0035; o pedido da tarefa falava em notas.
- Ruling: o resumo é `deterministicSummary`, sem modelo; o plano citava as regras de `server/compaction-summary.ts`. Custo se errado: trocar uma chamada.
- Ruling: bot de setor que não pode ler o antigo recebe só o fato de que o trabalho terminou, sem o conteúdo (`unitWallRefusal`).
- Ruling: a auditoria é gravada antes da troca, no mesmo passo síncrono; sem registro, nada muda.
- Ruling: a ferramenta aparece em conversa que já teve mensagem de mensageiro, não só no turno que responde a uma; fora dele, é recusada. Evita invalidar o cache do catálogo a cada turno.
- Defeito achado pela prova de ponta a ponta: o turno que retoma com a resposta do colega é interno, e o resultado se perdia. Corrigido, com teste.
- Limite fechado na segunda entrega: se o trabalho repassado falhar depois da transferência, o novo bot é avisado.
- Limite fechado na segunda entrega: a contagem de ida e volta fica em `messengers.db` 7.
- Limite fechado na segunda entrega: a sessão reutilizada recebe o estado final na mensagem seguinte.
- Limite: cobrança agendada de demanda que espera um colega, numa conversa já transferida, abre outra sessão na linha antiga; nada dela sai ao contato.
- Achado da exec-81b, corrigido com teste: as marcas do que a conversa leu (inclusive `line`) passam com ela. Antes chegava só a marca de mensageiro, e o que veio de outra linha podia ir para skill ou memória.
- Troca de dono do P13 (resposta da exec-81b): fica encerrar e ligar, porque a troca mantém título e histórico e recusa turno em andamento. Se a demanda nova um dia copiar texto da antiga, as marcas vão junto (`wordsFrom`).

### P11, correção: rota `messenger` retida (exec-82a, 2026-12-28)

- Defeito do P11: a rota interna `messenger` não estava em `HELD_ROUTES`, e a ferramenta estava na classe das que nunca pedem nada. Um turno marcado por conteúdo de fora parava mensagens sem ninguém confirmar. `held-actions.test.ts` ficou vermelho na `main`: a entrega do P11 não rodou `server/host` inteiro.
- Ruling (Chefe): transferir a própria conversa de canal passa; o resto é retido.
- Ruling: sem pessoa no turno, quem decide é o mandato da ligação, como em toda ação retida. Uma ligação autorizada a “escrever” continua parando mensagens a pedido.

### P11, segunda entrega (exec-82a, 2026-12-28)

- Ruling (Chefe): os três limites do P11 se fecham. A versão 7 do `messengers.db` é desta entrega.
- A falha chega por três caminhos: o colega não termina e o bot antigo conta; o turno que leria o resultado falha; o pedido acaba sem turno nenhum. Em todos, uma vez só por mensagem.
- Ruling: um repasse que falhou e que o mesmo bot refez com sucesso não conta como falha.
- Ruling: do turno que falha não vai texto pela metade nem a causa.
- `skill_manage` em servidor real: só o bot pessoal aprende por mensageiro, então a prova passa a conversa do bot do canal, que leu outra linha, para o bot pessoal. A recusa é `serverError.line.readAcross`. Sem a marca, a mesma chamada passa da regra.
- Os três e2e novos foram vistos falhar com cada peça desligada.
- Ruling (Chefe), achado da exec-84a: passagem antes de o resumo existir não espera; a nota diz que não há resumo e manda perguntar. A frase está em `line-intro.ts`, então vale também na passagem dos canais de evento.
- Limite: o aviso de falha guarda em memória o que já disse; um reinício entre dois avisos do mesmo trabalho pode repetir um.

## P15 — o operador responde pelo canal (exec-84b, 2026-12-28)

- Ruling (Chefe): só rota e contrato; a tela é o T21 da 87.
- Ruling: `out` é lido da fila de saída a cada leitura e só vai a quem opera o bot, para a própria pessoa não ler ali que foi bloqueada. Não é gravado na mensagem.
- Ruling: com a sessão encerrada pelo pedido de parar ou pelo bloqueio, a recusa é um 409 com motivo próprio, e nada é gravado: não há conversa aberta onde gravar.
- Ruling: `blocked` separado em `blocked`, `asked` e `blocked-by-them`; o do administrador vem antes, porque a pessoa voltar a escrever não o resolve (pedido da exec-95).
- Ruling: repetir o mesmo `sendId` só reenvia o que nunca entrou na fila, em até um dia, e só enquanto a linha está com quem escreveu. Custo se errado: a pessoa escreve de novo.
- exec-95, sobre `starts`: `reply` não ganha linha, não gasta limite, não espera horário e não depende de `way`. O P13 da 97 passa a barrar a resposta a quem pediu para parar, salvo se escreveu depois e há menos de 24 horas. Ruling (Chefe): para quem nunca pediu para parar, o critério é a sessão, não 24 horas: aberta e assumida, é resposta; fechada, é início.
- Provas: dez defeitos plantados, um por regra; nove pegos na primeira rodada, e o teste do décimo (`isReply`) foi corrigido.

## P16, exemplo de Compras completo (2026-12-28)

- `messengers.e2e.test.ts`: um terceiro fornecedor escreve ao número, Cotações atende e passa a conversa pela rota da ferramenta, e Entregas responde assinando o próprio nome. Entregas recebe a mensagem que motivou a passagem e o estado final da sessão, e não o que se disse antes.
- Limite: o estado é escrito por uma chamada à parte, depois de cada resposta. Se a conversa passar antes de ele ficar pronto, o outro bot recebe só a mensagem que motivou a passagem. O próprio teste caiu nisso enquanto esperava o estado de outra conversa.
- Do P16 falta a prova de áudio com um driver real: [roteiro](prova-de-audio.md). O resto da mudança está no [relatório](report.md).
