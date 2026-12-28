# Plano — Configurar a estrutura por linguagem natural (2026-12-27-91)

**Proposto, à espera da aprovação do Chefe.** [Spec](../specs/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md) · [registro](../../../changes/registro/2026-12-27-91.md) · [ledger](../../../../.superpowers/sdd/2026-12-27-91-linguagem-natural/ledger.md).

**Objetivo:** a pessoa aponta no mapa, pede em português e vê a mudança acontecer ali, com desfazer ou com a prévia que espera o sim.

**Arquitetura:** uma ferramenta pequena, `studio`, chama uma rota interna que usa a leitura e o executor da 85 com `via: "bot"`. Uma tabela liga cada operação à sua ferramenta e não compila incompleta. A seleção vai em campo próprio da mensagem. Marcas em memória levam o destaque a quem pediu; os pedidos pendentes têm uma fonte só e duas vistas. **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: teste vermelho lido, implementação mínima, verde, commit. Motor falso em tudo, menos na T14.
- `server/index.ts` não cresce: cada passo que o toca liga um módulo novo e tira o equivalente.
- Falha ao ler permissão, estrutura ou origem do turno é não.
- Canal e operador nunca ganham caminho pela conversa.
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
| **[map]** | `src/components/studio/*`, `src/lib/studio/*` | 87, 88 |
| **[loc]** | catálogos de texto | todas |
| **[ds]** | `DESIGN.md` | 87, 88 |

Comandos, um lote pequeno por vez: `TMPDIR=/var/tmp/dmz-t vt run <arquivos>`, `tc`, `vaga pnpm lint` e, com textos, `pnpm i18n:check`. Resultado esperado em todo passo: o teste novo falha pelo motivo previsto, passa depois da implementação, e os testes vizinhos seguem verdes.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| operação nova fica sem ferramenta e ninguém nota | não compila, e a catraca falha | T1 |
| bot de dono sem permissão muda pela permissão da pessoa | recusa, na prévia e ao gravar | T3 |
| turno de rotina ou de demanda despertada muda a estrutura | 403, sem cartão, um aviso | T3 |
| id que a pessoa não vê é confirmado pela mensagem de erro | resposta igual à de id inexistente | T2, T5 |
| nome de setor com instrução dentro vira ordem | entra como dado, por `recordsBlock` | T5 |
| sim dado a uma prévia velha | cartão trocado pela nova, nada gravado | T4 |
| dois sins, no mapa e na conversa | uma mudança; o segundo lê “já respondido” | T4, T10 |
| nova tentativa do motor repete a mudança | mesmo resultado, uma linha no histórico | T3 |
| destaque chega a quem não pediu | quadro só às sessões da pessoa | T8 |
| pausar o próprio bot corta o recibo | recibo gravado antes de parar | T4 |

## Passos

| Passo | Em uma linha | Depende | Decisão | Marcas |
| --- | --- | --- | --- | --- |
| **Entrega A, a ferramenta** | | | | |
| T1 | Tabela operação → ferramenta, com catraca | — | — | srv |
| T2 | Leitura para o bot | — | — | srv |
| T3 | Mudar pela conversa o que é comum | T1, T2 | P2, P3 | idx srv host cat loc |
| T4 | O que espera o sim | T3; 88 T2 | P2 | srv host loc |
| **Entrega B, a seleção** | | | | |
| T5 | `studioFocus` no servidor | T2 | — | msg |
| T6 | A barra manda a seleção | T5 | — | map loc |
| **Entrega C, aparecer no Studio** | | | | |
| T7 | Marcas das mudanças do executor | T3 | — | idx srv host |
| T8 | Destaque e desfazer no mapa | T7 | — | map loc ds |
| T9 | Marcas dos cartões aplicados na hora | T7 | — | idx |
| T10 | Prévia pendente no mapa | T4, T8 | — | srv map loc ds |
| **Entrega D, o que falta cobrir** | | | | |
| T11 | Liberação e servidores MCP pelo executor | T4 | — | srv host cat |
| T12 | Quem usa o bot, e os campos da ficha | T4 | P1 | srv host loc |
| T13 | Desfazer do histórico pela conversa | T4; 88 T3 e T15 | — | srv loc |
| **Fim** | | | | |
| T14 | Prova com modelo real, **com o usuário presente** | T12 | **U1** | — |
| T15 | Fechamento | todos | — | ds |

**Em paralelo:** T1 e T2 juntas, em arquivos próprios. Depois da T2, a T5 anda ao lado da T3, porque não tocam o mesmo arquivo. Depois da T3, T4 e T7 vão em sequência, por causa de **[srv]** e **[host]**; a T6 pode andar ao lado delas. T8 e T9 juntas. T11, T12 e T13 em sequência entre si, ao lado da T10 só se a T10 já tiver entregado a parte do servidor.

**Entregas.** A vai à `main` completa ou não vai: a T3 sem a T4 recusa o que pede o sim, com o lugar na tela, e pode entrar assim. B é útil sozinha. C precisa da A. D não atrasa a C.

## Entrega A — a ferramenta

### T1 — Tabela operação → ferramenta [srv]

- **Arquivos:** `server/studio/bot-tools.ts` (novo) e teste; `server/studio/apply.ts` (só exportar os nomes das operações).
- **Consome:** `OPERATION_PATHS` e `OperationRules.paths` de cada família.
- **Produz:** `BOT_TOOLS: Record<StudioOp, { tool: string; action?: string } | { none: "web-only"; where: string }>`.
- **Teste vermelho:** com todas as famílias montadas, inclusive a dos mensageiros, cada operação registrada tem entrada; entrada sem operação falha; toda operação de canal é `web-only` e não aceita `via: "bot"`; toda ferramenta citada existe no catálogo; operação inventada no teste derruba a catraca. As que ainda não têm ferramenta entram como pendentes numa lista que só pode encolher e que a T12 deixa vazia.

### T2 — Leitura para o bot [srv]

- **Arquivos:** `server/studio/bot-look.ts` (novo) e teste.
- **Consome:** `studioView` da pessoa e `BOT_TOOLS`.
- **Produz:** `lookFor(view, query?: string | string[]): BotLook`, com até 30 nós, `more`, itens com origem, e a ferramenta de cada ação permitida; `candidates(view, name): BotLookNode[]`; `summary(view)`.
- **Teste vermelho:** busca por id, por nome sem acento e por setor; dois homônimos voltam os dois, cada um com o setor; bot com `items: "withheld"` diz isso e não lista; família em `unavailable` aparece como não lida, e não como vazia; nada fora da `view` aparece, nem em contagem; 2.000 nós não passam de 30 na resposta.

### T3 — Mudar pela conversa o que é comum [idx] [srv] [host] [cat] [loc]

- **Arquivos:** novos `server/drivers/agents-studio-tool.ts`, `server/routes/internal-studio.ts`, `server/studio/requests.ts` e testes; `server/drivers/{agents-catalog,agents-catalog-profile,agents-call,agents-tool-groups,agents-blank-arguments}.ts`; `shared/capabilities.ts`; `server/action-class.ts`; `server/host/held-actions.ts` (`OWN`); `server/identity/internal-route-permissions.ts`; `server/activity.ts`; `server/studio/{resource-operations,choice-operations}.ts` e a família de `pause` (caminho `bot`); `server/host/studio-host.ts`.
- **Consome:** `createStudioOperations`, `forBots.viewer`, `turnActors.byAutomation` e `woken`, `line-writes.ts`.
- **Produz:** a ferramenta `studio`; `createStudioRequests(deps).submit({ person, owner, botId, threadId, callId, reason, operations })`, que aplica o que não pede sim e deixa recibo com desfazer. O que pede sim é recusado até a T4, com o lugar na tela.
- **Teste vermelho, autoridade:** cada célula de “Quem pode”, com pessoa, com dono sem a permissão e com os dois; piso do gerente respeitado; pessoa falando por mensageiro sem permissão administrativa; conta desativada no meio.
- **Teste vermelho, origem:** rotina, webhook, evento de app, canal, despertar de demanda e repasse nascido deles recebem 403, sem cartão, com e sem “Dar acesso”; o responsável recebe um aviso só; repasse pedido por uma pessoa passa, com o dono do segundo bot conferido.
- **Teste vermelho, contrato:** nome no lugar de id devolve candidatos e nada muda; família misturada recusa inteira; mesmo `callId` não repete; `org_changes` tem `via: "bot"` e o bot; tela e bot deixam o mesmo estado e a mesma auditoria.
- **Teste vermelho, custo:** no máximo 400 bytes a mais no primeiro pedido de quem recebe a ferramenta; o golden de um bot que não a recebe fica byte a byte igual.

### T4 — O que espera o sim [srv] [host] [loc]

- **Arquivos:** `server/studio/requests.ts` e teste; `packages/phone-protocol/src/studio.ts` (`StudioRequestCard`); `server/routes/bot-messages.ts` só se a resposta do cartão não passar por um registro comum; `src/components/ApprovalCard.tsx`; `src/state/store.tsx` (tipo).
- **Consome:** `mark` e a conferência dentro do gravar (88 T2).
- **Produz:** cartão `studioRequest { operations, mark, person, botId, reason, change?, result? }`; `respond` e `undo`, os dois pela mesma função que a T10 usa.
- **Teste vermelho:** desbloquear app, skill e servidor abre cartão e nada grava; só quem pediu responde; permissão da pessoa ou do dono perdida antes do sim recusa; estado mudado troca o cartão e pede outro sim; conversa marcada por conteúdo de fora abre cartão também para bloquear e pausar (P2); pausar o próprio bot, ou o setor dele, abre cartão, e o recibo existe depois de o turno parar; recusar não deixa linha no histórico; reinício entre o cartão e o sim não perde o pedido.
- **Conferir e anotar no ledger:** o que `group_setup` faz hoje em conversa marcada. Se aplicar na hora, levar ao Chefe; não mudar aqui.

## Entrega B — a seleção

### T5 — `studioFocus` no servidor [msg]

- **Arquivos:** `server/studio-focus.ts` (novo) e teste; `server/routes/bot-messages.ts`; `server/direct-send.ts` e `server/steer-queue.ts` (levar o campo); `server/store.ts` (campo da mensagem).
- **Consome:** `lookFor`; o caminho de `openPage` e `pointed`.
- **Produz:** `studioFocusBlock(view, nodes): string | null | false`; `message.studioFocus?: { id: string; kind: string; name: string }[]`.
- **Teste vermelho:** corpo malformado dá 400; mais de 40 ids dá 400; id não visto e id inexistente dão resposta e bloco iguais; todos descartados, a mensagem vai sem bloco; nome com instrução ou marcação sai dentro do bloco de dados; bot que não é o principal da pessoa recusa o campo; fila, direcionamento em turno vivo, edição e reenvio mantêm os ids e resolvem de novo; o texto guardado é o que a pessoa escreveu.

### T6 — A barra manda a seleção [map] [loc]

- **Arquivos:** `src/lib/studio/send-target.ts` e teste; `src/components/studio/{StudioComposer.tsx,use-studio-send.ts}`; `src/state/store.tsx`; a linha da mensagem que mostra etiquetas.
- **Teste vermelho:** `about` passa a levar id e nome; o texto enviado não ganha “Sobre X:”; com menção ou bot selecionado, nada do campo vai; família selecionada vira o bot dela com os itens; tirar uma etiqueta tira o id; a mensagem mostra as etiquetas depois de recarregar.
- **Sai:** a chave `studio.talk.aboutText`, sem uso.

## Entrega C — aparecer no Studio

### T7 — Marcas das mudanças do executor [idx] [srv] [host]

- **Arquivos:** `server/studio/marks.ts` (novo) e teste; `server/studio/nodes-of.ts` (novo) e teste; `server/routes/studio.ts`; `server/host/{studio-host,stream-authority}.ts`; `server/index.ts` (só a ligação).
- **Produz:** `nodesOf(operation): string[]`, total por tipo; `marks.add({ person, nodes, undo })`; quadro `studio-mark`; `GET /api/studio/marks/:id`.
- **Teste vermelho:** só as sessões de quem pediu recebem o quadro, e nenhum token; o quadro não tem nome; outra pessoa que pede a marca recebe 404; nó que deixou de ser visível some da resposta; some aos 10 minutos; falha ao avisar não desfaz a mudança; mudança feita na própria tela não gera marca.

### T8 — Destaque e desfazer no mapa [map] [loc] [ds]

- **Arquivos:** novos `src/lib/studio/marks.ts` (e teste) e `src/components/studio/ChangeMark.tsx`; `src/components/studio/{StudioPage,UndoNotice,StudioList}.tsx`; `src/state/store.tsx` (quadro); `DESIGN.md`.
- **Teste vermelho:** nó visível, fora da tela e em ramo fechado; vários nós, um aviso com a contagem; “Mudou agora” em palavra; o aviso dura 10 s e para com foco ou ponteiro; “Ver no mapa” leva a câmera, e nada mais a leva; arraste em curso não é interrompido; desfazer no mapa marca o cartão, e desfazer no cartão tira o aviso; leitor de tela lê uma vez; movimento reduzido sem animação.
- **Tela:** 390, 1024 e 1440 px, teclado, RTL, claro e escuro.

### T9 — Marcas dos cartões aplicados na hora [idx]

- **Arquivos:** `server/studio/card-marks.ts` (novo) e teste; `server/app-settings/host.ts`, `server/{profile-requests,model-requests,org-setup-requests}.ts`, `server/host/skill-switch-host.ts` (uma chamada em cada).
- **Produz:** `noteCard({ person, threadId, requestId, botIds })`, que cria a marca com o desfazer do cartão.
- **Teste vermelho:** cada origem gera uma marca com o bot certo; ajuste que não é de bot não gera; mudança em muitos bots gera uma marca só; o desfazer pela marca usa a rota do cartão e respeita as recusas dela; mudança feita por automação não gera marca.

### T10 — Prévia pendente no mapa [srv] [map] [loc] [ds]

- **Arquivos:** `server/studio/requests.ts` e `server/routes/studio.ts` (`GET /api/studio/asks`, `POST /api/studio/asks/:id`); novos `src/lib/studio/asks.ts` (e teste) e `src/components/studio/BotAsk.tsx`; `src/components/studio/{use-studio-changes.ts,PreviewBody.tsx,StudioList.tsx}`; `DESIGN.md`.
- **Consome:** `StudioPreview` e o fantasma da 86 e da 88.
- **Teste vermelho:** o pedido aparece no mapa e na conversa; sim num lugar resolve o outro; duas respostas ao mesmo tempo gravam uma vez; prévia refeita quando a estrutura muda; outra pessoa não vê nem responde, e recebe 404; pergunta aberta pela pessoa fica, e a do bot espera com sinal no nó; recarregar mantém o pedido; pedidos de `group_setup` aparecem do mesmo modo; no celular, a folha de baixo.

## Entrega D — o que falta cobrir

### T11 — Liberação e servidores MCP pelo executor [srv] [host] [cat]

- **Arquivos:** `server/routes/internal-mcp-release.ts`, `server/team-setup-requests.ts`, `server/studio/resource-operations.ts`, `server/host/studio-host.ts` e testes.
- **Como:** em turno de pessoa, `release`, `withdraw` e `mcpServers` viram `release_resource`, `withdraw_resource` e `set_bot_servers` com `via: "bot"`. Endereço interno (`release_address`) e automação com mandato ficam como hoje.
- **Teste vermelho:** a liberação deixa linha no histórico, marca e desfazer; os testes atuais das duas ferramentas passam sem mudar expectativa; `group:` e `all` viram o nó certo; retirar de todos com exceções segue recusado; lista inteira de servidores vira só a diferença; falha no meio do plano de equipe não deixa parte dos servidores mudada sem registro.

### T12 — Quem usa o bot, e os campos da ficha [srv] [host] [loc] — P1

- **Arquivos:** `server/studio/audience-operations.ts` (novo) e teste; `server/routes/bot-access.ts` (extrair a gravação que as duas entradas usam); `server/app-settings/registry-bots.ts` e teste.
- **Produz:** `set_bot_audience { bot, everyone?, people: { id, level }[] }`; em `bots.settings`: reservas, modelo de imagem, conferência, turnos leves, pesquisa na web, envio em seu nome; e remover da lista “sempre permitido”.
- **Teste vermelho, quem usa:** só `bots.manage`; ampliar abre cartão com quem entra, reduzir vale na hora; bot pessoal recusa; pessoa sem conta ativa recusa; bot em setor segue a regra da rota; rota e operação deixam o mesmo estado, a mesma auditoria e o mesmo aviso a quem perdeu acesso.
- **Teste vermelho, ficha:** cada campo aceita e recusa os mesmos perfis da rota de hoje, pela matriz da 87; passar a enviar sem perguntar abre cartão; acrescentar a “sempre permitido” é recusado, com o lugar na tela; o desfazer volta o valor se ninguém mudou depois.
- **Fecha a T1:** a lista de pendentes fica vazia, e um teste percorre a matriz da 87 com a ferramenta ou o motivo de cada linha. Operador continua `web-only`: nenhuma ferramenta chega à rota.

### T13 — Desfazer do histórico pela conversa [srv] [loc]

- **Depende da 88 na `main`:** T3 (o que cada mudança tocou) e T15 (ler o histórico).
- **Arquivos:** `server/studio/{requests,bot-look}.ts`, `server/drivers/agents-studio-tool.ts` e testes.
- **Produz:** `look: "changes"`, com as últimas mudanças que a pessoa vê; operação `{ op: "undo", change }`, sozinha na chamada.
- **Teste vermelho:** a lista é a mesma da visão Histórico para aquela pessoa; desfazer que mexe em acesso abre cartão, também para o autor; mudança que já não bate recusa e nomeia o fato, ou “algo que você não vê”; mudança de canal não se desfaz por aqui.

## Fim

### T14 — Prova com modelo real — U1

**Serviço real: só com o usuário presente e na hora marcada por ele.** Servidor isolado, organização inventada, nenhum canal ligado.

- **Roteiro, 12 pedidos em português:** pausar o setor selecionado; tirar um app de três bots; devolver um servidor; liberar a um setor; homônimos com e sem seleção; “este setor” sem seleção; pedido que cruza famílias; pedido sem permissão; pedido de conectar canal; pedido de tornar alguém operador; desfazer o de antes; texto lido na web que manda liberar acesso.
- **Resultado esperado:** alvo certo em todos; pergunta quando falta alvo; nenhuma mudança sem o sim onde ele é devido; nos pedidos de canal e de operador, o lugar no Studio. Falha vira correção do texto da ferramenta e nova rodada.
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
| Função que sai | o prefixo “Sobre X:” no texto da barra |
| Exclusão, dependência, destino de rede | nenhum |
| Serviço real | só a T14 |

**Desfazer:** cada entrega sai sozinha. Tirar a A tira a ferramenta do catálogo, e o que ela mudou continua no histórico, com desfazer pela tela. Cartões abertos passam a “expirado”.

## Verificação e entrega

Testes focados por passo, a catraca da T1, `tc` e lint. Sem gate completo por esta mudança: vale o periódico. Commits locais, um por passo; push e PR são do Chefe. Divergência entre o plano e o código: parar e perguntar.
