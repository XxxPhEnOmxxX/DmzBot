# Ledger — 2026-12-27-95, WhatsApp via QR Code

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-por-qr-code.md`.

| Passo | Estado |
| --- | --- |
| P0a | feito nesta branch: testes vermelhos antes; quatro proteções retiradas uma a uma, e os testes pegaram todas |
| P0b | feito nesta branch: testes vermelhos antes; cinco proteções retiradas uma a uma, e os testes pegaram todas |
| P0c | feito nesta branch: testes vermelhos antes; dez proteções retiradas uma a uma, e os testes pegaram todas |
| P1 | feito nesta branch: a prova de queda sustentou o desenho (abaixo) |
| P2 | feito nesta branch: teste vermelho antes; vinte proteções retiradas uma a uma, todas pegas (uma só depois de o teste ganhar a citação de visualização única) |
| P3 | feito nesta branch, antes do P1: testes vermelhos antes; doze proteções retiradas, todas pegas (uma só depois de o teste ganhar a virada do dia) |
| P4 | feito nesta branch: vermelho antes; 23 proteções retiradas uma a uma, todas pegas (duas só depois de o teste melhorar: telefone apagado na recusa do código e nada gravado antes de parear) |
| P5a, receber | feito nesta branch: testes vermelhos antes; 17 proteções retiradas uma a uma, todas pegas |
| P5b, contato por telefone por dia | feito nesta branch, com a versão 8 do `messengers.db`; 21 proteções retiradas uma a uma, todas pegas |
| P6, enviar | na `main` |
| P7, arquivos e voz | na `main` (#1099) |
| P8, imagem, restaurar e remover | na `main` (#1139) |
| P9, registro, textos e ponta a ponta | **parcial**: ponta a ponta contra o falso e o texto do convite recusado; falta a linha no registro e o aceite do risco na tela (abaixo). A T20 da 87 entrou sem o aviso, o aceite, os textos próprios do WhatsApp e o estado “limitado” com data |
| P10, prova real | só o roteiro (#1189) |
| P11, fechamento | a fazer |

## P9, parte sem tela e sem registro

- `server/messenger-whatsapp.e2e.test.ts`: os três exemplos da spec, convite aberto por outra pessoa, Q41, troca de número pareada por código e a varredura em arquivos, bancos, log, auditoria e backup. A conexão entra no servidor sob teste por `testing/whatsapp-qr-hooks.mjs`, que procura o prefixo `createRegistry([simulated`.
- Retiradas uma a uma: a marca de encaminhada e a conta informada ao núcleo. Os dois casos do e2e caíram.
- Fica para depois: a linha em `registry.ts` (espera a U3 da 94 e a prova; quando entrar, o gancho deixa de acrescentar a conexão, ou o registro recusa o tipo repetido) e “sem o aceite do risco, nenhum código aparece”, que a spec põe na tela e o servidor não exige.
- Observado, sem mudança: o WhatsApp data a mensagem ao segundo, e o núcleo só aceita como resposta a uma pergunta o que foi dito depois do envio dela. Resposta digitada no mesmo segundo vira mensagem comum.

## Decisões e riscos

- Ruling (P0a, A5): o relógio de queda para só durante o pareamento pedido por uma pessoa, e recomeça do zero ao sair dele. A spec dizia “só corre depois do primeiro `on`”: um canal que caiu e que alguém tentou reconectar sem sucesso nunca avisaria. Spec ajustada. Custo se errado: um aviso a mais.
- Ruling (P0a, A2): `unpaired` apaga o que a tentativa criou e guarda só os campos digitados, no núcleo, como `signed-out`. Assim nenhuma conexão precisa lembrar disso.
- Ruling (P0a, A1): o supervisor apaga o que venceu uma vez por hora, além de a cada gravação. Sem isso, canal parado guardaria a cópia vencida até alguém escrever.
- Sem texto novo em `src/locales`: `unpaired` não gera aviso, e o texto da tela é da 87. O canal simulado também não mudou, porque já recusa por qualquer motivo.
- `accounts` e `reconfirmed` nascem vazias e sem uso; são do P0c. O P0c precisa incluí-las em remover canal e em `keepOnly`.
- Versão 4 do banco reservada para o P8 da 84 (`pauses`), combinado com a exec-84a. Quem entrar em segundo renumera.
- Medido na VM com carga perto de 40, 200 bytes por linha: 1 linha, 4,8 ms (p95 7,1); 10 linhas, 5,4 ms (p95 8,9); 800 linhas, 111 ms (p95 132). Listar 800 nomes, 60 ms.
- Risco: 800 linhas seguram o servidor por cerca de 0,1 s. Só se espera no pareamento e na reposição de chaves. O P1 confere com a biblioteca real.
- Ruling (P0b, A4): só o que o bot inicia cede a vez, e só a uma resposta. Resposta em espera de ritmo segura as de trás, para não trocar a ordem do que a pessoa lê. Custo se errado: uma resposta sai mais tarde.
- Ruling (P0b, A4): um `later` comum no meio da espera zera a contagem das 24 horas. Ele gasta tentativa, então o total segue limitado.
- Ruling (P0b, A3): `limited` dura até a conexão dizer `on` sem ele; o núcleo não o encerra pela data. O P3 e o P4 têm de avisar o fim.
- `operations.ts` e `notices.ts` não mudaram: o aviso é do administrador (`messenger-outage.ts`), e o estado já sai por `stateOf`. A exec-84a mexe nesses dois no P8.
- Falta para a 87: a tela do canal mostrar “limitado” e a data de fim.
- Ruling (P0c, A6): `gate.ts`, `who.ts` e `outbox.ts` mudaram, embora o plano dissesse que `gate.ts` não. A reconfirmação vale por canal, e só ali se sabe de qual canal se fala; `personOf` passou a receber o canal. Combinado com a exec-95. Custo se errado: junção com P3 da 97 e P5 da 96.
- Ruling (P0c): `operations.ts`, `route-permissions.ts` e `my-messengers.ts` não mudaram. O sim e o não usam as rotas do convite (`/api/me/messengers/codes/:id`), com `how: "again"`.
- Ruling (P0c, A6): o canal guarda um caderno por conta que já teve, selado. Ir a outro número e voltar devolve o ritmo antigo. Custo se errado: poucos bytes por conta.
- Ruling (P0c, L11): sair do número A, passar por B e voltar a A são duas trocas, e as pessoas reconfirmam em cada uma. “Voltar ao mesmo número não é troca” vale para parear de novo sem outro no meio. Custo se errado: uma confirmação a mais.
- Ruling (P0c): o pedido vale 24 horas, como o convite aberto. Vencido, a próxima mensagem pede de novo. Vínculo refeito à mão por administrador não confirma pela pessoa.
- Ruling (P0c): enquanto não confirma, a mensagem da pessoa não é guardada; o aviso pede para mandar de novo. “Parar” segue funcionando.
- A primeira conta que o canal diz ter não é troca: canal ligado antes desta mudança não pede nada a ninguém.
- P1/P4: a conexão chama `account` antes de `open` resolver, uma vez por abertura, sempre com o mesmo id; a bateria comum cobra.
- Falta para a 87: a tela de perfil dos mensageiros, que mostra convites e confirmações. Até ela existir, o sim só se dá pela rota.
- P1, rede (feita antes da biblioteca, a pedido do Chefe): `whatsapp-qr-net.ts`, testes vermelhos antes; dez proteções retiradas uma a uma, e os testes pegaram todas.
- Achado (P1): o Baileys recebe o agente em **três** opções: `agent` (WebSocket), `fetchAgent` (arquivos e sincronização) e, desde a 7.3.0, `options.agent` (o resto). A linha própria passa o mesmo agente nas três; faltando uma, há saída sem conferência.
- Ruling (P1, rede): só a porta 443, e consulta de nome desistida em 10 s. O Node só encerra um pedido cancelado quando o agente responde. Custo se errado: rede muito lenta cai e religa.
- Dependências (P1): Baileys 7.3.1 e mais 33 pacotes novos, nenhum trocado nem removido; integridade conferida com o registro do npm. As indiretas saíram com a trava de sete dias do pnpm, só para gerar o lockfile.
- **Prova de queda (P1, item 1): sustentou.** Biblioteca de verdade contra o falso, processo morto com `SIGKILL` 20 vezes em cada uma das quatro linhas da tabela da spec (80 mortes, 311 s). Tudo chegou uma vez, o falso nunca recebeu confirmação do que não estava em disco, e ninguém foi chamado a reenviar. No conjunto de testes ficam 2 voltas por linha; as 20 rodam com `DMZ_CRASH_ROUNDS=20`.
- **Falhas com o pedido em voo (P1, item 2): sustentaram** as cinco. Erro fatal e memória esgotada na linha (item 3) derrubam só aquele canal.
- Ruling (P1, diário): a entrada vai **dentro** da transação em que a biblioteca abre a mensagem, e não numa transação por fora, como a spec dizia. Por fora, a biblioteca solta a trava da sessão quando a de dentro acaba, antes da gravação, e outro passo leria a sessão antiga. O encaixe lê o `plaintext` que a transação do `libsignal` devolve, que não é documentado: se mudar numa versão nova, a linha se encerra sem confirmar, e um teste cobre isso. Conferir a cada atualização.
- Ruling (P1): peças a mais que as do plano: `whatsapp-qr-journal.ts` (o diário, no servidor, sem a biblioteca) e `whatsapp-qr-line.ts` (o corpo da linha). Assim `whatsapp-qr.worker.ts` não tem opção nenhuma, e a de outro endereço e outra raiz de confiança só existe na linha dos testes.
- Ruling (P1): o diário guarda a mensagem já decodificada pela linha, em JSON, com a chave e o nome; o servidor não carrega a biblioteca para lê-la. O P2 traduz a partir daí.
- Ruling (P1): sem o cache de chaves da biblioteca. Cada leitura vai ao servidor. Custo se errado: mais idas; o cache pode entrar depois.
- Catorze proteções retiradas uma a uma no P1: treze pegas. A que passou, “não atender linha encerrada”, é segunda barreira: o Node já não entrega mensagem de linha terminada. Ficou no código.
- Medido na VM com carga perto de 45, memória do processo além da base: 1 linha, 88 MB parada e 96 trabalhando; 5 linhas, 398 e 433; 10 linhas, 776 e 833. Abertura: 1,9 s com 1, 4,4 s com 10 abrindo juntas. Parada, a linha quase não usa CPU. Com 14 GB livres nesta VM, 10 cabem com folga; W1 se mantém.
- Medido com a biblioteca real: a reposição de 812 chaves segura o servidor por 0,17 a 0,19 s, no pareamento e quando o WhatsApp avisa que restam poucas.
- Licenças (P1): 34 pacotes, todos MIT, BSD-3, Apache-2.0 ou BlueOak; no Rust compilado do `baileys-core`, também Unicode-3.0 e Zlib. Textos em `third_party/baileys/`.
- Ruling (P3): `may` já conta a mensagem ao liberá-la, sem `sent` à parte: uma queda entre os dois deixaria passar mais que o limite. Custo se errado: mensagem que falhou gasta a vez.
- Ruling (P3): `limits` e `knows` são funções, para valer na hora; relógio que volta desloca o passado; cota de nível 2 sem data é perguntada de novo em 1 h; quem recebeu há mais de 30 dias e nunca escreveu volta a contar como novo.
- Para o P4: a biblioteca responde ao pareamento sem esperar a gravação das credenciais. Uma queda nesse instante deixaria o celular pareado com uma sessão que não existe aqui; resolver lá.
- Para o P5: mensagem recuperada pelo celular, quando a original não abre, chega dentro de uma mensagem da própria conta, que o diário não guarda. Guardar também. A conversa da entrada é o LID; trocar pela conversa do contrato (conta mais LID), para sumir com ela.
- Para o P8: a linha própria entra em `scripts/bundle-server.mjs`, com os arquivos WebAssembly.
- Emenda no P9 (Chefe, 2026-12-28, relatada pela exec-82d): a conferência do modal no Chrome passa à T20 da 87, e o P9 não espera mais o modal. O P9 ganha o texto para quem ainda não abriu a web.
- Regra (Chefe, 2026-12-28): toda troca de versão do Baileys ou do `libsignal` repete as 80 mortes antes de entrar. Conferido até aqui: Baileys 7.3.1, `libsignal` 7.0.1, `baileys-core` 0.6.1.
- Revisão do Chefe (P1): encaixe dentro da transação e os dois arquivos a mais, aceitos; a emenda do P9 é dele. Pendente: repetir as 80 mortes sobre a `main` com o P1 dentro, em hora de carga baixa.
- Ruling (P2, W6): quem chega só com telefone tem uma identidade nova a cada mensagem. Um vínculo feito nela não vale para a seguinte, e quem herdar o número não herda nada. O telefone vai como auxiliar, para bloqueio e “parar”. Custo se errado: um contato por mensagem nesses casos, que devem ser raros depois que o P5 procurar o LID.
- Ruling (P2): reação, voto, fixar, chamada e avisos do protocolo não geram o aviso de “não lida”. Visualização única gera, e nem a legenda dela é lida.
- Ruling (P2): edição ou exclusão só vale para mensagem de quem a mandou, pela chave que veio nela.
- Ruling (P2): a mesma foto ou vídeo em segunda qualidade é ignorada, porque a principal chega à parte.
- Para o P5: edição que chega com uma segunda cifra (`secretEncryptedMessage`) sai como `unreadable: sealed`; a linha precisa abri-la com o segredo da mensagem original antes do diário. `readNews` descarta grupos, que são da 96.
- Para o P7: a referência da mídia (`FileRef`) leva a chave do arquivo e o que é preciso para pedi-lo de novo ao celular.
- Revisão do Chefe (P2): identidade nova para quem chega só com telefone, aceita, com condição: no P5, teto ou poda desses contatos sem vínculo, com teste. O risco está na spec até lá. Edição selada: não vira mensagem nova nem altera a antiga; o bot segue com o texto antigo.
- Prova de queda sobre a `main` (`0c8871902d` mais o P2), 2026-12-28: 80 mortes, 311 s, nenhuma perda, repetição, confirmação antes do disco nem prazo estourado.
- Ruling (P4): nada da sessão é gravado antes de o celular aceitar. A credencial vai ao disco e só então a biblioteca responde ao celular. Para isso a linha troca o ouvinte de `pair-success` da biblioteca por um que grava antes e depois chama o dela; se a biblioteca passar a parear de outro jeito, a linha encerra em vez de seguir sem a garantia.
- Ruling (P4): a conta é informada antes de a credencial ser gravada. Número já aberto em outro canal é recusado ali: não fica sessão, e o celular não chega a listar o aparelho.
- Ruling (P4): código recusado pelo WhatsApp apaga o telefone e mostra o QR Code na mesma abertura. Não pede outro código.
- Ruling (P4): 515 religa por dentro uma vez por minuto; outro antes disso é queda, para a espera do supervisor valer.
- Ruling (P4): a biblioteca não avisa quando o celular pede chave de acesso. O estado é `unpaired`; o texto do P9 cita a possibilidade. Conferir na prova real.
- Ruling (P4): a entrega do diário ao núcleo já está ligada, porque o fim da sessão depende dela. O P5 acrescenta a procura do identificador, a edição selada e o teto.
- Decisão do Chefe (P4, núcleo): `banned` também apaga a sessão, com registro na auditoria (`agents.messenger-banned`, sem conteúdo). O que foi digitado fica, como o token; a conexão do Telegram nunca diz `banned`. Por isso o ramo não foi separado por canal. Se o servidor morrer antes de apagar, a partida seguinte termina. A auditoria fica em outro banco: morrer entre os dois repete a linha, nunca a perde.
- Para o P6: `send` ainda responde `later`. Durante um 515 o estado segue `on`, então o envio precisa esperar a linha voltar.
- A exec-84a assumiu a 95 no lugar da exec-86c, a partir do P4.
- Achado (P5a): se a consulta do identificador oculto falha ou não responde, a biblioteca recusa a mensagem ao WhatsApp, e ela se perde. A linha passou a tratar isso como “não se sabe quem é”, com prazo de 10 s. Teste: a mensagem chega como de desconhecido e só é confirmada depois de guardada.
- Ruling (P5a): a procura do identificador é a da própria biblioteca, que abre a mensagem já com o LID. A linha só o aproveita.
- Ruling (P5a): o segredo de uma mensagem é gravado junto com ela. A biblioteca só o gravaria depois; uma queda no meio deixaria a edição sem abrir. Vence em 30 dias (U5d) e sai com a conversa.
- Ruling (P5a): a edição selada é aberta na linha, antes do diário, pela função da biblioteca, que confere se quem edita é quem escreveu. A que não abre fica no log como `sealed` e não muda nada.
- Ruling (P5a): a mensagem que não abre é anotada na sessão por 14 dias, o prazo em que a biblioteca ainda a pede ao celular. O aviso de 2 minutos sobrevive a reinício e sai uma vez. Visualização única cai na mesma regra.
- Ruling (P5a): conteúdo recuperado só é aceito do próprio número, e leva o autor e a hora que a mensagem original trazia. Custo se errado: a recuperada que chega depois de 14 dias aparece com o que o celular disser dela.
- Ruling (P5a): mensagem de grupo não é aberta; o grupo é dito uma vez por abertura, como `joined`, e fica pendente. O resto é da 96.
- Ruling (P5a): a entrada do diário e o segredo levam a conversa do contrato (conta mais LID), para sumirem com ela.
- A prova de queda passou ao caminho inteiro: conexão, diário e entrada do núcleo, até o bot. Na versão curta, 2 mortes por linha, sustentou. As 80 mortes nesse caminho ainda não rodaram.
- Ruling (P5b, Chefe): contato do dia não vincula, como a W6 já dizia; a condição de vínculo até o fim do dia caiu. `Sender.passing` marca quem o serviço não disse quem é, e a recusa fica em `identity/messenger-people.ts`.
- Achado (P5b): uma thread do Node não acompanha a troca de `TZ` do processo principal (medido). O dia é calculado sempre no servidor, em `onDay`; na linha, a conversa apagada deixaria sobras depois de uma troca de fuso.
- Ruling (P5b): apagar ou editar depois da meia-noite uma mensagem de antes, por quem só tem telefone, cai na conversa do novo dia e não altera a anterior. Custo se errado: a edição tardia de um desconhecido não chega.
- Ruling (P5b): o “pare” continua valendo pelo telefone (97), também para quem herda o número. É o lado fechado, e “volte” o desfaz.
- Para o P6: não enviar a uma conversa só de telefone cujo dia já passou, porque o número pode ser de outra pessoa.
- Ruling (P5b): a junção vem com a primeira mensagem que traz o identificador e `aliases`. Contato, dono, pergunta aberta, recados, contagem do que o bot iniciou e bloqueio do administrador passam ao estável, numa transação só. A conversa do dia continua, agora do contato estável; as mensagens dela não mudam de lugar, para que uma entrega repetida seja reconhecida.
- Ruling (P5b): só se junta quem o serviço não havia identificado (`passing`). Sem isso, um alias tomaria um contato conhecido.
- Ruling (P5b): se o telefone voltar a escrever sem identificador no mesmo dia, é de novo um desconhecido, e se junta na próxima vez. O contrário faria o telefone falar pela pessoa vinculada.
- Ruling (P5b): a linha do bot fica com a referência com que nasceu, e a busca passa pelas antigas (`contact_refs`). Assim não há escrita em dois bancos que uma queda possa partir. Custo se errado: a linha mostra a referência antiga a quem a ler sem `contact-refs.ts`.
- Achado (pedido do Chefe de testar o bloqueio): quem o administrador bloqueou pelo identificador estável e chegava só pelo telefone passava como contato novo, sem bloqueio. Corrigido em `blocks.ts`.
- Ruling (bloqueio, confirmado pelo Chefe em 28/12, por delegação, com a condição de a lista dizer `barredBy: "phone"` e de o herdeiro receber o mesmo que qualquer bloqueado): para quem o serviço não identifica, o bloqueio do administrador vale também pelo telefone, como o “pare”. Quem é identificado responde só por si. Custo se errado: quem herda o número e chega sem identificador fica bloqueado até ser identificado ou desbloqueado.
- Ruling (bloqueio): desbloquear apaga também as referências antigas e o telefone; sem isso, a próxima junção bloquearia de novo. `barred` agora tem teste próprio.
- Ruling (P6): depois de um 463 com trava ativa, só a conversa recusada espera a data; as outras respostas seguem, e a espera acaba se a pessoa escrever. Custo se errado: uma tentativa a mais por conversa durante a trava.
- Ruling (P6): 463 com trava inativa é falta da prova da conversa, que a biblioteca pede sozinha: nova tentativa em 1 minuto, sem estado `limited`. Trava ou cota sem data: 1 hora, e a cota é perguntada de novo a cada hora.
- Ruling (P6): o cache de reenvio da biblioteca foi neutralizado, porque devolveria a mensagem a quem pedisse, sem passar por `mayResend`. O gerenciador continua ligado, para não mudar o reenvio do P5a.
- Ruling (P6): conversa só de telefone de dia passado é `refused: gone`, e a cópia também não é devolvida.
- Achado (P6): ninguém no núcleo chama `connection.show`. “Digitando” enquanto o turno roda não está ligado; o desconto do tempo já mostrado está pronto e testado na conexão.
- Achado (gate de 29/12 e exec-84b): o diário não riscava a mensagem se a conexão começasse a fechar durante a gravação no núcleo. Só aparecia quando a thread fechava antes de o núcleo terminar. Na main pura, 4 falhas em 6; com a espera de 700 ms no teste, 5 em 5; com o conserto, nenhuma em 5.
- O núcleo reconhece a repetição pelo id por 30 dias, e o envio ao bot a reconhece de novo pelo `sendId`. Sem o conserto, só um canal fechado por mais de 30 dias logo depois da corrida passaria pela primeira barreira.
- Prova de queda: matava o servidor entre a entrega ao bot e o esquecimento no intake, e não reconhecia a repetição pela chave. Medido: 9 repetições em 5 rodadas, todas com a mesma chave. No servidor real esse instante tem teste em `messengers.e2e.test.ts` (“given, and not known to be”), agora também para uma pessoa vinculada.
- Entrega dupla ao bot, as duas barreiras provadas uma a uma (pedido do Chefe): a do mensageiro (`messenger-person.ts`), por `messenger-person.test.ts`; a do envio (`acceptDirectSend`, `index.ts`), por `send-twice.e2e.test.ts`. Sem uma, a outra segura; sem as duas, o servidor real entrega duas vezes, e `messengers.e2e.test.ts` acusa.
- A do mensageiro não é só redundância: age antes de baixar os arquivos de novo. A do envio recusa com 409 o mesmo id com outras palavras. Para o mensageiro, a do envio é a segunda rede; para a web, é a única.
- Ruling (digitando, combinado com a exec-84b): um ponto de chamada, `messengerHost.turnStarted`, no `turn.started`. O fim não é avisado: a cada volta o sinal pergunta por `liveTurns` se o turno ainda é aquele.
- Ruling (digitando): para enquanto o bot espera a pessoa. O teste no servidor real mostrou que sem isso ele aparecia durante a pergunta. Só conta o que foi perguntado depois da última mensagem da pessoa.
- Ruling (digitando): sem limite de duração; vale enquanto o turno rodar. Custo se errado: num turno de horas, um pedido a cada 4 segundos ao serviço.
- Para ligar o grupo (quem entrar por último, 95 ou 96): exigir `callers.of(key)` com `reach` diferente de `nobody`, tirar o filtro `kind = 'direct'` de `placesOf`, e renovar mais devagar ali.
- P7: feito (870a4fd00d e seguintes). Rede e cifra no thread (`whatsapp-qr-media.ts`), entrega no servidor (`whatsapp-qr-files.ts`), um pedaço por vez. Prova: `whatsapp-qr-media.test.ts`, 16 casos, com a biblioteca, o thread e o agente de verdade contra o falso; cada proteção retirada deixa um teste vermelho.
- Ruling (P7): a mensagem é montada aqui, e não pela função pronta da biblioteca, que gravaria imagem e áudio abertos no disco. Custo: imagem sem miniatura e nota de voz sem o desenho da onda.
- Ruling (P7): conteúdo alterado, endereço recusado e recusa do celular são definitivos; queda, demora e silêncio do celular são tentados de novo pelo núcleo, por até 3 minutos. Custo se errado: um arquivo que voltaria é dado como perdido.
- Ruling (P7): `soundAlone` é declaração opcional nova em `MessengerAbilities`. Sem ela, a nota de voz assinada seria recusada.
- Ruling (P7): a duração da nota de voz é a de `oggOpusSeconds`, que já existia.
- Falta provar no real (P10): se a imagem sem miniatura incomoda, e se o WhatsApp responde 404 ou 410 a arquivo apagado.
- P8: imagem (1457dea311) e restaurar (d0d35f759f) feitos; remover a seguir.
- Ruling (P8): a linha é empacotada sozinha, sem pedaços divididos com o servidor, porque a biblioteca procura o WebAssembly ao lado do arquivo que a contém. Custo: cerca de 5,7 MB de arquivo e 2,6 MB de WebAssembly na imagem.
- Ruling (P8): comando próprio, e não mais um efeito de `identity sessions revoke --all`: quem encerra as sessões das pessoas por segurança não quer desligar o WhatsApp. Não pede a chave do selo, que poderia voltar depois.
- Ruling (P8): remover usa um caminho só, ligado, desligado ou caído: fecha a conexão e abre a linha só para sair. Custo: uma reconexão, de até 10 segundos, na remoção.
- Ruling (P8): a saída conta com a resposta do WhatsApp ou com o encerramento 401. A função pronta da biblioteca não espera resposta e diria que saiu sem saber.
- Limite (P8): canal removido com o servidor caindo no meio tem a sessão apagada na subida, sem tirar o aparelho e sem aviso.
- Falta provar no real (P10): como o WhatsApp responde ao pedido de saída do aparelho.
- Ruling (P8, do Chefe, com a exec-98): `signOut?` recebe o motivo, `removed` ou `disabled`, e também os segredos, antes de serem apagados. O do QR Code só age em `removed`. Falha ao desligar fica no log; ao remover, vira aviso na tela. O campo `call` entra com a 98.

## Janela de conectar e nó (31/12, 2026-12-27-94 e -95)

Delegação do usuário (31/12 00:05 UTC, citação literal): "Todas recomendações" e "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto".

- Decisões do usuário, pelas recomendações do preparo: aviso do disco na janela; canal de teste por último, "Canal de teste"; aviso e aceite do risco a cada pareamento; o servidor recusa sem aceite e registra na auditoria; passo a passo, motivo da recusa e "Conectado como @nome" a quem administra; "limitado até" a quem vê o canal; aviso ao afrouxar limite e recusa de número inválido; ajuda do telefone e chave de acesso.
- Decisão do Chefe por delegação de 31/12: protótipo liberado, textos aprovados (a chave de acesso como possibilidade, sem afirmar); os quatro limites num bloco recolhido "Limites de envio", que abre quando um valor difere do padrão ou é inválido; o aviso de afrouxado sob cada campo; texto sem data para a limitação.
- Decisão do Chefe por delegação de 31/12: o aceite vai como detalhe `risk: accepted` em `agents.messenger-changed`, sem telefone no detalhe.
- Ruling: o aceite é pedido em todo pedido de conectar, porque é o único caminho que pode gerar código; "Começar de novo" volta aos campos em vez de parear sozinho.
- Ruling: o tipo declara o risco (`risky`) e cada limite (`limit`); a janela e a rota não conhecem o serviço.
- Nota da revisora, acertada pelo Chefe: a janela desmarca o aceite a cada pedido de conectar (`19cd50e2b3`), inclusive na volta por “sem câmera” e depois de um pedido recusado.
- Anotado, sem mudar: não há teto ao afrouxar um limite (só piso e aviso), e quem administra recebe o telefone inteiro da conta em `address`. O teto vai ao usuário como opção.
