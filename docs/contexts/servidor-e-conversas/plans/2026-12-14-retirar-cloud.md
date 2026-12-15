# Plano — Retirar o código do Cloud e do workspace hospedado

> Cada tarefa roda numa sessão executora própria no canvas, em duas trilhas (seção “Trilhas”). O orquestrador revisa cada commit, devolve as correções à mesma sessão e só então abre a tarefa seguinte da trilha (Q13 do grilling). Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** tirar do repositório o código que só roda com o Cloud do OpenMausBot ou com o workspace hospedado pelo portal, sem mudar nada no modo local nem no modo servidor, e manter a recusa na partida.

**Arquitetura aprovada:** a [spec](../specs/2026-12-14-retirar-cloud.md): critério da Q1 aplicado ao repositório inteiro, recusa num módulo pequeno (`server/retired-modes.ts`), cada ramo morto resolvido pelo valor que a constante tem hoje, nenhum dado tocado. A [ADR 0013](../../../architecture/decisions/0013-openmausbot-como-referencia.md) registra que o OpenMausBot deixa de ser acompanhado por merge (Q10).

**Stack:** Node 24, TypeScript, React, Electron, Vitest e Oxlint. Nenhuma dependência nova; pacotes que ficarem sem uso saem do `package.json` e do lockfile.

**Spec:** [2026-12-14-retirar-cloud.md](../specs/2026-12-14-retirar-cloud.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-06-retirar-cloud/grilling.md).

## Restrições globais

- **Escopo:** só o da spec. Nada se renomeia. O que a 10, a 11 e a 12 vão religar fica, conforme o inventário da 04 e a Tarefa 1.
- **Comportamento intacto:** o modo local e o modo servidor fazem o mesmo antes e depois. Os testes que cobrem o que fica passam sem edição, salvo imports e fixtures que citavam o que saiu.
- **Nenhum dado tocado:** nenhum arquivo de dados é lido, gravado ou apagado (Q4).
- **Teste:** TDD só onde algo muda (Tarefa 2). Retirada pura não ganha teste de ausência; os testes que só cobrem o que sai, saem junto (Q8).
- **Exclusões:** só o que o quadro da Tarefa 1 marca “sai”. Um arquivo fora do quadro, ou marcado “dúvida”, não é apagado: o executor para e relata.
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

## Trilhas

| Trilha | Worktree e branch | Tarefas, em ordem | Dona de |
| --- | --- | --- | --- |
| A, servidor | `.claude/worktrees/2026-12-13-06-retirar-cloud`, `dev/2026-12-13-06-retirar-cloud` | 0, 1, 2, 3, 4, 5, 6, 7; depois da junção, 10, 11, 12 e 13 | `server/`, `shared/`, `scripts/testing/` (catracas), `docs/`, `.superpowers/sdd/` |
| B, desktop e cliente | `.claude/worktrees/2026-12-13-06-retirar-cloud-cliente`, `dev/2026-12-13-06-retirar-cloud-cliente` (só local), criada da A depois da Tarefa 1 | 8 e 9 | `electron/`, `src/` (sem `src/locales/`), `companion/` |

- **Uma sessão escreve por worktree.** A trilha A não toca `electron/` nem `src/`; a B não toca `server/`, `shared/` nem as catracas.
- **Junção:** com a Tarefa 7 e a Tarefa 9 revisadas, o orquestrador junta a branch da B na da A (`git merge --no-ff`) e roda lint, typecheck, `i18n:check` e os testes das tarefas.
- Catálogos, scripts, workflows, `deploy/`, `packages/`, dependências e documentação ficam para depois da junção (tarefas 10 e 11), porque dependem do que as duas trilhas tiraram.

## Tarefas

### Tarefa 0: base

- [ ] `git merge main` com a 2026-12-13-04, a 05 (no escopo reduzido da Q329 da 2026-12-14-26) e a 2026-12-14-02 entregues; `pnpm install --frozen-lockfile`.
- [ ] `pnpm vitest run scripts/testing/admin-scope-ratchet.test.ts scripts/testing/route-permission-ratchet.test.ts scripts/testing/file-size-ratchet.test.ts server/identity server/cloud-home.test.ts`. Esperado: PASS; uma falha aqui para a execução.

### Tarefa 1: inventário (só leitura)

- [ ] Listar com `git grep` cada uso de `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL`, `HOSTED_WORKSPACE`, `cloudHomeConfigured`, `cloudHomeConfiguration`, `hostedWorkspaceConfigured` e `hostedWorkspaceConfiguration` fora de testes, e cada arquivo com `cloud`, `hosted`, `team-`, `lend` ou `lent` no nome em `server/`, `shared/`, `electron/`, `src/`, `companion/`, `packages/`, `deploy/`, `scripts/`, `.github/workflows/`, `docs/` e `apps/docs/`.
- [ ] Classificar cada arquivo e cada uso pelo critério da Q1 em **sai**, **fica** (com o motivo: modo local, modo servidor, 10, 11 ou 12; o que fica só pelo modo local leva a marca **14-26** e entra numa lista à parte no fim do inventário, insumo do plano da 2026-12-14-26, pela emenda da Q301) ou **dúvida**, e dar a tarefa (3 a 11) que o retira. Para o que fica com nome do Cloud, dizer quem o alcança.
- [ ] **Emenda da Q246** (grilling da 2026-12-14-11, aprovada em 2026-12-14): o handler `workspaces:tailscale-peers` sai junto com `cloud-rail.mjs`, e o `PlaceAddSheet` passa a pedir o endereço; o hook `use-tailscale-peers` e o teste dele saem se ficarem sem uso. Classificar como **sai**, com a tarefa que o retira. O restante do Tailscale fica para a 2026-12-14-11.
- [ ] **Cuidado da 2026-12-13-12** (inventário só de leitura de 2026-12-14): `createTeamConnectionsHost` e `createVaultReaders` recebem `CLOUD_TEAM` (`index.ts` ~1382 e ~964), e o ramo de equipe deles é o que a 12 religa para as conexões pessoais no modo servidor; os conectores de rede (`index.ts` ~4612) também. Esses ramos ficam como **fica (12)**, mesmo que o valor de `CLOUD_TEAM` os deixe mortos hoje; dúvida vai ao orquestrador.
- [ ] **Adicionar lugar:** `workspaces:add` e `workspaces:probe` moram em `cloud-rail.mjs` (`:275-283`), que sai pela Q246, e o `PlaceAddSheet` continua pedindo o endereço; classificar como **dúvida** e levar ao orquestrador antes de qualquer exclusão (a 2026-12-14-22 depende do fluxo de adicionar servidor).
- [ ] **Confinamento de trabalho de fora** (`outside-lineage` e afins, hoje ligado ao Cloud): a 2026-12-13-14 (conexão entre bots de pessoas diferentes) quer reusá-lo; classificar como **dúvida** e levar ao orquestrador.
- [ ] Listar as rotas da tabela de permissões que saem, as entradas de `REMAINING` com motivo “2026-12-13-06” ou só do Cloud, as chaves de catálogo que só o que sai usa e os pacotes do `package.json` que ficariam sem uso.
- [ ] O orquestrador grava o quadro em `.superpowers/sdd/2026-12-13-06-retirar-cloud/ledger.md` e leva as dúvidas ao usuário. Nenhuma tarefa de exclusão começa antes das respostas.
- [ ] Commit `docs(servidor): inventário da retirada do Cloud (2026-12-13-06)`.

### Tarefa 2: recusa num módulo pequeno

**Arquivos:** novo `server/retired-modes.ts` e `server/retired-modes.test.ts`; `server/index.ts` e os pontos de entrada do detalhe 4; `server/cloud-home-start.ts` (sai).

- [ ] **Teste vermelho:** `retiredModeRefusal(env)` devolve a mensagem de hoje com cada variável de `CLOUD_HOME_KEYS`, outra mensagem com cada uma de `DMZ_ADMIN_URL`, `DMZ_ADMIN_WORKSPACE` e `DMZ_ADMIN_MEMBERSHIP`, e nada sem elas.
- [ ] **Implementar** e trocar as duas recusas do `index.ts` e as dos pontos de entrada pela função. Os testes de partida que já existem passam sem mudar o que provam.
- [ ] Commit `refactor(servidor): recusa do Cloud e do workspace hospedado num módulo (2026-12-13-06)`.

### Tarefa 3: move-in, Slack e boas-vindas do Team

**Arquivos:** os do quadro marcados “Tarefa 3” (por exemplo `server/team-move-in.ts`, `server/team-slack.ts`, `server/host/team-slack-host.ts`, `server/routes/team-slack.ts`, `team-tiers` e `team-welcome`), as rotas deles em `server/identity/route-permissions.ts`, os usos no `index.ts` e os testes.

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar move-in, Slack e boas-vindas do Team Cloud (2026-12-13-06)`.

### Tarefa 4: Cloud home

**Arquivos:** os do quadro marcados “Tarefa 4” (por exemplo `server/cloud-home.ts` na parte que não é recusa, `cloud-clock`, `cloud-health`, `cloud-power`, `cloud-backup-stage`, `cloud-sync*`, `cloud-send-*`, `cloud-chat-merge`, `cloud-credit-*`, `cloud-connections`, `cloud-owner`, `routes/cloud-signed.ts`, `host/cloud-turn-cap.ts`, `host/cloud-computer-power.ts`), as rotas `/api/cloud/*`, `/api/cloud-connections/*`, `/api/cloud-move/*` e `/api/cloud-send/*`, os usos no `index.ts` e os testes.

- [ ] Retirar, com as catracas no mesmo commit. Se a tarefa ficar grande demais para um commit que compila, dividir por grupo de módulos, cada commit compilando.
- [ ] Commit `refactor(servidor): retirar o Cloud home (2026-12-13-06)`.

### Tarefa 5: navegador e computador do Cloud

**Arquivos:** os do quadro marcados “Tarefa 5” (por exemplo `server/cloud-browser/`, `server/cloud-computer-*`), os usos no `index.ts` e os testes. O navegador e o computador do modo local ficam.

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar o navegador e o computador do Cloud (2026-12-13-06)`.

### Tarefa 6: workspace hospedado

**Arquivos:** `server/enterprise.ts` na parte do workspace hospedado, os ramos de `HOSTED_WORKSPACE` no `index.ts` (aprovação padrão, recusa de acesso total e os demais) e os testes.

- [ ] Retirar, com as catracas no mesmo commit.
- [ ] Commit `refactor(servidor): retirar o workspace hospedado (2026-12-13-06)`.

### Tarefa 7: ramos restantes e catracas do servidor

**Arquivos:** os usos restantes das quatro constantes no `index.ts` e nos módulos que ficam (detalhes 1 e 2), as constantes, `shared/` no que só o servidor usava, e as catracas.

- [ ] Nenhum `CLOUD_HOME`, `CLOUD_TEAM`, `CLOUD_PERSONAL` ou `HOSTED_WORKSPACE` sobra em `server/` fora de `retired-modes.ts`.
- [ ] Nenhuma entrada de `REMAINING` cita a 2026-12-13-06; as linhas do Cloud saem da tabela de rotas; o `index.ts` com o tamanho novo na catraca.
- [ ] Commit `refactor(servidor): ramos mortos do Cloud no servidor (2026-12-13-06)`.

### Tarefa 8: desktop

**Arquivos:** os de `electron/` e `companion/` marcados “Tarefa 8” (por exemplo `electron/cloud-*.mjs` e `.d.mts` de lista, sync, envio, trilho, energia, espaço, logins e operação), os menus e canais IPC deles e os testes.

- [ ] Retirar; a lista de Clouds salva no perfil não é lida nem apagada.
- [ ] `pnpm test:electron` e os testes tocados.
- [ ] Commit `refactor(interface): retirar o Cloud do desktop (2026-12-13-06)`.

### Tarefa 9: cliente

**Arquivos:** os de `src/` marcados “Tarefa 9” (boas-vindas do Cloud e do Team, troca de lado do Team, compartilhamento de conversa do Team, configurações do Team e os pontos “Cloud (06)” do inventário da 04), seguindo o detalhe 3, e os testes. Sem tocar `src/locales/`.

- [ ] Retirar. As telas do modo local e do modo servidor continuam iguais.
- [ ] Commit `refactor(interface): retirar as telas do Cloud (2026-12-13-06)`.

### Junção

- [ ] O orquestrador junta a trilha B na A e roda `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes das tarefas 2 a 9.

### Tarefa 10: catálogos, `shared/`, scripts, workflows e dependências

**Arquivos:** `src/locales/{en,pt-br}.json` (chaves sem uso, depois `node scripts/generate-locale.mjs --record-hashes`), os tipos de `shared/` que ficaram sem uso, os scripts de `scripts/` e os workflows, `deploy/` e `packages/` marcados “Tarefa 10”, os scripts de `package.json` que chamam o que saiu, e os pacotes sem uso (`package.json` e lockfile).

- [ ] Retirar. `pnpm install --frozen-lockfile` passa com o lockfile novo.
- [ ] Commit `refactor(plataforma): catálogos, scripts e dependências do Cloud (2026-12-13-06)`.

### Tarefa 11: documentação e charters

- [ ] Saem as páginas do Cloud em `docs/` e `apps/docs/` marcadas “Tarefa 11”; as que citam o Cloud de passagem são ajustadas; o build do `apps/docs` passa.
- [ ] Charters: Integrações e serviços auxiliares, Servidor e conversas, Interface e desktop e Distribuição e operação, conforme a spec. O ROADMAP só se citar o Cloud como parte de um contexto.
- [ ] Commit `docs(servidor): charters e documentação sem o Cloud (2026-12-13-06)`.

### Tarefa 12: conferência na tela

- [ ] Pela skill `verify-dmz`, com a fixture isolada: o modo servidor (duas pessoas sintéticas) faz conversa, sala, bot novo, acesso ao bot e troca de dono como antes; o desktop sobe e abre o servidor pelos smokes automáticos, sem conferência na tela do modo local (emenda da Q301 da 2026-12-14-26). Marinho e Marfim, larga e estreita, nas telas que perderam ramos do Cloud.
- [ ] O que foi visto e o que não pôde ser visto vai ao ledger. Commit `docs(interface): conferência na tela da retirada do Cloud (2026-12-13-06)`.

### Tarefa 13: fechamento (orquestrador)

- [ ] Ledger e relatório (`docs/contexts/_templates/report.md`); a linha da 06 vira `entregue` com o link do PR.
- [ ] `git merge main`, gate local verde (lint, typecheck, `i18n:check`, testes das tarefas e catracas).
- [ ] Push, PR em rascunho, Auto-fix, label `full-ci`, verificação do Windows que o job `static` pedir (a mudança toca `electron/`: `pnpm test:electron` e `pnpm test:packaged-server`), marcar pronto uma vez, CI verde e merge pela ADR 0006.

## Efeitos e segurança

- **Exclusões:** os arquivos que o quadro da Tarefa 1 marca “sai”, aprovados pela Q8; nenhum dado nem volume.
- **Dependências:** só saem; nenhuma entra.
- **Sessões executoras** no canvas, pela Q13; elas não usam subagentes nem fazem push.
- **Git:** branch `dev/2026-12-13-06-retirar-cloud` e a auxiliar `-cliente`, só local; push, PR, label `full-ci` e merge pelo orquestrador, pelo `AGENTS.md`.
- Nenhum provedor nem serviço real; nenhuma credencial lida.

## Verificação e entrega

- Testes focados a cada tarefa; na junção e no fechamento, os de todas as tarefas e as catracas.
- Critérios de aceite da spec: o `git grep` das quatro constantes vazio fora do módulo de recusa; os arquivos “sai” fora do `git ls-files`; a recusa na partida com `DMZ_CLOUD_ROLE=home` e com `DMZ_ADMIN_URL`; as catracas sem a 2026-12-13-06.
- Gate completo no GitHub Actions com `full-ci`; verificação do Windows local quando pedida.
- O usuário testa no ambiente funcional depois do merge, e a mudança passa a `verificada`.
