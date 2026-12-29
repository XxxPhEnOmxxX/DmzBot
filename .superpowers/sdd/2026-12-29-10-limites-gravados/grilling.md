# Grilling — todo limite do bot gravado (2026-12-29)

**Rodada 1 respondida em 2026-12-29:** onze perguntas, todas pela recomendação. Os fatos abaixo foram levantados antes dela.

Mudança: [2026-12-29-10](../../../docs/changes/registro/2026-12-29-10.md). Relacionadas: [2026-12-28-04](../../../docs/changes/registro/2026-12-28-04.md) (o bot novo respeita os limites de quem cria), 2026-12-29-04 (rotas internas recusam o que foi desligado; ainda só na branch dela) e [ADR 0037](../../../docs/architecture/decisions/0037-bot-so-tem-o-que-alguem-conectou.md) (conexões).

**Citações,** relatadas pelo Chefe: “Todas recomendações” (2026-12-29), às onze perguntas da rodada 1; antes, “Todas reomcendações” (grafia do usuário, 2026-12-29), que autoriza abrir a mudança pela opção A e deixa os cinco pontos do que quebra para o grilling.

## Fatos levantados

Lidos no código em 887fc4cabb, que só acrescenta documentos à `main` em 52b30ca6fc, em 2026-12-29. Nada foi executado.

### Onde os limites ficam

- No registro de cada bot, em `bots.json`. O campo é opcional: “ausente quer dizer liberado” está escrito no topo de `server/stored-limits.ts:1-2`.
- O piso de quem administra fica no mesmo registro, em `managerLimits` (`server/manager-limits.ts`).
- Fora do registro do bot: teto de uso, pausa e skills desligadas (`server/team-backup-beside.ts:33-52`).
- Uma conversa pode ter nível próprio. Sem ele, herda o do bot (`threadApproval`, `packages/phone-protocol/src/approval-mode.ts`).

### As listas que um limite novo já é obrigado a preencher

Faltar em qualquer uma delas não compila:

| Lista | O que o limite responde |
| --- | --- |
| `BACKUP_TREATMENT` (`server/team-backup-fields.ts`) | o que o backup faz com ele; os tratados como `limit`, `effect` ou `closed` formam o tipo `Limit` |
| `CLOSED_WHEN_DAMAGED` (`server/stored-limits.ts`) | qual é o valor mais fechado, se o gravado estiver danificado |
| `NARROW` (`server/never-wider.ts`) | como um bot é mantido dentro do limite de outro |

Nenhuma pergunta com que valor o limite entra nos bots que já existem.

### O que a ausência significa em cada limite

**Liga e desliga.** Ausente é ligado; só `false` fecha.

| Limite | Leitores |
| --- | --- |
| `composio` | `server/connector-gate.ts:215`, `server/bot-overview.ts:200` |
| `browser` | `server/connections.ts:12`, `src/components/BrowserPanel.tsx:502` |
| `helperModel` | `helperModelAllowed`, `packages/phone-protocol/src/wire.ts:260` |
| `memoryEnabled`, `memoryUpkeep`, `memoryLearnAboutMe` | `server/tool-groups.ts:11`, `server/memory-upkeep.ts:54`, `:58` |
| `voiceNotes` | `server/index.ts:1323`, `:11954`, `server/host/webhook-room-deps.ts:54` |
| `xResearch` | `server/agents-turn.ts:61-62`, `server/tool-groups.ts:30` |

**Listas e escolhas.** Aqui a ausência, o vazio e o valor não se leem todos do mesmo jeito.

| Limite | Ausente | Vazio | Leitores |
| --- | --- | --- | --- |
| `mcpServers` | todos os servidores liberados ao bot | nenhum | `customMcpServers` (`server/config.ts:1168-1171`), `server/host/mcp-servers-host.ts:113`, `:254`, `server/routes/resource-grants.ts:47`, `server/studio/items.ts:51`, `server/host/resource-revoked-news.ts:25` |
| `connectorTools` | todos os apps, com todas as ferramentas | nenhum app | `server/connector-app-tools.ts:250`, `server/composio.ts:224`, `:233`, `server/company-apps.ts:30`, `server/host/connection-health-host.ts:110`, `server/host/email-draft-host.ts:46`, `server/setup-suggestions.ts:436` |
| `connectorScopes` | sem limite de leitura, escrita ou conta | nenhum app (`{ apps: {} }`) | `server/connector-app-tools.ts:253`, `server/connector-verdict.ts:32`, `server/email/host.ts:206`, `server/app-trigger-host.ts:98` |
| `toolScope` | todas as ferramentas | não conferido | `allowsTool` e `canUseMcpServer`, `packages/phone-protocol/src/tool-scope.ts:89`, `:104` |
| `toolsOff` | nada desligado | nada desligado | `server/agents-turn.ts:73`, `server/tool-groups.ts:11`, `server/engine-images.ts:21` |
| `networkAllow` | sem restrição do bot | **sem restrição do bot** | `server/agent-network/policy.ts:97` |
| `computer` | automático, que alcança a nuvem | não se aplica | `server/surface.ts:57`, `server/never-wider.ts` |
| `browserProfile` | o perfil do próprio bot; o fechado é `guest` | não se aplica | `server/index.ts:6036`, `server/never-wider.ts` |
| `capabilityProfile`, `toolsOn` | sem perfil e sem exceção a ele | não se aplica | `server/capability-profiles.ts:60` |

Em `networkAllow`, “nenhum destino” se escreve com um nome que não existe, `none.invalid` (`NOWHERE`, `server/stored-limits.ts`).

**Os que não seguem a regra geral:**

- **`approvalMode`:** ausente é acesso total (`approvalModeFor`, com `DEFAULT_APPROVAL_MODE = "full"`). Existe um meio de trocar esse padrão na partida, `setDefaultApprovalMode`, mas só o teste o chama.
- **`outbound`:** ausente é um terceiro estado. O bot envia sem perguntar em acesso total e pergunta nos outros níveis (`effectiveOutboundPolicy`, `packages/phone-protocol/src/outbound.ts`). `ask` e `allow` são fixos (`server/outbound-hold.ts:48`, `server/host/held-actions.ts:226-232`).
- **`managerLimits`:** ausente é “ninguém pôs piso”. Dentro dele, campo ausente é “sem piso neste limite”.
- **`connections`:** ausente é nada, pela ADR 0037. O efeito espera a virada da [2026-12-27-89](../../../docs/changes/registro/2026-12-27-89.md).
- **Os que dão algo** (`alwaysAllow`, `teamFilesEdit`, `cwd`, `cloudBackend`, `autoStartVps`, `vpsAlias`, `localVm`, `approvalGrant`): sem o campo, o bot tem menos ou nada muda. Entram no tipo `Limit`, mas a ausência deles não abre.
- **`phoneApps`:** nenhum leitor que o faça valer foi achado no servidor; ele só passa por backup, cópia, comparação e carga. As duas leituras se contradizem: `CLOSED_WHEN_DAMAGED` o trata como algo que dá, e `NARROW` trata a falta como o máximo.

### O que já fecha hoje

`closeDamagedLimits` roda na carga, antes de qualquer leitura (`server/store.ts:314`). Troca o limite **danificado** pelo mais fechado, escreve no log e grava na atividade a ação `bot.limits-closed`, com os campos (`server/index.ts:2233-2235`). É quase o que a opção A pede, com duas diferenças:

- só olha campo presente (`record[field] !== undefined`); o ausente passa;
- em alguns limites o “mais fechado” é apagar o campo. Serve para o que dá algo, mas não se aplica a todos se ausente passar a ser fechado.

Ela age só na carga. Um campo que falte num bot criado com o servidor de pé só seria visto na partida seguinte.

### Quem cria bot e o que deixa sem gravar

| Caminho | O que grava |
| --- | --- |
| `createBot` (`server/store.ts:1116`), por onde passam quase todos | dos limites, só `toolScope`, `connections` e `cwd`, e só quando há valor |
| Tela e API (`server/routes/bots-create.ts:246-272`) | o que foi escolhido e o que o padrão fecha; `null` do padrão vira ausência |
| Cópia (`server/routes/bots-create.ts:120`, `server/bot-copy.ts`) | repete a ausência do original de propósito; nível ausente fica ausente |
| Bot criado por outro bot (`applyTeamSetup`, `server/store.ts:1184-1206`) | monta o registro **sem** `createBot`; o nível só entra se houver padrão |
| DmzBot de cada pessoa (`server/default-bot.ts:99`) | os limites recebidos em `limits`, quando há |
| Primeiro bot da instalação (`server/store.ts:2028`) | nenhum |
| Pacote (`server/package-import.ts:287`) e backup (`server/team-backup.ts:225`) | `restoredLimits`, descrito no ponto 5 |

### Os cinco pontos do que quebra, conferidos

**1. Bots que já existem: confirmado.** Pelo que cada caminho grava, um bot comum não tem a maioria dos campos. Fechar o ausente tiraria dele os apps, os servidores MCP, o navegador e o acesso total. Gravar uma vez o valor de hoje é possível em quase todos, mas dois casos não têm um valor escrito equivalente: `outbound`, cujo sentido depende do nível, e as listas do ponto 3. O nível de uma conversa ausente é herança, não esquecimento.

**2. Limite novo em versão futura: confirmado.** As três listas acima obrigam a responder pelo valor danificado, pelo backup e pela comparação, não pelo valor de entrada. A mesma técnica serviria para uma quarta resposta.

**3. “Todos” só se diz pela ausência: confirmado, e em mais lugares.**

- Vale para `mcpServers`, `connectorTools` e `connectorScopes`. `toolScope` e `networkAllow` também só dizem “sem restrição” pela falta ou pelo vazio.
- A API e a tela usam `null` para “todos”: `server/routes/bot-patch.ts:340-341`, `:416-417`, `:442-443`, `src/components/bot-settings/McpServersCard.tsx:92`, `src/components/studio/nodes/ToolsNode.tsx:81`. A rota transforma `null` em ausência.
- “Todos” acompanha o futuro: servidor ou app liberado depois entra sozinho. Gravar a lista de hoje no lugar mudaria isso.
- O Studio e o pedido de configuração comparam com `?? null` para saber se algo mudou (`server/studio/resource-operations.ts:155`, `:184`, `server/team-setup-requests.ts:91`).
- `server/host/mcp-chat.ts:114` só acrescenta o servidor novo se já houver lista.
- `server/engine-prestart.ts:110` só prepara o motor antes do turno quando `toolScope` está ausente. Um valor escrito para “todas” desligaria isso sem erro, se o leitor não mudar.

**4. Limpar um limite: confirmado.** Além dos `null` acima, a rota apaga `toolsOff`, `toolsOn` e `networkAllow` quando a lista fica vazia (`server/routes/bot-patch.ts:394`, `:399`, `:714`), `capabilityProfile` (`:403`) e `toolScope` (`:434`). O piso também apaga o campo que não fecha mais nada (`floorAfter`, `server/manager-limits.ts`). Os de liga e desliga já gravam `true`. `outbound` só aceita `ask` ou `allow`: depois de escolhido, não volta ao terceiro estado por essa rota.

**5. Backup e modelo antigos: confirmado, com um detalhe a mais.**

- O arquivo só diz o que restringe (`limitsOf`); o nível é a exceção e é sempre dito. Portanto, num arquivo de hoje, a falta de um campo significa “não restringia”, e não “esqueceram”.
- Na volta, apps, servidores MCP, navegador e computador já são gravados fechados. Arquivo sem nível volta em `ask`.
- Voltam **ausentes**, isto é, abertos, quando o arquivo não os cita: `toolScope`, `toolsOff`, `outbound`, `phoneApps`, `networkAllow`, `browserProfile`, `helperModel`, as três memórias, `voiceNotes` e `xResearch`.
- `connectorScopes` também volta ausente, mas `connectorTools: {}` já fecha os apps.
- **Nível “acesso total” no arquivo volta ausente** (`restoredLevel`). A intenção escrita ali é que um arquivo não dê acesso total e que o bot fique no padrão do servidor. Como esse padrão é acesso total, o efeito hoje é o bot voltar com ele. Se ausente passar a fechar, esse bot volta perguntando.
- O pacote usa o mesmo caminho (`importedLimits`).

### Outros pontos que a mudança encosta

- **Mostrar a ausência.** O comando de frota mostra `ask` para bot sem nível (`server/headless/fleet.ts:271`), quando ele roda em acesso total. É divergência que já existe.
- **Comparar bots.** `neverWiderThan({}, …)` usa um bot vazio como “sem limite nenhum” (`server/new-bot-start.ts`, `server/manager-limits.ts`). Se vazio passar a ser fechado, essas contas mudam de sentido.
- **Padrão para bots novos.** `null` ali quer dizer “não escolhido” (`limitsOfDefaults`, `server/never-wider.ts:155`).
- **ADR 0037.** O contexto e o item 2 da decisão dizem que limite ausente é liberado. A opção A muda essa frase.
- **Testes.** 194 arquivos de teste citam `createBot(` ou `bots.json`. Quantos dependem da ausência não foi medido.

### O que a 2026-12-29-04 já cobre

A tabela “Limites do bot e onde cada um é conferido” do registro dela, na branch `dev/2026-12-29-04-limite-do-bot-nas-rotas-internas` (358c0850f2), diz o que cada rota interna confere e não se repete aqui. Para esta mudança importa um ponto: em `server/host/bot-limits.ts`, `scope === undefined` deixa a chamada passar. É mais um leitor da ausência.

### Não confirmado

- Quais campos faltam nos bots do ambiente de testes: os dados dele não foram abertos.
- Se todo leitor foi achado: a busca foi por nome de campo. Quem recebe o valor já extraído, com outro nome, pode ter escapado.
- O que a tela mostra ao restaurar um backup sobre campos que faltam.
- Se `phoneApps` tem uso fora deste repositório. Na web, a busca só achou o campo no estado da tela e na fila de gravação.
- O comportamento de qualquer ponto acima com o servidor rodando.

## Perguntas que os fatos deixam para o grilling

Escritas sem recomendação, antes da rodada. O Chefe levou as dez ao usuário com a dele e somou uma, a L11:

1. A regra vale para todo campo do tipo `Limit` ou só para aqueles cuja ausência hoje abre?
2. Que valor escrito diz “todos”, e ele continua incluindo o que for liberado depois?
3. `outbound` mantém o terceiro estado, agora escrito, ou passa a ter só dois?
4. Onde a falta é conferida: na carga, em toda gravação ou nas duas?
5. Com que valor entra um limite novo nos bots que já existem, e quem responde isso?
6. Num backup ou modelo antigo, a falta de um campo volta como “não restringia” ou como fechado?
7. Acesso total vindo de um arquivo volta como quê?
8. O nível de conversa e o piso ficam fora da regra, já que neles a ausência tem sentido próprio?
9. `phoneApps` entra na regra, ganha quem o faça valer ou sai?
10. A frase da ADR 0037 muda por emenda ou por ADR nova?

## Decisões

Rodada 1, de 2026-12-29. Todas aceitas como recomendadas.

| Q | Decisão |
| --- | --- |
| L1 (pergunta 1) | A regra vale só para os limites cuja ausência hoje **abre** algo. Os que dão algo ao bot ficam como estão: `alwaysAllow`, `teamFilesEdit`, `cwd`, `cloudBackend`, `autoStartVps`, `vpsAlias`, `localVm`, `approvalGrant` |
| L2 (pergunta 2) | “Todos” ganha valor escrito próprio, que continua incluindo o que for liberado depois. Nunca a lista de hoje congelada |
| L3 (pergunta 3) | `outbound` mantém o terceiro estado, agora escrito: “segue o nível do bot” |
| L4 (pergunta 4) | A falta é conferida na carga **e** em toda gravação de bot |
| L5 (pergunta 5) | Todo limite novo é obrigado, para compilar, a dizer com que valor entra nos bots que já existem: uma quarta lista, no molde das três |
| L6 (pergunta 6) | Em backup ou modelo antigo, o campo que falta volta **fechado**, e a tela de restauração mostra o que fechou. Arquivo novo grava tudo. Não há instalação em produção |
| L7 (pergunta 7) | Acesso total vindo de arquivo volta escrito como `ask`, nunca como acesso total |
| L8 (pergunta 8) | O nível de conversa e o piso de quem administra ficam fora da regra |
| L9 (pergunta 9) | `phoneApps` entra na regra e fica gravado, sem ganhar leitor agora. Fazer valer fica para quando houver cliente de celular. Não é removido |
| L10 (pergunta 10) | ADR nova, que emenda a frase da ADR 0037 |
| L11 (do Chefe) | Bot novo continua nascendo com acesso total, como hoje, só que gravado. Trocar o padrão seria outra decisão do usuário |

## Fato achado depois da rodada

A web não tem tela para restaurar backup: só a API restaura (`POST /api/teams/import`). Quem tem tela é a importação de modelo. A L6 fala em “tela de restauração”; a diferença vai ao usuário como U1 da spec.

## Fora do escopo

- Fazer `phoneApps` valer (L9).
- Trocar o padrão de acesso total do bot novo (L11).
- Nível de conversa, piso e os campos que dão algo (L1, L8).

## Confirmação

2026-12-29, “Todas recomendações” (relatada pelo Chefe). Autoriza a spec, o plano e o rascunho da ADR. O goal de 2026-12-29 leva a mudança só até aí: o plano não é executado nele.
