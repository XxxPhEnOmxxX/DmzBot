# Plano — Retirar as conexões com os serviços do OpenMausBot

> Execução inline, conforme o [contrato](../../../../AGENTS.md). Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** nenhuma parte do DmzBot fala com serviços operados pelo OpenMausBot; o núcleo, a rede local, o Tailscale, o domínio próprio e as integrações com conta própria continuam.

**Arquitetura:** corte na entrada, de fora para dentro. Primeiro os comportamentos que mudam (com TDD), depois os clientes, rotas e telas de cada serviço, por último as pastas de infraestrutura e a documentação. Não há contrato, tabela, evento ou dependência novos.

**Stack:** Node 24, TypeScript, React, Electron, Vitest, POSIX sh, YAML dos workflows.

**Spec:** [2026-12-10-retirar-servicos-openmausbot.md](../specs/2026-12-10-retirar-servicos-openmausbot.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-09-10-retirar-servicos/grilling.md).

## Restrições globais

- Só o que a tabela de escopo da spec lista. Marca, `OMB_*`, links de documentação e do repositório do criador e `User-Agent` ficam para a 04; o código morto do Cloud home e do Team Cloud, para a 11.
- Fora do escopo: `docs/history/`, `apps/docs/` e os arquivos de dados já gravados nas instalações.
- TDD só onde um comportamento muda (Tarefas 1 a 4). Retiradas puras não ganham teste de ausência (decisão “Retiradas sem teste novo na mudança 10”). Testes que só cobrem o que sai são apagados junto com o código.
- Catálogos: chaves que saem deixam `src/locales/`, depois `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`. Se a 2026-12-10-01 já estiver em `main` no merge, só `en.json` e `pt-br.json` existem; se não, os arquivos que a 01 apaga resolvem o conflito pela exclusão.
- Após cada tarefa: `pnpm lint`, `pnpm typecheck` e os testes focados.
- Trabalho no worktree `DmzBot-10`, branch `dev/2026-12-09-10-retirar-servicos`. Commits locais ao fim de cada tarefa, no formato `tipo(contexto): resumo (2026-12-09-10)`, com autoria de Isaque Gonsalves e sem coautoria. Sem push; o merge em `main` acontece depois da 07 entregue e a pedido do usuário.

## Tarefas

### Tarefa 0: registro

- [ ] `docs/changes/README.md`: 10 com trilha `remoção`, resumo novo, `em andamento`, links da spec e do plano.
- [ ] `docs/changes/decisions.md`: entradas “Ordem 07, 01 em paralelo com 10, depois 04” e “Retiradas sem teste novo na mudança 10”, com as citações.
- [ ] Commit `docs(integracoes): 10 em andamento, com grilling, spec e plano (2026-12-09-10)`, com `grilling.md`.

### Tarefa 1: o boot recusa o modo Cloud

**Arquivos:** `server/index.ts`, `server/cloud-home-start.ts`. Teste novo: `server/cloud-home-refused.test.ts`, no molde de `server/hosted-workspace-refused.test.ts`.

- [ ] Teste: com `OMB_CLOUD_ROLE=home` (e, num segundo caso, só `OMB_CLOUD_ADMIN_URL`) numa fixture isolada, o servidor encerra com código 1 e a linha de log nomeia as variáveis de `CLOUD_HOME_KEYS`. Rodar. Esperado: FAIL.
- [ ] Recusar no boot e no supervisor. Atualizar os testes existentes que sobem o servidor em modo Cloud (os que passam a falhar por isso saem, registrados no ledger). Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(integracoes): o boot recusa o modo Cloud (2026-12-09-10)`.

### Tarefa 2: apps conectados só com chave própria

**Arquivos:** saem `electron/managed-composio.mjs` (+ `.d.mts`), `server/composio-broker-access.ts` e seus testes. Mudam `electron/main.mjs`, `server/cloud-connected-apps.ts`, `server/cloud-home-start.ts`, `server/grok-link.ts` e a tela de apps conectados.

- [ ] Testes: build empacotado sem `composioApiKey` nem `COMPOSIO_API_KEY` não faz requisição de registro e o estado de apps conectados pede a chave. Rodar. Esperado: FAIL.
- [ ] Retirar o broker e `OMB_COMPOSIO_BROKER*`. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(integracoes): apps conectados só com a chave própria da Composio (2026-12-09-10)`.

### Tarefa 3: login por e-mail só com SMTP próprio

**Arquivos:** `server/account-signin.ts` e o teste dele; a tela de entrada.

- [ ] Teste: sem `OMB_SIGNIN_SMTP_URL`, `enabled()` é falso e `start` responde indisponível, sem nenhuma chamada de rede. Rodar. Esperado: FAIL.
- [ ] Retirar o caminho pelo control plane. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(integracoes): login por e-mail só com SMTP próprio (2026-12-09-10)`.

### Tarefa 4: pareamento do celular sem relay

**Arquivos:** saem `server/phone-relay.ts`, `electron/relay-token.mjs` (+ `.d.mts`), o cliente de relay de `companion/src/e2e/`, `src/lib/e2e/relay-link.ts` e seus testes. Mudam `companion/src/e2e/descriptor.ts`, `packages/phone-protocol/src/pairing-link.ts`, `shared/pairing-link.ts`, `companion/src/e2e/gen-vectors.ts` e `vectors/v1.json`, `server/cli.ts` (`serve --relay`), `deploy/` (`OMB_PHONE_RELAY`).

- [ ] Teste: um descritor com `r` é recusado; o QR gerado leva só endereços diretos. Rodar. Esperado: FAIL.
- [ ] Retirar relay e campo `r`; regenerar os vetores sem os casos de relay. Rodar os testes de pareamento, companion e vetores. Esperado: PASS.
- [ ] Commit `feat(integracoes): pareamento do celular só por rede local, Tailscale ou domínio próprio (2026-12-09-10)`.

### Tarefa 5: contas, control plane, túnel e push

**Arquivos:** saem `electron/control-plane-client.mjs`, `companion-account-service.mjs`, `companion-account-*.mjs`, `managed-companion-*.mjs`, `companion-origin-gateway.mjs`, `companion-endpoint-need.mjs`, `desktop-companion-client.mjs` na parte de sufixos hospedados, `server/tunnel.ts`, `server/phone-push.ts` e seus testes; o comando `login` de `server/cli.ts`; `server/cloud-clock.ts` `CLOCK_HOSTS` (só no Cloud, inalcançável). Mudam `electron/main.mjs`, `electron/companion*.mjs`, telas de push e acesso remoto, `deploy/install.sh` (checagem de `accounts`).

- [ ] Retirar e atualizar os testes existentes. Rodar os testes tocados, `pnpm test:electron` focado e o typecheck. Esperado: PASS.
- [ ] Commit `feat(integracoes): sem contas, túnel nem push do OpenMausBot (2026-12-09-10)`.

### Tarefa 6: Cloud no desktop, serviços incluídos, @devs e páginas

**Arquivos:** saem `electron/cloud-account.mjs`, `cloud-accounts.mjs`, `cloud-signin.mjs`, `cloud-entry.mjs`, `cloud-buy.mjs`, `cloud-plan-ipc.mjs`, `cloud-team-plan.mjs`, `cloud-trial-notice.mjs`, `cloud-cancel-survey.mjs` (+ `.d.mts`) e seus testes; as telas `src/components/Cloud*` de conta, compra, plano, teste e cancelamento e os previews delas; `server/devs-report*.ts` e a rota; publicação em `mausbot.page`. Mudam `server/included-services.ts`, `src/lib/whats-new.ts`, `src/lib/app-links.ts`, `src/lib/onboarding.ts` e `src/components/OrganizationSettings.tsx` (portal padrão), `src/lib/page-open.ts`, `server/routes/published-apps.ts`, `electron/launch-probes.mjs`, `src/lib/launch-marks.ts`, menus e Configurações.

- [ ] Retirar, cortando os módulos de Cloud que só têm uso com conta conectada no ponto de entrada (ficam mortos para a 11, listados no ledger). Atualizar os testes existentes e os catálogos. Rodar os testes tocados, `pnpm test:electron` focado, `pnpm i18n:check` e o typecheck. Esperado: PASS.
- [ ] Commit `feat(integracoes): sem Cloud, serviços incluídos, @devs nem páginas do OpenMausBot (2026-12-09-10)`.

### Tarefa 7: infraestrutura dos serviços

**Arquivos:** `git rm -r relay cloudflare connector`; `pnpm-workspace.yaml` e `pnpm-lock.yaml` (`pnpm install --lockfile-only`); `package.json` (`broker:*`); `vite.config.ts`; `scripts/ci-scope.mjs` e o teste; `.github/workflows/relay-image.yml`, `connector-release.yml`, os trechos de `docker.yml` e `ci.yml` que constroem ou testam o que sai; `.github/CODEOWNERS` (`/cloudflare/control-plane/`); `scripts/testing/vitest-shard-weights.json`.

- [ ] Retirar e atualizar os testes existentes. Rodar `scripts/ci-scope.test.ts`, `scripts/ci-workflow.test.ts` e `pnpm install --frozen-lockfile`. Esperado: PASS.
- [ ] Commit `chore(distribuicao): sem relay, workers da Cloudflare nem connector do OpenMausBot (2026-12-09-10)`.

### Tarefa 8: o que a busca ainda encontrar e a documentação

- [ ] Rodar a busca do critério de aceite da spec. Cada resto no escopo sai; fora do escopo, parar e reportar.
- [ ] Charters de Integrações e de Distribuição conforme a spec; apagar `docs/cloud-pro.md`, `docs/team-cloud.md`, `docs/phone-relay-server.md` e a parte de broker de `docs/composio.md`, corrigindo os links para eles em `docs/` fora de `history/`; seção nova em `docs/self-hosting.md`.
- [ ] Rodar os testes de docs (`scripts/testing/verification-docs.test.ts` e afins). Esperado: PASS.
- [ ] Commit `docs(integracoes): charters e guias sem os serviços do OpenMausBot (2026-12-09-10)`.

## Efeitos e segurança

- Exclusão de arquivos aprovada com este plano: `relay/`, `cloudflare/`, `connector/`, os módulos e testes listados nas Tarefas 2 a 6, os workflows `relay-image.yml` e `connector-release.yml` e os guias `cloud-pro.md`, `team-cloud.md` e `phone-relay-server.md`.
- Lockfile: só perde o pacote `cloudflare/control-plane` e o que só ele trazia. Nenhuma dependência ou versão nova.
- Sem migração. Dados ligados aos serviços nas instalações não são tocados.
- Nenhum serviço externo é usado. Sem subagentes.
- Git: branch `dev/2026-12-09-10-retirar-servicos` em worktree próprio, commits locais, sem push.

## Verificação e entrega

- [ ] Gate inteiro na cópia Linux do WSL, sobre o último commit: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm test`, `pnpm build`, `pnpm test:electron` e `pnpm test:packaged-server`. Falhas classificadas como vindas da 10 (corrigidas com teste), anteriores (comprovadas no commit base `d905b529`) ou instáveis sob carga (comprovadas rodando sozinhas).
- [ ] Fixture isolada (`docs/verification/README.md`): servidor sobe sem variáveis de serviço; a rota do @devs responde 404; com `OMB_CLOUD_ROLE=home`, encerra com código 1.
- [ ] Conferência na tela: Configurações (apps conectados sem chave, acesso remoto, celular), entrada sem login por e-mail e menus sem Cloud, em Midnight e Daylight, tela larga e estreita, com dados de teste.
- [ ] Revisão do diff inteiro.
- [ ] `ledger.md` e `report.md` em `.superpowers/sdd/2026-12-09-10-retirar-servicos/`. Depois, 10 `entregue` no registro, após o merge em `main` pedido pelo usuário.
- A saída é o teste do usuário no ambiente funcional.
