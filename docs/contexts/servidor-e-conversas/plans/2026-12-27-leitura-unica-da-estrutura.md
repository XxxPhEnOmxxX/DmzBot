# Plano — leitura única da estrutura e operações para tela e bot (2026-12-27-85)

Mudança [2026-12-27-85](../../../changes/registro/2026-12-27-85.md). [Spec](../specs/2026-12-27-leitura-unica-da-estrutura.md). **Aprovado pelo usuário em 2026-12-27:** “Todas recomendações”, com as decisões P1 a P5 da spec.

**Objetivo:** uma leitura da estrutura recortada por pessoa e um executor de operações usado pela tela e pelo bot.

**Arquitetura:** `server/studio/` compõe as funções que já respondem às telas e guarda o executor extraído de `server/org-setup-requests.ts`. O contrato fica em `packages/phone-protocol/src/studio.ts`. Sem tela.

**Regras de todas as fatias:** TypeScript sem dependência nova. Teste vermelho antes, com a saída lida. `server/index.ts` não cresce: rota em `server/routes/`, montagem numa linha que já existe. `packages/phone-protocol/src/wire.ts` está no limite de linhas: tipo novo em arquivo próprio, e o quadro entra numa linha que já existe. Texto novo em `en.json` e `pt-br.json` (`pnpm i18n:check`). Nada no agente de IA de fora. Verificação: testes dos arquivos tocados e dos que os importam, um lote pequeno por vez, `pnpm typecheck` e `pnpm lint`. Commits `feat(servidor-e-conversas): … (2026-12-27-85)`.

Marcas: **[idx]** `server/index.ts`; **[rp]** `server/identity/route-permissions.ts`; **[loc]** catálogos de texto; **[db]** `server/identity/db.ts`.

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F1 contrato | — | — |
| F2 nós e lugares | F1 | — |
| F3 itens e origem | F1 | — |
| F4 ligações, automações e canais | F1 | — |
| F5 rota e paridade | F2, F3, F4 | idx rp |
| F6 ao vivo | F5 | idx |
| F7 executor extraído | — | — |
| F8 ganhos e perdas | F7 | loc |
| F9 tabelas e arranjo | F1; a 82 na `main` e o aviso do Chefe | db |
| F10 rotas de operação e desfazer | F5, F8, F9 | idx rp loc |
| F11 recurso, bloqueio e pausa | F10 | loc |
| F12 bot | F10 | — |
| F14 cenário grande dentro do alvo | F5 | — |
| F13 medição e fechamento | todas | — |

**Em paralelo:** depois da F1, as F2, F3 e F4 não dividem arquivo; a F7 pode começar no primeiro dia, junto da F1. Depois da F10, a F11 e a F12 rodam juntas se a F11 for a única a tocar os catálogos. F5, F6 e F10 montam no `server/index.ts`: uma por vez.

**Banco de identidade:** a [2026-12-27-82](../../../changes/registro/2026-12-27-82.md) toma a próxima versão do esquema primeiro. A F9 só começa com o aviso do Chefe, e a F10 em diante espera por ela.

## Tarefas

### F1 — Contrato

- **Arquivos:** `packages/phone-protocol/src/studio.ts` (novo), `shared/studio.ts` (reexporta), `shared/studio.test.ts`.
- **Produz:** os tipos da spec (`StudioView`, `StudioNode`, `StudioPlace`, `StudioItem`, `StudioLink`, `StudioAction`), `nodeId(kind, id)`, `parseNodeId(text)` e `studioViewSchema` (zod).
- **Teste vermelho:** `nodeId("bot", "a:b")` volta igual por `parseNodeId`; um `kind` desconhecido passa no esquema; o exemplo dos canais cabe sem campo novo: um canal sob um setor, ligado a dois bots, com seis permissões como itens da ligação, um grupo de conversa em `state: "pending"` e um canal em `state: "down"`.

### F2 — Nós e lugares

- **Arquivos:** `server/studio/structure.ts` e `structure.test.ts` (novos).
- **Consome:** `OrgHost.view(key)`, `VisibleSet`, a projeção de bots de `/api/bots`, `BotHolds.state()`.
- **Produz:** `readStructure(viewer: StudioViewer, deps: StructureDeps): Pick<StudioView, "root" | "nodes" | "places">`, com `StudioViewer = { person: string; auth: RequestAuth; visible: VisibleSet }`.
- **Teste vermelho:** bot sem grupo fica sob `company`; pessoa em dois grupos é um nó com dois lugares; grupo cujas pessoas não vêm em `org.view` não ganha nó de pessoa; bot pessoal fica sob o dono e não existe para outra pessoa; bot que a pessoa não vê não está em `nodes`, em `places` nem em texto nenhum do JSON; grupo arquivado não sai; `can` de `move_bot` traz o motivo quando não pode.

### F3 — Itens e origem

- **Arquivos:** `server/studio/items.ts` e `items.test.ts` (novos); `server/routes/resource-grants.ts`, `server/routes/bot-skills.ts` e `server/routes/bot-memory.ts` só para exportar a função que hoje está dentro da rota, com os testes atuais sem alteração.
- **Produz:** `readItems(viewer, deps): { items: StudioItem[]; withheld: ReadonlySet<string> }`, onde `withheld` traz os ids dos bots cujos itens a pessoa não vê, e `originOf(botId, resource, deps): StudioItem["origin"] & { meaning: StudioItem["meaning"] }`.
- **Teste vermelho:** a tabela "Origem e significado" da spec, linha a linha; liberado a todos e também direto ao bot sai como próprio; ferramenta liberada ao grupo e fora de `mcpServers` sai `blocked`; o mesmo para app fora de `connectorTools` e skill recusada; skill do grupo pai não aparece no bot do subgrupo (Q854); sem `connectors.manage`, `origin.from` não existe (P3); quem só conversa recebe o bot em `withheld` e nenhum item; endereço e comando de servidor não aparecem no JSON.

### F4 — Ligações, automações e canais

- **Arquivos:** `server/studio/links.ts`, `server/studio/automations.ts` e os testes (novos).
- **Consome:** `linkViews`, `automationView`, `createChannelViews`.
- **Produz:** `readLinks(viewer, deps): StudioLink[]` e `readAutomations(viewer, deps): { nodes: StudioNode[]; places: StudioPlace[]; items: StudioItem[] }`.
- **Teste vermelho:** ligação com uma ponta oculta não sai; rotina em nível de resumo sai com nome e estado e sem instrução; em nível nenhum, não sai; canal de evento com um bot oculto some por inteiro; fluxo que entrega a um bot visível dá item `routed`.

### F5 — Rota e paridade [idx] [rp]

- **Arquivos:** `server/studio/view.ts`, `server/routes/studio.ts`, `server/routes/studio.test.ts`, `server/identity/studio-parity.e2e.test.ts` (novos); `server/identity/route-permissions.ts`; `server/index.ts` (montagem).
- **Produz:** `studioView(viewer, deps): Promise<StudioView>` e `GET /api/studio`. `version` é o SHA-256 da projeção em ordem estável.
- **Teste vermelho, primeiro a paridade:** com motor falso e os perfis dono, administrador, só `org.manage`, só `connectors.manage`, responsável, membro, sem grupo e dono de bot pessoal, todo id e nome da leitura está em alguma resposta que a mesma pessoa recebe das rotas atuais; e cada bot oculto não aparece em nenhum texto.
- **Também:** `If-None-Match` igual dá 304; criar um bot que a pessoa não vê não muda o ETag dela; token de script recebe 403; leitor que lança deixa o nome da família em `unavailable` e o resto da leitura sai.
- **Catracas:** `route-permission-ratchet`, `index-route-ratchet`, `file-size-ratchet`, `get-side-effect-ratchet`.

### F6 — Ao vivo [idx]

- **Arquivos:** `server/studio/live.ts` e `live.test.ts` (novos); `packages/phone-protocol/src/wire.ts` (o quadro, em linha existente); `server/host/stream-authority.ts`; `server/host/org-setup-host.ts`; `server/index.ts` (assinaturas).
- **Produz:** `createStudioLive({ announce }): { changed(): void }`, com janela de 50 ms, ligada às gravações: estrutura, bots, concessões, skills de grupo, pausas, ligações, rotinas e canais.
- **Teste vermelho:** três mudanças seguidas dão um quadro; o quadro só tem `kind`; token não recebe; no servidor isolado, cada gravação da lista emite; bot começar a trabalhar não emite.

### F7 — Executor extraído

- **Arquivos:** `server/studio/operations.ts` e `operations.test.ts` (novos); `server/org-setup-requests.ts` (passa a chamar).
- **Produz:** `createOperations(deps)` com `rehearse(person, operations): Outcome` e `run(person, operations): Outcome`; `Outcome = { lines: string[]; shown: string[]; undo: OrgOperation[]; confirm: boolean; undoable: boolean }`, o que `run` devolve hoje.
- **Primeiro:** rodar `server/org-setup-requests.test.ts`, `server/routes/internal-org.test.ts` e `server/host/org-setup-move.test.ts` e guardar a saída. Depois de mover, passam **sem alteração**.
- **Teste vermelho:** `rehearse` não deixa nada gravado, inclusive quando a segunda operação é recusada; `via: "bot"` numa operação declarada só para a tela é recusada com o código `wrong-path` (uma operação de teste; é o caminho dos canais, N3).

### F8 — Ganhos e perdas [loc]

- **Arquivos:** `server/studio/impact.ts` e `impact.test.ts` (novos); `server/identity/resource-grants.ts` (`losses`, simétrica a `gains`) e o teste dela.
- **Produz:** `losses(botId, from: readonly string[], to: readonly string[]): ResourceKey[]`; `impactOf(viewer, move): { gains: ImpactLine[]; losses: ImpactLine[]; hidden: boolean }`; `ImpactLine = { family: string; meaning: StudioItem["meaning"]; text: string }`.
- **Teste vermelho:** recurso liberado aos dois grupos não é ganho nem perda; liberado direto ao bot não se perde; skill e computador do grupo antigo são perda; coordenador que sai do grupo perde a coordenação; mover um grupo soma os bots abaixo dele; as pessoas saem como grupo, nunca por nome; ligação que quem move não vê dá `hidden: true` e nenhuma linha (P4).

### F9 — Tabelas e arranjo [db]

- **Arquivos:** `server/identity/db.ts` e o teste de migração dele; `server/studio/layout.ts` e `layout.test.ts` (novos).
- **Produz:** `org_layout` e `org_changes` na versão do esquema seguinte à da 82; `createLayout(db)` com `arrange(actor, { node, parent, after, side? })`, `read(): ReadonlyMap<string, Placed>` e `ordered(places, visible): StudioPlace[]`.
- **Teste vermelho:** um banco na versão anterior sobe e mantém os dados; abrir de novo não migra; duas gravações no mesmo nó deixam a última; trocar o pai do nó o manda para o fim; o responsável arruma no ramo dele e é recusado fora; `side` fora dos filhos da empresa é recusado; `after` oculto responde como inexistente; a ordem enviada é contínua entre os visíveis; `arrange` não muda `org_version`, e um desfazer pendente continua valendo.

### F10 — Rotas de operação e desfazer [idx] [rp] [loc]

- **Arquivos:** `server/routes/studio.ts` e o teste; `server/studio/changes.ts` e `changes.test.ts` (novos); `server/identity/route-permissions.ts`; `server/identity/studio-operations.e2e.test.ts` (novo).
- **Produz:** `POST /api/studio/preview`, `/apply` e `/changes/:id/undo`; `recordChange({ by, via, botId?, operations, undo, orgVersion }): string`.
- **Teste vermelho:** a prévia não grava; aplicar sem `mark` o que pede sim dá 409 com a prévia; liberar um recurso ao grupo de destino entre a prévia e o aplicar dá 409 com o ganho novo; mais de 40 operações é recusado; o desfazer devolve, vale uma vez, recusa depois de outra mudança e recusa quem não tem a permissão; a linha guardada não contém o texto do contexto; falha ao gravar o grupo do bot não deixa a mudança registrada como feita.

### F11 — Recurso, bloqueio e pausa [loc]

- **Arquivos:** `server/studio/resource-operations.ts` e o teste (novos); `server/routes/studio.ts`.
- **Consome:** `createResourceRelease.set`, `BotHolds.set`, a gravação de `mcpServers` que o `PATCH` do bot usa.
- **Produz:** `release_resource`, `withdraw_resource`, `set_bot_servers` e `pause`, cada uma sozinha na chamada.
- **Teste vermelho:** liberar pede o sim e diz quais bots ganham; retirar diz quais perdem e quando vale; bloquear uma ferramenta herdada a deixa `blocked` na leitura e não mexe na liberação; desbloquear não dá recurso que não foi liberado; juntar com `move_bot` na mesma chamada é recusado; pausar um grupo aparece nos bots abaixo.

### F12 — Bot

- **Arquivos:** `server/drivers/agents-group-tool.ts`, `server/routes/internal-org.ts`, `server/org-setup-requests.ts` e os testes; `server/identity/studio-operations.e2e.test.ts`.
- **Produz:** `arrange` no esquema que `group_setup` devolve sem operações, sem aumentar o que cada turno carrega; toda mudança aplicada pelo bot grava `org_changes` com `via: "bot"`.
- **Sem pessoa:** o turno continua recusado, com o texto de hoje.
- **Teste vermelho:** a mesma operação pela tela e pelo bot deixa a mesma estrutura, a mesma auditoria e a mesma recusa, mudando só `via`; o bot de um dono sem permissão não passa da autoridade do dono; o mapa aberto recebe o quadro quando o bot muda a estrutura; `group_setup` recusa operação de canal e as preferências do bot pessoal não estão no executor.

### F14 — Cenário grande dentro do alvo

Emenda do Chefe de 2026-12-29, revisável pelo usuário. **O alvo de 300 ms fica:** critério de spec não muda porque a medida veio ruim. Vem antes da F13, que mede o resultado.

- **O que se sabe:** a leitura mediu 224 ms com 300 bots (medida ligada ao #1073) e 1.210 ms de mediana no cenário da 2026-12-29-06, com a correção dela inteira e sem pessoas. Os dois números não foram comparados, e o segundo saiu com a VM em uso.
- **Cenário:** 302 bots, 30 setores com 10 bots cada, 6 servidores de ferramentas e 4 aplicativos liberados a todos, 6 habilidades por bot no disco e uma memória por bot.
- **Passos:**
  1. Rodar os dois cenários na mesma máquina, no mesmo commit e em sequência, com nove leituras cada, anotando a carga da máquina. Dizer o que os separa, tirando um fator por vez.
  2. Perfilar o cenário grande. O perfil já feito aponta habilidades de cada bot (42% do tempo da leitura), origem de cada recurso liberado (20%, quase tudo em perguntar a versão dos setores ao banco a cada item) e vínculos entre agentes (9%).
  3. Cortar do maior para o menor, medindo depois de cada corte.
- **Arquivos:** `server/studio/{view,items,links}.ts`, `server/studio/view.work.test.ts`, `server/studio/view.scale.test.ts` e o que o perfil apontar.
- **Teste vermelho:** cada corte começa por um teto em `server/studio/view.work.test.ts`, que conta leituras de disco e consultas, e não tempo. A paridade da F5, nos oito perfis, segue verde: nenhum corte mostra ou esconde algo.
- **Pronto:** mediana de até 300 ms no cenário grande, com os números e o perfil no relatório.
- **Emenda de 2026-12-31** (usuário: “Todas recomendações”): o alvo vale com 100 bots; o cenário de 302 é informação. Os cortes 6 e 7 ficam de fora se a medida couber no alvo.
- **Se não der:** com o perfil na mão e os cortes feitos, os números vão ao usuário. A saída que a spec já prevê é trazer por ramo os itens dos ramos recolhidos. Ninguém muda o alvo antes disso.

### F13 — Medição e fechamento

- **Arquivos:** `server/studio/view.scale.test.ts` (novo); `docs/contexts/servidor-e-conversas/context.md`; `docs/contexts/identidade-e-acesso/context.md`; registro, ledger e relatório da mudança.
- **Mede:** tempo e tamanho da leitura com 30, 300 e 1.200 nós, contra o alvo da spec. O número vai para o relatório; o teste guarda só o tamanho, que não oscila com a máquina. Acima do alvo, parar e voltar à spec (itens por ramo).
- **Confere:** a skill `verify-dmz` num servidor isolado: ler como duas pessoas, mover com prévia, desfazer, e o mesmo pelo bot.

## Efeitos e segurança

- **Migração:** só as duas tabelas da F9, autorizadas pelo usuário (P2).
- **Dependências, serviços, provedores reais e subagentes:** nenhum.
- **Git:** branch da mudança; push e pull request conforme o `AGENTS.md`.
- **Conflitos prováveis:** 82 e 81 em `server/identity/db.ts` e `server/index.ts`; 88 em `server/studio/`. Um dono por vez.

## Verificação e entrega

Por fatia: os testes dela, os que importam os arquivos tocados e as catracas citadas. No fim: os e2e de grupos (`org`, `org-access`, `org-power`, `org-journeys`, `org-context`, `visibility-filters`, `lists-parity`, `group-pause`, `group-skills`), `server/resource-grants.e2e.test.ts`, os de `server/agent-links/`, `pnpm typecheck` e `pnpm lint`. O gate completo só com permissão do usuário. Não há tela para conferir: a prova é a paridade da F5 e a rodada da F13.
