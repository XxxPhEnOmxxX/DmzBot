# Ledger — 2026-12-13-05 Autoridade e rede dos agentes no modo servidor

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-13-autoridade-dos-agentes.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) · [Grilling](grilling.md) · [ADR 0012](../../../docs/architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) · [Decisões](../../../docs/changes/decisions.md#plano-da-05) · [Paralelismo com a 14-12](../../../docs/changes/decisions.md#paralelo-da-05)

Branch: `dev/2026-12-13-05-autoridade-dos-agentes` · PR: [#50](https://github.com/XxxPhEnOmxxX/DmzBot/pull/50) · CI: a execução completa depois do pronto, com o resultado no corpo do PR (o rascunho falhou em `4ed1446103` nos Source guards, `sent-keys.test.ts`, corrigido no commit seguinte)

Branches: `dev/2026-12-13-05-autoridade-dos-agentes` (trilha A, servidor), `-interface` (trilha B) e `-caixa` (trilha C), as duas últimas só locais. Push, PR e merge são do orquestrador, que revisa cada commit antes da tarefa seguinte.

## Tarefas

| Tarefa | Trilha | Estado | Commit | Teste que falhou primeiro / revisão do orquestrador |
| --- | --- | --- | --- | --- |
| 0 base | A | feita; revisada pelo orquestrador | `f8bb0d7484` e `2f1af5cc54` | Sem código. Ver “Base”. Revisão: aprovada; o merge só traz os documentos da 05, as âncoras estão todas presentes e a bateria passa. |
| 1 inventário | A | feita; revisada pelo orquestrador | `886e849592` | Sem código. Ver “Inventário”. As dúvidas foram decididas nas Q180 a Q205 (`54ec18f187`). |
| 2 autoridade do turno | A | feita; revisada e aprovada pelo orquestrador, com a correção do bearer | `7ec13c086c` (merge da `main`), `4a0d77346e` e `03f9a63db7` (bearer) | `turn-authority.test.ts` e `turn-actor.test.ts`, 24 falhas por asserção sobre um esqueleto que só nega, e `permissionsOf` em `people-directory.test.ts`. Ver “Tarefa 2”. Revisão: aprovada, com uma correção: o bearer de sessão servia a turnos de pessoas diferentes. Ver “Correção do bearer de sessão”. |
| 3a regra `turn`, tabela das rotas internas e catracas | A | feita; revisada e aprovada pelo orquestrador | `1697fc1dcd` | `route-gate`, `request-auth-identity`, `internal-route-permissions`, `internal-turn-gate`, `testing-turn`, a catraca das rotas internas e `internal-routes.e2e`. Ver “Tarefa 3a”. |
| 3b permissão exata pelo corpo | A | feita; revisada pelo orquestrador | `877628590b` | `internal-body-needs`, `internal-turn-gate`, `turn-authority`, `app-settings/permissions`, `app-settings/host` e `internal-routes.e2e`. Ver “Tarefa 3b”. |
| 4 fim da confiança `service` e do loopback | A | feita; revisada pelo orquestrador | `e17bb4fdeb` | `cli-lifecycle` (servidor sem segredo do CLI nem dica de pareamento) e `testing-turn`, provados contra o código do HEAD. Ver “Tarefa 4”. |
| 5 recusa por falta de permissão e grupo `agents` da Auditoria | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 6 nível “perguntar” | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 7 chave “age como o dono” e as quatro checagens `admin` | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 8 leitura de conversas pelo agente | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 9 runtime externo | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 10 rotinas e webhooks com autor | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 11 recusa de partida e gancho de build de teste | C | feita; revisada pelo orquestrador | `1c4f706295` e `7ff3174b5e` | Ver os commits. |
| 12 declaração de credencial por driver e catraca das credenciais | C | feita; revisada pelo orquestrador | `2440544d08`, `05f12e2f0a`, `071b9ab287` e `a85d5a2392` | Ver os commits. |
| 13 todo processo de bot pela caixa | C | feita; revisada pelo orquestrador | `bebdeec329`, `a722d20284`, `c1d500ed04` e `30a9d12382` (job `bot-box`) | Ver os commits. |
| 14 bloqueios fixos e busca única de URL | C | feita; revisada pelo orquestrador | `e5b59ce6b3`, `450024ecb9` e `a00e44ae91` | Ver os commits. |
| 15 política de rede, registro de destinos e lista por bot | C | feita; aprovada pelo orquestrador, com as correções do Code Review | `3968a03ec1` e `5a998e8fb1` | Ver “Trilha C — Tarefa 15”. |
| 16 ligação da partida, das instâncias e do login por assinatura | A | mínima feita (`2649763d4e`); o resto vai à 2026-12-14-28 | `2649763d4e`, depois do merge da trilha C (`f2d8e19c57`) | `server/host/agent-network.test.ts` e `server/host/browser.test.ts`. Ver “Tarefa 16 mínima”. |
| 17 rotas da rede, conectores `off` e Auditoria da rede | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 18 interface da rede dos agentes | B | tela da trilha B movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)); branch `-interface` só local | `dcfbd5a4ff` | |
| 19 interface da instância recusada, do item pausado, do aviso, da chave e galeria | B | tela da trilha B movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)); branch `-interface` só local | `ea45ca97ab` | |
| 20 e2e do modo servidor e catraca final | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 21 conferência na tela | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 22 documentos | A | movida à 2026-12-14-28 ([Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)) | | |
| 23 fechamento | A, orquestrador | em andamento | | |

## Base

Em 2026-12-14, no Windows.

- **2026-12-13-04:** `entregue` na `main`, e o merge dela, `f6083ff522`, é ancestral da `main` local.
- **Merge da `main` local:** `f8bb0d7484`, com a `main` em `fd82dd317a`. O pedido citava `2d7a4da33f`; a diferença é só a entrada `paralelo-da-05` em `docs/changes/decisions.md`. A 2026-12-14-12 não está na base.
- **Conflitos, só de documentação:** em `docs/changes/README.md`, as linhas da 04 e da 06 são as da `main`, e a da 05 é a da branch, `em andamento`, que já tinha todos os links da outra. Em `docs/architecture/decisions/README.md`, ficaram a 0011 e a 0012, nessa ordem.
- **Dependências:** `pnpm install --frozen-lockfile`, saída 0.
- **Âncoras do plano:** todas existem.

| Âncora | Onde |
| --- | --- |
| `PER_PERSON` | `server/index.ts:699` |
| `personKeyOf` | `server/person-key.ts:8` |
| `managersOfBots` | `server/identity/people-directory.ts:46` |
| `botOwner` | `shared/bot-owner.ts:19` |
| `InternalCapability` | `server/index.ts:1585` |
| `EXTERNAL_RUNTIME_GENERATION` | `server/index.ts:1626` |
| `externalRuntimeMayCall` | `server/index.ts:1628` |
| `mintInternalCapability` | `server/index.ts:1678` |
| `SERVICE_ALLOW` | `server/request-auth.ts:80` |
| `row(ALL, "/api/internal/*", "service"` | `server/identity/route-permissions.ts:383` |
| `openCredentialBroker` | `server/bot-box/broker.ts:133` |
| `BoxRequiredError` | `server/bot-box/box.ts:239` |

- **Catraca de tamanho:** `server/index.ts` tem limite de 14.915 linhas e está com 14.876, folga de 39.
- **`REMAINING` do escopo `admin`:** 55 checagens em 33 arquivos. Citam a 05: duas das dez de `server/index.ts`, uma das duas de `server/routes/bot-messages.ts` e a de `server/routes/threads.ts`, as quatro da Tarefa 7.
- **Bateria da Tarefa 0**, com `--maxWorkers=2`: saída 0; 43 arquivos aprovados e 1 pulado; 518 testes aprovados e 17 pulados. Os pulados não rodam no Windows: 10 de `server/bot-box/egress-gate.test.ts` (o arquivo inteiro), 6 de `server/bot-box/broker.test.ts` e 1 de `server/identity/db.test.ts`. Ficam para o CI.

## Tarefa 2

Em 2026-12-14, no Windows. Contratos decididos com o orquestrador em `docs/changes/decisions.md#contratos-da-tarefa-2-da-05`, na `main` local.

- **Merge da `main` local:** `7ec13c086c`, com a `main` em `c161eba34a` (2026-12-14-12 entregue). Nenhum conflito. Em `server/index.ts` entrou só `threadStarters.forget`, na linha que já existia.
- **Catraca de tamanho:** limite 14.915. Depois do merge, 14.876 linhas, folga 39; depois da tarefa, 14.886, folga 29. O limite não mudou.
- **Quem pediu:** `server/host/turn-actor.ts` grava a origem uma vez, quando o turno começa, e `mintInternalCapability` põe a pessoa em `InternalCapability.actor`. O bearer muda com ela: ver “Correção do bearer de sessão”.

| Como o turno começou | Quem pediu |
| --- | --- |
| Linha de uma pessoa | quem a escreveu; mais de uma pessoa nas linhas que o abriram, ninguém |
| Continuação do mesmo pedido | a mesma pessoa, mesmo que outra escreva ou responda o cartão |
| Objetivo, em conversa ou sala | quem o iniciou |
| Repasse | quem pediu no primeiro turno da cadeia; depois de um reinício, a pessoa salva em `handed-people.json` |
| Conversa aberta por um bot | a pessoa salva na origem do pedido |
| Rotina ou webhook | ninguém até a Tarefa 10; a regra do autor (`authorOrigin`) já está testada |
| Outro caso | ninguém |

- **O que pode:** `server/identity/turn-authority.ts` cruza pessoa e dono a cada chamada. A configuração do bot continua nas cercas de cada rota, com a prova na Tarefa 3. Nada chama `mayTurn` ainda.
- **Fora da lista de arquivos do plano, com o ok do orquestrador:** `permissionsOf` em `server/identity/people-directory.ts`, com teste.
- **Limite conhecido, que nega a mais:** a conversa aberta por um bot e o repasse depois de um reinício usam a pessoa de `acting-person.ts`, que fica vazia quando outra pessoa entrou no turno de origem antes do repasse.
- **Para as próximas tarefas:** a capacidade criada por `POST /api/testing/internal-capability` num turno novo não tem quem pediu, e os e2e que precisarem de uma terão de partir de um turno de verdade ou registrar a pessoa nessa rota.
- **Verificação**, com `--maxWorkers=2`:
  - `pnpm lint` e `pnpm typecheck`, saída 0.
  - Os três arquivos da tarefa: 37 testes aprovados. Com `people-directory.test.ts`, 44.
  - Pessoas, `request-auth`, portão de rotas, as três catracas e dois e2e do modo local (`direct-coordination` e `chief-rooms`): 10 arquivos, 215 testes aprovados.
  - `server/identity/per-person.e2e.test.ts`, em modo servidor: 41 aprovados, com um registro temporário, já removido, das origens gravadas. Ele mostrou a pessoa em conversas e salas, a pessoa da origem no repasse e ninguém em outros turnos.
  - Nove mutações das regras que negam, em `turn-actor.ts`, `turn-authority.ts` e `late-tool-results.ts`: todas fizeram um teste falhar.

### Correção do bearer de sessão

O bearer da conversa não levava em conta quem pediu o turno. Numa sala, o que o turno de uma pessoa deixou rodando chamava com o mesmo bearer durante o turno de outra e recebia as permissões dela.

- **Regra:** `server/host/session-bearer.ts`, tirado de `server/index.ts`, põe quem pediu no que o bearer concede. Turnos de pessoas diferentes têm bearers diferentes, e um turno sem ninguém não usa o de uma pessoa. No modo local ninguém é gravado, e o bearer não muda.
- **O bearer antigo é recusado com 401**, em vez de valer sem ninguém: o registro dele acabou com o turno, e o turno novo grava outro. Se a pessoa volta a pedir depois de outra, recebe um bearer novo, e o que o primeiro turno dela deixou rodando continua recusado. A única exceção já existia: por 60 segundos, o bearer dos ganchos de um turno encerrado ainda salva a saída das ferramentas daquele turno, sem ninguém como quem pediu.
- **Custo:** o motor reinicia quando quem pediu muda entre dois turnos seguidos da mesma conversa: duas pessoas alternando numa sala ou conversa compartilhada, uma pessoa seguida de um turno sem ninguém (rotina, webhook ou fila com mais de uma pessoa), e a volta. A conversa é retomada pela sessão. Turnos seguidos da mesma pessoa, e os repasses feitos para ela, mantêm o motor. Os motores ACP sem `restartOnMcpChange` mantêm o processo e reabrem a sessão.
- **Motor iniciado antes da primeira mensagem:** copia o último lançamento do bot, que pode ter sido de outra pessoa. O primeiro turno então não o aproveita e inicia outro. O bearer feito para ele não vale até um turno daquela mesma pessoa o gravar.
- **Resíduo:** no Claude, o bearer dos ganchos fica num arquivo da conversa, regravado a cada turno, e um processo que ficou rodando pode lê-lo. Ele só abre `/api/internal/hook`.
- **Catraca de tamanho:** `server/index.ts` com 14.877 linhas, folga 38. O limite não mudou.
- **Falharam primeiro:** três testes de `session-bearer.test.ts` e o de `session-bearer.e2e.test.ts`, em que o bearer do turno de uma pessoa respondeu 200 durante o turno da outra.
- **Verificação**, com `--maxWorkers=2`:
  - `pnpm lint` e `pnpm typecheck`, saída 0.
  - Os dois arquivos da correção, `turn-actor`, `engine-prestart`, `managed-desktop-cleanup` e a catraca de tamanho: 102 testes aprovados.
  - `per-person.e2e`, `comms` e os e2e de motor aquecido: 84 aprovados e 1 falha, em `server/cache-keepwarm-waits.e2e.test.ts`. Ela também acontece sem esta correção: `server/testing/check-back-clock-hooks.mjs` procura um trecho com LF, e `server/host/check-backs.ts` está com CRLF neste checkout do Windows.
  - Quatro mutações, na regra e na ligação em `server/index.ts`: todas fizeram um teste falhar.

## Tarefa 3a

Em 2026-12-14, no Windows. A Tarefa 3 foi dividida em 3a e 3b; os contratos estão em `docs/changes/decisions.md#contratos-da-tarefa-3-da-05`, na `main` local.

- **O portão:** no modo servidor, `/api/internal/*` só aceita o bearer de um turno vivo ou de um runtime externo registrado. Sessão de pessoa, token de script e a própria máquina recebem 401, e a origem da conexão não conta. Rota sem linha: 403 `route_undeclared`. Rota `off`: 404 `server_mode`. O bearer de ganchos de um turno encerrado só passa em `/api/internal/hook`.
- **A tabela:** `server/identity/internal-route-permissions.ts`, uma linha por rota, pelas Q188 a Q203. `server/identity/route-match.ts` tem a comparação de caminhos, tirada do portão para servir às duas tabelas.
- **A permissão:** `server/host/internal-turn-gate.ts` confere a linha com `mayTurn` depois das cercas de antes do corpo e responde 403 `agent_permission`. As rotas cuja permissão depende do corpo têm um campo `also`: até a 3b, o turno precisa de todas as permissões que o corpo poderia pedir.
- **Bearer dos ganchos:** pelo código, a capacidade viva levava quem pediu, e `mayTurn` concederia as permissões dessa pessoa; só a cerca por tipo impedia. O registro agora não nomeia ninguém. O bearer continua diferente por pessoa, e o do turno encerrado já não tinha ninguém.
- **Rota de teste:** `POST /api/testing/internal-capability` registra quem escreveu a última linha de pessoa da conversa, só com a chave que a rota já pedia e nunca com a marca `__DMZ_RELEASE_BUILD__`. A marca só passa a valer no bundle no ponto de encontro com a trilha C; até lá, só a chave protege.
- **`mcp-http`:** pede bearer vivo, e a rota de dentro confere a própria permissão, provado no servidor real.
- **Catraca de tamanho:** `server/index.ts` com 14.872 linhas, folga 43. O limite não mudou. `server/request-auth.ts` passaria de 1.000 linhas, e a resposta de recusa foi para `server/identity/route-refusal.ts`.
- **Catraca do `service`:** vermelha esperada (`it.fails`) até a Tarefa 4, com as 15 linhas que ela fecha listadas em `scripts/testing/internal-route-ratchet.test.ts`.

**Vermelhos conhecidos neste commit:**

- `server/user-errors.test.ts`, um teste: as seis chaves `serverError.agents.*` só entram em `en.json` no ponto de encontro com a trilha B.
- `server/identity/per-person.e2e.test.ts`, “a routine made in a person's private chat”: um Membro agenda uma rotina pelo bot, e até a 3b `trigger-requests` pede também `webhooks.create`. Com a linha relaxada, os quatro casos passaram.

**Limites conhecidos:**

- A catraca não vê uma ação nova sob um prefixo montado, como `x/`. O servidor a recusa, por não ter linha.
- Nenhum pedido mostra de fora que o registro dos ganchos não nomeia ninguém, porque a cerca por tipo responde antes. A prova é de unidade, mais um teste que lê a ligação em `server/index.ts`.

**Verificação**, com `--maxWorkers=2`:

- `pnpm lint` e `pnpm typecheck`, saída 0.
- **Falharam primeiro:** 139 testes em 8 arquivos, sobre esqueletos vazios; corrigidas as esperas do e2e e o leitor da catraca, 7 nesses dois arquivos. Os três testes do registro em `session-bearer.test.ts` vieram depois do código; a mutação da ligação prova o que a lê.
- **Bateria final** (`server/identity` inteiro, `request-auth`, os módulos da tarefa, `mcp-http` e 10 catracas): 749 aprovados, 1 falha, 1 falha esperada e 6 pulados. A falha e o e2e que para no preparo são os vermelhos conhecidos.
- **Modo local** (`comms`, visibilidade, cartões, dados, e-mail e Chief, mais o e2e do bearer): 45 aprovados e 23 pulados, com 2 dos 7 arquivos inteiros pulados.
- **Mutações:** 20, todas mortas. A 17, da ligação do registro dos ganchos, sobreviveu ao e2e e ganhou um teste.

## Tarefa 3b

Em 2026-12-14, no Windows, depois da aprovação da 3a.

- **O corpo decide:** o campo `also` saiu. As linhas marcadas `body` dizem só o mínimo para chegar à rota, e `server/host/internal-body-needs.ts` diz o que o corpo, ou a conversa, pede a mais. O portão lê o corpo uma vez, antes da rota, e só nessas linhas. No modo local ele não lê nada.
- **Editar um bot:** `mayEdit`, em `server/identity/turn-authority.ts`. Quem pediu e o dono do bot que roda precisam, cada um, ser dono do bot alvo ou ter `bots.manage`. Bot sem dono não edita nenhum.
- **`app-settings`:** a permissão de cada campo está em `server/app-settings/permissions.ts`, e um teste a compara com a parte da configuração que o campo grava. `find` omite o que o turno não pode ler.
- **Rotina criada por um Membro:** o bloco de `per-person.e2e` que a 3a deixou vermelho passou.
- **Catraca de tamanho:** `server/index.ts` com 14.874 linhas, folga 41.

**Decisões dentro do contrato**, aceitas pelo orquestrador para revisão no commit. Onde o contrato não dizia, vale a rota HTTP equivalente, e as cinco só apertam:

1. `model-requests`, `memory` e `memory/log` também decidem pelo corpo ou pela conversa, além das seis rotas que tinham `also`.
2. `profile.*` em `app-settings` pede `server.manage`, não `chat`: esses campos são o perfil do servidor, não o de quem pediu.
3. O dono sem `bots.manage` não muda pelo bot o que o `PATCH` lhe nega: `cwd`, `browserProfile`, departamento e Chief. `cwd` pede também `bots.trust`.
4. `share`: `add_to_team_library` pede `server.manage`; listar a biblioteca e importar dela, `bots.create`; `publish_to_repo`, `publish.create`.
5. `team-setup-requests`: criar um bot em departamento diferente do departamento do bot que pede exige `bots.manage`.

**Vermelho conhecido neste commit:** só o de `server/user-errors.test.ts`, até o ponto de encontro com a trilha B.

**Fica para o CI Linux:** `server/bot-visibility.e2e.test.ts` e `server/card-answerers.e2e.test.ts`, do modo local, que não rodam no Windows.

**Verificação**, em cinco lotes com `--maxWorkers=1`, porque a primeira bateria foi interrompida por falta de memória, sem resultado:

- `pnpm lint` e `pnpm typecheck`, saída 0.
- **Falharam primeiro:** 47 testes, sobre esqueletos que deixavam tudo passar. O e2e do gatilho e do MCP já gravados veio depois do código; duas mutações da ligação o provam.
- **Bateria final:** 1.112 aprovados, 2 falhas, 1 falha esperada (a catraca do `service`) e 2 pulados. As falhas são a de `user-errors` e a de `server/app-settings/picture-file.test.ts`, em que o Windows não deixa criar o link simbólico do teste (`EPERM`), fora desta tarefa.
- **Mutações:** 33, com 32 mortas. A que sobrou é uma guarda inalcançável, a de uma linha `body` sem regra: um teste exige que tabela e regras tenham as mesmas rotas.

## Tarefa 4

Em 2026-12-14, no Windows. Os contratos estão em `docs/changes/decisions.md#contratos-da-tarefa-4-da-05`, na `main` local; pela [Q329](../../../docs/changes/decisions.md#q329-divisao-da-05), a trilha A da 05 termina aqui.

- **Loopback sem confiança:** no modo servidor, `loopbackTrust()` devolve `none`, e `resolveRequestAuth` nega com 401 (`serverError.identity.signIn`) toda requisição sem sessão nem bearer, venha de onde vier, antes de olhar o loopback. `SERVICE_ALLOW`, a confiança `service` e o atalho do CLI ficam só no modo local.
- **A tabela:** a marca `service` e a regra `service` saíram de `route-permissions.ts` e do portão (detalhe 8). As três rotas do Cloud passam a `off`; `GET /api/health/engines` e `POST /api/testing/internal-capability` passam a `public` (a segunda com o `why` da nota do plano: ela confere a chave e responde 404 sem ela); `GET /api/seats` fica `usage.manage` em todos os métodos.
- **`health/engines`:** a contagem saiu para `countEngines` em `server/routes/instances.ts`; no modo servidor o `index.ts` a responde sem credencial, só `{ app, engines }` e `sandbox: "refusing"` quando a caixa recusa, sem nome nem versão.
- **`GET /api/health` direto** (contrato 1): `{ app: "dmzbot", pid }`, sem versão, em `beforeGate` (`server/identity/service.ts`); pelo proxy, `{ ok: true }`.
- **Rota de teste:** o corpo saiu do `index.ts` para `mintTestCapability`, chamada pela linha `public` no modo servidor e pelo caminho de antes no modo local.
- **CLI e `doctor`** (contratos 2 e 3): sem a confiança `service`, `dmzbot serve` no modo servidor não gera o segredo do dono nem passa `DMZ_CLI_OWNER_STDIN`, e não mostra a dica de pareamento; `doctor` recorre a `health/engines` também com 401. `server/phones/owner.ts` só oferece os telefones do dono com confiança `owner`.
- **Catracas:** a do `service` ficou verde e perdeu o `it.fails`; a de rotas passou a provar que, do que `SERVICE_ALLOW` abre no modo local, um estranho do modo servidor alcança só as quatro linhas públicas. `server/index.ts` continua com 14.874 linhas; o limite (14.915) não mudou.

**Aberto, do Code Review (#8) sobre `877628590b`:** no modo servidor, `server/request-auth.ts` ainda dá à rota de regra `turn` com bearer válido `{ kind: "loopback", scopes: SERVICE_SCOPES, trust: "service" }`, contra a ADR 0012 §2.3. A Tarefa 4 não o fecha: essa marca é o que impede o turno de ser tratado como dono em sete pontos fora da lista da tarefa e em `viewerFor`, e o comportamento atual falha fechado. Pela [decisão do orquestrador](../../../docs/changes/decisions.md#turno-com-trust-service), a 2026-12-14-26, que retira o loopback e a confiança `service`, define o auth próprio do turno e fecha o achado com teste.

**Aceito pelo usuário:** pela [Q330](../../../docs/changes/decisions.md#q330-e-q331), o motor reinicia quando muda quem pede, efeito do commit `03f9a63db7` (“Correção do bearer de sessão”).

**Verificação**, com `--maxWorkers=2`:

- `pnpm lint` e `pnpm typecheck`, saída 0.
- **Falharam primeiro**, contra o código do HEAD, com os testes da tarefa já escritos: `server/cli-lifecycle.test.ts` (“in server mode: hands its server no secret, and offers no pairing code”, que cai no segredo passado ao filho, antes da asserção da dica “New code later”) e `server/host/testing-turn.test.ts` (a rota de teste fora de `mintTestCapability`). A sessão que escreveu os demais testes foi limpa antes de registrar os vermelhos deles.
- **Testes da tarefa:** `request-auth`, `request-auth-identity`, `route-gate`, `cli-service-trust.e2e`, as catracas de rotas, rotas internas, rotas públicas e tamanho, `instances`, `seats`, `cli-lifecycle`, `doctor`, `testing-turn` e `phones/owner`: 235 aprovados e 3 pulados (`cli-service-trust.e2e`, que não roda no Windows e fica para o CI Linux).
- **e2e:** `authorization`, `server-mode` e `internal-routes`, 43 aprovados.
- **`server/identity` inteiro:** 40 arquivos, 576 aprovados e 1 pulado.
- **Modo local e vizinhos** (`cli`, `cli-pair`, `cli-program`, `cli-reach`, `cli-printed-commands`, `cli-login.e2e`, `cli-stop.e2e`, `pairing-base`, `hosted-desktop.e2e`, `server/phones`, `server/headless*` e `scripts/testing` inteiro): 125 arquivos, 538 aprovados, 4 falhas e 162 pulados. Três falhas são de `server/headless-cli.e2e.test.ts`, anteriores: no Windows, o Node do CLI encerra com a asserção do libuv `!(handle->flags & UV_HANDLE_CLOSING)` (saída 3221226505), como registra o relatório da 2026-12-10-08 também para o código da `main`. A quarta, `scripts/testing/get-side-effect-ratchet.test.ts`, foi um `ECONNRESET` e passou na repetição.
- **Fica para o CI Linux:** `server/cli-service-trust.e2e.test.ts` e os demais pulados no Windows.

## Inventário

Tarefa 1, em 2026-12-14, no commit `2f1af5cc54`. Só leitura de código, sem teste. O que está em dúvida fica na opção mais restrita até a decisão.

| Parte | Total |
| --- | --- |
| A | 58 casos, com os 33 drivers: 2 sem credencial, 4 chave coberta, 13 chave não coberta, 17 login por assinatura, 2 especial recusado, 20 não prova. |
| B | 108 rotas em 101 caminhos: 58 com família e 50 em dúvida, em 16 perguntas. |
| C | 31 pontos: 20 passam por `box.wrap`, 1 em parte e 10 não. |
| D | 21 pontos: 3 resolvem, conferem e fixam o endereço; 4 conferem em parte; 11 não conferem; 3 não buscam. |
| E | de 55 checagens em 33 arquivos, 4 saem e 51 ficam. |

### A. Credencial por driver

O registro dos drivers é `server/drivers/builtIn.ts`. Um driver aparece uma vez por modo de se autenticar. O broker cobre só `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `OPENAI_API_KEY`, `GEMINI_API_KEY` e `GOOGLE_API_KEY`, cada uma com o endereço base (`BROKERED_PROVIDERS`, `server/bot-box/broker-env.ts`).

| Driver e modo | Onde | O que leva a credencial | Classe | Dúvida |
| --- | --- | --- | --- | --- |
| claudeAgent, instância `claude` e contas | `server/drivers/claude.ts:75`, `server/claude-accounts.ts:81` | `~/.claude/.credentials.json` ou `CLAUDE_CODE_OAUTH_TOKEN` | login por assinatura |  |
| claudeAgent, instância `claudeApi` | `server/instance-fleets.ts:14`, `server/drivers/claude.ts:659` | `ANTHROPIC_API_KEY` com `ANTHROPIC_BASE_URL` | chave coberta |  |
| claudeAgent, endpoint próprio | `server/claude-endpoints.ts:120` | `ANTHROPIC_API_KEY` com `ANTHROPIC_BASE_URL` | chave coberta |  |
| claudeAgent, modelos da organização | `server/hosted-models.ts:80` | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` e `ANTHROPIC_BASE_URL` | chave coberta |  |
| claudeAgent, Bedrock | `server/claude-bedrock.ts:88` | `CLAUDE_CODE_USE_BEDROCK`, `AWS_PROFILE` e `~/.aws` | não prova | A1 |
| claudeAgent, `env` e `apiKeyHelper` do `settings.json` | `server/drivers/claude.ts:155`, `:820`, `:921` | `settings.json` temporário, passado por argumento | não prova | A2 |
| codex, login próprio | `server/drivers/codex-login.ts:14`, `server/drivers/codex.ts:228` | `~/.codex/auth.json`, que também pode guardar uma chave de API | login por assinatura |  |
| codex, plano ChatGPT pela ponte | `server/drivers/codex.ts:354`, `:435` | `DMZ_CODEX_AUTH_SOCKET` e `DMZ_CODEX_AUTH_SECRET`, ou `DMZBOT_CHATGPT_TOKEN` | especial recusado |  |
| codex, plano ChatGPT por código de aparelho | `server/drivers/codex-account-home.ts` | `providers/chatgpt-plan/<hash>/codex/auth.json` | login por assinatura |  |
| codex, endpoint direto | `server/codex-endpoints.ts:53`, `server/drivers/codex.ts:233` | `DMZBOT_CODEX_API_KEY` | chave não coberta |  |
| codex, modelos da organização | `server/hosted-models.ts:88`, `server/drivers/codex.ts:384` | `DMZBOT_COMPANY_API_KEY` | chave não coberta |  |
| codex, outro provedor no `config.toml` | `server/drivers/codex-config-provider.ts` | a variável que o arquivo nomear | não prova | A3 |
| grokAgent | `server/drivers/acp/grok.ts:507`, `:640` | `~/.grok/auth.json`; `XAI_API_KEY` é retirada | login por assinatura |  |
| grokBuild | `server/drivers/grok-build/driver.ts:200`, `server/drivers/grok-build/credentials.ts:9` | chave pelo `authenticate` do ACP | especial recusado |  |
| geminiAgent, `GEMINI_API_KEY` | `server/drivers/acp/gemini.ts:16` | `GEMINI_API_KEY` com `GOOGLE_GEMINI_BASE_URL` | chave coberta |  |
| geminiAgent, `GOOGLE_API_KEY` (Vertex) | `server/drivers/acp/gemini.ts:16`, `:63` | `GOOGLE_API_KEY`, método `vertex-ai` | não prova | A4 |
| geminiAgent, login Google | `server/drivers/acp/gemini.ts:63` | `~/.gemini/oauth_creds.json` | login por assinatura |  |
| kimiAgent | `server/drivers/acp/kimi.ts:25`, `:564` | `~/.kimi-code/credentials/*.json` | login por assinatura |  |
| droidAgent, chave | `server/drivers/acp/droid.ts:198` | `FACTORY_API_KEY` | chave não coberta |  |
| droidAgent, login | `server/drivers/acp/droid.ts:19` | `~/.factory/auth.v2.*` | login por assinatura |  |
| opencodeGo, modelos gratuitos | `server/drivers/acp/opencode-go.ts:719` | nenhuma | sem credencial |  |
| opencodeGo, chaves e `auth.json` | `server/drivers/acp/opencode-go.ts:744`, `server/config.ts:1089` | `OPENCODE_API_KEY`, chaves de vários provedores, `opencode/auth.json` | não prova | A5 |
| qwenAgent | `server/drivers/acp/qwen.ts` | `~/.qwen/settings.json` e `DMZBOT_QWEN_*_API_KEY` | não prova | A6 |
| hermesAgent | `server/drivers/acp/hermes.ts:420` | `~/.hermes` | não prova | A6 |
| clineAgent, chave | `server/drivers/acp/cline.ts:103`, `:129` | `CLINE_API_KEY`, inclusive copiada de `~/.cline` | chave não coberta |  |
| clineAgent, login | `server/drivers/acp/cline.ts:20` | token OAuth em `~/.cline` | login por assinatura |  |
| copilotAgent, chave | `server/drivers/acp/copilot.ts:21` | `COPILOT_GITHUB_TOKEN`, `GH_TOKEN` ou `GITHUB_TOKEN` | chave não coberta |  |
| copilotAgent, login | `server/drivers/acp/copilot.ts:186` | `~/.copilot` ou o chaveiro | login por assinatura |  |
| commandCodeAgent, chave | `server/drivers/acp/command-code.ts:24` | `COMMAND_CODE_API_KEY` | chave não coberta |  |
| commandCodeAgent, login | `server/drivers/acp/command-code.ts:82` | `~/.commandcode/auth.json` | login por assinatura |  |
| minimaxCodeAgent, chave | `server/drivers/acp/minimax-code.ts:26` | `~/.minimax/config.yaml` | chave não coberta |  |
| minimaxCodeAgent, login | `server/drivers/acp/minimax-code.ts:86` | `~/.minimax/auth.json` e `credentials.enc` | login por assinatura |  |
| qoderAgent, chave | `server/drivers/acp/qoder.ts:26` | `QODER_PERSONAL_ACCESS_TOKEN` | chave não coberta |  |
| qoderAgent, login | `server/drivers/acp/qoder.ts:60` | `~/.qoder/.auth/user` | login por assinatura |  |
| kiroAgent, chave | `server/drivers/acp/kiro.ts:23` | `KIRO_API_KEY` | chave não coberta |  |
| kiroAgent, login | `server/drivers/acp/kiro.ts:97` | SQLite em `~/.local/share/kiro-cli` | login por assinatura |  |
| devinAgent, chave | `server/drivers/acp/devin.ts:24`, `:55`, `:135` | `WINDSURF_API_KEY`, também pelo `authenticate` do ACP | chave não coberta |  |
| devinAgent, login | `server/drivers/acp/devin.ts:111` | `credentials.toml` | login por assinatura |  |
| ompAgent | `server/drivers/acp/omp.ts:15`, `:60` | chaves de vários provedores e `~/.omp` | não prova | A5 |
| mistralVibeAgent, chave | `server/drivers/acp/mistral-vibe.ts:46`, `server/config.ts:1070` | `MISTRAL_API_KEY` | chave não coberta |  |
| mistralVibeAgent, login | `server/drivers/acp/mistral-vibe.ts:138` | `~/.vibe` | login por assinatura |  |
| customAcp | `server/drivers/acp/custom.ts` | comando livre; o login é do programa | não prova | A6 |
| deepseekAgent | `server/drivers/acp/deepseek.ts:79`, `server/config.ts:1075` | `DEEPSEEK_API_KEY`, ou a chave em `~/.dsh` | chave não coberta |  |
| museCode, chave | `server/drivers/muse-code.ts:279` | `META_API_KEY` da instância | chave não coberta |  |
| museCode, login | `server/drivers/muse-code.ts:355` | `~/.config/muse/auth.json` | login por assinatura |  |
| piAgent | `server/drivers/pi.ts:662`, `server/drivers/pi-agent-dir.ts:112`, `server/drivers/pi-models.ts:192` | `auth.json`, `models.json` e chaves de vários provedores | não prova | A5 |
| antigravityAgent | `server/drivers/antigravity-acp.ts:83`, `server/drivers/antigravity.ts:183` | login Google na pasta do perfil, montada com escrita | login por assinatura |  |
| openai-compat, com chave | `server/drivers/openai-compat.ts:69`, `server/drivers/openai-chat.ts:202` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| openai-compat, Ollama sem chave | `server/drivers/openai-compat.ts:248`, `server/drivers/ollama.ts:119` | nenhuma | sem credencial |  |
| Modelo local injetado em motor com shell | `server/drivers/local-inject.ts:14`, `:134`, `:474` | chave fictícia, ou `UNSLOTH_STUDIO_AUTH_TOKEN` e `RAPID_MLX_API_KEY` reais | não prova | A8 |
| grok | `server/drivers/grok.ts:29` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| mistral | `server/drivers/mistral.ts:61` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| cerebras | `server/drivers/cerebras.ts:52` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| groq | `server/drivers/groq.ts:54` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| greenference | `server/drivers/greenference.ts:70` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| modelgo | `server/drivers/modelgo.ts:74` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| meta | `server/drivers/meta.ts:67` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |
| minimax | `server/drivers/minimax.ts:94` | chave no cabeçalho de um `fetch` do servidor | não prova | A7 |

**Dúvidas da parte A**, recusadas por padrão:

- **A1.** Claude pelo Bedrock: perfil e `~/.aws`, fora do broker. É “chave que o broker não cobre” ou “especial recusado”?
- **A2.** Chave ou `apiKeyHelper` no `settings.json` do Claude: o driver copia o `env` para um arquivo que o processo lê. Uma instância de chave coberta com esse arquivo é recusada, ou o arquivo deixa de ser copiado no modo servidor?
- **A3.** Codex com outro provedor no `config.toml`: o arquivo pode nomear qualquer variável de chave e qualquer endereço. Recusar sempre?
- **A4.** Gemini com `GOOGLE_API_KEY`: o endereço base está no broker, mas nada no código prova que o modo Vertex o respeita. Recusar?
- **A5.** OpenCode (com chave ou `auth.json`), omp e Pi: uma instância leva chaves de vários provedores, umas cobertas e outras não, mais um arquivo de login. A classe é da instância inteira ou de cada chave?
- **A6.** Qwen, Hermes e ACP personalizado: o driver se diz sempre autenticado, e a credencial fica em arquivo do próprio programa. Recusar sempre?
- **A7.** Provedores por API com chave (openai-compat, grok, mistral, cerebras, groq, greenference, modelgo, meta e minimax): a chave fica no processo do servidor e nunca chega a processo de bot. A spec diz que ficam como estão, mas a `CredentialDeclaration` do plano não tem classe para isso; pelo padrão seriam recusados. Criar uma classe, como “chave que fica no servidor”?
- **A8.** Modelo local injetado em Claude e em outros motores: a chave costuma ser fictícia, mas Unsloth e Rapid-MLX usam uma real, e o endereço é de loopback, que o bloqueio fixo da Q63 proíbe. Fica fora do modo servidor?

### B. Rotas internas

Os caminhos começam em `/api/internal/`. O despacho e o tipo de capacidade de cada rota estão em `server/index.ts:12695`.

| Método | Caminho | Onde | Ação | Permissão proposta | Dúvida |
| --- | --- | --- | --- | --- | --- |
| POST | `hook` | `server/index.ts:12799` | hook do motor | `chat` |  |
| POST | `tool-result` | `server/index.ts:12804` | guarda resultado longo | `chat` |  |
| GET | `tool-result` | `server/index.ts:12812` | lê resultado guardado | `chat` |  |
| POST | `tool-timing` | `server/routes/usage.ts:149` | tempo de ferramenta | `chat` |  |
| POST | `options-card` | `server/index.ts:12821` | mostra cartão na conversa | `chat` |  |
| POST | `attach-file` | `server/index.ts:13003` | anexa arquivo do bot | `chat` |  |
| POST | `voice-note` | `server/index.ts:14094` | nota de voz | `chat` |  |
| POST | `speech/generate` | `server/routes/speech-tools.ts:134` | gera voz | `chat` |  |
| POST | `images/generate` | `server/routes/image-tools.ts:280` | gera imagem | `chat` |  |
| POST | `images/edit` | `server/routes/image-tools.ts:279` | edita imagem | `chat` |  |
| POST | `videos/generate` | `server/routes/video-tools.ts:229` | gera vídeo | `chat` |  |
| POST | `helpers/decide` | `server/routes/helper-tools.ts:33` | decisão por modelo auxiliar | `chat` |  |
| POST | `helpers/extract` | `server/routes/helper-tools.ts:34` | extração por modelo auxiliar | `chat` |  |
| POST | `what-changed` | `server/routes/what-changed.ts:18` | compara versões de arquivo | `chat` |  |
| POST | `x/search` | `server/routes/x-research.ts:49` | pesquisa no X | `chat` |  |
| POST | `x/user-posts` | `server/routes/x-research.ts:49` | pesquisa no X | `chat` |  |
| POST | `x/post` | `server/routes/x-research.ts:49` | pesquisa no X | `chat` |  |
| POST | `x/profile` | `server/routes/x-research.ts:49` | pesquisa no X | `chat` |  |
| POST | `research/search` | `server/routes/x-research.ts:51` | pesquisa | `chat` |  |
| POST | `research/endpoint` | `server/routes/x-research.ts:51` | pesquisa | `chat` |  |
| POST | `research/call` | `server/routes/x-research.ts:51` | pesquisa | `chat` |  |
| GET | `engine-limits` | `server/routes/engine-limits.ts:13` | uso e limites | `chat` |  |
| GET | `notifications` | `server/routes/dmzbot-notifications.ts:22` | lê notificações | `chat` |  |
| POST | `notifications/read` | `server/routes/dmzbot-notifications.ts:23` | marca como lidas | `chat` |  |
| POST | `board/add` | `server/routes/board-tools.ts:4` | põe item no quadro | `chat` |  |
| POST | `board/list` | `server/routes/board-tools.ts:5` | lê o quadro | `chat` |  |
| POST | `board/update` | `server/routes/board-tools.ts:6` | muda item do quadro | `chat` |  |
| GET | `waits` | `server/routes/waits.ts:12` | lista esperas | `chat` |  |
| POST | `waits` | `server/routes/waits.ts:12` | cria espera | `chat` |  |
| POST | `waits/cancel` | `server/routes/waits.ts:13` | cancela espera | `chat` |  |
| GET | `session-search` | `server/index.ts:13295` | procura em outras conversas | `chat`, com filtro |  |
| GET | `session-read` | `server/index.ts:13344` | lê mensagem de outra conversa | `chat`, com filtro |  |
| GET | `agents` | `server/index.ts:12978` | lista os bots alcançáveis | `chat` |  |
| GET | `rooms` | `server/index.ts:13066` | lista as salas do bot | `chat` |  |
| GET | `room-targets` | `server/index.ts:13674` | lista destinos de repasse | `chat` |  |
| GET | `threads` | `server/routes/internal-threads.ts:55` | lista conversas do bot | `chat`, com filtro |  |
| GET | `assignment-status` | `server/index.ts:13605` | estado de um repasse | `chat` |  |
| GET | `models` | `server/routes/internal-models.ts:153` | lista modelos | `chat` |  |
| GET | `skills` | `server/index.ts:13369` | lista skills do bot | `chat` |  |
| GET | `team-setup-catalog` | `server/routes/internal-chief-team.ts:32` | catálogo para montar equipe | `chat` |  |
| GET | `team-library` | `server/routes/internal-chief-team.ts:34` | biblioteca de equipes | `chat` |  |
| GET | `folders` | `server/routes/internal-threads.ts:145` | lista pastas do bot | `chat` |  |
| POST | `thread-title` | `server/routes/internal-threads.ts:103` | renomeia a própria conversa | `chat` |  |
| POST | `pages/publish` | `server/routes/published-pages.ts:40` | publica página | `publish.create` |  |
| POST | `pages/unpublish` | `server/routes/published-pages.ts:40` | tira página do ar | `publish.create` |  |
| POST | `apps/publish` | `server/routes/app-hosting.ts:26` | publica, consulta ou apaga app | `publish.create` |  |
| POST | `create-bot` | `server/index.ts:13892` | cria bot | `bots.create` |  |
| POST | `create-room` | `server/index.ts:14000` | cria sala | `rooms.create` |  |
| POST | `manage-room` | `server/index.ts:14000` | gere sala | `rooms.create` |  |
| POST | `mcp-servers` | `server/routes/internal-mcp.ts:24` | adiciona e gere MCP | `connectors.manage`; por comando, também `bots.trust` |  |
| POST | `vm-exec` | `server/index.ts:13040` | comando na VM | `bots.trust` |  |
| POST | `computer/mcp` | `server/index.ts:12909` | usa o computador | `bots.trust` |  |
| GET | `computer/select` | `server/index.ts:12765` | lista computadores | `bots.trust` |  |
| POST | `computer/select` | `server/index.ts:12765` | escolhe o computador | `bots.trust` |  |
| POST | `computer/journal` | `server/routes/computer-journal.ts:25` | diário do computador | `bots.trust` |  |
| GET | `computer-control` | `server/index.ts:14295` | portão do computador | `bots.trust` |  |
| POST | `computer-asks` | `server/host/computer-asks-host.ts:78` | pede o computador da pessoa | `bots.trust` |  |
| POST | `cloud-computer/reset` | `server/host/cloud-computer-reset-asks.ts:10` | apaga e recria o computador | `bots.trust` |  |
| POST | `trigger-requests` | `server/index.ts:13094` | pede rotina, webhook ou gatilho de app | `routines.create` ou `webhooks.create`, pelo `kind` | B1 |
| GET | `triggers` | `server/app-trigger-host.ts:173` | lista gatilhos | `webhooks.create` | B1 |
| GET | `trigger-events` | `server/app-trigger-host.ts:175` | lista eventos de gatilho | `webhooks.create` | B1 |
| POST | `app-settings` | `server/routes/app-settings.ts:5` | lê e muda configuração | a da área do campo | B2 |
| GET | `mcp-servers` | `server/routes/internal-mcp.ts:24` | lista MCP | `connectors.manage` | B3 |
| POST | `team-setup-requests` | `server/index.ts:13256` | monta equipe: bots e salas | `bots.create` e `rooms.create` | B4 |
| POST | `share` | `server/routes/share.ts:335` | exporta, publica e importa modelo de bot | `publish.create` e `bots.create` | B5 |
| POST | `coordinate-bots` | `server/index.ts:13655` | repassa trabalho a outro bot | `bots.trust` | B6 |
| POST | `threads` | `server/index.ts:13828` | abre conversa, própria ou de outro bot | `bots.trust` | B6 |
| POST | `threads/:id/close` | `server/routes/internal-threads.ts:189` | fecha conversa | `bots.trust` | B6 |
| POST | `retry-thread` | `server/index.ts:13692` | repete a conversa de outro bot | `bots.trust` | B6 |
| POST | `post-to-thread` | `server/index.ts:13673` | posta em outra conversa | `bots.trust` | B6 |
| POST | `post-to-room` | `server/index.ts:13725` | posta em sala | `bots.trust` | B6 |
| POST | `people/message` | `server/host/team-messages.ts:42` | manda mensagem a uma pessoa | `bots.trust` | B6 |
| POST | `bursts` | `server/routes/burst.ts:73` | propõe trabalho em lote por cartão | `bots.trust` | B6 |
| POST | `check-backs` | `server/routes/check-backs.ts:60` | marca volta futura à conversa | `routines.create` | B7 |
| POST | `memory` | `server/index.ts:12856` | grava a memória do bot | `bots.trust` | B8 |
| POST | `memory/log` | `server/index.ts:12863` | grava o diário do bot | `bots.trust` | B8 |
| POST | `team-memory` | `server/index.ts:13165` | grava a memória da equipe | `bots.trust` | B8 |
| POST | `skills/stage` | `server/index.ts:13381` | cria, importa ou muda skill | `bots.trust` | B8 |
| POST | `profile-requests` | `server/index.ts:13195` | muda o perfil de um bot | `bots.trust` | B9 |
| POST | `model-requests` | `server/index.ts:13225` | muda o modelo de um bot | `bots.trust` | B9 |
| POST | `bot-deletion-requests` | `server/index.ts:13270` | apaga bot | `bots.trust` | B9 |
| POST | `main-thread` | `server/routes/internal-threads.ts:122` | troca a conversa principal do bot | `bots.trust` | B9 |
| POST | `folders` | `server/routes/internal-threads.ts:145` | cria pasta do bot | `bots.trust` | B9 |
| POST | `folders/move` | `server/routes/internal-threads.ts:145` | move conversa de pasta | `bots.trust` | B9 |
| POST | `connectors/mcp` | `server/index.ts:14125` | usa app conectado | `bots.trust` | B10 |
| POST | `connectors/request` | `server/index.ts:14306` | pede conexão por cartão | `bots.trust` | B10 |
| POST | `connectors/find` | `server/routes/app-suggestions.ts:35` | procura app | `bots.trust` | B10 |
| POST | `email/mcp` | `server/index.ts:12953` | lê e envia e-mail | `bots.trust` | B10 |
| POST | `data/mcp` | `server/index.ts:12923` | consulta e grava dados | `bots.trust` | B10 |
| POST | `request-credential` | `server/routes/secret-cards.ts:180` | pede segredo por cartão | `bots.trust` | B11 |
| POST | `request-sign-in` | `server/routes/sign-in.ts:11` | pede login por cartão | `bots.trust` | B11 |
| POST | `fill-login` | `server/index.ts:14087` | preenche login na página | `bots.trust` | B11 |
| POST | `browser/mcp` | `server/index.ts:12868` | usa o navegador do bot | `bots.trust` | B12 |
| POST | `skill-burgers/run` | `server/skill-burger/runs.ts:20` | roda fluxo, com shell | `bots.trust` | B13 |
| POST | `skill-burgers/resume` | `server/skill-burger/runs.ts:21` | retoma fluxo | `bots.trust` | B13 |
| POST | `skill-burgers/edit` | `server/skill-burger/runs.ts:22` | muda fluxo salvo | `bots.trust` | B13 |
| POST | `skill-burgers/undo` | `server/skill-burger/runs.ts:23` | desfaz a mudança do fluxo | `bots.trust` | B13 |
| POST | `meetings/join` | `server/meetings/routes.ts:56` | entra em reunião | `bots.trust` | B14 |
| POST | `meetings/status` | `server/meetings/routes.ts:56` | estado da reunião | `bots.trust` | B14 |
| POST | `meetings/chat` | `server/meetings/routes.ts:56` | escreve no chat da reunião | `bots.trust` | B14 |
| POST | `meetings/leave` | `server/meetings/routes.ts:56` | sai da reunião | `bots.trust` | B14 |
| POST | `meetings/notes` | `server/meetings/routes.ts:56` | grava as notas | `bots.trust` | B14 |
| GET | `shared-computers` | `server/index.ts:12959` | lista computadores emprestados | `bots.trust` | B15 |
| POST | `shared-computers` | `server/index.ts:12965` | usa computador emprestado | `bots.trust` | B15 |
| todos | `lent/mcp/:name` | `server/lent-mcp.ts:23` | MCP em computador emprestado | `bots.trust` | B15 |
| POST | `device/mcp` | `server/index.ts:12954` | usa o celular | `bots.trust` | B15 |
| POST | `phone/claim` | `server/routes/phone-gate.ts:46` | reserva o celular | `bots.trust` | B15 |
| POST | `mcp-http/:kind` | `server/routes/own-mcp-http.ts:52` | transporte dos MCP próprios | `bots.trust` | B16 |

**Dúvidas da parte B**, com a permissão mais restrita proposta na tabela:

- **B1.** `trigger-requests` cabe em duas famílias, pelo `kind` do corpo, e a linha da tabela é uma só. A linha aceita “qualquer uma destas” e a rota confere a exata? A leitura (`triggers`, `trigger-events`) é `chat`?
- **B2.** `app-settings` usa a mesma rota para ler (`find`, `get`, `places`) e mudar. A leitura é `chat`? Os campos de bot (`bots.*`), do próprio perfil (`profile.*`) e de aparência (`appearance.*`) são “o resto”, `server.manage`, ou têm permissão própria?
- **B3.** `GET mcp-servers` só lista. Fica em `connectors.manage` ou é `chat`? O mesmo vale para a ação `list` do POST.
- **B4.** `team-setup-requests` cria bots e salas. Exige as duas permissões?
- **B5.** `share` exporta, publica e importa. Uma permissão por ação ou as duas sempre?
- **B6.** Repasse e mensagens entre bots, salas e pessoas: a tabela de famílias não os cita. Com `bots.trust`, um Membro comum não consegue pedir repasse, que a spec trata como uso normal. É `chat`? O mesmo para `bursts`, que só mostra um cartão.
- **B7.** `check-backs` agenda uma volta à conversa: é “espera” (`chat`) ou “rotina” (`routines.create`)?
- **B8.** Memória e skills gravam algo que vale para os próximos turnos do bot, inclusive os de outras pessoas. É `chat`, `bots.manage` ou `bots.trust`?
- **B9.** Editar ou apagar bot: pede `bots.manage`, ou basta quem pediu ser o dono do bot? Conversa principal e pastas podem ser `chat`?
- **B10.** Usar conector já ligado, e-mail e dados: é uso (`chat`) ou confiança (`bots.trust`)? Pedir e procurar conexão é `chat` ou `connectors.manage`?
- **B11.** Pedir segredo e pedir login só mostram um cartão a quem responde; preencher login usa um segredo salvo. São `chat` os dois primeiros?
- **B12.** Navegador do bot: entra em “computador, computer-use”? Com `bots.trust`, o turno de um Membro comum fica sem navegador.
- **B13.** Skill Burger: rodar executa shell na caixa, e os passos que chamam outras rotas internas passam pela permissão delas. Rodar é `chat` ou `bots.trust`? Editar um fluxo salvo vale para todos: qual permissão?
- **B14.** Reuniões: não há família. `bots.trust` ou `off`?
- **B15.** Computador emprestado, MCP emprestado e celular: as rotas de pessoa ficam fechadas no modo servidor. Estas ficam `off` também, ou `bots.trust`?
- **B16.** `mcp-http/:kind` é só transporte: chama por dentro as outras rotas com o mesmo bearer. Com `bots.trust` fecha todas as ferramentas do turno; `chat` deixa a checagem à rota de dentro. Ela é tratada na tabela de rotas (`server/routes/table.ts:12`), antes do bloco interno do `index.ts`.

### C. Processos de bot

`spawnCli` só leva à caixa o dono `bot` ou quem pede `box` (`server/procs.ts:346`). Login, instalação de motor e `vps-command` não são de bot e ficam fora da lista, salvo os dois logins criados com o dono `bot`.

| Processo | Onde | Dono | `box.wrap` | Observação |
| --- | --- | --- | --- | --- |
| Motores ACP, turno | `server/drivers/acp/core.ts:529` | `bot` | sim |  |
| Motores ACP, chamada de fundo | `server/drivers/acp/core.ts:1422` | padrão, com `box` | sim |  |
| Catálogo de modelos ACP | `server/drivers/acp/custom-model-catalog.ts:230` | `bot` | sim |  |
| Consulta do DeepSeek | `server/drivers/acp/deepseek.ts:214` | padrão, com `box` | sim |  |
| Consulta do Hermes | `server/drivers/acp/hermes.ts:291` | padrão, com `box` | sim |  |
| Modelos do OpenCode | `server/drivers/acp/opencode-go.ts:197`, `:222` | padrão, com `box` | sim |  |
| Sonda do OpenCode | `server/drivers/acp/opencode-probe.ts:176` | padrão, com `box` | sim |  |
| Claude, turno | `server/drivers/claude.ts:1018`, `server/drivers/claude-sdk.ts:68` | `bot` | sim |  |
| Claude, manter aquecido | `server/drivers/claude-keepwarm.ts:113` | padrão, com `box` | sim |  |
| Claude, chamada de fundo | `server/drivers/claude.ts:1655` | padrão, só `botWork` | não | recebe texto da conversa e a credencial da instância |
| Codex, turno | `server/drivers/codex.ts:549` | `bot` | sim |  |
| Codex, chamada de fundo | `server/drivers/codex.ts:1452`, `server/drivers/codex-background-text.ts:148` | padrão, só `botWork` | não | recebe texto da conversa e a credencial da instância |
| Codex, voz ao vivo | `server/live-codex.ts:68` | padrão | não | só no computador local (`server/live-access.ts:43`) |
| Codex, catálogo e identidade | `server/drivers/codex-catalog.ts:125`, `server/drivers/codex-identity.ts:43` | padrão | não | leitura do servidor, sem conteúdo de conversa |
| Muse, turno e modelos | `server/drivers/muse-code.ts:293`, chamado em `:563` e `:334` | `bot` no turno; padrão, com `box`, nos modelos | sim |  |
| Pi, turno | `server/drivers/pi-launch.ts:112` | `bot` | sim |  |
| Pi, modelos | `server/drivers/pi-models.ts:146`, `:186` | padrão, com `box` | sim |  |
| Pi, `--version` | `server/drivers/pi.ts:638` | padrão | não | só a versão, mas com o ambiente da instância |
| Antigravity, turno | `server/drivers/antigravity-acp.ts:384` | `bot` | sim |  |
| Antigravity, login | `server/drivers/antigravity-native-login.ts:137` | `bot` | sim | é login, não turno |
| Login ACP pelo navegador | `server/drivers/acp/browser-auth.ts:137` | `bot` | sim | é login, não turno |
| MCP dos provedores por API | `server/drivers/chat-mcp-tools.ts:210` | `bot` | sim |  |
| MCP de apps no chat | `server/mcp-app-connections.ts:53` | padrão, com `box` | sim |  |
| Teste de MCP por comando | `server/mcp-probe.ts:252` | padrão; `box` só com `asBot` | em parte | sem `asBot`, roda fora da caixa |
| Shell do Skill Burger e do roteiro de rotina | `server/skill-burger/executors.ts:126`, `server/host/routine-script-tools.ts` | `bot` | sim |  |
| Processos filhos do motor: `mcp-gate`, `mcp-bridge`, extensão MCP do Pi | `server/mcp-gate.ts:251`, `server/mcp-bridge.ts:342`, `server/drivers/pi-mcp-extension.ts:130` | filho do motor | sim | herdam a caixa do motor |
| Chrome do bot | `server/browser/chrome/launch.ts:125`, `server/host/browser.ts:197` | `spawnBotWork` | não | usa `browserBox` (`server/bot-box/box.ts:479`), com rede compartilhada, não `box.wrap` |
| `agent-browser`, o outro motor de navegador | `server/browser-engine.ts:118`, `:517`, `:685`, `server/browser-runtime.ts:159`, `server/browser/chrome/sidecar.ts:130` | `spawnBotWork` ou `botWork` | não | sem caixa |
| Tela virtual do bot (Xvnc) | `server/browser/desktop/displays.ts:336` | `spawnBotWork` | não | programa do servidor; recebe `process.env` inteiro |
| Robô de reunião | `server/meetings/meetbot.ts:644`, `:804`, `:908` | `spawn` direto | não | não passa por `spawnCli` |
| Git do servidor na pasta do bot | `server/checkpoints.ts:268`, `server/host/idle-reclaim.ts:114` | `execFile` direto | não | programa do servidor sobre arquivos do bot |

### D. Buscas do servidor

| Ponto | Onde | Resolve e confere | Observação |
| --- | --- | --- | --- |
| Webhooks: rotas e endereço | `server/routes/webhooks.ts`, `server/webhook-address.ts` | não busca | Só recebem; o endereço é montado, nunca chamado. |
| API do bot | `server/bot-api-host.ts` | não busca | A imagem chega em base64 no corpo. |
| Imagens geradas | `server/image-generation.ts:445` | não busca | Lê a imagem em base64 na resposta do provedor, sem seguir redirecionamento. |
| Imagens da Higgsfield | `server/higgsfield-mcp.ts:178` | não | Lista de domínios, conferida em cada redirecionamento; não resolve o nome. |
| Vídeos gerados | `server/video-generation.ts:263`, `:359`, `:517` | não | Só o domínio do provedor; não resolve o nome. |
| MCP remoto, cliente direto | `server/mcp-http.ts:320`, `:299`, `:384` | não | Sem conferência, e o POST segue redirecionamento. |
| MCP remoto, teste e apps | `server/mcp-probe.ts:198`, `server/mcp-app-connections.ts:157` | não | Usam o cliente direto quando não vão pelo broker. |
| MCP remoto, conferência de endereço | `server/host/mcp-url-checks.ts:41` | não | Não segue redirecionamento. |
| MCP remoto, pelo broker | `server/bot-box/broker.ts:133`, `server/bot-box/broker-mcp.ts:76` | não | O broker liga no endereço gravado, sem passar pelo egress-gate. |
| MCP remoto, adição pelo agente | `server/mcp-public-url.ts:15`, `server/routes/internal-mcp.ts:238` | resolve e confere, sem fixar | Serve só para decidir o cartão; a conexão depois resolve de novo. |
| OAuth de MCP, descoberta | `server/mcp-oauth-discovery.ts` | não | Confere só IP literal e sufixo do nome. |
| OAuth de MCP, token e registro | `server/mcp-oauth.ts:205`, `:552`, `:574` | não | O endereço vem da descoberta; o pedido de token não segue redirecionamento. |
| Espera por página | `server/wait-probes.ts:256` | sim | Resolve, confere, fixa o endereço e repete a cada redirecionamento. |
| Painel web e app publicado | `server/web-panel-framing.ts:97`, `server/routes/published-apps.ts:25` | sim | Usa `fetchPublicPage`. |
| `fetch` do roteiro de rotina | `server/host/routine-script-fetch.ts:76` | sim | Resolve, confere e fixa o endereço. |
| Importação de skill e de modelo | `server/skill-fetch.ts:262`, `:306`, `server/share-github.ts:73`, `server/lent-clone.ts:48` | não | Só hosts fixos do GitHub. |
| Bot de outro servidor | `server/remote-teammates.ts:66` | em parte | Resolve e recusa link-local, metadados e reservado; aceita loopback e rede privada. |
| Servidor de e-mail | `server/email/service.ts:104`, `server/email/discover.ts:110` | em parte | A conferência (`publicGuard`) só vale com `publicOnly`; fora disso liga em qualquer endereço. A busca do autoconfig confere e não fixa. |
| Arquivo para app conectado | `server/connector-files.ts:233`, `server/composio-files.ts:51` | não | Só o armazenamento da Composio, sem redirecionamento. |
| Endereço de provedor configurado | `server/agent-endpoint-models.ts:77`, `server/openai-compat-endpoints.ts:102`, `server/decider/custom.ts:97` | não | Endereço de administrador, não conteúdo de fora. |
| Navegador em nuvem | `server/cloud-browser/guards.ts:78` | em parte | Resolve e confere, mas deixa passar o nome que não resolve a tempo. É do Cloud. |

O egress-gate da caixa (`server/bot-box/egress-gate.ts`) e o gate do navegador (`server/browser/egress/gate.ts`) resolvem, conferem e fixam o endereço, mas valem para o processo do bot, não para estas buscas.

### E. Catraca do escopo `admin`

Saem com a 05 as quatro da Q119, que são as mesmas que citam a 05 em `REMAINING`:

| Checagem | Onde | Passa a |
| --- | --- | --- |
| `canManageCommandAllowlist` | `server/index.ts:1079` | `may(auth, "bots.trust")` |
| `actsAsOwner.refusal` | `server/index.ts:9327` | recusa fixa no modo servidor |
| `ownerReview` | `server/routes/bot-messages.ts:218` | `connectors.manage`, e também `bots.trust` no MCP por comando |
| `ownerCanOpenOutside` | `server/routes/threads.ts:312` | `may(auth, "bots.trust")` |

Depois dela, `server/index.ts` vai de 10 para 8, `bot-messages.ts` de 2 para 1 e `threads.ts` sai da lista. A contagem é textual: se o ramo do modo local mantiver `ownerOrAdmin(` ou `scopes.includes("admin")` nesses arquivos, ela não cai. `may` já atende os dois modos (`server/request-auth.ts:49`).

Ficam:

| Motivo | Arquivos e contagem |
| --- | --- |
| 2026-12-13-06 | `server/index.ts` (6), `server/sessions.ts` (1), `server/host/first-hour-host.ts` (1), `server/routes/conversation-share.ts` (1) |
| 2026-12-13-10 | `server/host/brief.ts` (1), `server/routes/routines.ts` (3) |
| 2026-12-13-12 | `server/index.ts` (1), `server/routes/bot-messages.ts` (1), `server/routes/github-sign-in.ts` (1) |
| Forma do quadro do stream | `server/index.ts` (1) |
| Só o modo local | `server/cli-pairing.ts` (1), `server/cloud-owner.ts` (2), `server/helper-followup.ts` (1), `server/live-access.ts` (1), `server/own-home.ts` (2), `server/person-key.ts` (1), `server/sessions.ts` (2), `server/headless/` (5), `server/host/person-names.ts` (1), `server/host/phones.ts` (5), e em `server/routes/`: `app-settings.ts` (2), `bot-patch.ts` (1), `cli-login.ts` (1), `cloud-sync.ts` (1), `email-sign-in.ts` (1), `local-apps.ts` (1), `pair-extension.ts` (1), `share-computer.ts` (1), `shared-computers.ts` (2), `team-owners.ts` (1), `team-phone.ts` (1) |

### Achados fora do esperado

1. **Chamadas de fundo fora da caixa.** As do Claude e do Codex (resumos, revisão de aprovação) rodam sem `box.wrap`, com a credencial da instância e texto da conversa. As dos motores ACP já passam pela caixa. Um teste que só olhe o dono `bot` não as pega. Toca a Tarefa 13.
2. **Navegador do bot sem `box.wrap`.** O Chrome usa `browserBox`, com rede compartilhada, e o `agent-browser` roda sem caixa. A lista de processos da Q108 não cita o navegador. Toca a Tarefa 13.
3. **Arquivos de login sem máscara.** `ENGINE_FOLDERS` (`server/engine-homes/layout.ts`) não cobre qwen, hermes, cline, copilot, command code, minimax code, qoder, kiro, devin, omp nem mistral vibe. As máscaras de login da caixa não escondem esses arquivos se existirem no HOME do servidor. Toca as tarefas 11 e 12.
4. **Chave coberta com login no HOME.** Uma instância Claude por chave mantém `.claude/.credentials.json` montado se ele existir, e a recusa de “arquivo de login legível” a barraria. Toca a Tarefa 12.
5. **`UNBROKERED_KEY_ENV` incompleta.** Faltam `DEEPSEEK_API_KEY`, `COMMAND_CODE_API_KEY`, `KIRO_API_KEY`, `WINDSURF_API_KEY`, `COPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`, `DMZBOT_CODEX_API_KEY`, `DMZBOT_COMPANY_API_KEY` e `DMZBOT_CHATGPT_TOKEN`. Toca a Tarefa 12.
6. **Devin como o Grok Build.** Também manda a chave pelo `authenticate` do ACP. A spec só nomeia o Grok Build; aqui ficou como “chave não coberta”, recusada do mesmo modo.
7. **O broker alcança loopback.** Ele liga no endereço gravado sem conferir. Com um modelo local ou um MCP em `127.0.0.1`, o processo do bot chega por ele a esse serviço do servidor, contra o bloqueio fixo da Q63. Toca a Tarefa 14.
8. **MCP remoto segue redirecionamento.** O POST do cliente direto usa o padrão do `fetch` (`server/mcp-http.ts:320`). Toca a Tarefa 14.
9. **Chaves de MCP por comando.** O `env` de um MCP por comando vai cru ao processo, dentro da caixa (`server/drivers/chat-mcp-tools.ts:212`, `server/drivers/codex-mcp-mount.ts:63`). A catraca da Q116, como escrita, o reprovaria. Os bearers do turno, como `DMZ_COMMS_TOKEN` e `DMZ_CONTROL_TOKEN`, também não são `dmz_t0_`.
10. **Runtime externo.** `externalRuntimeMayCall` (`server/index.ts:1628`) também permite `GET /api/internal/agents`, além do repasse e do `assignment-status`. Toca a Tarefa 9.
11. **Entradas sem rota.** `POST /api/internal/escalate` está na cerca (`server/host/outside-fence.ts:13`) sem rota que a trate. `GET /api/internal/box-probe` é só do autoteste da caixa. `POST computer-control` está na cerca e responde sempre 405. A catraca das rotas precisa tratá-las à parte.
12. **Rotas montadas por prefixo.** `x/`, `research/`, `meetings/`, `lent/mcp/`, `mcp-http/` e `threads/:id/close` não aparecem por inteiro num `git grep`. A catraca precisa tratá-las por padrão de caminho.

## Trilha C — Tarefa 15

- **Item fora:** o teste “a versão anterior lê `config.json` e o registro do bot com os campos novos” não foi escrito, por decisão do usuário ([#05-sem-compatibilidade](../../../docs/changes/decisions.md#05-sem-compatibilidade)): o projeto não tem instalação funcionando. `agentNetwork` e `networkAllow` continuam aditivos e opcionais.
- **Identidade nos gates:** como em [#contratos-da-tarefa-15-da-05](../../../docs/changes/decisions.md#contratos-da-tarefa-15-da-05). A caixa reconhece cada processo pelo token do broker no `Proxy-Authorization`, e o navegador pela sessão, via `who`. A ligação ao `server/index.ts` fica para as tarefas 16 e 17.
- **Correções do Code Review da Tarefa 15** ([#code-review-da-tarefa-15](../../../docs/changes/decisions.md#code-review-da-tarefa-15)), sobre `3968a03ec1`:
  1. `checkAgentConnection` protege `record` e `denied` com try/catch. Uma falha da fonte não derruba nem pendura a conexão, que segue o veredito já decidido. A falha vira uma linha de aviso no log do servidor só com a origem (registro de destinos ou aviso de recusa) e o código do erro, sem token, destino, bot nem pessoa, no máximo uma por minuto para cada origem.
  2. No modo servidor, o gate do navegador não oferece o `upstream` pelo computador de casa. Um site de `opensFromHome` passa pelo `admit`.
  3. As referências a "tasks 16 and 17" e "Task 17" nos comentários citam a ligação mínima da 05 e a 2026-12-14-28.
  - Os nits das linhas empacotadas e do teste de "as abertas terminam sozinhas" ficam de fora, por decisão do orquestrador.
  - Testes novos, vermelhos contra `3968a03ec1` e verdes depois: `policy.test.ts`, o gate da caixa (`egress-gate.test.ts`: CONNECT e HTTP simples), o gate do navegador (`gate.test.ts`) e `registry.test.ts` (Cloud em modo servidor).

## Tarefa 16 mínima

Ligação mínima da rede ([#ligacao-minima-da-rede-na-05](../../../docs/changes/decisions.md#ligacao-minima-da-rede-na-05)), depois do merge da trilha C (`f2d8e19c57`, sem conflito: o ledger juntou as duas seções sozinho).

- **O que liga:** novo `server/host/agent-network.ts` (`createAgentNetworkHost`), criado em `server/index.ts` só com `SERVER_MODE`; no modo local devolve `null` e não cria nada na pasta de dados. A fonte lê `agentNetworkOf(cfg)` (Livre sem `agentNetwork`) e `networkAllow` do bot a cada conexão nova, e grava em `openDestinationsLog` na pasta de dados (`agent-network-destinations/`), com `prune` na partida. `botBox.governNetwork(agentNetwork.box)` e `browserEgress.configure({ …, who, agentNetwork })`.
- **`personOf` (caixa):** `turnActorOf(threadId, geração ativa da conversa)`; sem turno ativo, `null`.
- **`who` (navegador):** o turno que segura `browser:<sessão>` (`TurnResources.holder`) dá o bot (capacidade interna daquele turno, senão `store.botByThread`) e a pessoa (`turnActorOf`). Uma sessão que nenhum turno segura agora fica com o bot do último turno e `person: null`; uma que nenhum turno segurou, ou um turno de bot desconhecido, não tem identidade (recusa).
- **Fora de `server/index.ts`:** o `configure` do navegador mora em `server/host/browser.ts`, então `BrowserHostDeps` ganhou `agentNetwork` (repassado ao `configure`), na mesma linha de `cloudBrowser` para o arquivo ficar em 1.000 linhas.
- **Testes vermelhos primeiro:** `server/host/agent-network.test.ts`, 7 falhas por asserção contra um esqueleto que não ligava nada (caixa e navegador de um bot em turno passam no Livre e são registrados com bot e pessoa; com lista, destino fora recusado nos dois e nada registrado; lista do bot restringe o Livre; política relida a cada conexão; sessão e processo entre turnos; `prune` na partida; modo local sem ligação). `server/host/browser.test.ts`: o `configure` recebe `who` e `agentNetwork` quando dados e nenhum dos dois sem eles, vermelho contra o `browser.ts` do HEAD.
- **Catraca de tamanho:** `server/index.ts` 14.876 linhas (limite 14.915); `server/host/browser.ts` 1.000.
- **Verificação:** `pnpm typecheck` e `pnpm lint` verdes; 24 arquivos de teste (os comuns às trilhas, as catracas, `agent-network`, `host/browser` e `identity/server-mode.e2e`, que sobe o servidor real no modo servidor), 892 passam e 27 pulados (só Linux), com `--maxWorkers=2`.
- **Limites:** no Windows, a caixa e o Chrome reais não rodam; o gate da caixa entra no teste pelo pipe nomeado e o do navegador pela mesma decisão que o `admit` do `BrowserEgress` pede. A caixa não é ligada na partida do modo servidor nesta entrega (14-28), então `governNetwork` vale onde a caixa já sobe. Ficam para a 2026-12-14-28 as rotas, o `denied` para a Auditoria e `networkAllow` no fio.

## Desvios aceitos

Aceitos pelo orquestrador na revisão de `f2d8e19c57` e `2649763d4e`, ou pelo usuário quando citado.

1. **`server/host/browser.ts` na ligação mínima:** o `browserEgress.configure` mora nele, e chamá-lo de novo em `server/index.ts` apagaria `host`, `config` e `device`; `BrowserHostDeps` ganhou `agentNetwork`, na mesma linha de `cloudBrowser`, para o arquivo ficar em 1.000 linhas.
2. **Arquivos novos:** `server/host/agent-network.ts` e o teste dele, fora da lista da tarefa.
3. **Pasta do registro de destinos:** `agent-network-destinations/` na pasta de dados; a spec só diz “na pasta de dados”.
4. **Limites da verificação no Windows:** a caixa e o Chrome reais não rodam; o navegador é testado pela mesma decisão que o `admit` do `BrowserEgress` pede, e a caixa só ganha a política onde já sobe (a ligação na partida do modo servidor é da 2026-12-14-28).
5. **`lastBot` sem limpeza:** o mapa sessão → bot não é limpo; as sessões são limitadas (bots × audiências e perfis).
6. **[Q330](../../../docs/changes/decisions.md#q330-e-q331):** a credencial do motor fica presa à pessoa que pediu o turno, e o processo do motor reinicia quando a próxima mensagem vem de outra pessoa (efeito de `03f9a63db7`), aceito pelo usuário.
7. **[Job `bot-box`](../../../docs/changes/decisions.md#job-bot-box-da-05), `tool-caches.linux.test.ts`:** o job novo da 05 (`30a9d12382`) rodou pela primeira vez com caixa real esta suíte do OpenMausBot, que nunca tinha rodado no CI. Ela falhou porque o plano monta `workspaces/<bot>` e o teste não criava a pasta. O `beforeAll` passa a criá-la (só teste).
8. **[Job `bot-box`](../../../docs/changes/decisions.md#job-bot-box-da-05), `self-check`:** a mutação `share-net` existe para provar que `host-loopback-unreachable` e `no-direct-internet` reprovam uma caixa com rede compartilhada, mas `box-probe.ts` só rodava as duas checagens quando `isolatedNet` era verdadeiro, e `self-check.ts` o desligava justamente com `share-net`. Agora as duas checagens rodam sempre, o campo `isolatedNet` sai de `ProbeSpec`, a expectativa do teste fica como estava e sai o comentário que a contradizia. Teste vermelho: o próprio `self-check.linux.test.ts`, que o CI mostrou vermelho na execução [49442733390](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49442733390) (`share-net should fail host-loopback-unreachable`). Só o Linux com bubblewrap o roda: o resultado vem do CI.
9. **[Q349](../../../docs/changes/decisions.md#q349-e-q350), opção A, `self-check` com `share-net`:** com as checagens de rede isolada sempre ligadas, o CI (execução [49447013466](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49447013466), em `89fb9c5e8b`) mostrou que a rede do host reprova também `harness-other-refused`, `egress-loopback-refused`, `egress-metadata-refused` e `egress-private-refused`. Sem a rede da caixa, as pontes de loopback dela não existem: a porta do harness é a do servidor de teste, e na do gate de saída não há nada. A expectativa de `share-net` passa a listar as seis, com um comentário que diz por quê. Só teste.
