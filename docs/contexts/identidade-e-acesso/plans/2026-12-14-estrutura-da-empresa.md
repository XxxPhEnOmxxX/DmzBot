# Plano — Estrutura da empresa no modo servidor (2026-12-13-11)

> Execução por um executor do canvas, uma tarefa por vez, na ordem abaixo. O orquestrador revisa cada commit e devolve as correções ao mesmo executor antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** no modo servidor, a empresa ganha unidades em árvore que dão acesso aos bots, Lead com poder só no próprio ramo, sala por unidade, pontes entre Chiefs e o mapa da estrutura. O modo local fica como está.

**Arquitetura aprovada:** a [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md), que emenda os itens 2.5 e 3.2 da [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) (o texto da 0011 é emendado na Tarefa 1), e a [spec](../specs/2026-12-14-estrutura-da-empresa.md). Fonte das decisões: o [grilling](../../../../.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/grilling.md), Q140 a Q179.

**Stack:** Node 24, TypeScript, SQLite nativo (`node:sqlite`), zod, React, Vitest e Oxlint. Nenhuma dependência nova.

**Quando:** pela [ordem](../../../changes/decisions.md#ordem-depois-da-04), depois do merge da 2026-12-13-05, da 2026-12-14-02, da 2026-12-13-06 e da 2026-12-14-13. A Tarefa 0 confere isso.

## Restrições globais

- **Escopo:** só o da spec. Ficam fora a 12, a 14, a 10, menção a unidade, comportamento novo nos consumidores do departamento, exclusão de dados e importação de organograma.
- **Modo local intacto:** sem `DMZ_MODE=server`, nenhum comportamento, arquivo, rota ou tela muda. A bateria de departamentos (`server/department-*.test.ts`, `shared/department-reach.test.ts`, `src/components/*Department*`, `TeamMapPage*`, `Sidebar.departments.test.ts`) passa sem mudar expectativa.
- **TDD em toda tarefa de produto:** o teste vermelho é escrito e rodado antes da implementação, e o corpo do commit diz qual teste falhou antes.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes da tarefa>`, em lotes pequenos se a máquina apertar. Cada commit compila e passa. `pnpm test` inteiro não roda na máquina.
- **`server/index.ts` não cresce** além da catraca de tamanho. A lógica nova vai para `server/identity/org*.ts`, `server/host/` e `server/routes/`, e o `index.ts` só liga as peças.
- **Fronteira:** nenhum módulo fora de `server/identity/` abre o `identity.db`. A leitura da estrutura passa por `server/identity/org.ts`.
- **Catracas:** toda linha nova ou mudada em `server/identity/route-permissions.ts` passa em `scripts/testing/route-permission-ratchet.test.ts` e em `server/identity/route-gate.test.ts`. O escopo `admin` passa em `scripts/testing/admin-scope-ratchet.test.ts`.
- **Segredos e dados:** só pessoas sintéticas em `@acme.test`.
- **Greps:** `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas.
- **Commits:** locais, ao fim de cada tarefa, `tipo(contexto): resumo (2026-12-13-11)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com> e **sem coautoria**. O executor não faz push nem mexe no PR antes da Tarefa 14.
- **Dúvida fora do plano:** o executor para e descreve a dúvida ao orquestrador, com evidência. Não escolhe alternativa.

## Detalhes que o plano fixa

Cumprem a spec sem mudá-la. Se algum não se sustentar no código que a 05, a 14-02, a 06 e a 14-13 deixarem, a execução para e volta ao orquestrador.

1. **Módulo da estrutura:** `server/identity/org.ts` exporta `createOrg(db, audit)` com:
   - leitura: `snapshot()`, `unit(id)`, `ancestors(id)`, `descendants(id)`, `unitsOf(person)`, `leadsOf(unit)`, `isMember(person, unit)` e `version()`;
   - escrita: `createUnit`, `updateUnit`, `moveUnit`, `archiveUnit`, `setMembers`, `setLeads`, `setChief`, `addBridge` e `removeBridge`.

   O retrato fica em memória e é refeito na escrita. Cada escrita é uma transação (`withTransaction`) que incrementa `org_meta.version` e grava a Auditoria.
2. **Função única:** `server/identity/manages.ts` exporta `managesBot(principal, bot)` e `managesUnit(principal, unitId)`. `bot` é `{ id, unitId?, defaultBot? }`, e a função não lê o store de bots.
3. **Eventos:** `org` no fio (`packages/phone-protocol/src/wire.ts`), com `{ version, units, bridges }`. As unidades levam `{ id, parentId, name, kind, defaultLevel, archived, leads, chiefBotId, botCount }`, e os membros saem só em `GET /api/org/units/:id/members`, para quem gerencia a unidade ou é membro dela.
4. **Reabrir streams:** o servidor fecha o stream da pessoa afetada com o evento `permissions-changed` antes de encerrar, e o cliente reconecta pelo caminho de reconexão que já existe.
5. **Contexto da unidade:** no modo servidor, `section-contexts.json` guarda `units: { [unitId]: { context, defaults, memoryKey } }`. O formato do modo local não muda, e a versão do arquivo sobe com leitura N-1 garantida (`server/data-format.ts`).
6. **Nomes da sala:** `defaultKind` ganha `unit` e `bridge`. A sala da unidade se chama pelo nome da unidade, e a sala da ponte por “<unidade A> ↔ <unidade B>”.

## Tarefas

### Tarefa 0: base

- [ ] Criar o worktree `.claude/worktrees/2026-12-13-11-estrutura-da-empresa` e a branch `dev/2026-12-13-11-estrutura-da-empresa` a partir da `main` atual. Conferir que a 05, a 14-02, a 06 e a 14-13 estão na `main`; se faltar alguma, parar.
- [ ] Marcar a linha da 2026-12-13-11 como `em andamento` em `docs/changes/README.md`.
- [ ] Refazer, na base atual, a lista da seção 2.1 do inventário (pontos que checam `bots.manage` sobre um bot) e a lista do que a 06 deixou nos departamentos, num quadro no ledger (`.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/ledger.md`). Divergência com a spec: parar.
- [ ] Commit `docs(changes): 13-11 em andamento e quadro da base (2026-12-13-11)`.

### Tarefa 1: ADRs e charters

- [ ] ADR 0014 de `proposed` para `accepted`.
- [ ] Emendar o texto dos itens 2.5 e 3.2 da ADR 0011, apontando para a 0014.
- [ ] Marcar nos charters de Identidade e acesso, de Servidor e conversas e de Interface e desktop o que a mudança traz, com a ressalva “em execução” até a Tarefa 13.
- [ ] Commit `docs(identidade): ADR 0014 aceita e emenda da ADR 0011 (2026-12-13-11)`.

### Tarefa 2: migração v3 do `identity.db` e `org.manage`

- **Arquivos:** `server/identity/db.ts`, `server/identity/db.test.ts`, `shared/identity/permissions.ts`, `shared/identity/permissions.test.ts`, `server/identity/profiles.ts`, os catálogos (`permission.org.manage.name/.help`, en e pt-br).
- [ ] **Vermelho:**
  - um banco v2 com o perfil admin migra para v3 com as cinco tabelas, a raiz criada e `org.manage` no admin;
  - um perfil com todas as administrativas mantém o escopo `admin`, e um perfil sem todas não ganha `org.manage`;
  - um banco v3 é recusado por um build v2 (prova do risco);
  - `db.test.ts` deixa de usar 3 como “mais nova”.
- [ ] Implementar a migração aditiva no padrão de `db.ts` (`BEGIN IMMEDIATE`, versão relida). Pôr `org.manage` em `ADMINISTRATIVE_PERMISSIONS` e no grupo `people`.
- [ ] Commit `feat(identidade): identity.db v3 com unidades e org.manage (2026-12-13-11)`.

### Tarefa 3: `org.ts`, limites e Auditoria

- **Arquivos:** `server/identity/org.ts`, `server/identity/org.test.ts`, `shared/identity/audit-events.ts`.
- [ ] **Vermelho:**
  - criar, renomear, mover e arquivar;
  - ciclo, profundidade acima de 5, mais de 500 unidades, mais de 2.000 membros, arquivar unidade não vazia e Chief fora da unidade são recusados com o motivo;
  - a versão cresce uma vez por escrita, inclusive com duas escritas concorrentes;
  - cada escrita grava o evento de Auditoria da spec;
  - pessoa desativada não conta como membro ativo.
- [ ] Implementar `createOrg` com o retrato em memória.
- [ ] Commit `feat(identidade): estrutura da empresa no identity.db (2026-12-13-11)`.

### Tarefa 4: função única e portão

- **Arquivos:** `server/identity/manages.ts` e o teste, `server/identity/route-permissions.ts`, `server/identity/route-gate.test.ts`, e uma catraca nova `scripts/testing/manages-bot-ratchet.test.ts`.
- [ ] **Vermelho:**
  - `managesBot` para `bots.manage`, Lead da unidade, Lead de uma unidade acima, Lead de unidade irmã, unidade arquivada e DmzBot;
  - as rotas de bot que o portão mandava a `bots.manage` passam a `base`;
  - a catraca acusa `may("bots.manage")` sobre um bot fora de `server/identity/`, com a lista da Tarefa 0 como ponto de partida e o número de exceções só decrescendo.
- [ ] Implementar e mudar as linhas do portão.
- [ ] Commit `feat(identidade): gerencia este bot? e portão das rotas de bot (2026-12-13-11)`.

### Tarefa 5: os pontos de gestão sobre um bot

- **Arquivos:** os pontos do quadro da Tarefa 0, entre eles:
  - `server/host/visibility-host.ts`, `server/bot-visibility.ts`;
  - `server/routes/bot-access.ts`, `server/routes/bot-patch.ts`, `server/routes/team-owners.ts`;
  - `server/host/member-bots.ts`, `server/host/person-cards.ts`, `server/host/run-owner.ts`, `server/host/team-owners.ts`, `server/host/stream-authority.ts`;
  - `server/routes/setup-request.ts`, `server/routes/tasks.ts`, `server/skill-burger/routes.ts`;
  - a API do bot.
- [ ] **Vermelho:** para cada ponto, um caso com Gina (Lead sem `bots.manage`) no próprio ramo aceito e em ramo alheio recusado. O `viewer` não tem mais `manages` global.
- [ ] Implementar chamando `managesBot`. A catraca da Tarefa 4 chega a zero exceções.
- [ ] Commit `feat(servidor): poder do Lead nos bots do próprio ramo (2026-12-13-11)`.

### Tarefa 6: unidade do bot, acesso de membro e troca de unidade

- **Arquivos:** `server/store.ts` (`unitId`), `packages/phone-protocol/src/wire.ts`, `server/bot-visibility.ts`, `server/routes/bots-create.ts`, uma rota nova `PUT /api/bots/:id/unit` em `server/routes/`, e `server/admin-activity.ts`.
- [ ] **Vermelho:**
  - membro recebe o `default_level` da unidade, e vale o maior com o acesso individual;
  - sem herança pela árvore;
  - bot novo só em unidade que a pessoa gerencia;
  - mover exige gerenciar a origem e o destino;
  - ao sair da unidade, cai o acesso de membro e fica o individual;
  - o DmzBot recusa unidade;
  - a troca vai à Atividade (`bot.update` com `unitId`).
- [ ] Implementar.
- [ ] Commit `feat(servidor): unidade do bot e acesso de membro (2026-12-13-11)`.

### Tarefa 7: rotas `/api/org/*`

- **Arquivos:** `server/routes/org.ts` e o teste, `server/identity/route-permissions.ts`, e o contrato `OrgSnapshot` em `shared/` e no `phone-protocol`.
- [ ] **Vermelho:** cada rota da spec com quem pode e quem não pode, e as respostas `403`, `404` e `409`. `GET /api/org` não lista membros nem bots além da contagem.
- [ ] Implementar.
- [ ] Commit `feat(identidade): rotas da estrutura da empresa (2026-12-13-11)`.

### Tarefa 8: evento `org` e invalidação na hora

- **Arquivos:** `server/host/visibility-host.ts`, o stream em `server/index.ts` (só a ligação), um módulo `server/host/permission-refresh.ts`, e `src/state/` (aplicar a versão e reler no salto).
- [ ] **Vermelho:**
  - a mudança de pertencimento, Lead, árvore, unidade de bot e perfil reabre o stream da pessoa afetada, e o próximo frame respeita as novas permissões;
  - o evento repetido ou fora de ordem não regride o cliente;
  - no modo servidor não se envia `departmentMeta`.
- [ ] Implementar.
- [ ] Commit `feat(servidor): estrutura com versão e permissões na hora (2026-12-13-11)`.

### Tarefa 9: sala da unidade, alcance, Chief e ponte

- **Arquivos:**
  - `server/default-groups.ts`, `server/bot-visibility.ts` (`group`), `server/peer-roster.ts`;
  - `shared/bot-owner.ts` (`chiefScope`), `server/chief-level.ts`, `server/host/chief-rooms.ts`, `server/host/personal-reach.ts`;
  - `server/department-wall.ts` (desligado no modo servidor).
- [ ] **Vermelho:**
  - a sala da unidade é lida só por membros e Leads atuais, e não há sala “Everyone”;
  - bots da mesma unidade se alcançam só quando quem lê vê os dois;
  - bots de unidades diferentes só pela ponte entre Chiefs;
  - a sala da ponte é lida só pelos Leads das duas unidades;
  - a ponte fica inativa sem Chief;
  - o Chief supervisiona a unidade e as de baixo, e o Chief sem unidade segue o dono;
  - o DmzBot do Lead tem poder de Chief só no ramo;
  - as salas de departamento antigas viram salas comuns.
- [ ] Implementar.
- [ ] Commit `feat(servidor): sala da unidade, alcance e ponte entre Chiefs (2026-12-13-11)`.

### Tarefa 10: contexto, padrões e o que seguia o departamento

- **Arquivos:**
  - `server/section-context.ts`, `server/department-defaults.ts`, `server/routes/team-context.ts`;
  - os pontos de escrita de modelo, preset e pacote (`server/package-import.ts`, `server/headless/team-apply.ts`, `server/index.ts` só a ligação);
  - os consumidores da chave: `server/team-memory.ts`, `server/department-skills.ts`, `server/host/bot-holds.ts`, `team-computers`, `server/usage-attribution.ts`, `teams`/`team-templates`.
- [ ] **Vermelho:**
  - o prompt lê o contexto da unidade e das de cima, cortado em 24 KB a partir das mais altas;
  - os padrões são completados campo a campo;
  - modelo, preset e pacote não gravam contexto de unidade;
  - cada consumidor usa `unitId` como chave no modo servidor;
  - a leitura N-1 do arquivo de contexto continua.
- [ ] Implementar.
- [ ] Commit `feat(servidor): contexto e padrões herdados pela unidade (2026-12-13-11)`.

### Tarefa 11: telas

- **Arquivos:**
  - página nova `src/components/settings/CompanyStructurePage.tsx` e a árvore;
  - painel da unidade;
  - `TeamMapPage`, `TeamCanvas`;
  - `NewBotDialog` (escolha de unidade);
  - `Sidebar` (sem departamentos no modo servidor);
  - os diálogos de departamento escondidos no modo servidor;
  - catálogos en e pt-br;
  - a galeria `people-preview.html` com as telas novas.
- [ ] **Vermelho (DOM):**
  - criar, mover, arquivar e nível padrão;
  - Leads só para `org.manage`, e membros, Chief e contexto para o Lead;
  - o medidor do contexto herdado;
  - o aviso de ponte inativa;
  - estados vazio, carregando, erro e limite;
  - teclado na árvore e foco que volta;
  - bot novo com as unidades que a pessoa gerencia;
  - no modo local, nada muda.
- [ ] Implementar seguindo o `DESIGN.md`. `pnpm i18n:check`.
- [ ] Commit `feat(interface): estrutura da empresa, painel da unidade e mapa (2026-12-13-11)`.

### Tarefa 12: e2e de privacidade e poder

- **Arquivo:** `server/identity/org.e2e.test.ts`, com Olívia, Gina, Ana, Beto, Caio e duas unidades com ponte, cobrindo todas as jornadas e os critérios de aceite da spec, inclusive o stream aberto durante a saída de Beto.
- [ ] Rodar vermelho contra a Tarefa 11 sem a ligação final, se houver, e verde no fim. Rodar também a bateria de departamentos do modo local.
- [ ] Incluir o e2e no escopo do CI (`scripts/ci-scope.test.ts`, `RENDERER_TESTS_ELSEWHERE` se preciso).
- [ ] Commit `test(identidade): e2e da estrutura da empresa (2026-12-13-11)`.

### Tarefa 13: conferência na tela e documentos

- [ ] Galeria e app real com servidor descartável em modo servidor (fixture `verify-dmz`), em Marinho e Marfim, a 1440 e 390 px, com teclado. Fotos e defeitos no ledger.
- [ ] Charters sem a ressalva, `DESIGN.md` (árvore e painel), `docs/verification/identity.md` (roteiro da estrutura) e a nota da release sobre a v3.
- [ ] Commit `docs(identidade): conferência e charters da estrutura da empresa (2026-12-13-11)`.

### Tarefa 14: fechamento

- [ ] Ledger e relatório (`.superpowers/sdd/2026-12-13-11-estrutura-da-empresa/report.md`). Linha `entregue`. `main` atual na branch.
- [ ] Gate local: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados de todas as tarefas.
- [ ] Code Review do diff contra a spec pelo agente de revisão, e correções até APROVADO.
- [ ] Push, PR em rascunho, label `full-ci`, auto-fix, pronto, CI e merge pela ADR 0006.

## Efeitos e segurança

- **Migração:** `identity.db` v2 para v3, só com tabelas novas, mais a linha de `org.manage` nos perfis da Q176. Aprovada no grilling (Q177). A volta do servidor depois de migrar exige o backup da pasta de dados, e a nota da release avisa.
- **Arquivo de contexto:** a versão de `section-contexts.json` sobe com leitura N-1.
- **Dependências e serviços:** nenhuma dependência nova, nenhum serviço real e nenhum plugin.
- **Subagentes:** nenhum. Um executor do canvas, com revisão do orquestrador e do Code Review.
- **Git:** branch e worktree próprios, commits locais por tarefa, e na Tarefa 14 push, PR, `full-ci`, pronto e merge pela ADR 0006. Nada de push forçado nem de push na `main`.

## Verificação e entrega

- **Testes focados de cada tarefa:** a bateria de departamentos do modo local, o e2e da Tarefa 12, as catracas de rotas, do escopo `admin` e de `managesBot`, `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check`.
- **Conferência na tela:** a da Tarefa 13.
- **Gate canônico:** o CI do PR com `full-ci`. Se o job `static` pedir, a verificação do Windows do guia de PR.
- **Saída:** o teste funcional do usuário no ambiente funcional, que marca a mudança `verificada`.
- **Desvios:** qualquer desvio da spec ou da ADR volta ao orquestrador antes de continuar.
