# Plano — Dados separados por pessoa no modo servidor

> **Emenda de 2026-12-22 ([Q477](../../../changes/decisions/2026-12-22-analise-das-abertas.md), mudança 2026-12-17-41):** só quem tem `bots.manage` troca o dono de um bot. Onde este plano diz que o dono atual também o troca, vale a emenda; o texto das tarefas fica como foi executado.

> Cada tarefa roda numa sessão própria com Sonnet 5.5 e esforço médio, em duas trilhas paralelas (seção “Trilhas paralelas”). O orquestrador revisa cada commit, devolve as correções à mesma sessão e só então abre a tarefa seguinte da trilha ([decisão](../../../changes/decisions.md#trilhas-da-04)). Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, cada pessoa tem conversas, memória e bots próprios, com uma chave que não muda com o e-mail. Ninguém lê a conversa privada de outra pessoa, só quem gerencia bots libera o acesso a eles, e cada bot tem um dono. O modo local fica como está.

**Arquitetura aprovada** ([ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)):
- **Chave:** `p_` mais o hash de `person:<id do identity.db>`, em todo dado por pessoa.
- **Interruptor:** `PER_PERSON` no servidor e `usePerPerson()` no cliente, no lugar de `CLOUD_TEAM` e `config.team` para as regras desta mudança.
- **Audiência:** a regra de `server/audience.ts` e de `server/host/cloud-team-host.ts` vale no modo servidor.
- **Acesso e dono:** `bot.access` por chave, liberado só por `bots.manage`; o dono atual ou `bots.manage` troca o dono.

**Stack:** Node 24, TypeScript, `node:sqlite`, zod, React, Tailwind, Vitest e Oxlint. Nenhuma dependência nova.

**Spec:** [2026-12-13-dados-por-pessoa.md](../specs/2026-12-13-dados-por-pessoa.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-04-dados-por-pessoa/grilling.md).

## Restrições globais

- **Escopo:** só o da spec. Conexões e webhooks ficam com a 12. Agentes, loopback e `service`, com a 05. Estrutura e departamentos, com a 11. Rotinas, com a 10. Cloud, com a 06.
- **Modo local intacto:** sem `DMZ_MODE`, nenhum comportamento, arquivo ou rota muda. Os testes que existem passam sem edição, salvo os do modo servidor, os do Team que a mudança religa e as catracas.
- **TDD em toda tarefa de produto:** o teste vermelho é escrito e rodado antes da implementação. O commit diz, no corpo, qual teste falhou antes.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes da tarefa>`. Cada commit compila e passa. `pnpm test` inteiro não roda na máquina.
- **`server/index.ts` não cresce.** A catraca de tamanho (`scripts/testing/file-size-ratchet.test.ts`) fixa 14.915 linhas. A lógica nova vai para módulos em `server/host/`, `server/routes/` ou `server/identity/`, e o `index.ts` só liga as peças.
- **Catraca do escopo `admin`:** é de contagem exata. Toda tarefa que trocar `scopes.includes("admin")` ou `ownerOrAdmin(` por `may(...)` ou pela chave atualiza `REMAINING` em `scripts/testing/admin-scope-ratchet.test.ts`, no mesmo commit.
- **Catraca de rotas:** toda linha mudada em `server/identity/route-permissions.ts` passa em `scripts/testing/route-permission-ratchet.test.ts` e em `server/identity/route-gate.test.ts`.
- **Catálogos:** chaves novas em `src/locales/en.json` e `src/locales/pt-br.json`. Depois, `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- **Segredos:** nenhum teste, log, fixture ou commit tem senha, código, token ou e-mail real. Os testes usam `@acme.test`.
- **Greps:** usar `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas do código.
- **Commits:** locais, ao fim de cada tarefa, `tipo(contexto): resumo (2026-12-13-04)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com> e sem coautoria. O subagente não faz push, não mexe no PR e não usa subagentes.
- **Dúvida fora do plano:** o subagente para e descreve a dúvida ao orquestrador, com evidência. Não escolhe alternativa.

## Detalhes que o plano fixa

Cumprem a spec sem mudá-la. Se algum não se sustentar, a execução para e volta à spec.

1. **Sessão do `identity.db`:** é a que tem `principal` em `RequestAuth`, e `session.userId` é o id da pessoa (`server/identity/sessions.ts:86-99`). `personKey` reconhece essa sessão por um campo explícito do `SessionRecord` que a Tarefa 2 acrescenta (`identityPerson: true`), e não pela forma do id.
2. **Fronteira de Identidade e acesso:** os outros contextos leem pessoas só pelo diretório da Tarefa 3, em `server/identity/people-directory.ts`. Nenhum módulo fora de `server/identity/` abre o `identity.db`.
3. **Pessoas que gerenciam bots:** o diretório expõe a lista de pessoas ativas com `bots.manage` efetiva, usada no encaminhamento de perguntas.
4. **`CLOUD_TEAM` continua** a existir e a ligar só o que o quadro da Tarefa 1 classificar como Cloud. A 06 o retira.
5. **`content.share` na interface:** `BotSettingsDialog`, `NewBotDialog`, `TemplateCard`, `bot-settings/AccessSection`, `bot-settings/VisibilitySection` e `src/identity-preview.tsx` perguntam por ela hoje. Como o servidor já exige `bots.manage` nessas rotas (`/api/share/*` e, depois da Tarefa 6, `PUT /api/bots/:id/access`), a interface passa a perguntar por `bots.manage`. Isso é feito no primeiro commit da trilha B, antes de a Tarefa 6 tirar a permissão do catálogo.

## Trilhas paralelas

| Trilha | Worktree e branch | Tarefas, em ordem | Dona de |
| --- | --- | --- | --- |
| A, servidor | `.claude/worktrees/2026-12-13-04-dados-por-pessoa`, `dev/2026-12-13-04-dados-por-pessoa` | 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, depois 13, 14 e 15 | `server/`, `shared/`, `scripts/testing/`, `docs/` e `.superpowers/sdd/` |
| B, interface | `.claude/worktrees/2026-12-13-04-dados-por-pessoa-interface`, `dev/2026-12-13-04-dados-por-pessoa-interface` (só local) | 11 e 12 | `src/`, `src/locales/`, `DESIGN.md`, `people-preview.html` |
| Inventário | nenhuma; análise só de leitura | 1, junto com a 2 | nenhum arquivo: o orquestrador grava o quadro no ledger |

- **Uma sessão escreve por worktree.** A trilha A nunca toca os arquivos da B, e vice-versa.
- **Frases de recusa da Tarefa 7:** as chaves `serverError.*` vão para a trilha B. A trilha A só devolve o código da recusa.
- **Ponto de encontro 1:** antes da Tarefa 6, o orquestrador junta na trilha A o primeiro commit da trilha B (o detalhe 5) com `git merge`.
- **Ponto de encontro 2:** com a Tarefa 10 e a Tarefa 12 revisadas, o orquestrador junta a branch da trilha B na da A. Num conflito nas assinaturas dos catálogos, regenera com `node scripts/generate-locale.mjs --record-hashes`. Depois vêm as tarefas 13, 14 e 15, na trilha A.
- **Terceira trilha:** se o inventário mostrar que as tarefas 7 e 9 não tocam `server/index.ts`, `route-permissions.ts` nem as catracas, elas podem correr numa trilha C, com o mesmo ponto de encontro 2. Senão, ficam na A.
- **Contratos da trilha B:** os da spec (`GET /api/team/people`, `PUT /api/bots/:id/reports-to` com `{ person }`, `PUT /api/bots/:id/access` para `bots.manage` e `usePerPerson()`), com as respostas do servidor simuladas nos testes. Se um contrato mudar na trilha A, o orquestrador avisa a B antes da tarefa seguinte.

## Tarefas

### Tarefa 0: base

- [x] Commit do plano, já feito pelo orquestrador, com o registro ligando o plano.
- [x] `pnpm install --frozen-lockfile` no worktree.
- [x] `pnpm vitest run server/identity scripts/testing/admin-scope-ratchet.test.ts scripts/testing/route-permission-ratchet.test.ts server/bot-visibility.test.ts server/audience.test.ts server/routes/team-owners.test.ts`. Esperado: PASS. Uma falha aqui para a execução e vai ao orquestrador.

### Tarefa 1: inventário do interruptor

Sem código de produto. Produz o quadro que as tarefas seguintes seguem.

**Arquivo:** novo `.superpowers/sdd/2026-12-13-04-dados-por-pessoa/ledger.md`, com a seção “Inventário do interruptor”.

- [x] Listar, com `git grep -n`, cada uso de `CLOUD_TEAM`, `CLOUD_PERSONAL` e dos parâmetros `team:`/`deps.team` ligados a ele no servidor, e de `config.team`, `config?.team`, `useTeamName`, `useTeamPeople`, `useTeamSide` e `teamChats` no cliente, fora de testes.
- [x] Classificar cada um, com arquivo e linha, em:
  - **liga** (vira `perPerson`), com a tarefa deste plano que o faz;
  - **Cloud** (fica com `CLOUD_TEAM` até a 06);
  - **outra mudança**, dizendo qual: 10, 11, 12, 05 ou 06.

  O critério são as seções “Audiência e memória”, “Acesso aos bots”, “Dono do bot”, “DmzBot próprio” e “Pessoas, menções e presença” da spec. Na dúvida, o item fica desligado e vai para a lista “dúvidas” do quadro.
- [x] Listar as entradas de `REMAINING` da catraca do escopo `admin` que citam a 2026-12-13-04, com a tarefa que resolve cada uma, ou com a mudança para onde o motivo passa.
- [x] Commit `docs(servidor): inventário do interruptor por pessoa (2026-12-13-04)`.

**Revisão do orquestrador:** a lista “dúvidas” vai ao usuário antes da Tarefa 4.

### Tarefa 2: chave estável da pessoa

**Arquivos:** `server/person-key.ts` e `server/person-key.test.ts`; `server/identity/sessions.ts` e o teste dele; `server/request-auth.ts` só se o tipo `SessionRecord` morar lá.

**Produz:**
- `personKeyOf(personId: string): string`, que devolve `p_` mais os 22 primeiros caracteres do base64url do sha256 de `person:<id>`;
- `personKey(session)`, que usa `personKeyOf(session.userId)` quando `session.identityPerson === true`, e senão continua como hoje;
- `SessionRecord.identityPerson?: true`, gravado pelas três origens do principal em `server/identity/sessions.ts` (`ticket`, `session` e `scriptToken`).

- [x] **Testes vermelhos:**
  - a mesma pessoa, antes e depois de trocar o e-mail, tem a mesma chave;
  - duas pessoas têm chaves diferentes;
  - a chave casa com `^p_[\w-]{22}$`;
  - uma sessão sem `identityPerson` continua com a chave do e-mail.
- [x] **Implementar.**
- [x] `pnpm vitest run server/person-key.test.ts server/identity`.
- [x] Commit `feat(identidade): chave estável da pessoa pelo id do identity.db (2026-12-13-04)`.

### Tarefa 3: diretório de pessoas

**Arquivos:**
- novos `server/identity/people-directory.ts` e `server/identity/people-directory.test.ts`;
- `server/workspace-people.ts`, absorvido em `server/identity/workspace-requester.ts`, com o import de `server/index.ts` trocado;
- `server/team-people.ts` e o teste dele, retirados;
- os importadores só de tipo (`server/routes/team-owners.ts`, `server/routes/bot-access.ts`, `server/routes/bots-create.ts`, `server/host/team-messages.ts`, `server/host/team-presence-host.ts`), que passam ao tipo do diretório;
- `server/routes/team-owners.ts`: o `GET /api/team/people` vem do diretório no modo servidor;
- `server/identity/route-permissions.ts`: `/api/team/people/:id/picture` passa a `off`.

`server/identity/import.ts` continua lendo `team-people.json` direto.

**Produz:**
- `PeopleDirectory`, com estas funções:
  - `active(): { key, id, name, email }[]`;
  - `byKey(key)`;
  - `isActive(key)`;
  - `nameOf(key)`;
  - `managersOfBots(): string[]`, com as chaves das pessoas ativas que têm `bots.manage` efetiva.
- `GET /api/team/people` → `{ people: [{ key, name, email }] }` no modo servidor.

- [x] **Testes vermelhos:**
  - o diretório só devolve pessoas `active`;
  - `byKey` acha pela chave da Tarefa 2;
  - `managersOfBots` respeita o perfil;
  - a rota devolve a lista a qualquer pessoa autenticada;
  - a foto responde 404 `server_mode`.
- [x] **Implementar.** O `requesterOf` usa a chave, e `owner` passa a ser “o perfil é Owner” no modo servidor.
- [x] **Catracas.**
- [x] Commit `feat(identidade): diretório de pessoas e fim do team-people (2026-12-13-04)`.

### Tarefa 4: interruptor e visibilidade

**Arquivos:**
- `server/index.ts`, só a ligação;
- `server/host/visibility-host.ts` com o novo `server/host/visibility-host.test.ts`;
- `server/host/cloud-team-host.ts` (`audiencesFor`, `readableFrom`, `include`);
- `server/host/team-private.ts` com o novo `server/host/team-private.test.ts`;
- os pontos marcados “Tarefa 4” no quadro da Tarefa 1: notificações por pessoa, leituras de sala, ordem dos bots e visão do stream.

**Produz:**
- `PER_PERSON`, verdadeiro com o modo servidor ligado;
- `perPerson: boolean` nas dependências desses módulos, no lugar de `team` para estas regras;
- `viewerFor`: no modo servidor, o escopo `admin` deixa de dar `SEES_EVERYTHING`. O viewer é o de membro, por chave. `bots.manage` acrescenta a todos os bots o nível de configuração, sem conversas. O loopback não muda.

- [x] **Testes vermelhos:**
  - `visibility-host` contra pessoa, `bots.manage`, as 11 administrativas, pessoa desativada e loopback;
  - `team-private`: recusa por caminho, query, corpo e conversa selecionada, e nada no modo local;
  - stream: o frame de uma conversa privada não chega a outra pessoa;
  - notificação: a da Ana não aparece para o Diego.
- [x] **Implementar.**
- [x] **Catracas,** com o `index.ts` sem crescer.
- [x] Commit `feat(servidor): conversas privadas por pessoa no modo servidor (2026-12-13-04)`.

### Tarefa 5: memória e pastas por audiência

**Arquivos:** `server/host/cloud-team-host.ts` (camadas, `learnAbout`, `profileFor`, `memberProfile`, pastas de trabalho, escopo da caixa e `provideGitAudience`); os pontos marcados “Tarefa 5” no quadro, entre eles `dreamConversations`; `server/audience.test.ts` e testes novos ao lado do host.

- [x] **Testes vermelhos:**
  - o turno de uma conversa privada grava só em `workspaces/<bot>--member-<p>`;
  - a memória da Ana não volta numa conversa do Diego;
  - a sala grava na camada da sala;
  - `people/<p>/about.json` é por pessoa;
  - a consolidação entre conversas devolve vazio no modo servidor;
  - a pasta de trabalho e o escopo de git seguem a audiência.
- [x] **Implementar.**
- [x] **Catracas.**
- [x] Commit `feat(servidor): memória e pastas por pessoa e por sala (2026-12-13-04)`.

### Tarefa 6: catálogo, desconto e acesso aos bots

**Arquivos:**
- `shared/identity/permissions.ts` com os testes;
- `server/identity/authorization.test.ts`;
- o editor de perfil e os catálogos ficam com a trilha B: o item some do editor porque o catálogo não tem mais a permissão, e as chaves `permission.content.share.*` saem na Tarefa 11;
- `shared/bot-access.ts`, `server/routes/bot-access.ts` e `server/routes/bots-create.ts`;
- o ponto do `index.ts` que liga `store.newBotSharing = privateUntilShared` (só a ligação);
- `server/identity/route-permissions.ts`;

**Produz:**
- 18 permissões, sem `content.share`; o valor gravado é ignorado na leitura e preservado na gravação;
- `WAITING_FOR_PER_PERSON_DATA = ["connections.own", "webhooks.create"]`, com o comentário apontando para a 2026-12-13-12;
- `bot.access` por chave no modo servidor;
- bot novo `privateUntilShared`;
- conversão ao carregar: `accessFromVisibility`, com e-mail mapeado para chave pelo diretório, e e-mail desconhecido descartado com uma linha de log que traz só a contagem;
- na tabela de rotas:
  - `PUT /api/bots/:id/access` passa a `bots.manage`;
  - `GET|POST /api/bots/:id/tasks/:id/share` e `POST /api/bots/:id/access-request` passam a `off`.

- [x] **Testes vermelhos:**
  - o catálogo tem 18 permissões;
  - um perfil com `content.share` gravado abre, salva e mantém o valor;
  - o membro cria bot, e o bot só aparece para ele e para `bots.manage`;
  - só `bots.manage` muda o acesso;
  - a conversão com e-mail conhecido e desconhecido;
  - as três rotas novas na tabela.
- [x] **Implementar.**
- [x] **Catracas.**
- [x] Commit `feat(identidade): acesso aos bots por pessoa, liberado por quem gerencia bots (2026-12-13-04)`.

### Tarefa 7: dono do bot e perguntas

**Arquivos:**
- `server/host/team-owners.ts` com o novo `server/host/team-owners.test.ts`;
- `server/routes/team-owners.ts` com o teste dele;
- `server/ask-routing.ts` com o teste dele;
- `server/bot-owners.ts`;
- `shared/bot-owner.ts`, só se a comparação por e-mail precisar aceitar chave;
- `server/identity/route-permissions.ts` (`PUT /api/team/reports-to` passa a `bots.manage`);
- as frases das duas recusas novas ficam com a trilha B (Tarefa 11); aqui só o código da recusa.

**Produz:**
- `createdBy`, `reportsTo` e `defaultBot.person` por chave no modo servidor, inclusive na importação de pacote;
- `PUT /api/bots/:id/reports-to` com `{ person: <chave> }`: aceita o dono atual ou `bots.manage`, recusa novo dono inativo, dá ao novo dono o nível editar e grava `owner.update` na Atividade;
- `askedPerson`: na conversa privada, a pessoa; nas demais, o dono; com o dono desativado ou ausente, `managersOfBots()`.

- [x] **Testes vermelhos:**
  - troca pelo dono, por `bots.manage` e por terceiro (recusada);
  - novo dono desativado (recusado);
  - `owner.update` registrado;
  - pergunta privada, pergunta com dono e pergunta com dono desativado;
  - troca em lote só com `bots.manage`.
- [x] **Implementar.**
- [x] **Catracas.**
- [x] Commit `feat(servidor): dono do bot e perguntas pela pessoa (2026-12-13-04)`.

### Tarefa 8: DmzBot próprio

**Arquivos:** novo `server/host/own-dmzbot.ts` com teste; a ligação no `index.ts` (seed com `defaultBot: false` no modo servidor, sem o `ensureDefaultBot` compartilhado, e a garantia do DmzBot próprio na primeira requisição autenticada).

- [x] **Testes vermelhos:**
  - a primeira requisição da Ana cria o DmzBot dela, com `defaultBot.person` igual à chave dela;
  - a segunda requisição não cria outro;
  - o DmzBot da Ana não aparece para o Diego;
  - o modo servidor não cria o DmzBot compartilhado;
  - o modo local continua com o compartilhado.
- [x] **Implementar,** com `dmzbotOwnChat.claim`.
- [x] **Catracas.**
- [x] Commit `feat(servidor): DmzBot próprio de cada pessoa (2026-12-13-04)`.

### Tarefa 9: nomes, menções, presença e “Precisa de você”

**Arquivos:**
- `server/team-mentions.ts`;
- `server/host/team-presence-host.ts`;
- `server/host/person-names.ts`, e os pontos de `sessionPersonName`, `userNameFor` e `personNameIn` marcados “Tarefa 9” no quadro;
- `server/host/team-messages.ts` (caixa “Precisa de você”);
- os testes de cada um.

- [x] **Testes vermelhos:**
  - `@Diego` numa sala resolve a chave do Diego;
  - a presença funciona com uma sessão do `identity.db` sem `membershipAuthority`;
  - o nome do remetente vem do `identity.db`;
  - a pergunta encaminhada aparece só na caixa da pessoa certa.
- [x] **Implementar.**
- [x] **Catracas.**
- [x] Commit `feat(servidor): nomes, menções e presença pela pessoa (2026-12-13-04)`.

### Tarefa 10: e2e de privacidade e catraca final

**Arquivos:** novo `server/identity/per-person.e2e.test.ts`, no padrão de `server/identity/authorization.e2e.test.ts`; `scripts/testing/admin-scope-ratchet.test.ts`.

- [x] **e2e no modo servidor,** com a Ana e o Diego (Membro) e a Carla (Administrador, com as 11 permissões administrativas):
  - os três conversam com o mesmo bot, e ninguém recebe a conversa de outro por rota, stream ou busca;
  - a Carla vê a configuração do bot e não as conversas;
  - o Diego cria um bot, a Carla libera o uso para a Ana e passa o dono para a Ana;
  - a Ana troca o e-mail e continua com tudo;
  - a Ana é desativada e reativada, e tudo volta.
- [x] **Catraca:** nenhuma entrada de `REMAINING` cita mais a 2026-12-13-04. As que sobraram têm o motivo da mudança que as resolve.
- [x] Commit `test(servidor): e2e de privacidade por pessoa (2026-12-13-04)`.

### Tarefa 11: interface por pessoa

**Arquivos:**
- novo `src/state/per-person.ts` com teste;
- os componentes marcados “Tarefa 11” no quadro, entre eles `TeamOwner.tsx`, `SidebarBotMenu.tsx`, `NewBotDialog.tsx`, `bot-panel/Conversations.tsx`, `ChatMoreMenu.tsx`, `MentionMenu.tsx`, `TeammateChip.tsx`, `SidebarPeople.tsx`, `TeamPresence.tsx`, `inbox/*` e `src/state/team-{people,presence,chats,side}.ts`;
- `src/locales/{en,pt-br}.json`.

**Produz:**
- `usePerPerson()`, verdadeiro com `state.status === "server"`;
- **voltam no modo servidor:** dono e troca de dono (dono atual e `bots.manage`, só pessoas ativas no seletor); lista das conversas da pessoa sem abas; menções e faixa de pessoas com iniciais; presença; “Precisa de você”;
- **saem do modo servidor:** `VisibilitySection`, `ShareBotButton`, `HeaderShare`, `AskToChat`, os itens de compartilhar conversa, `TeamSideSwitch` e os cabeçalhos de conversa compartilhada;
- textos neutros, sem o nome da equipe.

- [x] **Testes vermelhos** de componente e de estado:
  - cada superfície aparece com `usePerPerson()` e some sem ele;
  - o modo local segue como hoje;
  - a lista de conversas não tem abas;
  - o item de trocar dono só aparece para o dono e para `bots.manage`.
- [x] **Implementar.**
- [x] **Catálogos.**
- [x] Commit `feat(interface): dono, conversas privadas, menções e presença no modo servidor (2026-12-13-04)`.

### Tarefa 12: tela de acesso ao bot e galeria

**Arquivos:**
- a seção de acesso nas configurações do bot (`src/components/bot-settings/AccessSection.tsx` e `bot-access/*`), só para `bots.manage` no modo servidor;
- novos `people-preview.html` e `src/people-preview.tsx`;
- `DESIGN.md` §17;
- `src/locales/{en,pt-br}.json`.

- [x] **Testes vermelhos:**
  - a seção só aparece com `can("bots.manage")`;
  - os estados carregando, vazio (“Só você usa este bot.” para o dono, “Só o dono usa este bot.” para os demais), erro com “Tentar de novo”, salvando e salvo;
  - a linha do dono mostra “Dono” e a de quem tem `bots.manage`, “Gerencia bots”, sem controle de nível;
  - o nível de cada pessoa é um controle com nome.
- [x] **Implementar,** seguindo `DESIGN.md` com Impeccable.
- [x] **Galeria:** seletor de dono, tela de acesso, lista sem abas, menções e presença, com `?skin=` e nomes longos.
- [x] **`DESIGN.md` §17:** a tela de acesso ao bot e a regra de que a pessoa não vê controle de compartilhamento.
- [x] **Catálogos.**
- [x] Commit `feat(interface): acesso aos bots para quem gerencia bots (2026-12-13-04)`.

### Tarefa 12b: conversa principal privada (defeito 1 da Tarefa 13)

Emenda de 2026-12-14 à ADR 0011, itens 2.1 e 2.7 ([decisão](../../../changes/decisions.md#defeito-1-da-04)). Só no modo servidor; o modo local não muda.

- [x] **Testes vermelhos:**
  - a Ana cria um bot: a conversa principal é privada dela, e o Beto, com "Pode conversar", não a recebe por rota, stream nem busca;
  - nenhuma conversa leva o título de conversa compartilhada nem `sharedChat` (`namedSharedChat` e `teamConversation` em `server/bot-visibility.ts`);
  - a conversa que ninguém iniciou (rotina, webhook, o que hoje cria conversa sem pessoa) nasce privada do dono do bot naquele momento, e uma troca de dono depois não a muda de mãos;
  - uma conversa de equipe gravada antes é lida só pelo dono atual do bot;
  - o e2e de privacidade da Tarefa 10 ganha o caso da conversa principal.
- [x] **Implementar** no servidor; no cliente, só o que deixar de existir.
- [x] **Na tela:** refazer, na fixture, o roteiro do defeito 1.
- [x] Commit `fix(servidor): conversa principal privada de quem cria o bot (2026-12-13-04)`.

### Tarefa 13: conferência na tela

- [x] **Galeria:** em Marinho e Marfim, larga (1440 px) e estreita (390 px), por teclado. Screenshots em `docs/pr-screenshots/2026-12-13-04-dados-por-pessoa/`.
- [x] **App real:** pela skill `verify-dmz`, com a fixture isolada em modo servidor e duas pessoas sintéticas. Ver as conversas privadas separadas, a troca de dono e a tela de acesso.
- [x] **Registro:** o que foi visto e o que não pôde ser visto vai ao ledger.
- [x] Commit `docs(interface): screenshots dos dados por pessoa (2026-12-13-04)`.

### Tarefa 14: documentos

- [x] **Charters:**
  - Servidor e conversas: dados por pessoa, interruptor, audiência no modo servidor e “Trabalho vigente”;
  - Identidade e acesso: 18 permissões, desconto só com `connections.own` e `webhooks.create`, diretório de pessoas, fim de `team-people.ts`;
  - Interface e desktop: `usePerPerson()` e as superfícies.
- [x] **`docs/verification/identity.md`:** o roteiro de privacidade por pessoa.
- [x] **`docs/contexts/identidade-e-acesso/asvs-l2.md`:** os itens que estavam `parcial` até a 04.
- [x] Commit `docs(servidor): charters e roteiros dos dados por pessoa (2026-12-13-04)`.

### Tarefa 15: fechamento (orquestrador)

- [x] **Revisão** do diff inteiro da branch contra a spec.
- [x] **Ledger e relatório:** `ledger.md` com as revisões por tarefa, e `report.md` no formato de `docs/contexts/_templates/report.md`.
- [x] **Registro:** a linha da 04 `entregue`, com o link do PR, o plano e o relatório.
- [x] **Branch atualizada:** `git merge main` (a `main` local, com o registro) e `git merge origin/main`. Depois, o gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados de todas as tarefas.
- [ ] **GitHub:**
  1. push da branch;
  2. PR em rascunho, com os screenshots e as evidências;
  3. Auto-fix ligado;
  4. label `full-ci`;
  5. checagens do Windows, se o job `static` pedir;
  6. marcar pronto uma vez.
- [ ] **CI e merge:** CI vermelho, conflito ou revisão são corrigidos com teste até ficar verde. Com todos os requisitos da ADR 0006, `gh pr merge <n> --merge -R XxxPhEnOmxxX/DmzBot`.

## Efeitos e segurança

- **Dados:** o `identity.db` não muda de versão. Os arquivos do servidor ganham dados por chave nova, sem conversão dos dados antigos de teste (Q79). Nenhum dado é apagado.
- **Dependências, serviços e segredos:** nenhum novo.
- **Sessões e subagentes:** sessões Sonnet 5.5 médio, uma por tarefa e por trilha, conforme a [decisão](../../../changes/decisions.md#trilhas-da-04); o inventário é um subagente só de leitura.
- **Git:** commits locais por tarefa, feitos pelo subagente. O resto, só pelo orquestrador, conforme o `AGENTS.md`: push da branch, PR em rascunho, label `full-ci`, marcar pronto uma vez e o merge. A `main` local leva ao GitHub, pelo PR da 04, os commits de registro da 12, da 13 e do grilling da 04.

## Verificação e entrega

- **Durante as tarefas:** testes focados, lint, typecheck e catracas a cada commit; a revisão do orquestrador a cada commit.
- **No fechamento:**
  - o gate local;
  - o gate inteiro no GitHub Actions, com `full-ci`;
  - a conferência na tela da Tarefa 13.
- **Saída:** o teste do usuário no ambiente funcional, que marca a mudança como `verificada`.
- **Desvio:** qualquer desvio da spec para a execução e volta ao usuário.
