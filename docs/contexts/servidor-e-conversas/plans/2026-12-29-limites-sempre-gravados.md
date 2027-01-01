# Plano — Todo limite do bot fica gravado, e o que faltar vale como fechado (2026-12-29-10)

> **Descartada pelo usuário em 2027-01-01** ([decisão](../../../changes/registro/2026-12-29-10.md#decisões)). Fica como histórico: nada daqui foi executado.

**Aprovado pelo Chefe em 2026-12-29,** por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). Spec: [2026-12-29-limites-sempre-gravados](../specs/2026-12-29-limites-sempre-gravados.md). Grilling: [respondido](../../../../.superpowers/sdd/2026-12-29-10-limites-gravados/grilling.md). ADR: [0040](../../../architecture/decisions/0040-limite-do-bot-sempre-gravado.md).

> **Não é executado no goal de 2026-12-29.** O goal leva esta mudança só até a spec e o plano. O código começa quando o Chefe ou o usuário abrir a execução.

**Objetivo:** um limite esquecido fecha o bot e avisa, sem mudar nada para os bots que já existem.

**Arquitetura:** os valores e o leitor único ficam em `packages/phone-protocol/src/limit-values.ts`. O servidor confere a falta na carga e na gravação, em `server/stored-limits.ts` e `server/store.ts`. **Stack:** a do projeto, sem dependência nova.

## Ordem: leitores, gravadores, virada

A `main` fica certa em cada passo porque a falta só passa a fechar no fim:

1. **Leitores** (P1 a P5) aprendem os valores escritos. A falta continua aberta, por uma constante só, dentro do módulo.
2. **Gravadores** (P6 a P9) passam a escrever tudo, e a carga preenche os bots que existem.
3. **Virada** (P10): a constante muda, a falta fecha, e a conferência na gravação liga.

Antes da virada, nada do que o usuário vê muda, fora a importação (P9).

## Restrições globais

- TDD: teste vermelho, implementação mínima, verde, commit. Motor falso; nenhum provedor real.
- `server/index.ts` não cresce: cada passo que o toca extrai pelo menos o que acrescenta. Respeitar o teto dos outros arquivos na catraca de tamanho.
- Código e comentários em inglês; documentos em PT-BR; textos em todos os idiomas de `src/locales`.
- Nenhum gravador escreve `"all"` antes de P1 a P5 na `main`: um leitor antigo o leria errado.
- Nenhum driver muda (D6).
- Antes do código, pôr em dia o [ledger](../../../../.superpowers/sdd/2026-12-29-10-limites-gravados/ledger.md), que já existe.
- **Antes de começar:** a 2026-12-29-04 e a 2026-12-29-14 na `main`; refazer as linhas do inventário da spec sobre a `main` do dia. Combinar com a [89](../../../changes/registro/2026-12-27-89.md), que mexe em `server/connections.ts` e na criação de bots: o melhor é depois da virada dela (T14).
- Verificação pela regra de 29/12: na VM, testes focados, catracas e guardas da área, preflight e `check-context`; typecheck inteiro, build e e2e na ponta do Actions, que só o Chefe dispara.

## Pontos de atenção da revisão

| Falha provável | Resultado esperado | Passo |
| --- | --- | --- |
| `"all".includes("nome")` compila e responde errado | o tipo obriga a distinguir antes | P1 |
| `limitsWritten` gravado antes de o valor estar no registro | os dois na mesma gravação; queda no meio repete a entrada | P8 |
| atualização parcial com o campo indefinido | fecha antes de a memória mudar | P10 |
| `createBot` completa com aberto o que faltou | não completa: exige no tipo, e a gravação fecha | P7, P10 |
| bot criado por bot, com `"all"` herdado do criador | não é apagado por `applyTeamSetup` | P7 |
| pessoa sem direito de ver a configuração | “não informado”, nem fechado nem aberto | P5 |
| conjunto de limites lido como bot, ou o contrário | o tipo separa | P6 |
| dado já gravado com `networkAllow: []` | entra como `"all"`, sem aviso | P8 |
| perfil de navegador ou de capacidades chamado `own` ou `none` | nome recusado | P1 |

## Passos

Marcas de arquivo disputado: **IDX** `server/index.ts`; **ST** `server/store.ts`; **LOC** `src/locales/*`.

| Passo | Em uma linha | Depende | Marcas | Tela |
| --- | --- | --- | --- | --- |
| P1 | Valores escritos, leitor único e catraca com o número de hoje | — | — | D0 |
| P2 | Leitores de servidores MCP | P1 | — | D0 |
| P3 | Leitores de apps e contas | P1 | IDX | D0 |
| P4 | Leitores de ferramentas, rede, envio, nível, lugar e chaves | P1 | IDX | D0 |
| P5 | Leitores da web | P1 | — | D0 |
| P6 | Comparação, piso, cópia e padrão com bot por extenso | P2 a P4 | — | D0 |
| P7 | Criar e limpar gravam tudo | P5, P6 | ST | D0 |
| P8 | Carga: quarta lista e `limitsWritten` | P7 | ST IDX | D0 |
| P9 | Backup, modelo e pacote; importação mostra o que fecha | P7 | LOC | D2 |
| P10 | Virada: a falta fecha, com aviso | P8, P9 | ST IDX LOC | D1 |
| P11 | Prova de ponta a ponta, ADR e documentos | P10 | — | D0 |

**Em paralelo:** P2 a P5 entre si, com cuidado em `server/index.ts` (P3 e P4 não ao mesmo tempo); P8 ao lado de P9. O caminho mais longo é P1 → P3 → P4 → P6 → P7 → P8 → P10 → P11.

### P1 — Valores, leitor único e catraca (R1, R2b)

- **Arquivos:** novo `packages/phone-protocol/src/limit-values.ts` e teste; `packages/phone-protocol/src/{wire,outbound,tool-scope}.ts` (tipos e leitura do valor escrito); `server/stored-limits.ts` (os valores novos são legíveis, não danificados); os nomes reservados nos perfis; novo `scripts/testing/limit-absence-ratchet.test.ts`.
- **Produz:** `ALL = "all"`; `WRITTEN_LIMITS`, os 20 nomes; `OPEN: { [L in WrittenLimit]: valor }` e `MOST_CLOSED`; `ABSENT_IS: "open" | "closed"`, uma constante, em `"open"`; `isOn(bot, chave)`, `hasServer(bot, nome)`, `appGrantOf(bot, app)`, `appLevelOf(bot, app)`, `narrowsApps(bot)`, `scopeOf(bot)`, `offOf(bot)`, `networkOf(bot)`, `placeOf(bot)`, `browserProfileOf(bot)`, `sendRuleOf(bot)`.
- **Teste vermelho:** para cada limite, aberto escrito e falta dão a mesma resposta com `ABSENT_IS` aberto, e a falta dá a do mais fechado com ele fechado; valor danificado é o mais fechado; `scopeOf` devolve “sem seleção” para `"all"`; `"level"` se comporta como a falta de hoje nos cinco níveis; perfil `own` ou `none` é recusado.
- **Catraca:** conta, por arquivo, comparação de um dos 20 campos com ausente (`=== undefined`, `== null`, `!== false`, `??`, `?.`, `!campo`), `delete` e atribuição de indefinido. Lista de exceções com número e motivo, no molde de `connection-read-ratchet.test.ts`; o número só desce. O teste conhece os falsos parecidos (`cfg.mcpServers`, `turn.toolScope`, `plan.computer`, `features.browser`).
- **Commit:** `feat(limites): valores escritos e leitor único dos limites do bot (2026-12-29-10)`.

### P2 — Servidores MCP (R1b, R2)

- **Arquivos:** os de `mcpServers` no inventário da spec, com `server/host/mcp-chat.ts`, `server/studio/{items,resource-operations}.ts` e `server/team-setup-requests.ts`, e testes.
- **Teste vermelho:** com `"all"`, servidor liberado depois aparece no turno, na ficha, no Studio e na resposta do bot; com lista, não; com `[]`, nenhum; tirar o primeiro servidor de um bot em `"all"` vira lista, como hoje, e desfazer volta a `"all"`; acrescentar pela conversa em `"all"` não cria lista.
- **Commit:** `refactor(limites): servidores MCP lidos por um lugar só (2026-12-29-10)`.

### P3 — Apps e contas (R1b, R2)

- **Arquivos:** os de `connectorTools` e `connectorScopes` no inventário, e testes.
- **Teste vermelho:** para `"all"`, recorte e nenhum: a lista de ferramentas, a chamada, o rascunho de e-mail, o gatilho de app, a saúde da conexão e a sugestão respondem o mesmo que hoje para falta, recorte e vazio; o código que não se pode inspecionar segue liberado só sem recorte; app liberado depois entra em `"all"`.
- **Commit:** `refactor(limites): apps e contas lidos por um lugar só (2026-12-29-10)`.

### P4 — Ferramentas, rede, envio, nível, lugar e chaves (R2)

- **Arquivos:** os demais do servidor no inventário, com `server/host/bot-limits.ts`, e testes.
- **Teste vermelho:** o turno de um bot com tudo escrito aberto é idêntico ao de um sem campos: prompt, ferramentas, ambiente e contrato do motor; `startsAhead` continua verdadeiro com `"all"`; rota interna deixa passar com `"all"` e recusa sem seleção traduzida como nenhuma; rede com `"all"` segue só a política do servidor; envio em `level` nos cinco níveis; `computer: "auto"` cai no mesmo lugar que a falta.
- **Commit:** `refactor(limites): demais limites lidos por um lugar só (2026-12-29-10)`.

### P5 — Web (R2, R11) — D0

- **Arquivos:** os da web no inventário, `src/lib/bot-config-seen.ts`, e testes.
- **Teste vermelho:** cada tela mostra o mesmo para falta e para aberto escrito; quem não vê a configuração recebe “não informado” e nenhuma chave aparece ligada ou desligada por engano; a tela manda `"all"` só depois de o servidor aceitá-lo, e até lá manda `null`.
- **Conferência:** roteiros de tela da ficha e do Studio sem diferença.
- **Commit:** `refactor(limites): a web lê o valor escrito (2026-12-29-10)`.

### P6 — Comparação, piso, cópia e padrão (R9, R10)

- **Arquivos:** `server/{never-wider,manager-limits,bot-copy,new-bot-start,stored-limits}.ts`, `server/host/bot-floor.ts` e testes.
- **Produz:** `type LimitSet`, em que ausente é “não restringe”; `OPEN_BOT`, no lugar de `{}`.
- **Teste vermelho:** a tabela inteira de casos de hoje, com o bot por extenso, dá o mesmo resultado; `"all"` contra lista dá a lista; lista contra `"all"` fica; piso sem campo não restringe; cópia de bot aberto leva os valores escritos, e cópia por quem não tem confiança continua fechando o mesmo.
- **Commit:** `refactor(limites): bot e conjunto de limites deixam de ser a mesma coisa (2026-12-29-10)`.

### P7 — Criar e limpar gravam tudo (R6, R9)

- **Arquivos:** `server/store.ts` (`createBot`, `applyTeamSetup`, `patchBot`), `server/routes/{bots-create,bot-patch}.ts`, `server/default-bot.ts`, `server/bot-copy.ts`, `server/profile-revision.ts`, `server/studio/resource-operations.ts`, a tela que hoje manda `null`, e testes.
- **Produz:** `openLimits()`, que cada caminho de criação escolhe por escrito; `createBot` exige os limites no tipo e **não** os completa, senão o esquecimento voltaria a abrir; `null` aceito na entrada e gravado como aberto.
- **Antes do passo:** o Chefe faz a cópia do servidor do ambiente de testes. A executora só leva o passo à `main` com o aviso dele de que a cópia existe.
- **Teste vermelho:** cada caminho da R9 grava os 20 campos, com o alcance de antes e acesso total onde havia; `applyTeamSetup` sem padrão grava `full` e mantém o `"all"`; o padrão com `null` grava o aberto; cada gesto de limpar grava o aberto; `outbound` volta a `level`; desfazer repõe.
- **Commit:** `feat(limites): bot novo e limite retirado ficam escritos (2026-12-29-10)`.

### P8 — Carga: entrada e `limitsWritten` (R4, R5)

- **Arquivos:** `server/stored-limits.ts`, `server/store.ts` (carga e gravação), `server/team-backup-fields.ts` (`limitsWritten: "left"`), a lista de campos privados do servidor, dados de teste gravados pela versão anterior, e testes.
- **Produz:** `ENTERS_AS: { [L in WrittenLimit]: (bot) => valor }`, exigida pelo compilador; `enterLimits(bot): string[]`.
- **Teste vermelho:** dados antigos com e sem cada campo carregam com o mesmo alcance; `autoApprove` antigo vira o nível certo; `networkAllow: []` vira `"all"`; a segunda carga não grava; queda entre as duas gravações não fecha nada; limite fictício sem entrada não compila, e com ela entra sem aviso; nome desconhecido em `limitsWritten` é mantido; o campo não sai na web, no backup nem na cópia.
- **Commit:** `feat(limites): bots que já existem recebem o valor de hoje, escrito (2026-12-29-10)`.

### P9 — Backup, modelo, pacote e importação (R7, R7b, R8) — D2

- **Arquivos:** `shared/{bot-limits,team-backup,package-format}.ts`, `server/{team-backup-fields,team-backup,package-import,package-export}.ts`, `server/routes/{teams,share}.ts`, `src/lib/template-share.ts`, `src/components/{ImportDialog,TemplateCard,TeamLibraryPanel,Sidebar}.tsx`, `src/locales/*` e testes. Regravar no formato novo todos os modelos que acompanham o produto.
- **Produz:** `closed: { bot: string; fields: WrittenLimit[] }[]` na prévia, na importação e em `POST /api/teams/import`.
- **Teste vermelho:** todo modelo que acompanha o produto, importado, chega sem nenhum limite fechado por falta, e o teste acha sozinho os modelos novos; ida e volta de um bot aberto não fecha nada do que viaja; arquivo sem cada campo o fecha e o lista; `full` volta `ask`, `allow` volta `level`; pacote novo com valor aberto não abre o bot da pessoa na atualização; valor desconhecido recusa o arquivo; prévia e resultado listam o mesmo; sem nada fechado, a tela é a de hoje; teclado e leitor de tela alcançam a lista.
- **Conferência:** roteiro de captura a 1440 e 390 px, Midnight e Daylight: nenhum fechado, um bot, muitos bots com muitos campos.
- **Commit:** `feat(modelos): o arquivo diz todos os limites, e a importação mostra o que fecha (2026-12-29-10)`.

### P10 — Virada (R2, R3, R3b, R10) — D1

- **Arquivos:** `packages/phone-protocol/src/limit-values.ts` (`ABSENT_IS`), `packages/phone-protocol/src/approval-mode.ts` (sai `setDefaultApprovalMode`), `server/{stored-limits,store}.ts`, `server/admin-activity.ts`, `server/index.ts`, `src/locales/*`, o tipo `BotRecord` e um construtor de bot em `server/testing/`, e testes.
- **Produz:** `closeMissingLimits(bot): string[]`, chamada na carga, antes de `patchBot` mudar a memória e antes de toda gravação; aviso do store com bot, campos e motivo.
- **Teste vermelho:** a matriz da A3, 20 campos por quatro caminhos; a memória nunca passa pelo aberto; um aviso por gravação, sem valores; falha ao gravar o aviso não impede fechar; conversa sem nível herda; piso e os que dão algo não geram aviso; a catraca chega a zero fora das exceções escritas; o tipo recusa bot sem limite.
- **Depois da virada,** a constante `ABSENT_IS` sai.
- **Commit:** `feat(limites): limite que falta vale como fechado, com aviso (2026-12-29-10)`.

### P11 — Prova, ADR e documentos

- **Arquivos:** novo `server/limits-always-written.e2e.test.ts`; ADR 0040 aceita e índice; charter de Servidor e conversas (linhas de limites, backup e modelo) e de Provedores e ferramentas; registro, ledger e relatório.
- **Prova:** servidor com dados da versão anterior sobe, e um bot trabalha igual; reinicia, nada muda; um campo apagado no disco com o servidor parado fecha e aparece na Atividade; um modelo antigo é importado e a resposta diz o que fechou.
- **Commit:** `test(limites): limites sempre gravados, provados de ponta a ponta (2026-12-29-10)`.

## Efeitos e segurança

- **Dados:** até 20 campos e `limitsWritten` em cada bot, gravados na primeira carga. Sem versão de banco. Backup e modelo ganham valores novos no formato que têm; servidor antigo os recusa.
- **Dependências, serviços, provedores reais e plugins:** nenhum.
- **Git:** commits locais por passo; push e PR conforme o `AGENTS.md`.
- **Desfazer:** até o P6, reverter o código basta. Do P7 em diante, a versão antiga lê `"all"` como danificado e fecha o bot: desfazer pede também a cópia do servidor do ambiente de testes, que o Chefe faz antes do P7.

## Verificação e entrega

Testes focados de cada passo e, na entrega, as catracas da área (tamanho, conexões, limites, idiomas, matriz de configuração), o preflight e `check-context`. Ponta no Actions pelo Chefe. No ambiente funcional, antes e depois do P8: comparar, sem abrir conversas, o alcance de cada bot. Só o usuário marca a mudança como verificada.

## Cobertura

| Requisito | Aceitação | Passo |
| --- | --- | --- |
| R1, R1b | A1, A1b | P1, P2, P3 |
| R2 | A2 | P2 a P5, P10 |
| R2b | A2b | P1, P10 |
| R3, R3b | A3, A3b | P10 |
| R4, R5 | A4, A5 | P8 |
| R6 | A6 | P7 |
| R7, R7b, R7c, R8 | A7, A7b, A7c, A8 | P9 |
| R9 | A9 | P6, P7 |
| R10 | A10 | P6, P10 |
| R11 | A11 | P5 |
