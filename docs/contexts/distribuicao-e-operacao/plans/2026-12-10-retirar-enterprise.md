# Plano — Retirar a camada Enterprise do OpenMausBot

> Execução inline, nesta sessão, conforme o [contrato](../../../../AGENTS.md). Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** `enterprise/` sai do repositório e `admin`, `billing`, `budgets` e `whitelabel` ficam sempre disponíveis, sem licença, edição ou login hospedado.

**Arquitetura:** retirada de fora para dentro. Primeiro os consumidores deixam de perguntar por entitlement e edição; depois saem a maquinaria de licença, o login hospedado e, por último, a pasta e o ponto de carga em `server/enterprise.ts`. Não há contrato, tabela, evento ou dependência novos.

**Stack:** Node 24, TypeScript, React, Vitest, POSIX sh, YAML dos workflows.

**Spec:** [2026-12-10-retirar-enterprise.md](../specs/2026-12-10-retirar-enterprise.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-10-07-retirar-enterprise/grilling.md).

## Restrições globais

- Só o que a tabela de escopo da spec lista. Menções ao OpenMausBot, `OMB_*`, `server/enterprise.ts` como nome de arquivo e os domínios ficam para a 04 e a 10.
- Fora do escopo: `docs/history/`, `apps/docs/`, `cloudflare/`, `relay/` e os arquivos de licença já gravados nas instalações.
- TDD só onde um comportamento fica ou muda (Tarefas 1, 2 e 4). Retiradas puras não ganham teste de ausência (decisão “Retiradas sem teste novo na mudança 07”). Testes que só cobrem o que sai são apagados junto com o código.
- Catálogos: chaves que saem são retiradas dos 19 arquivos de `src/locales/`, depois `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- Após cada tarefa: `pnpm lint`, `pnpm typecheck` e os testes focados.
- Commits locais ao fim de cada tarefa, no formato `tipo(contexto): resumo (2026-12-10-07)`, com autoria de Isaque Gonsalves e sem coautoria. Sem push.

## Tarefas

### Tarefa 0: registro

- [ ] `docs/changes/README.md`: 07 `em andamento`, com links da spec e do plano; 04 com o escopo ampliado.
- [ ] Commit `docs(distribuicao): 07 em andamento, com grilling, spec, plano e a 04 ampliada (2026-12-10-07)`, com `grilling.md` e a entrada de `decisions.md`.

### Tarefa 1: funcionalidades sem entitlement no servidor

**Arquivos:** `server/brand.ts`, `server/spend.ts`, `server/index.ts` (preços de `billing`), `server/routes/status.ts` (`/api/fleet`). Testes: `server/brand.test.ts`, os testes de `spend`, `billing` e da rota de frota.

- [ ] Os testes passam a afirmar marca de `brand.json`, teto de gasto, preços de venda e `/api/fleet` disponíveis sem licença (sem `isEntitled`). Rodar focado. Esperado: FAIL.
- [ ] Retirar os parâmetros `isEntitled` e as chamadas a `entitled()` desses pontos. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(distribuicao): marca, orçamento, cobrança e frota sem licença (2026-12-10-07)`.

### Tarefa 2: interface sem edição nem licença

**Arquivos:** `src/components/UsageBudget.tsx`, `WorkspacesSection.tsx`, `PeopleSection.tsx`, `SignInAccessCard.tsx`, `settings/SettingsWindow.tsx`, `settings/pages/OverviewPage.tsx`, `src/state/config-status.ts`, `src/lib/config-status-frame.ts`, `src/lib/usage-snapshot.ts`, os previews (`boat-sign-in-preview`, `github-sign-in-preview`, `storage-preview`). Saem `LicenceCard.tsx`, `LicenseExpiryBanner.tsx`, `src/lib/licence-state.ts`, `src/licence-preview.tsx` e seus testes. Catálogos.

- [ ] Testes de `UsageBudget`, `WorkspacesSection`, `usage-snapshot` e das páginas de Configurações passam a afirmar as seções pelas próprias condições, sem `edition`, e Configurações sem cartão nem banner de licença. Rodar focado. Esperado: FAIL.
- [ ] Retirar `edition` do estado e do frame, os componentes de licença e as chaves de catálogo que só eles usam. Rodar de novo, mais `pnpm i18n:check`. Esperado: PASS.
- [ ] Commit `feat(interface): Configurações sem licença nem edição (2026-12-10-07)`.

### Tarefa 3: maquinaria de licença no servidor

**Arquivos:** saem `server/license-source.ts`, `license-proof.ts`, `license-seats.ts`, `server/routes/license.ts` e os testes `license-*.test.ts` e `routes/license.test.ts`. Mudam `server/index.ts` (`/api/edition`, `edition` em `configStatus` e no frame, releitura, aviso de partida, `LICENSE_PLACE`), `server/request-auth.ts` (leitura de licença pelo connector), `server/routes/config.ts` e `server/routes/seats.ts` (limite de assentos), `server/enterprise.test.ts`.

- [ ] Retirar e atualizar os testes existentes que citam o que saiu. Rodar os testes tocados, mais `server/request-auth.test.ts` e os testes de `config` e `seats`. Esperado: PASS.
- [ ] Commit `feat(distribuicao): servidor sem licença, edição nem limite de assentos (2026-12-10-07)`.

### Tarefa 4: login do workspace hospedado

**Arquivos:** `server/index.ts` (`workspaceAccess`, rotas `/api/auth/hosted/*`, `sharedWorkspaceFullAccessEnabled`, membership pelo portal, `createHostedSlackRoutes`), `server/routes/threads.ts`, `server/hosted-slack.ts`. Saem `server/hosted-access.test.ts` e as partes de `server/hosted-models-api.test.ts` que dependem de `workspace-access`.

- [ ] Teste novo de boot: com `OMB_ADMIN_URL` definido numa fixture isolada, o servidor encerra com código diferente de zero e a linha de log nomeia as variáveis. Rodar. Esperado: FAIL.
- [ ] Recusar o boot, retirar o login hospedado e seus dependentes. Reescrever `hosted-models-api.test.ts` sem `workspace-access` (ou apagá-lo, se tudo nele depender do login, registrando no ledger). Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(distribuicao): sem login de workspace hospedado; o boot recusa o modo hospedado (2026-12-10-07)`.

### Tarefa 5: a pasta e o ponto de carga

**Arquivos:** sai `enterprise/`. `server/enterprise.ts` fica só com a configuração do modo hospedado (`hostedWorkspaceConfigured`, `hostedWorkspaceConfiguration`, `workspaceMembership`, `sharedWorkspaceFullAccessConfigured`); saem carga da camada, `entitled()`, edição, licença e tipos de acesso. `server/enterprise.test.ts` reduzido ao que fica.

- [ ] `git rm -r enterprise` e a redução de `server/enterprise.ts`. Rodar `pnpm typecheck` e `npx vitest run server/enterprise.test.ts server/brand.test.ts`. Esperado: PASS.
- [ ] Commit `feat(distribuicao): sem a camada enterprise/ do OpenMausBot (2026-12-10-07)`.

### Tarefa 6: connector sem licença

**Arquivos:** sai `connector/src/licence.ts` e `connector/test/licence-write.test.ts`. Mudam `connector/src/customer-run.ts`, `protocol.ts`, `audit.ts`, `adopted-home.ts`, `main.ts`, `policy.ts`, `connector/test/customer-run.test.ts` e `connector/test/fake-admin.ts`.

- [ ] Retirar e atualizar os testes existentes. Rodar os testes e o typecheck do connector. Esperado: PASS.
- [ ] Commit `feat(integracoes): connector sem licença (2026-12-10-07)`.

### Tarefa 7: implantação, CI e build

**Arquivos:** `compose.yaml`, `deploy/docker-compose.yml`, `deploy/install.sh` (opção, validação e `report_licence`), `scripts/server-installer.test.ts`; `.github/workflows/ci.yml` (job `foss` e sua entrada no agregador e em `ci-scope`), `.github/workflows/contributors.yml`, `.github/CODEOWNERS`, `docker.yml`, `npm-package.yml`; `scripts/bundle-server.mjs`, `scripts/build-npm-package.mjs`, `scripts/ci-scope.mjs`, `scripts/ci-scope.test.ts`, `scripts/testing/vitest-shard-weights.json`, `vite.config.ts`, `server/bot-box/env.test.ts`.

- [ ] Retirar de implantação, CI e build, atualizando os testes existentes. Rodar `scripts/server-installer.test.ts`, `scripts/ci-scope.test.ts` e `server/bot-box/env.test.ts`. Esperado: PASS.
- [ ] Commit `chore(distribuicao): implantação, CI e build sem licença nem enterprise/ (2026-12-10-07)`.

### Tarefa 8: o que a busca ainda encontrar e a documentação

- [ ] Rodar a busca do critério de aceite da spec. Cada resto no escopo sai; fora do escopo, parar e reportar.
- [ ] Charter de Distribuição e operação conforme a spec; charters de Servidor e conversas e Interface e desktop onde citam licença, edição ou login hospedado; `docs/` fora de `history/`.
- [ ] Rodar os testes de docs (`scripts/testing/verification-docs.test.ts` e afins). Esperado: PASS.
- [ ] Commit `docs(distribuicao): charters sem licença Enterprise (2026-12-10-07)`.

## Efeitos e segurança

- Exclusão de arquivos aprovada com este plano: `enterprise/`, os módulos e testes de licença, `LicenceCard`, `LicenseExpiryBanner`, `licence-state`, `licence-preview`, `connector/src/licence.ts`, `hosted-access.test.ts` e `contributors.yml`.
- Sem migração. `license.key` e `license.last-good` nas instalações não são tocados.
- Nenhum serviço externo, dependência ou versão nova. Sem subagentes.
- Git: commits locais em `main`, sem push.

## Verificação e entrega

- [x] Gate inteiro na cópia Linux do WSL, sobre o último commit: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm test`, `pnpm build`, `pnpm test:electron` e `pnpm test:packaged-server`. Falhas classificadas como vindas da 07 (corrigidas com teste), anteriores (comprovadas no commit base `daf030fa`) ou instáveis sob carga (comprovadas rodando sozinhas). (feito pelo gate da 10 sobre `298722986a`, completado pela conferência das falhas, `pnpm test:packaged-server` e a correção dos evals; o agregador `CI` com `full-ci` no PR não foi rodado.)
- [x] Fixture isolada (`docs/verification/README.md`): servidor sobe sem licença; `/api/edition` e `/api/license` respondem 404; teto de gasto e preços de venda funcionam. (não verificado: usuário não admin barrado.)
- [x] Conferência na tela: Configurações (visão geral, pessoas, uso e orçamento, instalações) em Midnight e Daylight, tela larga e estreita, com dados de teste, sem cartão nem banner de licença. (não verificado: Instalações, que só aparece com agente de frota.)
- [x] Revisão do diff inteiro.
- [x] `.superpowers/sdd/2026-12-10-07-retirar-enterprise/ledger.md` e `report.md`. Depois, 07 `entregue` no registro.
- A saída é o teste do usuário no ambiente funcional.
