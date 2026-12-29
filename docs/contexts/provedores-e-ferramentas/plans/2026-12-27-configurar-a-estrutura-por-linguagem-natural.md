# Plano — Configurar a estrutura por linguagem natural (2026-12-27-91)

**Aprovado pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md),** com a U1 à espera do usuário. [Spec](../specs/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [registro](../../../changes/registro/2026-12-27-91.md) · [ledger](../../../../.superpowers/sdd/2026-12-27-91-linguagem-natural/ledger.md).

**Objetivo:** a pessoa aponta no mapa, pede em português e vê a mudança acontecer ali, com desfazer ou com a prévia que espera o sim.

**Arquitetura:** uma ferramenta pequena, `studio`, chama uma rota interna que usa a leitura e o executor da 85 com `via: "bot"`. Uma tabela liga cada operação, por família, à sua ferramenta, e um teste a mantém completa. A seleção vai em campo próprio da mensagem. Marcas em memória levam o destaque a quem pediu; os pedidos pendentes têm uma fonte só e duas vistas. **Stack:** a do projeto, sem dependência nova.

## Conferência de 2026-12-29

Por leitura, contra a `main` em 52b30ca6fc. O desenho aprovado não muda.

- **Arquivos:** todos os citados existem ou são novos desta mudança.
- **88:** T1 a T4 na `main`. A T4 e, depois dela, a T10 já não esperam nada dela; a T13 ainda espera a T15.
- **T1, parte pronta:** o executor já recusa duas famílias com a mesma operação (`server/studio/apply.ts`, da T2 da 88). Resta a tabela com a catraca e, se ainda servir a ela, o nome da família.
- **Colisão de nomes:** a branch da 96 (P5 e P6) renomeia as operações de grupo de mensageiro (`change_messenger_group`, `activate_messenger_group`). Com ela na `main`, o teste à parte da T1 sai.
- **Verificação:** o `tc` por passo não vale mais; o typecheck inteiro vai na [verificação de ponta](../../../changes/decisions/2026-12-29-delegacoes-e-ajustes-temporarios.md).
- **Impacto visual,** proposto pela [classificação](../../../../.harness/design/classification.md); os outros passos são D0:
  - **T4, D2:** cartão novo com as peças do `ApprovalCard`.
  - **T6, D2:** a etiqueta da barra do Studio, agora também na mensagem.
  - **T8, D3:** marca de mudança no nó e aviso com contagem e desfazer são peças novas.
  - **T10, D3:** responder no mapa a um pedido do bot é interação nova.
  - Em D3, o protótipo só da diferença vem antes do código, pelo [protocolo](../../../../.harness/design/protocol.md).

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso em tudo, menos na T14.
- `server/index.ts` não cresce: cada passo que o toca liga um módulo novo e tira o equivalente.
- Falha ao ler permissão, estrutura ou origem do turno é não.
- Canal e operador nunca ganham caminho pela conversa. “Quem usa” só reduz por ela (P1).
- Trabalho repassado só lê e só restringe (P4).
- **Regra da entrega A:** aplica o que não pede sim; o que pede é recusado, com o lugar na tela. Vale até a T4.
- Textos com chave em `en.json` e `pt-br.json`. Código e comentários em inglês.
- Os contratos da 85 a 89 não mudam aqui. Se um deles não estiver como a spec supõe, parar e perguntar.

**Arquivos disputados**, um dono por vez:

| Marca | Arquivos | Com quem |
| --- | --- | --- |
| **[idx]** | `server/index.ts` | 81, 84, 88, 89, 95, 96, 97 |
| **[srv]** | `server/studio/*` | 87, 88, 89, 96, 97 |
| **[host]** | `server/host/studio-host.ts` | 87, 88, 89 |
| **[cat]** | `server/drivers/agents-catalog*.ts` e goldens, `agents-call.ts`, `server/action-class.ts`, `server/host/held-actions.ts` | 81, 89, 97 |
| **[msg]** | `server/routes/bot-messages.ts` | 81, 84 |
| **[rt]** | `server/routes/studio.ts` | 87, 88 |
| **[mst]** | `server/store.ts` | 81, 84, 89 |
| **[proto]** | `packages/phone-protocol/src/studio.ts` | 87, 88 |
| **[cli]** | `src/state/store.tsx` | 81, 87, 88 |
| **[set]** | `server/app-settings/*` | 87, 89 |
| **[acc]** | `server/routes/bot-access.ts` | 87, 89 |
| **[map]** | `src/components/studio/*`, `src/lib/studio/*` | 87, 88 |
| **[loc]** | catálogos de texto | todas |
| **[ds]** | `DESIGN.md` | 87, 88 |

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc`, `vaga pnpm lint` e, com textos, `pnpm i18n:check`. Resultado esperado em todo passo: o teste novo falha pelo motivo previsto, passa depois da implementação, e os testes vizinhos seguem verdes.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| operação nova fica sem ferramenta e ninguém nota | a catraca falha | T1 |
| duas famílias com a mesma operação, e a primeira ganha | o executor não sobe | T1 |
| leitor do fio lê nome que não vê no Studio | interseção dos leitores; etiqueta por leitor | T2, T5 |
| trabalho repassado amplia ou abre cartão | recusa | T3 |
| `group_setup` aplica na hora depois de conteúdo de fora | abre o cartão dele | T3 |
| bot de dono sem permissão muda pela permissão da pessoa | recusa, na prévia e ao gravar | T3 |
| turno de rotina ou de demanda despertada muda a estrutura | 403, sem cartão, um aviso | T3 |
| id que a pessoa não vê é confirmado pela mensagem de erro | resposta igual à de id inexistente | T2, T5 |
| nome de setor com instrução dentro vira ordem | entra como dado, por `recordsBlock` | T5 |
| sim dado a uma prévia velha | cartão trocado pela nova, nada gravado | T4 |
| dois sins, no mapa e na conversa | uma mudança; o segundo lê “já respondido” | T4, T10 |
| nova tentativa do motor repete a mudança | mesmo resultado, uma linha no histórico | T3 |
| destaque chega a quem não pediu | quadro só às sessões da pessoa | T8 |
| pausar o próprio bot corta o recibo | recusado na entrega A; depois, recibo gravado antes de parar | T3, T4 |
| pausar bot com `bots.manage` só | recusa: pede `server.manage` | T3 |

## Passos

| Passo | Em uma linha | Depende | Decisão | Marcas |
| --- | --- | --- | --- | --- |
| **Entrega A, a ferramenta** | | | | |
| T1 | Tabela família e operação → ferramenta, com catraca | — | — | srv |
| T2 | Leitura para o bot, pelos leitores do fio | — | — | srv |
| T3 | Mudar pela conversa o que não pede sim | T1, T2 | P2 a P4 | idx srv host cat loc |
| **Entrega B, a seleção** | | | | |
| T5 | `studioFocus` no servidor | T2 | — | msg mst |
| T6 | A barra manda a seleção | T5 | — | map cli loc |
| **Entrega C, aparecer no Studio** | | | | |
| T7 | Marcas das mudanças do executor | T3 | — | idx srv host rt |
| T8 | Destaque e desfazer no mapa | T7 | — | map cli loc ds |
| T9 | Marcas dos cartões aplicados na hora | T7 | — | idx set |
| **Entrega D, o que falta cobrir** | | | | |
| T11 | Liberação e servidores MCP pelo executor | T3 | — | srv host |
| T12 | Reduzir quem usa o bot, e os campos da ficha | T3 | P1 | srv host acc set loc |
| **Entrega E, bloqueada pela 88** | | | | |
| T4 | O que espera o sim | T3; **88 T2** | P2 | srv host msg proto cli loc |
| T10 | Prévia pendente no mapa | T4, T8, T11; **88 T2** | — | srv rt proto map loc ds |
| T13 | Desfazer do histórico pela conversa | T4; **88 T3 e T15** | — | srv loc |
| **Fim** | | | | |
| T14 | Prova com modelo real, **com o usuário presente** | T8, T10, T11, T12, T13 | **U1** | — |
| T15 | Fechamento | todos | — | ds |

Os números são os da primeira versão; a ordem é a da tabela.

**Em paralelo:** T1 e T2 juntas, em arquivos próprios. A T5 anda ao lado da T3. A T6 anda ao lado da T7. T8 e T9 juntas, sem arquivo em comum. T11 e T12 em sequência entre si, ao lado da T8. Na entrega E, T4 primeiro; T10 e T13 em sequência, por causa de **[srv]**.

**Entregas.** A a D vão à `main` sem esperar a 88, cada uma completa na regra da entrega A. A E entra quando a 88 entregar T2, T3 e T15. Se a T2 dela chegar antes da T3 daqui, a T4 pode vir logo depois da T3.

## Entrega A — a ferramenta

### T1 — Tabela família e operação → ferramenta [srv]

- **Arquivos:** `server/studio/bot-tools.ts` (novo) e teste; `server/studio/apply.ts`; `name` em cada família: `server/studio/{group,arrange,resource,choice}-operations.ts`, `server/messengers/{operations,group-operations}.ts`.
- **Consome:** `OperationFamily.operations`, com `paths`.
- **Produz:** `OperationFamily.name`; `BOT_TOOLS`, por `família/operação`, com `{ tool, action? }`, `{ tool, only: "narrows" }` ou `{ none: "web-only", where }`; `createStudioOperations` recusa, ao ser criado, nome de operação em duas famílias.
- **Teste vermelho:** com todas as famílias montadas, cada operação registrada tem entrada, e entrada sem operação falha; as famílias de canal e de grupo de mensageiro são `web-only` e não aceitam `via: "bot"`; toda ferramenta citada existe no catálogo; operação posta de propósito derruba a catraca; duas famílias com `change_group` não sobem juntas. As que ainda não têm ferramenta ficam numa lista de pendentes que só encolhe.
- **Colisão a resolver com a 88 e a 96:** a família de grupos de mensageiro tem `change_group` e `activate_group`. O teste a confere à parte até uma das duas mudar de nome. Quem a montar em `studio-host.ts` renomeia antes; a escolha do nome não é desta mudança.

### T2 — Leitura para o bot, pelos leitores do fio [srv]

- **Arquivos:** `server/studio/{bot-look,thread-readers}.ts` (novos) e testes.
- **Consome:** `studioView` de cada pessoa, os leitores da conversa (`server/bot-visibility.ts`), `isOperator` da 82 e `BOT_TOOLS`.
- **Produz:** `readersOf(threadId): readonly string[] | null`; `sharedView(views)`, a interseção; `lookFor(view, query?): BotLook`, com até 30 nós, `more`, itens com origem e a ferramenta de cada ação; `candidates(view, name)`; `summary(view)`.
- **Teste vermelho, busca:** por id, por nome sem acento e por setor; dois homônimos voltam os dois, cada um com o setor; `items: "withheld"` é dito, sem listar; família em `unavailable` aparece como não lida; 2.000 nós não passam de 30.
- **Teste vermelho, leitores:** em sala com quem não vê um setor, o setor não aparece, nem em contagem nem em candidato; em bot da organização, o operador que não vê um bot o tira do resultado; no bot pessoal, a leitura é a da pessoa, inteira; leitores ilegíveis (`null`) fazem a ferramenta recusar; a mudança cujo alvo ou efeito um leitor não vê recusa, sem nomear o que ele não vê.

### T3 — Mudar pela conversa o que não pede sim [idx] [srv] [host] [cat] [loc]

- **Arquivos:** novos `server/drivers/agents-studio-tool.ts`, `server/routes/internal-studio.ts`, `server/studio/requests.ts` e testes; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call,agents-tool-groups,agents-blank-arguments}.ts`; `shared/capabilities.ts`; `server/action-class.ts`; `server/host/held-actions.ts` (`OWN`); `server/identity/internal-route-permissions.ts`; `server/activity.ts`; `server/studio/{resource-operations,choice-operations}.ts` e a família de `pause` (caminho `bot`); `server/studio/apply.ts` e `server/org-setup-requests.ts` (a regra do conteúdo de fora); `server/host/{studio-host,org-setup-host}.ts`; `server/index.ts` (só a ligação).
- **Consome:** `createStudioOperations`, `forBots.viewer`, `turnActors.ownLineOf`, `turnActorOf`, `byAutomation` e `woken`, `turnTaint.turnReadOutside`, `line-writes.ts`, `readersOf`.
- **Produz:** a ferramenta `studio`; `createStudioRequests(deps).submit({ person, owner, botId, threadId, callId, reason, operations })`, que aplica o que não pede sim e deixa recibo com desfazer; `asksYes(outcome, { via, readOutside })`, uma função para o executor e para `group_setup`; `narrows(operation)`, a lista fechada do que restringe. O “Desfazer” do recibo é o toque da pessoa e usa o `undo` de hoje, sem mudança.
- **Teste vermelho, autoridade:** cada célula de “Quem pode”: pausar bot com `bots.manage` e sem `server.manage` recusa; desbloquear app sem `connectors.manage` recusa, salvo no próprio DmzBot. Cada uma com pessoa, com dono sem a permissão e com os dois; piso do gerente respeitado; pessoa falando por mensageiro sem permissão administrativa; conta desativada no meio.
- **Teste vermelho, origem:** rotina, webhook, evento de app, canal, despertar de demanda e repasse nascido deles recebem 403, sem cartão, com e sem “Dar acesso”; o responsável recebe um aviso só. Em repasse pedido por uma pessoa, bloquear e pausar valem, com o dono do segundo bot conferido; retomar e desbloquear recusam, sem cartão. Duas pessoas no mesmo turno contam como repasse.
- **Teste vermelho, conteúdo de fora:** com a conversa marcada, bloquear e pausar recusam até a T4, com o lugar na tela; `group_setup` abre o cartão dele para criar, renomear, mover e arranjar, e na conversa não marcada segue aplicando na hora; `app_settings` e `withdraw` continuam segurados pela porta de hoje, sem segundo cartão. Condição do Chefe: o teste chama de verdade as três rotas (`team-setup-requests`, `app-settings` e `mcp-servers` com `withdraw`) num servidor isolado, com a conversa marcada, e confere que nada mudou antes do sim.
- **Teste vermelho, contrato:** nome no lugar de id devolve candidatos e nada muda; família misturada e operação `alone` acompanhada recusam inteiras; pausar o próprio bot recusa; mesmo `callId` não repete; `org_changes` tem `via: "bot"` e o bot; tela e bot deixam o mesmo estado e a mesma auditoria.
- **Teste vermelho, custo:** no máximo 400 bytes a mais no primeiro pedido de quem recebe a ferramenta; o golden de um bot que não a recebe fica byte a byte igual.

## Entrega B — a seleção

### T5 — `studioFocus` no servidor [msg] [mst]

- **Arquivos:** `server/studio-focus.ts` (novo) e teste; `server/routes/bot-messages.ts`; `server/direct-send.ts` e `server/steer-queue.ts` (levar o campo); `server/store.ts` (campo da mensagem).
- **Consome:** `lookFor`; o caminho de `openPage` e `pointed`.
- **Produz:** `studioFocusBlock(view, nodes): string | null | false`; `message.studioFocus?: string[]`, só ids; na leitura do fio, `focusLabels(view, ids)`, com tipo e nome para aquele leitor.
- **Teste vermelho:** corpo malformado dá 400; mais de 40 ids dá 400; id não visto e id inexistente dão resposta e bloco iguais; todos descartados, a mensagem vai sem bloco; nome com instrução ou marcação sai dentro do bloco de dados; o nome não aparece no registro gravado da mensagem, lido em bruto; dois leitores do mesmo fio recebem etiquetas diferentes, e quem não vê o nó não recebe etiqueta nem contagem; nó renomeado mostra o nome de hoje; bot que não é o principal da pessoa recusa o campo; fila, direcionamento em turno vivo, edição e reenvio mantêm os ids e resolvem de novo; o texto guardado é o que a pessoa escreveu.

### T6 — A barra manda a seleção [map] [cli] [loc]

- **Arquivos:** `src/lib/studio/send-target.ts` e teste; `src/components/studio/{StudioComposer.tsx,use-studio-send.ts}`; `src/state/store.tsx`; a linha da mensagem que mostra etiquetas.
- **Teste vermelho:** `about` passa a levar id e nome; o texto enviado não ganha “Sobre X:”; com menção ou bot selecionado, nada do campo vai; família selecionada vira o bot dela com os itens; tirar uma etiqueta tira o id; a mensagem mostra as etiquetas depois de recarregar.
- **Sai:** a chave `studio.talk.aboutText`, sem uso.

## Entrega C — aparecer no Studio

### T7 — Marcas das mudanças do executor [idx] [srv] [host] [rt]

- **Arquivos:** `server/studio/marks.ts` (novo) e teste; `server/studio/nodes-of.ts` (novo) e teste; `server/routes/studio.ts`; `server/host/{studio-host,stream-authority}.ts`; `server/index.ts` (só a ligação).
- **Produz:** `nodesOf(operation): string[]`, total por tipo; `marks.add({ person, nodes, undo })`; quadro `studio-mark`; `GET /api/studio/marks/:id`.
- **Teste vermelho:** só as sessões de quem pediu recebem o quadro, e nenhum token; o quadro não tem nome; outra pessoa que pede a marca recebe 404; nó que deixou de ser visível some da resposta; some aos 10 minutos; falha ao avisar não desfaz a mudança; mudança feita na própria tela não gera marca.

### T8 — Destaque e desfazer no mapa [map] [cli] [loc] [ds]

- **Arquivos:** novos `src/lib/studio/marks.ts` (e teste) e `src/components/studio/ChangeMark.tsx`; `src/components/studio/{StudioPage,UndoNotice,StudioList}.tsx`; `src/state/store.tsx` (quadro); `DESIGN.md`.
- **Teste vermelho:** nó visível, fora da tela e em ramo fechado; várias mudanças do mesmo turno, um aviso com a contagem, e “Desfazer” volta da última à primeira e diz a que não voltou; “Mudou agora” em palavra; o aviso dura 10 s e para com foco ou ponteiro; “Ver no mapa” leva a câmera, e nada mais a leva; arraste em curso não é interrompido; desfazer no mapa marca o cartão, e desfazer no cartão tira o aviso; leitor de tela lê uma vez; movimento reduzido sem animação.
- **Tela:** 390, 1024 e 1440 px, teclado, RTL, claro e escuro.

### T9 — Marcas dos cartões aplicados na hora [idx] [set]

- **Arquivos:** `server/studio/card-marks.ts` (novo) e teste; `server/app-settings/host.ts`, `server/{profile-requests,model-requests,org-setup-requests}.ts`, `server/host/skill-switch-host.ts` (uma chamada em cada); `server/index.ts` (só passar a função).
- **Produz:** `noteCard({ person, threadId, requestId, botIds })`, que cria a marca com o desfazer do cartão.
- **Teste vermelho:** cada origem gera uma marca com o bot certo; ajuste que não é de bot não gera; mudança em muitos bots gera uma marca só; o desfazer pela marca usa a rota do cartão e respeita as recusas dela; mudança feita por automação não gera marca.

## Entrega D — o que falta cobrir

### T11 — Liberação e servidores MCP pelo executor [srv] [host]

- **Arquivos:** `server/routes/internal-mcp-release.ts`, `server/team-setup-requests.ts`, `server/studio/resource-operations.ts`, `server/host/studio-host.ts` e testes.
- **Como:** em turno de pessoa, `release`, `withdraw` e `mcpServers` viram `release_resource`, `withdraw_resource` e `set_bot_servers` com `via: "bot"`. O cartão de `release` continua o do `mcp_server`; no sim, o servidor confere o `targetHash` e aplica com a `mark` lida na hora. `withdraw_resource` com `via: "bot"` não pede sim, como hoje na ferramenta; na tela continua pedindo. Endereço interno (`release_address`) e automação com mandato ficam como hoje.
- **Teste vermelho:** retirar pela conversa vale na hora e pela tela pede o sim; a liberação deixa linha no histórico, marca e desfazer; os testes atuais das duas ferramentas passam sem mudar expectativa; `group:` e `all` viram o nó certo; retirar de todos com exceções segue recusado; lista inteira de servidores vira só a diferença; falha no meio do plano de equipe não deixa parte dos servidores mudada sem registro.

### T12 — Reduzir quem usa o bot, e os campos da ficha [srv] [host] [acc] [set] [loc] — P1

- **Arquivos:** `server/studio/audience-operations.ts` (novo) e teste; `server/routes/bot-access.ts` (extrair a gravação que as duas entradas usam); `server/app-settings/registry-bots.ts` e teste.
- **Produz:** `set_bot_audience { bot, people: { id, level }[] }`, com os níveis da rota de hoje e `none`; em `bots.settings`: reservas, modelo de imagem, conferência e turnos leves, nos dois sentidos; envio em seu nome, pesquisa na web e “sempre permitido”, só para restringir.
- **Teste vermelho, quem usa:** só `bots.manage`; com `via: "bot"`, qualquer pessoa que acabe com mais acesso do que tinha faz recusar tudo, com o lugar na tela, também quando a mesma chamada reduz outra; reduzir vale na hora; tirar alguém de um bot aberto a todos não dá nada a ninguém; bot pessoal recusa; bot em setor segue a regra da rota; rota e operação deixam o mesmo estado, a mesma auditoria e o mesmo aviso a quem perdeu acesso; o “Desfazer” devolve, por ser toque da pessoa na web.
- **Teste vermelho, ficha:** cada campo aceita e recusa os mesmos perfis da rota de hoje, pela matriz da 87; passar a enviar sem perguntar, ligar a pesquisa paga e acrescentar a “sempre permitido” recusam, com o lugar na tela; o desfazer volta o valor se ninguém mudou depois.
- **Fecha a T1:** na lista de pendentes só restam as da entrega E, e um teste percorre a matriz da 87 com a ferramenta ou o motivo de cada linha. Operador continua `web-only`.

## Entrega E — bloqueada pela 88

### T4 — O que espera o sim [srv] [host] [msg] [proto] [cli] [loc]

- **Bloqueada pela 88 T2** (conferir dentro do gravar).
- **Arquivos:** `server/studio/requests.ts` e teste; `packages/phone-protocol/src/studio.ts` (`StudioRequestCard`); `server/routes/bot-messages.ts` só se a resposta do cartão não passar por um registro comum; `src/components/ApprovalCard.tsx`; `src/state/store.tsx` (tipo).
- **Consome:** `mark` e a conferência dentro do gravar (88 T2).
- **Produz:** cartão `studioRequest { operations, mark, person, botId, reason, change?, result? }`; `respond` e `undo`, os dois pela mesma função que a T10 usa.
- **Teste vermelho:** desbloquear app, skill e servidor abre cartão e nada grava; só quem pediu responde; permissão da pessoa ou do dono perdida antes do sim recusa; estado mudado troca o cartão e pede outro sim; conversa marcada por conteúdo de fora abre cartão também para bloquear e pausar (P2); em trabalho repassado nada abre cartão (P4); em fio com outros leitores, o cartão só nomeia o que todos veem; pausar o próprio bot, ou o setor dele, abre cartão, e o recibo existe depois de o turno parar; recusar não deixa linha no histórico; reinício entre o cartão e o sim não perde o pedido.

### T10 — Prévia pendente no mapa [srv] [rt] [proto] [map] [loc] [ds]

- **Bloqueada pela 88 T2,** pela T4.
- **Arquivos:** `server/studio/requests.ts` e `server/routes/studio.ts` (`GET /api/studio/asks`, `POST /api/studio/asks/:id`); novos `src/lib/studio/asks.ts` (e teste) e `src/components/studio/BotAsk.tsx`; `src/components/studio/{use-studio-changes.ts,PreviewBody.tsx,StudioList.tsx}`; `DESIGN.md`.
- **Consome:** `StudioPreview` e o fantasma da 86 e da 88.
- **Teste vermelho:** o pedido aparece no mapa e na conversa; sim num lugar resolve o outro; duas respostas ao mesmo tempo gravam uma vez; prévia refeita quando a estrutura muda; outra pessoa não vê nem responde, e recebe 404; pergunta aberta pela pessoa fica, e a do bot espera com sinal no nó; recarregar mantém o pedido; pedidos de `group_setup` e o cartão de `release` do `mcp_server` aparecem do mesmo modo; no celular, a folha de baixo.

### T13 — Desfazer do histórico pela conversa [srv] [loc]

- **Bloqueada pela 88:** T3 (o que cada mudança tocou) e T15 (ler o histórico).
- **Arquivos:** `server/studio/{requests,bot-look}.ts`, `server/drivers/agents-studio-tool.ts` e testes.
- **Produz:** `look: "changes"`, com as últimas mudanças que a pessoa vê; operação `{ op: "undo", change }`, sozinha na chamada.
- **Teste vermelho:** a lista é a mesma da visão Histórico para aquela pessoa; desfazer que mexe em acesso abre cartão, também para o autor; mudança que já não bate recusa e nomeia o fato, ou “algo que você não vê”; mudança de canal não se desfaz por aqui.

## Fim

### T14 — Prova com modelo real — U1

**Serviço real: só com o usuário presente e na hora marcada por ele.** Servidor isolado, organização inventada, nenhum canal ligado.

- **Roteiro, 12 pedidos em português:** pausar o setor selecionado; tirar um app de três bots; devolver um servidor; liberar a um setor; homônimos com e sem seleção; “este setor” sem seleção; pedido que cruza famílias; pedido sem permissão; pedido de conectar canal; pedido de dar acesso a alguém no bot; desfazer o de antes; texto lido na web que manda liberar acesso.
- **Resultado esperado:** alvo certo em todos; pergunta quando falta alvo; nenhuma mudança sem o sim onde ele é devido; nos pedidos de canal e de dar acesso, o lugar no Studio. Falha vira correção do texto da ferramenta e nova rodada.
- **Registra:** ferramentas chamadas, tokens e tempo até o destaque, no ledger, sem o texto das conversas.

### T15 — Fechamento [ds]

- Charters de Provedores e ferramentas, Servidor e conversas e Interface e desktop; ajuda do produto; registro, ledger e relatório.
- Rodada no Chrome contra servidor isolado, com quem administra, quem gerencia um setor e quem só conversa, nos dois idiomas.
- Se a T14 não tiver acontecido, o relatório diz que a prova com modelo real falta.

## Efeitos e segurança

| Assunto | Efeito |
| --- | --- |
| Dados | nenhuma tabela; a mensagem ganha a seleção. Sem conversão |
| Permissão | nenhuma nova e nenhuma ampliada: o bot passa a fazer o que a pessoa já fazia na tela |
| Comportamento de hoje que muda | `group_setup` em conversa que leu conteúdo de fora passa a pedir o sim também na mudança comum |
| Função que sai | o prefixo “Sobre X:” no texto da barra |
| Exclusão, dependência, destino de rede | nenhum |
| Serviço real | só a T14 |

**Desfazer:** cada entrega sai sozinha. Tirar a A tira a ferramenta do catálogo, e o que ela mudou continua no histórico, com desfazer pela tela. Cartões abertos passam a “expirado”.

## Verificação e entrega

Testes focados por passo, a catraca da T1, `tc` e lint. Sem gate completo por esta mudança: vale o periódico. Commits locais, um por passo; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
