# Plano — canal de entrada plugável (2026-12-22-15)

[Spec](../specs/2026-12-22-canal-de-entrada.md) · [ADR 0020](../../../architecture/decisions/0020-canal-de-entrada.md) · [grilling](../../../../.superpowers/sdd/2026-12-22-15-canal-de-entrada/grilling.md) (Q501 a Q547)

**Objetivo:** eventos de qualquer sistema acordam o bot certo, na conversa do assunto, por um fluxo que é só dado. **Arquitetura:** o núcleo do canal mora em `server/event-channels/` (Integrações); a conversa e a execução, em `server/host/event-channel-*.ts` e na fila existente (Servidor e conversas). **Stack:** a oficial; nenhuma dependência nova.

**Restrições:**

- tipo de nó, operador, fonte ou opção só existe como entrada de registro (Q547); nenhum plugin de terceiros nem código no fluxo;
- `server/index.ts` não ganha linha: só composição, compensada por extração na mesma fatia;
- `server/routines.ts` tem 1.529 de 1.531 linhas e `server/webhooks.ts`, 1.000: o que entrar neles sai antes para módulo próprio;
- nenhum modelo real, sistema externo ou ambiente funcional nos testes; dados sintéticos;
- linhas conferidas em `482e8e4227`.

## Como as fatias viram mudanças

Cada fatia é uma mudança própria, com id, registro, branch e PR, e com as evidências de feature (ledger e relatório). A trilha de todas é feature, salvo F0 e F2, que são ajustes. Esta entrega só traz documentos.

| Fatia | Entrega | Depende de | Pode correr ao lado de |
| --- | --- | --- | --- |
| F0 | teste do firewall em `/hooks/*` | nada | todas |
| F1a (2026-12-22-17) | registros, formato e validação | nada | F0, F2, F5a |
| F1b (2026-12-22-19) | motor e comparação de revisões | F1a | F0, F2, F5a |
| F2 (2026-12-22-16) | fila por assunto | nada | F0, F1a, F1b |
| F3 (2026-12-22-21) | banco do canal | F1b | F2 |
| F4 (2026-12-23-03) | recepção por webhook | F3 | F2 |
| F5a | audiência “quem usa o bot” | nada | F0 a F4 |
| F5c | navegador por assunto | F5a | F5, F5b, F6 |
| F5 | conversa por assunto, ponta a ponta | F2, F4, F5a | F6 |
| F5b | destino em grupo | F5 | F6 |
| F6 (2026-12-23-09) | amostra, modo de teste e só observar | F4 | F5, F5b |
| F7 | ferramenta do bot e cartões | F5b, F6 | F8 |
| F8 | tela em lista | F5b, F6 | F7 |
| F9 | importar, exportar e paridade | F7 | F8, F10b |
| F10a | sondagem: agenda, comparação e chamada `http` | F6 | F5, F5b, F7, F8 |
| F10b, 1ª parte | sondagem: páginas, cursor de tempo, espera pedida e credencial recusada | F10a | F5, F7, F8 |
| F10b, 2ª parte | sondagem: `app`, `script`, conferência ao ligar, tela e aviso ao autor | F5, F7, F8, F10a | F9, F12 |
| F11 | MCP na sondagem | F10b | F12 |
| F12 | quadro por nós | F8 | F9, F10b, F11 |

**Agenda.** O usuário quis o quadro por nós (F12) logo depois da tela em lista (F8), ao lado da F10b. As dependências acima já permitem isso. Em 2026-12-23 o orquestrador adiantou a F10a, que não depende de turno nem de tela; a F12 continua logo depois da F8.

A **primeira entrega** da Q522 é F1a a F9, com F5a, F5b e F5c. Até a F5, nada fica acessível: as fatias anteriores não montam rota nem abrem endereço.

Em toda fatia: teste vermelho primeiro, implementação mínima, testes focados verdes, `pnpm lint`, `pnpm typecheck` e as catracas que ela aciona. O label `full-ci` vale nas de trilha feature.

## Fatias

### F0 — O firewall e o texto legítimo

- **Arquivos:** `deploy/e2e/run.sh` (caso novo) e `scripts/testing/deploy-e2e.test.ts`.
- **Teste:** uma tabela de corpos legítimos sintéticos em português, com pontuação, emoji, endereço de site, trecho de código, JSON aninhado e formulário, enviada a `/hooks/*` pelo proxy da implantação. Cada um tem de chegar ao receptor.
- **Resultado:** a tabela com o que passou e o que foi barrado, no relatório. O repositório não descreve regra do firewall nem como contorná-la.
- **Se algo for barrado (Q529):** `deploy/caddy/Caddyfile.template:91-95` passa o corpo de `/hooks/*` a só registro, com `scripts/testing/deploy-caddyfile.test.ts` provando que o resto segue em bloqueio.
- **Onde roda:** precisa de Docker, como o e2e de implantação. Se a VM não o tiver, roda no CI.

### F1a — Registros, formato e validação

Módulos puros, sem IO. Restrição da Q547: nenhum `switch` por tipo fora dos registros.

- **Arquivos novos:** `shared/event-channel.ts` (tipos do documento, da instalação, do resultado do teste e do catálogo); em `server/event-channels/`, `registry/contract.ts` (o que toda entrada declara), `registry/index.ts` (as listas escritas), `registry/nodes/` (7 arquivos), `registry/operators/` (10), `registry/sources/` (2) e um arquivo para cada lista pequena: `auth.ts`, `verify.ts`, `body.ts`, `read.ts`, `kinds.ts`, `distribute.ts` e `poll-calls.ts`; `format.ts` (validação do grafo a partir dos registros); `source-fields.ts` (campos nomeados por tipo); `catalog.ts` (a descrição que a tela e o `guide` recebem).
- **Nesta fatia** cada entrada tem esquema, ligações, `form`, `guide`, rótulos, exemplos e `since`. O modo `poll` e as chamadas dele entram só como declaração.
- **Alterados:** `src/locales/en.json`, `pt-br.json` e os hashes pelo gerador.
- **Produz para as outras:** `FlowDocument`, `validateFlow`, `readFields`, `channelCatalog`.
- **Testes vermelhos:**
  - `registry.test.ts`: a completude da spec, menos a classificação;
  - `format.test.ts`: cada recusa da spec, com o nó e o motivo; documento com tipo desconhecido;
  - `source-fields.test.ts`: o mesmo dado em caminhos diferentes por tipo; tipo sem caminho, campo ausente, `optional`, tipo não listado; cada leitura; corpo em formulário, com nome repetido;
  - `vocabulary.test.ts`: recusa termos de atendimento no código, nos guias e nos rótulos;
  - o primeiro grupo de documentos guardados, em `server/testing/fixtures/event-flows/format-1/`.

### F1b — Motor e comparação de revisões

- **Arquivos novos em `server/event-channels/`:** `engine.ts` (percorre o grafo; seguir, separar, terminar ou pausar), `memory.ts` (o que as entradas guardam por assunto), `notice-fields.ts` (campos do aviso e omissões) e `diff.ts` (`approvalCases(before, after, installed)`).
- **Alterados:** cada entrada dos registros ganha `run` e `explain`, ou `test`, e `approval`; `memory` em `changed`.
- **Produz para as outras:** `decide`, `noticeFields`, `approvalCases`.
- **Testes vermelhos:**
  - `engine.test.ts`: os três efeitos, ordem dos casos, ausente x nulo, `changed`, `split`, atrasado, valor fora da lista; `above` e `below` no limite, com nulo, texto que não é número e datas com e sem fuso; fluxo sem assunto;
  - seis fluxos sintéticos: ordens, alarmes em lista, repositório com cabeçalho e assinatura, vários destinos, dado em caminhos diferentes por tipo e leituras de estoque com limite;
  - `diff.test.ts`: uma linha por mudança de cada caso e uma por mudança livre; caminho e leitura trocados, pelo uso do campo;
  - `registry.test.ts` passa a exigir a classificação de todo campo;
  - `registry-growth.test.ts`: o critério 16 da spec, com um operador e um nó registrados só no teste.

**Por que dividir.** Os registros aumentam a F1: são 19 arquivos de entrada, 7 de listas e os textos nos dois idiomas, antes do motor. Em duas fatias, o contrato das entradas é revisto antes de o motor depender dele.

### F2 — Fila por assunto

- **Extração primeiro, sem mudar comportamento:** `webhookRunReceipt`, `enqueueWebhook`, `mergeIntoQueuedRun`, `commitEvent`, `activeWebhookRunCount` e `cancelQueuedWebhook` (`server/routines.ts:732-817`) vão para `server/routine-events.ts`. Os testes atuais passam sem edição. É um commit próprio.
- **Depois:** `RoutineRun` ganha `subjectRef` e `batchRef`, opcionais. A regra `held` do laço (`server/routines.ts:1090`) passa a comparar `subjectRef` quando houver, numa função em `server/routine-lanes.ts`. O texto da execução com `batchRef` vem de `options.batchPrompt(run)` na hora de começar, e não de `run.prompt`.
- **Testes vermelhos:** `server/routine-events.test.ts`:
  - dois assuntos rodam em paralelo, o mesmo assunto não;
  - a execução na fila monta o texto só ao começar;
  - `routines.json` não contém o texto do lote;
  - execução sem os campos novos se comporta como hoje.
- **Também rodar:** `routines.test.ts`, `routines-multi-bot.test.ts`, `routine-reliability.test.ts`, `routine-ledger*.test.ts`, `routine-recovery.test.ts`, `webhooks.test.ts`, `webhook-idempotency.test.ts` e os testes de gatilhos de aplicativos.

### F3 — Banco do canal

- **Arquivos novos em `server/event-channels/`:** `db.ts` (abre `event-channels.db` com `node:sqlite`, esquema versão 1), `seal.ts` (chave em `event-channels-key`, AES-256-GCM e HMAC por finalidade), `channels.ts` (instalações e revisões), `subjects.ts`, `batches.ts`, `receipts.ts` (repetidos e tetos), `trail.ts` e `store.ts`, a única porta para os outros.
- **Tetos:** ficam aqui, e não na F4, porque contar e liberar o lote têm de ser a mesma transação.
- **Testes vermelhos:**
  - revisão velha é recusada;
  - efeito, estado, lote e registro entram juntos ou não entram;
  - o arquivo do banco não contém o valor sintético de um campo em espera, nem a chave do assunto;
  - lote apagado não deixa o valor no arquivo nem no diário do SQLite (`secure_delete` e checkpoint);
  - chave ausente ou danificada pausa os canais sem impedir a partida;
  - tetos por destino e por canal seguram o lote, e silenciar o apaga mesmo segurado;
  - em pausa, o estado muda, ninguém acorda, nenhum lote fica guardado e o assunto fica marcado com quantos avisos perdeu e desde quando;
  - prazos de sete e de 90 dias.
- **Contrato de dados:** arquivo novo, sem alterar `DATA_FORMAT`; conferir com `server/data-format.test.ts`.

### F4 — Recepção por webhook

- **Arquivos novos:** `server/event-channels/ingress.ts` (atende `/hooks/ch_…`), `connector.ts` (o contrato que todo modo de fonte cumpre: entregar cabeçalhos e corpo ao `intake.ts`; a hora é a do banco), `intake.ts` (normaliza, decide e grava pelo `store.ts` da F3).
- **Sem ligação ao servidor:** ela é da F5. A prova sobe o receptor do produto (`listenWebhookIngress`) numa porta de loopback do teste, com o banco em pasta temporária.
- **Verificação do endereço (Q541):** a autenticação, o eco e a leitura do corpo vêm das listas da F1a. O encaixe `door` já recebe `GET`, antes da recusa de método do receptor.
- **Testes vermelhos:** `ingress.test.ts` e `intake.test.ts`:
  - verificação: sem token ou assinatura não há eco; valor fora do formato é recusado; nada é gravado;
  - segredo errado é 401, corpo grande é 413, canal inexistente é igual a segredo errado;
  - id no corpo ou no cabeçalho evita o repetido; repetido que silencia ainda aplica o estado;
  - no teto e em pausa, o estado muda e ninguém acorda;
  - `202` só depois da gravação;
- **Medida:** latência com 10.000 assuntos sintéticos, por script, no relatório.
- **Também rodar:** `webhook-ingress.test.ts`, `webhook-github.test.ts` e os testes da API do bot.

### F5a — Audiência “quem usa o bot”

Decisão Q525: lê a conversa do canal quem pode conversar com o bot de destino. Emenda a ADR 0011, itens 2.1 e 2.5.

- **Alterados:** `server/audience.ts` (tipo novo, regra de leitura e nome de camada); `server/bot-visibility.ts` (lê o bot e tem o nível “conversar”); `server/host/conversation-person.ts` e `packages/phone-protocol/src/task-provenance.ts` (`kind: "channel"`, que dá a audiência); `server/browser/audience.ts`, que hoje supõe pessoa ou sala; `server/data/layer.ts`; `server/memory-layers.ts`; `server/ask-routing.ts`.
- **Conferir um a um** os demais consumidores de `audienceMember` e `audienceRoom`: um retorno nulo hoje quer dizer conversa comum.
- **Testes vermelhos:** `server/audience.test.ts` e os de `bot-visibility`, com cada nível e com `bots.manage` sozinho; `server/identity/per-person.e2e.test.ts`, com o critério 10 da spec, pela API, pela busca e pelo stream; perder o acesso ao bot fecha a leitura na hora; um turno privado não lê a conversa do canal, nem o contrário.
- **Isolamento entre assuntos:** no turno de um assunto, nenhuma leitura entre conversas alcança outro assunto, nem mensagens nem notas. A regra entra em `readableFrom` (`server/host/cloud-team-host.ts`), por onde passam a busca, a leitura de conversa, a lembrança automática e as listas. O motor que atende várias conversas num processo só tem regra à parte, em `server/host/team-box-scope.ts`: a caixa recebe só a pasta do próprio assunto.
- **Nomes das camadas (Q553):** arquivos e tabelas por assunto; navegador por bot, para os canais, separado do das outras conversas.
- **Navegador (Q558):** o turno de assunto não o recebe até a F5c, com teste.
- **Testes vermelhos do isolamento:** o critério 19 da spec, um caso por caminho de leitura, e um na caixa real com processo compartilhado.
- **Nada a usa** até a F5: nenhuma rota cria conversa desse tipo.

### F5c — Navegador por assunto

Decisão Q557: a alternativa A do [isolamento entre assuntos](../specs/2026-12-22-canal-de-entrada.md#isolamento-entre-assuntos). O login continua comum aos assuntos do bot.

- **Entrega:** cada assunto só vê as abas e os downloads que abriu, e tudo fecha ao fim do turno. A regra fica no serviço do navegador (`server/browser/`), e não na ferramenta. Com ela, o turno de assunto passa a receber o navegador.
- **Conferir antes:** se o turno consegue abrir o arquivo baixado por outro assunto, o que depende da caixa.
- **Testes vermelhos:** dois assuntos do mesmo bot ao mesmo tempo não veem aba, histórico de aba nem download um do outro, por nenhuma ação do navegador; o fim do turno, também por erro ou parada, fecha tudo; o login feito num assunto vale no outro; as conversas comuns do bot não mudam.
- **Continua comum:** o que os sites guardam ou mostram a quem entrou.

### F5 — Conversa por assunto, ponta a ponta

- **Arquivos novos:** `server/host/event-channel-host.ts` (composição), `event-channel-wake.ts` (espera, lote, execução), `event-channel-thread.ts` (acha, abre e encerra a conversa), `event-channel-prompt.ts` (proveniência, instruções na abertura, dados não confiáveis), `event-channel-readiness.ts` (conferência ao ligar), `server/routes/event-channels.ts`.
- **Alterados:** `server/host/automation-authority.ts` (espécie `channel`, com as vagas em `botIds`); `server/identity/route-permissions.ts`; `server/index.ts`, com extração que compense a composição.
- **Ligação do endereço:** o encaixe `door` de `server/index.ts`, hoje só da API do bot, passa a `firstDoor(botApi.door, …)`, de `server/event-channels/ingress.ts`, na mesma linha.
- **Notas da conversa (Q552):** pasta só do assunto, fora da camada comum; `createThreadNotesHome` e `createThreadScope` passam a reconhecer a conversa de assunto; a gravação sem escopo é recusada quando cairia na memória do bot; `server/host/delete-leftovers.ts` limpa a pasta com a conversa. A 2026-12-22-01 entrega a política, que recusa a nota enquanto não houver pasta própria.
- **Memória (Q526):** a escrita fica fechada nessas conversas, na ferramenta e na pasta montada. A montagem só de leitura é a da 2026-12-22-01; se ela não estiver pronta, esta fatia a espera.
- **Testes vermelhos:** `server/event-channels.e2e.test.ts`, com o driver em memória: critérios 1 a 5, 9, 10, 14, 15, 19 e 20 da spec. `event-channel-prompt.test.ts`: instruções na abertura, na mudança e depois de compactar. `event-channel-readiness.test.ts`: cada motivo de recusa.
- **Medida:** bytes do primeiro, segundo e terceiro avisos, no relatório, contra a base.
- **Documentos:** charters de Integrações (linha de unidades incluída) e de Servidor e conversas; roteiro `docs/verification/event-channels.md`.

### F5b — Destino em grupo

Decisões Q536 a Q539. O campo `distribute` e os tipos de vaga entram no formato na F1a; aqui entra a execução.

- **Arquivos novos em `server/event-channels/`:** `groups.ts` (composição de lista e de departamento, por `departmentKeys`) e `distribute.ts` (escolha pura: aptos, assuntos abertos, rodízio).
- **Alterados:** `subjects.ts` (bot fixado, lido por `server/host/event-channel-wake.ts`), `event-channel-readiness.ts` (aptos do grupo) e `server/host/automation-authority.ts` (no grupo, bot sem acesso é pulado).
- **Testes vermelhos:** `distribute.test.ts` e `server/event-channels.e2e.test.ts`, critério 13 da spec; dois assuntos ao mesmo tempo não contam o mesmo bot como livre duas vezes; bot que entra na equipe recebe na hora e avisa o autor, bot que sai termina os abertos; departamento renomeado e apagado; teto de espera; reinício com assunto à espera.
- **Medida:** bytes do primeiro aviso com um bot e com três, no relatório.

### F6 — Amostra, modo de teste e só observar

- **Arquivos novos em `server/event-channels/`:** `sample.ts` (nomes, tipos e presença), `simulate.ts` (o motor da F1b, com o caminho nó a nó e os bytes do aviso).
- **Alterados:** `store.ts` (estado “só observar” e amostras) e `intake.ts` (coleta). As rotas são da F7, porque `server/routes/event-channels.ts` nasce na F5.
- **Bytes do aviso:** aqui são os dos campos; a F5, que escreve o texto do aviso, troca a conta em `simulate.ts`.
- **Testes vermelhos:** nenhum valor da amostra no banco, na resposta ou no log; nome de campo com forma de telefone ou e-mail é omitido; limite de 50 eventos; critério 8 da spec; “só observar” registra “acordaria” e não abre conversa.

### F7 — Ferramenta do bot e cartões

Em dois PRs, por decisão do orquestrador em 2026-12-23:

- **Núcleo (2026-12-23-18):** `edits.ts` (alterações), `requests.ts` e `request-rows.ts` (o que pede cartão e o que espera resposta), `guide.ts` e `card.ts`, em `server/event-channels/`, com os textos nas duas línguas. Nada o usa ainda.
- **Ferramenta:** catálogo, rota interna, amostra e teste, autoridade e cartão na tela. Depende das rotas da F5 e das fatias F3 e F4 da 2026-12-16-03. Põe a ferramenta em `automations`, em `shared/capabilities.ts`, e a proíbe ao script de rotina, em `server/routine-script.ts`.

- **De “só observar” para ligado:** pede o cartão de ligar, mesmo com o endereço já aprovado, porque é aí que o canal começa a acordar bots.
- **Rotas da amostra e do modo de teste,** e um fluxo mínimo válido para começar a coleta antes de o fluxo estar pronto.
- **Arquivos novos:** `server/drivers/agents-call-event-channel.ts` e `server/routes/event-channel-tool.ts` (rota interna, amostra e modo de teste), além dos do núcleo.
- **Alterados:** `server/drivers/agents-catalog.ts`, `agents-claude-defer.ts` (adiada), `server/identity/internal-route-permissions.ts`, `server/host/internal-body-needs.ts`, `server/tool-scope-prompt.ts` e a tela do cartão.
- **Goldens:** regravar `agents-catalog-goldens/` com o diff conferido, mover `BUDGET_BASELINE` pelo número medido e conferir o orçamento do Antigravity. A definição passa de 700 bytes: parar e rever o texto.
- **Testes vermelhos:**
  - critério 6, também em acesso total;
  - o cartão expira se a revisão muda; quem não tem a permissão não o responde;
  - critério 11 (Q527);
  - `read` sem segredo; o segredo não aparece na conversa nem no log.
- **`guide`:** montado de `catalog.ts`; sem argumento, uma linha por entrada.
- **Tempos (Q546):** o `guide` manda o bot perguntar a espera e o tempo parado ao criar, com a sugestão por tipo de fonte. A tela da F8 faz o mesmo.
- **Verificação:** na fixture, um bot com respostas roteirizadas cria, testa, pede para ligar e liga um canal.

### F8 — Tela em lista

Em duas entregas (Q577). A primeira, na [2026-12-23-19](../../../changes/registro/2026-12-23-19.md), traz a seção “Canais de entrada” e o painel com as ações. Criar, editar e testar vêm com a F12, no editor da [2026-12-23-23](../../../changes/registro/2026-12-23-23.md).

- **Arquivos novos:** `src/components/event-channels/` (lista, cartão genérico de nó desenhado pelo `form` do catálogo, painel de teste, registro, ligar) e `src/state/event-channels.ts`.
- **Alterados:** `src/components/TriggersPage.tsx`, `src/locales/en.json`, `pt-br` e os hashes pelo gerador.
- **Testes vermelhos:** testes DOM: montar um fluxo só com teclado; motivo da recusa no nó certo; conflito de revisão sem perder o que a pessoa escreveu; aviso dos cinco casos; esconder o que a pessoa não pode usar.
- **Conferência na tela:** Midnight e Daylight, larga e estreita, com Impeccable; `pnpm i18n:check`.

- **Amostra coletada:** a tela mostra há quanto tempo ela foi coletada e permite apagá-la (`forgetSamples`).
- **Canal de sondagem:** a tela diz que, pausado, ele não consulta, e que a retomada traz o estado atual, sem as mudanças que se desfizeram no meio. Ao trocar a chamada, quem chama, o que se compara ou a chave, avisa que ele recomeça de uma leitura de base. Mostra a pausa por falhas (`poll-failing`) e o código da última falha.
- **Tentativas recusadas:** `refused(canal)`, de `server/event-channels/ingress.ts`, dá a contagem e a hora da última. Vive na memória, zera quando o servidor reinicia e lembra os mil canais recusados por último. A tela diz “desde que o servidor iniciou” e não trata a falta de contagem como prova de que ninguém tentou.

### F9 — Importar, exportar e paridade

- **Arquivos novos:** `server/event-channels/transfer.ts` (com `requires` e a recusa de tipo desconhecido), os controles na tela e `server/testing/fixtures/event-flows/` (fluxos sintéticos).
- **Divisão (2026-12-23-32):** o servidor vem primeiro; os controles de importar e exportar na tela entram com a F8. As rotas são `GET` e `PUT /api/event-channels/:id/file` e `POST /api/event-channels/file`.
- **Fora deste repositório:** o fluxo do ChatPro entra no ToolBox, em mudança própria de lá.
- **Testes vermelhos:** critérios 17 e 18; importar não liga; as instruções aparecem inteiras; atualização por arquivo passa pelos cinco casos. A tabela de paridade da spec vira teste, com um fluxo sintético de campos equivalentes.
- **Piloto, só com autorização do usuário:** F0 concluída; canal em “só observar” ao lado da ponte, na fila de teste; comparação das decisões dos dois; troca, com a ponte desligada naquela fila; volta à ponte se algo divergir. Retirar a ponte é mudança do ToolBox.

### F10a — Sondagem: agenda, comparação e chamada `http`

- **Arquivos novos em `server/event-channels/`:** `poll.ts` (roda o que venceu, uma rodada por canal), `poll-diff.ts` (lê a lista e compara), `poll-run.ts` (faz a chamada `http`, por `server/safe-fetch.ts`) e `poll-rows.ts` (hora, base, cursor e segredos de saída).
- **Alterados:** `store.ts`, `db.ts`, `seal.ts`, `trail.ts`, `channels.ts` e a fonte `poll` do registro, com a opção `key`.
- **`mcp`, `app` e `script`** falham com o motivo `call-not-available`.
- **Testes vermelhos:** critério 12; 12 rodadas sem mudança dão zero turnos; cursor só depois da gravação; mais de 500 itens é falha; endereço interno nunca é alcançado; o segredo não aparece no documento, no erro nem no registro; pausa depois de 20 falhas seguidas.
- **Para a F5:** ligar `createPoller` a `server/due-timer.ts`, com `stored` como no receptor; em `failed`, cancelar as execuções e avisar o autor quando o canal for pausado. `event-channel-readiness.ts` recusa a sondagem até a F10b.

### F10b — Sondagem: o que falta

Dividida pelo orquestrador em 2026-12-23. A primeira parte é a [2026-12-23-21](../../../changes/registro/2026-12-23-21.md).

**Primeira parte,** só em `server/event-channels/`:

- **Arquivos novos:** `poll-failed.ts` (os motivos), `poll-pages.ts` (segue as páginas), `poll-since.ts` (cursor de tempo), `poll-wait.ts` (`Retry-After`) e `registry/pages.ts`.
- **Alterados:** `poll.ts`, `poll-run.ts`, `poll-diff.ts`, `poll-rows.ts`, `store.ts`, `db.ts`, `format.ts` e o registro, com a lista `pages`.
- **Testes vermelhos:** cada tipo de página; outra origem; limites somados na rodada; falha no meio não grava nada; `Retry-After`; pausa por credencial recusada; sinal do aviso; cursor de tempo.

**Segunda parte:**

- **Reuso:** `server/host/routine-script-tools.ts` e `server/routine-script-runner.ts`. O leitor do retorno do script é próprio, porque ele devolve itens; `readResult` das rotinas não muda.
- **Alterados:** `poll-run.ts`, com `app` e `script`; `event-channel-readiness.ts`, que passa a aceitar a fonte por sondagem; a tela e o `guide` da ferramenta, com o segredo de saída; `server/host/event-channel-wake.ts`, que entrega o aviso quando `failed` traz `tell`.
- **Modo de teste e amostra:** `simulate.ts` passa a tirar os itens da resposta colada, e a coleta ganha uma primeira leitura.
- **Testes vermelhos:** troca de script ou chamada pede cartão (Q528); o bot da vaga `as` e a perda de permissão do autor valem na rodada seguinte.

**Segunda parte, na [2026-12-23-33](../../../changes/registro/2026-12-23-33.md):** `app`, `script`, conferência ao ligar, segredo de saída e entrega do aviso. `server/host/event-channel-host.ts` dá um relógio a cada fila. A tela do segredo e os textos dos códigos de falha estão na [2026-12-23-43](../../../changes/registro/2026-12-23-43.md). A amostra e o modo de teste da sondagem são a [2026-12-23-47](../../../changes/registro/2026-12-23-47.md), por decisão do orquestrador em 2026-12-23.

### F11 — MCP na sondagem

- **Primeiro, a prova:** chamar uma ferramenta de um servidor MCP falso, por comando e por endereço, fora de um turno, com a credencial, o escopo de ferramentas do bot e o registro que um turno teria. A prova vai ao orquestrador antes de qualquer código de produto.
- **Se falhar:** parar e levar as alternativas ao usuário. `mcp` continua recusado ao ligar, com o motivo.
- **Se passar:** `poll-run.ts` ganha `mcp`, pela porta que a prova indicar, em módulo de Provedores e ferramentas (`server/mcp-*`).
**Entregue na [2026-12-23-45](../../../changes/registro/2026-12-23-45.md).** A prova passou. A chamada ficou em `server/host/event-channel-mcp.ts`, e não em `poll-run.ts`, porque conhece o bot e as permissões dele; a porta é `openServerAlone`, em `server/chat-apps-mcp.ts`.

- **Testes vermelhos:** ferramenta fora do escopo do bot é recusada; conexão pessoal nunca é usada; perda de permissão do autor vale na rodada seguinte; o processo do servidor MCP termina com a rodada.

### F12 — Quadro por nós

Em fatias, a partir de 2026-12-23. A F12b é a primeira, na [2026-12-23-23](../../../changes/registro/2026-12-23-23.md): `ways` e `icon` no registro, o catálogo com o que a tela precisa para desenhar um nó, e o teste do tipo registrado só no teste. A F12a, em seguida, tira a mecânica do quadro do mapa da equipe para `src/components/node-canvas/`, sem mudar o mapa. As Q587 a Q592 foram aprovadas como recomendadas em 2026-12-23, e a segunda parte da F8 é feita junto com as outras fatias. A parte pura da F12c veio antes: `shared/event-channel-edits.ts` aplica as alterações, na página e no servidor, e `server/event-channels/draft.ts` confere e testa um rascunho sem gravar. O quadro em si é a [2026-12-23-31](../../../changes/registro/2026-12-23-31.md): `src/components/event-channels/`, `src/lib/flow-*.ts` e `src/state/flow-draft.ts`. O teste de um evento, o aviso de rascunho não guardado e os botões de importar e exportar são a [2026-12-23-40](../../../changes/registro/2026-12-23-40.md). O editor que abre tudo isso, com o painel do passo, vem com a segunda parte da F8.

- **Extração primeiro:** a mecânica do quadro (mover, zoom, arrastar, teclado) sai de `src/components/TeamCanvas.tsx` e `src/lib/team-canvas.ts` para `src/components/node-canvas/`, com o mapa da equipe igual. É um commit próprio, com os testes atuais sem edição.
- **Arquivos novos em `src/components/event-channels/`:** `FlowCanvas.tsx`, `FlowLinks.tsx`, `NodePanel.tsx`; em `src/lib/`, `flow-layout.ts` (colunas) e `flow-links.ts` (quais portas se ligam).
- **Testes vermelhos:** criar, escolher e apagar ligação por mouse e por teclado; ligação proibida é recusada com o motivo; mover um nó não cria revisão; lista e quadro mostram o mesmo documento.
- **Conferência na tela:** como na F8, com o mapa da equipe comparado antes e depois.

## Contato com mudanças abertas

| Mudança | Contato | Ordem |
| --- | --- | --- |
| 2026-12-13-11 | unidades para canal de setor | não segura; liga o setor quando existir |
| 2026-12-13-12 | concessão do canal e fim do desconto de `webhooks.create` | não segura; ela consome o canal |
| 2026-12-14-28, tarefa 6 | nível “perguntar” sem `bots.trust` | não segura; a conferência ao ligar já o exige |
| 2026-12-22-01 | memória só de leitura na caixa | antes da F5, por causa da Q526 |
| 2026-12-16-03 | catálogo de ferramentas e goldens | não corre ao mesmo tempo que a F7 |
| 2026-12-13-13 | ação de risco | não segura |

## Efeitos e segurança

- **Dados:** `event-channels.db` e `event-channels-key`, novos. Nenhuma migração de banco existente.
- **Dependências, serviços e plugins:** nenhum novo.
- **Provider real, sistema externo e ambiente funcional:** só no piloto da F9, com autorização explícita.
- **Subagentes:** nenhum.
- **Git:** o que o `AGENTS.md` libera, por fatia.

## Verificação e entrega

Cada fatia roda os testes que lista, os que importam os módulos alterados em até dois saltos e os que citam por nome a rota, a chave ou a ferramenta. As fatias com comportamento visível seguem o roteiro da [fixture isolada](../../../verification/README.md). O gate completo é o CI do PR. A entrega é `verificada` quando o usuário testa no ambiente funcional.
