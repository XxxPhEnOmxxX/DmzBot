# Ledger 2026-12-27-81, demanda com ciclo de vida

[Registro](../../../docs/changes/registro/2026-12-27-81.md) · [Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-demandas-e-despertar.md) · [ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md) (aceita)

## Passos

| Passo | Estado | Branch |
| --- | --- | --- |
| P1 Registro e invariantes | feito | `dev/2026-12-27-81-registro` |
| P2 Regras de estado, vínculo e tempo | feito | a mesma |
| P4 Preferências da pessoa e silêncio | feito | a mesma |
| P3, P5, P7 | na `main` (#869, #883, #874) | a mesma |
| P6 | na `main` (#913) | a mesma |
| Correção do sim gasto nas automações | na `main` (#922) | a mesma |
| Demanda duplicada após reinício (`continues()`, achado da 82a) | com a exec-81b, no P9 | outra branch |
| P10 e P11 | na `main` (#935, #953) | |
| Contagens do P10 | na `main` (#978) | |
| P12 | feito (exec-81a, 2026-12-28) | `dev/2026-12-28-81-compromissos` |
| P13 | com a exec-81b | |
| P14 | na `main` (#1035) | |
| P15 | na `main` (#1077) | |
| P9 | feito (exec-81b, 2026-12-28) | `dev/2026-12-27-81-rotinas-e-canais` |
| P8 | na `main` (#961) | a mesma do P9 |

### P9, liberado em 2026-12-28

O que o segurava era o corte nas automações alteradas pelo mensageiro (#892 e #912), segundo o Chefe. Cuidados para quem o faz: `server/routines.ts` e `server/host/event-channel-wake.ts` também são da 84, e a execução com texto não confirmado tem de continuar cortada na demanda que ela abrir.

## Decisões de execução

### P1

- `Origin` saiu de `server/runtime/types.ts` para `shared/work-origin.ts`, reexportado de onde estava: `shared/` não importa `server/`, e o tipo continua um só. `Assignment` e o esquema dele não mudaram.
- A gravação recusa, na criação e em toda mudança: demanda acompanhada sem data de verificação; parada ou fechada com data; quem deve sem a pessoa nomeada; dona sem linha; sem dono e sem grupo; texto acima do limite. A mesma função alimenta `checkDemands`.
- A demanda parada conta como aberta nos quadros e na poda, mas não tem data: ninguém a cobra mais (seção 2 da spec).
- Versão, datas e o fechamento são carimbados pelo registro a partir da hora do evento; quem chama não os informa.
- O vínculo entra no histórico de quem o faz e não muda a versão da demanda: ligar duas não disputa com quem edita uma delas.
- O histórico aceita só tipo, hora e autor por identificador; versão, estado e quem deve são copiados da demanda. Título ou texto é recusado.
- Apagar um bot leva as demandas de que ele é dono, não as que ele pediu a outro.

### P2

- **Quem já esperava não fecha porque o bot respondeu.** O turno que termina com resposta só fecha a demanda em andamento. A que espera a pessoa, uma parte ou uma autorização continua esperando, com nova verificação: fechar é de quem deve o passo.
- **Falha não muda quem deve.** A primeira guarda o motivo `failure` e marca nova verificação; a segunda seguida para. Um turno bom devolve o motivo da espera.
- **Quem responde** é a pessoa gravada na demanda e, sem ela, a pessoa que pediu. Sem nenhuma, a pergunta espera alguém de fora, e a ação recusada para a demanda, porque ninguém poderia autorizar.
- **Fechamento silencioso** fica `done`, sem evidência: o servidor viu a resposta sair. Toda outra forma de fechar sem evidência dá `unconfirmed`, também pelo servidor.
- **`isQuiet`** é a que fechou na versão 2. Todo turno que deixa uma demanda aberta grava uma versão, então só a que fechou no próprio turno chega fechada à segunda. Quem ligar a execução (P3) não pode gravar versão vazia. Demanda que o bot atualizou pela ferramenta e fechou no mesmo turno aparece no histórico do quadro.
- **`canLink`** recusa também o ciclo misto: a parte que dependeria do próprio todo.
- **`onClosed`** recebe um terceiro argumento, `isOpen`, que o plano não trazia: os vínculos sozinhos não dizem se outra parte continua aberta. Quem depende de duas acorda quando a última fecha.
- **Pendente para o P3 e o P6:** o motivo `accept` do contrato não tem uso em P1 nem em P2, e a spec não diz quando se aplica. Quem fizer esses passos decide se o usa ou o retira (Chefe, 2026-12-27).

### Chave `features.singleLine`

Criada aqui, desligada, em commit próprio, a pedido do Chefe (2026-12-27): nem a `main` nem as branches da 82 a tinham, e o P4 já precisa dela. A 82 a reaproveita.

### P4

- **Tudo só com a chave ligada.** `profile.quietHours`, `profile.preferredChannel` e o campo `followUps` de `bots.settings` nem aparecem na ferramenta com `features.singleLine` desligada. A lista é montada na partida: ligar a chave pede reinício do servidor. A rota do bot aceita `followUps` com a chave desligada, sem efeito, porque nada o lê ainda.
- **Marca IDX no P4**, que o plano não previa: uma chamada em `server/index.ts`, sem aumentar linhas, autorizada pelo Chefe (2026-12-27).
- **Três valores para o silêncio:** intervalo, `off` e `usual`, que retira a escolha e volta ao padrão de 22:00 às 07:00. Sem o terceiro, quem escolheu uma vez não voltaria ao padrão.
- **Só a própria pessoa**, na conversa privada dela. Sala, rotina e bot que executa por outro são recusados com 403, e a leitura ali não mostra o valor. A conversa que leu conteúdo de fora também é recusada. O registro de decisões do servidor guarda o nome da configuração, nunca o valor.
- **Sem tela.** A resposta da ferramenta diz que isso se muda pedindo, em vez de apontar uma tela que não existe (`byAsking` na entrada).
- **`followUps` no contrato do cliente** (`WireBot`), como `checkWork`: é configuração do bot, e a tela poderá mostrá-la. O dono do bot muda, e a mudança entra na Atividade.
- **`days`** tem no máximo um número por pergunta, de 1 a 30, e o último se repete. `max: 0` nunca pergunta.
- **`src/locales`** ganha só a recusa da rota do bot. Os nomes das configurações da ferramenta não são traduzidos hoje, e o P4 não tem tela.

### P3

- **O gancho fica no registro das execuções**, não em `onBegin`/`onEnd` chamados à mão. `openDemandLifecycle(runtime).watch(store)` embrulha `insert` e `update`, e a demanda muda na mesma transação do Assignment. Assim cobre todo jeito de um turno acabar (fim, parada, prazo, reinício, recusa) sem tocar `server/runtime/runtime.ts`. O que os passos seguintes consomem: `demands`, `demandsOfTurn(thread)`, `goesOn(run, demand)` (ou `BeginTurnRequest.demand`), `wordsWritten`, `goalEnded`. Custa pouco se errado: é um embrulho.
- **A demanda segue a execução e nunca a decide.** Se a transação da execução falha, não há demanda. Se só a demanda falha, ela volta sozinha ao ponto de antes, o nome do erro vai para o log (nunca o texto) e o turno segue.
- **`demand_runs` guarda a execução e a conversa** (`run_id`, `thread_id`, `at`), não só a raiz: a filha roda na mesma raiz da mãe e precisa ser achada. Mudei a tabela sem migração porque nada na `main` abria esse registro.
- **O que continua a mesma demanda:** a que o chamador indica, a da meta, a mesma mensagem tentada de novo após falha e a pergunta que ficou sem cartão vivo. Enquanto o cartão está aberto, mensagem nova é demanda nova: quem responde ao cartão é o cartão.
- **Linha:** a da conversa, se ela for sessão. Senão `lineFor` com `source: ""`, sem label e sem abrir sessão: `room` com o id do grupo, `person` com a chave `p_…`. As chaves-marcador não têm linha. Combinado com a exec-82a. Sem linha não há demanda: caso de quem começa sem pessoa conhecida, das raízes de credencial (`standInRoots`) e do agente externo fora de uma sessão.
- **Estado curto:** em sessão de trabalho, a resposta só fecha a demanda depois que o estado é escrito. Com algo em `pending` ela fica aberta e volta em 24 h. Essa espera vive na memória: um reinício no meio deixa a demanda aberta, e o P5 a revê.
- **Fim da sessão:** `event-channel-thread.ts` ganha `workDone`, que encerra a sessão e a conversa do canal juntas. Só a sessão deixaria o próximo aviso cair numa conversa encerrada. Pergunta aberta do canal segura o fim. Rotina ainda ativa na conversa também: confere de novo em 1 s, e quem começou nesse meio-tempo encerra depois. Parada da pessoa encerra com `cancelled`.
- **Prazo de 72 h, e espera desfeita pelo sistema** (cartão trocado, conversa arquivada): a execução acaba e a demanda continua esperando.
- **Metas:** `goalCards.finish` avisa o fim. Uma meta cortada por reinício não passa por ali; a demanda fica aberta com a conferência de 24 h, para o P5.
- **Aviso sem volta** (`reply: "none"`) liga por `related`, não `part`: quem avisou não espera.
- **Motivo `accept`:** o P3 não o usa. Fica para o P6.
- **Recado para o P7** (Chefe e exec-84a, 2026-12-27): a versão 11 do `identity.db` é da 81. O bloco da versão 10 em `server/identity/db.ts` termina sem `at = 10`: acrescentar. A versão está fixada em `db.test.ts`, `bot-operators.test.ts` e `resource-grants.test.ts`. Usar `IF NOT EXISTS`. Depende também da F10 da 85; o Chefe avisa.

### P7

- **Só com a chave ligada.** Com `features.singleLine` desligada, `set_group_work` é recusada pelos dois caminhos (`wrong-path`), e a visão do grupo, o Studio, a ferramenta de grupos e o prompt ficam como eram. A tabela é criada de todo modo, porque a versão do banco não depende da chave.
- **Ferramenta de grupos:** o esquema das operações é resposta de `group_setup`, não catálogo. Por isso só muda quando o servidor manda `work` nos grupos, e nenhum golden de catálogo muda no P7.
- **"Bot de fora do ramo"** é o que não está no grupo nem abaixo dele. O bot de recurso de um grupo de cima não se nomeia no de baixo: já vale por herança.
- **O que vale é julgado na leitura.** Bot apagado, movido ou de pessoa, e pessoa desativada, deixam de contar sem nada escrito; se voltam, voltam a contar. Conta apagada vira "quem responde pelo grupo" (`ON DELETE SET NULL`). Arquivar o grupo apaga a linha.
- **Sem pessoa nenhuma, não há recurso.** Se não há humano indicado nem quem responda pelo grupo ou por um acima, `resourceOf` dá `null` e o aviso aparece: um bot que não alcança ninguém não é saída. O tipo do plano (`person: string`) já pedia isso.
- **Regra e tipos não se herdam:** o plano só prevê herança para o bot de recurso. Grupo sem regra usa a carga.
- **Aviso `no-resource`:** sai no fim do plano inteiro, uma vez por grupo, para o grupo criado, o que recebe bot e o que tinha saída e a perdeu (bot tirado, grupo mudado de lugar). Vai em `warnings` e também em `lines`, que é o que o cartão e o recibo mostram. Na leitura do Studio, só quem gerencia vê, e só em grupo com bots.
- **Sem pedido de confirmação.** Nomear o bot de recurso não dá alcance nem permissão; aplica na hora, com desfazer. O desfazer devolve o que valia, não um bot que já não contava.
- **Privacidade:** a linha das instruções diz o bot e nunca a pessoa. O próprio bot de recurso recebe outra linha.
- **Controle na tela:** é da [2026-12-27-87](../../../docs/changes/registro/2026-12-27-87.md) (Chefe, 2026-12-27), com nota no registro dela.
- **Grupo sem ninguém que responda** conta como sem bot de recurso: aceito pelo Chefe (2026-12-27).
- **O que os passos seguintes consomem:** `identity.unitWork.resourceOf(unitId)`, `rule(unitId)` e `workLine(botId)`.

### Cópia de segurança do P7

Pedida pelo Chefe (2026-12-27), em entrega própria.

- O arquivo leva o bot de recurso, a regra e os bots por tipo, pelas chaves dos bots. A **pessoa indicada fica de fora**, como todas: na volta vale quem responde pelo grupo.
- Só vai o que vale hoje e cujos bots estão no arquivo. Bot fora do ramo do grupo torna o arquivo inválido, como já é com o coordenador.
- Com a chave desligada, não se escreve nem se restaura. A importação não avisa que deixou a regra de fora.

### P5

- **Relógio** (`server/demands/clock.ts`): um só, sobre `startDueTimer`. O que vence junto na mesma linha vai num turno, até dez. O que não pôde despertar é olhado de novo em 15 s; uma recusa do servidor é tentada de novo a cada minuto e, depois de 60 vezes, conta como falha da demanda. Pausa, conversa ocupada, falta de lugar e configuração em mudança esperam sem limite.
- **O despertar é gravado com o início da execução**, na transação do Assignment (`BeginTurnRequest.wakes`). Queda antes dela deixa a demanda vencida; queda depois não repete.
- **Quem deve o passo continua devendo.** O despertar não "retoma" a demanda que espera: ela segue `waiting`, e só a que era do bot (`active`) fecha com a resposta. O terceiro despertar seguido sem mudança dá `stalled` com `limit`; qualquer mudança zera a conta.
- **Um turno age por uma pessoa só.** Vencidas da mesma linha com pessoa ou origem diferentes vão em turnos separados, um depois do outro. O plano fala em um turno por linha; juntar daria a um pedido a autoridade de outra pessoa, ou a marca de fora a quem não a tem.
- **Motivo novo `access`** em `DEMAND_REASONS`: pessoa desativada, sem acesso ao bot ou à sala, ou bot que saiu da sala. O plano pedia que a demanda parasse "com motivo", e nenhum dos existentes dizia isso.
- **Conversa do turno:** a última em que a demanda rodou, se ainda aberta. Senão, a sessão aberta mais nova da linha, a conversa principal da pessoa ou uma sessão aberta na hora. A nova herda o que as anteriores leram de fora.
- **Sala:** o turno é do próprio membro, sem responder a linha de ninguém, e **não age por pessoa nenhuma**, porque outros escrevem ali. Custa não usar os aplicativos da pessoa no despertar em sala.
- **Mandato de automação fica para o P6**, que calcula a autoridade da demanda na hora. Até lá, o despertar de uma sessão de canal age por ninguém e marcado como conteúdo de fora; o de rotina age pelo autor dela. O cartão no despertar também continua como hoje até o P6.
- **Mensageiro:** se há palavras de mensageiro nas conversas da demanda, o turno nasce com essa marca. É lido na hora, sem coluna nova.
- **Resposta no meio do despertar:** a pessoa que escreve no turno em andamento responde a pergunta que ele trazia (`personWrote`).
- **Turno que passa trabalho adiante com várias demandas:** o trabalho entra como parte de todas as que o bot deve, porque o turno não diz de qual é.
- **Parada pela pessoa** encerra o turno do despertar, não a demanda.
- **Pausa e tomada da linha** (P8 da 82, #889): o relógio pergunta por linha, em `wakes.heldLine` (`server/index.ts` → `lineHolds.holds.held`). A demanda vencida espera, sem contar despertar nem falha, e é olhada de novo em até 15 s depois que a linha volta.
- **Para os passos seguintes:** `life.wakeNow(id, motivo)` com `answer`, `dependency`, `edited`, `authorized` e `resumed`. Hoje só o fechamento de dependência o chama. Demanda sem bot (`unassigned`) não é despertada: é do P13.

### Linha de origem da demanda

Pedida pelo Chefe (2026-12-27), em entrega própria antes do P6; contrato combinado com a exec-82d (2026-12-27-82).

- **Por quê:** a demanda de um trabalho repassado desperta como raiz nova, na conversa de quem o recebeu, e as proteções da linha do contato, do grupo ou do item deixavam de valer ali.
- `Demand.rootLine`: tipo e id da linha por onde o trabalho entrou, gravado na abertura e imutável no registro. `null` é nenhuma linha. Fica no `json` da demanda: sem coluna e sem versão nova do banco.
- **Herança:** das demandas da raiz e da demanda de cima; sem nenhuma, vale a linha da conversa da raiz, inclusive de uma conversa que a linha abriu (`subjectOf`).
- **Várias origens num turno:** vale a mais fechada (contato, grupo, item, as outras). Campo ausente ou linha que não se consegue ler conta como contato, com `id: null`.
- **Leitura:** `demandsHost.rootLineOf(execução)`; `undefined` quando nenhuma demanda da árvore diz. Quem aplica as proteções é a 82, em `server/host/line-writes.ts`.

### P6

- **Autoridade do turno despertado** (`server/demands/authority.ts`), calculada a cada pedido: demanda de pessoa vale a pessoa e o nível do bot agora; demanda de automação vale o mandato dela. `automationOf` é o **ponto único** que diz qual automação está por trás. Lê a execução em que a demanda nasceu, nunca os vínculos, que pessoas e bots poderão criar.
- **Marca `woken` na origem do turno** (`server/host/turn-actor.ts`), herdada pelo que ele repassa. A tabela nova `demand_wakes` a guarda para depois de um reinício; só acrescenta, sem versão nova do banco.
- **O que abriria cartão** vira pendência da demanda em `mandate-pending.json`, sem prazo e sem os argumentos: só ferramenta, rótulo curto e impressão digital. A demanda fica `authorization`, devida pela pessoa, e a conversa mostra "Aguardando um sim".
- **O sim vale para a mesma ação, uma vez.** Os argumentos não ficam em disco; o bot os repete, e a impressão tem de bater. Outros argumentos pedem outro sim. Depois do não, a mesma ação não é perguntada de novo.
- **Uma pergunta por vez em cada demanda.** Enquanto uma espera, outra ação é recusada sem abrir outra pendência, para o sim ser sempre da que foi mostrada.
- **Só quem a pendência espera pode responder** (`authorize`), e só enquanto alcança o bot. Mudou o responsável: a pendência expira e nasce outra.
- **Automação despertada:** fora do mandato, espera o sim só se o mandato diz `outside: "wait"`; senão é recusada, como hoje. O P6 não amplia o que o mandato permite. O corte da 84 (automação que o mensageiro mudou e ninguém confirmou) chega por `ofRoutine`. A demanda nascida de uma execução ainda não confirmada continua cortada mesmo que a automação seja confirmada depois, porque a confirmação pode ser de outro texto.
- **Linha de origem:** as regras de `line-writes.ts` são conferidas nas rotas, à parte do mandato. O sim da pessoa e o mandato não as abrem: o e2e da 82 exige só a recusa da linha no despertar que age pela automação. Turno despertado cuja demanda foi apagada conta como de linha desconhecida, a mais fechada (`server/host/turn-line.ts`).
- **O que só existe em cartão da pessoa** (excluir bot, importar skill, vínculo entre agentes) não é feito no despertar: o bot pede que ela escreva na conversa. A pergunta estruturada e os cartões de preenchimento (credencial, login) continuam, porque não aprovam ação.
- **Aviso com Desfazer não é cartão de pedido.** O que passa ainda deixa o aviso de sempre.
- **Segunda conferência da mesma chamada:** aplicativos e e-mail perguntam duas vezes, a segunda logo antes de sair. O campo `again` faz a segunda reconhecer o sim já usado naquele turno, só para demandas. No e-mail, o pedido passou a levar a mensagem inteira, para o sim de uma não servir a outra; isso vale também para automações.
- **Achado fora do escopo:** numa automação com `outside: "wait"`, o sim é gasto na primeira conferência e a segunda volta a esperar, então a chamada aprovada não sai. É anterior ao P6 (confirmado em `host/mandate.ts` com teste descartável); avisado ao Chefe.
- **Fica para o P10:** as rotas e telas que chamam `demandsHost.authorize`, e a auditoria. Até lá, nada na tela responde a pendência de uma demanda; com a chave desligada, nenhuma nasce.

### Correção: o sim das automações se perdia (2026-12-28)

- **Defeito, anterior ao P6:** com `outside: "wait"`, e-mail e aplicativo perguntam ao mandato duas vezes, a segunda logo antes de sair. A primeira gastava o sim e a segunda abria outra espera: a pessoa permitia e nada saía, sem fim.
- **Conserto em `host/mandate.ts`:** `again` reconhece o sim que já deixou passar aquela chamada naquele turno, como nas demandas (`wentThrough`). O bloqueio, a troca de responsável e o mandato que deixou de esperar continuam valendo na segunda conferência.
- **Segundo defeito, na mesma porta (`mandate-gate.ts`):** numa chamada com duas ações, a porta parava na primeira espera. O sim da primeira era gasto enquanto a segunda ainda ia ser perguntada. Agora pergunta todas de uma vez; se alguma é recusada, a recusa vence.
- **Uma permitida e a outra negada:** a chamada das duas não sai. A primeira entrega (#922) dizia ao bot para repetir a chamada inteira, o que gastava o sim da permitida com uma recusa genérica. Agora `turnedDown` confere antes: nenhum sim é gasto, a recusa diz qual ação foi negada, e a permitida sai sozinha sem perguntar de novo. O aviso da retomada diz o mesmo.
- **Prova:** `server/mandate-yes-once.e2e.test.ts`, vermelho antes nos dois caminhos (e-mail e aplicativo).

### P9 (exec-81b, 2026-12-28)

- **A conversa da execução é a sessão, na linha da pessoa autora.** Não se cria linha própria para a rotina: mudaria a memória e as permissões. A sessão encerra só no registro das linhas; a conversa e o registro da execução ficam como eram.
- **`Demand.run`** (opcional, no json, sem versão nova do banco): `id` da execução, ou do aviso no canal; `thread`, só quando a conversa foi aberta para ela; `unconfirmed`, que mantém o corte da 84 mesmo que a execução saia do histórico ou a automação seja confirmada depois. É interno: nenhuma leitura o mostra.
- **Conversa que não é só da execução não encerra:** a mesma conversa em todas, a dos resultados, a de uma espera e a sala.
- **Quem encerrou a execução se lê dela, não do turno.** A fila grava o estado antes de parar o turno. Prazo, limite e substituição são do servidor e não cancelam a demanda. Parada da pessoa cancela, e pausar ou apagar a rotina enquanto ela espera conta como parada, como já era. A causa no coordenador não mudou, para nada mudar com a chave desligada.
- **A resposta da pessoa** escrita na conversa continua a demanda da rotina, quando é ela quem deve o passo.
- **Mesma execução tentada de novo continua a demanda; a seguinte abre outra**, também na conversa compartilhada. Aviso relançado é o mesmo aviso, com outra execução.
- **Execução que espera a autorização do responsável** deixa a demanda aguardando autorização. Antes fecharia com o fim do turno.
- **Título** é o nome da automação, nunca o texto dela, que pode trazer conteúdo de evento. **Rótulo** só o da configuração do canal; rotina fica sem.
- **Fim do assunto:** só o evento que o fluxo manda fechar fecha as demandas, com o tipo do evento como evidência. Vencer por falta de movimento, apagar o canal e passar a outro bot não fecham. O tipo fica na coluna nova `ended_by` de `conversations`, gravada junto com o fim, para uma parada no meio não o perder.
- **O relógio** não junta num turno execuções que têm conversa própria.
- **Turno cortado por reinício** (achado da exec-82a no P3): a execução recomeçada vinha com outro texto e abria uma segunda demanda; a primeira e a sessão ficavam abertas. Acontecia no canal e na rotina. Agora continua a da mesma execução; provado em `demands-restart.e2e.test.ts`, vermelho na `main` pura.
- **Instabilidade anterior ao P9:** `event-channel-wake.e2e.test.ts:368` falhou 1 vez em 3 na `main` pura e 1 em 3 aqui. A conversa do assunto encerra 1 s depois da demanda, e o teste posta o aviso seguinte nessa janela.

### P8 (exec-81b, 2026-12-28)

- **O que conta como pergunta:** o fim do turno que deixou a pessoa devendo o passo, e o do turno despertado que não mudou isso. A do cartão, a do “aguardando autorização” e a que o bot declara contam como primeira. Turno que falhou não conta.
- **Data dita pelo bot só adia.** Vale a mais tarde entre ela e o espaço da U4: um bot não encurta os espaços ao declarar uma data.
- **Qualquer palavra da pessoa na conversa** zera também a contagem das outras perguntas dela ali. Elas continuam esperando, com a próxima um dia depois.
- **Um destino, uma pergunta (I8):** vale onde a última mensagem da pessoa chegou pelo mensageiro, lido da conversa. Não usa `replyRoute`, como o plano dizia: a 84 não registrou rota nenhuma ali, e a leitura daria sempre a web. A da frente é a perguntada por último; as outras esperam a data dela, sem contar.
- **Pedido de parar:** quem barra é o portão da 97 (`answering`, P1 dela), na hora de sair. A pergunta barrada conta, aparece na web e, no fim das três, a demanda sobe. O P8 só entra depois desse P1: sem ele, `demands-follow-up.e2e.test.ts` falha, porque a cobrança chega a quem pediu para parar.
- **`Demand.raised`** (opcional, no json, sem versão nova do banco): bot de origem, motivo, contagem e a automação. Só a filha o tem.
- **A original guarda o seu estado** (parada, em falha ou aguardando autorização) e espera pela ligação `depends`. Não vira “esperando”: o motivo dela é o que decide a tentativa seguinte e o que o quadro mostra.
- **Aguardando autorização** sobe e continua perguntando a quem pode dar o sim. A resposta do bot de recurso só acorda o bot com a informação; o estado não muda (U2).
- **Uma filha aberta por original**, e uma por automação, motivo e bot de recurso. Filha parada também recebe a ocorrência nova, para uma rotina que falha não recomeçar as perguntas.
- **A filha se desfaz** quando nenhuma original precisa mais dela, também quando o bot ou a conversa de origem é apagado.
- **O silêncio do humano** segura o primeiro turno da filha, que já é a pergunta.
- **A filha não age por ninguém:** origem de fora, sem a autoridade do humano; linha de origem da original, que limita o que os turnos dela mudam. “O que falta” só vai se a guarda da linha deixar; se foi escrito depois de ler conteúdo de fora, a filha desperta marcada. Resposta dada por mensageiro volta com essa marca.
- **Defeito achado no e2e:** o relógio e a regra liam a hora em momentos diferentes, e a pergunta vencida era adiada em laço (2.772 versões). A hora da rodada agora é passada à regra; teste com relógio que anda enquanto é lido.
- **Resposta pelo quadro (P10):** na filha, o turno que ela desperta é a resposta, e não outra pergunta.
- **Resposta na conversa (com o P11, decisão do Chefe de 2026-12-28):** a mensagem do humano abre a própria demanda. O bot de recurso diz com `same` que ela responde à filha, ou fecha a filha citando as palavras dele. As palavras ficam em `answer` e voltam à original, também se aquele turno falhar. Mensagem sobre outra coisa não zera a contagem da filha. Se o bot esquecer o `same`, a pessoa é perguntada de novo: erra para o lado seguro.
- **O bot de recurso resolve sozinho** fechando a filha com a evidência, que volta à original.
- **Uma pergunta por pessoa (decisão do Chefe de 2026-12-28):** se o humano do bot de recurso já é a pessoa perguntada (resposta, sim ou parada sem resposta), a demanda não sobe, e a filha que só servia a ela é cancelada. Falha sobe.
- **A original que ainda espera:** se o bot dela declara no turno que o passo é dele, ela fica esperando e a filha continua. Sem declarar, a resposta fecha a original e cancela a filha.
- **Passo da pessoa declarado com `demands`** conta como a primeira pergunta, e o turno despertado que só atualiza a demanda conta como a seguinte. Sem isso eram quatro perguntas em vez de três. A data que o bot dá fica gravada, mas o relógio não pergunta antes do espaço da U4.
- **A próxima palavra da pessoa** só responde sozinha a pergunta feita pelo servidor (cartão, sim ou parada). O passo declarado pelo bot espera `same` ou as palavras dela, como o P11 pede.

### P10, sem as contagens (2026-12-28)

- **Uma porta de leitura** (`demands/view.ts`): tudo, só tipo, estado e dono, ou nada. Quem opera o bot não recebe título na lista, só a marca `opens`; abrir a demanda grava antes, como na 82. Sem conseguir gravar, 404.
- **Quem pediu ou deve o passo não ganha com isso o título** de uma linha que não pode ler (a de um contato): vê onde está, `yours`, e as ações que esperam o sim dele. Continua podendo responder e autorizar.
- **Uma porta de mudança** (`demands/commands.ts`), para tela e bot. O histórico guarda quem fez, então `by` difere; o resto é igual. A tela desperta o bot na hora; o turno marca a data que disser, ou 24 h.
- **O bot não autoriza, não responde pela pessoa e não cancela o pedido dela.** Fecha só o passo que é dele. Fechar o passo da pessoa com a palavra dela citada fica para o P11/P12, que conferem a frase na mensagem.
- **O gesto da pessoa fecha como “concluída”**, sem exigir evidência; o fechamento do bot sem evidência é “sem confirmação”.
- **A resposta do quadro** fica no campo opcional `answer` da demanda até o turno que a ouve. Não vai como mensagem: quem responde pode não ter acesso à conversa, e dois caminhos despertariam o bot duas vezes.
- **O sim é por ação:** a rota exige `ask`, o id da ação que foi mostrada.
- **Mudança durante o turno:** o fim com resposta não fecha a demanda que alguém mudou enquanto ele corria; ela desperta de novo.
- **Demanda criada num turno** guarda a conversa em `demand_runs` com o id `made:<conversa>`, que não é execução. Assim o despertar herda o que aquela conversa leu. Leva também a origem e a linha de origem do turno, e a marca `unconfirmed`, para um bot não transformar palavras de fora em pedido da pessoa.
- **Trocar o dono:** o conteúdo de contato ou item vai para a mesma chave no outro bot, e só por quem opera os dois. O da pessoa vai para a linha dela. O que foi dito numa sala não vai para a conversa de uma pessoa pela mão dela. Com turno em andamento, recusa.
- **Desfazer** só a última mudança, guardada na tabela nova `demand_undo`, e só enquanto nada veio depois. Sai junto com a demanda.
- **Cancelar** para o turno que trabalha só naquela demanda.
- **Auditoria:** mudar a linha de outro grava `agents.line-demand-changed`.
- **`bot-visibility.ts`:** a guarda geral barrava o operador que não usa o bot; `/api/bots/:id/demands` responde por si, como `/lines`.
- **Leitor novo de `features.singleLine`:** `host/demand-board-host.ts`. Desligada, as rotas dão 404 e nenhum aviso `demands` sai.
- **Fica para o P11:** o passo e a data que o bot declara no próprio turno precisam chegar ao fim dele como `declared` (`rules.ts`); hoje o fim com resposta marcaria 24 h por cima.
- **Fica para depois do P11 da 82:** `demandCounts`, `counts.ts` e a rota das contagens.

### P11 — Quadro no prompt e ferramenta (2026-12-28)

- **O que foi dito durante a execução vale no fim dela** (`write.declare`): passo, falta, verificação ou prazo, ditos pelo bot ou por alguém na tela. Só mudar o título não segura a demanda. A resposta da pessoa a uma pergunta apaga o que o bot tinha dito antes.
- **Quem depende de outra aberta espera por ela** no fim do turno, como já era com as partes.
- **`same`** segue na demanda antiga e fecha em silêncio a que o turno abriu; as partes já repassadas vão junto. Recusa se a antiga é de pessoa e o turno veio de fora, se veio por linha mais fechada, ou se a pessoa que deve não é quem escreveu: a antiga age com a origem dela.
- **Fechar o passo da pessoa** exige evidência que esteja, como está, numa mensagem dela naquela conversa depois de a demanda abrir (`demands/quoted.ts`, que o P12 reaproveita). O bot ainda pode passar o passo para si, e o histórico mostra.
- **O quadro não marca o turno nem grava nada.** Por isso, título escrito a partir do que outra conversa leu de fora não aparece nele nem na lista: `read` o mostra e marca.
- **O pedido que o turno acabou de receber não entra no quadro.** Pedido simples não ocupa o prompt.
- **Linha do grupo** é a sala do grupo com o líder de frente (R6 Q4). Ali ele vê as do grupo com tipo, estado e dono, sem título, porque a sala inteira lê o que ele responde. O P13, ao despertar o líder, precisa levar o que ele deve atribuir.
- **Turno que outro bot repassou** numa linha de pessoa ou sala não recebe quadro. Chamada de estranho numa conversa de pessoa não recebe quadro nem ferramenta.
- **Frase fixa na metade estável** do prompt, só com a chave ligada: diz que a resposta fecha o pedido e como deixar algo em aberto. A spec pede essa instrução, e a ferramenta é carregada sob demanda, então sem a frase o bot não saberia dela. “Sem demanda, zero byte” vale para o quadro.
- **O texto do despertar** mandava dizer e terminar quando nada andava, o que fecharia a demanda. Agora manda marcar quem deve e quando voltar.
- **Demanda de outra linha, em conversa que leu conteúdo de fora,** pede o sim da pessoa antes de mudar, como `line_act`. As da própria linha não pedem.
- **Linha pausada ou assumida** continua no quadro da 82 mesmo quando uma demanda já a mostra, porque só ele diz que está parada.
- **`open` aceita `owes: person`.** A regra da frase literal para compromisso é do P12.
- **Teste da 82 ajustado** (`work-lines-front.e2e.test.ts`): esperava a sessão em andamento no quadro das linhas. Agora a demanda a representa, então o teste confere o quadro das demandas, sem título para o operador, e pega o id da linha pela lista. A linha pausada continua no quadro da 82.

### Contagens do P10 (2026-12-28)

- **Rota:** `GET /api/bots/:id/demands/counts?since=`, para quem vê as contagens das linhas (`counted.sees` em `line-access-host.ts`: quem opera ou gere o bot; o DmzBot próprio, só a pessoa). Período inválido: o mesmo erro da 82. Nunca mais longe que 30 dias, o tempo que uma demanda fechada é guardada.
- **Conta também o que fechou no próprio turno.** O quadro não mostra essas demandas, mas houve trabalho e custo. O número de fechadas é maior que o do quadro.
- **Custo pela execução:** a linha do livro não diz a execução. Vale o último turno iniciado naquela conversa, por aquele bot, até o `startedAt` da linha. Usar a hora de gravação erra: o livro às vezes grava depois do fim do turno.
- **Um turno de várias demandas** entra uma vez em cada soma; as partes podem somar mais que o total.
- **Demanda que mudou de bot** leva as execuções que já teve.
- **Fora da conta:** o resumo de estado da linha (`line-state`), que é de um modelo auxiliar e de nenhuma execução.
- **Achado no servidor real:** `pathSubject` (`bot-visibility.ts`) só deixava passar `demands` exato, e quem opera sem conversar com o bot recebia 404.

### Correção depois do P8: a marca de leitura de fora vai com as palavras (2026-12-28)

- **Defeito achado pela exec-81a e provado em servidor real:** a filha que o bot de recurso fechava voltava à original sem a marca do que ele tinha lido de fora. O bot que esperava agia sem pedir o sim.
- **`wordsFrom`** (`demands/lifecycle.ts`) diz em que conversas foram escritas as palavras de uma demanda: as dela, as das filhas que voltaram e, na filha, as da original quando o que falta subiu. O despertar e o `read` da ferramenta herdam dali. A marca do mensageiro usa a mesma lista.
- **`threadsOf` não mudou:** o despertar escolhe a conversa por ele.
- **Filha cancelada ou aberta não marca a original:** nada dela foi dito ali.
- **Cuidado com o motor falso:** a resposta da pessoa volta no texto do despertar, então o marcador dela casa também no turno do outro bot. O marcador desse turno vem antes no arquivo de chamadas.
- **Outros caminhos, por leitura:** trabalho repassado marca nos dois sentidos; a resposta do quadro são palavras da própria pessoa; o cartão é lido por pessoas. Ficam dois casos: `heardIn` (`commands.ts`), quando um operador muda, de outra linha, uma demanda que ainda não teve conversa; e a transferência da 84, que troca a marca `line` por `messenger`.

### P13 — Demanda de grupo e quadro da pessoa (2026-12-28)

- **Sessão do líder:** linha de origem `group` com fonte própria (`demands:give-out`), uma por demanda, fechada sem mecanismo novo. Provado em servidor real com quem só conversa com o bot, quem administra bots, o dono do servidor e quem opera: listas, mensagens, exportação da conversa, memória, busca, avisos, Studio e fluxo de eventos. Contraprova: com origem `item`, quem conversa com o líder passa a ler.
- **O servidor recusa as outras ferramentas nessa sessão**, na porta das rotas internas (`internal-turn-gate.ts`). Passam a leitura, o transporte do motor e, de `demands`, `list`, `read`, `assign` e `take`. As ferramentas do próprio motor (arquivos, terminal) não passam por ali.
- **O líder tem uma chance:** o evento `woken` da demanda diz que ele já foi chamado; reabrir dá outra. Líder pausado, a regra decide na hora; ocupado, espera.
- **O turno do líder não é execução da demanda**, então o fim dele não a fecha.
- **Demanda sem pessoa** ganha linha fechada própria com o novo dono. Antes a atribuição era recusada (`unreachable`); o teste da rota mudou.
- **Pedido ao grupo desperta na hora.** O e2e achou que ele esperava 24 h.
- **Sem bot apto,** segue vencida e o relógio tenta de novo na próxima rodada; não foi preciso ouvir a mudança do grupo.
- **`create` só aceita quem é do grupo ou responde por ele,** então não há demanda de pessoa de fora por esse caminho.
- **Marca de leitura de fora:** provada em servidor real da conversa de origem ao líder e dele a quem recebe. Trabalho repassado, ida e volta, também com a chave ligada (`turn-taint.e2e`).
- **Marca de quem muda a demanda de outra linha:** corrigida antes desta entrega; seção seguinte.
- **O que o líder lê também conta `demand_heard`:** se a conversa que mudou as palavras repete o que não pode sair dela, ou se foi apagada ou recomeçada, ele recebe só o tipo. Teste visto vermelho antes.

### Correção: a marca de quem muda uma demanda sem conversa (2026-12-28)

- **Defeito achado na revisão da marca:** quem opera o bot muda, de outra linha, uma demanda que ainda não teve conversa. Não havia para onde passar a marca do que ele tinha lido, e ela se perdia.
- **Tabela nova `demand_heard`**, só acréscimo: guarda a conversa em que as palavras foram escritas. Fica fora de `demand_runs`, que decide onde a demanda acorda, o que conta como trabalho e o que sai com a conversa.
- **`writtenIn`** junta as duas. Usam: o despertar e o `read` (por `wordsFrom`), o título no quadro do prompt e a guarda do que sobe ao bot de recurso.
- **Desconhecido conta como marcado (decisão do Chefe de 2026-12-28).** Se a conversa guardada em `demand_heard` foi apagada, não pode ser lida ou recomeçou do zero depois de a demanda nascer, quem recebe a demanda fica marcado `unknown`, como se um mensageiro estivesse por trás, o quadro não mostra o título e nada sobe ao bot de recurso. A pergunta é feita a cada uso (`wordsLost`, `readingLost`), então uma queda no meio não abre a porta.
- **Ao apagar a conversa** (combinado com a exec-84a, 28-05), o id vira texto vazio na linha: não sobra qual era, e a marca fica.
- **Erra para o lado seguro:** a marca vale também quando a conversa apagada nada tinha lido.
- **A conversa da própria demanda segue a mesma regra** (decisão do Chefe, 2026-12-28): recomeçada do zero ou apagada depois de a demanda nascer, conta como leitura de fora. O critério é o nascimento, não a última mudança: mudar só a data depois do recomeço deixaria o título de antes sem marca.
- **Demanda que correu em duas conversas e perdeu uma** guarda, em `demand_heard`, que uma se foi, sem dizer qual.
- **O pedido de sim diz o motivo** quando só pede por isso (`server.demands.waitsForYesUnknown`).
- **A pergunta é uma consulta às mensagens salvas** (`startedFreshSince`), pelo índice da conversa: carregar as mensagens a cada turno manteria na memória toda conversa por onde uma demanda passou.

### P12: compromisso e promessa (2026-12-28)

- **O modelo só aponta.** A leitura em lote da memória devolve também `commitments`, na mesma chamada (até 400 bytes a mais). O servidor procura a frase de novo nas mensagens gravadas daquele turno; o texto que foi ao modelo não serve de prova.
- **Palavra da própria pessoa** (`ownWords`, `demands/commitments.ts`): fica de fora o que foi colado em bloco, encaminhado, citado com `>`, entre aspas duplas, em bloco de código ou no nome de um anexo. Texto curto colado sem marca não dá para distinguir. A mesma regra passou a valer para a frase que fecha o passo da pessoa (P10), que antes aceitava texto encaminhado.
- **Condição e dúvida** recusam a frase inteira: “se”, “caso” no início da oração, “talvez”, “quando der”, `if`, `unless`, `maybe`, `might`. Vale só para compromisso; a memória segue com a regra da 78. O “se” reflexivo na mesma frase também recusa: perde-se um compromisso, e não se inventa nenhum.
- **Só na conversa privada da pessoa:** `privateTo` tem de ser quem escreveu. Conversa compartilhada, sala, contato e rotina ficam fora.
- **A demanda herda** linha, bot e origem da demanda daquele turno (`demandsAt`, `lifecycle.ts`), com a marca de palavras não confirmadas.
- **Quem pediu é a própria pessoa,** também pela ferramenta. Assim, quando ela responde à cobrança, o turno continua a mesma demanda.
- **Datas:** o prazo da pessoa vence no fim do dia, e a verificação é ali. A promessa do bot desperta às 9 h do dia prometido, ou em uma hora se esse horário já passou. Sem dia, 24 h.
- **Ferramenta:** `open` com `owes: person` exige a frase em `evidence`. Antes aceitava sem (P11). Na tela, a pessoa cria o que é dela sem frase.
- **A linha com Desfazer** é um cartão já aplicado (`OptionCardData.commitment`) e usa `POST /api/threads/:id/undo`. Só a pessoa desfaz, enquanto a demanda estiver aberta. Peça nova na tela: só o texto do cartão. A promessa do bot não gera linha, porque nada foi anotado para a pessoa.
- **Não duplica:** o que já foi anotado depois daquela mensagem, desfeito ou não; o passo que o bot já deixou para a pessoa com `need`; o que o bot manteve aberto ou abriu naquele turno.
- **Limite:** a leitura em lote só existe na conversa principal da pessoa com o bot (`threadScoped`, regra anterior). Nas outras conversas dela vale só a ferramenta, e uma promessa que o bot não registrar se perde. Cobrir exigiria chamada nova, que o plano proíbe.
- **Uma pergunta por pessoa:** a regra já existia em `escalate.ts`, só com teste de unidade. O e2e novo falha quando ela é retirada.

### P14: um relógio só (2026-12-28)

- **Um adaptador, `server/host/come-backs.ts`, decide entre a demanda e o caminho antigo.** `check-backs.ts` e `waits.ts` seguem como eram. Com a chave desligada, ou num turno sem linha, tudo vai pelo caminho antigo; os testes antigos dos três passam sem alteração.
- **`check_back` grava a próxima verificação da demanda do turno.** Se ela já espera algo (outro retorno, uma espera, a pessoa), ou se o turno responde a várias, nasce uma demanda própria. Assim continuam valendo vários retornos por conversa.
- **A linha na conversa, com Cancelar, continua**, com o id da demanda no lugar do id do retorno. Depois de um reinício, as linhas pendentes são achadas por consulta às mensagens salvas; não há arquivo novo. Cancelar encerra a demanda.
- **Limites mantidos:** um minuto, 90 dias, 10 por conversa, 50 por bot e 10 seguidos sem ninguém escrever. Os seguidos contam também as esperas cumpridas.
- **O texto inteiro vai com a demanda.** O `need` tem 400 caracteres porque é o “o que falta” que as telas mostram em cada linha. A primeira entrega recusava nota e condição (e rótulo e `follow_up` da espera) acima de 330 somados; o Chefe não aceitou, porque hoje passam. Agora, quando o texto não cabe no `need`, a demanda guarda tudo em `note` (até 3.200, o que as duas ferramentas aceitam), sem segredos. O despertar diz ao bot a nota inteira, as telas mostram só o começo, e a nota sai quando o `need` muda.
- **`wait_until` deixa a demanda esperando o que é de fora** e a acorda ao cumprir ou ao vencer. Hoje a espera vencida só avisa na conversa; com a chave ligada, o bot também acorda para dizer o que faltou, como pede a spec. A verificação da própria demanda fica uma hora depois do prazo da espera, como garantia.
- **Não passam pela demanda:** a espera pedida por trabalho que outro bot entregou e a continuação de uma espera antiga.
- **Lembrete de 24 horas:** divergência entre a spec e o código, decidida pelo Chefe em 2026-12-28 e escrita na seção 4 da spec. `reminds` em `lifecycle.ts`.
- **O arquivo antigo só se esvazia:** o que estava nele dispara uma vez, provado no e2e.

### P15: provas, medidas e documentos (2026-12-28)

- **Dois e2e novos**, `demands.e2e` e `demands-escalation.e2e`. A leitura do banco e o adiantar das datas foram para `server/testing/demand-files.ts`, que o `demands-follow-up.e2e` também usa.
- **Os testes esperam o fim do turno, e não a chamada da ferramenta.** Reiniciar no meio do primeiro turno da rotina faz o servidor refazê-la, e a refeita fechou a demanda sem perguntar de novo. É a regra antiga do reinício; está nos limites do relatório.
- **Medidas no relatório.** A abertura custa mais com 10.000 abertas (3,8 ms contra 1,3 ms de mediana); não otimizei, porque são milissegundos num turno de segundos.
- **Achado do P14, corrigido na entrega da nota inteira:** ao fim de uma espera, o `follow_up` ia para a demanda sem retirar segredos. Entrou na `main` com o #1035 e só era alcançável com a chave ligada.
- **ADR 0021:** a nota de emenda do item 7.2 já estava lá desde a decisão da U1; não mudei.

## Demanda sem pessoa: só com mandato (2026-12-28)

Decisão do usuário, trazida pelo Chefe (“Todas recomendações”); condição para ligar `features.singleLine`.

- **Onde vazava:** todo turno acordado ia primeiro ao nível do bot e ao que ele sempre pode; o mandato só era perguntado no lugar do cartão. Sem pessoa, ou com pessoa que não alcança mais o bot, agora o mandato vem antes (`mandate-requests.ts`, `answers`).
- **Herança:** `Demand.automation`, gravado só na criação, por `cameFrom`. Medido em servidor real: demanda aberta em turno de rotina já herdava, pela origem; em turno de canal não herdava, e com a regra nova seria recusada mesmo com mandato livre. Trabalho repassado por canal ou rotina também segue o mandato.
- **Agente de fora** não passa autoridade adiante, como antes.
- **Aviso:** quem responde pelo grupo da demanda, ou do bot; sem grupo, o dono do bot. Não vai à pessoa do bot de recurso, se for outra. Uma vez por demanda, também depois de reinício.
- **Sessão do líder:** não tem pessoa, então em acesso total os quatro pedidos que passavam agora são recusados. As ferramentas do motor saem na seção seguinte.
- **Lacuna fechada em 2026-12-28:** o trabalho repassado a partir de um canal não era sessão de linha alguma. Ver "Linha do trabalho repassado".
- **Recusa de automação em turno acordado** avisava o responsável a cada turno, porque turno acordado não tem execução. Corrigido na seção seguinte.

## Sessão do líder sem as ferramentas do motor (2026-12-28)

A outra decisão do usuário; com a anterior, condição para ligar `features.singleLine`.

- **O corte** (`host/lead-turn.ts`): `files`, `web` e `subagents` se somam ao que o bot já tinha desligado, e o escopo do turno fica só com `native:*` e `mcp:agents:*`, sem passar do que o bot já tinha. Apps conectados e servidores MCP nem são montados. É corte, não trava: quem recusa é o mandato.
- **Só o tipo** onde `leavesOut` não garante os três (Codex até a prova real, os outros motores, provedores por API) e quando o Claude carrega os servidores da própria máquina, que o escopo não filtra.
- **Troca de motor:** as palavras são escritas antes de o turno começar, e um motor de reserva pode assumir. Nesse caso o turno não começa (`assertCut`), e a regra do grupo entrega a demanda na conferência seguinte. O turno que só leva o tipo segue.
- **Se quem opera o bot escrever na sessão do líder** depois de trocar o motor, o turno corre: é pessoa autorizada a ler aquela conversa, e o pedido é dela.
- **Aviso de recusa em turno acordado:** uma vez por demanda; sem demanda viva, uma vez por automação. A recusa ao pedir a outro bot segue a mesma regra, por motivo. Vale também depois de reinício.
- **Medido em servidor real, nos três níveis:** o turno do líder vai sem as seis ferramentas conferidas e só com o servidor `agents`; numa conversa comum, o mesmo bot segue com elas e com o servidor próprio.
- **Troca de motor, provada de ponta a ponta** (`demands-lead-engine.e2e.test.ts`, 2026-12-28): líder no limite do Claude e Codex de reserva, os dois falsos, com o limite encontrado no turno e já conhecido antes dele. O Codex não recebe nada do grupo; recebe o que uma pessoa escreve ao mesmo bot; e a regra do grupo distribui as duas demandas na conferência seguinte.
- **Achado da prova:** hoje nenhum turno acordado passa ao motor de reserva. `startTurn` recusa duas vezes: o turno acordado é `cardContinuation` sem `coordination`, e não tem a linha da pessoa que a retomada procura. `assertCut` é a segunda barreira. Contraprova, com as duas recusas tiradas à mão: com `assertCut` o teste passa; sem ele, o Codex recebe o texto da demanda.

## Linha do trabalho repassado (2026-12-28)

Aprovada pelo Chefe, com três condições (memória isolada, visibilidade, contato) e o contrato de `rootLine` para a 99.

- **Contrato:** coluna `root_line` em `sessions`, gravada na escrita que abre a sessão. `sessionsFrom(linha)` devolve `{ thread, line }`, abertas e encerradas, em qualquer profundidade.
- **Sala, e conversa que já existia ou não tem linha própria:** tabela `handed_into` (linha de origem, conversa, trabalho, se é sala). `sessionsFrom` devolve `{ thread, line: null, work, room? }`, e `work` é o id da execução, porque a conversa da sala tem mais do que esse trabalho. A sala não ganha linha nova.
- **Duas perguntas separadas** (`conversation-person.ts`): `audienceOf` diz de quem é a memória (a linha nova) e `sourceOf` diz de onde veio o trabalho. Mandato, linha do turno, leitura entre os dois bots e reuso da conversa seguem pela segunda, e por isso não mudaram.
- **Uma linha fechada por bot e linha de origem**, e não por conversa: antes o bot que ajuda já lembrava do trabalho anterior do mesmo contato, e continua lembrando.
- **Visibilidade por sessão:** numa linha de item que também tem sessões do próprio bot, quem não lê a origem continua vendo as outras. As notas são um texto só da linha, então pedem ler todas as origens.
- **Sessão encerrada não é reaproveitada:** o repasse seguinte abre outra, da mesma linha.
- **Medido:** gravar memória com a ferramenta, em trabalho vindo de contato, é recusado; já era antes desta mudança (mesma prova com a linha nova desligada).
- **Contraprova:** sem as linhas novas, os casos de item, contato e despertar do e2e falham.
- **Com a 2026-12-28-08:** trabalho repassado que teve algo recusado volta como falha. A demanda do bot que ajuda fica aberta, com motivo `failure`, e a sessão dela não encerra. Sem recusa, encerra. Os dois casos estão no e2e, a partir de um contato.
- **Regressão achada pelo CI completo (2026-12-29), antes de entrar na `main`:** `source` respondia por toda conversa, e `deletedOwners.audiences` troca só o `of` das apagadas. A pessoa deixava de ler o que era dela numa conversa apagada (atividade, auditoria, computador), também com a chave desligada. Agora `handedFrom` só responde pelo que foi repassado. Os focados não pegaram porque nenhum juntava as duas peças; o caso novo está em `cloud-team-host.test.ts`.
