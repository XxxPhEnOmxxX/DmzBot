# Plano — Trocar a identidade herdada do OpenMausBot

> Execução inline, nesta sessão, conforme o [contrato](../../../../AGENTS.md). Subagentes só para leitura e revisão. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** o DmzBot se identifica como `com.dmzbot.app`, `dmzbot://`, `_dmzbot._tcp` e `dmzbot`, e não mais como o OpenMausBot.

**Arquitetura:** troca direta dos literais, a partir dos pontos de definição de cada camada. Não há constante central, catraca nova (Q17), migração nem contrato novo.

**Stack:** Node 24, TypeScript, ESM `.mjs` no Electron, React, Vitest, YAML do electron-builder, POSIX sh, Swift e plist do helper de fala.

**Spec:** [2026-12-10-trocar-identidade.md](../specs/2026-12-10-trocar-identidade.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-09-09-trocar-identidade/grilling.md).

## Restrições globais

- Só os identificadores da tabela de escopo da spec mudam. Ficam como estão `.openmausbot` (diretório), `OMB_*`, `OpenMausBot` e `MausBot` em texto, `openmausbot:<tipo>` (mensagens internas), `@openmausbot/*` fora o companion, `dist-server/openmausbot.js`, `/opt/openmausbot-browser` e `/opt/OpenMausBot`.
- Fora do escopo: `docs/history/`, `docs/superpowers/`, `apps/docs/`, `cloudflare/`, `connector/` e `relay/`.
- A troca do comando é revisada por ocorrência. A busca de candidatos é `(?<![\w./@-])openmausbot(?![\w.:/@-])`, e só muda o que é comando ou pacote.
- Textos de catálogo: troca nos 19 arquivos de `src/locales/`, depois `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- TDD em cada tarefa: primeiro o teste do ponto de definição passa a afirmar o nome novo e falha, depois vem a troca.
- Commits locais ao fim de cada tarefa, no formato `tipo(contexto): resumo (2026-12-09-09)`, com autoria de Isaque Gonsalves e sem coautoria. Sem push.

## Tarefas

### Tarefa 0: registro

- [ ] `docs/changes/README.md`: 09 `em andamento`, com links da spec e do plano. Nova linha `aberta`: 2026-12-10-04, feature, plataforma, remover todas as menções restantes ao OpenMausBot (marca, diretório, `OMB_` → `DMZ_`, pacotes e nomes de arquivo, docs), fora os avisos de licença e os domínios da 10.
- [ ] `docs/changes/decisions.md`: entrada com o pedido de remoção total, a informação de que não há usuários em produção (sem migração) e a dispensa de teste novo para a remoção (Q17).
- [ ] Commit `docs(distribuicao): 09 em andamento, spec, plano e mudança de remoção total (2026-12-09-09)`, com o `grilling.md`.

### Tarefa 1: atribuição na catraca do upstream

**Arquivo:** `scripts/testing/upstream-ref-ratchet.test.ts` (só comentários).

- [ ] Trocar o comentário `// 09: identity…` por `// 2026-12-10-04: …` (links de docs e suporte, `APP_REPOSITORY`, mantenedor, catálogos, links do Podman). `server/tool-schema-profile.ts` e `server/webhooks.ts` passam para um grupo `// upstream issues cited in comments (allowed by AGENTS.md)`. Os números não mudam.
- [ ] Vai no commit da Tarefa 8.

### Tarefa 2: appId e derivados

**Arquivos:** `electron-builder.yml` (`appId`), `package.json` (`desktopName`), `electron/app-install/names.mjs`, `electron/desktop-notifications.mjs`, `electron/cua.mjs`, `electron/cua-linux-runtime.cjs`, `electron/main.mjs` (`.desktop`), `electron/resources/speech-helper-Info.plist`, `electron/resources/speech-helper.swift`, `server/local-computer.ts`, `scripts/smoke-cua*.mjs`, `scripts/smoke-linux-*.mjs`, `scripts/verify-linux-package.mjs`. Testes: `electron/app-install*.node-test.mjs`, `electron/app-install-test-fixture.mjs`, `electron/cua-linux-runtime.test.mjs`, `electron/local-app-windows.node-test.mjs`, `electron/screen-status.node-test.mjs`, `server/local-computer.test.ts`.

- [ ] Testes passam a esperar `com.dmzbot.app…`. Rodar `npx vitest run server/local-computer.test.ts electron/cua-linux-runtime.test.mjs` e `pnpm test:electron` focado. Esperado: FAIL.
- [ ] Trocar os literais. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(distribuicao): appId com.dmzbot.app (2026-12-09-09)`.

### Tarefa 3: protocolo `dmzbot://`

**Arquivos:**

- Desktop: `electron-builder.yml` (`protocols`, com o nome do protocolo `DmzBot package install`), `electron/app-link.mjs`, `app-link.d.mts`, `chat-link.mjs`, `team-join.mjs`, `team-join-main.mjs`, `cloud-entry.mjs`, `organization-entry.mjs`, `server-address.mjs`, `talk-main.mjs`, `app-launches.mjs`, `boat-sign-in-store.mjs`, `app-install/installer.mjs` e `main.mjs`.
- Updater vendorizado: `scripts/patch-organization-updater.mjs` e `electron/vendor/electron-updater.cjs`.
- Interface: `src/lib/thread-refs.ts`, `src/pair/PairPage.tsx`, `src/local-app-window.tsx`, `src/components/ChatLinks.tsx`, `src/components/CloudAccountSettings.tsx` e `src/types/ogb.d.ts`.
- Compartilhado e celular: `shared/settings-link.ts`, `shared/use-my-computer.ts`, `packages/phone-protocol/src/pairing-link.ts`, `pairing-code.ts` e `companion/src/index.ts`.
- Testes `.test.*` e `.node-test.mjs` desses arquivos.

- [ ] Testes passam a usar e esperar `dmzbot://`. Incluir um caso em `electron/app-link.node-test.mjs`: um link `openmausbot://` é ignorado. Rodar focado. Esperado: FAIL.
- [ ] Trocar os literais. Rodar `npx vitest run` nos testes tocados e `pnpm test:electron`. Esperado: PASS.
- [ ] Commit `feat(distribuicao): protocolo dmzbot:// sem alias (2026-12-09-09)`.

### Tarefa 4: Bonjour e mDNS

**Arquivos:** `companion/src/mdns.ts`, `companion/src/index.ts`, `companion/src/endpoints.ts`, `companion/src/control.ts`, `electron-builder.yml` (`NSBonjourServices`), `src/lib/companion-pairing.ts` e `electron/main.mjs`. Testes: `companion/test/mdns.test.ts`, `endpoints.test.ts`, `control.test.ts`, `proxy.test.ts`, `shared/pairing-link.test.ts` e `src/lib/companion-pairing.test.ts`.

- [ ] Testes passam a esperar `_dmzbot._tcp` e `dmzbot-<hash>.local`. Rodar os testes do companion e `npx vitest run shared/pairing-link.test.ts src/lib/companion-pairing.test.ts`. Esperado: FAIL.
- [ ] Trocar. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(integracoes): serviço Bonjour _dmzbot._tcp (2026-12-09-09)`.

### Tarefa 5: pacote, comando e Linux

**Arquivos:**

- Pacote e comando: `package.json` (`name`), `scripts/build-npm-package.mjs` (nome, bin, README gerado, keywords), `companion/package.json` (nome e bin) e `pnpm-lock.yaml` (via `pnpm install --lockfile-only`; nenhuma versão muda).
- Linux: `electron-builder.yml` (`executableName`, pacotes deb/rpm/pacman, recurso AppArmor), `build/linux-openmausbot-browser.apparmor` renomeado para `build/linux-dmzbot-browser.apparmor` com o perfil `dmzbot-browser`, `build/linux-after-install.sh` e `build/linux-after-remove.sh`.
- Mensagens de runtime: `server/browser/chrome/host-setup.ts` (`LIBRARIES_COMMAND`, `APPARMOR_PROFILE_NAME`), os textos de comando em `server/`, `electron/`, `src/`, `shared/` e `deploy/`, e os 19 catálogos.
- Testes ligados a cada arquivo: `scripts/build-npm-package*.test.*`, `scripts/after-pack.test.mjs`, `server/browser/chrome/*.test.ts`, `server/cli*.test.ts` e `scripts/server-installer.test.ts`.

- [ ] Testes de `build-npm-package`, `host-setup` e do pacote Linux passam a esperar `dmzbot`. Rodar focado. Esperado: FAIL.
- [ ] Trocar pacote, bin, executável, AppArmor e scripts de instalação. Rodar de novo. Esperado: PASS.
- [ ] Revisar cada candidato da busca de comando e trocar só comando ou pacote. Nos catálogos, trocar os mesmos trechos nos 19 arquivos, rodar `node scripts/generate-locale.mjs --record-hashes` e depois `pnpm i18n:check` e `npx vitest run src/locales/`. Esperado: PASS.
- [ ] Commit `feat(distribuicao): pacote e comando dmzbot (2026-12-09-09)`.

### Tarefa 6: serviços, rótulos, partições, MCP e helper

**Arquivos:**

- Serviços: `server/service-unit.ts` (`com.dmzbot.serve`, `com.dmzbot.sentinel`) e `electron/server-install-plan.mjs` (`.dmzbot-server`, `dmzbot-server.service`, `com.dmzbot.server`).
- Rótulos: `server/container-computer.ts`, `server/vps-computer.ts`, `server/container-isolation.ts`, `deploy/podman/install.sh`, `server/testing/index-fixture.ts`, `scripts/verify-desktop-viewer.ts` e `scripts/verify-ios-local-vm.ts`.
- Partições: `electron/main.mjs` (`dmzbot-desktop-viewer`, `dmzbot-desktop-workspace-*`).
- `serverInfo` dos MCPs e helper: `server/lent-mcp.ts`, `server/harness-mcp-request.ts` e `electron/resources/speech-helper.swift`.
- Testes: `server/service-unit.test.ts`, `server/service-cli.test.ts`, `server/sentinel/cli.test.ts`, `server/index-12.test.ts`, `scripts/testing/podman-installer.test.ts` e os testes de `lent-mcp`, `harness-mcp-request` e `server-install-plan`.

- [ ] Testes passam a esperar os nomes novos. Rodar focado. Esperado: FAIL.
- [ ] Trocar. Rodar de novo. Esperado: PASS.
- [ ] Commit `feat(distribuicao): serviços, rótulos e partições dmzbot (2026-12-09-09)`.

### Tarefa 7: o que a busca ainda encontrar

- [ ] Rodar a busca do critério 1 da spec. Cada resto é trocado se estiver no escopo; se não estiver, parar e reportar. A exceção do Kotlin é a única prevista.
- [ ] Rodar `pnpm lint` e `pnpm typecheck`.

### Tarefa 8: documentação, charters e catraca do upstream

- [ ] `docs/` (fora de `history/` e `superpowers/`): nomes novos onde cita comando, protocolo, appId, Bonjour, serviços ou rótulos. Nada sobre migração.
- [ ] Charters: Distribuição e operação (identidade de build, pacotes, serviços), Interface e desktop (protocolo, partições), Integrações e serviços auxiliares (Bonjour, companion, pareamento) e Provedores e ferramentas (rótulos de computador, `serverInfo`), onde citam esses nomes.
- [ ] Rodar a `upstream-ref-ratchet`, `scripts/testing/comment-history.test.ts` e os testes de docs. Esperado: PASS.
- [ ] Commit `docs(distribuicao): identidade dmzbot na documentação, nos charters e na catraca do upstream (2026-12-09-09)`.

## Efeitos e segurança

- Sem migração de dados nem de banco. Serviços, contêineres e partições de builds anteriores ficam órfãos (aceito no grilling).
- O pacote npm não é publicado. Nenhum serviço externo, dependência nova ou versão nova. O lockfile muda só no nome do companion.
- Sem subagentes de escrita. Revisão do diff por subagente Sonnet só leitura, pela delegação vigente.
- Git: commits locais em `main`, sem push.

## Verificação e entrega

- [ ] Gate inteiro na cópia Linux do WSL, sobre o último commit: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm test` (4 workers), `pnpm build`, `pnpm test:electron` e `pnpm test:packaged-server`. As falhas são classificadas como na 04: vindas da 09 (corrigidas com teste), anteriores (as 9 da 2026-12-10-02, comprovadas no commit base) ou instáveis sob carga (comprovadas rodando sozinhas).
- [ ] Revisão do diff inteiro: nenhum `.openmausbot`, `OMB_`, `@openmausbot/` fora do companion nem mensagem interna `openmausbot:` foi trocado por engano.
- [ ] `.superpowers/sdd/2026-12-09-09-trocar-identidade/ledger.md` e `report.md`. Depois, 09 `entregue` no registro, com commit, spec, plano e relatório.
- A conferência visual não se aplica, porque nenhum texto de tela muda além do comando citado. A saída é o teste do usuário com um build no ambiente funcional: o app instala como DmzBot, abre `dmzbot://` e o companion aparece como `_dmzbot._tcp`.
