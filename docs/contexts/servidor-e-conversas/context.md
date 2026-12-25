# Servidor e conversas

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `servidor-e-conversas` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

É dono do estado das conversas: bots, salas, threads, turnos e mensagens, e das rotinas que disparam turnos. Serve a API HTTP, mantém a persistência e entrega ao vivo os eventos de runtime a quem escuta (WebSocket, SSE e consumidores internos). `server/index.ts` é a única raiz de composição: monta os módulos, registra rotas e inscreve os consumidores do barramento. Também possui os contratos de fio com os clientes em `shared/`.

**Um modo só.** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), o DmzBot tem só o modo servidor, o da empresa. O modo local deixou de ser um modo do produto, nos três sabores (o servidor embutido que o desktop subia, o headless com o dono no loopback e o servidor com lista de e-mails), e não há aplicativo de desktop: só o servidor com a interface web (o shell, a ponte `window.ogb` e o instalador saíram pelo passo 6). A retirada é a mudança [2026-12-14-26](plans/2026-12-14-retirar-modo-local.md), em passos (fixture, migração dos testes, servidor, desktop, CLI e `deploy/`, interface). O servidor já não lê o loopback confiável nem a confiança `service`; a partida só aceita `DMZ_MODE` ausente ou `server` e exige `DMZ_PUBLIC_URL` `https:` (`server/identity/server-mode.ts`). Os escopos `admin` e `client` ainda existem, derivados das permissões, e saem no passo 4b.4. Este charter descreve o que o modo servidor faz hoje.

Fica fora: como cada provedor executa um turno, o código do barramento que junta os eventos dos drivers (`server/harness/`), ferramentas, MCP, browser e skills ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI ([Interface](../interface-e-desktop/context.md)); integrações externas e Cloud ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)); licença, limites de uso, atualização e diagnóstico ([Distribuição e operação](../distribuicao-e-operacao/context.md)).

Arquivos soltos na raiz de `server/` sem grupo de prefixo pertencem a esta área, salvo quando outro charter os cita, como os de [Identidade e acesso](../identidade-e-acesso/context.md). Uma pasta listada vence um prefixo que também casaria com ela: `server/bot-box/` não faz parte de `server/bot-*`, nem `server/data/` de `server/data-*`. Os principais: `server/index.ts`, `server/store.ts`, `server/sse-fanout.ts`, `server/coordinator.ts`, `server/runtime-coordinator.ts`, `server/admission.ts`, `server/steer-queue.ts`, `server/channel-queue.ts`, `server/send-idempotency.ts`, `server/atomic.ts`, `server/main-thread.ts`, `server/routines.ts`.

## Linguagem e invariantes

- **Bot** (`BotRecord`): participante com threads, memória e configuração próprias (`server/store.ts`).
- **Sala (group)** (`GroupRecord`): conversa em que vários bots respondem, com membros e responder padrão.
- **Thread (task)** (`TaskRecord`): uma conversa de um bot; a projeção para o fio tem de coincidir com o registro (`server/store.ts`).
- **Conversa de consulta:** a conversa permanente em que um bot atende as consultas e os avisos de um colega no modelo leve, uma por destinatário, remetente e audiência de origem (`openedBy.kind: "consult"`, `server/host/consult-thread.ts`). Nasce no modelo leve, nunca muda de modelo, não vê a conversa de trabalho e não guarda notas próprias: o que o bot anota nela vai para a memória geral dele; trocar a escolha, ou a queda para o modelo do bot, a fecha ([ADR 0018](../../architecture/decisions/0018-modelo-leve-por-instancia.md)).
- **Turno:** uma rodada de trabalho de um bot; começa em `turn.started` e termina em `turn.completed`, `cap.exhausted` ou `session.exited`.
- **Mensagem:** linha de transcript em `messages.db` (`server/message-db.ts`).
- **Thread principal:** onde o bot abre e onde rotinas e resumos reportam (`server/main-thread.ts`).
- **Admissão:** decide se e quando um turno entra (`server/admission.ts`). **Fila de steer e de canal:** envios feitos durante um turno esperam fora do transcript (`server/steer-queue.ts`, `server/channel-queue.ts`).
- **Atribuição (assignment):** registro único de cada repasse de trabalho entre bots, com origem imutável e ciclo de vida próprio (`server/runtime/types.ts`).
- **Alcance:** quem um bot pode chamar. Uma porta só responde (`server/agent-links/reach.ts`, [ADR 0023](../../architecture/decisions/0023-ligacoes-entre-agentes.md)): a regra base (mesmos leitores e departamento), os caminhos calculados (o DmzBot de cada pessoa e a ponte entre departamentos) ou uma **ligação** ativa, com uma pessoa por trás do turno. Uma ligação pode partir dos **agentes das pessoas de um grupo**: vale para o DmzBot de quem é membro ou responsável daquele grupo na hora do pedido (não dos grupos de cima nem de baixo), e grupo de pessoas nunca é o destino. Uma ligação pode também ir dos **bots de um grupo** aos de outro, num sentido só: vale para os coordenadores dos dois grupos, ou para todos os bots dos dois quando o convite pede, sempre os do próprio grupo (não os de subgrupos) e como estão na hora do pedido; sem coordenador, no padrão, fica parada. Como as demais, exige uma pessoa por trás do turno de quem pede: bots trabalhando sozinhos ainda não passam trabalho por ela. O que só a ligação alcança aparece em `list_bots` como “by link” e é atendido na **conversa de ligação**.
- **Uma instalação só:** a rede de agentes existe dentro de uma instalação; nenhum bot fala diretamente com o bot de outra, e a API do bot é para programas ([ADR 0029](../../architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md)).
- **Conversa de ligação:** a conversa do bot destino que atende uma ligação, uma por ligação e por agente que pede, lida só por quem concedeu e sem escrita dessa pessoa (`server/agent-links/turn.ts`, `server/host/agent-link-turns.ts`). O turno tem a cerca da [API do bot](../../../server/bot-api-fence.ts): instruções e memória comum do bot, sem ferramenta, app nem dado de pessoa; pedido de aprovação é recusado e registrado, sem cartão; só o texto final volta.
- **Combinar uma ligação:** só conversando, pela ferramenta `agent_link` do DmzBot da pessoa (`server/agent-links/tool.ts`, `server/host/agent-link-tool.ts`); entre agentes de pessoas não há rota nem tela, e só a ligação entre os bots de dois grupos se combina também pela web. Criar, aceitar, ampliar e retomar exigem a própria pessoa, na conversa privada dela, sem conteúdo de fora; recusar, pausar, desfazer e reduzir valem também depois de conteúdo de fora. O outro lado é avisado no Inbox e na conversa principal do agente dele.
- **Ajustes da rede:** quem administra lê e muda, conversando (`agent_link`, ação `settings`), a política das ligações entre agentes de pessoas e o número usual de idas e voltas por pedido (4 enquanto ninguém mudar).
- **Ler app por ligação:** quem concede pode liberar, na conversa, a leitura da própria Google Agenda e do próprio Gmail a quem pede; o turno que atende só lê esses apps, na conta de quem concedeu, e nada grava nem envia.
- **A rede na web:** quem é um lado de uma ligação vê, só para ler, quem pede a quem, o que ela libera, como está, o último uso e as recusas; quem administra vê essa estrutura da rede inteira. Ninguém vê por aí o que foi dito, e nenhuma tela combina ou muda ligação entre agentes de pessoas.
- **Ligação entre grupos na web:** na página do grupo, quem o gerencia vê as ligações dele e combina a dos bots de um grupo com os de outro: pede, aceita, aprova (quem administra, quando o ajuste pede), muda limites, pausa, retoma e desfaz. A direção é uma só (`groupPair`, `server/agent-links/policy.ts`; [ADR 0032](../../architecture/decisions/0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md), proposta). Os responsáveis dos dois grupos, e dos de cima, leem na tela da ligação cada pedido e a resposta final que chegou a quem pediu (`server/agent-links/exchange.ts`), com segredos ocultados; nenhuma permissão dá essa leitura, nada mais sai da conversa, e a ligação desfeita não se lê mais. Só funciona enquanto há uma pessoa conversando com o bot que pede.
- **Dados por pessoa:** conversas, memória e bots são de cada pessoa, pela chave de [Identidade e acesso](../identidade-e-acesso/context.md). Vale sempre, já que o servidor só tem o modo servidor. `CLOUD_TEAM` liga só o que é do Cloud e não decide nenhuma regra daqui ([ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)).
- **Resumo do dia:** um por pessoa, na conversa do DmzBot dela, pela rotina dela e só com o que ela lê na hora (pendências, rotinas e ideias); nenhum app conectado é lido e não há resumo compartilhado (`server/host/person-briefs.ts`, 2026-12-17-16).
- **Audiência:** quem lê uma conversa: uma pessoa, uma sala ou, na conversa de um assunto do canal de entrada, quem usa o bot (`serverThreadAudience` em `server/audience.ts`). A pessoa é gravada quando a conversa começa (`server/host/conversation-person.ts`, em `thread-starters.json`).
- **Dono do bot:** quem o criou, até uma troca; recebe as perguntas do bot (`server/bot-owners.ts`, `server/ask-routing.ts`).
- **Acesso ao bot:** ver, conversar ou editar, por pessoa (`shared/bot-access.ts`). Um bot novo é só do dono e de quem tem `bots.manage`.
- **DmzBot próprio:** cada pessoa tem o seu, criado na primeira requisição autenticada e nunca liberado a outra (`server/host/own-dmzbot.ts`).
- **Versão das capacidades:** a lista de capacidades desligadas com que uma conversa nasceu, por conversa e bot, gravada no primeiro turno (`server/host/conversation-capabilities.ts`). O que é capacidade e perfil é de [Provedores e ferramentas](../provedores-e-ferramentas/context.md).
- **Rotina:** tarefa recorrente de um bot que roda como turno (`server/routines.ts`). **Rajada (burst):** vários filhos de um turno viram um resultado só (`server/burst/`).

Invariantes:

- Recorte não é revogação. Ligar ou desligar capacidade ou perfil vale em conversa nova; a aberta só adota a lista atual quando a sessão do motor recomeça ou após 1 hora sem pedido. Tirar permissão (`toolScope`, `mcpServers`, `xResearch`, navegador) vale no turno seguinte, também na conversa aberta. Perder `conversation-capabilities.json` só faz cada conversa adotar a lista atual ([spec](../provedores-e-ferramentas/specs/2026-12-22-catalogo-de-capacidades.md)).
- `server/admission.ts` é puro: sem IO, sem leitura de store e sem chamada a driver.
- `server/runtime/store.ts` recusa linha de outro build em vez de ler pela metade. `server/message-db.ts` não valida na leitura: confia no JSON que ele mesmo gravou.
- O que a versão N grava, a versão N-1 lê (`server/data-format.ts`; [CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Changing how data is stored).
- Testes e benchmarks recusam o diretório de dados real (`server/data-dir.ts`).
- Não há conversa de equipe:
  - a conversa principal é de quem criou o bot; a que alguém abre, de quem a abriu;
  - a que um bot abre a partir de uma sala ou de outra conversa é lida por quem lê a origem; se a origem não existe mais, ninguém a lê;
  - a conversa de consulta segue essa regra e nunca junta audiências: consultas de outra pessoa ou sala abrem outra (`server/host/consult-thread.ts`);
  - a rotina nascida numa conversa privada é só da pessoa dessa conversa, com as execuções e os relatórios dela (`server/routine-home.ts`, `server/automation-destinations.ts`);
  - a meta e o webhook de uma sala só são vistos e mudados por quem lê a sala, também pelas ferramentas de gatilho do bot, que ainda só entregam as execuções das conversas que o turno lê (`server/host/team-routines.ts`, 2026-12-24-33);
  - a de cada execução, resultado ou mensagem de rotina, webhook ou gatilho de app é do autor dele (ou de quem o assumiu), nunca do dono do bot; no DmzBot próprio, da pessoa dele; sem autor, de ninguém (`server/host/automation-person.ts`, 2026-12-17-39). A meta de sala de uma rotina também age pelo autor (`server/host/turn-actor.ts`, 2026-12-23-39), mas só grava na memória da sala se ele gerencia bots. O que o turno alcança (memória, conversas, arquivos, navegador, Cofre) segue essa pessoa;
  - a de um assunto do canal de entrada (`openedBy.kind: "channel"`) não tem pessoa: lê quem lê o bot e tem nele “conversar” ou “editar”, e `bots.manage` sozinho não basta; o trabalho que ela abre em outro bot pede também ler esse bot; no DmzBot próprio, ninguém a lê ([ADR 0020](../../architecture/decisions/0020-canal-de-entrada.md), item 7). Nada no produto cria essa conversa ainda;
  - a outra sem origem é de quem era dono do bot quando ela começou, e a troca de dono não a move; num bot sem dono, ninguém a lê;
  - a que ficou sem pessoa (gravada antes dessa regra, ou cuja pessoa se perdeu com `thread-starters.json` danificado ou uma gravação perdida antes de um reinício) é lida só por quem tem `bots.manage` e lê o bot, nunca pelo dono só por ser dono; num bot sem dono, ninguém a lê (`BOT_MANAGERS_KEY` em `server/audience.ts`, `server/bot-visibility.ts`).
- **Quem vê cada automação** (rotina, webhook e evento de app; [ADR 0027](../../architecture/decisions/0027-quem-ve-cada-automacao.md), 2026-12-13-10): uma função só responde completo, resumo ou nada (`server/automation-view.ts`), e toda leitura a consulta. O autor, e na meta e no webhook de sala quem lê a sala, vê tudo. Quem gerencia o bot vê da automação de outra pessoa o resumo, uma lista do que entra (`server/automation-summary.ts`): campo novo nasce fora. Ler o conteúdo exige **assumir**, com confirmação, avisado ao autor anterior. Exportação leva só o que se vê por inteiro, exceto o backup de quem tem `server.manage`. O acompanhamento dá ao resumo só duas contagens, e ao autor o resultado das próprias execuções que ele não abre.
- **Responsável e mandato de cada automação** ([ADR 0021](../../architecture/decisions/0021-mandato-das-automacoes.md), 2026-12-14-28): o responsável é quem liga, e só ele dá o mandato, pela tela de Automações ou pela ferramenta na conversa dele; ampliar pela conversa pede o sim num cartão. Quem assume a automação não herda o mandato. Recusas e pendências aparecem no acompanhamento (`server/routes/automation-activity.ts`), na Auditoria e no que o agente responde. A pendência que espera aprovação ainda não refaz a ação.
- **Agente de fora:** tem responsável, escolhido por quem tem `server.manage` entre as pessoas ativas que conversam com o bot, e mandato dado por ele. O trabalho que repassa age pelo responsável, sem pessoa olhando; perdido o acesso, para. O cadastrado em `external-runtimes.json` sem responsável deixa e lê recados, e o que repassa não tem autorização (`server/host/external-agents.ts`, `server/host/external-runtime-gate.ts`).
- O que se apaga não muda de mãos nem volta a viver: de uma conversa de uma pessoa fica só o par de ids em `deleted-conversations.json` (as 10 000 mais novas), e de uma sala com rotina, quem a via na hora, em `deleted-rooms.json` (até sair a última rotina dela; desativado não conta). Serve só para não recusar essa pessoa: o controle do computador, a rotina feita na conversa ou na sala e o aviso de exclusão (`server/host/deleted-owners.ts`, 2026-12-16-08).
- Com `thread-starters.json` ilegível (erro de leitura que não seja ausência, conteúdo vazio, JSON inválido ou que não é objeto), o servidor não sobe e diz o motivo, sem tocar no arquivo: restaurar de uma cópia ou removê-lo. As entradas ilegíveis de um arquivo legível são descartadas, com aviso no log (`server/thread-starters.ts`).
- Nenhuma permissão, nem o conjunto das administrativas, dá acesso à conversa privada de outra pessoa; a recusa é 404, igual à de uma conversa que não existe (`server/host/team-private.ts`). `bots.manage` vê e edita a configuração dos bots, não as conversas (salvo a conversa sem pessoa, acima), e não abre conversa nem sala com um bot que não lê (`VisibleSet.reads`), não opera o navegador dele (`server/host/bot-operate.ts`, 2026-12-14-30), e a prévia das instruções não leva o “Sobre você” de ninguém. O backup do workspace não existe, nem na API nem na tela: o arquivo levaria as conversas de todos.
- Um turno lê a parte comum do bot e a própria audiência, e grava só na própria audiência. Seguem a audiência a camada de memória, a pasta de trabalho, o escopo de git, a casa do motor e o navegador (`server/host/cloud-team-host.ts`, `server/engine-homes/`). A consolidação de memória entre conversas fica desligada.
- Na sala, os arquivos da memória só aceitam escrita quando quem pede e o dono do bot gerenciam bots; nos outros turnos, e sem autor conhecido, a caixa os monta só para leitura, e o bot guarda pela ferramenta, dentro do teto (`server/memory-write-policy.ts`, 2026-12-22-01). Sem a caixa esse limite não existe: um comando de shell grava quanto quiser, e o histórico diz quem pediu.
- Só quem tem `bots.manage` muda o acesso a um bot e troca o dono dele, sempre para uma pessoa ativa; o dono atual não troca (Q477), e a troca fica na Atividade (`owner.update`).
- Cada assunto é uma audiência própria (`subject:<conversa>`): os leitores são os mesmos, mas o turno de um não alcança mensagem, nota, arquivo, tabela nem sessão do motor de outro. Ele não captura memória de longo prazo, e as perguntas dele vão ao autor do canal, enquanto ele estiver ativo e ler a conversa; senão, a ninguém (`server/memory-layers.ts`, `server/ask-routing.ts`, 2026-12-23-01 e 2026-12-23-14).
- **Conversa do assunto:** uma por canal, bot e assunto, reaproveitada a cada aviso, ou uma por aviso se o fluxo pedir. O fim é gravado no banco do canal junto com o evento que o causou, e a conversa é fechada em seguida ou na próxima partida. O título leva só o nome do canal e a hora. O bot grava só as notas dela, na pasta do assunto; apagar a conversa leva notas, tabelas e casa de motor, depois de devolver ao servidor um login que o motor tenha renovado ali (`server/host/event-channel-thread.ts`, `server/host/delete-leftovers.ts`, 2026-12-23-14).
- **Acordar o bot:** o lote do canal vira uma execução na fila das rotinas, sempre identificada pela execução, e o que o evento trouxe fica cifrado no banco do canal até ela terminar de vez. As instruções só se repetem se mudaram ou se o motor não as guarda mais. O canal pausa quando o autor perde a permissão ou o acesso (`server/host/event-channel-wake.ts`, `event-channel-prompt.ts`, `event-channel-readiness.ts`, 2026-12-23-15). O host liga tudo ao servidor (`event-channel-host.ts`), confere as conexões que o fluxo pede (`channel-needs.ts`) e avisa o autor no Inbox (`event-channel-news.ts`), só com nomes e contagens (2026-12-23-16).
- **Falha e pergunta de um assunto:** no canal que as declara, a falha final da execução e a pergunta que passou do prazo voltam ao fluxo. O fim da execução e o evento são gravados juntos. O prazo da pergunta fica no banco do canal e sobrevive a reinício (`server/host/event-channel-unanswered.ts`); a linha `NEEDS INPUT` vira cartão só nesses canais, com uma notificação só (`server/host/ask-cards.ts`, 2026-12-24-15).
- Os assuntos de um bot usam um só navegador, com login comum. Cada aba e cada download são do turno que os abriu: outro turno não os vê, e o fim do turno, por qualquer caminho, fecha as abas e apaga os downloads. Essas conversas não têm painel ao vivo (`server/browser/subject-tabs.ts`, `server/routes/browser-viewers.ts`, 2026-12-23-10).
- Nenhum módulo importa `server/index.ts`; rotas novas entram como módulo em `server/routes/`, e a ordem dos `bus.subscribe` continua em `server/index.ts` ([server/host/README.md](../../../server/host/README.md), [server/routes/README.md](../../../server/routes/README.md)).
- Imports só de tipo usam `import type`, porque o servidor roda com type stripping.

## Dados e segurança

Possuídos, em `~/.dmzbot` ou `DMZ_DATA_DIR` (`server/data-dir.ts`):

- `messages.db` (SQLite): threads, mensagens, estado de thread, notificações, recibos de comando, lápides e arquivos de memória (`server/message-db.ts` e `server/message-db-*`).
- `conversation-capabilities.json`: ids de capacidade e hora do último pedido, só das conversas do dia.
- `bots.json` e `groups.json` (`server/registry-store.ts`); `routines.json` (`server/routines.ts`).
- `~/.dmzbot/events/`, um log NDJSON por thread, escrito pelo barramento (`server/harness/bus.ts`).
- Por pessoa, sempre pela chave e nunca pelo e-mail: `thread-starters.json` (de quem é cada conversa, até ela ser excluída), `people/<chave>/` (“Sobre você” e anexos enviados), `bot-orders.json`, `room-reads.json` e as camadas de memória `workspaces/<bot>--member-<chave>` e `--room-<id>`.
- Tabelas e folha de dados (`server/data/`): um banco DuckDB por pessoa e por sala, em `bots/<bot>--member-<chave>/` e `bots/<bot>--room-<id>/`. Toda entrada (turno, aba Dados, página, stream) resolve a camada pela conversa, em `server/data/layer.ts`. A carga e o export usam só as pastas da conversa (`server/data/folders.ts`). As instâncias abertas somam no máximo metade da memória da máquina (`server/data/budget.ts`): sem espaço, fecha a parada há mais tempo, protegendo por 60 s a que tem temporária, ou recusa com `engine_busy` ([2026-12-22-06](../../changes/registro/2026-12-22-06.md)). Cada comando DuckDB segura uma thread do pool do Node, então só roda com uma vaga (`server/data/slots.ts`), que deixa threads para o resto do servidor; o launcher sobe o pool com 16 ([2026-12-24-35](../../changes/registro/2026-12-24-35.md)). `GET /api/groups/:id/data` diz a quem lê a sala quais dos bots dela têm dados ali, sem abrir banco (2026-12-22-07). Numa sala, a dica do resultado que a pessoa olha (`dataContext` com `botId`) passa pela mesma conferência das rotas, segue no `RoomPick` só para o turno do bot dono e não é gravada na mensagem.
- `~/.dmzbot/attachments/` (`server/attachments.ts`), `~/.dmzbot/themes/` (`server/themes/`) e `data-format.json`.
- `config.json` (`server/config.ts`); as entradas `instances` e `mcpServers` têm formato definido por [Provedores e ferramentas](../provedores-e-ferramentas/context.md).

Consumidos: eventos dos drivers, estado de Cloud e conectores, e o ledger de uso (`server/usage-ledger.ts`). Credenciais em `config.json` são só de escrita e nunca saem em evento, log ou resposta HTTP.

Origens remotas: o build não tem destino para o check-in diário (`ANALYTICS_TARGET = null` em `server/analytics-target.ts`), origem da flag de thread-rows (`THREAD_ROWS_FLAG_URL = null`, valendo só a cópia empacotada) nem biblioteca de times (`TEAM_LIBRARY_SOURCE = null`: catálogo vazio, time não encontrado e nenhum papel para o Chief). Importar um time por link do GitHub continua.

Riscos abertos:

- o shell de um bot não tem a confiança de loopback nem `service` (a 2026-12-13-05, Tarefa 4; `resolveLoopbackTrust` já saiu do código); a rota interna de um turno passa só pelo bearer do turno e pelas permissões do autor dele. O auth do turno é próprio (`{ kind: "turn" }`, 2026-12-14-26, passo 4a.1, fechando [#turno-com-trust-service](../../changes/decisions.md#turno-com-trust-service)): não é pessoa nem serviço local, não tem poder de dono nem de administrador, e o portão o recusa fora de `/api/internal/`;
- `thread-starters.json` é regravado inteiro a cada conversa nova: um custo de desempenho, não de privacidade; a exclusão de conversas grava uma vez por lote (2026-12-14-12);
- os dados de uma sala ou de um bot apagado ficam no disco, sem acesso por nenhuma rota (2026-12-22-08).

## Contratos e relações

- **HTTP:** `server/routes/` tem os módulos de rota. A maioria é montada por `ROUTES.push(...)` em `server/index.ts`; `server/routes/table.ts` lista só os poucos que não precisam de dependências. `server/index.ts` aplica o portão de autenticação de [Identidade e acesso](../identidade-e-acesso/context.md) (`server/request-auth.ts`) antes de percorrer a tabela. A rota nova também precisa de uma linha em `server/identity/route-permissions.ts`; o portão dá o mínimo, e a checagem do recurso (bot, conversa, campo alterado) continua aqui, perguntando `may(auth, permissão)`.
- **Feed ao vivo:** `server/routes/event-feed.ts` (WebSocket em `/api/events`), `server/sse-fanout.ts`, `server/host/event-stream-cursor.ts`, `server/host/sse-replay.ts`, `server/host/stream-authority.ts`.
- **Voz:** chamada (`/api/live/*`) e ditado pelo serviço são de qualquer pessoa, num bot em que ela conversa e numa conversa que ela lê, sob o teto de gasto, conferidos ao abrir e a cada ação (`server/host/voice-access.ts`); cada pessoa tem uma chamada própria. Configurar o provedor, e chamar por Azure ou endpoint próprio, pedem `providers.manage`. O ditado na caixa de texto e a conversa por turnos funcionam no navegador: a página grava pelo microfone (só em HTTPS ou localhost) e o servidor transcreve com a própria chave (`POST /api/tts/transcribe`); o estado da config leva a todos só o booleano `hearing` (há chave para ouvir), nunca a chave nem o provedor, e sem ele o botão não aparece.
- **Salas:** quem criou a sala (`createdBy`, da sessão ou de quem pediu o turno do bot) a apaga; a ordem das salas é de cada pessoa (`room-orders.json`); segurar um membro cabe a quem pode parar o trabalho dele. Parar encerra o que está rodando e o que espera ali de quem parou ou de ninguém; o trabalho de outra pessoa segue, e só quem gerencia bots encerra tudo (`server/host/room-stop.ts`).
- **O que cada stream recebe:** o quadro de uma área (avisos de gasto em `usage.manage`, catálogo de apps em `connectors.manage`, o resto em `server.manage`) só chega a quem tem a permissão; o quadro de uma chamada de voz só chega a quem a abriu; a configuração vai com as seções das áreas da pessoa; o bot vai com a configuração inteira para `bots.manage`. Para todos, as conversas são só as que a pessoa lê, e a conversa selecionada ou principal de outra pessoa não vai nem pelo id. Editar um perfil fecha os streams de quem está nele, mudar quem enxerga um bot fecha os de todas as pessoas (mudar só o nível, não), e a reconexão com um cursor anterior volta com `resumed: false`.
- **Pessoas:** `GET /api/team/people` lista as ativas por chave; `PUT /api/bots/:id/access` e `PUT /api/bots/:id/reports-to` recebem a chave; `GET` e `PUT /api/me` guardam o “Sobre você” de cada uma. Compartilhar conversa e pedir acesso estão fora (`off` na tabela de rotas).
- **Contratos de fio** em `shared/`: `shared/wire.ts`, que reexporta os frames de `packages/phone-protocol/src/wire.ts`, mais `shared/notification.ts`, `shared/thread-link.ts` e os tipos `shared/room-*`, `shared/routine*`, `shared/bot-*` e `shared/team-*`.
- **Eventos de runtime:** a união `RuntimeEvent` em `packages/phone-protocol/src/runtime-events.ts` tem 27 variantes: 26 definidas ali e `turn.progress`, que vem de `packages/phone-protocol/src/turn-progress.ts` e vai só ao vivo, nunca ao log. `shared/runtime-events.ts` reexporta tudo. O pacote fica em [Integrações e serviços auxiliares](../integracoes-e-servicos/context.md), mas o significado dos eventos é desta área. O código do barramento é de [Provedores e ferramentas](../provedores-e-ferramentas/context.md); o log que ele grava e a ordem dos consumidores são daqui.
- **Produz:** `turn.wait_started`, `turn.wait_ended` e `context.summarizing` são publicados pelo próprio servidor; os demais vêm dos drivers.
- **Consome:** há 22 inscrições no barramento fora de testes. 17 estão em `server/index.ts`; as outras em `server/cloud-health.ts`, `server/host/first-hour-host.ts`, `server/host/skill-usage-host.ts`, `server/perf/perf-host.ts` e `server/thread-notes.ts`. Reagem sobretudo a `turn.started`, `turn.completed`, `request.opened`, `request.resolved`, `item.completed`, `thread.token-usage.updated` e `session.exited`.

## Operação e implementação

Pontos de entrada:

- `server/index.ts` (12.965 linhas).
- `server/routes/table.ts`.
- `server/runtime/index.ts`, que concentra as atribuições entre bots.

Código por grupo:

- **Pastas:** `server/host/` (módulos extraídos de `index.ts`), `server/routes/`, `server/runtime/`, `server/board/`, `server/burst/`, `server/app-settings/`, `server/thread-rows/`, `server/themes/`, `server/local-apps/` e `server/git/`.
- **Conversa:** `server/thread-*`, `server/turn-*`, `server/message-*`, `server/room-*`, `server/group-*`, `server/chat-*`, `server/process-*` e `server/wait-*`.
- **Participantes e memória:** `server/bot-*`, `server/registry-*`, `server/team-*`, `server/department-*`, `server/person-*`, `server/peer-*`, `server/own-*`, `server/profile-*`, `server/memory-*` e `server/recall-*`.
- **Automação e configuração:** `server/routine-*`, `server/automation-*`, `server/app-*` (apps e gatilhos de sala), `server/attachment-*`, `server/setup-*`, `server/config-*`, `server/data-*` e `server/default-*`.

Testes: colocados ao lado do código, muitos `*.e2e.test.ts`. Fakes ficam em `server/testing/` e `server/runtime/testing/`. A regra é esperar pelo evento, nunca por sleep. Mudanças no servidor ou nas conversas são verificadas numa [fixture isolada](../../verification/README.md). A privacidade por pessoa é provada por `server/identity/per-person.e2e.test.ts`, com o roteiro em [identity.md](../../verification/identity.md).

Dívida conhecida:

- **`server/index.ts`:** a decomposição em `server/host/` e `server/routes/` está em andamento. As catracas de tamanho e de rotas impedem que ele cresça.
- **Arquivos acima de 1.000 linhas:**

  | Arquivo | Linhas |
  | --- | --- |
  | `server/store.ts` | 2.246 |
  | `server/routines.ts` | 1.452 |
  | `server/routine-requests.ts` | 1.450 |
  | `server/config.ts` | 1.169 |

- **Divisão do prefixo `server/team-*`:** biblioteca, manifesto, backup e Slack da equipe são integrações hospedadas aqui, embora o resto do prefixo trate de sala e presença.
- **Raiz de `server/`:** a maioria dos módulos é solta, e um agente encontra cada área pelo prefixo do nome.

## Trabalho vigente e índices

Mudança 2026-12-12-19: o bot guarda `avatarId`, separado da cor e da foto. `server/bot-look.ts` escolhe o menos usado quando ninguém define um, e `server/new-bot-default-avatar.ts` guarda o padrão de novos bots. Um perfil antigo, sem `avatarId`, recebe sempre o mesmo personagem, pela tabela de `shared/ipe-avatar.ts`. Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-13-04, dados por pessoa no modo servidor: [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md), [spec](specs/2026-12-13-dados-por-pessoa.md), [plano](plans/2026-12-13-dados-por-pessoa.md) e [ledger](../../../.superpowers/sdd/2026-12-13-04-dados-por-pessoa/ledger.md). Ficaram para outras mudanças: a autoridade de quem criou a rotina, as rotinas de sala e as criadas pela tela sem conversa privada (2026-12-13-10), unidades da empresa (2026-12-13-11), conexões e webhooks por pessoa (2026-12-13-12) e conexão entre bots de pessoas diferentes (2026-12-13-14).

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](specs/2026-12-14-retirar-modo-local.md), [plano](plans/2026-12-14-retirar-modo-local.md) e [grilling](../../../.superpowers/sdd/2026-12-14-26-retirar-modo-local/grilling.md). Já saíram o ramo local de `server/index.ts` (loopback, `service`, atalho do CLI do dono), a frota, o bot-link, o backup do workspace e o desktop; faltam os escopos `admin` e `client` (passo 4b.4) e as telas (passo 7). Os departamentos não saem aqui: são da 2026-12-13-11.

Planos e specs herdados do upstream ficam em `docs/plans/` e `docs/specs/`.

<!-- unidades: server/ shared/ server/host/ server/routes/ server/runtime/ server/board/ server/burst/ server/app-settings/ server/thread-rows/ server/themes/ server/local-apps/ server/git/ server/thread-* server/turn-* server/message-* server/room-* server/group-* server/chat-* server/process-* server/wait-* server/bot-* server/registry-* server/team-* server/department-* server/person-* server/peer-* server/own-* server/profile-* server/memory-* server/recall-* server/routine-* server/automation-* server/app-* server/attachment-* server/setup-* server/config-* server/data-* server/default-* -->
