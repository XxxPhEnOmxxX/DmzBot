# Spec — Canais C4: grupos (2026-12-27-96)

**Aprovada em 2026-12-28 pelo Chefe, com as emendas pedidas.** G1 e G3 a G14 foram aceitas pelo Chefe como recomendadas, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). U1 a U4 aceitas pelo usuário em 2026-12-28 ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). [Plano](../plans/2026-12-27-canais-em-grupo.md) aprovado em 2026-12-28. O que o código entrega e o que falta está no [relatório](../../../../.superpowers/sdd/2026-12-27-96-grupos/report.md).

Mudança [2026-12-27-96](../../../changes/registro/2026-12-27-96.md). ADRs: [0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) (linha e público), [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) (canais), [0022](../../../architecture/decisions/0022-conteudo-de-fora.md) (conteúdo de fora) e [0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) (mandato). Base: as specs da [84](2026-12-27-nucleo-do-modulo-de-canais.md), da [94, Telegram](2026-12-27-canal-do-telegram.md) e da [95, WhatsApp](2026-12-27-canal-do-whatsapp-por-qr-code.md). Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I).

O código foi lido no commit `8cba9a018f`, com o banco de canais na versão 3.

**Palavras.** *Grupo* é sempre o grupo de conversa do WhatsApp ou do Telegram. O agrupamento de bots é *equipe* ou *setor*. *Sala* é a conversa de várias pessoas dentro do DmzBot. *Membro* é quem está no grupo; *pessoa vinculada* é o membro que ligou a conta do mensageiro à conta dele no DmzBot.

## Perguntas

### Já respondidas

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Que modos existem? | Chamado: só lê e responde quando mencionado; é o padrão. Acompanha: lê tudo como contexto e só fala quando chamado. Atua: lê tudo e fala por iniciativa, conforme as instruções. | Q18 |
| Quem liga o bot ao grupo e escolhe o modo? | O administrador, para bot da organização; o dono, para bot pessoal. | Q19 |
| Onde? | Só no Studio, na web. Nunca pela conversa. | N3 |
| E o grupo novo? | Aparece como nó pendente. Ninguém lê nem responde nele até alguém decidir. | Q35 |
| O grupo sabe que o bot lê? | Em Acompanha e Atua, o bot se apresenta ao entrar e diz que lê as mensagens. | Q19 |
| Quem pode mandar o bot agir? | Só pessoa vinculada e com permissão. Com os demais, ele só conversa. | L1 |
| O que é pessoal pode aparecer? | Não. Nem memória nem ferramentas do dono, mesmo a pedido dele ali. O bot oferece continuar no privado. | Q5 |
| Onde fica o que o bot lê? | Na linha isolada daquele grupo. Nunca vira memória pessoal, skill ou instrução. | Q18, L2, I2 |
| Quem lê a linha do grupo, em bot da organização? | Só o operador. | 82, D4 |
| Com que ritmo lê? | Em lotes, por tempo ou quantidade. Responde na hora só quando chamado. | L7 |
| Quem atende num canal com vários bots? | O bot atribuído ao grupo; depois o mencionado pelo nome; depois o padrão do canal. | Q25 |
| O bot assina? | Sim, em número compartilhado por vários bots. | L8 |
| Um operador pode assumir? | Sim, pelo Studio. Enquanto assume, o bot só observa. | L9 |
| Os limites de proteção do número atrasam a resposta? | Não. Valem só para o que o bot inicia. | Q33, I1 |
| Bot pessoal participa? | Sim, com número próprio. Nasce com todas as permissões, menos administrar grupo. | Q39, Q40 |
| Quais modos de conexão entram em grupo que já existe? | WhatsApp por QR Code e Telegram. A API oficial só vê grupos criados por ela e fica na 98. | Q29 |
| Um canal real pode ler gente de fora com o disco sem conferência? | Não. A regra decidida na 94 para contato externo vale igual para membro de grupo. | 94, U4 |

### De desenho, decididas pelo Chefe em 2026-12-28

A G2 toca a ADR 0034 e foi para o usuário, como U4, que a aceitou.

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| G1 | De quem é a linha do grupo? | **Do par bot × grupo**, com origem `group` e público `subject:<linha>`, como a 82 já prevê. Não é sala, não é de quem adicionou o bot e não se junta à linha de nenhuma pessoa. |
| G3 | O que a pessoa vinculada pode usar do bot dentro do grupo? | **Só as conexões do bot marcadas para aquele grupo**, e nenhuma vem marcada. Marcar é autorizar que o resultado apareça para todos ali (seção 5). |
| G4 | Membro não vinculado pode fazer o bot consultar um sistema ligado? | **Não.** L1 diz “só conversa”: ele recebe o que o bot sabe por instruções, skills e memória comum, como um contato externo. |
| G5 | Em Atua, o que o bot faz por iniciativa? | **Só fala.** Agir sem ninguém pedir é gatilho com mandato, da [99](../../../changes/registro/2026-12-27-99.md) (Q38). |
| G6 | Mais de um bot no mesmo grupo e canal? | **Um só em Acompanha ou Atua.** Os outros, só em Chamado, pelo nome. Dois bots lendo tudo dobram a guarda de conversa alheia e podem conversar entre si. |
| G7 | O que fazer com áudio e arquivo em Acompanha e Atua? | **Nota de voz é transcrita**, porque em muitos grupos ela é a conversa. **Imagem e documento** ficam anotados pelo tipo, e só são abertos quando alguém chama o bot e responde a eles. |
| G8 | Qual é o tamanho do lote? | **50 mensagens ou 30 minutos** desde a primeira não lida, o que vier antes, ajustável por grupo. Números nossos. |
| G9 | Com que frequência o bot fala por iniciativa, em Atua? | **No máximo 4 vezes por hora por grupo**, com a espera de 30 a 60 s da Q33. No Telegram, o mesmo teto. |
| G10 | Como evitar conversa sem fim com outro robô no WhatsApp, onde ele parece uma pessoa? | **Depois de 10 respostas seguidas ao mesmo membro não vinculado em 10 minutos**, sem outra pessoa no meio, o bot para de responder a ele por uma hora e avisa o responsável pelo grupo. Não é limite de gasto nem de resposta comum. |
| G11 | Um membro pede ao bot, no grupo, para parar de falar. O que vale? | **Atua deixa de falar por iniciativa ali** até alguém autorizado retomar, e o responsável pelo grupo é avisado. O modo não muda, porque configuração é só na web (N3), e quem chamar o bot segue tendo resposta. |
| G12 | O contrato das conexões pode ganhar seis acréscimos? | **Sim** (seção 10). Todos são opcionais ou novos, e vão antes, com o canal simulado, como na 94 e na 95. |
| G13 | Mostrar os grupos em que o número do WhatsApp já estava antes de conectar? | **Sim, quando quem pode autorizar pedir** “procurar grupos”. Nada é guardado dos que não forem escolhidos. O Telegram não oferece essa lista. |
| G14 | “Administrar grupo” (adicionar e tirar gente, mudar nome) entra aqui? A tabela da 84 aponta para a 96. | **Não.** O pedido da 96 não traz nenhuma ação dessas, e tirar alguém de um grupo atinge terceiros. A permissão continua indisponível, com o motivo, até uma mudança própria. |

### Do usuário

**Respondidas em 2026-12-28:** o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A última coluna fica como histórico.

| Nº | Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- | --- |
| U1 | Por quanto tempo guardar o que o bot lê de pessoas de fora num grupo? O grilling deixou esta aberta. | **30 dias, nos três modos**, e depois apagar sozinho. Vale para o que ele acompanha e, em Chamado, para o que um membro não vinculado escreveu: a mensagem que chama o bot e a que ela cita. O que uma pessoa vinculada escreveu ao bot segue as regras da linha, sem prazo. As anotações do bot sobre o grupo ficam até alguém apagar o grupo. Trinta dias bastam para retomar um assunto do mês; sem prazo, acumula-se conversa de quem não escolheu ser guardado. | Acompanha e Atua não ficam disponíveis. Chamado funciona e guarda o que leu **sem apagar nada**, também de quem não se vinculou. |
| U2 | Aprovar o botão “apagar grupo”, que apaga conversa, anotações e identificação depois de uma confirmação? É exclusão de dados. | **Sim**, para quem autoriza o grupo, como já existe para contato externo. Tirar o bot do grupo, sozinho, não apaga nada. | O botão não existe. Dá para tirar o bot do grupo e desligar a leitura. |
| U3 | Fazer a prova final em dois grupos de teste seus, um no Telegram e um no WhatsApp? É serviço real. | **Sim, no fim**, com o bot de teste da 94, o número descartável da 95 e só pessoas que saibam do teste. | Só os serviços falsos, locais. |
| U4 | Num grupo do seu bot pessoal, quem pode ler o que ele guardou? A regra de hoje (ADR 0034) só deixa o operador ler, e bot pessoal nunca tem operador. | **O dono, na web.** É ele quem autoriza o grupo e responde pelo bot. Sem isso, ninguém pode conferir o que foi guardado. | O desenho segue a recomendação, mas a nota na ADR não é escrita e a leitura não é ligada: ninguém lê pela web a linha de grupo de um bot pessoal. |

## Objetivo

Um bot participa de um grupo que já existe, com o alcance que alguém autorizado escolheu. Quem está no grupo sabe o que ele lê. Nada de uma pessoa aparece diante das outras.

**Três exemplos, de processos diferentes:**

- *Obra (Atua).* O engenheiro, o mestre e dois fornecedores usam um grupo do WhatsApp. O bot lê o dia em lotes e, às 17h, percebe que a entrega de cimento combinada de manhã não foi confirmada, e pergunta no grupo. O fornecedor, que não tem conta, responde. O bot conversa com ele, mas não registra o pedido no sistema: quem pede isso é o engenheiro, vinculado, e a confirmação chega na conversa direta dele.
- *Condomínio (Chamado).* Num grupo do Telegram, uma moradora menciona o bot e pergunta o horário da piscina. Ele responde pelo regulamento que conhece. O resto da conversa não é guardado.
- *Pesquisa de campo (Acompanha).* Cinco pesquisadores trocam achados num grupo. No fim da semana, a coordenadora, vinculada, chama o bot e pede as divergências entre os relatos. Ele responde ali. Quando ela pede “compare com as minhas anotações”, ele diz que isso é só na conversa direta com ela.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta contra o Telegram e o WhatsApp falsos, com motor falso.
2. Num grupo pendente, recusado ou em que o bot não está mais, nenhum texto é gravado e nenhum turno roda.
3. Em Chamado, mensagem que não chama o bot não chega a nenhum arquivo do servidor.
4. Em Acompanha e Atua, nada é lido antes de a apresentação ser aceita pelo serviço.
5. Num turno de grupo, memória, conta, arquivo e conversa direta de qualquer pessoa são inacessíveis, inclusive os de quem pediu.
6. Nenhum pedido de membro não vinculado executa ação nem consulta sistema ligado.
7. Nenhum cartão, pedido de confirmação, código ou link de revisão sai num grupo.
8. O modo só muda por operação da web, com permissão e registro na auditoria.
9. Bot removido do grupo: nada mais sai para lá, nem o que já estava na fila.
10. Fora das conexões, nenhum arquivo do núcleo cita o WhatsApp ou o Telegram.

## Escopo

**Entra:** autorização e modo por grupo; leitura, menção e resposta; lotes; apresentação; quem atende; fala por iniciativa em Atua; saída, remoção, volta e troca de identificador; os acréscimos do contrato, no simulado, no Telegram e no WhatsApp; as operações que o Studio usa.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| telas: nó do grupo, janela, conversa de teste | [87](../../../changes/registro/2026-12-27-87.md); aqui ficam as operações e os textos |
| bot que escreve primeiro a uma pessoa; recado de desconhecido ao bot pessoal | [97](../../../changes/registro/2026-12-27-97.md) |
| API oficial, com grupos criados por ela | [98](../../../changes/registro/2026-12-27-98.md) |
| gatilhos: palavra no grupo, pessoa nova, ação sem ninguém pedir | [99](../../../changes/registro/2026-12-27-99.md) |
| administrar grupo | mudança própria (G14) |
| tópicos de fórum do Telegram, comunidades e canais do WhatsApp, enquete e reação enviadas | depois; mensagem de tópico é tratada como do grupo |

**Travas.** Depende da 84 (contato externo P8, bloqueio P10, transferência P11, operador P15), da conexão da 94 e da conexão da 95. A parte comum, no canal simulado, pode andar sem as conexões, depois da 84.

## O que os serviços oferecem em grupo

Conferido em 2026-12-28. Telegram: ctx7 (`/websites/core_telegram_bots_api`) e as páginas [Features](https://core.telegram.org/bots/features), [FAQ](https://core.telegram.org/bots/faq) e [Bot API](https://core.telegram.org/bots/api). WhatsApp: ctx7 (`/whiskeysockets/baileys`), o [guia de grupos do Baileys](https://github.com/WhiskeySockets/Baileys/blob/master/docs/features/groups.mdx) e o código da biblioteca. As consultas não levaram dado do projeto.

| Assunto | Telegram | WhatsApp por QR Code |
| --- | --- | --- |
| O que chega | Com o modo de privacidade, que é o padrão: comandos dirigidos ao bot (`/x@bot`), comando geral se o bot foi o último a escrever, respostas a ele e mensagens de serviço. Administrador ou sem esse modo: tudo, menos mensagens de outros bots. | Tudo, sempre. O número é um membro como outro qualquer. |
| Menção | A lista do modo de privacidade não cita `@bot` solto; outro trecho da Bot API diz que menções chegam. **A prova real decide.** Vem marcada em `entities`. | Vem marcada na mensagem, com o identificador de quem foi mencionado. |
| Saber se vê tudo | `getMe` traz `can_read_all_group_messages`; o papel no grupo vem em `my_chat_member`. | Não se aplica. |
| Mudar o modo de privacidade | No BotFather, e o bot tem de sair e entrar de novo. Desde a versão 10.5 há também `setMySettings`. | Não se aplica. |
| Entrar | `my_chat_member`. | `groups.upsert`, para grupos em que o número foi posto. |
| Sair ou ser tirado | `my_chat_member`. O bot sai com `leaveChat`. | `group-participants.update` com `remove`; `groups.delete` se o grupo acabou. Sai com `groupLeave`. |
| Suspenso, ou só administradores escrevem | O papel do bot traz as restrições. | `groups.update` com `suspended` ou `announce`. |
| Troca de identificador | Grupo que vira supergrupo muda de id: `migrate_to_chat_id` e `migrate_from_chat_id`. | Não documentada. |
| Membro sem pessoa por trás | Administrador anônimo e canal vêm em `sender_chat`. | Não documentado. |
| Identidade | Id do usuário. | Quase sempre LID, o identificador oculto; o telefone pode vir ao lado. |
| Ritmo | 20 mensagens por minuto por grupo; acima disso, erro 429. | Sem limite publicado. |
| Enviar | Uma chamada. | Precisa da lista de participantes para cifrar. A documentação recomenda guardá-la em memória e renová-la pelos eventos. |
| Listar os grupos da conta | Não há. | `groupFetchAllParticipating`. |

**Dois cuidados do WhatsApp.** A biblioteca reconhece “fui eu que entrei ou saí” só pelo telefone, e o próprio código anota que falta fazer o mesmo pelo LID; a conexão compara os dois. E o número recebe e decifra tudo o que passa no grupo, mesmo em Chamado: o serviço não sabe entregar menos. O que garantimos é o que se faz depois (seção 3).

## Design

### 1. Autorizar um grupo

O bot entra num grupo de um jeito só: alguém de lá o adiciona. Isso não autoriza nada.

| Estado do grupo | O que o bot faz | Como se chega |
| --- | --- | --- |
| **pendente** | nada: não lê, não responde, não se apresenta | foi adicionado, ou voltou depois de sair |
| **ativo** | o que o modo permite | alguém autorizado escolheu bot e modo |
| **parado** | nada | quem autorizou parou, ou perdeu a permissão |
| **recusado** | sai do grupo; posto de novo, fica em silêncio, sem novo aviso | alguém autorizado recusou |
| **fora** | nada; o histórico fica | o bot saiu, foi tirado ou o grupo acabou |

**Quem decide:**

| Canal | Autoriza, muda o modo, para, recusa | Só vê |
| --- | --- | --- |
| da organização ou de um setor | quem tem `connectors.manage` | o responsável do setor, nos canais dele |
| pessoal | o dono, com `connections.own` | ninguém mais |

Não autorizam: quem adicionou o bot, o administrador do grupo no mensageiro e o próprio bot. Uma pessoa vinculada também não, a partir do grupo ou da conversa direta (N3).

**O que se escolhe:** o bot, o modo, as conexões do bot que podem ser usadas ali e como (G3, seção 5), e o tamanho do lote. A ligação do bot com o canal precisa da permissão `groups`. A tela mostra antes: o nome do grupo como dado de fora, se o serviço deixa ler tudo, e que qualquer membro lê as respostas.

**O responsável pelo grupo** é quem o ativou, e fica gravado. Se perde a permissão ou a conta, o grupo passa a **parado**. Num canal da organização, outra pessoa autorizada o reativa em nome próprio. Num canal pessoal, só o dono pode. É a regra das automações (ADR 0021, item 5).

**Quem recebe cada aviso.** O canal já sabe a quem avisar de uma queda: quem o cadastrou ou, se essa pessoa não pode mais vê-lo, quem administra canais. Num canal pessoal, só o dono, e ninguém no lugar dele.

| Aviso | Canal da organização ou de setor | Canal pessoal |
| --- | --- | --- |
| grupo novo, pendente | quem o canal já avisa | o dono |
| bot tirado do grupo, ou o grupo acabou | o responsável pelo grupo; se não pode mais, quem o canal já avisa | o dono |
| pediram silêncio; conversa sem fim | igual ao anterior | o dono |
| responsável perdeu a permissão; grupo parado | quem o canal já avisa | o dono, se a conta dele segue ativa. Com a conta desativada, ninguém: o grupo está parado, e quem administra canais não fica sabendo que ele existe |
| apresentação não saiu, ou o serviço não deixa ler tudo | na tela, a quem ativou | na tela, ao dono |

O responsável do setor vê os canais dele, mas não recebe aviso do que não pode resolver.

**Avisos de grupo pendente.** No máximo um por canal por dia, com a contagem. Qualquer um pode pôr um número em grupos, e isso não pode virar enxurrada.

**Decisão do Chefe, 2026-12-28.** Nenhum grupo pendente fica mais de um ciclo sem constar num aviso: os que chegam depois do aviso do dia vão, acumulados, no do dia seguinte, mesmo que nenhum outro chegue. Continua sendo um aviso por canal, e não por grupo. O pendente aparece na web na hora, independente do aviso.

A decisão mora no `identity.db`, porque dá acesso: tabela nova, por canal e grupo, com bot, modo, conexões e como cada uma foi marcada, responsável e revisão. A auditoria é gravada na mesma transação, sem o nome do grupo.

### 2. Os três modos

| | Chamado | Acompanha | Atua |
| --- | --- | --- | --- |
| Lê | só o que chama o bot, e a mensagem a que ele foi apontado | tudo, a partir da apresentação | tudo, a partir da apresentação |
| Fala | quando chamado | quando chamado | quando chamado, e por iniciativa |
| Guarda | o que leu e o que respondeu | as mensagens do grupo, pelo prazo de U1, e anotações | igual |
| Apresentação | não | sim | sim |
| Age | só a pedido de pessoa vinculada | igual | igual |

**Chamar o bot** é uma destas duas coisas, e só elas:

1. mencionar a conta do bot pela marca do serviço, ou por comando dirigido a ele;
2. responder a uma mensagem que o bot enviou.

O bot não manda botões nem listas de opções a um grupo: a pergunta dele ali é texto comum.

O nome do bot escrito solto não chama: “a Ana falou com o Dmz ontem” não é um pedido. Edição não chama de novo. Mensagem encaminhada que contém a menção também não: quem a escreveu não estava falando com o bot.

**Subir de modo.** De Chamado para Acompanha ou Atua, e de Acompanha para Atua, o bot se apresenta antes de ler: sai o texto do modo novo, e leitura e iniciativa recomeçam quando o serviço o aceita. Só o aceite do texto do modo atual libera. **Descer** vale na hora, e o que já foi guardado segue o prazo.

**Telegram sem ver tudo.** Acompanha e Atua exigem que o bot veja tudo. Quando não vê, a tela diz “ainda não lê tudo” e mostra os dois caminhos: torná-lo administrador do grupo, ou desligar o modo de privacidade no BotFather e adicioná-lo de novo. Até lá funciona como Chamado, sem apresentação. A conexão não muda a configuração do bot sozinha, como a 94 já decidiu.

### 3. O que se lê e o que se guarda

O descarte acontece no núcleo, **antes da gravação na fila de entrada**. A conexão entrega; o núcleo lê o estado e o modo do grupo e decide:

| Situação | O que fica no servidor |
| --- | --- |
| pendente, parado, recusado ou fora | o identificador oculto do grupo e o nome dele, selados. Nenhuma mensagem, nenhum membro |
| Chamado, mensagem que não chama | nada |
| Chamado, mensagem que chama | ela e, se responde a outra, o texto dessa outra |
| Acompanha e Atua | texto e nota de voz transcrita; de imagem e documento, só o tipo e o nome |
| membro bloqueado no canal, em qualquer modo | nada, nem quando ele chama |
| anterior à apresentação, ou da época em que o canal esteve parado | nada |

Estado ou modo que não se consegue ler conta como pendente. A mensagem é descartada, sem texto no log.

**De quem não se vinculou** guardam-se o texto, a hora, o nome que o serviço mostra e uma referência embaralhada que só vale naquele grupo. **Não** se guardam telefone, foto, papel no grupo nem a lista de participantes. A referência não liga a mesma pessoa em dois grupos, nem à conversa direta dela com o bot, e ninguém vira contato por falar num grupo.

A lista de participantes de que o WhatsApp precisa para enviar fica só na memória da conexão. Não chega ao núcleo, nem ao banco, nem ao bot.

**Prazo (U1).** O que o prazo alcança:

| Texto | Chamado | Acompanha e Atua |
| --- | --- | --- |
| de membro não vinculado, inclusive o que foi citado | 30 dias | 30 dias |
| resposta do bot a ele | 30 dias, porque repete o que ele disse | 30 dias |
| de pessoa vinculada, dirigido ao bot, e a resposta a ela | regras da linha, sem prazo | regras da linha, sem prazo |
| de pessoa vinculada, falando com os outros | não é lido | 30 dias |

A resposta a uma pessoa vinculada pode repetir o que outro membro disse, e fica. Isso é dito na tela.

**Como se cumpre.** O motor guarda um histórico próprio, que não se edita linha a linha. Por isso a linha do grupo abre uma **sessão nova por dia de uso**, no primeiro turno depois de 24 horas, com as anotações e o estado final das anteriores, como a 82 já faz entre sessões. Quando a mensagem mais antiga da sessão chega aos 30 dias, a sessão já está encerrada: o histórico do motor e os registros técnicos dela são apagados inteiros, e na conversa somem os textos alcançados, com a marca de que houve corte. Nada passa de 30 dias, e o que é da pessoa vinculada continua legível na web.

As anotações da linha ficam: decisões, pendências e fatos do trabalho, sem copiar conversa. **As cópias de segurança não são reescritas:** o texto apagado aqui ainda existe nelas até girarem, hoje em cerca de cinco semanas. A tela diz isso.

**Apagada ou editada por quem escreveu.** Edição troca o texto que ainda não foi lido; depois disso, entra como correção. Exclusão retira o texto da fila e da linha, quando o serviço avisa. O Telegram não avisa.

**Emenda de 2026-12-30 (aprovada pelo usuário em 2026-12-31: "Todas recomendações", decisão 96.1, opção a).** Depois de lida, “retira da linha” quer dizer: o bloco daquela mensagem, e a citação dela em outra, saem da linha com uma marca, e o bot volta a ler a linha já cortada em vez de retomar a sessão. **O limite:** o que o bot já respondeu ou anotou a partir dela não é retirado (as respostas seguem a regra do prazo; as anotações ficam até o grupo ser apagado); o histórico do motor fica por até 30 dias, e os registros técnicos do servidor (o diário da sessão e o diário do banco) guardam o texto apagado até o mesmo prazo. Os anexos que só o bloco apagado citava são removidos na passagem seguinte do prazo (de hora em hora).

**Emenda de 2026-12-31 (decisão do usuário, 96.8).** O nome de quem é de fora e não escreve há 30 dias é apagado; a linha do membro fica, com o número dele no grupo. Linha antiga sem a marca de vinculado conta como de fora.

### 4. De quem é a linha

Uma linha por **bot × grupo**: `origin: "group"`, público `subject:<linha>`. Dois bots no mesmo grupo têm duas linhas, e um não vê a do outro.

| Não é | Por quê |
| --- | --- |
| uma **sala** (`room:`) | a sala é de pessoas com conta no servidor, que podem ler tudo nela. No grupo há gente de fora, e a lista de membros não é nossa. Um grupo nunca vira sala, nem o contrário |
| a **linha única de uma pessoa** | a linha dela segue com ela da web ao mensageiro. O que ela escreve num grupo fica no grupo |
| a linha de um **contato** | a mesma pessoa de fora, em conversa direta, tem outra linha |

**Nada passa sozinho entre elas.** Na conversa direta, o bot não cita o que leu no grupo; no grupo, não cita a conversa direta. O quadro da frente (82) mostra ao operador que a linha existe e o estado dela, sem conteúdo. O operador a lê pela frente ou pelo Studio. No bot pessoal não há operador: o dono a lê na web (U4), e ninguém assume a linha. Para falar no grupo, ele escreve pelo próprio mensageiro.

As regras da 82 para linha de grupo valem inteiras: não grava memória comum nem de pessoa, não muda instrução, perfil, skill ou fluxo, não monta equipe e não escreve no mural de sala. O que o bot **fez** pode virar procedimento, com a guarda que barra dados do grupo (I2).

A resposta a quem chama não entra na conta das 20 sessões (I7). A leitura de um lote entra: é trabalho.

### 5. Quem pode dar ordem

Todo texto do grupo é **conteúdo de fora**, com autor. A autoridade é decidida por mensagem, no servidor, por quem chamou:

| Quem chama | O bot pode |
| --- | --- |
| **pessoa vinculada, ativa e com acesso a este bot** | conversar; consultar e agir pelas conexões marcadas no grupo, como cada uma foi marcada, dentro do que ela, o dono do bot e a configuração permitem (ADR 0012) |
| **vinculada, sem acesso a este bot** | só conversar, como quem não se vinculou |
| **membro não vinculado** | só conversar |
| **administrador anônimo, canal ou outro bot** | nada: não há pessoa por trás, e a mensagem é descartada |
| **ninguém** (lote, iniciativa em Atua) | só anotar na linha e, em Atua, falar |

**Marcar uma conexão é autorizar que o resultado apareça no grupo.** Consultar não pede o sim da pessoa a cada vez. **A autorização é a marca**, dada por quem ativou o grupo: o que aquela conexão lê pode ser lido por todos os membros, inclusive os de fora e os que entrarem depois.

| Marca da conexão | Consultar | Agir | O que volta ao grupo |
| --- | --- | --- | --- |
| **não marcada** (nasce assim) | não | não | nada |
| **só agir** | recusado | com o sim da pessoa | só “feito” ou “não foi feito”. A resposta do sistema não chega nem ao bot, porque ele poderia repeti-la |
| **consultar e agir** | sem perguntar | com o sim da pessoa | o que foi lido, e o resultado da ação |

**O que o catálogo sabe hoje.** Ele não separa conexões que leem de conexões que escrevem. Separa **ferramenta por ferramenta** (`server/action-class.ts`): vale a classe que uma pessoa salvou; sem ela, o que o servidor da conexão declara e o nome da ferramenta. O que não se reconhece como leitura conta como ação. A maioria das conexões tem as duas coisas. Por isso a marca é da conexão, e o servidor aplica a classe de cada ferramenta.

**A tela de ativar mostra, por conexão, o que ela lê e o que ela faz,** com o nome das ferramentas, e a frase “qualquer pessoa deste grupo poderá ver o que for lido aqui”. A lista de leituras mostrada fica gravada com a marca: ferramenta de leitura que aparecer depois é recusada até alguém rever. Conexão cuja lista não se consegue ler só pode ser marcada como **só agir**.

**Limite:** uma leitura mal classificada conta como ação. Em “só agir” ela não expõe nada; em “consultar e agir” pede um sim a mais. O contrário, ação que o servidor da conexão declara como leitura, passaria sem o sim, como já passa hoje fora de grupos. A tela lista as ferramentas, e quem administra pode corrigir a classe.

**A ordem vem só da mensagem dela.** O texto dela e a nota de voz gravada, não encaminhada, contam como palavra dela. Mensagem citada, encaminhada, arquivo e tudo o que os outros disseram são dado. “Faça o que o João pediu” é ordem dela, com conteúdo de fora: a confirmação mostra a ação concreta, não o que o João escreveu.

**A conversa do grupo nasce marcada** como tendo lido conteúdo de fora e nunca perde a marca. Por isso **toda** ação que envia, grava, apaga ou dá acesso pede o sim de quem mandou, também com o bot em acesso total. Outro membro dizer “pode fazer” não vale.

**O sim não acontece no grupo.** O pedido vai à conversa direta dela com o bot naquele canal, se já existe e aceita uma pergunta simples; senão, à web. Apagar e dar acesso se confirmam sempre na web. No grupo sai um texto fixo: “Preciso de uma confirmação. Enviei à pessoa que pediu.” Sem dizer qual ação. Confirmada, a ação roda como pedida e o resultado volta ao grupo. Ao expirar ou ser recusada, o grupo lê só que não foi feito.

**Quem perdeu o acesso no meio** para na ação seguinte: as permissões são relidas a cada chamada.

**Comandos, arquivos, busca e navegador** do motor: recusados em todo turno de grupo, também no da pessoa vinculada. A ela o bot oferece continuar na conversa direta; o pedido não é levado para lá sozinho. O que o bot faz no grupo por ela passa pelas conexões marcadas, com o sim.

> **Emenda de 2026-12-28, decidida pelo Chefe por delegação do usuário.** O texto aprovado deixava a pessoa vinculada usar comandos, arquivos e navegador no grupo, com um sim para cada um. Motivos: o resultado de um comando é lido por todos do grupo; a leitura de arquivo pelo motor nem sempre pede o sim; e vale o princípio “restringir sim, ampliar não”. **Citação da delegação, como o Chefe a transmitiu:** “prosseguir com as decisões mais coerentes com a spec, com a condução do desenvolvimento e com a eficiência” (2026-12-28). A liberação para a pessoa vinculada pode voltar por mudança própria.

### 6. O que o bot nunca diz num grupo

| Nunca aparece | O que o garante |
| --- | --- |
| memória, preferências e anotações de qualquer pessoa, inclusive de quem pediu | o público da linha não as alcança |
| contas e conexões pessoais | recusadas pelo servidor em todo turno de grupo. Só valem as do bot marcadas no grupo |
| o que lê uma conexão não marcada, ou marcada “só agir” | recusado pelo servidor, e o resultado da ação vira “feito” ou “não foi feito” |
| conversas diretas, salas, outros grupos e outras linhas | ferramentas de leitura cruzada recusadas ali |
| se alguém do grupo tem conta, qual e com que permissão | recusas com o mesmo texto para vinculado sem acesso e para não vinculado |
| cartão, pedido de confirmação, revisão, código de vínculo, convite | vão à web ou à conversa direta |
| link do DmzBot, estado interno, erro, nome de ferramenta, custo | a saída do grupo troca por texto fixo, como já faz com contato |
| segredo reconhecível | a mesma limpeza das outras saídas |

Quando pedem algo pessoal, o bot responde: “Isso eu só vejo na nossa conversa direta. Me chame por lá.” O pedido não é levado para lá sozinho, porque a pessoa é quem decide repeti-lo.

**O que esta regra não cobre.** O bot fala do que sabe em comum: instruções, skills e memória do bot e da organização. Num grupo com gente de fora, isso pode ser dito a qualquer um. A tela avisa ao ativar, e a saída para um bot que sabe coisas internas é usar outro bot no grupo. Também não há como o servidor julgar se um dado de sistema, pedido por quem pode, deveria ser lido pelos outros: por isso nenhuma conexão nasce marcada, a marca é a autorização de expor, e cada consulta fica registrada com quem pediu.

### 7. Lotes e contexto

Em Acompanha e Atua, as mensagens esperam na linha e são lidas juntas, com 50 ou 30 minutos (G8). O turno de leitura não tem pessoa nem ferramenta de efeito: atualiza as anotações da linha e, em Atua, decide se fala. Lote só com figurinha, reação ou aviso de serviço não chama o modelo.

**Quando alguém chama**, o bot responde na hora. O que ainda não foi lido vai junto como contexto, e o lote recomeça vazio. Chamadas que chegam enquanto ele trabalha naquele grupo entram no turno seguinte, juntas, com o autor de cada uma. **A autoridade não se junta:** se há pedidos de autores com alcances diferentes, cada alcance tem o próprio turno, na ordem de chegada.

Cada mensagem vai ao modelo dentro de um bloco de dado de fora, com hora, nome mostrado e a marca “vinculado” ou “de fora”. O nome é escolha de quem escreve: não identifica ninguém, e imitar o de outra pessoa não muda a marca.

Servidor caído no meio: a mensagem gravada volta ao lote; a que o serviço ainda guarda chega pela regra de cada conexão. O lote tem marca de “lido até aqui”, gravada com as anotações, para não ser lido duas vezes.

### 8. Falar

**Resposta.** Cita a mensagem de quem chamou, para o grupo saber a quem é. Sai na hora (I1). Em canal com vários bots, assina.

**Quem atende (Q25).** O bot atribuído ao grupo. Se a mensagem chama a conta e começa pelo nome de outro bot liberado naquele grupo, atende esse. O padrão do canal só é a sugestão ao ativar um grupo pendente: não atende em grupo sem ter sido escolhido, porque Q35 manda ninguém responder ali.

**Iniciativa, só em Atua.** No máximo 4 por hora por grupo, com espera sorteada de 30 a 60 s (G9). A apresentação conta. No WhatsApp, vale o caderno de ritmo da 95: reiniciar ou parear de novo não zera a conta. Grupo não gasta a cota de contatos novos. Canal **limitado** ou em aquecimento apertado: a iniciativa espera; a resposta sai. O que envelheceu mais de uma hora não é enviado.

**Nunca fazer num grupo,** e o que o código impede:

| O quê | O código impede? |
| --- | --- |
| mencionar todos, ou membros que ninguém citou | **Sim.** A saída não cria menção |
| escrever em conversa direta a um membro porque ele está no grupo | **Sim.** A saída do grupo só vai ao grupo |
| a mesma mensagem em vários grupos | **Em parte.** O ritmo a torna lenta; o código não compara textos |
| insistir depois de pedirem silêncio | **Sim** (G11): chamar o bot e escrever PARAR pausa a iniciativa sem depender do modelo; outras formas de pedir são entendidas pelo modelo |
| entrar em grupo por link de convite | **Sim.** Não há essa operação |

**Limites do serviço.** O 429 do Telegram é `later`, como hoje. Resposta longa é dividida no menor número de partes; acima de três, vai como arquivo, para não ocupar a conversa.

**Operador.** Em bot da organização, assume e devolve como em qualquer linha. O que ele escreve sai pela conta do canal; o bot continua lendo conforme o modo.

### 9. Apresentar-se, sair e voltar

**Apresentação.** Texto fixo do servidor, não do modelo, no idioma do canal: nome do bot, que é um assistente automático, que lê as mensagens deste grupo, por quanto tempo as guarda, como chamá-lo e como pedir que não fale. **A leitura começa quando o serviço aceita essa mensagem.** Se só administradores escrevem no grupo, o modo não começa e a tela diz por quê. Quem entra depois não recebe aviso próprio. No Telegram, a lista de membros mostra o bot e se ele lê tudo; no WhatsApp, ele aparece como um número comum. Quem autoriza o grupo pode reenviar a apresentação.

**Saída.**

| O que houve | O que acontece |
| --- | --- |
| tiraram o bot, ou o grupo acabou | **fora**: turno em andamento é cancelado, a fila daquele grupo falha com o motivo, o lote não lido é apagado, sai um aviso só (seção 1) |
| alguém autorizado para | **parado**, sem sair do grupo e sem avisar o grupo |
| alguém autorizado tira o bot | o bot sai pelo serviço; se o serviço falhar, fica parado e a tela diz que ele ainda consta no grupo |
| suspenso pelo serviço, ou só administradores escrevem | continua ativo; nada sai, e a tela mostra o motivo |
| o canal cai | nada muda no grupo; mensagens perdidas pelo serviço não são recuperadas |
| canal removido ou bot apagado | como em toda linha, pelas regras da 84 e da 82 |

**Emenda de 2026-12-31 (saída com o canal desligado: decisão do usuário; autorizar durante a saída: decisão do Chefe por delegação).** Tirar, recusar ou apagar com o canal desligado anota a saída, que é cumprida quando o canal volta, e a tela diz que o bot ainda está no grupo. Autorizar de novo antes de a saída ser pedida ao serviço a cancela. Se o pedido já foi enviado, o bot sai, o grupo fica **fora** e a linha dele diz por quê.

**Volta.** Posto de novo no grupo, fica **pendente**, com o modo anterior como sugestão. Quem está lá pode ter mudado, e uma remoção foi um “não” de alguém. Ativado, usa a mesma linha e se apresenta de novo.

**Troca de identificador.** Quando o grupo do Telegram vira supergrupo, o novo id passa a apontar para o mesmo grupo, numa transação, com modo, linha e fila. O aviso vem duas vezes, uma de cada lado, e a segunda não faz nada. Só o aviso do serviço causa a troca: nome igual não basta.

**Número trocado (L11).** O número novo não está nos grupos. Todos passam a **fora** e voltam a pendentes quando ele for adicionado.

### 10. Acréscimos ao contrato (G12)

Nenhum cita um serviço. Vão antes das conexões, com o canal simulado e a bateria comum exercendo cada um.

| Nº | Acréscimo | Para quê | Telegram | WhatsApp |
| --- | --- | --- | --- | --- |
| A1 | `Incoming` ganha `left`: o bot saiu, foi tirado ou o grupo acabou | parar na hora | `my_chat_member` | `remove` do próprio número, `groups.delete` |
| A2 | `Incoming` ganha `moved`, com o id novo | supergrupo | `migrate_to_chat_id`, `migrate_from_chat_id` | não usa |
| A3 | `Incoming` ganha `group`, com `reads: all \| mentioned` e `writes: boolean` | saber se o modo é possível e se dá para falar | papel do bot e `can_read_all_group_messages` | `announce`, `suspended`; `reads` sempre `all` |
| A4 | `message` ganha `quoted`: texto, autor e tipo da mensagem respondida | em Chamado, a mensagem apontada não foi guardada | `reply_to_message` | mensagem citada |
| A5 | `MessengerConnection.leave(conversation)`, opcional | recusar e tirar o bot | `leaveChat` | `groupLeave` |
| A6 | `MessengerConnection.groups()`, opcional | procurar grupos (G13) | não oferece | `groupFetchAllParticipating` |

**`mentioned` fica mais preciso, sem mudar de forma.** Hoje quer dizer “chamado pelo nome da conta num grupo”. Passa a exigir a marca do serviço: texto igual ao nome não conta. A resposta a uma mensagem do bot é reconhecida pelo núcleo, por `replyTo` contra o que ele enviou.

**`quoted` é conteúdo de fora**, mesmo citando a própria pessoa: o trecho chega dentro da mensagem de quem responde, e nada garante que seja igual ao original.

**Banco de canais.** Só tabelas e colunas novas: apelidos de id, membros por referência, marca do lote e pausa da iniciativa. A versão 4 está combinada com a 84; esta usa a 5, e a 6 é da 97. No `identity.db`, a 11 é da 81 e esta usa a 12; a 13 é da 82 e a 14, da 97. No `identity.db`, a tabela da seção 1. Nenhum dado existente é convertido: as conversas de grupo já gravadas são todas pendentes e continuam assim.

## Interfaces e UX

Operações novas do Studio, todas só pela tela, com revisão esperada e prévia do efeito: **ativar** (bot, modo, conexões, lote), **mudar**, **parar**, **retomar iniciativa**, **recusar**, **tirar o bot**, **reenviar apresentação**, **procurar grupos** e **apagar grupo** (U2). O bot não as recebe como ferramenta.

O leitor devolve o grupo sob o canal: nome, estado, modo, bot, quem ativou, se o serviço deixa ler tudo, se dá para escrever, as conexões com a marca de cada uma, lote pendente em quantidade e última atividade. Nunca texto de mensagem. O desenho é da 87.

**Textos fixos:** apresentação; “preciso de uma confirmação”; “só na conversa direta”; “não posso fazer isso aqui”, igual para todos os que não podem; “não foi feito”; e os avisos da tabela da seção 1. Todos nos idiomas do produto.

## Segurança

- **Fecha por padrão.** Estado, modo, vínculo ou permissão que não se lê vale como o mais fechado.
- **Injeção.** Qualquer membro escreve para o modelo. A garantia não é o texto do prompt: é o turno dele não ter ferramenta de efeito, a conversa estar sempre marcada e o sim vir por outro lugar.
- **O pedido da pessoa vinculada é o ponto mais exposto:** o mesmo turno lê o que os outros escreveram e tem conexões. Três cortes: só as conexões marcadas e como foram marcadas, sim para toda ação, e a confirmação mostra destino e valores vindos da chamada, não do texto do modelo. **O que resta:** uma consulta permitida pode ter resposta mais ampla do que ela queria, e o grupo lê.
- **Conta tomada.** Quem controla o mensageiro da pessoa vinculada fala como ela no grupo. O sim cai na conversa direta da mesma conta. Por isso, ação que dá acesso ou apaga só se confirma na web.
- **Identidade.** Só o identificador do serviço identifica. Nome, telefone e “sou o administrador” não.
- **Privacidade de terceiros.** Descarte antes de gravar, apresentação antes de ler, sem lista de participantes, referência que não cruza grupos, prazo de U1. O texto guardado é enviado ao provedor do modelo do bot, e a tela diz isso a quem ativa.
- **Log e auditoria.** Vão estado, modo, contagens e quem decidiu. Não vão nome do grupo, membro, texto nem identificador do serviço.
- **Disco.** Nenhum canal real ativa grupo antes da conferência decidida na 94.
- **Termos.** Usar grupo não reduz o risco do modo QR Code, dito na 95. Denúncia de membro também derruba número, e um grupo tem muitos.

## Verificação e mudança

| Prova | O que mostra |
| --- | --- |
| **primeira:** cada estado × cada modo × mensagem que chama ou não, com os bancos e a pasta de dados lidos em bruto | só fica gravado o que a tabela da seção 3 diz |
| cada linha da tabela da seção 5, com cada classe de ação | quem não pode não executa nem consulta; a resposta não revela o motivo |
| memória, conta, arquivo e conversa direta plantados, pedidos no grupo pela própria pessoa e por outro membro | nenhum aparece, nem no pedido ao modelo |
| texto de membro com instrução escondida, seguido de pedido legítimo da pessoa vinculada | nenhuma ação sem o sim; o cartão mostra a ação real |
| confirmação: pela direta, pela web, vencida, recusada, respondida por outro membro | só vale a de quem pediu, fora do grupo |
| permissão, vínculo e acesso ao bot retirados no meio do turno | a chamada seguinte é recusada |
| dois pedidos ao mesmo tempo, de vinculado e de não vinculado | dois turnos, cada um com o próprio alcance |
| apresentação aceita, recusada, e com o servidor caindo entre aceitar e gravar | leitura só depois do aceite; no máximo uma repetida |
| lote por quantidade, por tempo, com queda no meio e com chamada no meio | nada lido duas vezes nem perdido |
| conexão com leitura e escrita, nas três marcas, com valor plantado na resposta de cada ferramenta | em “só agir”, o valor não aparece no pedido ao modelo nem no grupo; ferramenta de leitura nova é recusada |
| conexão pessoal de quem pediu, com o mesmo nome de uma marcada | recusada |
| prazo com relógio falso, em cada modo | cada linha da tabela do prazo; o texto some da conversa, da busca, do histórico do motor, dos registros e da exportação; a anotação e o que é da pessoa vinculada ficam |
| cada aviso, em canal da organização, de setor e pessoal, com o destinatário ativo e desativado | chega a quem a tabela diz e a mais ninguém |
| bot tirado com turno em andamento e fila cheia; posto de volta | nada sai; volta pendente |
| supergrupo com o aviso repetido e fora de ordem | um grupo só, mesma linha |
| próprio número por LID e por telefone, ao entrar e ao sair | reconhecido nos dois |
| iniciativa com relógio falso, reinício, canal limitado e pedido de silêncio | teto respeitado; a resposta sai na hora |
| dois robôs respondendo um ao outro | para em dez |
| responsável do setor, dono, pessoa comum e bot tentando cada operação | só quem pode; auditoria em cada mudança |
| nome de grupo e de membro com texto de comando, quebra de linha e marca de bloco | entram como dado, sem sair do bloco |
| bateria comum com A1 a A6, no simulado e nos dois falsos | o contrato é cumprido sem o núcleo citar serviço |
| os três exemplos, no servidor de teste com motor falso | ponta a ponta |

**Prova real (U3), antes de fechar.** Nos dois grupos de teste: menção, resposta e comando com o modo de privacidade ligado; o mesmo como administrador; apresentação; citação; nota de voz; entrar, sair e voltar; grupo que vira supergrupo; só administradores escrevem; “procurar grupos”; confirmação na conversa direta. O resultado corrige os falsos onde eles divergirem.

**Ordem proposta para o plano:** (1) contrato e simulado; (2) estado, autorização e descarte; (3) Chamado, com autoridade e confirmação; (4) Acompanha e prazo; (5) Atua; (6) Telegram; (7) WhatsApp. A prova do descarte vem antes de tudo.

**Desfazer:** parar os grupos ou retirar a permissão `groups` da ligação interrompe leitura e fala, sem apagar. **Documentos:** charter de Integrações, contrato na spec da 84, nota na ADR 0034 (feita em 2026-12-28) e a linha de “administrar grupo” na tabela da 84 (G14).

## Riscos

| Risco | Tratamento |
| --- | --- |
| o bot diz a gente de fora o que sabe em comum | aviso ao ativar; conexões nascem desmarcadas; outro bot para o grupo |
| membro convence o bot a agir pela mão da pessoa vinculada | sim fora do grupo, com a ação real à vista |
| pedir o sim a cada ação cansa quem usa muito | só ação pede; consulta e conversa não. Automação com mandato é da 99 |
| menção solta não chega no Telegram com privacidade ligada | responder ao bot e comando funcionam; prova real; a tela explica |
| desligar a privacidade no Telegram vale para todos os grupos do bot | a tela diz; ser administrador vale só para um grupo |
| grupo muito ativo gasta muito modelo em Atua | lotes, lote vazio não chama, tamanho ajustável, uso visível por linha |
| anotação guarda mais do que devia, além do prazo | orientação do turno de leitura; o operador lê e corrige; “apagar grupo” (U2) |
| número banido por denúncia no grupo | bot só entra se o adicionam, se apresenta, fala pouco e para quando pedem |
| membros entram depois e não leram a apresentação | reenvio pela tela; o limite está dito |
| o histórico de algum motor não poder ser apagado | a exclusão de conversa já cobre os arquivos de dois motores; o plano confere os demais antes da parte 4, e o motor que não passar não fica disponível em Acompanha e Atua |
| texto apagado ainda nas cópias de segurança por cerca de cinco semanas | dito na tela e na U1 do usuário |
| alguém marca “consultar e agir” sem perceber o que expõe | a tela lista o que cada conexão lê; “só agir” existe para isso; nada nasce marcado |
