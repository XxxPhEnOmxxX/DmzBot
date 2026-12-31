# Spec — Canais C7: gatilhos e canais de evento na família “Canais” (2026-12-27-99)

**Aprovada em 2026-12-28 pelo Chefe, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** U1 a U5 respondidas em 2026-12-29 (abaixo). [Plano](../plans/2026-12-27-gatilhos-e-canais-de-evento.md) aprovado; implementada, com os limites no [relatório](../../../../.superpowers/sdd/2026-12-27-99-gatilhos-e-canais-de-evento/report.md). A prova real (U4) não foi feita.

Mudança [2026-12-27-99](../../../changes/registro/2026-12-27-99.md). ADRs: [0020](../../../architecture/decisions/0020-canal-de-entrada.md) (canal de evento), [0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) (mandato), [0022](../../../architecture/decisions/0022-conteudo-de-fora.md) (conteúdo de fora), [0027](../../../architecture/decisions/0027-quem-ve-cada-automacao.md) (quem vê a automação), [0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md) (linha) e [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) (mensageiros). Base: as specs da [84](2026-12-27-nucleo-do-modulo-de-canais.md), da [96, grupos](2026-12-27-canais-em-grupo.md), da [97](2026-12-27-bot-que-escreve-primeiro.md) e da [88](../../interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md). Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I).

O código foi lido na `main`, commit `d8b4c0c271`, e na branch da 96 (`dev/2026-12-28-96-chamado`), só para saber o contrato.

**Palavras.** *Canal de conversa* é o mensageiro (WhatsApp, Telegram): recebe e envia. *Canal de evento* é o que recebe avisos de outro sistema: só recebe. *Gatilho* é uma regra, presa à ligação entre um canal de conversa e um bot, que acorda esse bot sem ninguém o chamar. *Grupo* é o do mensageiro. *Pessoa vinculada* é o membro que ligou a conta do mensageiro à dele no DmzBot. *Responsável* é quem ligou o gatilho e responde por ele.

## Perguntas

### Só o usuário decide

O grilling não respondeu a estas quatro.

**Respondidas em 2026-12-29:** valem as recomendações, U1 a U5. **Citação:** “Prossiga com as recomendações das decisões pendentes” (usuário). A última coluna fica como registro. A U4 continua dependendo do usuário presente, por ser serviço real.

| Nº | Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- | --- |
| U1 | A regra “canal se configura só pela web” (N3) passa a valer também para o canal de evento? Hoje um bot monta e altera um canal de evento pela conversa, com a sua aprovação em cinco casos (ADR 0020, item 10). A N3 foi decidida falando de mensageiros. | **Manter como hoje no canal de evento.** O que dá acesso já pede o sim de uma pessoa, e retirar acabaria com uma função entregue: descrever um sistema e o bot montar o canal. Tudo o que esta mudança cria, inclusive os gatilhos, é só pela web. | O bot continua fazendo o que faz hoje, e nada novo entra pela conversa. |
| U2 | Uma palavra escrita no grupo por alguém **sem conta** pode disparar trabalho que age, como abrir um chamado? A Q38 diz que o gatilho segue o mandato. A L1 e a G4 da 96, já aprovada, dizem que membro sem vínculo só conversa e não faz o bot consultar sistema ligado. **Um “sim” aqui emenda a G4.** | **Não: só pessoa vinculada.** É o que a 96 aprovada diz, e quem precisa disparar pode vincular a conta. O custo é que fornecedor, morador ou cliente sem conta não inicia trabalho. | Só pessoa vinculada, com acesso ao bot, dispara por palavra. Não há outra opção na tela nem no servidor. |
| U3 | O texto que disparou o gatilho fica copiado na conversa do trabalho e na de outro bot, se o trabalho for repassado. Essas cópias seguem o prazo de 30 dias e o botão “apagar grupo”, que você aprovou na 96? É exclusão de dados, e a aprovação falava do que o bot lê no grupo. | **Sim, os dois.** A apresentação do bot promete 30 dias ao grupo. Uma cópia que dura mais quebra a promessa. | Os gatilhos de palavra e de pessoa nova não podem ser ligados. O de canal que caiu não guarda nada de fora e não espera. |
| U4 | Fazer a prova final nos dois grupos de teste da 96, com você presente? É serviço real. | **Sim, na mesma sessão da prova da 96**, para não marcar outra hora. | Só os serviços falsos, locais. |
| U5 | Vencidos os 30 dias, as **anotações** que o bot fez a partir do texto do grupo também saem? A 96 aprovada diz que a anotação fica; esta spec dizia que sai. Elas são da linha, não da conversa: a linha do repasse segue viva enquanto chega trabalho novo, e apagar só as conversas vencidas não tira a anotação feita do texto antigo. É exclusão de dados. | **Sim, as das linhas do gatilho e dos repasses dele.** Uma anotação pode repetir o que alguém escreveu, e o grupo foi avisado dos 30 dias. O custo é o bot perder o que aprendeu ali. | As anotações ficam. Nada as remove pelo prazo. |

### Já respondidas

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Mensageiro e canal de evento são a mesma coisa? | São uma família, “Canais”, com dois tipos, o mesmo gesto de ligação e a mesma leitura de estado. | Q37 |
| O canal de evento passa a enviar? | Não. Só recebe. | Q37, ADR 0020 |
| Que gatilhos existem? | Palavra num grupo acompanhado, pessoa nova no grupo e canal que caiu. | Q38 |
| Que regra o turno de gatilho segue? | A dos eventos, com mandato. Não a de conversa. | Q38 |
| O gatilho substitui o aviso de queda? | Não. O administrador continua avisado no Studio e pelo bot dele. | Q36 |
| Quem configura? | Quem pode administrar aquele canal, só pela web. | N3, Q27, Q41 |
| O bot pode falar no grupo sem ser chamado? | Só no modo Atua. Em Acompanha, só fala quando chamado. | Q18 |
| Onde fica o que vem do grupo? | Isolado. Nunca vira memória de pessoa, skill ou instrução. | L2, I2 |
| Quem lê conteúdo de grupo, em bot da organização? | Só o operador. | 82, D4 |
| Quando entra? | Na fase 5, depois dos grupos. | I10 |

### De desenho, decididas pelo Chefe em 2026-12-28

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| T1 | Quem pode criar um gatilho? | **Quem administra o canal e pode editar o bot**, a regra que os canais de conversa já têm, sem exigir `webhooks.create`. Administrar é `connectors.manage` no canal da organização ou do setor, e `connections.own` no canal pessoal, só para o dono. O canal de evento continua com `webhooks.create`. |
| T2 | Precisa de uma sétima permissão na ligação? | **Não.** Palavra e pessoa nova exigem a permissão `groups` da ligação. Canal que caiu não envia nem lê nada, e basta a ligação existir. |
| T3 | O gatilho de palavra vale para qual bot do grupo? | **Só para o que acompanha o grupo.** Os outros estão lá em Chamado (G6 da 96), e um gatilho deles leria o que não podem ler. |
| T4 | O de pessoa nova vale em Chamado? | **Não.** Só em Acompanha e Atua. Em Chamado, o que não chama o bot não chega a nenhum arquivo do servidor (critério 3 da 96). |
| T5 | O trabalho do gatilho pode falar no grupo? | **Só em Atua**, no mesmo teto de 4 falas por hora, com “Enviar e pagar” no mandato. **Emenda de 2026-12-29:** o trabalho de gatilho de grupo é confinado como o turno de grupo (seção 5). |
| T6 | Mensagem que tem a palavra **e** chama o bot? | **As duas coisas acontecem.** A conversa responde a quem chamou; o gatilho faz o trabalho à parte. O texto final do gatilho não vai ao grupo, então não há resposta dobrada. |
| T7 | “Voltou” também é gatilho? | **Não.** O grilling diz “canal que caiu”. Se ele volta antes de o trabalho começar, o trabalho é cancelado. |
| T8 | Webhook simples de um bot e evento de aplicativo entram na família? | **Não agora.** O pedido fala de canal de evento. Os dois continuam como itens do bot. |
| T9 | Trocar o segredo de um canal de evento vira operação do Studio? | **Não.** O valor novo aparece uma vez a quem trocou. Passar pela prévia e pelo histórico criaria lugares por onde ele poderia vazar. O nó abre a janela que já faz isso. |

## Objetivo

No Studio, tudo por onde o mundo de fora chega a um bot aparece como “Canais”, com o mesmo gesto e as mesmas palavras de estado. E um canal de conversa pode acordar um bot por três acontecimentos, com autorização dada antes.

**Três exemplos, de processos diferentes:**

- *Manutenção predial (palavra).* Num grupo acompanhado, um morador vinculado escreve “vazamento no 302”. O gatilho acorda o bot, que registra a ocorrência no sistema do condomínio, porque o mandato deixa. Ele não escreve no grupo, que está em Acompanha.
- *Turma de um curso (pessoa nova).* Quatro alunos entram no grupo em um minuto. Sai um trabalho só, que põe os quatro na planilha de presença. O grupo está em Atua, e quem o ativou marcou a planilha como “consultar e agir” ali. Por isso o bot pode dar as boas-vindas, uma vez.
- *Operação de uma loja (canal que caiu).* O número do WhatsApp fica dez minutos fora. O administrador recebe o aviso de sempre. O gatilho acorda o bot de plantão, que abre uma tarefa e avisa a pessoa da escala por outro canal.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta com o canal simulado e o motor falso, e os dois primeiros também contra o Telegram e o WhatsApp falsos.
2. Mensagem sem a palavra não deixa rastro do gatilho em nenhum arquivo.
3. Um acontecimento gera um trabalho, também com queda do servidor em qualquer ponto e com o serviço repetindo a notícia.
4. O trabalho nunca faz mais do que o mandato e as permissões atuais do responsável deixam.
5. Nada do que está escrito no grupo muda que bot acorda, com que instrução ou com que autoridade.
6. Nenhum caminho de bot cria, muda ou liga um gatilho.
7. O que um trabalho leu de um sistema não marcado para o grupo nunca sai no grupo, nem por um trabalho seguinte.
8. Quem não vê o canal não recebe do servidor nem o nó, nem a ligação, nem o gatilho, nem a contagem deles.
9. O segredo de um canal de evento não está em nenhuma resposta de leitura do Studio, prévia ou histórico.
10. Os testes de hoje do canal de evento passam sem mudança.

## Escopo

**Entra:** os três gatilhos, do acontecimento ao trabalho; mandato, responsável e lista em Automações; o canal de evento como nó completo; ligação do canal de evento por gesto; estado comum aos dois tipos; a entrada de outra pessoa no Telegram e no WhatsApp.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| puxar a linha, prévia, histórico e desfazer | [88](../../../changes/registro/2026-12-27-88.md); aqui só as famílias de operações |
| modos de grupo, leitura em lotes, apresentação, fala por iniciativa | [96](../../../changes/registro/2026-12-27-96.md) |
| escrever primeiro a uma pessoa | [97](../../../changes/registro/2026-12-27-97.md); o trabalho do gatilho usa a regra da automação de lá |
| API oficial do WhatsApp | [98](../../../changes/registro/2026-12-27-98.md) |
| novo editor de fluxo do canal de evento | não há; o de hoje abre pelo nó |
| palavra de quem não tem conta | só com o “sim” da U2, em passo próprio |
| saída, reação e enquete como gatilho; expressão regular; palavra julgada por modelo | não pedido |

**Travas.** Palavra e pessoa nova dependem da 96 com Acompanha e o prazo de 30 dias na `main`. Todos dependem da correção `2026-12-28-08` (ainda em branch, da exec-95), que guarda a automação de origem no trabalho repassado. As operações dependem do T2 e do T3 da 88. **O gatilho de queda não usa nada que a 96 ainda não entregou**, e a parte do canal de evento não depende da 96.

## O que já existe

- **Nó de canal de evento.** O Studio já mostra o canal de evento como nó e como item dos bots que ele acorda (`server/studio/automations.ts`), sem nenhuma ação, linha, endereço ou mandato. Um canal com bot que a pessoa não vê some inteiro.
- **Filtro.** As condições já moram no passo “decidir” do fluxo. O que falta é mostrá-las na ligação.
- **Fila de eventos.** `enqueueWebhook` já dá uma execução por acontecimento, com reconhecimento de repetição e ordem por assunto. O texto do acontecimento só é montado quando o trabalho começa (`batchRef`).
- **Mandato por automação**, guardado pelo id, com pausa quando o responsável perde a permissão.
- **Queda.** O supervisor de conexões já avisa uma vez, depois de dez minutos fora ou na recusa do serviço.
- **Pessoa nova.** O contrato das conexões já tem `joined` com `bot: false`, que nenhuma conexão emite e a entrada ignora.

## O que os serviços dizem quando alguém entra

Conferido em 2026-12-28, sem levar dado do projeto.

| | Telegram | WhatsApp por QR Code |
| --- | --- | --- |
| Notícia | Mensagem de serviço `new_chat_members`, que chega a qualquer bot, também com o modo de privacidade ([Features](https://core.telegram.org/bots/features)). Se o bot é administrador, também `chat_member`, que precisa ser pedido em `allowed_updates` ([Bot API](https://core.telegram.org/bots/api)). | `group-participants.update` com `add` ([documentação do Baileys](https://www.mintlify.com/whiskeysockets/baileys/concepts/events)). |
| Risco | Em 2021 o Telegram avisou que a mensagem de serviço deixaria de existir em grupos grandes ([histórico](https://core.telegram.org/bots/api-changelog)). Não achei confirmação de que isso ocorreu. | O id pode vir como LID ou como telefone ([issue 1737](https://github.com/WhiskeySockets/Baileys/issues/1737)). |
| Robô | Vem marcado como robô, e a conexão o descarta. | Parece uma pessoa. |
| Nome | Vem junto. | Não consta. Aparece quando a pessoa escreve. |

Por isso a conexão do Telegram ouve as duas notícias, e o núcleo conta a mesma pessoa uma vez só. A tela diz que, em grupo grande do Telegram, o bot pode precisar ser administrador.

## Design

### 1. O gatilho

Um gatilho pertence a **uma ligação** entre um canal de conversa e um bot. A ligação “bot de cada pessoa” não aceita gatilho, porque não diz qual bot acordar.

| Campo | O que é |
| --- | --- |
| tipo | `word` (palavra), `newcomer` (pessoa nova) ou `down` (canal que caiu) |
| nome | até 60 letras; é como aparece em Automações |
| grupos | em `word` e `newcomer`, a lista escolhida, com ao menos um. Não há “todos”: grupo novo só entra por decisão de alguém (Q35) |
| palavras | em `word`, de 1 a 20, cada uma com 2 a 60 letras |
| freio | em `word` e `newcomer`, quantos disparos por pessoa e por grupo a cada dez minutos: 3 e 20 de início, ajustáveis de 1 a 20 e de 1 a 100 por quem administra o canal |
| instrução | o que o bot deve fazer, escrita pelo responsável, até 4.000 letras |
| responsável e mandato | os da ADR 0021 |

**Nasce desligado.** Ligar pede o mandato, num passo só, como em toda automação.

**Estado mostrado**, calculado na leitura e nunca gravado em dobro:

| Estado | Quando |
| --- | --- |
| ligado | pode disparar agora |
| esperando | está ligado, mas algo da ligação não deixa: grupo parado, modo que não serve, ligação sem `groups`, canal desligado. Volta sozinho, e o motivo aparece |
| pausado | o responsável perdeu a permissão ou o acesso; é a pausa comum das automações |
| desligado | alguém desligou |

### 2. Quando dispara

**Palavra.**

- Só em grupo **ativo**, em **Acompanha ou Atua**, do bot que acompanha (T3), e só com mensagem que a 96 já decidiu guardar. O gatilho nunca faz guardar uma mensagem a mais.
- A comparação é do servidor, sem modelo: sem acento, sem maiúscula, espaços iguais, palavra ou frase inteira. “gás” encontra “GAS” e não encontra “gasto”.
- Nota de voz conta quando a transcrição da 96 fica pronta, isto é, com o lote.
- Só com mensagem de **pessoa vinculada, com acesso ao bot** (U2).
- **Não dispara:** edição; mensagem encaminhada, porque a palavra não é de quem a passou; mensagem do próprio número, de outro bot da casa, de membro bloqueado, ou de antes da apresentação.
- Mensagem que chegou enquanto o servidor estava parado dispara, e o trabalho recebe a hora em que ela foi escrita.

**Pessoa nova.** Dispara com a entrada de outra conta num grupo ativo em Acompanha ou Atua (T4), depois da apresentação. A mesma pessoa no mesmo grupo conta uma vez a cada dez minutos. O próprio bot e outro bot da casa não contam.

**Outro bot da casa** é a conta de qualquer canal de conversa deste servidor do mesmo serviço. O servidor já guarda a marca embaralhada da conta de cada canal (`accounts`), e compara com ela quem escreveu ou entrou, pelos ids que o serviço informa. No Telegram isso nem chega: a conexão descarta mensagem e entrada de robô. Se a conta de um canal da casa não se lê, o gatilho não dispara.

**Canal que caiu.** Dispara no mesmo instante do aviso da Q36: dez minutos fora ou recusa do serviço. Não dispara quando alguém desliga o canal, quando ninguém concluiu o pareamento, nem quando o serviço só limita o envio. É **uma vez por queda**, também se o servidor reiniciar no meio: a queda fica gravada até o canal voltar.

### 3. Do acontecimento ao trabalho

1. O acontecimento é gravado **antes** de a conexão receber a confirmação, selado, na mesma transação da mensagem.
2. Acontecimentos do mesmo gatilho e grupo se juntam: um minuto para palavra, dois para pessoa nova, até 20 por trabalho. Canal que caiu não espera.
3. **Freio de abuso**, por janela de dez minutos em cada gatilho e grupo: até 3 acontecimentos da mesma pessoa e até 20 do grupo inteiro, valores iniciais que quem administra o canal ajusta. O que passa disso é descartado sem guardar texto, e só é contado. A conta fica no banco e não zera ao reiniciar.
4. Há um trabalho por vez para cada gatilho e grupo. O que chega enquanto ele roda espera o próximo.
5. Passando de 100 à espera, os seguintes também só são contados. O trabalho lê “e mais N, não guardados”, e o responsável é avisado uma vez por dia.
6. Na hora de começar, tudo é relido: gatilho, ligação, permissão, grupo, modo, responsável. O que deixou de valer é descartado, e o texto selado some.
7. O conteúdo selado é apagado quando o trabalho começa. Fica só a marca embaralhada, por 30 dias, para reconhecer a repetição.

Se o servidor cai entre pôr na fila e anotar que pôs, ele põe de novo com a mesma identificação, e a fila devolve a execução que já existe.

### 4. O trabalho

- **Autoridade.** Permissões atuais do responsável, donos e configuração do bot, e mandato, na regra da ADR 0021. É um tipo de automação novo, `messenger-trigger`, com responsável, mandato e registro de execução, como o item 7.5 dela prevê. O membro que escreveu não dá nem tira autoridade.
- **O que o bot lê.** Primeiro o servidor diz que gatilho foi, de que canal e a instrução do responsável. Depois, dentro do bloco de dado de fora, vêm os textos, com número do membro e a hora. A conversa fica marcada como de fora (ADR 0022).
- **Não carrega o resto do grupo.** O trabalho recebe só as mensagens que dispararam. Quem lê o grupo é a linha do grupo.
- **Linha.** Uma por gatilho e grupo, separada da linha do grupo, com uma sessão por trabalho. Usa a origem `group` com fonte própria, `messenger-trigger:<id>`. Essa origem já tem três fontes: a demanda, o canal de evento cujo assunto é um grupo e o grupo de mensageiro. Quem precisa saber se é grupo de mensageiro pergunta a `groups.of(threadId)`, da 96, que olha a fonte. A linha só é lida pelo operador. As anotações dela servem ao trabalho seguinte, e por isso contam na seção 5.
- **Bot pessoal.** O gatilho do canal pessoal só acorda o bot do dono. Como a linha é de fora, a memória e as conversas do dono não entram.
- **Repasse.** Gatilho de grupo não repassa (seção 5). O de canal que caiu repassa e carrega a automação de origem, pela regra da 2026-12-28-08.
- **Pergunta sem ninguém.** Nunca abre cartão para o grupo. O que sai do mandato é recusado ou espera o responsável, como ele escolheu.
- **Fim.** O texto final fica na conversa do trabalho. Falha avisa o responsável, como nas outras automações.

**Quem vê.** O responsável e quem vê as automações daquele bot veem nome, estado, hora e resultado (ADR 0027). O texto, só o operador do bot; em bot pessoal, o dono.

### 5. O trabalho de um gatilho de grupo é confinado, e é assim que ele fala

**Emenda de 2026-12-29**, aprovada pelo Chefe em 29/12. Substitui a seção 5 anterior, em que o trabalho rodava solto e a linha deixava de falar ao ver algo que o grupo não pudesse ver. Pela regra anterior, um bot comum marcava a linha já no primeiro trabalho, porque o motor tem arquivos, busca e ajudantes, e nunca falava. **Citação:** “Prossiga com as recomendações das decisões pendentes” (usuário, 2026-12-29), com a fala confinada entre as recomendações.

**Quais trabalhos.** Os de palavra e de pessoa nova, em Acompanha e em Atua. O de canal que caiu não tem grupo e não muda.

**Como roda.** Como o turno de grupo da 96 (seção 5 da spec dela):

- o motor não tem nada seu: sem comando, arquivo, navegador, busca, imagem, ajudante nem servidor configurado na máquina;
- das rotas internas, só as que um turno de grupo tem; sem repasse, outras conversas, pessoas, rotinas ou configuração;
- conexões, só as marcadas para aquele grupo, chamadas pelo servidor. Em “consultar e agir”, as leituras listadas e as ações; em “só agir”, a ação, e o bot lê apenas se foi feita ou não;
- do que o bot sabe, só o que é comum, como no turno de grupo; nada de pessoa, de outra conversa ou de outro trabalho;
- o motor não pergunta nada a ninguém: pedido dele é recusado na hora.

**O que muda em relação ao turno de grupo é a autoridade.** Ninguém do grupo pede: quem responde é o responsável, pelo mandato, relido a cada chamada. A marca da conexão diz o que o grupo alcança; o mandato diz o que o gatilho faz. **Valem os dois.** Ação de classe que o mandato cobre é feita na hora; a que ele não cobre é recusada ou espera o responsável, fora do grupo, como ele escolheu. “Comandos” no mandato não tem efeito em gatilho de grupo.

**Motor que não confina** (os mesmos que a 96 não aceita em grupo): o trabalho não começa, o texto selado some, e o gatilho aparece “esperando”, com o motivo. Se não se sabe se confina, é não.

**Falar.** O trabalho não fala sozinho: pede ao servidor, por ferramenta, sem dizer o grupo. Sai só se: o grupo está em Atua, ativo, sem pedido de silêncio em vigor (G11 da 96); o mandato inclui “Enviar e pagar”; cabe no teto de 4 falas por hora, o mesmo da iniciativa; e a linha está limpa.

**O que “confinado” garante.** A linha do gatilho não recebe nada que um turno daquele grupo não pudesse receber: o que foi escrito no grupo, o que as conexões marcadas respondem e o que o bot sabe em comum. A marca de “viu mais” continua como segunda barreira: se algo escapar da cerca, a linha é marcada **antes** de a chamada seguir, não fala mais, e a tela diz quando e por quê. Marca que não se grava recusa a chamada; marca que não se lê recusa a fala.

**O que não garante.** A instrução que o responsável escreveu é lida pelo trabalho e pode aparecer no grupo, inclusive porque um membro a pediu. O mesmo vale para as instruções do bot e o que ele sabe em comum, como em qualquer turno de grupo.

**Ao ligar**, a confirmação diz, antes do primeiro disparo:

1. que nesses grupos o bot trabalha sem arquivos, comandos, navegador, busca e repasse, e só alcança as conexões marcadas para o grupo;
2. o nome dos grupos em que nenhuma conexão está marcada, onde ele não alcança sistema nenhum;
3. quando o mandato inclui “Enviar e pagar” e há grupo em Atua: que ele pode falar no grupo, e que o que está na instrução pode aparecer ali;
4. quando o mandato libera comandos: que em grupo eles não valem.

### 6. Canal de evento como nó

| No nó | De onde vem | Quem recebe |
| --- | --- | --- |
| nome, lugar, estado | já existe | quem vê o canal hoje |
| endereço | “tem endereço” ou “consulta o sistema a cada N minutos” | o mesmo |
| segredo | só “guardado” ou “falta” | quem pode mudar o canal |
| mandato | nome do modelo e do responsável | quem pode mudar o canal |
| ações | as que o servidor deixa àquela pessoa | cada uma |

O **valor** do endereço e do segredo só sai pela rota que já existe (`/api/event-channels/:id/address`), a pedido, a quem pode mudar o canal. Aberto o nó, o editor, o registro de eventos, o teste e o arquivo são os de hoje.

**A ligação.** Cada vaga do fluxo que tem bot ou setor vira uma linha do canal até ele. Na linha aparece o **filtro**: as condições do passo “decidir” que levam àquela vaga, em frase, ou “todos os eventos”. É uma leitura do fluxo, feita a cada vez. Não há segundo lugar onde o filtro more, e mudar o filtro abre aquele passo no editor.

Quem recebe o filtro é quem recebe o fluxo pela rota de hoje. As outras pessoas não recebem nem que ele existe.

**O gesto.** Puxar a linha do canal até um bot escolhe a vaga, com a prévia da 88:

- uma vaga só: vai direto; várias: a pessoa escolhe pelo nome do passo;
- vaga com um bot: a prévia pergunta se troca ou se divide entre os dois, no modo de distribuição que o fluxo já tem;
- canal ligado com a mudança: vale a aprovação “destino” da ADR 0020, com o texto que o servidor já monta;
- setor como destino segue a regra atual de grupos.

Tirar a linha esvazia a vaga. Se isso deixa o canal sem ter quem acordar, a prévia diz que ele vai pausar, como já acontece quando um bot é apagado.

### 7. Uma leitura de estado para os dois tipos

O servidor traduz o estado de cada tipo para a mesma lista curta. O motivo exato continua ao lado.

| Mostra | Canal de conversa | Canal de evento |
| --- | --- | --- |
| ligado | `on` | `on` |
| só observando | — | `watching` |
| ligando | `connecting` | — |
| precisa de alguém | `pairing`, `refused` | `paused` com motivo |
| fora do ar | `down` | — |
| desligado | `off` | `paused` por uma pessoa |
| rascunho | — | `draft` |

Estado que não está na tabela aparece como “precisa de alguém”. Um tipo novo não pode parecer saudável por falta de tradução.

**Permissões não se misturam.** Canal de conversa continua pedindo `connectors.manage`, ou `connections.own` no pessoal. Canal de evento continua pedindo `webhooks.create` e edição dos bots. Ser da mesma família não dá a ninguém o que ele não tinha.

## Interfaces e UX

**Operações**, todas só pelo caminho `screen`, com prévia, histórico e desfazer da 88:

| Família | Operações |
| --- | --- |
| gatilho | `add_trigger`, `change_trigger`, `turn_trigger`, `take_trigger` (assumir), `remove_trigger` |
| canal de evento | `link_event_channel`, `unlink_event_channel`, `turn_event_channel` |

O histórico guarda ids e nomes de campo. Palavra, instrução e nome de grupo não entram.

**Na ligação de um canal de conversa** aparece “Gatilhos”, com os que há e “Adicionar gatilho”. O formulário é uma página só:

1. *Quando*: “alguém escreve uma palavra”, “alguém entra no grupo” ou “este canal cai”. O que não pode mostra o motivo.
2. *Onde*: os grupos que servem. Os outros aparecem esmaecidos, com o que falta.
3. *Palavras*, com um campo “experimente uma frase”, que responde na hora se dispararia, e a frase “só quem vinculou a conta dispara”.
4. *O que o bot faz*.
5. *O que ele pode fazer sozinho*: a escolha de mandato que já existe. Num grupo em Atua, a tela avisa quais conexões do bot, se usadas, tiram dele a fala no grupo.

**Em Automações** o gatilho aparece na mesma lista, com a frase “Quando alguém escreve ‘vazamento’ em *Condomínio*”. A palavra só aparece a quem administra o canal. Os outros leem “Quando alguém escreve uma das palavras escolhidas”, e quem não vê o grupo, “num grupo que você não vê”. Dali se liga, desliga, assume e acompanha.

**Avisos ao responsável:** falhou, pausou, descartou por excesso, no máximo um por dia.

**Textos** em `en.json` e `pt-br.json`. Estados sempre em palavra, nunca só em cor. Tudo funciona por teclado e a 390 px.

## Dados

| Onde | O quê |
| --- | --- |
| `identity.db` | `messenger_triggers` (id, ligação, tipo, nome, freio, instrução, palavras, responsável, ligado, motivo da pausa, revisão, datas) e `messenger_trigger_groups` (gatilho, grupo). Some com a ligação, com o canal ou com o bot |
| `messengers.db` | `trigger_events`: o que espera, com texto selado e marca embaralhada; `trigger_overflow`: quantos foram descartados, sem texto; `trigger_lines`: linha que “viu mais”; `trigger_outages`: queda aberta de cada canal |
| `mandates.json` | o mandato, pelo id do gatilho, como nas outras automações |
| `event-channels.db` | nada muda |

Só tabelas novas. As versões são as próximas livres no dia, conferidas no plano. Não há migração, porque não há instalação em produção.

**Exportar um bot** não leva os gatilhos dele. Restaurar o servidor inteiro traz o gatilho como estava.

**Prazo (U3).** A conversa do trabalho disparada por texto ou entrada de um grupo segue os 30 dias da 96 e sai com “apagar grupo”, junto com o que estava à espera. As anotações da linha ficam até a resposta da U5. **O mesmo vale para toda conversa de repasse que nasceu dela, também repasse de repasse.** Se não dá para saber de onde um repasse veio, ele conta como vindo do gatilho. **Sem `features.singleLine` a origem do repasse não é gravada**, e o prazo não o alcançaria: com a chave desligada, o servidor recusa ligar os gatilhos de palavra e de pessoa nova e diz o motivo (decisão do Chefe em 2026-12-29, revisável).

**Limite:** o que o bot gravou num sistema ligado, como o chamado aberto, não é do DmzBot e não é apagado. A tela de “apagar grupo” diz isso.

## Segurança e operação

| Ameaça | Resposta |
| --- | --- |
| membro escreve a palavra e uma ordem | é dado; a instrução é do responsável, e o mandato limita a ação |
| membro repete a palavra sem parar | 3 por pessoa e 20 por grupo a cada dez minutos; o resto é descartado e contado |
| membro usa o gatilho para tirar dado interno, no mesmo trabalho ou no seguinte | seção 5: o trabalho é confinado e não alcança o dado; se algo escapar, a linha marcada não fala |
| dois bots se provocam | o próprio número e outro bot da casa não disparam; robô de fora não é vinculado; a fala tem teto |
| gatilho criado por bot | recusado por qualquer caminho, com qualquer mandato |
| responsável sai da empresa | pausa antes do próximo trabalho |
| gatilho amplia o que o bot lê | só olha mensagem que a 96 já guarda |
| registro técnico conta conversa | log e auditoria levam id do gatilho, tipo e resultado; nunca palavra, nome ou grupo |
| fecha por padrão | estado, modo, vínculo ou permissão que não se lê vale “não dispara” |

**Auditoria:** criar, mudar, ligar, desligar, assumir e remover, com quem fez. **Desligar tudo:** desligar o canal para os gatilhos de grupo na mesma hora.

## Verificação

- Prova por tabela de quando dispara: tipo × modo × estado do grupo × quem escreveu × tipo de mensagem, com outro bot da casa em outro canal.
- Leitura em bruto dos bancos, do WAL e do log: sem disparo, nenhum rastro.
- Queda forçada em cada um dos passos da seção 3.
- Mandato: cada classe, dentro e fora, com quem perdeu a permissão no meio.
- Fala no grupo: cada condição quebrada sozinha. Confinamento: cada rota fechada, cada ferramenta do motor e cada conexão sem marca, recusadas no trabalho de um gatilho de grupo; a cerca retirada é pega. Segunda barreira: dois trabalhos em sequência, em que o primeiro escapa e anota e o segundo tenta falar, com e sem reinício no meio.
- Leitura do Studio com quem administra, quem só vê e quem não vê; o segredo plantado não aparece em nenhuma resposta.
- Os três exemplos de ponta a ponta. Telas no Chrome, nos dois idiomas, a 390, 1024 e 1440 px.

**Prova real (U4), com o usuário presente:** palavra e entrada num grupo do Telegram, com o bot administrador e sem ser; as mesmas no WhatsApp; desligar o aparelho por dez minutos. Este servidor é só de desenvolvimento: a prova roda onde a da 96 rodar.

## Escolhas técnicas

| Escolha | Motivo |
| --- | --- |
| Gatilho em tabela própria, e não como canal de evento escondido | A ADR 0035 separa os dois módulos. Um canal escondido traria endereço, segredo e fluxo que ninguém pediu, e o texto do grupo moraria num banco sem o prazo da 96 |
| Reusar a fila `enqueueWebhook` | Já dá repetição, ordem, recuperação, cancelamento e espera por aprovação. Uma segunda fila teria de provar tudo isso de novo |
| Mandato em `mandates.json` | É onde estão os das outras automações, e a tela de escolha e a troca de responsável já o usam |
| Linha `group` com fonte do servidor, e não `item` | `item` pode ser lida por todos que conversam com o bot. O texto do grupo só pode ser lido pelo operador |
| Comparação num módulo de `shared/` | O campo “experimente uma frase” e o servidor respondem igual |
| Gancho na transação da mensagem | Fora dela, uma queda no meio perderia o disparo |
| Filtro derivado do fluxo a cada leitura | Uma cópia ficaria diferente do que o canal faz |
| Marca de “viu mais” na linha, gravada antes da chamada | As anotações passam de um trabalho a outro. Olhar só o turno deixaria o segundo contar o que o primeiro leu |
| Permissão pela regra de administrar o canal | É a que o servidor já aplica aos canais de conversa, e não tira do dono de um bot pessoal o que é dele |
| Entrada de pessoa pelo `joined` que já existe | O contrato já a descreve; não muda |
| Nenhuma ADR nova | Nada aceito é contrariado: a ADR 0021 já prevê forma nova de disparo, e a 0035 só proíbe o fluxo, o banco e as regras do canal de evento, que o gatilho não usa. No fechamento entram uma linha na tabela do item 7 da 0021 e uma nota na 0035. **Se a U1 vier “só pela web”**, aí sim é preciso uma ADR que emende o item 10 da 0020 |

## Riscos

- **Depende de muita coisa em curso.** Palavra e pessoa nova esperam a 96 ligar Acompanha e Atua. A parte do canal de evento e o gatilho de queda podem ir antes.
- **Entrada em grupo grande do Telegram** pode não chegar se o bot não for administrador. A tela avisa, e a prova real confirma.
- **O WhatsApp pode informar a mesma pessoa por dois ids.** Se a conexão não os juntar, uma entrada conta duas vezes no mesmo trabalho. O custo é uma linha repetida. Se outro número da casa aparecer só pelo telefone, a entrada dele pode contar como a de uma pessoa; por palavra ele não dispara, porque não é vinculado. A prova do P13 mede os dois casos.
- **Escrita sem espaço entre palavras.** A palavra só conta inteira, sem letra encostada. Em japonês ou chinês ela só é achada isolada ou junto de pontuação. Limite conhecido.
- **Palavra comum demais** gera muito trabalho. A tela mostra quantas vezes o gatilho disparou nas últimas 24 horas.
- **Confinar tira capacidade.** O trabalho de um gatilho de grupo não lê arquivo, não navega, não busca e não repassa, também em Acompanha. O que ele precisa de um sistema vem de conexão marcada para o grupo.
- **O repasse precisa dizer de onde veio.** O prazo só alcança os repasses se a linha própria deles, em obra na 81, guardar a linha de origem. Sem isso, o P10 não fecha.
