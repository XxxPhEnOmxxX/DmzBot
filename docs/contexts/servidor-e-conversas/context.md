# Servidor e conversas

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `servidor-e-conversas` |
| Estado | complete |
| Revisão | 2026-12-13 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

É dono do estado das conversas: bots, salas, threads, turnos e mensagens, e das rotinas que disparam turnos. Serve a API HTTP, mantém a persistência e entrega ao vivo os eventos de runtime a quem escuta (WebSocket, SSE e consumidores internos). `server/index.ts` é a única raiz de composição: monta os módulos, registra rotas e inscreve os consumidores do barramento. Também possui os contratos de fio com os clientes em `shared/`.

Fica fora: como cada provedor executa um turno, o código do barramento que junta os eventos dos drivers (`server/harness/`), ferramentas, MCP, browser e skills ([Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI ([Interface e desktop](../interface-e-desktop/context.md)); integrações externas e Cloud ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)); licença, limites de uso, atualização e diagnóstico ([Distribuição e operação](../distribuicao-e-operacao/context.md)).

Arquivos soltos na raiz de `server/` sem grupo de prefixo pertencem a esta área, salvo quando outro charter os cita, como os de [Identidade e acesso](../identidade-e-acesso/context.md). Uma pasta listada vence um prefixo que também casaria com ela: `server/bot-box/` e `server/bot-link/` não fazem parte de `server/bot-*`, nem `server/data/` de `server/data-*`. Os principais: `server/index.ts`, `server/store.ts`, `server/sse-fanout.ts`, `server/coordinator.ts`, `server/runtime-coordinator.ts`, `server/admission.ts`, `server/steer-queue.ts`, `server/channel-queue.ts`, `server/send-idempotency.ts`, `server/atomic.ts`, `server/main-thread.ts`, `server/routines.ts`.

## Linguagem e invariantes

- **Bot** (`BotRecord`): participante com threads, memória e configuração próprias (`server/store.ts`).
- **Sala (group)** (`GroupRecord`): conversa em que vários bots respondem, com membros e responder padrão.
- **Thread (task)** (`TaskRecord`): uma conversa de um bot; a projeção para o fio tem de coincidir com o registro (`server/store.ts`).
- **Turno:** uma rodada de trabalho de um bot; começa em `turn.started` e termina em `turn.completed`, `cap.exhausted` ou `session.exited`.
- **Mensagem:** linha de transcript em `messages.db` (`server/message-db.ts`).
- **Thread principal:** onde o bot abre e onde rotinas e resumos reportam (`server/main-thread.ts`).
- **Admissão:** decide se e quando um turno entra (`server/admission.ts`). **Fila de steer e de canal:** envios feitos durante um turno esperam fora do transcript (`server/steer-queue.ts`, `server/channel-queue.ts`).
- **Atribuição (assignment):** registro único de cada repasse de trabalho entre bots, com origem imutável e ciclo de vida próprio (`server/runtime/types.ts`).
- **Rotina:** tarefa recorrente de um bot que roda como turno (`server/routines.ts`). **Rajada (burst):** vários filhos de um turno viram um resultado só (`server/burst/`).

Invariantes:

- `server/admission.ts` é puro: sem IO, sem leitura de store e sem chamada a driver.
- `server/runtime/store.ts` recusa linha de outro build em vez de ler pela metade. `server/message-db.ts` não valida na leitura: confia no JSON que ele mesmo gravou.
- O que a versão N grava, a versão N-1 lê (`server/data-format.ts`; [CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Changing how data is stored).
- Testes e benchmarks recusam o diretório de dados real (`server/data-dir.ts`).
- Nenhum módulo importa `server/index.ts`; rotas novas entram como módulo em `server/routes/`, e a ordem dos `bus.subscribe` continua em `server/index.ts` ([server/host/README.md](../../../server/host/README.md), [server/routes/README.md](../../../server/routes/README.md)).
- Imports só de tipo usam `import type`, porque o servidor roda com type stripping.

## Dados e segurança

Possuídos, em `~/.dmzbot` ou `DMZ_DATA_DIR` (`server/data-dir.ts`):

- `messages.db` (SQLite): threads, mensagens, estado de thread, notificações, recibos de comando, lápides e arquivos de memória (`server/message-db.ts` e `server/message-db-*`).
- `bots.json` e `groups.json` (`server/registry-store.ts`); `routines.json` (`server/routines.ts`).
- `~/.dmzbot/events/`, um log NDJSON por thread, escrito pelo barramento (`server/harness/bus.ts`).
- `~/.dmzbot/attachments/` (`server/attachments.ts`), `~/.dmzbot/themes/` (`server/themes/`) e `data-format.json`.
- `config.json` (`server/config.ts`); as entradas `instances` e `mcpServers` têm formato definido por [Provedores e ferramentas](../provedores-e-ferramentas/context.md).

Consumidos: eventos dos drivers, estado de Cloud e conectores, e o ledger de uso (`server/usage-ledger.ts`). Credenciais em `config.json` são só de escrita e nunca saem em evento, log ou resposta HTTP.

Origens remotas: o build não tem destino para o check-in diário (`ANALYTICS_TARGET = null` em `server/analytics-target.ts`), origem da flag de thread-rows (`THREAD_ROWS_FLAG_URL = null`, valendo só a cópia empacotada) nem biblioteca de times (`TEAM_LIBRARY_SOURCE = null`: catálogo vazio, time não encontrado e nenhum papel para o Chief). Importar um time por link do GitHub continua.

## Contratos e relações

- **HTTP:** `server/routes/` tem os módulos de rota. A maioria é montada por `ROUTES.push(...)` em `server/index.ts`; `server/routes/table.ts` lista só os poucos que não precisam de dependências. `server/index.ts` aplica o portão de autenticação de [Identidade e acesso](../identidade-e-acesso/context.md) (`server/request-auth.ts`) antes de percorrer a tabela. No modo servidor, a rota nova também precisa de uma linha em `server/identity/route-permissions.ts`; o portão dá o mínimo, e a checagem do recurso (bot, conversa, campo alterado) continua aqui, perguntando `may(auth, permissão)`.
- **Feed ao vivo:** `server/routes/event-feed.ts` (WebSocket em `/api/events`), `server/sse-fanout.ts`, `server/host/event-stream-cursor.ts`, `server/host/sse-replay.ts`, `server/host/stream-authority.ts`.
- **O que cada stream recebe** no modo servidor: o quadro de uma área (avisos de gasto em `usage.manage`, catálogo de apps em `connectors.manage`, chamadas ao vivo em `providers.manage`, o resto em `server.manage`) só chega a quem tem a permissão; a configuração vai com as seções das áreas da pessoa; o bot vai inteiro para `bots.manage`; o restante vai na forma de membro para quem não tem o escopo `admin`. Editar um perfil fecha os streams de quem está nele, e a reconexão volta com `resumed: false`.
- **Contratos de fio** em `shared/`: `shared/wire.ts`, que reexporta os frames de `packages/phone-protocol/src/wire.ts`, mais `shared/notification.ts`, `shared/thread-link.ts` e os tipos `shared/room-*`, `shared/routine*`, `shared/bot-*` e `shared/team-*`.
- **Eventos de runtime:** a união `RuntimeEvent` em `packages/phone-protocol/src/runtime-events.ts` tem 27 variantes: 26 definidas ali e `turn.progress`, que vem de `packages/phone-protocol/src/turn-progress.ts` e vai só ao vivo, nunca ao log. `shared/runtime-events.ts` reexporta tudo. O pacote fica em [Integrações e serviços auxiliares](../integracoes-e-servicos/context.md), mas o significado dos eventos é desta área. O código do barramento é de [Provedores e ferramentas](../provedores-e-ferramentas/context.md); o log que ele grava e a ordem dos consumidores são daqui.
- **Produz:** `turn.wait_started`, `turn.wait_ended` e `context.summarizing` são publicados pelo próprio servidor; os demais vêm dos drivers.
- **Consome:** há 22 inscrições no barramento fora de testes. 17 estão em `server/index.ts`; as outras em `server/cloud-health.ts`, `server/host/first-hour-host.ts`, `server/host/skill-usage-host.ts`, `server/perf/perf-host.ts` e `server/thread-notes.ts`. Reagem sobretudo a `turn.started`, `turn.completed`, `request.opened`, `request.resolved`, `item.completed`, `thread.token-usage.updated` e `session.exited`.

## Operação e implementação

Pontos de entrada:

- `server/index.ts` (14.887 linhas).
- `server/routes/table.ts`.
- `server/runtime/index.ts`, que concentra as atribuições entre bots.

Código por grupo:

- **Pastas:** `server/host/` (módulos extraídos de `index.ts`), `server/routes/`, `server/runtime/`, `server/board/`, `server/burst/`, `server/app-settings/`, `server/thread-rows/`, `server/themes/`, `server/local-apps/` e `server/git/`.
- **Conversa:** `server/thread-*`, `server/turn-*`, `server/message-*`, `server/room-*`, `server/group-*`, `server/chat-*`, `server/process-*` e `server/wait-*`.
- **Participantes e memória:** `server/bot-*`, `server/registry-*`, `server/team-*`, `server/department-*`, `server/person-*`, `server/peer-*`, `server/own-*`, `server/profile-*`, `server/memory-*` e `server/recall-*`.
- **Automação e configuração:** `server/routine-*`, `server/automation-*`, `server/app-*` (apps e gatilhos de sala), `server/attachment-*`, `server/setup-*`, `server/config-*`, `server/data-*` e `server/default-*`.

Testes: colocados ao lado do código, muitos `*.e2e.test.ts`. Fakes ficam em `server/testing/` e `server/runtime/testing/`. A regra é esperar pelo evento, nunca por sleep. Mudanças no servidor ou nas conversas são verificadas numa [fixture isolada](../../verification/README.md).

Dívida conhecida:

- **`server/index.ts`:** a decomposição em `server/host/` e `server/routes/` está em andamento. As catracas de tamanho e de rotas impedem que ele cresça.
- **Arquivos acima de 1.000 linhas:**

  | Arquivo | Linhas |
  | --- | --- |
  | `server/store.ts` | 2.240 |
  | `server/routines.ts` | 1.528 |
  | `server/routine-requests.ts` | 1.445 |
  | `server/config.ts` | 1.191 |

- **Divisão do prefixo `server/team-*`:** biblioteca, manifesto, backup e Slack da equipe são integrações hospedadas aqui, embora o resto do prefixo trate de sala e presença.
- **Raiz de `server/`:** a maioria dos módulos é solta, e um agente encontra cada área pelo prefixo do nome.

## Trabalho vigente e índices

Mudança 2026-12-12-19: o bot guarda `avatarId`, separado da cor e da foto. `server/bot-look.ts` escolhe o menos usado quando ninguém define um, e `server/new-bot-default-avatar.ts` guarda o padrão de novos bots. Um perfil antigo, sem `avatarId`, recebe sempre o mesmo personagem, pela tabela de `shared/ipe-avatar.ts`. Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Nenhuma ADR, spec ou plano próprio deste contexto. Planos e specs herdados do upstream ficam em `docs/plans/` e `docs/specs/`.

<!-- unidades: server/ shared/ server/host/ server/routes/ server/runtime/ server/board/ server/burst/ server/app-settings/ server/thread-rows/ server/themes/ server/local-apps/ server/git/ server/thread-* server/turn-* server/message-* server/room-* server/group-* server/chat-* server/process-* server/wait-* server/bot-* server/registry-* server/team-* server/department-* server/person-* server/peer-* server/own-* server/profile-* server/memory-* server/recall-* server/routine-* server/automation-* server/app-* server/attachment-* server/setup-* server/config-* server/data-* server/default-* -->
