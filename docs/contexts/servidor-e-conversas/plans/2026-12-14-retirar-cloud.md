# Plano — Retirar o código do Cloud e do workspace hospedado

> Cada tarefa roda numa sessão executora própria no canvas, em duas trilhas (seção “Trilhas”). O orquestrador revisa cada commit, devolve as correções à mesma sessão e só então abre a tarefa seguinte da trilha (Q13 do grilling). Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** tirar do repositório o código que só roda com o Cloud do OpenMausBot ou com o workspace hospedado pelo portal, sem mudar nada no modo local nem no modo servidor, e manter a recusa na partida.

**Arquitetura aprovada:** a [spec](../specs/2026-12-14-retirar-cloud.md): critério da Q1 aplicado ao repositório inteiro, recusa num módulo pequeno (`server/retired-modes.ts`), cada ramo morto resolvido pelo valor que a constante tem hoje, nenhum dado tocado. A [ADR 0013](../../../architecture/decisions/0013-openmausbot-como-referencia.md) registra que o OpenMausBot deixa de ser acompanhado por merge (Q10).

**Stack:** Node 24, TypeScript, React, Electron, Vitest e Oxlint. Nenhuma dependência nova; pacotes que ficarem sem uso saem do `package.json` e do lockfile.

**Spec:** [2026-12-14-retirar-cloud.md](../specs/2026-12-14-retirar-cloud.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/grilling.md). Inventário da Tarefa 1: [ledger.md](../../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md) (as seções citadas abaixo como “ledger, §n” são as dele).

## Restrições globais

- **Escopo:** só o da spec. Nada se renomeia. O que a 10, a 11 e a 12 vão religar fica, conforme o inventário da 04 e a Tarefa 1.
- **Comportamento intacto:** o modo local e o modo servidor fazem o mesmo antes e depois. Os testes que cobrem o que fica passam sem edição, salvo imports e fixtures que citavam o que saiu.
- **Nenhum dado tocado:** nenhum arquivo de dados é lido, gravado ou apagado (Q4).
- **Teste:** TDD só onde algo muda (Tarefa 2). Retirada pura não ganha teste de ausência; os testes que só cobrem o que sai, saem junto (Q8).
- **Exclusões:** só o que o quadro da Tarefa 1 marca “sai”, com as respostas Q341 a Q348 (seção “Emendas do inventário”), que valem sobre o quadro onde ele marca “dúvida” ou diverge delas. Um arquivo fora do quadro e das respostas, ou ainda em dúvida, não é apagado: o executor para e relata.
- **Depois de cada tarefa:** `pnpm lint`, `pnpm typecheck` e `pnpm vitest run <testes tocados>`, mais as catracas da trilha. Cada commit compila e passa. `pnpm test` inteiro não roda na máquina.
- **Catracas:** a tarefa que baixa o `server/index.ts` baixa o valor dele em `scripts/testing/file-size-ratchet.test.ts` no mesmo commit; a que retira uma entrada de `REMAINING` (`admin-scope-ratchet`) ou uma linha de rota (`route-permission-ratchet`, `route-gate.test.ts`) acerta a catraca no mesmo commit.
- **`shared/`:** um tipo ou contrato de `shared/` que `src/` ou `electron/` ainda importam não sai na trilha A; sai na Tarefa 10, depois da junção.
- **Greps:** `git grep`, porque os worktrees em `.claude/worktrees/` têm cópias antigas do código.
- **Segredos:** nenhum teste, log ou commit com credencial ou e-mail real.
- **Commits:** locais, `tipo(contexto): resumo (2026-12-13-06)`, com autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com> e sem coautoria. O executor não faz push, não mexe no PR e não usa subagentes.
- **Dúvida fora do plano:** o executor para e descreve a dúvida ao orquestrador, com evidência; o orquestrador a leva ao usuário.

## Detalhes que o plano fixa

1. **Como resolver um ramo morto.** `CLOUD_HOME` e `CLOUD_TEAM` valem `null`, `CLOUD_PERSONAL` e `HOSTED_WORKSPACE` valem `false`. Cada uso é substituído por esse valor e o código é simplificado até não sobrar o identificador. Um ramo cujo resultado não é óbvio (por exemplo, `CLOUD_TEAM ?? algo` usado pelo modo servidor) é dúvida.
2. **Parâmetros que só recebem o Cloud.** Um parâmetro de módulo que só recebe `CLOUD_TEAM`, `CLOUD_HOME` ou um objeto que só existe com eles sai da assinatura, com o ramo que o usava, no mesmo commit que tira o uso no `index.ts`.
3. **`config.team` no cliente.** O servidor só manda `config.team` com o Cloud; no modo servidor o cliente usa `usePerPerson()` (04). Um ramo do cliente que depende só de `config.team` sai; um que também serve a `usePerPerson()` fica, sem a parte do Cloud.
4. **Pontos de entrada.** `server/cli.ts`, `server/dmzbot.ts` e os demais que hoje consultam `cloudHomeConfigured` ou `hostedWorkspaceConfigured` passam a chamar `retiredModeRefusal`.

## Emendas do inventário e das Q341 a Q348

O inventário da Tarefa 1 (ledger, §0 a §8) corrigiu os exemplos que este plano dava, e as respostas Q341 a Q348 do grilling fecharam as dúvidas dele (ledger, §8). Cada tarefa abaixo leva o que o ledger atribui a ela; o plano não repete o quadro.

**Correções do inventário** (ledger, §0, “Correções ao plano”):
1. **Os computadores Boat ficam.** `cloud-computer-*` no servidor, em `shared/` e no cliente, os e2e deles e a prévia `scripts/testing/cloud-preview*` são do provedor Boat, que continua vivo. A Tarefa 5 não os retira.
2. **A mudança de casa para o servidor próprio fica para a 2026-12-14-26.** `cloud-send*`, `cloud-connections*` (menos `-prompt` e `-stayed`), `cloud-chat-merge`, `cloud-owner-lines`, `cloud-move-http`, as rotas `/api/cloud-send/*`, `/api/cloud-connections/*` e `/api/cloud-move/*` e, no desktop, `cloud-send*.mjs`, `cloud-connections.mjs`, `cloud-logins.mjs`, `team-move.mjs` e o trilho servem ao `own-home.ts` e ficam como **fica (modo local, 14-26)** (ledger, §7).
3. **Módulos do Cloud sem o nome dele saem.** Entre eles `browser-remote.ts`, `browser-plan.ts`, `starter-*`, `routine-holds-host.ts`, `computer-asks-host.ts`, `refused-lending.ts`, `lending-lifts.ts`, `lending-memory*.ts`, `lent-copies.ts`, `lent-clone.ts`, `host/conversation-shares.ts` e `routes/conversation-share.ts`, cada um na tarefa que o ledger dá.
4. **O workspace hospedado inclui `server/hosted-models.ts`** (Tarefa 6).
5. **Build e imagem.** A entrada `cloud-home-start.ts` de `scripts/bundle-server.mjs` sai com o supervisor (Tarefa 2) e a entrada `lending-memory.worker.ts` com a memória do empréstimo (Tarefa 4); os estágios `cloud-home`, `edge` e `tunnel` do `Dockerfile` saem na Tarefa 10 (Q342).

**Respostas às dúvidas** (grilling, Q341 a Q348, todas pela recomendação do inventário):
- **Q341:** `server/host/outside-lineage.ts` fica inteiro, para a 2026-12-13-14; o `index.ts` passa `home: false, team: false, solo: () => false`, sem as constantes do Cloud (Tarefa 7).
- **Q342:** `deploy/fly/` e os estágios `cloud-home`, `edge` e `tunnel` do `Dockerfile` saem (Tarefa 10); revê a Q333 da 2026-12-14-26 só nisso.
- **Q343:** de `server/pages/access.ts` e `server/share-publish.ts` sai só o tipo `home` (Tarefa 4); o resto fica para a mudança que cuidar da publicação.
- **Q344:** `DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN` entram na recusa de `server/retired-modes.ts`, com a mensagem do workspace hospedado (Tarefa 2).
- **Q345:** `server/team-tiers.ts` e o ramo de tier de `host/team-connections-host.ts` saem (Tarefa 3).
- **Q346:** o handler `workspaces:tailscale-peers`, `tailscalePeers` no preload, `use-tailscale-peers.ts` e a lista de pares do `PlaceAddSheet` passam à 2026-12-14-26; esta mudança não os toca.
- **Q347:** no desktop, a Tarefa 8 resolve só os ramos de `cloudAccount` que ligam arquivos marcados “sai”; o resto vai ao passo 6a da 2026-12-14-26.
- **Q348:** o quadro do Team sai: `server/board/` e `routes/board*.ts` com as linhas `/api/board*` (Tarefa 3), a busca de `use-room-work.ts` e o que só ela mostra (Tarefa 9), e os tipos de `shared/board.ts` e `packages/phone-protocol/src/board.ts` (Tarefa 10).

## Trilhas

| Trilha | Worktree e branch | Tarefas, em ordem | Dona de |
| --- | --- | --- | --- |
| A, servidor | `.claude/worktrees/2026-12-13-06-retirar-cloud`, `dev/2026-12-13-06-retirar-cloud` | 0, 1, 2, 3, 4, 5, 6, 7; depois da junção, 10, 11, 12 e 13 | `server/`, `shared/`, `scripts/testing/` (catracas), `scripts/bundle-server.mjs` e `scripts/docker-image.test.ts` (tarefas 2 e 4), `docs/`, `.superpowers/sdd/` |
| B, desktop e cliente | `.claude/worktrees/2026-12-13-06-retirar-cloud-cliente`, `dev/2026-12-13-06-retirar-cloud-cliente` (só local), criada da A depois da Tarefa 1 | 8 e 9 | `electron/`, `src/` (sem `src/locales/`), `companion/` |

- **Uma sessão escreve por worktree.** A trilha A não toca `electron/` nem `src/`; a B não toca `server/`, `shared/` nem as catracas.
- **Junção:** com a Tarefa 7 e a Tarefa 9 revisadas, o orquestrador junta a branch da B na da A (`git merge --no-ff`) e roda lint, typecheck, `i18n:check` e os testes das tarefas.
- Catálogos, scripts, workflows, `deploy/`, `packages/`, dependências e documentação ficam para depois da junção (tarefas 10 e 11), porque dependem do que as duas trilhas tiraram. A exceção são as entradas de `scripts/bundle-server.mjs` e os casos de `scripts/docker-image.test.ts` que importam um módulo retirado: saem no mesmo commit do módulo (tarefas 2 e 4), para que cada commit compile.

## Tarefas

### Tarefa 0: base

- [ ] `git merge main` com a 2026-12-13-04, e a 05 (no escopo reduzido da Q329 da 2026-12-14-26) entregues (a 2026-12-14-02 vem depois desta, pela Q301); `pnpm install --frozen-lockfile`.
- [ ] `pnpm vitest run scripts/testing/admin-scope-ratchet.test.ts scripts/testing/route-permission-ratchet.test.ts scripts/testing/file-size-ratchet.test.ts server/identity server/cloud-home.test.ts`. Esperado: PASS; uma falha aqui para a execução.

### Tarefa 1: inventário (só leitura)

- [ ] Listar com `git grep` cada uso de `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL`, `HOSTED_WORKSPACE`, `cloudHomeConfigured`, `cloudHomeConfiguration`, `hostedWorkspaceConfigured` e `hostedWorkspaceConfiguration` fora de testes, e cada arquivo com `cloud`, `hosted`, `team-`, `lend` ou `lent` no nome em `server/`, `shared/`, `electron/`, `src/`, `companion/`, `packages/`, `deploy/`, `scripts/`, `.github/workflows/`, `docs/` e `apps/docs/`.
- [ ] Classificar cada arquivo e cada uso pelo critério da Q1 em **sai**, **fica** (com o motivo: modo local, modo servidor, 10, 11 ou 12; o que fica só pelo modo local leva a marca **14-26** e entra numa lista à parte no fim do inventário, insumo do plano da 2026-12-14-26, pela emenda da Q301) ou **dúvida**, e dar a tarefa (3 a 11) que o retira. Para o que fica com nome do Cloud, dizer quem o alcança.
- [ ] **Emenda da Q246** (grilling da 2026-12-14-11, aprovada em 2026-12-14): o handler `workspaces:tailscale-peers` sai junto com `cloud-rail.mjs`, e o `PlaceAddSheet` passa a pedir o endereço; o hook `use-tailscale-peers` e o teste dele saem se ficarem sem uso. Classificar como **sai**, com a tarefa que o retira. O restante do Tailscale fica para a 2026-12-14-26. Revista pela Q346: como `cloud-rail.mjs` fica para a 2026-12-14-26, esses pontos passam a ela também.
- [ ] **Cuidado da 2026-12-13-12** (inventário só de leitura de 2026-12-14): `createTeamConnectionsHost` e `createVaultReaders` recebem `CLOUD_TEAM` (`index.ts` ~1382 e ~964), e o ramo de equipe deles é o que a 12 religa para as conexões pessoais no modo servidor; os conectores de rede (`index.ts` ~4612) também. Esses ramos ficam como **fica (12)**, mesmo que o valor de `CLOUD_TEAM` os deixe mortos hoje; dúvida vai ao orquestrador.
- [ ] **Adicionar lugar:** `workspaces:add` e `workspaces:probe` moram em `cloud-rail.mjs` (`:275-283`), que sai pela Q246, e o `PlaceAddSheet` continua pedindo o endereço; classificar como **dúvida** e levar ao orquestrador antes de qualquer exclusão (a 2026-12-14-22 depende do fluxo de adicionar servidor). Resolvido antes do inventário: `cloud-rail.mjs` e o `PlaceAddSheet` ficam como **fica (modo local, 14-26)** (ledger, §7).
- [ ] **Confinamento de trabalho de fora** (`outside-lineage` e afins, hoje ligado ao Cloud): a 2026-12-13-14 (conexão entre bots de pessoas diferentes) quer reusá-lo; classificar como **dúvida** e levar ao orquestrador. Respondida pela Q341: fica inteiro.
- [ ] Listar as rotas da tabela de permissões que saem, as entradas de `REMAINING` com motivo “2026-12-13-06” ou só do Cloud, as chaves de catálogo que só o que sai usa e os pacotes do `package.json` que ficariam sem uso.
- [ ] O orquestrador grava o quadro em `.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md` e leva as dúvidas ao usuário. Nenhuma tarefa de exclusão começa antes das respostas.
- [ ] Commit `docs(servidor): inventário da retirada do Cloud (2026-12-13-06)`.

### Tarefa 2: recusa num módulo pequeno

- [ ] **Divisão com o passo 2 da 2026-12-14-26:** a 13-06 não toca a fixture, `scripts/control-dmz*` nem `scripts/testing/preview-fixture.ts`, e não cria teste novo que suba servidor; o caso de `DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN` com servidor de pé vai no `hosted-workspace-refused.test.ts` que já existe.

**Arquivos:** novo `server/retired-modes.ts` e `server/retired-modes.test.ts`; `server/index.ts` e os pontos de entrada do detalhe 4; as linhas “T2” do quadro (ledger, §2.1), com `server/cloud-home-start.ts` (sai); a entrada dele em `scripts/bundle-server.mjs` e os casos de `scripts/docker-image.test.ts` que o importam (correção 5; ledger, §5); os testes de recusa que ficam (ledger, §2.4).

- [ ] **Teste vermelho:** `retiredModeRefusal(env)` devolve a mensagem de hoje com cada variável de `CLOUD_HOME_KEYS`, a mensagem do workspace hospedado com cada uma de `DMZ_ADMIN_URL`, `DMZ_ADMIN_WORKSPACE`, `DMZ_ADMIN_MEMBERSHIP`, `DMZ_HOSTED_MODELS` e `DMZ_HOSTED_MODEL_TOKEN` (Q344), e nada sem elas.
- [ ] **Implementar** e trocar as duas recusas do `index.ts` e as dos pontos de entrada pela função. Os testes de partida que já existem (`cloud-home-refused.test.ts`, `hosted-workspace-refused.test.ts`) passam sem mudar o que provam. Os estágios do `Dockerfile` que ainda citam o supervisor saem na Tarefa 10 (Q342).
- [ ] Commit `refactor(servidor): recusa do Cloud e do workspace hospedado num módulo (2026-12-13-06)`.

### Tarefa 3: o que só o Team Cloud fazia

**Arquivos:** as linhas “T3” do quadro (ledger, §2.1: move-in, Slack, entrada e saída de membros, compartilhamento de conversa, tiers e os demais); o quadro do Team, pela Q348 (ledger, §8, D8); o ramo de tier de `host/team-connections-host.ts`, pela Q345; as rotas “T3” da tabela de permissões (ledger, §3) e as entradas de `REMAINING` dessa tarefa (ledger, §4.1); os usos no `index.ts` e os testes da coluna “Testes” e do ledger, §2.4.

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar o que só o Team Cloud fazia (2026-12-13-06)`.

### Tarefa 4: Cloud home

**Arquivos:** as linhas “T4” do quadro (ledger, §2.1), incluídos os módulos sem o nome do Cloud (correção 3) e os ramos fora de arquivos com o nome (ledger, §1); o tipo `home` de `server/pages/access.ts` e `server/share-publish.ts` (Q343); a entrada `lending-memory.worker.ts` de `scripts/bundle-server.mjs` (correção 5); as rotas “T4” da tabela de permissões (ledger, §3) e as entradas de `REMAINING` dessa tarefa (ledger, §4.1); os usos no `index.ts` e os testes. O que o ledger marca **fica (modo local, 14-26)** não sai (correção 2; ledger, §7).

- [ ] Retirar, com as catracas no mesmo commit. Se a tarefa ficar grande demais para um commit que compila, dividir por grupo de módulos, cada commit compilando.
- [ ] Commit `refactor(servidor): retirar o Cloud home (2026-12-13-06)`.

### Tarefa 5: navegador do Cloud

**Arquivos:** as linhas “T5” do quadro (ledger, §2.1: `server/cloud-browser/`, `browser-remote.ts`, `browser-plan.ts` e afins), os ramos do motor remoto (ledger, §1), os usos no `index.ts` e os testes (com os do ledger, §2.4). O navegador do modo local e os computadores Boat ficam (correção 1).

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar o navegador do Cloud (2026-12-13-06)`.

### Tarefa 6: workspace hospedado

**Arquivos:** as linhas “T6” do quadro (ledger, §2.1): `server/enterprise.ts` na parte do workspace hospedado e `server/hosted-models.ts` (correção 4); os ramos de `HOSTED_WORKSPACE` no `index.ts` (aprovação padrão, recusa de acesso total e os demais) e os testes.

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar o workspace hospedado (2026-12-13-06)`.

### Tarefa 7: ramos restantes e catracas do servidor

**Arquivos:** os usos restantes das quatro constantes no `index.ts` e nos módulos que ficam (detalhes 1 e 2; ledger, §1), as linhas “fica (parcial)” do quadro (ledger, §2.1), as constantes, `shared/` no que só o servidor usava, e as catracas (ledger, §4.1). `outside-lineage.ts` fica inteiro e recebe `home: false, team: false, solo: () => false` (Q341); os ramos marcados **fica (12)** ficam como estão.

- [ ] Nenhum `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL` ou `HOSTED_WORKSPACE` sobra em `server/` fora de `retired-modes.ts`.
- [ ] Nenhuma entrada de `REMAINING` cita a 2026-12-13-06; as linhas do Cloud saem da tabela de rotas; o `index.ts` com o tamanho novo na catraca.
- [ ] Commit `refactor(servidor): ramos mortos do Cloud no servidor (2026-12-13-06)`.

### Tarefa 8: desktop

**Arquivos:** as linhas “T8” do quadro do desktop (ledger, §2.2: sincronização de arquivos, entrada no Team, perfis e lugares do Team e os demais), os ramos de `main.mjs` e `preload.cjs` que a seção lista, os menus e canais IPC deles e os testes (com os do ledger, §2.4). Dos usos de `cloudAccount`, só os que ligam esses arquivos (Q347). O trilho, a lista e o envio de Clouds ficam para a 2026-12-14-26 (correção 2; ledger, §7), e `workspaces:tailscale-peers` também (Q346). `companion/` não tem nada a retirar.

- [ ] Retirar; a lista de Clouds salva no perfil não é lida nem apagada.
- [ ] `pnpm test:electron` e os testes tocados.
- [ ] Commit `refactor(interface): retirar o Cloud do desktop (2026-12-13-06)`.

### Tarefa 9: cliente

**Arquivos:** as linhas “T9” do quadro do cliente e os ramos listados no início dele (ledger, §2.3: boas-vindas do Cloud e do Team, troca de lado do Team, compartilhamento de conversa do Team, configurações do Team e os pontos “Cloud (06)” do inventário da 04), a busca de `use-room-work.ts` e o que só ela mostra (Q348), seguindo o detalhe 3, e os testes. `use-tailscale-peers.ts` e a lista de pares do `PlaceAddSheet` ficam (Q346). Sem tocar `src/locales/`.

- [ ] Retirar. As telas do modo local e do modo servidor continuam iguais.
- [ ] Commit `refactor(interface): retirar as telas do Cloud (2026-12-13-06)`.

### Junção

- [ ] O orquestrador junta a trilha B na A e roda `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes das tarefas 2 a 9.

### Tarefa 10: catálogos, `shared/`, scripts, workflows e dependências

**Arquivos:** `src/locales/{en,pt-br}.json` (chaves sem uso, depois `node scripts/generate-locale.mjs --record-hashes`), os tipos de `shared/` que ficaram sem uso, os scripts de `scripts/` e os workflows, `deploy/` e `packages/` marcados “Tarefa 10”, os scripts de `package.json` que chamam o que saiu, e os pacotes sem uso (`package.json` e lockfile). Pelo ledger: catálogo, §4.2; pacotes, §4.3 (nenhum sem uso na `main` de `bb272d3814`; refazer a varredura); scripts, imagem, `deploy/` e `packages/`, §5. Entram também `deploy/fly/` e os estágios `cloud-home`, `edge` e `tunnel` do `Dockerfile`, com o resto dos casos de `scripts/docker-image.test.ts` (Q342), e os tipos `shared/board.ts` e `packages/phone-protocol/src/board.ts` (Q348).

- [ ] Retirar. `pnpm install --frozen-lockfile` passa com o lockfile novo.
- [ ] Commit `refactor(plataforma): catálogos, scripts e dependências do Cloud (2026-12-13-06)`.

### Tarefa 11: documentação e charters

- [ ] Saem também do índice e do texto as receitas de verificação que citam arquivos removidos e não estão no §6: `guarded-messages`, `shared-workspace-trust`, `organization-settings` e `local-computer-launch` (`scripts/testing/verification-docs.test.ts` fica vermelho sem isso).
- [ ] Saem as páginas do Cloud em `docs/` e `apps/docs/` que o ledger, §6, marca; as que citam o Cloud de passagem são ajustadas; o build do `apps/docs` passa. As do quadro do Team saem pela Q348.
- [ ] Charters: Integrações e serviços auxiliares, Servidor e conversas, Interface e desktop e Distribuição e operação, conforme a spec. O ROADMAP só se citar o Cloud como parte de um contexto.
- [ ] Commit `docs(servidor): charters e documentação sem o Cloud (2026-12-13-06)`.

### Tarefa 12: conferência na tela

- [ ] Começa depois do merge do passo 2 da 2026-12-14-26 (pessoas sintéticas e interface logada) e não roda junto com a verificação real da 2.5 dela (portas fixas).
- [ ] Pela skill `verify-dmz`, com a fixture isolada: o modo servidor (duas pessoas sintéticas) faz conversa, sala, bot novo, acesso ao bot e troca de dono como antes; o desktop sobe e abre o servidor pelos smokes automáticos, sem conferência na tela do modo local (emenda da Q301 da 2026-12-14-26). Marinho e Marfim, larga e estreita, nas telas que perderam ramos do Cloud.
- [ ] O que foi visto e o que não pôde ser visto vai ao ledger. Commit `docs(interface): conferência na tela da retirada do Cloud (2026-12-13-06)`.

### Tarefa 13: fechamento (orquestrador)

- [ ] Ledger e relatório (`docs/contexts/_templates/report.md`); a linha da 06 vira `entregue` com o link do PR.
- [ ] `git merge main`, gate local verde (lint, typecheck, `i18n:check`, testes das tarefas e catracas).
- [ ] Push, PR em rascunho, Auto-fix, label `full-ci`, verificação do Windows que o job `static` pedir (a mudança toca `electron/`: `pnpm test:electron` e `pnpm test:packaged-server`), marcar pronto uma vez, CI verde e merge pela ADR 0006.

## Efeitos e segurança

- **Exclusões:** os arquivos que o quadro da Tarefa 1 marca “sai”, aprovados pela Q8, e os das Q342, Q345 e Q348; nenhum dado nem volume.
- **Dependências:** só saem; nenhuma entra.
- **Sessões executoras** no canvas, pela Q13; elas não usam subagentes nem fazem push.
- **Git:** branch `dev/2026-12-13-06-retirar-cloud` e a auxiliar `-cliente`, só local; push, PR, label `full-ci` e merge pelo orquestrador, pelo `AGENTS.md`.
- Nenhum provedor nem serviço real; nenhuma credencial lida.

## Verificação e entrega

- Testes focados a cada tarefa; na junção e no fechamento, os de todas as tarefas e as catracas.
- Critérios de aceite da spec: o `git grep` das quatro constantes vazio fora do módulo de recusa; os arquivos “sai” fora do `git ls-files`; a recusa na partida com `DMZ_CLOUD_ROLE=home`, com `DMZ_ADMIN_URL` e com `DMZ_HOSTED_MODELS` (Q344); as catracas sem a 2026-12-13-06.
- Gate completo no GitHub Actions com `full-ci`; verificação do Windows local quando pedida.
- O usuário testa no ambiente funcional depois do merge, e a mudança passa a `verificada`.
