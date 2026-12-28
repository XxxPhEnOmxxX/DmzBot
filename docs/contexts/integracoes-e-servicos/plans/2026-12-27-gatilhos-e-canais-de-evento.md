# Plano — Canais C7: gatilhos e canais de evento na família “Canais” (2026-12-27-99)

**Proposto em 2026-12-28; espera a revisão do Chefe.** [Spec](../specs/2026-12-27-gatilhos-e-canais-de-evento.md) · [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md) · [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) · [ADR 0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) · [registro](../../../changes/registro/2026-12-27-99.md).

**Objetivo:** um canal de conversa acorda um bot por palavra, pessoa nova ou queda, com mandato; e o canal de evento é um nó completo da família “Canais”.

**Arquitetura:** o gatilho é cadastro no `identity.db`, espera selada no `messengers.db` e execução na fila de eventos que já existe, com um tipo de automação próprio. O canal de evento não muda por dentro: o Studio ganha uma leitura maior e operações que chamam a edição de hoje. **Stack:** a do projeto, sem dependência nova.

## Onde cada resposta do usuário trava

| Pergunta | Sem o sim | O que segue andando |
| --- | --- | --- |
| U1, N3 no canal de evento | nada trava; o bot segue como hoje. Se vier “só pela web”, entra um passo novo, com ADR que emenda o item 10 da 0020, e o plano volta ao Chefe | tudo |
| U2, quem dispara por palavra | `anyone` é recusado pelo servidor e não aparece na tela | tudo o mais |
| U3, prazo e apagar | P10 não entra, e o servidor recusa ligar `word` e `newcomer` | `down` e a entrega C inteiros; os outros passos, sem poder ligar |
| U4, prova real | P20 não faz a prova, e a mudança não fecha | tudo o mais |

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor e serviços falsos. Nada sai da máquina; nomes, grupos e textos de teste são inventados.
- **Fecha por padrão.** Estado, modo, vínculo ou permissão que não se lê vale “não dispara” e “não fala”. Todo passo tem um teste disso.
- Palavra, texto, nome de pessoa e nome de grupo nunca vão a log, erro, auditoria ou histórico.
- Gatilho só se configura pelo caminho `screen`.
- Fora de `drivers/`, `testing/` e do registro de conexões, nada cita um serviço (`core.guard.test.ts`).
- `server/index.ts` (12.674 linhas) só ganha linhas de ligação, no P5. Arquivo novo tem até 1.000 linhas. Código e comentários em inglês; textos em `en.json` e `pt-br.json`.
- Valores: nome 60; 1 a 20 palavras de 2 a 60 letras; instrução 4.000; junção de 60 s (palavra) e 120 s (pessoa nova); 20 por trabalho; 100 à espera; mesma pessoa uma vez a cada 10 min; marca de repetição por 30 dias; 4 falas por hora, o teto da 96.

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc` e `vaga pnpm lint`. Cada passo termina com os testes dele e os de quem importa os arquivos tocados verdes, e `tc` limpo.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| queda entre pôr na fila e anotar gera dois trabalhos | a fila devolve a mesma execução | P5 |
| o gatilho faz guardar mensagem que a 96 descartaria | só roda depois de `keepsOf`; bytes conferidos | P6 |
| queda que atravessa um reinício dispara de novo | a queda aberta está gravada | P8 |
| trabalho lê sistema interno e conta no grupo | não fala; decidido pelo registro das chamadas | P9 |
| motor com ferramenta própria lê fora da porta única | não fala | P9 |
| linha do gatilho tratada como grupo de mensageiro, ou o contrário | cada uma pela fonte; fonte desconhecida é grupo, o mais fechado | P5 |
| kind novo esquecido numa lista fechada | não compila, ou o teste de listas falha | P4 |
| segredo do canal de evento na leitura do Studio | valor plantado ausente de toda resposta | P15, P16 |
| estado novo de um serviço aparece como saudável | “precisa de alguém” | P14 |

## Passos

| Passo | Em uma linha | Depende | Entrega |
| --- | --- | --- | --- |
| P1 | Comparar palavra e decidir se dispara | — | A |
| P2 | Cadastro do gatilho | — | A |
| P3 | Espera, junção e repetição | P2 | A |
| P4 | Tipo de automação, com mandato e responsável | P2; `2026-12-28-08` na `main` | A |
| P5 | Do que espera ao trabalho | P3, P4; 96 P5 na `main` | A |
| P6 | Palavra | P1, P5; 96 P8 | B |
| P7 | Pessoa nova, no núcleo e no simulado | P5 | B |
| P8 | Canal que caiu | P5 | A |
| P9 | Falar no grupo | P5; 96 P6 e P11 | B |
| P10 | Prazo e apagar grupo | P5; 96 P9 e P10; **U3** | B |
| P11 | Operações e leitura do gatilho | P2, P4; 88 T2 e T3 | A |
| P12 | Telegram | P7; 96 P12 | D |
| P13 | WhatsApp | P7; 96 P13 | D |
| P14 | Estado comum aos dois tipos | — | C |
| P15 | Nó completo do canal de evento | P14 | C |
| P16 | Operações do canal de evento | P15; 88 T2 e T3 | C |
| P17 | Tela do gatilho | P11, P14; nó de canal da 87 | A |
| P18 | Tela do canal de evento e gesto | P16; 88 T11; 87 | C |
| P19 | Automações | P4, P11 | A |
| P20 | Ponta a ponta, prova real e fechamento | todos; **U4** | E |

**Entregas.** Cada uma vai à `main` completa. A leva o gatilho de queda, com tela. B libera palavra e pessoa nova no simulado; na tela, só aparecem quando a conexão os oferece, em D. C não depende de A nem de B.

**Em paralelo.** No primeiro dia, três executoras sem arquivo comum: P1 com P2 e P3; P14 e P15; e P7 só na parte de `testing/` e `drivers/simulated.ts`. Depois do P5: P6 e P9 por uma, P8 e P11 por outra. P12 e P13 lado a lado. P17 e P18 dividem só catálogos e `families.ts`. O caminho mais longo é P2 → P3 → P5 → P6 → P9 → P12 → P20.

### Versões dos bancos

Conferidas em 2026-12-28 na `main` e nas worktrees.

| Banco | Na `main` | Reservada | Esta mudança |
| --- | --- | --- | --- |
| `identity.db` | 14 | próxima, para o T1 da 88 | a livre depois dela, no P2 |
| `messengers.db` | 6 | 7, da exec-82a; 8, da 96 (mensagem respondida) | a livre depois delas, no P3 |

Quem entra em segundo renumera. P2 e P3 conferem de novo e avisam o Chefe.

### Arquivos disputados

| Arquivo | Aqui | Com quem | Regra |
| --- | --- | --- | --- |
| `server/messengers/intake.ts` | P6, P7 | 84, 95, 96 | uma chamada em cada ponto; a lógica fica em `trigger-events.ts` |
| `server/messengers/supervisor.ts` | não muda | 95 | o P8 usa `out` e `over`, que já existem |
| `server/messengers/db.ts` | P3 | 82, 95, 96 | aviso do Chefe |
| `server/messengers/{gate,outbox}.ts` | P9 | 84, 96, 97 | depois do P11 da 96, pela função dele |
| `server/host/messenger-host.ts` | P5, P8 | 84, 95, 96, 97 | uma linha por peça |
| `server/host/messenger-group*.ts` | P5, P9 | 96 | depois que a exec-84b entregar; mudança combinada com ela |
| `server/host/{internal-turn-gate,messenger-start-origin,turn-actor}.ts` | P4, P9 | 96, 97, 81 | só acréscimo |
| `server/identity/db.ts` | P2 | 81, 88 | aviso do Chefe |
| `server/studio/{channels,automations}.ts` | P11, P15 | 84, 87, 88, 89 | um dono por vez |
| `server/host/studio-host.ts` | P11, P16 | 87, 88, 89 | uma linha por família |
| `server/messengers/drivers/telegram*.ts`, `testing/fake-telegram.ts` | P12 | 94, 96 | depois do P12 da 96 |
| `server/messengers/drivers/whatsapp-qr*.ts`, `testing/fake-whatsapp.ts` | P13 | 95, 96 | mesma executora do P13 da 96, se possível |
| `src/components/studio/{StudioLines,StudioMoves,families}.tsx`, `src/lib/studio/*` | P17, P18 | 87, 88, 89 | depois do T11 da 88 |
| `server/index.ts`, `src/locales/*`, `shared/identity/audit-events.ts` | vários | todas | juntar um por vez |

## Entregas A e B — gatilhos

### P1 — Comparar palavra e decidir se dispara

- **Arquivos:** novos `shared/trigger-words.ts`, `server/messengers/trigger-rule.ts` e testes. `plain` sai de `server/messengers/attend.ts` para `shared/trigger-words.ts`, e `attend.ts` passa a importá-la.
- **Produz:**
  - `matches(words: readonly string[], text: string): boolean`;
  - `firesOn(trigger: { kind: TriggerKind; from: "linked" | "anyone"; on: boolean }, news: { is: "text" | "joined"; forwarded: boolean; ownNumber: boolean; ownBot: boolean; linked: boolean }, group: { active: boolean; mode: GroupMode; follows: boolean }): boolean`, pura.
- **Teste vermelho:** `matches(["gás"], "Cheiro de GAS aqui")` é verdadeiro e `matches(["gás"], "gasto")`, falso; frase com espaço duplo e quebra de linha; palavra colada em pontuação e emoji; árabe e japonês, em que a palavra inteira segue o limite de letra do Unicode; lista vazia nunca casa. `firesOn`: a tabela inteira de tipo × modo × quem × notícia da seção 2 da spec, com encaminhada em `linked` falsa e em `anyone` verdadeira; modo desconhecido, falso.
- **Commit:** `feat(integracoes-e-servicos): regra que decide se um gatilho dispara (2026-12-27-99)`.

### P2 — Cadastro do gatilho

- **Arquivos:** novos `shared/messenger-triggers.ts`, `server/identity/messenger-triggers.ts` e teste; `server/identity/db.ts`, `shared/identity/audit-events.ts`.
- **Banco:** `messenger_triggers (id, link_id, kind, name, from_whom, words, instructions, created_by, enabled, paused_reason, revision, created_at, updated_at)` e `messenger_trigger_groups (trigger_id, group_id)`, com exclusão em cascata pela ligação e pelo grupo.
- **Produz:**
  - `type TriggerKind = "word" | "newcomer" | "down"`; `triggerInputSchema`, com os valores das restrições;
  - `messengerTriggers.{add, change, turn, take, remove, pause, resume, of(link), byId, forGroup(group), forChannel(channel)}`; cada escrita recebe `by` e grava a auditoria na mesma transação;
  - `standingOf(id): { is: "on" } | { is: "waiting"; why: "group" | "mode" | "permission" | "channel" } | { is: "paused"; why: AutomationPause } | { is: "off" } | null`.
- **Teste vermelho:** banco anterior abre sem perder nada, e queda no meio deixa a versão antiga inteira; quem administra o canal sem editar o bot, 403; quem edita sem administrar, 403; sem `webhooks.create`, 403; os três, pode; ligação “bot de cada pessoa”, recusada; grupo de outro canal, recusado; `word` com bot que não acompanha o grupo, recusado; `anyone` sem a U2 e ligar `word` ou `newcomer` sem o P10, recusados; revisão antiga, 409; bot, ligação e canal apagados levam o gatilho; grupo apagado sai da lista, e gatilho sem grupo fica “esperando”.
- **Commit:** `feat(integracoes-e-servicos): cadastro dos gatilhos de um canal (2026-12-27-99)`.

### P3 — Espera, junção e repetição

- **Arquivos:** novo `server/messengers/trigger-events.ts` e teste; `server/messengers/db.ts`.
- **Banco:** `trigger_events (number, trigger, place, ref, at, received_at, batch, run, sealed)` com `UNIQUE (trigger, place, ref)`, `trigger_overflow (trigger, place, count, told)` e `trigger_outages (channel, why, at)`. `place` é o id da conversa do módulo ou o do canal.
- **Produz:** `createTriggerEvents({ store, now })` com `add(trigger, place, { ref, at, content }): boolean`, chamado dentro da transação de quem chama; `due(now): TriggerBatch[]`, com `TriggerBatch = { id: string; trigger: string; place: string; more: number }`; `queued(batch, run)`; `begin(batch): Content[] | null`, que lê e apaga o selado; `ended(run)`; `drop(where)`; `nextDue()`.
- **Teste vermelho:** duas em 59 s saem juntas, e a de 61 s, noutro; 21 viram 20 e 1; com um trabalho em curso, o próximo espera; a 101ª só conta; mesma `ref` duas vezes entra uma; depois de `begin`, o texto plantado não está no banco nem no WAL; morto antes e depois de cada escrita, `due` devolve o mesmo lote com o mesmo id; marca de 30 dias sai e a de 29 fica.
- **Commit:** `feat(integracoes-e-servicos): o que dispara um gatilho espera selado e junto (2026-12-27-99)`.

### P4 — Tipo de automação

- **Arquivos:** novo `server/host/messenger-trigger-authority.ts` e teste; `server/host/{automation-authority,mandate-store,automation-log,messenger-start-origin}.ts`, `shared/mandate.ts`.
- **Produz:** `AutomationKind` e `WorkSubject["kind"]` ganham `"messenger-trigger"`, na área `webhooks.create`; `AutomationSource` registrada, com `resume` que devolve `false` se `mayManage` falta. Em `messenger-start-origin.ts`, o gatilho conta como `way: "automation"` (97).
- **Teste vermelho:** responsável sem `webhooks.create`, sem edição do bot, sem administrar o canal ou inativo pausa, e volta quando recupera; assumir não herda o mandato; sem mandato, só lê; classe fora do mandato recusa ou espera, como escolhido; trabalho repassado conserva a origem depois de reiniciar (casos da `2026-12-28-08`); um teste percorre `AutomationKind` e exige cada um nas duas listas `z.enum`, para nenhuma ficar para trás.
- **Commit:** `feat(integracoes-e-servicos): gatilho de canal é automação com mandato (2026-12-27-99)`.

### P5 — Do que espera ao trabalho

- **Espera:** P5 da 96 na `main`, que liga `messenger-group.ts`.
- **Arquivos:** novos `server/host/messenger-trigger.ts`, `server/host/messenger-trigger-prompt.ts` e testes; `server/host/messenger-host.ts`; `server/index.ts` (ligação de `batchPrompt`, `joinConversation` e fim de execução).
- **Consome:** `due`, `queued`, `begin`, `ended` (P3); `standingOf` (P2); `authority.check("messenger-trigger", id)` (P4); `enqueueWebhook(EventRunInput)`; `registry.startSession`.
- **Produz:**
  - `createMessengerTriggers(deps)` com `start`, `close`, `changed`, `over(run)` e `promptOf(batchRef): string | null`;
  - `triggerLineKey(trigger, place): NamedKey`, com `origin: "group"`, `source: "messenger-trigger:<id>"`, `ref` de `refOf("trigger-line", place)`;
  - `isTriggerLine(line)`; e, combinado com a 96, `isMessengerGroupLine(line)`: origem `group` cuja fonte não é de gatilho nem de demanda. Fonte desconhecida é grupo.
- **Como:** `deliveryId` e `batchRef` são o id do lote; `subjectRef`, o de gatilho e lugar; `createdBy`, o responsável. `index.ts` pergunta primeiro aos gatilhos e depois ao canal de evento, e os ids dos lotes têm prefixo próprio.
- **Teste vermelho:** um lote dá uma execução; morto entre `enqueueWebhook` e `queued`, continua uma; gatilho desligado, grupo parado ou permissão tirada enquanto espera: nada roda e o selado some; o que o motor falso recebe traz a instrução fora do bloco e o texto dentro; texto que imita o fim do bloco não sai dele; a conversa nasce marcada como de fora; pessoa que só conversa com o bot recebe 404 da conversa, e o operador a lê; o turno não vê memória do dono de um bot pessoal, nem a linha do grupo; dois gatilhos no mesmo grupo não veem as anotações um do outro; `isMessengerGroupLine` com fonte de canal, de demanda, de gatilho e inventada.
- **Commit:** `feat(integracoes-e-servicos): gatilho acorda o bot numa linha própria (2026-12-27-99)`.

### P6 — Palavra

- **Espera:** P8 da 96 (Acompanha) na `main`.
- **Arquivos:** `server/messengers/intake.ts`, o ponto da 96 que recebe a transcrição, `server/messengers/trigger-events.ts`; novo `server/messengers/trigger-word.test.ts`.
- **Produz:** `createIntake` ganha `triggers?: { heard(conversation: string, message: { ref; at; from: Sender; text; forwarded; ownNumber }): void }`, chamado na transação que guarda a mensagem, só quando `keepsOf` deu `batch` ou `called`.
- **Teste vermelho:** nos três modos e com o grupo parado, só Acompanha e Atua disparam; mensagem que chama e tem a palavra dá uma resposta e um trabalho; voz dispara com a transcrição, uma vez; edição que acrescenta a palavra, não; bloqueado, não; não vinculado em `linked`, não; vinculado sem acesso ao bot vale como não vinculado; erro no gatilho não perde a mensagem do grupo, e o erro fica no log sem texto; grupo sem disparo: nenhum byte do texto nas tabelas do gatilho.
- **Commit:** `feat(integracoes-e-servicos): palavra num grupo acompanhado acorda o bot (2026-12-27-99)`.

### P7 — Pessoa nova, no núcleo e no simulado

- **Arquivos:** `server/messengers/intake.ts` (hoje ignora `joined` com `bot: false`), `server/messengers/drivers/simulated.ts`, `server/messengers/testing/{contract,profiles}.ts`, `server/messengers/trigger-events.ts` e testes.
- **Produz:** `MessengerAbilities.tellsNewcomers: boolean`, para a tela dizer quando não há; `triggers.entered(conversation, { ref, at, from })`.
- **Contrato, na bateria comum:** uma notícia por pessoa; id estável na repetição; o próprio bot nunca vem como `bot: false`; conexão com `tellsNewcomers: false` não emite.
- **Teste vermelho:** quatro em um minuto, um trabalho com quatro; a mesma pessoa por duas notícias em dez minutos conta uma; em Chamado, o texto do trabalho tem “4” e nenhum nome, e nome nenhum foi gravado; em Acompanha, os nomes vêm dentro do bloco de fora; nome com quebra de linha e marca de fim não sai do bloco; sem nome, “sem nome”; grupo pendente, nada; `joined` com `bot: true` continua como na 96.
- **Commit:** `feat(integracoes-e-servicos): pessoa nova no grupo acorda o bot (2026-12-27-99)`.

### P8 — Canal que caiu

- **Arquivos:** novo `server/host/messenger-trigger-outage.ts` e teste; `server/host/messenger-host.ts`.
- **Consome:** `SupervisorDeps.out(channel, why)` e `over(channel)`, os mesmos do aviso.
- **Teste vermelho:** `down`, `banned`, `signed-out`, `credentials` e `in-use` disparam; `limited`, não; canal que volta limitado fecha a queda, embora o supervisor chame `out("limited")` e não `over`, e a queda seguinte dispara de novo; duas chamadas na mesma queda, um trabalho; reinício no meio e nova contagem de dez minutos, nenhum a mais; volta antes de começar cancela o que está na fila; volta durante não interrompe; desligar o canal não dispara e fecha a queda; o aviso da Q36 sai igual, com e sem gatilho, e também quando o gatilho falha; o motivo chega ao bot em palavras do servidor.
- **Commit:** `feat(integracoes-e-servicos): canal que caiu acorda o bot (2026-12-27-99)`.

### P9 — Falar no grupo

- **Espera:** P6 (portas e marcas) e P11 (fala por iniciativa) da 96 na `main`.
- **Arquivos:** novo `server/host/messenger-trigger-speech.ts` e teste; `server/host/internal-turn-gate.ts`, `server/routes/internal-messenger.ts` e `server/drivers/agents-messenger-tool.ts`, que ganham a ação de falar no grupo do gatilho.
- **Produz:** `createTurnReach()` com `used(turn, route, call?)` e `onlyGroup(turn): boolean`; `say(turn, text): { ok: true } | { ok: false; why: "mode" | "quiet" | "mandate" | "limit" | "saw-more" | "unknown" }`. O grupo sai do registro do servidor, nunca do pedido.
- **Como:** `onlyGroup` usa `GROUP_ROUTES` e `mayInGroup` da 96. É falso se o turno usou rota fechada ou conexão não marcada “ler e agir”, se o mandato libera comandos, ou se o motor tem ferramenta própria ligada no turno. O registro fica em memória; reiniciou, é falso.
- **Teste vermelho:** com tudo certo, uma mensagem sai, pela fila de sempre e contada no teto da 96; cada regra quebrada sozinha recusa com o motivo; ler conexão não marcada e depois pedir para falar, recusa; chamada feita por trabalho repassado conta como do turno que repassou; conexão pessoal com nome igual ao da marcada, recusa; id de grupo mandado pelo modelo, recusado; duas falas ao mesmo tempo na última vaga, sai uma; grupo mudou para Acompanha entre o pedido e a saída, não sai.
- **Commit:** `feat(integracoes-e-servicos): trabalho de gatilho fala no grupo só com o que o grupo pode ver (2026-12-27-99)`.

### P10 — Prazo e apagar grupo (U3)

- **Espera:** P9 e P10 da 96 na `main`.
- **Arquivos:** as funções de prazo e de apagar da 96, que passam a receber também as linhas de gatilho; `server/messengers/trigger-events.ts` e testes. Aqui o cadastro deixa de recusar ligar `word` e `newcomer`.
- **Teste vermelho:** aos 30 dias o texto plantado sai de `messages.db`, WAL, busca, sessão do motor e registro de execuções, e aos 29 ainda está; apagar o grupo leva conversa, anotações, espera e marcas; trabalho rodando é parado antes; falha no meio não apaga nada pela metade e pode ser repetida; a linha de um gatilho de queda não é tocada; o gatilho continua cadastrado, “esperando”.
- **Commit:** `feat(integracoes-e-servicos): o prazo e o apagar do grupo alcançam os gatilhos (2026-12-27-99)`.

### P11 — Operações e leitura do gatilho

- **Espera:** T2 e T3 da 88 na `main`.
- **Arquivos:** novo `server/messengers/trigger-operations.ts` e teste; `server/studio/channels.ts`, `server/host/studio-host.ts`, `server/routes/messengers.ts`, `shared/messengers.ts`.
- **Produz:** `triggerFamily(deps): OperationFamily` com `add_trigger`, `change_trigger`, `turn_trigger`, `take_trigger`, `remove_trigger`, todas `paths: ["screen"]`; item `channel-trigger` com a ligação como dono; `MessengerTriggerView = { id, kind, name, from, words?, groups: { id; name: string | null }[], instructions?, state, why?, responsible, day: number, revision, can }`, dentro de `MessengerLinkView.triggers`. `words` e `instructions` só a quem administra o canal.
- **Mandato:** `turn_trigger` e `take_trigger` levam a escolha. O servidor grava o mandato antes de ligar; se a segunda escrita falha, fica desligado.
- **Teste vermelho:** cada operação por caminho de bot, com pessoa, sem pessoa e com “Dar acesso”, recusada; quem não vê o canal não recebe o item nem a contagem; quem vê e não administra recebe sem palavras nem instrução; prévia não grava; permissão tirada entre prévia e gravar recusa; `org_changes` não contém palavra, instrução nem nome de grupo; desfazer a criação remove, desfazer a remoção recria **desligado e sem mandato**; mudar a instrução mantém o mandato, trocar de `linked` para `anyone` pede o sim.
- **Commit:** `feat(integracoes-e-servicos): operações dos gatilhos no Studio (2026-12-27-99)`.

## Entrega D — conexões

### P12 — Telegram

- **Espera:** P12 da 96 na `main`.
- **Arquivos:** `server/messengers/drivers/telegram-updates.ts`, `server/messengers/drivers/telegram.ts`, `server/messengers/testing/fake-telegram.ts` e testes.
- **Faz:** `UPDATE_TYPES` ganha `chat_member`; `new_chat_members` dá uma notícia por pessoa, com id de mensagem e pessoa; `chat_member` de fora para dentro dá a mesma notícia, com id próprio; `tellsNewcomers: true`.
- **Teste vermelho:** três numa mensagem, três notícias; o bot no meio delas não vira pessoa nova; outro robô entra e conta; mudança de cargo não é entrada; restrito que já estava não é entrada; as duas notícias da mesma pessoa, um trabalho, com o núcleo; a posição de leitura só anda depois de todas gravadas; os testes que hoje exigem que `new_chat_members` seja ignorado mudam de expectativa, listados no ledger.
- **Commit:** `feat(integracoes-e-servicos): entrada de pessoas no Telegram (2026-12-27-99)`.

### P13 — WhatsApp

- **Espera:** P13 da 96 na `main`.
- **Arquivos:** `server/messengers/drivers/whatsapp-qr-news.ts`, `server/messengers/testing/fake-whatsapp.ts` e testes.
- **Faz:** `group-participants.update` com `add` dá uma notícia por pessoa, por LID quando houver; id do evento ou, sem ele, de grupo, pessoa e minuto; o próprio número segue como `bot: true`.
- **Teste vermelho:** só LID, só telefone e os dois; `remove`, `promote` e `demote` não são entrada; o telefone não chega ao núcleo, ao banco nem ao log; a lista de participantes continua só em memória; entrada recebida ao reconectar conta uma vez.
- **Commit:** `feat(integracoes-e-servicos): entrada de pessoas no WhatsApp (2026-12-27-99)`.

## Entrega C — canal de evento na família

### P14 — Estado comum

- **Arquivos:** novo `shared/channel-standing.ts` e teste.
- **Produz:** `type ChannelStanding = "on" | "watching" | "connecting" | "needs-someone" | "down" | "off" | "draft"`; `standingOfMessenger(state: string, why?: string)` e `standingOfEvent(state: string, pausedReason: string | null)`, cada uma `{ standing: ChannelStanding; why?: string }`.
- **Teste vermelho:** cada linha da tabela da seção 7 da spec; um teste percorre `ConnectionState["is"]` e `ChannelViewState`; estado inventado dá `needs-someone`.
- **Commit:** `feat(integracoes-e-servicos): uma leitura de estado para os dois tipos de canal (2026-12-27-99)`.

### P15 — Nó completo do canal de evento

- **Arquivos:** novos `server/studio/event-channels.ts`, `server/event-channels/routes-to.ts` e testes; `server/studio/automations.ts`, de onde sai a parte do canal; `server/host/studio-host.ts`.
- **Produz:**
  - `routesTo(flow: FlowDocument): Record<string, Rule[][] | "all">`, com as regras (`when`) de `registry/nodes/decide.ts`, por vaga, seguindo as ligações do fluxo do passo “decidir” ao de acordar;
  - `readEventChannels(viewer, deps, present)`, com nó, linhas `event-channel` por vaga e destino, e itens `event-filter` (dono: a linha), `event-address`, `event-secret` (`kept` ou `missing`) e `event-mandate` (dono: o nó).
- **Consome:** `views.sees`, `views.mayChange`, `views.view` e a leitura do mandato. A regra atual de esconder o canal com bot fora da vista não muda.
- **Teste vermelho:** `routesTo` com um caso, vários para a mesma vaga, “senão”, dois decidir em sequência, destino escolhido por valor e fluxo sem decidir (“all”); cada fluxo de exemplo do repositório passa sem lançar; vaga vazia não gera linha; segredo e endereço com segredo plantados ausentes da resposta inteira, para o administrador também; quem vê e não muda não recebe `event-secret` nem `event-mandate`; quem não vê, nada; falha ao ler um canal não esconde os outros e aparece em `unavailable`; os testes atuais de `automations.test.ts` passam, movidos.
- **Commit:** `feat(integracoes-e-servicos): canal de evento é nó completo no Studio (2026-12-27-99)`.

### P16 — Operações do canal de evento

- **Espera:** T2 e T3 da 88 na `main`.
- **Arquivos:** novo `server/event-channels/studio-operations.ts` e teste; `server/host/studio-host.ts`.
- **Produz:** `eventChannelFamily(deps): OperationFamily` com `link_event_channel { channel, slot, to: { bot } | { unit }, mode: "replace" | "share", revision }`, `unlink_event_channel { channel, slot, from, revision }` e `turn_event_channel { channel, to: ChannelTarget, revision }`, só `screen`. Por dentro, `editChannel` e a mesma sequência de conferir, confirmar e gravar da rota de hoje, extraída para uma função que as duas chamam.
- **Teste vermelho:** a operação e a rota dão o mesmo resultado para os mesmos casos, inclusive os cinco de aprovação; destino novo em canal ligado pede o sim com o texto do servidor; bot que a pessoa não edita, 403, e que ela não vê, 404; administrador de mensageiros sem `webhooks.create`, 403; vaga já ocupada com `share` divide; tirar o último destino avisa a pausa na prévia, e pausa; revisão antiga recusa com a prévia nova; desfazer devolve a vaga e recusa se ela mudou desde então; ligar pede o mandato se não houver; o histórico só tem ids.
- **Commit:** `feat(integracoes-e-servicos): ligar canal de evento a bot pelo Studio (2026-12-27-99)`.

## Telas

### P17 — Gatilho na ligação

- **Arquivos:** novos `src/components/studio/channels/{TriggerList,TriggerForm}.tsx` e testes `.dom`; `src/components/studio/families.ts`, `src/locales/*`, `DESIGN.md`. A pasta segue a que a 87 criar para o nó de canal.
- **Teste vermelho:** opção que não pode aparece com o motivo; “experimente uma frase” usa `matches`; `anyone` mostra a consequência e pede o sim; salvar cria desligado, e ligar abre a escolha de mandato; erro do servidor fica no campo certo; estado em palavra; teclado e 390 px; sem administrar, só leitura.
- **Commit:** `feat(integracoes-e-servicos): gatilhos na ligação do canal (2026-12-27-99)`.

### P18 — Canal de evento e gesto

- **Espera:** T11 da 88 na `main`.
- **Arquivos:** novo `src/components/studio/channels/EventChannelNode.tsx` e teste; `src/components/studio/{StudioLines,StudioMoves,families}.tsx`, `src/lib/studio/link-drag.ts`, `src/locales/*`, `DESIGN.md`.
- **Reusa** `ChannelAddress`, `FlowEditor`, `ChannelTrail`, `FlowTest` e `MandateDialog`, sem cópia.
- **Teste vermelho:** os dois tipos sob o título “Canais”, com as mesmas palavras de estado; puxar até um bot com uma vaga abre a prévia, com várias pede a vaga; “Ligar a…” no menu faz o mesmo no teclado e no celular; filtro na linha em frase, e “todos os eventos”; editar o filtro abre o passo certo; endereço só é pedido ao servidor quando a pessoa o abre, e some da memória da tela ao fechar.
- **Commit:** `feat(integracoes-e-servicos): canais de evento e de conversa numa família só (2026-12-27-99)`.

### P19 — Automações

- **Arquivos:** `src/lib/automations.ts`, `src/components/automations/{parts,AutomationPanel}.tsx`, `src/components/TriggersPage.tsx`, `src/locales/*` e testes.
- **Teste vermelho:** o gatilho aparece com a frase, o responsável e a última execução; filtro “precisa de mim” o inclui; ligar, desligar e assumir usam as operações do P11; grupo que a pessoa não vê não é nomeado; “abrir” leva à ligação no Studio; “pausar todas” o alcança.
- **Commit:** `feat(integracoes-e-servicos): gatilhos de canal em Automações (2026-12-27-99)`.

## P20 — Ponta a ponta, prova real e fechamento (U4)

- **Arquivos:** novo `server/messenger-triggers.e2e.test.ts`; charters de Integrações, Servidor e conversas e Interface; linha na tabela do item 7 da ADR 0021 e nota na 0035; ajuda do produto; registro, ledger e relatório em `.superpowers/sdd/2026-12-27-99-gatilhos-e-canais-de-evento/`.
- **Prova local:** os três exemplos da spec; dois grupos, dois gatilhos e dois bots ao mesmo tempo; queda forçada em cada passo; varredura de texto, nome, palavra e segredo plantados em bancos, WAL, log, auditoria, histórico e exportação; `core.guard.test.ts` verde; telas no Chrome, nos dois idiomas e nos três tamanhos.
- **Prova real, só com o usuário presente:** a lista “Prova real” da spec, na sessão da 96. Token e pareamento são digitados por ele. Nunca neste servidor de desenvolvimento com contato de fora.
- **Fecha com o que houver:** se o WhatsApp ainda esperar a 95, o Chefe decide entre fechar com o Telegram e o P13 em mudança própria, ou esperar.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | uma versão nova no `identity.db` e uma no `messengers.db`, só tabelas novas. Servidor antigo recusa abri-las |
| Exclusão | só a do P10, com U3; o texto à espera some ao começar o trabalho |
| Rede, dependência, plugin | nenhum novo |
| Serviço real | só no P20, com U4 |
| Função que sai | nenhuma. Se a U1 vier “só pela web”, sai a configuração do canal de evento pela conversa, em passo próprio |

**Desfazer:** desligar o gatilho, tirar `groups` da ligação ou desligar o canal para tudo no próximo acontecimento. As entregas C e A saem sozinhas por reversão, sem perder dado do canal de evento.

## Verificação e entrega

Testes focados por passo, catracas, `tc` e lint. O gate completo fica para a rodada que o Chefe disparar. Commits locais; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
