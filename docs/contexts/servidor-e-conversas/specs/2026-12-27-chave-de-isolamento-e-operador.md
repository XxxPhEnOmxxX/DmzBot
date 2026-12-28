# Spec — Chave de isolamento contínua, frente única e operador (2026-12-27-82)

**Aprovada pelo usuário em 2026-12-27** (“Todas recomendações”, relatado pelo Chefe), com D1 a D5. Grillings: [linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) (R1 a R6) e [canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (L2, L5, L9, N1 a N4, os pontos de coerência I2, I5, I6, I7 e I11, e o roadmap). ADR: [0034](../../../architecture/decisions/0034-linha-por-chave-e-operador-do-bot.md), aceita. Plano: [2026-12-27-chave-de-isolamento-e-operador](../plans/2026-12-27-chave-de-isolamento-e-operador.md).

## Objetivo e experiência

Hoje a memória isolada de um assunto de canal pertence à conversa: o mesmo assunto em outra conversa começa do zero. Quem fala com um bot não sabe o que as outras sessões dele fazem, e ninguém pode ajudar numa sessão que não é sua.

Depois desta mudança:

- o bot lembra por **chave** (uma pessoa, um pedido, um lote, um grupo), por quantas sessões ela tiver;
- quem conversa com o bot fala numa frente só, que sabe o que está em andamento;
- quem tem a permissão de **operador** olha e age através das chaves, com registro;
- o que o bot muda sozinho na própria memória e nas próprias skills aparece na Atividade, com o bot como autor.

**Critérios de sucesso.** Um assunto que encerra e volta encontra as notas e o estado final. Nenhum turno lê outra chave sem um operador identificado e uma linha de registro. O servidor não tem palavra nem regra de um processo específico.

## Escopo

**Entra:** linha por chave; sessões, herança e estado curto; frente e quadro; operador; pausar, orientar, cancelar, assumir; linha de operação e contagens; procedimento que sobe; 20 sessões por bot; autoria do bot na Atividade.

**Fica fora:** demandas, prazos e lembretes ([81](../../../changes/registro/2026-12-27-81.md)); canais de mensagem e o envio para fora ([84](../../../changes/registro/2026-12-27-84.md)); as telas do quadro, da linha de operação e de assumir, que são do Studio (85 a 91), sobre as rotas daqui; agentes externos; retirar a conversa manual; teto de gasto; política nova de retenção. As conversas existentes não são migradas.

**Quando aparece (I11).** A 82 fica pronta no servidor antes, mas a linha única só aparece ao usuário no último passo do roadmap, depois do P15 da 82 e do P15 da 81; a [86](../../../changes/registro/2026-12-27-86.md) entra na `main` sem ela ([decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md) de 2026-12-27, que emenda o I11). Até lá, quadro, ferramentas da frente e a seção “Operadores” ficam atrás de uma chave de recurso desligada, que esse passo liga e retira. Responder ao lado de um assunto ocupado (item 3) também fica atrás dela. O resto do que não é tela nem frente vale desde a entrega: memória pela chave, 20 sessões, fila e o bot como autor na Atividade.

A 82 vem antes da 81 (roadmap dos canais). Onde uma decisão depende da demanda, a 82 entrega o mecanismo e a 81 o aciona.

## Design

### 1. Linha (R1 Q2, Q3, Q4)

A linha é o par bot × chave. O registro guarda: identificador opaco, bot, origem (`person`, `room`, `item`, `contact`, `group`), referência da chave e rótulo de tipo. A referência é a que o canal já calcula com chave secreta; o valor nunca fica em claro.

| Origem | Público | De onde vem |
| --- | --- | --- |
| pessoa | `member:<pessoa>`, como hoje | conversa com o bot |
| sala | `room:<sala>`, como hoje | sala do grupo (R6 Q4) |
| item de processo | `subject:<linha>` | assunto do canal de entrada |
| contato ou grupo externo | `subject:<linha>` | declarado no canal; usado pela 84 |

O público do assunto passa a ser nomeado pela linha, não pela conversa. Notas, tabelas, pasta e casa do motor seguem o público. Uma conversa de canal sem linha gravada continua nomeada por ela mesma.

A regra de leitura e escrita não muda: a sessão lê o comum do bot e da organização, lê e escreve a própria chave, e nada sobe sozinho.

O nó de assunto do canal ganha quatro opções:

- `memory`: `continuous` (padrão) ou `disposable`. Descartável cria uma linha por sessão, que é o comportamento de hoje.
- `about`: `item` (padrão), `contact` ou `group`.
- `label`: tipo, até 40 caracteres, escrito na configuração e nunca tirado do evento.
- `onBusy`: `answer` (padrão) ou `wait`. O nome era `queue`; mudou no P4 porque a guarda de vocabulário dos canais proíbe essa palavra. O comportamento é o mesmo.

Evento de canal sem assunto abre linha descartável. A memória de uma linha é apagada com a última conversa dela, ou com o bot.

### 2. Sessões e estado curto (R2 Q4, R6 Q2)

Uma linha tem uma ou mais sessões; cada sessão é uma conversa. Encerrar grava o estado final. A sessão seguinte recebe as notas da linha e os estados finais das três últimas.

O estado curto tem objetivo, feito, pendente e travado em quê, até 1.200 bytes, com a separação entre fato e hipótese do resumo da [79](../../../changes/registro/2026-12-27-79.md). O servidor o atualiza ao fim de cada turno de sessão de trabalho:

- situação, horários e motivo do bloqueio (pergunta, autorização, limite, falha) vêm do próprio servidor;
- objetivo, feito e pendente vêm de uma chamada curta de modelo auxiliar, com o estado anterior e só o último turno. Turno sem ferramenta e sem pedido novo não chama o modelo;
- se a chamada falha, fica o texto anterior, marcado como atrasado.

O texto do estado é conteúdo da chave e segue o público dela.

**Sessão parada (decisão do Chefe de 2026-12-28, por delegação).** Com `features.singleLine` ligada, uma sessão em que nada acontece há um prazo encerra como `done`, sem autor e sem resumo. As notas e o texto do estado já nasceram nos turnos. O que chega depois abre outra sessão da mesma linha, com as notas e os estados finais, e sem as mensagens antigas.

- **Prazo:** 168 horas, o mesmo padrão do nó de assunto (`shared/idle-hours.ts`). A ligação entre canal de mensagem e bot pode mudar o seu, de 1 a 8.760 horas ou “nunca”. A tela disso é da 87.
- **Conta desde:** a última mensagem de qualquer lado, a abertura da sessão, o fechamento da última demanda da conversa ou da linha, ou a última pausa, retomada, assunção ou devolução da linha.
- **Seguram a sessão, sem limite de tempo:** demanda aberta, inclusive `stalled`, que espera alguém no quadro; turno em curso; trabalho repassado a um colega ou a uma sala que ainda não voltou; mensagem ou execução esperando a vez; o que chegou ou vai sair pelo mensageiro e ainda não foi entregue; pergunta aberta; linha pausada ou assumida. O texto “pendente” do estado não conta, porque vem de um modelo. Um turno que deixa algo pendente já mantém a demanda aberta.
- **Origem:** vale para `contact`, `group` e `item`. Conversa de pessoa e de sala nunca encerra, nem as extras.
- **Quem cuida do prazo:** se um canal de entrada tem a conversa aberta no registro dele, o prazo é o `idleHours` do canal. Isso se sabe pela conversa, e não pela linha. A sessão que o servidor abre ao despertar uma demanda de `item` não está nesse registro, então quem a encerra é esta varredura.
- **Canal de entrada:** com a chave ligada, o assunto só encerra parado se a conversa dele também passou do prazo por esta mesma regra. Com a chave desligada, contam só os eventos, como antes.
- **Reinício:** não há relógio por sessão. A varredura roda de hora em hora sobre o que está gravado. A primeira é uma hora depois da partida, para o que chegou nesse meio-tempo entrar antes na sessão dele. Se o servidor para entre encerrar a sessão e fechar a conversa, a varredura seguinte a fecha. Linhas, demandas ou mensageiros que não podem ser lidos: a sessão não encerra.

### 3. Frente e quadro (R2 Q1, Q2, Q3; R1 Q6; L5)

A frente é a conversa em que alguém fala com o bot: a principal da pessoa, a da ligação com outro bot ou a sala. Evento de processo vai direto à sessão da chave, sem frente.

A cada turno a frente recebe o **quadro**: linha, tipo, situação, desde quando e motivo do bloqueio. Nenhum título, pedido ou resposta. Com nada em andamento, o quadro não ocupa nenhum byte. O limite é de 20 linhas e 1.500 bytes; o resto vem por ferramenta. Quem pergunta vê a própria linha; o operador, na conversa privada dele, vê todas as linhas do bot.

Trabalho longo pedido na frente vai para uma sessão da mesma linha, pela ferramenta que já abre conversas. Chegando algo novo numa linha de canal ocupada:

- `answer`: abre-se uma sessão curta da mesma linha, com o estado da que trabalha. Ela responde e, quando o canal tem mandato de gravar, pode orientar a outra, que segue;
- `wait`: espera a vez, como hoje.

Com `features.singleLine` desligada, todo canal espera a vez, qualquer que seja a configuração dele, exatamente como antes da 82. (Emenda do Chefe, 2026-12-27, em consequência da [decisão do usuário](../../../changes/decisions/2026-12-27-chave-da-linha-unica.md) pela opção A: nada da linha única muda para quem usa até o último passo do roadmap.)

A mensagem da mesma pessoa pela web e por um mensageiro cai na mesma linha. A linha guarda por onde veio a última mensagem, e a resposta sai por ali.

**Destino da resposta (I5).** O servidor resolve a cada turno o canal de destino e o que ele suporta: tabela, cartão e anexo. O que não cabe vira anexo ou link para a web. Aqui fica só o gancho: a web é o único destino, suporta tudo, e por isso nada muda nela, nem um byte no prompt. A 84 cadastra os outros destinos e a conversão.

### 4. Operador (R2 Q3, Q5; L9)

Operador é uma concessão **à parte** dos níveis ver, conversar e editar, por bot, a uma pessoa ou a um bot conectado por ligação ativa. Concede quem tem `bots.manage` ou responde pelo grupo do bot. A concessão é conferida a cada uso e cai com a conta desativada, a ligação desfeita ou o bot apagado. O bot pessoal nunca tem operador.

| Ação | Efeito |
| --- | --- |
| ler | estado, notas e mensagens de uma linha |
| orientar | mensagem à sessão, assinada pelo operador |
| pausar, retomar | nenhum turno novo começa na linha; o que chega espera |
| cancelar | para o turno e encerra a sessão; o próximo evento abre outra |
| assumir, devolver | as mensagens entram na conversa e o bot não responde; ao devolver, ele lê o que houve |

O operador lê e age pela frente, por ferramenta, e pelo Studio, pelas rotas. Assumir e devolver são só pelo Studio (L9). O interlocutor comum só age na própria linha.

Quem conversa com o bot ou o edita lê as linhas `item`, como hoje. Linhas `contact` e `group` só o operador lê (D4).

O que o operador lê fica na conversa privada dele. Um turno que leu outra linha não alimenta memória nem skill, e conta como turno que leu conteúdo de fora.

Um turno sem pessoa e sem bot conectado identificado não é operador.

**Emenda de 2026-12-28: assumir não cancela o que foi repassado** (decidida pelo Chefe, por delegação do usuário).

- **Assumir** para o turno em curso, e só ele. O que o bot já tinha repassado, a um colega ou a uma sala, continua. O pedido que o repassou fica à espera, como quando o turno termina sozinho.
- **Com a linha assumida**, a resposta que chega não abre turno. Ao devolver, o bot retoma o pedido com ela.
- **O operador vê**, na linha, que há trabalho repassado em andamento: com qual bot e, se for o caso, em qual sala (`handedOn`). Não vê o que foi pedido nem o que foi respondido. Para ler isso ele precisa do acesso à outra conversa.
- **Cancelar** é outra ação, explícita. Para o turno e tudo o que foi repassado a partir da linha, também quando nenhum turno está em curso, e encerra a sessão. Numa linha de pessoa a conversa continua aberta.
- Um turno interrompido que não esperava por ninguém termina como parado, e o bot não o retoma ao devolver: lê o que houve quando receber a próxima mensagem.

### 5. Linha de operação e contagens (R1 Q5, R4 Q6)

Acontecimentos por linha: aberta, em andamento, concluída, repassada, falhou, cancelada, pausada, assumida, orientada. Cada um tem hora, autor e custo, sem conteúdo. As contagens por tipo, situação, duração e custo saem desse registro e do livro de uso, calculadas pelo servidor.

Veem os operadores, e quem administra ou responde pelo bot. Para quem não é operador, a linha aparece só pelo identificador e pelo tipo.

### 6. O que sobe de uma chave (R4 Q5, I2)

Só procedimento, de linha de qualquer origem: o que o bot **fez** pode virar procedimento; o que alguém de fora **disse** nunca vira instrução, memória nem skill. A revisão de fundo da [80](../../../changes/registro/2026-12-27-80.md) recebe a sequência de ferramentas, os erros e as instruções do bot; não recebe mensagens, dados do evento nem resultados. Uma guarda determinística recusa a mudança que contenha valor da chave, e-mail, telefone, endereço web ou número longo visto na sessão. A mudança vale na hora, sem aprovação, e o operador pode desfazê-la.

Linhas `contact` e `group` também alimentam a revisão, porque ela não recebe mensagens. Continuam sem alimentar memória de pessoa nem a memória comum: o que veio de um contato ou grupo só fica nas notas da própria linha (L2).

**Emenda de 2026-12-27** (aprovada pelo Chefe, por delegação do usuário): a mesma regra vale dentro do próprio turno da linha, e não só para a revisão.

- **Memória comum:** nenhuma linha, de origem alguma, grava nem apaga memória da organização (`propose_team_memory`).
- **Skills e instruções do bot:** em linha `contact` e `group`, `skill_manage`, `propose_profile` e `workflow_edit` são recusadas; rodar um fluxo salvo continua permitido. Em linha `item` continuam como estão, porque quem configurou o canal deu o mandato, menos as instruções permanentes (emenda seguinte).
- **A recusa** diz o motivo ao bot em uma frase, com `errorKey`, para ele não insistir.
- **Desfazer pelo operador:** `POST /api/threads/:id/undo` aceita o operador que não lê a conversa ou não edita o bot, só para o recibo da skill que a revisão aplicou sozinha naquela linha. Qualquer outro caso é 404. A auditoria (`agents.line-skill-undone`) é gravada antes de desfazer; sem ela, nada é desfeito.

**Emenda de 2026-12-27: instruções permanentes em linha `item`** (decidida pelo usuário, relatada pelo Chefe). Pergunta: “um bot que atende um canal de evento com permissão de gravar deve continuar podendo propor mudança nas próprias instruções a partir do que chegou num evento? Recomendo recusar só essa mudança.” Resposta, a esta e a outra pergunta apresentadas juntas: “todas as recomendações aí.”

- Em linha `item`, `propose_profile` com `soul` é recusada, para o próprio bot ou para outro, mesmo com mandato de gravar. Um pedido que junta `soul` a outros campos é recusado inteiro, e nada dele é aplicado.
- Os outros campos de `propose_profile`, `skill_manage` e `workflow_edit` continuam em `item` como estavam.
- A recusa tem `errorKey` próprio (`serverError.line.instructions`) e diz ao bot o motivo.

**Emenda de 2026-12-27: o plano de equipe e o trabalho repassado** (aprovada pelo Chefe, por delegação do usuário). É a mesma decisão, texto de evento não vira instrução de bot, aplicada a outros caminhos que chegam aos mesmos campos. A pergunta ao usuário não citava estes caminhos.

- **`propose_team_setup`:** em linha `item`, é recusado o plano que muda `soul` ou `soulAppend` de bot que já existe. Bot novo e os outros campos seguem como estavam. Em `contact` e `group`, o plano inteiro é recusado, de bots ou de grupos. A regra é a de `server/host/line-writes.ts`, a mesma de `propose_profile`.
- **Trabalho repassado a outro bot:** a conversa que nasce de uma linha segue a regra dessa linha, também quando é de outro bot. Antes, o repasse a partir de contato ou grupo era tratado como item.
- **Mural da sala:** nenhuma linha, de origem alguma, escreve nem limpa o mural de uma sala (`set_bulletin`), nem cria sala já com mural, porque todos os bots da sala o leem como instrução. Criar sala sem mural e as outras ações seguem como estavam.
- **Trabalho repassado:** as regras da linha acompanham o trabalho até uma sala, até outro bot a partir dela, depois de um reinício e no turno em que o servidor desperta o bot para o que ficou devendo. A linha do turno é a da conversa, a da raiz do trabalho ou a que a demanda guarda (`rootLine`, 2026-12-27-81); entre duas, vale a mais fechada. Linha que não se sabe conta como contato. O que uma pessoa pede na mesma sala não muda.
- **Recado numa sala (`post_to_room`):** não desperta bot algum. No turno da pessoa que o lê, as escritas testadas pedem o sim dela.
- Os vereditos de todos os caminhos estão no ledger.

### 7. Capacidade (R6 Q5)

O limite passa de 16 para 20 sessões simultâneas por bot. O excedente espera por urgência, depois prazo, depois chegada; a 81 preenche urgência e prazo. Quem espera há mais de uma hora sobe para urgente, para nada ficar para trás. Com a porta de memória ligada, a máquina continua decidindo quantas cabem. **A resposta de conversa não entra nessa fila (I7).** Ficam fora da conta a conversa principal da pessoa, a mensagem de um contato ou grupo e a sessão curta de `answer`, em qualquer linha. A conta é das sessões de trabalho. Só a porta de memória da máquina ainda pode segurar uma resposta.

Quando o trabalho pedido numa conversa tem de esperar vaga, o servidor avisa uma vez, por um gancho, para sair o “recebi, já volto”. O texto e o envio pelo mensageiro são da 84; na web, a conversa já mostra que está na fila.

### 8. O bot como autor na Atividade

Autor novo: `bot`, com o bot e, quando há, a pessoa ou a automação por quem ele agia.

| Conta, com o bot como autor | Não conta como do bot |
| --- | --- |
| memória: `memory_update`, `memory_log`, arquivo de memória editado no turno, captura e arrumação de fundo | o que uma pessoa confirmou num cartão: autor é a pessoa |
| skills: `skill_manage` aplicada direto e a revisão de fundo | configuração feita a pedido (`app_settings`): segue como hoje, em nome da pessoa |
| fluxos: `workflow_edit` | leitura, conversa e arquivos de trabalho |

A linha diz bot, ferramenta, ação e nome da skill. Da memória diz só a camada (comum, sala, pessoa ou chave), sem caminho nem texto; o conteúdo segue no histórico de memória, com o público dele. Várias mudanças da mesma ferramenta num turno formam uma linha com contagem.

### 9. O que a 84 usa sem contrato novo (I6)

Em número compartilhado, uma conversa direta tem um bot dono por vez, e passar para outro é transferência explícita com resumo. O modelo comporta isso assim:

- **Linha:** é bot × chave, então o mesmo contato em dois bots são duas linhas, com a mesma origem e a mesma referência. A memória de um bot não passa ao outro.
- **Transferência:** a sessão do bot que entrega encerra como `repassada`; o acontecimento guarda a linha de destino. A sessão que recebe guarda de qual sessão veio e abre com o estado final dela, que é o resumo. As notas ficam com quem entregou.
- **Dono:** quem atende agora é dado do canal, guardado pela 84. A linha não precisa saber.

## Interfaces e UX

- **Rotas:** `GET /api/bots/:id/lines`, `GET /api/bots/:id/lines/:line`, `POST /api/bots/:id/lines/:line/actions`, `GET /api/bots/:id/lines/counts`, `GET` e `PUT /api/bots/:id/operators`. Quem não pode recebe 404, como nas conversas alheias. A leitura do operador passa só por elas: busca, avisos e atualização ao vivo não se abrem.
- **Ferramentas:** `lines` (listar e ler) e `line_act` (orientar, pausar, retomar, cancelar), juntas até 1.100 bytes, carregadas sob demanda onde o motor permite.
- **Tela desta mudança:** a seção “Operadores” no compartilhamento do bot, com pessoas e bots conectados, e o autor bot na Atividade. Teclado, leitor de tela, 1440 e 390 px, duas aparências.
- **No UI (N1 a N4):** a 82 não cria preferência de bot pessoal. Conceder operador e configurar canal são estrutura e ficam na web, por quem tem permissão; nenhuma ferramenta concede.

## Segurança e operação

- Um público errado vaza uma chave para outra. O público sai de uma função só, e a dúvida nega.
- Conceder, retirar, ler e agir através de chaves entram na auditoria com autor, bot e linha, na mesma operação. Sem registro gravado, a leitura não acontece.
- Registro de linhas ilegível: nenhum turno de linha começa, e o servidor diz o motivo. Nunca se recria vazio.
- Reinício no meio: pausa e linha assumida continuam; encerrar a sessão é idempotente.
- Nada depende de alguém olhando: sem operador, tudo segue como sem esta permissão.

## Verificação e mudança

- **Testes:** unidade por regra; de ponta a ponta com motor falso, em dois processos sem relação entre si (um pedido e um lote), provando isolamento, continuidade, operador e recusa.
- **Dados:** arquivo novo de linhas e tabela nova de operadores, só acréscimo.
- **Documentos, na entrega:** charters de Servidor e conversas, Identidade e acesso, Integrações e serviços e Provedores e ferramentas; as notas de emenda nas ADRs 0011 e 0020 entraram com a aceitação da 0034.

## Decisões tomadas

Pontos que o grilling não respondia, decididos pelo usuário em 2026-12-27 pelas recomendações (“Todas recomendações”, relatado pelo Chefe).

| Nº | Decisão |
| --- | --- |
| D1 | O operador lê também a conversa privada de uma pessoa com um bot da organização, porque a pessoa também é uma chave. O bot pessoal fica sempre de fora. |
| D2 | Quem usa o bot vê a lista de operadores, e uma linha assumida mostra quem assumiu. Não há aviso a cada leitura. |
| D3 | Quem concede pode conceder a si mesmo, com registro. |
| D4 | Quem tem o nível conversar ou editar segue lendo os itens de processo (ADR 0020, item 7). Contato e grupo externos, que nascem na 84, só o operador lê. |
| D5 | O procedimento de uma linha que recebe dados de fora sobe sem aprovação (R4 Q5), porque a revisão não recebe os dados. |
