# Plano — Valor gravado `computer` e usuário Linux `dmzbot`

Mudança 2026-12-12-14. Spec: [2026-12-13-valor-maus.md](../specs/2026-12-13-valor-maus.md). Branch `dev/2026-12-12-14-valor-maus`, worktree próprio. Execução inline, nesta sessão, sem subagentes.

**Objetivo:** trocar `maus` por `computer` no que é gravado e por `dmzbot` no usuário Linux, sem mudar comportamento.

**Restrições globais:**
- Sem conversão, alias ou mensagem própria para `maus`.
- `cloud`, `box`, `DATA_FORMAT`, as versões dos pacotes, `/data`, o UID 1001 e os textos das telas não mudam.
- Nomes de exemplo nos testes ficam.
- Nenhuma dependência nova. Commits `tipo(contexto): resumo (2026-12-12-14)`, sem coautoria.

**Busca do valor (B1),** usada para listar e conferir os arquivos da Tarefa 1:

```bash
git grep -nE "(runOn|run_on|RunOn)[^,;]{0,60}[\"'\`\\\\]maus|[\"'\`]maus[\"'\`\\\\]+ *(\||, *\\\\?[\"']?(cloud|box))|runOn: maus|maus \(default\)|\`maus\` runs" -- ':!docs' ':!apps/docs'
```

## Tarefa 0. Preparar

- [x] Rodar `pnpm install --frozen-lockfile` no worktree.
- [x] Marcar a linha como `em andamento`, criar `.superpowers/sdd/2026-12-12-14-valor-maus/ledger.md`, commitar, empurrar a branch, abrir o PR em rascunho com o label `full-ci` e ligar o Auto-fix.

## Tarefa 1. Valor gravado e ferramenta

**Produto:** `packages/phone-protocol/src/{routine-request,routines,webhook-request}.ts`; `shared/{grok-import,package-format,team-backup}.ts`; `server/{app-trigger-host,app-trigger-requests,app-triggers,cloud-routine-level,cloud-send-kinds,index,new-bot-defaults,package-export,routine-input,routine-load,routine-request-schemas,routine-requests,routine-run-definition,routines,system-prompt,wait-host,webhook-requests,webhooks}.ts`; `server/drivers/{agents-catalog,agents-call-triggers}.ts`; `server/testing/index-fixture.ts`; `src/components/{ComputerPanel,RoutineCalendarPage,WebhookTrigger,remote-desktop-panel}.tsx`; `src/lib/bot-creation-draft.ts`; `scripts/capture-companion-fixtures.mjs`.

**Dados de teste:** `shared/package-fixtures/{full-team.v2.json,legacy-team.v1.json,legacy-botmrr.v1.md,manifest.json}`; `server/drivers/agents-catalog-goldens/{full,antigravity-cli}.tools-list.json`; os arquivos de teste que a B1 lista (87).

**Contrato produzido:** `export type RoutineRunOn = "computer" | "cloud"`; `run_on` com `enum: ["computer", "box"]`.

- [x] **Testes novos,** antes do código:
  - `server/routines.test.ts`: `h.manager.create({ ..., runOn: "maus" as never })` lança `"Choose where this routine runs"`; criada sem `runOn`, a rotina tem `runOn: "computer"`.
  - `server/webhooks.test.ts`: `create` com `runOn: "maus"` lança erro; sem `runOn`, grava `"computer"`. O caso "refuses to overwrite a webhooks file with a row the schema rejects" passa a rodar com `"future-engine"` e com `"maus"`.
  - `server/app-trigger-lifecycle.test.ts`: sem `runOn`, o gatilho tem `"computer"`; com um `app-triggers.json` que contém `"maus"`, a lista fica vazia e o arquivo continua igual depois de uma tentativa de gravação.
  - `shared/package-format.test.ts`: a tabela "refuses %s with a sentence naming the part" ganha uma rotina com `runOn = "maus"`, que cita `routines[daily-digest].runOn`.
  - `server/team-backup.test.ts`: um backup exportado com a rotina alterada para `"maus"` é recusado e não cria bots.
  - `server/drivers/agents-proxy.test.ts`: o `enum` esperado é `["computer", "box"]`; a tabela "refuses malformed execution settings" ganha `{ run_on: "maus" }`, e a linha de destinos em conflito usa `"computer"`.
- [x] Trocar o valor nos testes existentes que a B1 lista, só no contexto de `runOn` e `run_on`.
- [x] Rodar os seis arquivos acima com `pnpm exec vitest run`. Esperado: falham porque `"computer"` é recusado e `"maus"` é aceito.
- [x] Trocar o valor nos arquivos de produto. Nos textos da ferramenta, do `system-prompt.ts` e do `index.ts:8807`, só a palavra `maus` muda. A B1 não pega `routine-requests.ts:208` (`return value ?? "maus"`) nem a frase do `system-prompt.ts:348`.
- [x] Trocar o valor nas fixtures. Atualizar os sha256 de `manifest.json` com os valores que `package-format.test.ts` calcula e conferir que `keys` e `summary` não mudaram.
- [x] Regenerar os goldens com `UPDATE_AGENTS_CATALOG_GOLDENS=1 pnpm exec vitest run server/drivers/agents-catalog-wire.test.ts` e conferir que o diff só troca `maus` por `computer`. Se o orçamento de tamanho acusar o nome mais longo, ajustar `BUDGET_BASELINE` pelo valor exato e registrar no ledger.
- [x] Rodar `pnpm typecheck` e todos os arquivos de teste alterados. Esperado: passam. A B1 só deve encontrar os testes que provam a recusa.
- [x] Commit `feat(servidor): gravar computer no lugar de maus em runOn (2026-12-12-14)`.

## Tarefa 2. Arquivo antigo de times

**Arquivos:** `server/share-github.ts` (`REPOSITORY_FILES` e a chave da linha 120), `server/team-library.ts` (sufixo da linha 148 e endereços das linhas 299 e 302), `shared/share-folder.ts` (retirar `LEGACY_MANIFEST` e ajustar o comentário). **Testes:** `server/share-github.test.ts`, `server/team-library.test.ts`, `server/team-library-pictures.test.ts`, `shared/share-folder.test.ts`, `scripts/testing/team-template-ui.e2e.test.ts`.

- [x] Trocar o nome nos testes. Acrescentar em `share-github.test.ts` que um repositório só com `team.mausteam.json` responde 404, e em `team-library.test.ts` que um índice com `.mausteam.json` é recusado.
- [x] Rodar os quatro arquivos unitários. Esperado: falham.
- [x] Implementar: `"team.dmzbot.json"` no GitHub e `".dmzbot.json"` como sufixo na biblioteca.
- [x] Rodar de novo. Esperado: passam.
- [x] Commit `feat(servidor): ler team.dmzbot.json nos times do GitHub (2026-12-12-14)`.

## Tarefa 3. Usuário Linux

**Arquivos:** `Dockerfile`, `deploy/podman/Containerfile`, `deploy/podman/install.sh` (comentário), `deploy/podman/README.md`, `deploy/local/Dockerfile`, `deploy/fly/Caddyfile.tunnel` (comentário), `server/cloud-home-start.ts`, comentários de `server/{cloud-backup-db-snapshot,cloud-backup-stage,cloud-clock,cloud-clock-keeper}.ts` e `server/browser/memory-cgroup.ts`, `.github/workflows/{ci,docker}.yml`, `deploy/e2e/{podman.sh,ssh-box.mjs,ssh-install.mjs,own-server-link-ssh.mjs,ssh-install-electron.mjs}` (`asMaus` vira `asUser`). **Testes:** `scripts/docker-image.test.ts`, `server/cloud-home.test.ts`, `server/cloud-home-address.test.ts`.

- [x] Nos testes, esperar `USER` igual a `dmzbot`, `--chown=dmzbot:dmzbot` e `passwdIds(..., "dmzbot")`, e que `TUNNEL_USER` seja diferente de `"dmzbot"`.
- [x] Rodar os três arquivos. Esperado: `docker-image.test.ts` falha. Os outros dois usam o nome como dado e podem passar.
- [x] Trocar o usuário nos arquivos acima.
- [x] Rodar de novo, mais `scripts/server-installer.test.ts` e `scripts/testing/podman-installer.test.ts`. Esperado: passam.
- [ ] Construir e exercitar a imagem nesta máquina, com dados descartáveis (feito no GitHub, não aqui: ver o relatório):

```bash
docker build --target server -t dmzbot:mudanca-14 .
docker run -d --name dmz-mudanca-14 -v dmz-mudanca-14:/data dmzbot:mudanca-14
docker exec dmz-mudanca-14 id                       # uid=1001(dmzbot)
docker exec dmz-mudanca-14 sh -c 'stat -c %U /data && touch /data/prova && ls -ld /data/.dmzbot'
docker exec dmz-mudanca-14 curl -sf http://127.0.0.1:8799/api/health
docker rm -f dmz-mudanca-14 && docker volume rm dmz-mudanca-14 && docker image rm dmzbot:mudanca-14
```

- [ ] Construir também o estágio `cloud-home` só até o fim do build, se o espaço em disco permitir; sem isso, registrar no relatório que o supervisor foi provado só pelos testes.
- [x] Commit `feat(distribuicao): rodar as imagens com o usuário dmzbot (2026-12-12-14)`.

## Tarefa 4. Nomes de produto e documentação

- [x] Renomear, sem mudar comportamento, coberto pelos testes existentes: parâmetro e variáveis `maus` viram `dmzbot` em `server/helper-followup.ts`, `src/lib/default-bot.ts` e `src/components/onboarding/WelcomeFlow.tsx`; `mausHome` vira `dmzHome` em `server/drivers/codex-shared-home.ts`; o bot de exemplo de `src/onboarding-preview.tsx` e o exemplo do comentário de `server/x-research.ts:173` passam a `dmzbot`.
- [x] Atualizar os documentos vivos: `docs/{bot-box,deploy-vps,routine-schedules,self-hosting,team-sharing}.md`, `docs/verification/routines.md`, `apps/docs/content/docs/self-hosting/{deploy-vps,redundancy}.mdx`.
- [x] Em `docs/verification/team-backups.md` e `apps/docs/content/docs/self-hosting/data-and-backups.mdx`, retirar a frase que promete importar `.mausbackup.json`: o código não trata esse nome, e o valor antigo passa a ser recusado. Trocar `.mausteam.json` por `team.dmzbot.json`.
- [x] Rodar os testes dos arquivos renomeados e `scripts/testing/verification-docs.test.ts`.
- [x] Commit `refactor(plataforma): tirar maus dos nomes internos e da documentação (2026-12-12-14)`.

## Tarefa 5. Verificar e entregar

- [x] Rodar `git grep -niE 'maus'` e classificar cada sobra no relatório, conforme o critério 8.
- [x] Rodar `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `git diff --check` e os testes focados. Se o job `static` pedir, rodar no Windows `pnpm test:packaged-server` e, por tocar testes de `electron/`, `pnpm test:electron`.
- [x] Conferir na [fixture isolada](../../../verification/README.md), em porta temporária: criar rotina e webhook pela tela, ver “computador do bot” selecionado ao reabrir e `"runOn": "computer"` nos arquivos gravados.
- [x] Revisar o diff completo contra a `main`, trazer a `main` atual com `git merge` e repetir o gate se ela tocar a mudança.
- [x] Commitar ledger, `report.md` e a linha `entregue` com o link do PR. Marcar pronto uma vez e acompanhar o CI.
- [ ] Fazer o merge conforme a [ADR 0006](../../../architecture/decisions/0006-merge-pelo-agente.md), com a exceção do "Server installer" só para o `denied` já conhecido.

## Efeitos autorizados com a aprovação

- **Git:** commits e push da branch, PR em rascunho, label `full-ci`, marcar pronto uma vez e merge com os requisitos cumpridos.
- **Máquina:** `pnpm install` no worktree; imagens, contêiner e volume Docker com o nome `mudanca-14`, apagados no fim.
- **Nada mais:** sem dependências novas, migração, acesso a ambiente funcional, provider real nem subagentes.
