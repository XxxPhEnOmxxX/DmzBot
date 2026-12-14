# Plano — Retirar o Tailscale do produto (2026-12-14-11)

> Execução por um executor do canvas, uma tarefa por vez, numa sessão limpa por tarefa. O orquestrador revisa cada commit antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** o produto deixa de oferecer e aceitar o Tailscale, sem travar quem o usava e sem perder o que funciona sem ele.

**Spec:** [2026-12-14-retirar-tailscale](../specs/2026-12-14-retirar-tailscale.md). **Grilling:** [Q239 a Q249](../../../../.superpowers/sdd/2026-12-14-11-retirar-tailscale/grilling.md).

**Stack:** Node 24, TypeScript, Electron, React, Vitest, `node --test` e Oxlint. Nenhuma dependência nova.

**Emenda de 2026-12-14:** [sem compatibilidade com dados antigos](../../../changes/decisions.md#14-11-sem-compatibilidade); nenhum teste de leitura, conversão ou limpeza de dado salvo.

**Quando:** depois do merge da 2026-12-13-06 (que leva `cloud-rail.mjs` e o handler de pares, Q246). A Tarefa 0 confere isso.

## Restrições globais

- **Escopo:** só o da spec. Link do celular inteiro, bot-link e empréstimo ficam.
- **Remoção com aprovação:** os arquivos listados na spec saem com esta aprovação; qualquer outro arquivo a remover que a Tarefa 1 achar vai ao orquestrador antes.
- **Modo local intacto** fora do Tailscale: a bateria do companion, do `lan-share`, do pareamento, do bot-link e do empréstimo passa sem mudar expectativa, salvo as do Tailscale.
- **Camadas:** `scripts/check-layer-imports.mjs` só pode descer.
- **Commits** `tipo(contexto): resumo (2026-12-14-11)`, autoria Isaque Gonsalves, sem coautoria. Testes vermelhos vistos antes. Vitest com `--maxWorkers=2`.

## Tarefas

### Tarefa 0: base

- [ ] Conferir que a 2026-12-13-06 está `entregue` e o que ela já levou (`cloud-rail.mjs`, `tailscale-peers`, `system-prompt.ts:239`).
- [ ] Worktree `.claude/worktrees/2026-12-14-11-retirar-tailscale`, branch `dev/2026-12-14-11-retirar-tailscale`, da `main`; `pnpm install --frozen-lockfile`; linha `em andamento`.
- [ ] Ledger com o quadro das tarefas.

### Tarefa 1: inventário de remoção e catraca

- [ ] Refazer `git grep -il tailscale` (e `tailnet`, `ts.net`, `100.64`) na base, arquivo por arquivo, com o destino de cada um (sai, muda, fica por histórico) no ledger. Arquivo a remover fora da spec: ao orquestrador.
- [ ] `scripts/testing/no-tailscale.test.ts`: a lista fixa de onde o termo ainda pode aparecer; nasce com a lista final esperada e fica vermelha até a Tarefa 7.
- [ ] Commit `test(distribuicao): catraca das menções ao Tailscale (2026-12-14-11)`.

### Tarefa 2: servidor e CLI

**Arquivos:** `server/tailscale.ts` e `tailnet-listener.ts` (saem), `server/lan-host.ts` (novo), `lan-share.ts`, `lan-address.ts`, `index.ts` (linhas), `cli*.ts`, `service-cli.ts`, `config.ts`, `headless/`, `routes/share-computer.ts`, `routes/bot-link.ts` (texto), `app-settings/`, `perf/launch-timings.ts`, `testing/desktop-parent.mjs`.

- [ ] **Testes vermelhos:** `--tailscale` dá `unknown argument` e some do uso; `cliStartup.access` sem `"tailscale"`; nenhum código de marca (`clearLeftoverTailscaleServe` sai); `/api/share/addresses` só `lan`; `lan-share` sem import da tailnet; `remote.tailscale` fora do registro.
- [ ] Implementar. Commit `refactor(servidor): servidor e CLI sem Tailscale (2026-12-14-11)`.

### Tarefa 3: rede privada sem `*.ts.net` e 100.64/10

**Arquivos:** `electron/server-address.mjs`, `shared/private-host.ts`, `server/bot-link/protocol.ts`, `server/remote-teammates.ts`, `packages/phone-protocol/src/pairing-code.ts`, `scripts/mcp-base-url.ts`; testes.

- [ ] **Testes vermelhos:** `http:` em `*.ts.net` e 100.64/10 recusado nos seis pontos; loopback e rede local aceitos; `serverTransport` sem `"tailscale"`.
- [ ] Implementar. Commit `fix(identidade): http só em loopback e rede local (2026-12-14-11)`.

### Tarefa 4: desktop

**Arquivos:** `electron/tailnet.mjs`, `tailscale-check.mjs`, `tailnet-share.mjs`, `desktop-companion-client.mjs` (saem); `main.mjs`, `preload.cjs`, `bridge-contract.json`, `companion.mjs`, `companion-settings.mjs`, `phone-link-routes.mjs`, `server-probe.mjs`, `place-reach.mjs`, `server-install-plan.mjs`, `organization-entry.mjs`, `keep-awake.mjs`, `launch-probes.mjs`; testes `node --test`.

- [ ] **Antes de apagar `desktop-companion-client.mjs`** (achado do inventário da 2026-12-14-22): ele gera o `--dmz-local-origin`, sem o qual o `preload.cjs` (`:65-66`) trata qualquer página como local. O argumento muda de lugar antes, com teste de que uma página remota não recebe as chaves locais da ponte. Os usos de `desktopRemoteAccess` em `main.mjs` vão ao ledger, com `arquivo:linha`, como roteiro para a 2026-12-14-22.
- [ ] **Testes vermelhos:** uma página remota não recebe as chaves locais da ponte; contrato da ponte sem as chaves do Tailscale; `credentials.bin` e `companion-settings.json` sem campos nem rota do Tailscale nos tipos; nenhum código de `tailnet-serve.marker`; diagnósticos sem os estados do Tailscale.
- [ ] Implementar. Commit `refactor(desktop): desktop sem Tailscale e sem o modo cliente do companion (2026-12-14-11)`.

### Tarefa 5: companion e contrato do celular

**Arquivos:** `companion/src/` (rotas, listener, endpoints, mdns, control, index, e2e), `packages/phone-protocol/src/` (`pairing-link.ts`, `responses.ts`, `app-settings.ts`), reexports em `shared/`.

- [ ] **Testes vermelhos:** só Wi-Fi e HTTPS como vias; o kind `tailnet` fora do contrato; `routes: "local"` vale como só Wi-Fi; `remote.tailscale` fora do esquema.
- [ ] Implementar. Commit `refactor(integracoes): companion do celular sem a via Tailscale (2026-12-14-11)`.

### Tarefa 6: interface

**Arquivos:** os de `src/` da spec, `src/components/settings/settings-index.ts`, `shared/settings-places.ts`, `shared/server-setup.ts`, catálogos e `source-hashes.json`, prévias.

- [ ] **Testes vermelhos** de componente: Dispositivos, assistente do celular, compartilhamento e "Conectar outro computador" sem opções do Tailscale; `RemoteComputerSection` sem a opção companion; `PairCodePanel` sem `serve --tailscale`; `remoteClient.active` intacto.
- [ ] Implementar; `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`. Commit `refactor(interface): telas sem Tailscale (2026-12-14-11)`.

### Tarefa 7: documentação, scripts e catraca verde

**Arquivos:** os docs da spec, charters, `README.md`, `scripts/doctor.mjs`, `deploy/update-npm.sh` e `deploy/e2e/update-npm.sh` (saem) e o teste deles, a frase do macOS se houver.

- [ ] Reescrever as páginas sem o Path C e sem o Tailscale; `dev:doctor` sem a seção; scripts removidos com os testes.
- [ ] A catraca da Tarefa 1 fica verde.
- [ ] Commit `docs(distribuicao): documentação sem Tailscale (2026-12-14-11)`.

### Tarefa 8: fechamento

- [ ] Conferir na tela, numa instância isolada (skill `verify-dmz`), Dispositivos e o "Conectar outro computador" no desktop, e o pareamento do celular pela Wi-Fi.
- [ ] Ledger e relatório; linha `entregue` com o link do PR.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `node --test` do Electron e as baterias tocadas; push; PR em rascunho com `full-ci`; pronto uma vez; CI verde.
- [ ] Code Review do agente #8; correções até APROVADO; merge pela ADR 0006.
