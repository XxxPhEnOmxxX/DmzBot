# Spec — Autoridade e rede dos agentes no modo servidor

Mudança 2026-12-13-05 (feature). Grilling: [Q103 a Q105, Q108 e Q110 a Q125](../../../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md), sobre o [grilling da 07](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md) (Q62, Q63 e C1) e o [da 08](../../../../.superpowers/sdd/2026-12-12-08-autorizacao/grilling.md) (Q69 a Q72). Decisões: [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), [ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md), [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) e [ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), desta mudança. Plano: [2026-12-13-autoridade-dos-agentes.md](../plans/2026-12-13-autoridade-dos-agentes.md). Revisão de 2026-12-14 incorporada (“Decisões da revisão”). Base: a [spec da 04](../../servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md), que a 05 usa já entregue.

## Emenda da Q329: escopo reduzido (2026-12-14)

Pela [Q329](../../../changes/decisions.md#q329-divisao-da-05) (grilling da 2026-12-14-26), esta mudança entrega só o que já foi feito: a trilha A até a Tarefa 4 e a trilha C até a Tarefa 15, mais a **ligação mínima da rede** ([#ligacao-minima-da-rede-na-05](../../../changes/decisions.md#ligacao-minima-da-rede-na-05)) e as correções do Code Review da Tarefa 15 ([#code-review-da-tarefa-15](../../../changes/decisions.md#code-review-da-tarefa-15)). As tarefas 5 a 10, 16 e 17 (fora a ligação mínima), 18 a 22 e as telas da trilha B passam à 2026-12-14-28, replanejada sem o modo local depois da 2026-12-14-26. A Tarefa 23 (fechamento) fica nesta mudança. O modo servidor desta entrega não exige a caixa: a recusa de partida sem caixa e a ligação da caixa na partida são da 2026-12-14-28. Os módulos da caixa, do broker, da declaração de credencial e da rede entram prontos e testados, com efeito só onde a ligação mínima os liga (a política de rede no gate da caixa e no do navegador). Fica aberto o achado [#turno-com-trust-service](../../../changes/decisions.md#turno-com-trust-service), que a 2026-12-14-26 fecha.

## Objetivo e experiência

**Problema.** No modo servidor, um agente ainda age com a configuração do bot, e não com as permissões de uma pessoa. Quem não pode publicar uma página publica pedindo ao bot. O shell do bot é chamador `service` do loopback e lê, sem sessão, conversas, anexos e a abertura de conversas em qualquer bot. O sandbox é opcional, as chaves de provedor chegam ao ambiente de processos do bot, a internet dos agentes não tem política, e rotinas e webhooks não têm autor. Uma chave de API “age como o dono” e vem ligada por engano num servidor recém-instalado.

**O que a 05 entrega:** a autoridade de cada turno, o fim da confiança `service`, a caixa e o broker de credenciais obrigatórios (só Linux), a política de rede dos agentes e rotinas e webhooks com autor. É a terceira das três entregas da [ADR 0010](../../../architecture/decisions/0010-portao-de-permissoes-por-rota.md). Os limites por pessoa de gasto, tokens, turnos, upload e conexões são da 2026-12-14-02, logo depois (Q103).

**Pessoas:**
- **Membro e dono de bot:** o agente dele faz só o que ele, o dono do bot e a configuração do bot permitem. Quando falta permissão, o agente diz qual.
- **Quem gerencia a rede dos agentes (`agents.network`):** decide a que destinos da internet os agentes chegam.
- **Quem gerencia bots (`bots.manage`):** recebe o aviso de rotina ou webhook sem autor, e assume o que sobrar.
- **Quem opera o servidor:** instala numa máquina Linux com a caixa. Em qualquer outra, o servidor diz por que não sobe.

**Jornadas:**
1. **Falta permissão.** O Diego, Membro sem `publish.create`, pede ao bot para publicar uma página. A ferramenta recusa com “Esta ação precisa da permissão Publicar páginas e apps”. O bot repete o motivo ao Diego, a conversa mostra uma linha de aviso, e a Auditoria registra a recusa sem o conteúdo da conversa.
2. **Sem confiança total.** A Ana usa um bot em Full sem ter `bots.trust`. O turno dela roda em “perguntar”: ela vê o cartão de cada ação e decide. Os comandos que o bot lembrou como sempre permitidos não valem para ela.
3. **Rede.** A Carla, com `agents.network`, passa os agentes para “Só destinos permitidos” e lista três destinos. O shell de um bot tenta outro endereço e recebe recusa. A mudança e a negação aparecem na Auditoria.
4. **Rotina de quem saiu.** O Diego perde `routines.create`. A rotina dele pausa, ele e quem tem `bots.manage` são avisados, e a rotina roda de novo só quando alguém a reativa e a assume.
5. **Servidor sem caixa.** Quem sobe `DMZ_MODE=server` no Windows, no macOS ou numa máquina sem `bwrap` lê a recusa, com o motivo, antes de o servidor abrir a porta.

**Resultado observável:**
- Um bot do Diego, pedido pelo Diego, só alcança por `/api/internal/*` o que a interseção dos três conjuntos permite, e uma permissão tirada no meio do turno vale na chamada seguinte.
- No modo servidor, nenhuma requisição de loopback sem sessão alcança outra rota além das públicas.
- Nenhum processo de bot recebe uma credencial que não seja o token do broker.
- Sem `DMZ_MODE`, o app funciona como hoje.

## Escopo

**Incluído:**
- Autoridade do turno e sua gravação no registro da capacidade interna (Q104, Q117, Q123).
- Regra `turn` e tabela de permissões das rotas internas, com catraca (Q118).
- Fim da confiança `service` e do loopback confiável no modo servidor (C1), corte do atalho do CLI (Q112) e rotas do Cloud `off` (Q118, Q121).
- Recusa por falta de permissão, com motivo, aviso e Auditoria (Q105, Q125).
- Nível de aprovação “perguntar” para quem não tem `bots.trust` (Q124).
- Chave que “age como o dono” desligada (Q113) e as quatro checagens de escopo `admin` convertidas (Q119).
- Leitura de outras conversas pelo agente, limitada a quem pediu (Q120).
- Servidor só em Linux com caixa e broker (Q62), todo processo de bot pela caixa (Q108), instâncias sem cobertura do broker recusadas (Q114), só chave de API (Q115) e a catraca das credenciais (Q116).
- Bloqueios fixos de rede, a política “Acesso à internet dos agentes” (Q63) e o registro dos destinos alcançados, com a lista para quem tem `agents.network`.
- Conectores de rede desligados no modo servidor.
- Gancho de build de teste que injeta caixa e broker falsos, para a fixture e os e2e do modo servidor.
- `createdBy` e pausa em rotinas e webhooks (Q110, Q122).
- Charters, ADR, `docs/bot-box.md`, `docs/verification/identity.md` e o item do ASVS.

**Excluído:**
- **Na 2026-12-14-02:** limites por pessoa e orçamento por bot e por pessoa (Q103). O broker continua sem medir gasto nem conhecer a pessoa.
- **Em mudança própria, depois da 13:** o “assistente que responde pela pessoa” (Q111), que continua desligado.
- **Na 2026-12-13-13:** marcar conteúdo de fora como não confiável e aprovar a ação de risco que ele provoque.
- **Na 2026-12-13-12:** catálogo de gatilhos e de recursos, e o acesso a recursos internos, que volta como recurso concedido. **Na 2026-12-13-10:** reativar as rotinas da equipe.
- **Na 2026-12-13-06:** retirar o código do Cloud, inclusive o conector DmzBot que lia `GET /api/seats` pelo loopback para informar as vagas do plano do OpenMausBot. A 05 só deixa as rotas do Cloud `off` e o conector sem leitura no modo servidor.
- **Futuro, uma mudança por provedor:** cobrir no broker os provedores sem endereço base e o login por assinatura (Q114, Q115).
- **Na 2026-12-12-09:** o instalador e a cota de disco. A 05 faz o servidor recusar subir sem caixa; o instalador acompanha.

**Restrições:**
- O modo local não muda de comportamento, de arquivos nem de rotas.
- Nenhum pacote npm novo e nenhum serviço novo.
- O `identity.db` não muda de versão. Os campos novos de `routines.json`, `webhooks.json`, bots e `config.json` são aditivos, e a versão anterior lê o que a nova grava (`server/data-format.ts`).
- A implementação começa com a 2026-12-13-04 na `main`. A 05 usa o que ela entrega: `PER_PERSON`, `personKeyOf`, o diretório de pessoas (`server/identity/people-directory.ts`), `botOwner`, `bots.manage` efetiva, o viewer por chave e a regra de audiência.

## Design

### Autoridade do turno

**Quem pediu (`actor`).** Gravada no registro da capacidade interna (`InternalCapability.actor`) no início do turno, a partir dos registros do servidor, nunca do texto do modelo:

| Origem do turno | Quem pediu |
| --- | --- |
| Mensagem de uma pessoa, em conversa privada ou sala | a pessoa que enviou a mensagem que abriu o turno |
| Rotina ou webhook | `createdBy` do item (Q69, Q104) |
| Repasse entre bots | quem pediu no turno de origem da cadeia (Q104) |
| Qualquer outra (chamada da API do bot, runtime externo sem repasse, conversa sem pessoa resolvida) | ninguém: conjunto vazio, e só passam as rotas `chat` |

**Conjunto efetivo.** A cada chamada interna, o servidor calcula:

> efetivo = permissões de quem pediu ∩ permissões do dono do bot ∩ o que a configuração do bot permite

- **Quem pediu e dono:** as permissões efetivas de hoje do `identity.db` (as da 08, com o desconto da 04), lidas do banco a cada chamada. Pessoa desativada, inexistente ou sem perfil tem conjunto vazio. Sem `actor`, o conjunto é vazio.
- **Dono do bot:** `botOwner` da 04. Um bot sem dono tem como conjunto as permissões de uso do catálogo (Q70). Um dono desativado tem conjunto vazio: a recusa diz que o dono do bot está desativado, e quem tem `bots.manage` troca o dono (T7 da 04).
- **Configuração do bot:** as verificações que cada handler já faz hoje (ferramentas montadas, nível de aprovação, pastas, limites por turno) continuam valendo e nunca são ampliadas pelo conjunto.
- **Repasse:** o turno filho tem a autoridade da origem ∩ as permissões do dono do bot de destino ∩ a configuração do bot de destino, e nunca mais que o turno de origem. As permissões de ninguém crescem ao longo da cadeia.

**Onde mora.** O token continua estável por bot, conversa e concessões, para manter o motor aquecido. O registro por turno guarda `actor` (a chave da pessoa, não as permissões); `mayTurn(capacidade, permissão)` resolve o conjunto na hora. Quem perde uma permissão no meio do turno perde o efeito na chamada seguinte (Q117).

**Capacidade de turno já encerrado** (`endedTurnCapability`, só a rota de hook, para o resultado tardio de uma ferramenta): não tem `actor` e só alcança rotas declaradas “só conversar”.

**Runtime externo.** O token permanente de `external-runtimes.json` só identifica o runtime. O conjunto efetivo vem do turno que ele executa (Q123). Sem repasse, ele alcança apenas a leitura do próprio status (`assignment-status`), e `coordinate-bots` é recusado. Com uma atribuição ativa para ele, herda a autoridade da origem dessa atribuição.

### Rotas internas

`server/identity/route-permissions.ts` ganha a regra `turn`, que no modo servidor **substitui `service`** (ADR 0010, item 1.1). Uma linha `turn` declara uma de duas coisas (Q118):
- **uma permissão**, ou “qualquer uma destas”, que `mayTurn` confere;
- **`chat`**: a ação só usa o que conversar já permite. Exige apenas uma capacidade viva, nenhuma permissão, e passa também num turno sem `actor`.

**O portão `turn`:**
- passa só quem apresenta um bearer que resolve para uma capacidade viva (ou para um runtime externo registrado). Nenhuma sessão de pessoa passa, e a origem da conexão (loopback ou não) não conta;
- sem bearer válido, 401. Bearer válido com o conjunto efetivo sem a permissão, recusa por falta de permissão (seção seguinte);
- as demais cercas atuais continuam: o tipo da capacidade contra a família da rota, `self`, `fromBotId` e `botId` do próprio bot, a leitura e o rascunho, a API do bot e o link.

**Famílias da tabela.** A tabela completa é feita na implementação, rota por rota. Na dúvida entre duas permissões vale a mais restrita, e a rota cuja ação não cabe em nenhuma declara `bots.trust`.

| Ação do agente | Declara |
| --- | --- |
| Publicar página ou app, e tirar do ar | `publish.create` |
| Criar bot | `bots.create` (limites por turno e no total, como hoje) |
| Criar ou gerir sala | `rooms.create` |
| Adicionar servidor MCP | `connectors.manage`, e também `bots.trust` quando o servidor é por comando |
| Mudar configuração do app | a permissão da área do campo, como em `/api/config` (08): chaves e modelos `providers.manage`; conectores `connectors.manage`; tetos `usage.manage`; rede `agents.network`; o resto `server.manage` |
| Rodar comando na VM, computador, computer-use, programas no servidor | `bots.trust` |
| Pedir rotina | `routines.create` |
| Pedir webhook ou gatilho de entrada | `webhooks.create` |
| Ler outras conversas (`session-read`, `session-search`, `recall`) | `chat`, com o filtro da seção “Leitura de conversas” |
| Uso, imagem, vídeo, pesquisa, voz, espera, notificações, quadro e rotas de ferramentas do turno | `chat` |
| Hook e resultado tardio de ferramenta | `chat` |

**Catraca (Q118).** Um teste varre o código atrás de toda rota `/api/internal/*` e falha quando uma não tem linha `turn`. Outro falha quando a tabela do modo servidor ainda tem uma linha `service`.

### Fim da confiança `service` e do loopback

- No modo servidor, `loopbackTrust()` não devolve confiança nenhuma, nem `service` nem `owner`. Uma requisição de loopback sem sessão e sem bearer vale como qualquer requisição anônima: só as rotas `public` respondem. A confiança `service` e `SERVICE_ALLOW` ficam só no modo local (C1).
- O atalho do CLI (`x-dmzbot-cli-owner`, `DMZ_CLI_OWNER_STDIN`) em `/api/auth/pairing` deixa de existir no modo servidor. A rota continua `off`, e o comando do dono continua sendo `dmzbot owner …`, que não passa pelo HTTP (Q112).
- **Rotas do Cloud:** `POST /api/bots/:id/messages/guarded`, `GET /api/bots/:id/requests/:id` e `POST /api/bots/:id/requests/:id/interrupt` passam a `off`. A “queue” da Q118 era a fila do Cloud; `DELETE /api/bots/:id/queue/:id` é a fila do app e continua `base`. Nenhuma linha da tabela leva a marca `service`: `DELETE /api/bots/:id/queue/:id`, `POST /api/bots/:id/tasks`, `POST /api/threads/:id/respond`, `GET /api/threads/:id/messages`, `GET /api/attachments/:id`, `GET /api/bots` e `GET /api/auth/session` seguem `base`, só para pessoas (Q118).
- **Scripts e conector (Q121):**
  - `GET /api/health/engines` passa a `public` e devolve só a contagem de motores prontos, sem nome nem versão de motor. Mantém os campos `app` e `sandbox` que os scripts leem hoje. `GET /api/health` continua público e não traz a versão do servidor (B3 da 07).
  - `GET /api/seats` continua `usage.manage`, exigida de uma sessão de pessoa, sem a marca `service`. `TOKEN_PERMISSIONS` não muda. O conector DmzBot que a lia pelo loopback deixa de ler no modo servidor; a retirada dele é da 06.
  - Os scripts `deploy/update.sh`, `deploy/update-npm.sh`, `deploy/e2e/run.sh`, `.github/workflows/docker.yml` e `server/headless/commands.ts` seguem chamando `health/engines` sem credencial.
- `POST /api/testing/internal-capability` continua só em build de teste.

### Caixa, Linux e broker

**O servidor não sobe sem a caixa (Q62).** No modo servidor, antes de abrir a porta, o servidor exige as quatro condições; a primeira que falha encerra a partida com o motivo, em linguagem do operador:
1. a plataforma é Linux;
2. a detecção da caixa (`server/bot-box/detect.ts`) a liga, e o autoteste dela passa;
3. a caixa está em `required`: o modo servidor assume `DMZ_BOT_BOX=required`, e `DMZ_BOT_BOX=0` ou `off` e `--no-sandbox` são recusados;
4. o broker de credenciais abre (`openCredentialBroker`).

Daí decorre, sem regra à parte, que Windows, macOS, Node sem caixa e Podman sem caixa não sobem no modo servidor. Podman ou Node em Linux, com `bwrap` e `DMZ_BOT_BOX=required` funcionando, sobem. Em tempo de execução, uma caixa que cai faz cada novo processo de bot ser recusado (`BoxRequiredError`), sem rodar fora dela.

**Gancho de build de teste.** A fixture isolada e os e2e do modo servidor sobem o servidor real numa máquina sem a caixa. Um gancho que só existe em build de teste, no molde de `DMZ_TEST_INTERNAL_CAPABILITY_KEY`, injeta uma caixa e um broker falsos que cumprem as quatro condições. Um build de release recusa o gancho e não o lê. A recusa de partida tem teste unitário com a detecção injetada, e os testes da caixa real ficam nos `*.linux.test.ts`.

**Todo processo de bot passa pela caixa (Q108).** Os provedores por API (OpenAI-compatível, Grok, Groq, Ollama e afins) rodam no processo do servidor e ficam como estão; só os MCP deles já vão para a caixa. Um teste prova que todo processo de dono `bot` (motores com shell, ACP, Pi, Antigravity, Muse, MCP de provedores por API e shell do Skill Burger) é criado por `box.wrap` no modo servidor. Os processos que não são de bot (login, `engine-install`, `vps-command`) não entram.

**Só chave de API, pelo broker (Q114, Q115).**
- Cada driver declara como a instância se autentica: sem credencial, chave coberta pelo broker, chave que o broker não cobre ou login por assinatura. Um driver sem declaração faz um teste falhar. O inventário dessa declaração, driver por driver, é a primeira tarefa da implementação, e o que não provar chave via broker fica recusado por padrão.
- No modo servidor o servidor **recusa usar** a instância com chave que o broker não cobre (sem endereço base, e a chave do endpoint do Codex em `DMZBOT_CODEX_API_KEY`) e a instância com login por assinatura (Claude, Codex e outros). A configuração mostra o motivo na própria instância, o servidor sobe sem elas, e cada provedor volta quando o broker passar a cobri-lo. Ficam recusados também o Grok Build, cuja chave vai pelo `authenticate` do ACP, e a ponte de token do Codex.
- As rotas e telas de login por assinatura de provedor ficam `off` no modo servidor.
- A mesma recusa vale **na hora de criar o processo**, mesmo que a declaração do driver erre: se o plano do processo levaria uma credencial que não é token do broker, ou um arquivo de login legível, o processo não é criado.

**Catraca das credenciais (Q116).** Um teste monta o plano de cada driver no modo servidor, com valores de teste em todo lugar onde uma credencial poderia estar (`config.json`, variáveis `DMZ_*` e dos provedores, arquivos de login no HOME, `workspace-credentials.json`), e falha se algum processo de bot receber, no ambiente ou num arquivo montado, uma credencial que não seja token do broker (`dmz_t0_`). O mesmo teste prova que `identity.db`, `sessions.json`, `config.json`, `workspace-credentials.json`, `external-runtimes.json` e os backups não estão em nenhum caminho montado, nem dentro de uma pasta pai montada, e uma mutação do plano que os monte faz o teste falhar. O autoteste da caixa em Linux cobre o mesmo na caixa real.

### Rede dos agentes

**Bloqueios fixos (Q63).** No modo servidor, um agente nunca alcança endereço de loopback, rede privada, link-local, metadados de nuvem ou reservado. Isso vale:
- no egress-gate da caixa;
- no gate do navegador do bot, em que `browserEngine.egress.allow` e `localNetwork` deixam de ter efeito no modo servidor;
- nas URLs que o servidor busca por pedido de conteúdo de fora (webhooks, MCP remoto e imagens), que passam por uma busca única: resolve o nome, confere cada endereço, conecta no endereço conferido e confere de novo cada redirecionamento.

Nenhuma política abre um bloqueio fixo.

**Conectores de rede.** No modo servidor ficam desligados: as rotas `/api/network-connectors/*` são `off` e o egress-gate da caixa não os consulta. Os dados gravados ficam intactos. O acesso a recursos internos volta na 2026-12-13-12, como recurso concedido.

**Política “Acesso à internet dos agentes”.**
- **Servidor:** modo **Livre** (padrão) ou **Só destinos permitidos**, mais a lista de destinos. Fica em `config.json`, chave `agentNetwork`, e exige `agents.network` para ler e mudar.
- **Livre:** qualquer destino público passa, e cada destino alcançado é registrado (host, porta, bot, quem pediu e contagem; nunca caminho nem parâmetros). O registro guarda 90 dias, e quem tem `agents.network` o lê na lista “Destinos alcançados”, por `GET /api/agent-network/destinations`.
- **Só destinos permitidos:** passa só o destino da lista do servidor. Um destino é um nome (`api.exemplo.com`), um domínio com curinga (`*.exemplo.com`) ou um endereço público, com porta opcional.
- **Lista por bot** (`bot.networkAllow`): só restringe. Com a lista, o bot alcança só a interseção dela com a política do servidor; sem a lista, vale o servidor. Uma lista nunca amplia.
- **Onde vale:** o egress-gate da caixa e o gate do navegador consultam uma decisão só, lida a cada conexão nova. A mudança vale na conexão seguinte, e as abertas terminam sozinhas.
- **Auditoria:** a mudança da política ou da lista de um bot e cada negação por política vão para a Auditoria (`agents.network-changed`, `agents.network-denied`). Negações repetidas do mesmo bot ao mesmo destino viram uma linha com a contagem.
- Um agente que pede para mudar a política precisa de `agents.network` no conjunto efetivo do turno (spec da 08).

### Recusa por falta de permissão

Quando `mayTurn` nega (Q105):
- a rota responde 403 com `code: "agent_permission"`, o identificador da permissão e a frase “Esta ação precisa da permissão X”, para o agente repetir à pessoa;
- a conversa mostra um aviso (`runtime.notice`) a quem pediu, com a mesma frase. Não há cartão para terceiros;
- a Auditoria registra `agents.denied` com quem pediu (a chave), o bot, a permissão que faltou e o padrão da rota interna, **sem o conteúdo da conversa** (Q125).

Recusas repetidas do mesmo turno para a mesma permissão viram uma linha só, com a contagem, e um único aviso na conversa. A linha é gravada no fim do turno, ou quando o turno é interrompido ou o servidor para.

**Auditoria.** `shared/identity/audit-events.ts` ganha o grupo `agents`, com `agents.denied`, `agents.network-changed`, `agents.network-denied`, `agents.work-paused`, `agents.work-resumed` e `agents.work-taken`. A página Auditoria ganha o tipo “Agentes” no filtro. Cada evento é gravado na cadeia de hash da 07, e `details` nunca leva conteúdo de conversa, chave, e-mail nem caminho de URL.

### Nível de aprovação (Q124)

Um turno cujo conjunto efetivo não tem `bots.trust` roda em “perguntar” (`ask`), mesmo que o bot esteja em Full ou com aprovação automática:
- a pessoa vê os cartões das ações dela e decide, com as regras de quem responde da 04 (quem iniciou a conversa ou fez o pedido, e o dono do bot);
- as concessões lembradas do bot (comandos sempre permitidos) não valem para ela;
- rotinas e webhooks seguem a mesma regra, pelo conjunto do autor;
- o repasse entre bots nunca sobe o nível: o turno filho roda no menor entre o nível dele e o do turno de origem.

### Chave de API que “age como o dono”

No modo servidor, `botApiAsOwnerAvailable()` é sempre falso (Q113):
- a rota de marcar recusa com 403, e a de desmarcar continua livre;
- uma chave já marcada perde o efeito: as chamadas dela rodam como as de qualquer chave, na cerca e no confinamento de sempre. O dado gravado fica como está;
- a leitura mostra `actsAsOwner: false` e `mayActAsOwner: false`, e a interface esconde o interruptor;
- o modo local fica como está.

### As quatro checagens de escopo `admin` (Q119)

| Hoje | No modo servidor |
| --- | --- |
| `canManageCommandAllowlist` (gerir comandos sempre permitidos e “lembrar” um comando) | `may(auth, "bots.trust")` |
| `ownerReview` do cartão de equipe e do de MCP | `connectors.manage`, e também `bots.trust` quando o MCP é por comando |
| `ownerCanOpenOutside` (abrir arquivo que o bot salvou fora das pastas da conversa) | `may(auth, "bots.trust")` |
| `actsAsOwner.refusal` | sai, pela seção anterior |

A catraca do escopo `admin` perde essas entradas e passa a ter só motivos de outras mudanças.

### Leitura de conversas pelo agente (Q120)

`session-read`, `session-search` e `recall` devolvem só as conversas que **quem pediu** poderia ler, além do filtro de audiência da 04 e do `recallThreads` do bot. Sem `actor`, não devolvem nenhuma. Um teste prova que o bot da Ana, pedido por ela, não traz o conteúdo de uma conversa privada do Diego, mesmo sendo o mesmo bot e o mesmo servidor.

### Rotinas e webhooks (Q110, Q122)

- **Autor:** rotinas e webhooks criados no modo servidor gravam `createdBy` (a chave da pessoa, [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)), seja pela pessoa, seja pelo agente que o pedido dela moveu. Os turnos deles têm o conjunto efetivo do autor (seção “Autoridade do turno”).
- **Sem autor:** um item sem `createdBy` no modo servidor nasce, ou é carregado, pausado com o motivo `no-author`, e quem tem `bots.manage` efetiva recebe um aviso na caixa “Precisa de você”, uma vez por item (Q122). Não há migração: não há instalação no modo servidor.
- **Pausa:** o item pausa, com o motivo, quando o autor é desativado ou perde a permissão da área (`routines.create` ou `webhooks.create`). Isso é checado em dois pontos: na mudança de perfil ou de estado da pessoa, e antes de cada disparo, que não roda se o autor já não pode. O autor, se ativo, e quem tem `bots.manage` são avisados (Q69, Q71).
- **Assumir:** reativar um item pausado por autoridade é assumi-lo. Quem reativa precisa da permissão da área do item e de poder editar o bot, e passa a ser o autor (`createdBy`). Dali em diante o item roda com a autoridade de quem assumiu.
- **Volta sozinho:** um item pausado por `author-inactive` ou `author-lacks-permission` volta quando o mesmo autor volta a poder (reativado, ou com a permissão de volta), como a Q71 da 08. Um item `no-author` só volta por assunção.
- **Campos:** `createdBy` e `pausedReason` (`no-author`, `author-inactive` ou `author-lacks-permission`), aditivos, em `routines.json` e `webhooks.json`. O catálogo de gatilhos continua na 12.

### Dados

| Arquivo | Mudança |
| --- | --- |
| `config.json` | `agentNetwork` (modo e destinos) |
| registro do bot | `networkAllow` opcional |
| `routines.json`, `webhooks.json` | `createdBy` e `pausedReason` |
| registro de destinos (NDJSON, 0600, na pasta de dados) | host, porta, bot, quem pediu e contagem, por mês, com retenção de 90 dias; só o modo Livre grava |
| `identity.db` | nenhuma mudança de esquema; os eventos novos usam a tabela `audit` |

## Interfaces e UX

### HTTP

Só no modo servidor. As mudanças na tabela `server/identity/route-permissions.ts`:

| Rota | Antes | Depois |
| --- | --- | --- |
| `/api/internal/*` | `service` | uma linha `turn` por rota, com a permissão ou `chat` |
| `POST /api/bots/:id/messages/guarded`, `GET /api/bots/:id/requests/:id`, `POST …/requests/:id/interrupt` | `service` | `off` |
| `GET /api/health/engines` | `service` | `public`, só a contagem (`app`, `engines`, `sandbox`) |
| `GET /api/seats` | `usage.manage`, `service` | `usage.manage`, só sessão de pessoa |
| `/api/network-connectors/*` | `connectors.manage` | `off` |
| `DELETE /api/bots/:id/queue/:id`, `POST /api/bots/:id/tasks`, `POST /api/threads/:id/respond`, `GET /api/threads/:id/messages`, `GET /api/attachments/:id`, `GET /api/bots`, `GET /api/auth/session` | `base`, `service` | `base` |
| `POST /api/bots/:id/bot-api/acts-as-owner` | `webhooks.create` | `webhooks.create`; 403 ao marcar |
| `GET` e `PUT /api/agent-network` (nova) | — | `agents.network` |
| `GET /api/agent-network/destinations` (nova) | — | `agents.network` |
| `PATCH /api/bots/:id`, campo `networkAllow` | — | `bots.manage` ou `agents.network` |
| `PATCH` de rotina e de webhook, reativação | permissão da área | permissão da área, mais poder editar o bot; grava `createdBy` |

**Contratos:**
- `GET /api/agent-network/destinations` devolve, do mais recente ao mais antigo, `{ destinations: [{ host, port, bot, person, count, lastAt }] }`, com cursor.
- `GET /api/agent-network` devolve `{ mode, destinations: string[] }`. `PUT` valida cada destino e responde 400 com a frase da recusa para um destino inválido ou para um endereço que os bloqueios fixos fecham.
- A recusa de `mayTurn` é `{ error, code: "agent_permission", permission }`.
- A leitura de uma instância ganha o motivo da recusa do servidor (`serverModeRefusal`: `unbrokered-key` ou `subscription-login`).

**Recusas novas,** com frase e chave em `serverError.agents.*`: falta de permissão do agente, destino fora da política, destino inválido, instância sem cobertura do broker, login por assinatura indisponível no servidor e chave que age como o dono indisponível.

### Telas

- **Configurações → Segurança → “Acesso à internet dos agentes”** (`agents.network`): escolha entre Livre e Só destinos permitidos, a lista de destinos com adicionar e remover, o texto que explica que rede interna, privada e de metadados nunca abre, e os estados carregando, vazio, erro com “Tentar de novo”, salvando e salvo. Aparece só para quem tem `agents.network`, e a página Segurança passa a abrir também para ela.
- **Destinos alcançados** (`agents.network`, na mesma seção, só no modo Livre): lista do mais recente ao mais antigo, com host, porta, bot, quem pediu e contagem, e os estados carregando, vazio (“Nenhum destino alcançado ainda.”), erro com “Tentar de novo” e carregar mais.
- **Configurações do bot:** o campo da lista de destinos do bot, com a nota “Só restringe a política do servidor”.
- **Instâncias de provedor:** uma instância recusada pelo servidor mostra o motivo na linha e o botão de usar fica desabilitado, com o motivo visível.
- **Rotinas e webhooks:** o item pausado mostra o motivo e “Reativar e assumir”.
- **Conversa:** a linha de aviso da recusa, com a permissão que faltou.
- **Cartão de chave da API do bot:** sem o interruptor “agir como o dono”.
- **Auditoria:** o tipo “Agentes” no filtro e frases legíveis para os eventos novos.

**Acessibilidade e conteúdo:** o motivo de um controle desabilitado é texto visível; a lista de destinos funciona por teclado, com o destino lido por inteiro por leitor de tela; no estreito, cada destino vira um bloco com alvos de 44 px; textos em `en` e `pt-br`, validados por `pnpm i18n:check`. A galeria `identity-preview.html` cobre a seção de rede e os estados, em Marinho e Marfim, larga e estreita. `DESIGN.md` §17 ganha a seção de rede e a regra do controle bloqueado com motivo para a instância.

## Segurança e operação

- **Negar quando falta informação:** sem pessoa resolvida, sem dono resolvido ou com a pessoa desativada, o conjunto é vazio. Rota interna sem declaração, instância sem declaração de credencial e destino que não casa com nada são negados.
- **Sem loopback confiável:** o shell do bot, mesmo que escape da caixa, só chama o servidor com o bearer do próprio turno, e esse bearer não alcança o que o conjunto do turno não permite.
- **Logs:** a recusa registra o padrão da rota, a permissão e o motivo, sem corpo, URL completa, chave nem e-mail. O registro de destinos não guarda caminho nem parâmetros.
- **Falhas:** o servidor que não sobe diz o motivo e o que fazer; uma caixa ou broker que cai recusa cada novo processo de bot e não os roda soltos; o servidor continua respondendo e mostra o estado na Configurações e em `/api/health/engines`.
- **Riscos aceitos:**
  - O token do broker vale à vontade para o shell do próprio bot, até o fim do processo ou do turno. O gasto por pessoa, que o limitaria, é da 2026-12-14-02.
  - Uma recusa ou negação acumulada no turno se perde se o processo morrer antes de gravar a linha.
  - No modo Livre, um agente alcança qualquer endereço público; o registro de destinos e a política existem para isso.
  - O texto de fora que induz uma ação (e-mail, página, arquivo) é da 2026-12-13-13; até lá, o limite é a autoridade do turno e o cartão de aprovação.

## Verificação e mudança

**TDD** em todas as regras. Cada decisão tem um teste que falha antes da implementação:

| Decisão | Prova |
| --- | --- |
| Q104 | A interseção, com cada combinação de pessoa, dono, bot sem dono, dono desativado (a recusa o diz), bot e repasse; o filho é a origem ∩ dono ∩ configuração do destino e nunca tem mais que a origem; turno sem pessoa só passa por rota `chat`; rotina e webhook pelo autor |
| Q105, Q125 | A recusa devolve o código, a permissão e a frase; o aviso na conversa; a linha da Auditoria sem o conteúdo; N recusas iguais do mesmo turno viram uma linha com contagem N |
| Q108 | Todo processo de bot passa por `box.wrap` no modo servidor; sem caixa, o processo é recusado |
| Q110, Q122 | `createdBy` na criação por pessoa e por agente; item sem autor nasce pausado e avisa quem tem `bots.manage`; pausa na desativação, na perda da permissão e antes do disparo; assumir passa a autoria; volta sozinho com o mesmo autor e nunca para `no-author` |
| Q112 | O atalho do CLI não dá escopo nenhum no modo servidor; `dmzbot owner …` continua |
| Q113 | Marcar dá 403; chave já marcada roda confinada; a leitura e a interface não oferecem o interruptor; o modo local passa nos testes de hoje |
| Q114, Q115 | Cada driver declara; instância sem cobertura, com login por assinatura, Grok Build e ponte do Codex recusadas, com o motivo; o servidor sobe sem elas; as rotas de login `off` |
| Q116 | A catraca das credenciais e dos caminhos montados, com a mutação do plano que a faz falhar |
| Q117 | O token estável entre turnos; `actor` gravado no início; permissão tirada no meio do turno recusa a chamada seguinte |
| Q118 | A catraca das rotas internas; nenhuma linha `service`; as rotas do Cloud `off`; as `base` sem a marca |
| Q119 | As quatro entradas saem da catraca do escopo `admin`; cada checagem contra Owner, Administrador, Membro e uma pessoa só com a permissão pedida |
| Q120 | O bot de uma pessoa não traz a conversa privada de outra; sem `actor`, nada |
| Q121 | `health/engines` responde sem credencial, só com a contagem e sem nome nem versão; `seats` recusa o loopback e o token e passa para a sessão com `usage.manage`; `health` público sem versão; os scripts seguem sem credencial |
| Q123 | O bearer do runtime externo, sem repasse, alcança só `assignment-status` e `coordinate-bots` é recusado; com atribuição ativa herda a origem |
| Q124 | Sem `bots.trust` o turno roda em `ask`, em bot Full e com aprovação automática; a concessão lembrada não vale; a rotina segue a regra |
| Q62, Q63, C1 | A recusa de partida por plataforma, detecção, `required` e broker; `--no-sandbox` recusado; os bloqueios fixos em cada busca e em cada gate, com redirecionamento e troca de DNS; a política Livre e Só destinos; a lista por bot só restringe (editável por `bots.manage` ou `agents.network`); os conectores de rede `off` e fora do gate; o registro e a lista “Destinos alcançados” com retenção de 90 dias; o gancho de teste aceito em build de teste e recusado em release, e a recusa de partida com a detecção injetada; nenhuma requisição de loopback sem sessão alcança rota não pública |

**Testes focados adicionais:**
- tabela de rotas e catraca de rotas (`route-permission-ratchet`), catraca do escopo `admin` e a nova das rotas internas;
- migração de dados: a versão anterior lê `routines.json`, `webhooks.json`, bots e `config.json` com os campos novos;
- interface: a seção de rede, o campo por bot, a instância recusada, o item pausado e o cartão da chave sem o interruptor;
- o autoteste da caixa em Linux (`*.linux.test.ts`), com o broker.

**e2e no modo servidor**, com a Ana e o Diego (Membro) e a Carla (Administrador):
- o Diego, sem `publish.create`, pede para publicar e recebe a recusa; a Carla, com ela, publica;
- a Ana, sem `bots.trust`, usa um bot em Full e vê os cartões;
- o shell de um bot, com o bearer do próprio turno, não alcança as conversas de outra pessoa nem abre conversa em outro bot, e sem bearer não alcança nada;
- a Carla muda a política de rede, e a negação aparece na Auditoria;
- uma rotina cujo autor perde a permissão pausa, e quem a reativa a assume.

**Modo local:** os testes de `request-auth`, pareamento, desktop e bot box passam sem alteração.

**Conferência na tela:** a galeria e o app na fixture isolada, em Marinho e Marfim, larga e estreita, por teclado. Smoke do modo servidor pelo roteiro de [identity.md](../../../verification/identity.md), atualizado.

**Gate:** lint, typecheck, `pnpm i18n:check`, testes focados e catracas; o gate inteiro no GitHub Actions, com o label `full-ci`, incluindo os testes de Linux com a caixa.

**Rollout:** não há instalação no modo servidor, então não há migração nem compatibilidade a manter. Quem testa o modo servidor numa máquina sem a caixa passa a ver a recusa de partida.

**Documentos na entrega:**
- charter de Provedores e ferramentas (autoridade do turno, caixa e broker obrigatórios no modo servidor, política de rede, instâncias recusadas), de Identidade e acesso (regra `turn` no lugar de `service`, riscos abertos fechados, grupo `agents` da Auditoria) e de Servidor e conversas (`actor` na capacidade, autor de rotinas e webhooks);
- a ADR 0010, com a regra `service` trocada por `turn` e os riscos da 05 fechados, e a ADR 0012, “Autoridade e rede dos agentes no modo servidor”, parte desta mudança, para as decisões duradouras: autoridade do turno pela interseção, nenhum loopback confiável, e o modo servidor só em Linux com caixa, broker e chave de API;
- `docs/bot-box.md`, `docs/verification/identity.md`, `DESIGN.md` §17 e o item de controle de acesso de [asvs-l2.md](../../identidade-e-acesso/asvs-l2.md) que dependia da 05;
- o registro de mudanças.

**Critérios de aceite:**
1. Um turno só faz por `/api/internal/*` o que a interseção de quem pediu, do dono do bot e da configuração do bot permite, e a recusa diz a permissão que faltou.
2. Nenhuma rota interna fica sem declaração, e a tabela do modo servidor não tem mais `service`.
3. No modo servidor, nenhuma requisição de loopback sem sessão alcança outra rota além das públicas, e o atalho do CLI e a chave que age como o dono estão desligados.
4. O servidor não sobe sem Linux, caixa em `required` e broker, e todo processo de bot passa pela caixa.
5. Nenhum processo de bot recebe uma credencial que não seja token do broker, e instâncias sem cobertura ou com login por assinatura são recusadas com o motivo.
6. Os agentes nunca alcançam rede interna, privada, link-local ou metadados, e a política de rede vale no gate da caixa e no do navegador.
7. Rotinas e webhooks têm autor, pausam quando o autor perde a permissão ou é desativado, voltam sozinhos quando o mesmo autor volta a poder, e um item sem autor nasce pausado.
8. Quem não tem `bots.trust` roda em “perguntar”.
9. O modo local passa nos mesmos testes de antes.
10. A fixture e os e2e do modo servidor sobem com caixa e broker falsos de build de teste, que um build de release recusa.
11. Os conectores de rede não têm efeito no modo servidor, e quem tem `agents.network` vê os destinos alcançados.

## Decisões desta spec

Vão além do grilling e são aprovadas com esta spec:
1. A regra `turn` substitui `service` no modo servidor, com o bearer como única credencial e sem olhar a origem da conexão.
2. O `actor` é a chave da pessoa (ADR 0011), e as permissões são lidas na hora, não gravadas no registro.
3. Sem `actor`, ou com a pessoa desativada, o conjunto efetivo é vazio.
4. As cercas e os limites de handler de hoje continuam e representam “o que a configuração do bot permite”.
5. O servidor assume `DMZ_BOT_BOX=required` no modo servidor, em vez de exigir que o operador o escreva.
6. Cada driver declara como a instância se autentica, e a recusa vale também na criação do processo.
7. A política de rede mora em `config.json`, a lista por bot no registro do bot, e um destino é um nome, um domínio com curinga ou um endereço público, com porta opcional.
8. A política vale para o que o agente faz (egress-gate da caixa e gate do navegador); as buscas do servidor, para conteúdo de fora, têm só os bloqueios fixos.
9. O registro de destinos do modo Livre é um NDJSON próprio, fora da cadeia de hash da Auditoria.
10. Recusas e negações repetidas viram uma linha por turno (e por destino), gravada no fim do turno, ao interromper ou ao parar o servidor.
11. O grupo `agents` da Auditoria inclui a pausa e a assunção de rotinas e webhooks.
12. Reativar um item pausado por autoridade é assumi-lo, por quem tem a permissão da área e pode editar o bot.
13. `createdBy` é a chave `p_` da pessoa, e não o id do `identity.db`.

## Decisões da revisão

Aprovadas pelo usuário em 2026-12-14, com a citação “Aprovo as recomendações”, e incorporadas acima:
1. `GET /api/health/engines` é `public` e devolve só a contagem; `GET /api/seats` fica `usage.manage`, só por sessão de pessoa; o conector DmzBot deixa de ler no modo servidor, e a retirada é da 06; `TOKEN_PERMISSIONS` não muda; os scripts seguem sem credencial.
2. Gancho só de build de teste injeta caixa e broker falsos; teste unitário da recusa de partida com a detecção injetada.
3. `DELETE /api/bots/:id/queue/:id` continua `base`, sem a marca `service`; a “queue” da Q118 era a fila do Cloud.
4. Os conectores de rede ficam desligados no modo servidor, e o acesso a recursos internos volta na 2026-12-13-12.
5. Recusas repetidas são acumuladas e gravadas numa linha no fim do turno, na interrupção ou na parada do servidor; a perda é aceita se o processo morrer.
6. O registro de destinos do modo Livre é NDJSON próprio, com 90 dias de retenção, lido por `agents.network` na lista “Destinos alcançados”.
7. A primeira tarefa da implementação é o inventário de credencial por driver, com recusa por padrão; Grok Build e a ponte do Codex ficam recusados.
8. Dono desativado: conjunto vazio, com a recusa dizendo o motivo.
9. Repasse: origem ∩ dono do destino ∩ configuração do destino.
10. `createdBy` é a chave `p_`; itens pausados por autor voltam sozinhos com o mesmo autor; `no-author` só por assunção.
11. Turno sem pessoa: conjunto vazio, só rotas `chat`, que exigem só capacidade viva.
12. Runtime externo: `coordinate-bots` recusado sem repasse; com atribuição ativa, herda a origem.
13. `bot.networkAllow` é editável por `bots.manage` ou `agents.network`.

## Decisões do inventário (Q180 a Q205)

Decididas em 2026-12-14 a partir da Tarefa 1 do plano; o texto completo está no [grilling](../../../../.superpowers/sdd/2026-12-13-05-autoridade-dos-agentes/grilling.md#rodada-do-inventário-q180-a-q205-2026-12-14).

1. Além das quatro classes de credencial, há uma quinta, **chave que fica no servidor**, para os provedores por API cuja chave nunca chega a processo de bot; ela é aceita (Q186).
2. Ficam recusados no modo servidor: Claude pelo Bedrock, Codex com outro provedor no `config.toml`, Gemini no modo Vertex, Qwen, Hermes, ACP personalizado e Devin; a injeção de modelo local nos motores fica fora (Q180, Q182, Q183, Q185, Q187). A classe é da instância inteira, e a pior decide (Q184). O `settings.json` do Claude não é copiado (Q181).
3. As rotas internas em dúvida declaram o que as Q188 a Q203 fixaram: uso de conversa, repasse, conectores ligados, navegador, Skill Burger rodando e o transporte `mcp-http` são `chat`; o que grava para todos (memória do bot e da equipe, skills, fluxo salvo) é `bots.manage`; `fill-login` é `bots.trust`; reuniões e os recursos emprestados de pessoa são `off`.
4. A catraca das credenciais aceita o `env` declarado de um MCP por comando e os bearers do turno (Q204).
5. Entram na 05 os achados do inventário: chamadas de fundo e navegador pela caixa; máscaras de login e lista de chaves não cobertas completas; broker e MCP remoto sob os bloqueios fixos; runtime externo sem `GET agents` (Q205).

