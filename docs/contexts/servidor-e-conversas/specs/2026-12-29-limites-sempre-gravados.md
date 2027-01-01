# Spec — Todo limite do bot fica gravado, e o que faltar vale como fechado (2026-12-29-10)

> **Descartada pelo usuário em 2027-01-01** ([decisão](../../../changes/registro/2026-12-29-10.md#decisões)). Fica como histórico: nada daqui foi executado.

**Aprovada pelo Chefe em 2026-12-29,** por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), com D1 a D7. U1 e U2 seguem com o usuário. Grilling: [rodada 1, respondida em 2026-12-29](../../../../.superpowers/sdd/2026-12-29-10-limites-gravados/grilling.md) (L1 a L11). Registro: [2026-12-29-10](../../../changes/registro/2026-12-29-10.md). Plano: [2026-12-29-limites-sempre-gravados](../plans/2026-12-29-limites-sempre-gravados.md). ADR: [0040](../../../architecture/decisions/0040-limite-do-bot-sempre-gravado.md), proposta.

Fatos do código lidos em 887fc4cabb e conferidos com a `main` em ed138fea48, sem execução. **O goal de 2026-12-29 vai só até a spec e o plano:** nada daqui é executado nele.

## Objetivo e experiência

Hoje um limite que não está gravado no bot vale como liberado, e nível de aprovação não gravado vale como acesso total. Se um caminho do código esquece um campo, o bot abre e ninguém sabe.

Depois desta mudança:

- todo bot tem cada limite gravado, aberto ou fechado;
- se um limite faltar, vale o mais fechado, e a Atividade diz qual bot e qual limite;
- “alguém deixou aberto” e “ninguém disse” deixam de ser a mesma coisa;
- quem cria e usa bots não nota nada: o que nasce aberto hoje continua nascendo aberto, agora escrito, inclusive o acesso total (L11).

**Critérios de sucesso.** Um caminho de criação ou gravação que esqueça um limite produz um bot fechado e um aviso, nunca um bot aberto. Na primeira partida com a versão nova, nenhum bot ganha nem perde nada. Um limite novo não compila sem dizer com que valor entra nos bots que já existem.

## Escopo

**Entra:** os 20 limites da tabela abaixo; o valor escrito de “todos”, “automático” e “segue o nível”; todos os leitores e gravadores; a carga; backup, modelo e pacote; o aviso; a tela de importar modelo; a catraca; a ADR.

**Fica fora:**

- os que dão algo ao bot, cuja falta já fecha: `alwaysAllow`, `teamFilesEdit`, `cwd`, `cloudBackend`, `autoStartVps`, `vpsAlias`, `localVm`, `approvalGrant` (L1), e também `toolsOn`, que só abre exceção ao perfil, e `connections` (ADR 0037);
- o nível próprio de uma conversa e o piso de quem administra, em que a falta tem sentido próprio (L8);
- fazer `phoneApps` valer: ele só passa a ser gravado (L9);
- trocar o acesso total como padrão de bot novo (L11);
- teto de uso, pausa e skills desligadas, que não ficam no registro do bot;
- o arquivo de equipe do comando de frota (`server/headless/team-file.ts`): nele, o que falta é “não peço nada”, e quem grava é a rota.

## Design

### 1. Os limites e os valores escritos (L1, L2, L3, L9)

| Limite | Aberto, escrito | Mais fechado |
| --- | --- | --- |
| `approvalMode` (`autoApprove` acompanha) | `full` | `ask` |
| `outbound` | `{ policy: "allow" }`; o de hoje sem valor passa a `{ policy: "level" }`, “segue o nível do bot” | `{ policy: "ask" }` |
| `mcpServers` | `"all"` | `[]` |
| `connectorTools` | `"all"` | `{}` |
| `connectorScopes` | `"all"` | `{ apps: {} }` |
| `toolScope` | `"all"` | `{ allow: [] }` |
| `networkAllow` | `"all"` | `["none.invalid"]` |
| `phoneApps` | `"all"` | `{}` |
| `toolsOff` | `[]` | todas as capacidades |
| `capabilityProfile` | `"none"`, sem perfil | `"none"`, com `toolsOff` em todas |
| `computer` | `"auto"` | `"off"` |
| `browserProfile` | `"own"`, o perfil do bot | `"guest"` |
| `composio`, `browser`, `helperModel`, `memoryEnabled`, `memoryUpkeep`, `memoryLearnAboutMe`, `voiceNotes`, `xResearch` | `true` | `false` |

- **“Todos” acompanha o futuro.** Servidor, app ou ferramenta liberado depois entra sozinho. Nunca se grava no lugar dele a lista do dia.
- **Lista vazia passa a querer dizer uma coisa só.** Em `networkAllow`, a rota grava `"all"` quando recebe lista vazia, como a tela de hoje espera; no disco, vazia é ilegível e fecha.
- **`outbound` com três valores** se comporta como hoje: `level` envia livre em acesso total e pergunta nos outros níveis.
- **Perfil perdido** já fecha assim na carga; a falta passa a fechar igual, porque ninguém sabe o que ele desligava.
- Nenhum perfil de capacidades ou de navegador pode se chamar `none` ou `own`.

### 2. Um leitor só

As perguntas sobre limites ficam num módulo de `packages/phone-protocol`, usado pelo servidor e pela web: o que o bot pode usar deste servidor MCP, deste app, desta conta, desta ferramenta, deste destino; se tal chave está ligada; qual o lugar e o perfil. A resposta para valor ausente é a fechada. Ninguém mais compara o campo com ausente.

**A fronteira do turno não muda.** Para o motor, `turn.toolScope` ausente continua sendo “sem seleção”. Quem monta o turno traduz `"all"` para isso, e a falta para “nenhuma ferramenta”. O mesmo vale para o que `server/composio.ts` recebe. Assim os drivers e a preparação do motor antes do turno (`server/engine-prestart.ts:110`) seguem iguais.

**Na web, ausente pode ser “você não vê isto”.** O servidor retira parte dos campos de quem não edita o bot (`CONFIG_ONLY_FIELDS`). A tela trata a falta como “não informado”, e não como fechado nem aberto.

**Conjunto de limites não é bot.** `neverWiderThan({}, limites)` usa `{}` como “bot sem limite nenhum”. Passa a usar um bot aberto, escrito por extenso. Num *conjunto de limites* (padrão do administrador, piso, criador), campo ausente continua querendo dizer “não restringe isto”. O tipo dos dois deixa de ser o mesmo.

### 3. Onde a falta é conferida (L4)

- **Em toda gravação de bot.** Antes de ir para o disco, o limite que falta é preenchido com o fechado, na memória e no disco. Vale também para o caminho que monta o registro sem `createBot` (`applyTeamSetup`), para a atualização parcial que traz o campo como indefinido e para a mudança feita direto no registro.
- **Na carga,** antes de qualquer leitura, junto do fechamento dos danificados.

A atualização parcial que apaga um limite nunca passa pelo estado aberto: o valor fechado entra antes de a memória mudar. Fechar por falta não impede a gravação nem derruba o servidor.

**Aviso.** A ação `bot.limits-closed`, que já existe para o danificado, ganha o motivo: danificado ou faltando. Uma linha por bot e gravação, com os nomes dos campos, sem valores. O log do servidor diz o mesmo.

### 4. Bots que já existem e limites futuros (L5)

Uma quarta lista, no molde de `BACKUP_TREATMENT`, `CLOSED_WHEN_DAMAGED` e `NARROW`, diz com que valor cada limite entra num bot que ainda não o conhece. Limite sem resposta não compila. Para os 20 de hoje, a resposta é o que a falta significa hoje.

**Como a carga distingue “ainda não conhecia” de “esqueceram”:** cada bot guarda `limitsWritten`, a lista dos limites que já teve gravados.

| O campo falta e | Vale | Aviso |
| --- | --- | --- |
| o nome não está em `limitsWritten` | o valor de entrada | nenhum |
| o nome está em `limitsWritten` | o mais fechado | sim |
| `limitsWritten` existe e é ilegível | o mais fechado | sim |

Bots do ambiente de testes passam pela primeira linha uma vez, na primeira carga, e ficam gravados. É o mesmo mecanismo do limite futuro: não há número de versão nem passo de migração.

`limitsWritten` é escrito só pela gravação de bots. Não vai para a web, backup, modelo nem cópia. Quem cria o bot diz cada limite por escrito, também os abertos: nada os completa por ele, e no bot novo o que falta fecha.

Valores de entrada que pedem cuidado: o nível sai da mesma conta de hoje, com o campo antigo `autoApprove`; `networkAllow` vazia vira `"all"`; nível concedido pela metade segue revogado como hoje.

### 5. Limpar um limite

Tirar uma restrição grava o valor aberto. As rotas passam a responder e aceitar os valores escritos. `null`, que a tela e o Studio usam hoje como “todos”, continua aceito na entrada e é gravado como `"all"`. `outbound` ganha caminho de volta para `level`. O desfazer do Studio e do histórico repõe o valor anterior, inclusive `"all"`. O piso continua apagando o que não fecha mais nada (L8).

`applyTeamSetup` hoje apaga `mcpServers` que não seja lista (`server/store.ts:1220`), o que perderia o `"all"`. Essa linha sai.

### 6. Backup, modelo e pacote (L6, L7)

- **Arquivo novo diz tudo:** cada limite que viaja vai escrito, aberto ou fechado.
- **Arquivo antigo:** o limite que falta volta fechado. Um arquivo feito antes desta mudança só dizia o que restringia. Por isso um bot sem restrição volta dele com as capacidades, a memória e a rede desligadas. É a escolha da L6: não há instalação em produção.
- **Acesso total no arquivo volta como `ask`,** escrito (L7). Hoje volta sem valor, que é acesso total.
- **`allow` em `outbound` volta como `level`:** um arquivo não dá a um bot o direito de enviar sem perguntar. É o efeito de hoje.
- Apps, servidores MCP, navegador e computador continuam voltando fechados.
- **Modelos que acompanham o produto** são regravados no formato novo, com todos os limites escritos. Nenhum deles chega com limite fechado por falta.
- **Quem importa vê o que fechou,** por bot: na resposta da API e na tela de importar modelo, antes de confirmar e depois.
- **Atualização de pacote** continua só tirando. Valor aberto num pacote novo não é restrição e não abre nada no bot da pessoa.
- Arquivo com um valor que esta versão não conhece é recusado, como hoje.

## Os cinco pontos do que quebra

| Ponto | Resposta | Requisito |
| --- | --- | --- |
| 1. Bots que já existem | valor de hoje gravado uma vez, na carga | R4 |
| 2. Limite novo em versão futura | quarta lista e `limitsWritten` | R5 |
| 3. “Todos” só dito pela ausência | valor escrito e leitor único | R1, R2 |
| 4. Limpar um limite | grava o aberto; `null` aceito na entrada | R6 |
| 5. Backup e modelo antigos | volta fechado, e quem importa vê | R7, R8 |

## Interfaces e UX

- **Importar modelo** (`src/components/ImportDialog.tsx`): **D2**. A prévia que já existe ganha, por bot, a lista do que vai chegar fechado, com o nome que o limite tem na ficha. Depois de adicionar, o aviso atual diz quantos bots chegaram com algo fechado. Reusa a prévia e o aviso; nenhum componente novo. Sem nada fechado, a tela é a de hoje.
- **Restaurar backup:** a web **não tem** tela para isso. Só a API restaura (`POST /api/teams/import`), e a resposta ganha `closed`: bot e campos. Ver U1.
- **Atividade:** **D1**. O texto de `bot.limits-closed` fala hoje em “danificados no disco” e passa a ter duas formas.
- **Ficha do bot e Studio:** **D0** no aspecto. Mostram o mesmo de hoje, lido do valor escrito.
- Textos em todos os idiomas de `src/locales`. Teclado, leitor de tela, 1440 e 390 px, nas duas aparências.

## Segurança e operação

- A mudança só fecha. Nenhum caminho novo abre um bot, e o bot não alcança `limitsWritten`.
- **Falta total:** se um erro apagasse os limites de todos os bots, todos fechariam. É o comportamento pedido; a Atividade mostra os nomes.
- **Voltar o código à versão anterior:** ela não conhece `"all"` e trata o valor como danificado, isto é, fechado. Não abre, mas fecha bots. Desfazer pede restaurar a cópia do servidor feita antes.
- Sem dependência, serviço ou provedor novo. Um bot travado por falta de limite que trabalhe sozinho para e pede aprovação; o aviso é o que o torna visível.

## Verificação

| R | Requisito | A | Aceitação |
| --- | --- | --- | --- |
| R1 | Valores escritos | A1 | Para cada um dos 20, o aberto escrito dá o mesmo alcance que a falta dava antes, e o fechado não alcança nada |
| R1b | “Todos” acompanha o futuro | A1b | Bot com `"all"`: servidor MCP e app liberados depois ficam disponíveis; com lista, não |
| R2 | Falta fecha em todo leitor | A2 | Para cada limite e cada leitor do inventário, bot sem o campo é recusado ou não vê o recurso |
| R2b | Leitor novo por ausência é reprovado | A2b | Código que compare um desses campos com ausente, fora do módulo, reprova a catraca |
| R3 | Conferência em toda gravação | A3 | Caminho de teste que esquece cada campo, um a um, em criação, `applyTeamSetup`, atualização parcial e mudança direta no registro: grava fechado, avisa uma vez e nunca passa pelo aberto |
| R3b | Aviso sem conteúdo | A3b | A linha traz bot, campos e motivo; nenhum valor |
| R4 | Bots existentes não mudam | A4 | Dados gravados pela versão anterior, com e sem cada campo: depois da carga, a ferramenta, o app, o destino e o nível que o turno leva são idênticos; nenhum aviso; a segunda carga não grava nada |
| R5 | Limite futuro | A5 | Limite fictício sem valor de entrada não compila; com ele, os bots existentes o recebem sem aviso, e o mesmo campo apagado depois fecha com aviso |
| R6 | Limpar grava aberto | A6 | Cada gesto que hoje apaga o campo deixa o valor aberto no disco; desfazer repõe o anterior |
| R7 | Arquivo antigo fecha | A7 | Backup, modelo e pacote sem cada campo voltam com ele fechado; arquivo novo de um bot aberto volta igual no que viaja |
| R7b | Arquivo não dá acesso total nem envio livre | A7b | `full` volta `ask`; `allow` volta `level` |
| R7c | Modelos do produto completos | A7c | Um teste percorre todos os modelos que acompanham o produto e importa cada um: nenhum traz limite faltando, e nenhum bot chega com limite fechado por falta |
| R8 | Quem importa vê | A8 | Prévia, aviso e resposta da API listam os mesmos bots e campos; sem nada fechado, não aparecem |
| R9 | Bot novo como hoje | A9 | Tela, conversa, DmzBot pessoal, primeiro bot, cópia e bot criado por bot: mesmo alcance de antes, com os 20 campos gravados e acesso total onde havia |
| R10 | O que ficou fora não muda | A10 | Conversa sem nível herda; piso sem campo não restringe; os que dão algo seguem ausentes, sem aviso |
| R11 | Quem não edita não é enganado | A11 | Pessoa sem direito de ver a configuração não vê o bot como fechado nem como aberto |

## Decisões do Chefe

Aceitas em 2026-12-29.

| Nº | Decisão | Motivo |
| --- | --- | --- |
| D1 | `toolsOn` fica fora da regra; `capabilityProfile` entra, com `"none"` | a falta do primeiro fecha; a do segundo abre o que o perfil desligava |
| D2 | `limitsWritten` por bot, e não um número de versão | distingue o esquecido do ainda desconhecido, por campo, e serve aos dois casos |
| D3 | `null` continua aceito na entrada, nunca gravado nem respondido | evita quebrar a tela no meio da troca; o disco fica com um sentido só |
| D4 | `allow` vindo de arquivo volta `level` | é o efeito de hoje, e segue a L7 |
| D5 | O tipo do bot no servidor passa a exigir os 20 campos | o compilador acha o caminho de criação que esquece; a conferência na gravação pega o resto |
| D6 | O contrato do turno com os motores não muda | a troca fica num lugar, e nenhum driver é tocado |
| D7 | `setDefaultApprovalMode` sai | só o teste o usa, e o padrão deixa de ser lido pela falta |

## Do usuário

Pontos que as onze respostas não cobrem. O padrão vale até a resposta e não bloqueia a execução.

| Nº | Pergunta | Recomendação | Padrão até a resposta |
| --- | --- | --- | --- |
| U1 | A L6 pede que a tela de restauração mostre o que fechou, mas a web não tem tela para restaurar backup: hoje é só pela API. Criar essa tela? Efeito da L6 a saber: o bot sem restrição que vem de arquivo antigo, inclusive modelo da comunidade, volta com capacidades, memória e rede desligadas | Não nesta mudança: é funcionalidade nova, com trilha própria. A tela de importar modelo, que existe, mostra | A resposta da API lista; a tela de modelo mostra |
| U2 | O DmzBot pessoal que fechar por falta aparece na Atividade, que é de quem administra. A pessoa dona também deve ser avisada? | Sim, com uma linha na ficha do bot dela, porque só ela pode notar que ele parou | Só a Atividade e o log, como no danificado hoje |

## Inventário dos leitores

Lido por busca de nome de campo; a catraca (R2b) é o que garante que nenhum fica de fora. “Módulo” é o leitor único da seção 2. A linha é a da `main` em ed138fea48.

| Limite | Quem lê a ausência hoje | Troca |
| --- | --- | --- |
| `mcpServers` | `server/config.ts:1171`, `server/host/mcp-servers-host.ts:113`, `:254`, `server/host/resource-revoked-news.ts:25`, `server/studio/items.ts:51`, `server/routes/resource-grants.ts:47`, `server/routes/mcp-servers.ts:24`, `server/routes/internal-mcp.ts:241`, `:453`, `:560`, `server/new-bot-start.ts:62`, `server/share.ts:292`, `server/package-export.ts:545`, `server/package-import.ts:369` | módulo: “este servidor é do bot?” |
| `mcpServers`, comparação e desfazer | `server/studio/resource-operations.ts:155`, `:184`, `:243`, `server/team-setup-requests.ts:91`, `:345` | os `?? null` saem; compara e repõe o valor escrito |
| `mcpServers`, acréscimo | `server/host/mcp-chat.ts:114` | em `"all"` não faz nada, por escolha escrita; em lista, acrescenta; na falta, fechado |
| `connectorTools` | `server/connector-app-tools.ts:250`, `server/composio.ts:224`, `:233`, `server/company-apps.ts:30`, `server/bot-overview.ts:204`, `server/setup-suggestions.ts:436`, `server/email/host.ts:76`, `:207`, `server/host/connection-health-host.ts:110`, `server/host/email-draft-host.ts:46`, `server/host/team-connections-host.ts:518`, `server/host/resource-revoked-news.ts:26`, `server/studio/items.ts:52`, `server/retired-apps.ts:22`, `server/inherited-apps.ts:33`, `server/index.ts:11990`, `:12085`, `:12115-12117`, `packages/phone-protocol/src/app-triggers.ts:197` | módulo: “este app, com quais ferramentas?” e “há recorte de apps?” |
| `connectorScopes` | `server/connector-app-tools.ts:253`, `server/connector-verdict.ts:32`, `server/connector-gate.ts:222`, `:257`, `server/app-trigger-host.ts:98`, `server/email/host.ts:75`, `:206`, `server/host/app-suggestions.ts:89`, `server/host/connection-health-host.ts:109`, `server/host/connector-cards.ts:42`, `server/routes/resource-grants.ts:57-59`, `server/studio/choice-operations.ts:88`, `server/retired-apps.ts:20`, `app-triggers.ts:198` | módulo: “que nível e que contas neste app?” |
| `toolScope` | `server/chat-apps-mcp.ts` (seis leituras), `server/connector-gate.ts:215`, `:299`, `server/agents-bridge-switch.ts:300`, `server/engine-images.ts:67`, e `scope === undefined` em `server/host/bot-limits.ts` da 2026-12-29-04 | módulo traduz: `"all"` para sem seleção, falta para nenhuma. `bot-limits.ts` recebe já traduzido |
| `toolScope` no turno | `server/engine-prestart.ts:110`, `server/drivers/*` | **não mudam** (D6); o teste prova que `"all"` ainda prepara o motor antes |
| `toolsOff`, `capabilityProfile` | `server/tool-groups.ts:11`, `server/agents-turn.ts:73`, `server/connections.ts:19`, `server/engine-images.ts:21`, `:67`, `server/capability-profiles.ts:60`, `:69`, `server/bot-capabilities.ts:70`, `server/host/lead-turn.ts:27`, `server/host/conversation-capabilities.ts:139`, `server/app-settings/registry-bots.ts:91`, `:116-120` | módulo: “o que está desligado?” |
| `networkAllow` | `server/agent-network/policy.ts:97`, `server/host/agent-network.ts:86`, `server/routes/agent-network.ts:41-42`, `server/app-settings/registry-network.ts:53`, `:103-118`, `server/routes/bot-patch.ts:713-714` | módulo: “há lista? este destino está nela?” |
| `outbound` | `packages/phone-protocol/src/outbound.ts` (`effectiveOutboundPolicy`), `server/outbound-hold.ts:38`, `:48`, `server/host/held-actions.ts:226-229`, `server/host/agent-link-turns.ts:111`, `server/host/mandate-host.ts:74` | `rule === undefined` vira `policy === "level"`; falta é `ask` |
| `approvalMode` | `packages/phone-protocol/src/approval-mode.ts:102`, `server/headless/fleet.ts:271` (2026-12-29-14), `server/bot-copy.ts:94` | falta é `ask`; a herança da conversa (`:58`) não muda |
| `computer` | `server/surface.ts:57`, `server/index.ts:6542`, `:12545`, `server/host/cloud-computer-reset-asks.ts:36`, `server/routes/computer-frames.ts:41`, `server/headless/fleet.ts:102`, `server/headless/team-apply.ts:87` | falta é `off`; automático é `"auto"`. O `undefined` de um **plano** de turno não é o campo e fica |
| `browserProfile` | `server/bot-browser-profile.ts`, `server/index.ts:2298`, `:6036`, `:9751`, `server/profile-requests.ts:211`, `:307`, `:410-413`, `:492-493` | módulo: `"own"` para a sessão do bot |
| chaves de liga e desliga | `server/agents-turn.ts:56-62`, `server/tool-groups.ts:11`, `:30`, `server/memory-upkeep.ts:54`, `:58`, `server/connections.ts:12`, `server/bot-overview.ts:200`, `:219`, `server/connector-gate.ts:215`, `server/host/connector-cards.ts:40`, `server/host/webhook-room-deps.ts:54`, `server/index.ts:1323`, `:1928`, `:2376-2387`, `:6484`, `:6496`, `:6672`, `:8056`, `:8338-8376`, `:11954`, `server/headless/team-apply.ts:94`, `:526`, `helperModelAllowed` | `!== false` vira “está ligado?”, que só aceita `true` |
| todos, comparação | `server/never-wider.ts`, `server/manager-limits.ts`, `server/bot-copy.ts`, `server/new-bot-start.ts`, `server/team-backup-fields.ts` | bot escrito por extenso de um lado, conjunto de limites do outro |
| web | `src/lib/bot-app-access.ts`, `src/lib/place.ts`, `src/components/bot-settings/` (`McpServersCard`, `CapabilitiesCard`, `MemorySection`, `ToolSelectionCard`, `AccessSection`, `PermissionsSection`, `useBotSettingsDerived`, `app-limits`), `src/components/studio/nodes/` (`ToolsNode`, `AppModal`, `MemoryNode`, `MemoryUpkeep`), `src/components/studio/card/` (`AloneBlock`, `ApprovalRows`), `src/components/bot-panel/`, `AppGrantPrompt`, `BrowserPanel`, `BrowserProfilesManager`, `ComputerPanel`, `PluginsPanel`, `VoiceSettings`, `SimpleVpsChoices`, `room-panel/MemoryPage`, `settings/CapabilityProfilesSettings`, `src/state/store.tsx:1975`, `src/state/bot-patch-queue.ts` | módulo, com a falta como “não informado” |

**Quem grava a ausência:** `server/store.ts:1116-1161` (`createBot`), `:1200-1220` (`applyTeamSetup`), `:1317` (`patchBot`); `server/routes/bots-create.ts:247-268`; `server/routes/bot-patch.ts:341`, `:394-403`, `:417`, `:434`, `:443`, `:714`; `server/bot-copy.ts`; `server/default-bot.ts:99`; `server/team-backup-fields.ts` (`restoredLimits`, `restoredLevel`); `server/stored-limits.ts` (o danificado que hoje é apagado: `toolScope`, `capabilityProfile`, `phoneApps`).

## Riscos

- **Leitor que escape** e leia `"all"` como lista: `"all".includes(nome)` não quebra e responde errado. Resposta: o tipo não deixa chamar sem distinguir, e o módulo é o único que distingue.
- **Entrada nos bots existentes errada** fecharia ou abriria todos de uma vez. Resposta: A4 compara o que o turno leva, antes e depois, com dados gravados pela versão anterior.
- **Modelos de fora** feitos antes chegam muito fechados. Aceito na L6; a prévia mostra antes de adicionar.
- **Testes** que montam bots incompletos: 194 arquivos citam `createBot(` ou `bots.json`. Quantos quebram não foi medido. Resposta: um construtor de bot de teste, aberto por extenso.
