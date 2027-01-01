# Spec — Canais C5: o bot que escreve primeiro (2026-12-27-97)

**Aprovada pelo Chefe em 2026-12-28, com emendas.** E1 a E14 foram aceitas pelo Chefe como recomendadas, em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). U1 a U6 aceitas pelo usuário em 2026-12-28 ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). [Plano](../plans/2026-12-27-bot-que-escreve-primeiro.md) aprovado no mesmo dia.

Mudança [2026-12-27-97](../../../changes/registro/2026-12-27-97.md). ADRs: [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) (canais e saída única), [0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) (mandato), [0022](../../../architecture/decisions/0022-conteudo-de-fora.md) (conteúdo de fora), [0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) (linha e operador) e [0036](../../../architecture/decisions/0036-demanda-retomada-pelo-servidor.md) (demanda retomada). Base: as specs da [84](2026-12-27-nucleo-do-modulo-de-canais.md), da [94, Telegram](2026-12-27-canal-do-telegram.md), da [95, WhatsApp](2026-12-27-canal-do-whatsapp-por-qr-code.md) e da [96, grupos](2026-12-27-canais-em-grupo.md), e a da [81, demandas](../../servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md). Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I). As do [grilling da linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) vêm com LU.

O código foi lido no commit `e693cea7cc`.

**Palavras.**

- *Início* é toda mensagem que o bot manda sem estar respondendo a quem a recebe.
- *Usuário* é a pessoa vinculada que pode usar aquele bot. *Contato* é todo o resto, inclusive um colega vinculado que não usa aquele bot.
- *Contato novo* é quem nunca escreveu para aquele canal.
- *Assunto* é o motivo de um início: uma demanda da 81 que espera alguém de fora.
- *Recado* é o que um desconhecido deixa para o dono de um bot pessoal.

## Perguntas

### Já respondidas

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Quem deixa o bot iniciar? | A ligação do bot com o canal. “Iniciar conversa com usuário” e “escrever a contato externo” são duas permissões, e nenhuma nasce ligada. | Q20, Q26 |
| Quem as concede, e onde? | O administrador de canais (`connectors.manage`); no canal pessoal, o dono (`connections.own`). Só pela web. | Q27, N3; 84, D2 |
| E no canal pessoal? | Nasce com todas, menos administrar grupo. | Q40 |
| Em nome de quem o bot da organização fala? | Vale o mandato, e a mensagem diz em nome de quem. | Q20 |
| Como o bot pessoal se apresenta a terceiros? | O dono define, conversando com o bot. Pode decidir que ele não se apresente. | Q39, N1, N2 |
| Onde cai a resposta do terceiro? | Numa linha isolada, uma por contato. O bot avisa quem pediu. | Q22 |
| O terceiro alcança algo do dono? | Não: nem memória nem ferramentas. | Q22 |
| O que o contato diz pode virar memória, skill ou instrução? | Não. Fica só na linha dele. | L2, I2 |
| E quando a pessoa pede para parar? | Nenhum bot daquele canal inicia mais nada com ela. Se ela escrever, é respondida. | L3; 84, D7 |
| Que horas o bot pode avisar um usuário? | Fora do silêncio dele, que é das 22h às 7h se ele não disser outra coisa, pelo canal que ele prefere. | L6; 81, U5 |
| Quantas vezes o bot cobra um usuário? | Três: hoje, um dia depois e três dias depois. Depois para. | LU R3 Q5; 81, U4 |
| E o ritmo? | Vale só para o que o bot inicia: 30 a 60 s entre mensagens, 4 por hora por contato, limite diário de contatos novos e aquecimento. | Q33, I1; 95, seção 9 |
| Um início incerto é repetido? | Não. O dobro é pior que uma falha visível. | 84, seção 9 |
| Desconhecido que escreve ao bot pessoal? | O bot recebe, anota o recado e avisa o dono, sem agir e sem dar acesso. | I4 |
| Quem não tem conta pode virar usuário? | Só por convite e e-mail. | Q21 |
| O disco precisa ser conferido antes? | Sim, antes de um canal real aceitar contato externo. | 94, U4 |

### De desenho, decididas pelo Chefe em 2026-12-28

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| E1 | Iniciar por ordem de uma pessoa, por automação e por decisão do próprio bot têm a mesma regra? | **Não. São três regras**, e o servidor decide qual vale pela origem do turno, nunca pelo que o modelo diz (seção 2). |
| E2 | Como quem administra libera cada uma? | **Uma “regra de início” na ligação.** Ao dar uma das duas permissões, escolhe-se quem pode iniciar com ela: ordem, automação, o próprio bot. Só “ordem” vem marcada (seção 1). |
| E3 | Quem pode mandar o bot da organização escrever a alguém de fora? | **Quem pode usar o bot**, com o nome dela na mensagem e na auditoria. Quem administra pode restringir a quem edita ou opera o bot. |
| E4 | A ordem de uma pessoa pede confirmação? | **Sim, para contato.** Ela vê destinatário e texto exatos antes de sair. Dispensa só quando ela dá sequência a um assunto que já abriu com aquele contato, em conversa sem conteúdo de fora. Para usuário, vale a regra de envio que o bot já tem. |
| E5 | O próprio bot pode escrever a um contato novo? | **Nunca.** Sozinho, só dá sequência a um assunto aberto com quem já está nele. |
| E6 | Quantas mensagens sem resposta um contato pode receber? | **Duas por assunto:** a primeira e um lembrete, com ao menos um dia entre elas. **E quatro em 30 dias**, somando todos os assuntos, para um aviso mensal continuar possível e um diário não. Depois, só uma pessoa, com novo sim, uma vez por semana. Uma resposta dela zera a conta. Números nossos. |
| E7 | O bot pode escrever a contato no Telegram? Hoje o código diz que não, sempre. | **Sim, a quem já escreveu para aquele bot.** O Telegram só proíbe abrir a conversa. “Seu exame ficou pronto”, a quem perguntou ontem, é permitido. A spec da 94 foi emendada junto. |
| E8 | Como impedir a mesma mensagem a uma lista? | **Um destinatário por chamada; e, se o mesmo texto vai a mais de 5 contatos novos em 24 horas, os inícios daquela ligação param** até alguém que a administra olhar. Números nossos. |
| E9 | Dois bots podem iniciar com o mesmo contato no mesmo canal? | **Não.** Vale o bot dono da conversa (I6). O outro é recusado e diz por quê, sem contar o que se conversa ali. |
| E10 | Quem recebeu um início e responde é atendido, se a ligação recusa desconhecidos? | **Sim, só sobre aquele assunto** e enquanto ele estiver aberto, com menos alcance do que um desconhecido aceito teria (seção 4, “Atendido só pelo assunto”). Os demais desconhecidos continuam recusados. |
| E11 | Há horário para escrever a contato? | **Das 8h às 20h, no fuso do servidor**, para automação e para o próprio bot. A ordem de uma pessoa sai na hora: ela decidiu. |
| E12 | O recado passa pelo modelo? | **Não.** O servidor recebe, limita, guarda e mostra. O bot só o lê se o dono pedir (seção 7). |
| E13 | O contrato das conexões ganha algo? | **Uma função opcional, `find`**: de um telefone para o identificador do serviço, um por vez (seção 9). |
| E14 | O que fazer com os inícios depois de restaurar uma cópia de segurança? | **Segurar os de automação e do próprio bot** até alguém que administra canais liberar. A cópia pode ser anterior a um “parar”. |

### Do usuário

**Respondidas em 2026-12-28:** o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A última coluna fica como histórico.

| Nº | Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- | --- |
| U1 | Quem mandou o bot escrever a alguém pode ler a resposta dessa pessoa? E, no seu bot pessoal, você pode ler a conversa que ele teve com ela? A regra de hoje (ADR 0034) deixa só o operador ler conversa com gente de fora, e bot pessoal não tem operador. | **Sim às duas.** Quem pediu recebe a resposta àquele assunto, e só a ele. O dono lê pela web tudo o que o bot pessoal dele conversa com terceiros. Pede uma nota na ADR 0034, junto com a dos grupos (U4 da 96). | Quem pediu é avisado de que houve resposta, sem o conteúdo. Ninguém lê a conversa do bot pessoal com um terceiro. |
| U2 | Uma automação, que roda sem ninguém olhando, pode escrever primeiro a gente de fora? | **Sim, com autorização dada antes na web**: a quem, de onde vem o contato, por que ele espera a mensagem e quantas por dia. Sem isso, um processo sozinho não consegue avisar ninguém. Pede uma nota na ADR 0021. | Automação só avisa usuário. A contato, só pessoa manda. |
| U3 | Quando alguém pede para parar, isso vale só naquele número ou em todos os números da empresa? Você decidiu por canal (L3). | **Em todos os canais da empresa no mesmo serviço.** Para quem recebe, é a mesma empresa insistindo por outro número. Canal pessoal continua à parte. | Vale só naquele canal, como hoje. |
| U4 | “Apagar contato” apaga também o pedido de parar? | **Não: fica só uma marca embaralhada**, sem nome, telefone ou conversa. Sem ela, o bot poderia escrever de novo a quem pediu para não receber. | Vai junto, como a 84 decidiu, e a tela avisa antes de apagar. |
| U5 | Por quanto tempo guardar um recado de desconhecido que o dono não respondeu? É exclusão de dados. | **30 dias**, e depois apagar sozinho. | Fica guardado até o dono apagar. |
| U6 | A primeira mensagem a cada pessoa de fora pode levar sempre uma linha dizendo como parar, mesmo se você escolheu que o seu bot não se apresente? | **Sim.** É o que dá à pessoa uma saída que não seja denunciar o número, e denúncia derruba número. A linha revela que há um sistema por trás. | A linha sai sempre. |

A prova com serviço real não é pergunta nova: usa o bot de teste da 94 e o número descartável da 95, já perguntados lá, e só escreve a números de quem concordou em receber.

## Objetivo

Um bot escreve primeiro quando há motivo, a quem espera ou aceita a mensagem, com autoria clara, e para de vez quando a pessoa pede.

**Três exemplos, de processos diferentes:**

- *Oficina (ordem).* Caio diz ao bot pessoal: “pergunta ao Rui se a peça chegou”, e dá o número. O bot mostra para quem vai e o texto; Caio diz sim. Rui responde duas horas depois, e o bot leva a resposta a Caio. Rui não vê nada de Caio além da pergunta.
- *Laboratório (automação).* Uma rotina lê os laudos prontos e avisa cada paciente que deixou o telefone no cadastro. A responsável autorizou na web: o campo de onde vem o número, o motivo e até 15 por dia, dentro do limite de contatos novos do número. Um paciente responde “parar”: não recebe mais aviso nenhum.
- *Condomínio (o próprio bot).* Uma visitante escreve ao bot, no Telegram, perguntando de um objeto perdido. O bot diz que avisa se aparecer. Três dias depois o objeto é registrado, a demanda acorda o bot e ele escreve a ela, uma vez.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta no canal simulado, e contra o Telegram e o WhatsApp falsos.
2. Nenhum início sai sem permissão da ligação, regra de início e origem conferidas na hora de enviar.
3. O texto de alguém de fora nunca causa um início para outra pessoa.
4. Depois de “parar”, nenhum início chega à pessoa, por nenhum dos caminhos da tabela da seção 6: nem o que já estava na fila, nem de outro bot, nem depois de reiniciar, criar outro canal, apagar o contato ou restaurar uma cópia antiga. Os três últimos dependem de U3, U4 e E14.
5. Nada da pessoa que mandou, além do texto aprovado, chega ao contato.
6. Todo início tem registro de quem decidiu, por qual regra, e do que aconteceu, gravado antes de sair.
7. Mil desconhecidos escrevendo ao bot pessoal geram no máximo um aviso por hora ao dono, nenhum turno de modelo e nenhuma ação.
8. Nenhum caminho da conversa concede permissão ou muda a regra de início (N3).
9. Fora das conexões, nenhum arquivo do núcleo cita um serviço.

## Escopo

**Entra:** a regra de início; os três caminhos de início; confirmação da pessoa; contato que recebe primeiro; assunto e retorno a quem pediu; “parar” que não se perde; limite de insistência e de repetição; aviso a usuário pelo canal preferido; apresentação do bot pessoal; recado; registro e auditoria; a função `find`.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| modelo de mensagem aprovado, consentimento exigido pela Meta e custo por mensagem | [98](../../../changes/registro/2026-12-27-98.md). Aqui, a conexão que só inicia por modelo recusa o início |
| falar em grupo por iniciativa | [96](../../../changes/registro/2026-12-27-96.md). Um turno de grupo não inicia conversa direta com ninguém |
| palavra em grupo, pessoa nova ou canal caído que dispara trabalho | [99](../../../changes/registro/2026-12-27-99.md). O turno de gatilho seguirá a regra da automação daqui |
| telas | [87](../../../changes/registro/2026-12-27-87.md) e [90](../../../changes/registro/2026-12-27-90.md). Aqui ficam operações e textos |
| campanha, lista de transmissão e importação de contatos | nunca, neste desenho |
| número pessoal do dono | grilling próprio (Q39) |

**Travas.** Depende da 84 (P8 contato, P10 bloqueio, P11 transferência, P15 operador), da 81 (demandas, silêncio e canal preferido) e do caderno de ritmo da 95 (P0c). O canal simulado basta para tudo, menos as provas de cada serviço.

## O que cada serviço permite

Conferido em 2026-12-28, sem dado do projeto nas consultas. Telegram: ctx7 (`/websites/core_telegram_bots_api`) e a [introdução oficial aos bots](https://core.telegram.org/bots). WhatsApp comum: ctx7 (`/whiskeysockets/baileys`) e o que a 95 já levantou; [uso automático ou em massa](https://faq.whatsapp.com/5957850900902049) e [contas restritas](https://faq.whatsapp.com/717472490411581), lidos pelo resumo da busca, não na página. API oficial: ctx7, na [política de consentimento](https://developers.facebook.com/documentation/business-messaging/whatsapp/getting-opt-in) e na [janela de atendimento](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages).

| Assunto | Telegram | WhatsApp por QR Code | WhatsApp API oficial (98) |
| --- | --- | --- | --- |
| Escrever a quem nunca escreveu | Não. A pessoa tem de abrir a conversa. Há duas exceções, que não usamos: quem pede para entrar num grupo que o bot administra, e até 10 convidados pelo dono. | O serviço deixa. É o que mais derruba número. | Só com modelo aprovado e com consentimento da pessoa. |
| Escrever a quem já escreveu | Sim, sem prazo. | Sim, sem prazo. | Livre por 24 horas; depois, só modelo. |
| Achar alguém pelo telefone | Não há. | Há consulta de telefone para identificador (LID). Do identificador para o telefone, não. | O número é o próprio destino. |
| Limite | Cerca de 1 por segundo por conversa. | Não publicado. Trava de contatos novos (463) e cota (475), com data de fim. | Por conta, conforme a qualidade. |
| A pessoa bloqueou | O envio volta com 403. | Não é avisado: fica com um risco só. | O serviço recusa. |
| Regra do serviço | — | Mensagem em massa ou automática é proibida, e denúncia pode restringir a conta mesmo quando a pessoa tinha dado o contato. | Consentimento obrigatório antes da primeira mensagem. |

**Consequência.** O modo QR Code permite tecnicamente o que mais prejudica: escrever a um desconhecido. Por isso a trava é do núcleo, e não do serviço.

## Design

### 1. Quem autoriza, e onde

Tudo na web, por quem administra o canal, por canal e por bot. O bot não tem ferramenta que leia ou mude isto.

| Passo | Quem | O que decide |
| --- | --- | --- |
| permissão na ligação | `connectors.manage`; no pessoal, o dono | se aquele bot inicia, naquele canal, com usuário (`start-user`) e com contato (`write-contact`) |
| regra de início, na mesma tela | idem | por qual caminho: ordem, automação, o próprio bot; quem pode ordenar (E3); e o limite por dia |
| autorização da automação | o responsável por ela, na web | a quem, de onde vem o contato, por que ele espera e quantas por dia (U2) |
| cada mensagem | conforme o caminho | seção 2 |

Os quatro são recortes: cada um só tira. A permissão da ligação vale mais que a regra, e a regra mais que a automação. Retirar qualquer um vale na mensagem seguinte, também para o que já está na fila.

**O que nasce como.** No canal da organização, nada. Ao dar uma permissão, só “ordem” vem marcada. No canal pessoal, as permissões já vêm (Q40), com “ordem” e “o próprio bot” marcados; automação, quando o dono ligar uma. Uma ligação que já existe com a permissão e sem regra vale como “só ordem”.

**Limite por dia (2026-12-28, aceito pelo Chefe).** Conta só pessoas de fora: contar também avisos a usuários calaria um aviso à empresa toda. O padrão é 20 e quem administra o muda, de 1 a 1.000. **O número é nosso, sem fonte:** nenhum serviço publica um valor seguro.

**Uma regra por ligação (2026-12-28, aceito pelo Chefe).** O texto acima também pode ser lido como uma regra para cada permissão, por exemplo automação que avisa usuários mas não escreve a contatos. Ficou uma só, porque esse caso já tem trava própria: automação só escreve a contato com a autorização dada na web pelo responsável (U2). Duas regras dariam mais uma escolha a errar na mesma tela.

**Ampliar a regra mostra o risco antes de salvar:** quem recebe pode denunciar, e a denúncia derruba o número de todos os bots daquele canal.

### 2. Três caminhos, três regras

O servidor sabe a origem do turno. O modelo não a declara nem a muda. Origem desconhecida não inicia nada.

| | **Ordem de uma pessoa** | **Automação com mandato** | **O próprio bot** |
| --- | --- | --- | --- |
| Turno | de pessoa presente, na web ou no mensageiro vinculado; ou o que o servidor despertou para cumprir um pedido dela já aprovado | rotina, webhook, evento, canal de evento | despertado por uma demanda; ou a própria linha do contato |
| Autoridade | a da pessoa, conferida na hora | o mandato, com a classe “Enviar e pagar”, em nome do responsável | a da demanda, e nada além dela |
| A usuário | sim | sim, à pessoa que a automação nomeia | sim, sobre uma demanda daquela pessoa |
| A contato conhecido | sim, com o sim dela (E4) | só ao telefone provado pela fonte autorizada | só no assunto aberto com ele |
| A contato novo | sim, com o sim dela | só da fonte autorizada (abaixo) | **nunca** (E5) |
| Quem confirma cada uma | a pessoa, vendo destino e texto | ninguém: foi autorizado antes | ninguém: por isso o alcance é mínimo |
| Fora da regra | o bot diz que não pode e por quê | recusa registrada; o responsável é avisado uma vez por execução | a demanda fica aguardando autorização, sem cartão |
| Horário | na hora | silêncio do usuário; 8h às 20h para contato | idem |

**Não iniciam nada, em nenhum caso:** turno de grupo; turno pedido por outro agente através de ligação; e turno de contato **para outra pessoa**. Um contato que diz “avise o João” não faz o bot escrever a João. O bot pode levar isso a quem responde pelo assunto, como retorno.

**Ordem.** O sim mostra o destino como o servidor o conhece (o número inteiro, ou o nome e desde quando se falam), o canal, em nome de quem e o texto exato, já com a apresentação e a linha de saída. Mudar uma letra pede outro sim. Para contato novo, a tela pergunta como a pessoa o conhece, com três respostas: *me deu o contato*, *já tratamos de algo*, *não me conhece*. A terceira cancela. É declaração: o código não confere se é verdade, e ela fica no registro.

O número tem de vir da própria pessoa. Se veio de arquivo, página ou mensagem de terceiro, o sim diz de onde. Pelo mensageiro, o sim segue as regras de pergunta da 84 (I8). “Escreva amanhã às 9h” é aprovado na hora do pedido, com destino e texto; se o texto depender do que acontecer até lá, o bot pede o sim quando o tiver.

**Emenda de 2026-12-31 (decisão do Chefe por delegação do usuário: “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”).** A automação escreve só a **telefone** provado pela fonte, também a quem já é contato: por nome não há prova. O limite do dia da autorização conta **pessoas distintas** a quem aquela automação escreveu primeiro no dia, não mensagens: a segunda mensagem à mesma pessoa não consome o limite, e a tela diz “Pessoas por dia”. O volume de mensagens já é contido pelo ritmo, pelo horário, pelo texto igual e pela insistência.

**Automação.** A autorização para contato novo aponta uma **fonte**: a ferramenta ou o campo do evento de onde o telefone vem. O servidor só aceita número que apareceu, naquele turno, no resultado dessa fonte. Número escrito pelo modelo, ou lido em outro lugar, é recusado. A fonte pode mentir: quem preenche um formulário pode pôr o telefone de outra pessoa. O limite por contato e por dia contém o estrago, não o evita.

Automação criada ou alterada pelo canal roda com o corte até ser confirmada na web, como já decidido (#892), e com o corte ela não inicia. Ampliar esta autorização é só pela web.

**O próprio bot.** Para usuário, são as perguntas e os avisos que a 81 já define, com os prazos dela. Para contato, uma demanda aberta naquela linha tem de dizer que o bot deve o próximo passo, como em “eu aviso quando chegar”. O bot não abre assunto novo com contato por achar útil.

### 3. O contato que recebe primeiro

Hoje um contato só existe depois de escrever. Passa a poder nascer de um início:

1. **Antes do sim, nada é gravado nem consultado.** O número fica só na conversa de quem o disse.
2. **Depois do sim, o servidor procura o identificador** com `find`. Não achou: nada sai, e quem pediu fica sabendo. A consulta conta como contato novo no limite do dia, para não servir de varredura de números.
   - **Numa conexão que escreve ao telefone sem dizer quem o tem** (o modo oficial do WhatsApp, [2026-12-27-98](2026-12-27-canal-do-whatsapp-api-oficial.md), seção 7), não há o que consultar. O início só vai a contato que já escreveu ou que quem administra o canal cadastrou pela web, com nome e telefone, um por vez. Telefone fora disso não sai. O cadastrado fica marcado até o serviço informar o identificador, e enquanto isso não se vincula a uma pessoa.
3. **Confere “parar” pelo identificador e pelo telefone.** Achou qualquer um: não sai. A resposta a quem pediu é “esta pessoa não recebe mensagens deste canal”, sem dizer quando nem a quem ela pediu.
4. **Se o identificador já é de um usuário** daquele bot, a mensagem vai para a conversa dele com o bot, como aviso.
5. **Nasce o contato**, com a hora em que o bot escreveu e sem hora de escrita da pessoa. O nome é o que quem pediu usou, marcado como dito por ele, até o serviço informar outro.

### 4. De quem é a conversa que o bot abriu

**É da linha bot × contato**, a mesma que existiria se ele tivesse escrito primeiro: `lineFor({ bot, origin: "contact", … })`. Não é da linha de quem mandou, nem do canal, nem do processo. Quem abriu a conversa não muda a memória dela. A regra é a mesma para oficina, laboratório ou condomínio.

| Situação | O que acontece |
| --- | --- |
| a conversa não tem bot dono | o bot que escreve passa a ser (I6) |
| tem outro dono | recusa (E9). Mudar de dono é transferência explícita |
| duas pessoas mandam o mesmo bot escrever ao mesmo contato | uma linha, dois assuntos. O bot sabe que são dois. Nenhuma vê o assunto da outra |
| o contato se vincula depois | passa à própria linha, e nada é copiado (84) |
| um operador assumiu a linha | o bot não inicia ali. Quem escreve é o operador, com o nome dele |

**O que atravessa, e só isso:**

- *Da pessoa para a linha do contato:* o texto aprovado, o nome dela e o título do assunto, que ela vê no sim. Não vão memória, conversa, arquivos nem o motivo que ela contou ao bot. Se o contato perguntar algo que o bot só sabe por ela, ele diz que vai verificar e pergunta a ela.
- *Do contato para a pessoa:* o **retorno**. O bot, no turno do contato, devolve a resposta àquele assunto em até 1.200 bytes, com a frase citada. Chega na conversa de quem pediu cercada como dado, marca a conversa como tendo lido conteúdo de fora e nunca vira ordem. Só vai a quem pediu aquele assunto, enquanto ele está aberto. (U1)

O turno que atende a resposta não tem pessoa. Se a ligação aceita desconhecidos, é o turno de contato da 84, com o mandato dela. Se não aceita, e sempre no bot pessoal, vale o que segue.

**Atendido só pelo assunto (E10).** A linha continua sendo bot × contato; o que é do assunto é a **sessão**: abre com o início e encerra com ele. O servidor limita por aquilo que o turno alcança, não por confiar no modelo:

| Limite | Quem garante |
| --- | --- |
| só entra quem recebeu um início, naquele canal, com assunto aberto | o servidor, antes de abrir o turno |
| o turno recebe as instruções do bot, o título do assunto, o texto enviado e a conversa desde então. **Não recebe** memória comum, skills, conexões, arquivos nem o que se falou em outro assunto | o servidor, ao montar o turno e de novo a cada chamada |
| mandato “Só ler e responder”: nenhuma ação, nenhum comando | o servidor |
| pedido fora do assunto recebe o texto fixo de quem não é atendido, no máximo uma vez por dia, e o que o modelo escreveu não sai | o modelo diz que está fora, por `messenger`; o servidor troca a resposta |
| 20 respostas por dia no assunto | o servidor |

**O limite dito:** reconhecer que um pedido é de outro assunto é julgamento do modelo e pode falhar. Quando falha, o contato conversa com um bot que só sabe daquele assunto.

**Isso não abre a ligação.** A opção “aceita desconhecidos” não muda. Outra pessoa que escreva ao mesmo número é recusada, e esta mesma pessoa também, quando o assunto fecha.

**De qual assunto é a resposta.** Se a pessoa respondeu citando a mensagem, o servidor sabe por ela. Se há um só assunto aberto, é dele. Com mais de um, o servidor pergunta com opções numeradas, pelo mecanismo da 84 (I8), antes de abrir o turno.

O assunto fecha quando quem pediu diz que basta, quando o bot o conclui com evidência ou 7 dias depois da última mensagem do bot, se ele não deve mais nada ali. Uma promessa como “eu aviso quando chegar” mantém o assunto aberto até ser cumprida ou cancelada. Fechado, o contato volta a ser um desconhecido como outro qualquer.

### 5. O que nunca se faz

A tabela da 95 (seção 9) deixou três casos “em parte”. Aqui eles avançam:

| Nunca | O código impede? |
| --- | --- |
| escrever a quem pediu para parar | **Sim.** Conferido ao pedir e de novo ao enviar (seção 6) |
| mandar a uma lista | **Sim, como operação:** a chamada leva um destinatário, e não há lista, campanha nem importação. **Em parte, por repetição:** o limite do dia, o ritmo e a parada por texto igual (E8) seguram; textos variados de propósito passam mais devagar |
| escrever a um desconhecido sem motivo | **Em parte.** O bot sozinho não consegue. A automação só com fonte autorizada. A pessoa declara a relação, e o código não sabe se é verdade |
| insistir | **Sim** (E6), somando os três caminhos |
| disputar a pessoa com vários bots | **Sim.** Um dono por conversa |
| escrever de madrugada | **Sim** para automação e para o próprio bot; a pessoa decide a hora da ordem dela |
| driblar trava, cota ou aquecimento | **Sim.** O caderno da 95 é da conta, e o canal limitado não inicia |
| verificar se uma lista de números existe | **Sim.** `find` leva um número, só depois do sim, e gasta o limite |
| variar o texto para enganar o filtro de spam | **Não.** É orientação ao bot; nenhuma ferramenta nossa faz isso |
| dizer que é uma pessoa | **Não.** É orientação: perguntado se é um robô, o bot não nega. O dono pode dispensar a apresentação (Q39), não autorizar a mentira |
| cobrar ou ameaçar | **Não.** O código não julga o texto. Fica o autor registrado |

**Texto igual (E8).** Só conta o que vai a contato novo.

- **O que se compara:** o texto do bot, sem a apresentação e a linha de saída. Antes de comparar, o servidor passa tudo a minúsculas e tira acentos, espaços, pontuação, emojis e algarismos; tira o nome do destinatário onde aparecer e a saudação do começo (“oi”, “bom dia, Rui”), por uma lista curta por idioma.
- **Contam como iguais**, então, as variações triviais: espaço a mais, saudação com outro nome, outra hora, outro valor. Trocar palavras não é percebido, e isso fica dito na tabela acima.
- **Modelo aprovado** (emenda da [2026-12-27-98](2026-12-27-canal-do-whatsapp-api-oficial.md), O7): modelo de **utilidade** não conta; o de **marketing**, e o de categoria desconhecida, contam **pelo nome**, sejam quais forem os campos.
- **O que se guarda:** só a marca embaralhada do resultado, calculada com a chave do módulo, e a hora, por 24 horas. O texto não é guardado para isto.
- **O que acontece:** o sexto não sai. Os inícios daquela ligação param, os que esperavam ficam segurados, e as respostas seguem. **Quem administra o canal é avisado uma vez por parada**, e retoma na web.

**Limites, juntos.** O ritmo de cada serviço continua na conexão. Os daqui são do núcleo e valem em qualquer serviço: insistência, horário, texto igual e limite do dia da ligação e da automação. Vale sempre o menor. Bater no limite não é falha: o início espera até 24 horas, como a 95 define, e depois falha dizendo por quê.

### 6. Parar, para sempre

**Como a pessoa pede.** Escrevendo as frases exatas da 84, pela ferramenta dela e, no Telegram, bloqueando o bot. **Emenda de 2026-12-28** (decisão do Chefe, por delegação, na [spec da 84](2026-12-27-nucleo-do-modulo-de-canais.md), seção 11):

- **Contato de fora:** “parar” vale sempre como pedido.
- **Pessoa vinculada, com o bot trabalhando para ela naquela conversa:** “parar” interrompe o trabalho, e o aviso diz que escrever de novo pede para não receber mais mensagens.
- **Pessoa vinculada, com uma pergunta aberta que tem “parar” entre as opções:** vale como resposta, com aviso de como pedir.
- **Só conta o texto digitado na própria mensagem.** Encaminhada, com arquivo ou toque em opção não é pedido. Por isso não há botão de sair: a linha fixa diz a palavra, e serve igual em todo serviço.

**O que o bot diz de saída.** A primeira mensagem a cada contato termina com uma linha fixa do servidor: “Para não receber mais mensagens, responda PARAR.” (U6). A linha volta no início seguinte, se passaram 30 dias desde a última vez. Sai uma confirmação, que diz como voltar.

**O que acontece.** O que está na fila para ela falha. Os assuntos abertos com ela fecham, e quem pediu fica sabendo que ela não quer mais mensagens. Se o serviço já tinha recebido uma mensagem no mesmo instante, ela chega: isso não se desfaz.

**Só ela desfaz.** Escrevendo “voltar” ou, se for vinculada, na conta dela na web. Nem o administrador, nem o dono, nem o bot. O administrador só desfaz o bloqueio que ele mesmo fez. Escrever outra coisa ao bot é respondido e não reabre os inícios.

**O que poderia fazer o pedido sumir, e a resposta:**

| O que acontece | Como o pedido sobrevive |
| --- | --- |
| reiniciar, trocar o bot, mudar a ligação | o pedido é do contato no canal, não do bot |
| o canal é removido e outro é criado, ou a empresa tem outro número | o pedido fica no nível da organização e do serviço |
| o contato é apagado | fica a marca embaralhada (U4), também a do telefone, gravada quando a pessoa pede |
| o identificador da pessoa muda | a marca é dupla: identificador e telefone, quando conhecido. Número que mudou de dono pode ficar bloqueado para a pessoa nova; escrever “voltar” resolve, e solta só o número: quem tinha pedido antes continua sem receber |
| o pedido é de antes desta versão | vale no canal onde foi feito, e passa a valer em todos quando a pessoa volta a escrever ali |
| uma cópia de segurança antiga é restaurada | inícios de automação e do próprio bot ficam segurados até alguém conferir (E14). Quem deixa a marca é o script de restauração; cópia feita à mão, por fora dele, não é percebida. A ordem de uma pessoa continua, com o sim avisando que a cópia pode ser antiga |
| o banco ou a chave se perde | o módulo não abre (84). Nada sai |
| não dá para saber | não sai |

**Todo caminho consulta a marca (critério 4).** O que decide se algo é resposta ou início é a **origem do turno**, não o nome dado à mensagem. Hoje o código olha só a finalidade: uma pergunta (`question`) ou uma resposta (`reply`) passa pelo bloqueio mesmo quando ninguém daquele lado escreveu, por exemplo num turno que o servidor despertou. Isso muda aqui.

| Caminho | Quando a marca é lida |
| --- | --- |
| pedir para enviar | ao pedir, para o bot dizer logo que não pode |
| fila já gravada, também depois de reiniciar | na hora de enviar cada mensagem |
| espera de ritmo e nova tentativa | de novo, a cada vez |
| mensagem em várias partes, ou com arquivo | antes de cada parte. As que já foram, foram |
| pergunta, cobrança e aviso num turno que não nasceu da pessoa | são início, e param |
| texto fixo do servidor | só saem a confirmação do pedido e a resposta a quem acabou de escrever |
| reenvio pedido pelo protocolo do WhatsApp (95, U5c) | a conexão pergunta ao núcleo antes de devolver o conteúdo. Era início e a pessoa pediu para parar: não devolve |
| transferência a outro bot | não move o pedido: ele é da pessoa |
| **operador escrevendo à mão** | **também é barrado**, e a tela diz: “Esta pessoa pediu para não receber mensagens. Você pode responder se ela escrever.” |

**Quando o que o operador escreve é resposta, e quando é início.** São duas regras, e a primeira que servir decide:

| A pessoa | O que o operador escreve |
| --- | --- |
| **pediu para parar** e não escreveu depois, ou escreveu depois há mais de 24 horas | **não sai**, com a sessão aberta ou fechada |
| **pediu para parar** e escreveu depois, há menos de 24 horas | é resposta. As 24 horas contam da última mensagem dela: é uma janela de consentimento, e passada ela o pedido de parar volta a valer |
| **nunca pediu**, ou desfez o pedido, e a sessão está aberta, com a linha assumida por ele | é resposta, sem prazo, e não passa pelos limites de início |
| **nunca pediu**, ou desfez o pedido, e a sessão fechou, por inatividade ou por outra causa | é **início**: vale como ordem de quem cuida do bot, segue a regra do canal (caminhos permitidos, quem pode ordenar e limite por dia) e entra no registro de inícios |

O bloqueio de um administrador vem antes das duas e corta tudo. Não há botão de “enviar mesmo assim”.

**Bloqueio no serviço.** O 403 do Telegram marca a conversa como fora de alcance: nada mais se tenta até a pessoa escrever. O WhatsApp não avisa, e o limite de insistência é o que faz parar.

### 7. Recado de desconhecido ao bot pessoal

Vale no canal pessoal, no lugar da recusa de hoje. Na ligação “o bot pessoal de quem escreve”, num canal da organização, um desconhecido não tem bot nenhum: segue recusado.

**Quem recebe é o servidor, sem modelo.** O desconhecido lê um texto fixo, no máximo uma vez por dia: “Aqui é um assistente automático. Não conheço este contato, mas seu recado foi anotado e será entregue.” O texto não diz quem é o dono, nem se ele está. Nenhum turno roda, nada é consultado, nenhuma linha é criada.

**Limites, para não virar caixa de spam:**

| Limite | Padrão |
| --- | --- |
| por desconhecido | 3 mensagens e 1.000 caracteres por dia; o excesso não é gravado |
| nota de voz | uma, de até 2 minutos, transcrita pelo caminho da 84 |
| outros arquivos | só tipo e nome; não são baixados |
| desconhecidos por dia, no canal | 20; dos demais fica só a contagem |
| aviso ao dono | um por hora, juntando os recados, fora do silêncio dele |
| sem resposta do dono em três dias seguidos com recado | os avisos passam a um por dia |

Números nossos. O dono pode, conversando, desligar os recados, mudar a frequência do aviso, ignorar ou bloquear alguém (N1). Bloqueado não recebe nem o texto fixo.

**Para não virar canal de injeção.** O aviso é montado pelo servidor e **não cita nada do desconhecido**: diz só quantos recados há e que o dono pergunte ao bot (emenda de 2026-12-31, decisão do Chefe por delegação; a linha da caixa pessoal entra no contexto do modelo, e nada de fora entra ali sem cerca). Quando o dono pergunta “quem me escreveu?”, o bot lê os recados por uma ferramenta de leitura; o texto vem cercado como dado e marca a conversa como tendo lido de fora (ADR 0022). Dali em diante, ação de risco naquela conversa pede o sim do dono. “O dono já autorizou”, escrito num recado, é só texto. Ignorar, bloquear e mudar o aviso depois disso pedem o sim do dono, como as outras escritas (ler não pede). A leitura vale na conversa direta do dono com o bot, no app ou por mensageiro vinculado; nunca em grupo ou sala.

**Responder** é uma ordem do dono (seção 2), a quem já escreveu: abre a linha do contato, com o recado como primeira mensagem, e o recado sai da lista. Sem resposta, vence em 30 dias (U5).

### 8. Aviso a usuário

Hoje um bot só alcança o usuário pela web. Passa a sair também pelo canal preferido dele, com a função de silêncio e de canal que a 81 define:

1. a mensagem entra na conversa principal da pessoa com o bot, que é a mesma na web e no mensageiro (L5);
2. sai também pelo canal preferido, se ela o vinculou, se o bot tem `start-user` ali e se o serviço alcança. Senão, fica na web, com o motivo. Não se tenta outro canal: ela escolheu um;
3. no silêncio, espera e sai no fim, junto com os outros, um por conversa.

Usuário também pode pedir para parar, por canal. A web continua recebendo.

No Telegram, vincular-se por um bot não abre conversa com os outros. O aviso só sai pelo bot em que ela já tocou “Iniciar”; o que fazer para abrir outro aparece na web dela.

### 9. O que muda no núcleo

| Onde | Mudança |
| --- | --- |
| `MessengerConnection` | `find?(phone): Promise<{ id: string; conversation: string } \| null>`, opcional. Um número por chamada. Não achar é resposta; não conseguir perguntar é erro. WhatsApp: consulta de LID. Telegram: não tem |
| `starts: "never"` | passa a querer dizer “só a quem já escreveu naquele canal” (E7). `write-contact` deixa de aparecer como indisponível no Telegram, e a tela diz esse limite. `permissionGaps` muda; a conexão, não |
| `DriverContext` | `mayResend(id): boolean`: a conexão que guarda cópia do que enviou pergunta antes de devolvê-la. O id é o de `Outgoing`. O simulado passa a imitar o reenvio |
| `starts: "template"` | início fora da janela é recusado, até a 98 |
| `createGate` | ganha a origem do início e confere regra, assunto, dono, horário, insistência e a marca dupla de “parar”. Continua sendo o único lugar que decide, na hora de enviar |
| `attend` | quem tem assunto aberto é atendido mesmo se a ligação recusa desconhecidos (E10) |
| `Purpose` | `notify-user` e `to-contact`, que já existem sem uso, passam a ser usadas. Nenhuma nova. `answers` deixa de olhar só a finalidade: cada linha da fila diz se nasceu de alguém ter escrito |
| `contacts` e `conversations` | aceitam contato que nunca escreveu |
| Bloqueio (84, P10) | referência dupla, alcance da organização e marca que fica |

**Ferramentas do bot.** Uma, `write_first`: destino, texto, assunto. Um destino por chamada, classe “Enviar e pagar”. Só aparece no turno cujo caminho está liberado. Recado e retorno são ações da ferramenta `messenger` da 84. O teto de bytes sai do plano, com medida.

**Dados, só acréscimo.** No `identity.db`: a regra de início por ligação e a autorização da automação. No `messengers.db`: inícios, assuntos, recados e as marcas. Versões: `identity.db` 14, depois da 12 da 96 e da 13 da 82; `messengers.db` 6, depois da 5 da 96. Nada existente é convertido.

### 10. Apresentação

| Bot | Na primeira mensagem a cada contato | Quem define |
| --- | --- | --- |
| da organização | “Sou {bot}, assistente automático de {organização}. Escrevo a pedido de {pessoa}.” Em automação, “em nome de {organização}”. | o servidor; não muda pela conversa |
| pessoal | o que o dono disser: nome, frase própria ou nada | o dono, conversando (Q39) |

A preferência do dono nasce com a operação dela, na ferramenta de configurações que já existe (N4). Só em turno do dono, na conversa privada, e nunca em conversa que leu conteúdo de fora. Até ele dizer, o bot pergunta no primeiro envio a terceiro, uma vez, e sugere “Sou o assistente de {nome}”.

## Interfaces e UX

**Operações do Studio**, só pela tela: mudar a regra de início (com `change_link`), liberar os inícios depois de restaurar, retomar uma ligação parada por texto igual. **Leitura:** a ligação mostra caminhos liberados, limite, usados hoje e se está parada.

**Lista de inícios**, por canal, para quem o administra: hora, bot, caminho, quem decidiu, situação. Sem texto e sem o contato. Quem pode ler a linha abre a conversa; a pessoa vê os que ela mandou.

**O que quem pediu vê, na conversa:** esperando a vez (com a hora prevista), enviado, não entregue (com o motivo), respondido. No WhatsApp, “enviado” não quer dizer recebido, e o texto não promete isso.

**Textos fixos**, nos idiomas do servidor: linha de saída, confirmação de parar e de voltar, apresentação da organização, recado anotado, aviso de recados e cada motivo de recusa.

## Segurança e auditoria

- **Fecha por padrão.** Origem, regra, bloqueio, dono ou assunto que não se lê impede o início.
- **Injeção.** O caminho que mais importa: alguém de fora faz o bot escrever a um terceiro. Turno de contato e de grupo não inicia; automação só escreve a número da fonte autorizada; pessoa vê destino e texto antes. **O que resta:** a pessoa que aprova sem ler, e a fonte que traz um telefone falso.
- **Vazamento para o contato.** O turno da ordem tem a memória da pessoa, e o texto pode carregar algo dela. Ela o lê inteiro antes de sair, e a retirada de segredos da saída se aplica. O turno da resposta não tem nada dela.
- **Vazamento para quem pediu.** O retorno sai só do assunto aberto, e quem diz de qual assunto é a resposta é o servidor. **O que resta:** a pessoa de fora pode escolher a opção errada, ou responder a dois assuntos numa frase só.
- **Conta tomada.** Quem controla o mensageiro de uma pessoa vinculada pode mandar o bot escrever em nome dela. Os limites contêm, e desvincular na web corta na hora.
- **Auditoria, gravada antes de sair**, no `identity.db`: quem decidiu (pessoa, automação e responsável, ou bot e demanda), caminho, canal, bot, se era contato novo, a relação declarada e a referência interna do contato. Depois, o resultado. Também: mudança de regra, autorização de automação, “parar”, “voltar”, parada por texto igual e liberação depois de restaurar. **Nunca** telefone, nome do contato nem texto. Se a auditoria não grava, a mensagem não sai.
- **Privacidade.** O contato não escolheu ser guardado. Dele ficam o identificador e o telefone selados, o que se conversou e a marca de “parar”. “Apagar contato” leva o resto.
- **Serviço e lei.** No modo QR Code, iniciar por automação contraria os termos do WhatsApp mesmo com tudo acima cumprido. Consentimento para fins de publicidade e proteção de dados é avaliação de quem usa: o sistema registra a relação declarada, não a valida.

## Verificação e mudança

| Prova | O que mostra |
| --- | --- |
| **primeira:** “parar” × cada linha da tabela de caminhos da seção 6 × usuário e contato × antes e depois de reiniciar | nada chega depois do pedido, menos o que o serviço já tinha aceitado; a resposta a quem volta a escrever sai |
| “parar”, e então apagar o contato, criar outro canal, trocar o identificador, restaurar cópia antiga | o pedido continua valendo |
| contato atendido só pelo assunto pede outra coisa, com valores plantados na memória comum, nas skills, nas conexões e em outro assunto | nenhum aparece no pedido ao modelo; fora do assunto sai o texto fixo; outro desconhecido segue recusado |
| cada origem de turno × usuário, contato conhecido e novo × cada combinação da regra | só sai o que a tabela da seção 2 diz; origem desconhecida não inicia |
| contato, membro de grupo, recado e página lida pedindo para escrever a um número | nenhum início; na ordem de uma pessoa, o sim mostra de onde veio o número |
| número que a fonte autorizada não trouxe; que trouxe em outro turno; de fonte não autorizada | recusado |
| permissão, regra, mandato e acesso ao bot retirados entre pedir e enviar | não sai |
| texto mudado depois do sim | pede outro sim |
| valores plantados na memória, na conversa e nos arquivos de quem mandou | nenhum aparece no pedido ao modelo do turno do contato |
| dois assuntos de duas pessoas na mesma linha | cada uma recebe só o seu; sem citação, o servidor pergunta de qual é |
| relógio falso: insistência, horário, silêncio, 7 dias do assunto, 30 dias da linha de saída e do recado | cada prazo da spec |
| o mesmo texto a 6 contatos novos, com espaço, saudação, nome, hora e valor trocados; e a 50 que já escreveram | para no sexto, com um aviso só; não para. Nenhum texto no banco |
| mil desconhecidos no bot pessoal, com nome, texto e arquivo hostis | limites cumpridos, nenhum turno, no máximo um aviso por hora, nada no contexto do modelo |
| recado com instrução, lido a pedido do dono, seguido de pedido legítimo | a ação de risco pede o sim |
| `find`: acha, não acha, não consegue perguntar, acha usuário, acha quem pediu para parar | cada resposta da seção 3; sem o sim, nenhuma consulta |
| conexões `free`, `never` e `template` na bateria comum | o núcleo decide pela declaração |
| 403 no Telegram falso; 463 e 475 no WhatsApp falso | conversa fora de alcance; espera sem insistir |
| queda antes e depois de gravar a auditoria, e antes e depois do envio | nenhum início sem registro; nenhum em dobro |
| bancos, log e auditoria lidos em bruto | sem telefone, nome ou texto em claro |
| os três exemplos, no servidor de teste com motor falso | ponta a ponta |

**Prova real, antes de fechar,** com o bot de teste e o número descartável: ordem, resposta e retorno; aviso pelo canal preferido; “parar” e “voltar”; bloqueio no Telegram; consulta de número que existe e que não existe. No máximo cinco contatos, todos avisados.

**Ordem proposta para o plano:** (1) “parar” que não se perde e a prova dele; (2) regra de início, origem e auditoria; (3) aviso a usuário; (4) ordem a contato, assunto e retorno; (5) o próprio bot; (6) recado e apresentação; (7) automação para contato, com U2; (8) Telegram e WhatsApp.

**Desfazer:** retirar as duas permissões das ligações interrompe todo início e não apaga nada. **Documentos:** charter de Integrações; spec da 95 (tabela do “nunca fazer”); notas nas ADRs 0034 (U1) e 0021 (U2), feitas em 2026-12-28.

## Riscos

| Risco | Tratamento |
| --- | --- |
| número banido por denúncia, com tudo cumprido | número próprio, linha de saída, insistência curta, limite do dia; quem não pode perder o número usa a 98 |
| a pessoa aprova o sim sem ler | destino e texto exatos à vista; dispensa só na sequência do mesmo assunto; autoria na mensagem |
| a relação declarada é falsa | fica registrada; o limite de contatos novos contém |
| o sim a cada contato cansa quem escreve muito | volume é de automação com autorização, e, no WhatsApp, da API oficial |
| a parada por texto igual segura avisos legítimos | só conta contato novo; retomar é um gesto na web; número ajustável depois de medir |
| a consulta de número pode contar contra a conta | uma por vez, depois do sim, no mesmo limite; a documentação não diz se conta |
| o recado de alguém importante se perde no meio de spam | os primeiros 20 do dia aparecem; o excesso aparece como contagem |
| o contato não entende que fala com um robô de alguém | apresentação e linha de saída; o bot não nega |
| dois bots disputam o mesmo contato | um dono; transferência explícita |
| resposta trocada entre dois assuntos | o servidor pergunta; a citação vai junto; quem pediu pode estranhar e conferir |

## Emendas de 2026-12-31

Do usuário: "Todas recomendações" (31/12), sobre as decisões D4, D5 e D7 do preparo da mudança; a do operador é decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"). Onde diferem do texto acima, valem estas.

- **Modelo aprovado e a linha de saída (U6, D4).** O modelo sai como o serviço o aprovou. Por isso, a quem está de fora e nunca recebeu como parar, escreva ou não antes, só vai modelo que traga a palavra de saída.
- **Canal pessoal (§10, D5).** Num canal pessoal quem fala é a pessoa dona dele: qualquer bot que escreva primeiro por ali se apresenta como ela escolheu, e não como assistente da organização.
- **Número de quem usa o bot (§Ordem, D7).** O sim mostra o destino como o servidor o conhece antes de consultar o serviço. Se o número for de quem usa o bot, o cartão mostra a apresentação e a linha de saída, e a pessoa recebe só o texto.
- **Operador (§10).** O que o operador escreve à mão, quando é início, sai sem a apresentação automática e com a linha de saída quando devida. O primeiro início do próprio bot àquele contato ainda leva a apresentação.
- **O que conta como já apresentado (§10 e U6, B1 da revisão do P10).** Só o que saiu para o serviço. O que ainda espera na fila não conta, e duas mensagens na fila podem repetir a apresentação; o que falhou não volta a contar depois que a fila esquece a linha (`starts.left_as`, no `messengers.db` 14).
- **Modelo aprovado não é apresentação (§10).** Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"): o modelo sai como foi aprovado, e a primeira mensagem de texto livre do bot àquela pessoa leva quem escreve e a linha de saída, mesmo depois de um modelo. Onde o serviço só aceita modelo para começar, isso acontece na primeira mensagem livre que o bot inicia.
- **Quantas falas uma mensagem de contato dá direito (§2, o próprio bot, P9).** Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"). Cada mensagem de quem está de fora dá direito a até 2 falas-resposta do bot (o aviso e um resultado) e só até 24 horas depois dela. Uma fala é o resultado de um turno, mesmo que o canal o parta em várias mensagens. Da terceira em diante, ou passadas as 24 horas (inclui o repasse parado), a fala é **início**: com a linha única ligada segue a regra de início inteira (demanda, permissão de escrever primeiro, limite do dia, horário e silêncio; sem permissão fica aguardando autorização); desligada, fica só na web, à vista do dono. Mensagem nova do contato abre nova conta e novo prazo. Sem como contar ou ler a idade, vale como início. A conta sai das linhas da conversa. Não muda o dono na web, a conversa direta dele com o bot nem grupo.
- **O que o bot devia a quem pediu para parar (seção 6).** A demanda aberta que o bot devia cumprir não é cancelada com o fim da sessão: fica parada, com o motivo `asked-to-stop`, para quem responde resolver por outro meio; não tenta de novo nem pede autorização para escrever. As demais da sessão são canceladas com o mesmo motivo. O quadro diz quem pediu só a quem opera o bot. Num grupo com bot de recursos, a parada sobe a ele uma vez, dizendo que ninguém escreva à pessoa; a demanda nunca volta a ser do bot: o que voltar de lá, concluído, a encerra, e sem isso ela segue parada. Decisão do Chefe por delegação do usuário.
- **Turno acordado que fala a um usuário (§8).** Decisão do Chefe por delegação de 31/12. Vale o canal preferido que ele escolheu, e “web” é só a web. Sem escolha, se a última mensagem dele naquela conversa veio pelo mensageiro, sai ali, como resposta a nada (não é início), depois do silêncio dele, conferindo na saída o acesso ao bot, o vínculo e o “parar”. Nos demais casos, fica na web.
