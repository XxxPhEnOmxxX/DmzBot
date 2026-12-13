# Plano — Primeira release própria

Mudança 2026-12-13-02. Spec: [2026-12-13-primeira-release.md](../specs/2026-12-13-primeira-release.md). Branch `dev/2026-12-13-02-primeira-release`, worktree próprio. Execução inline, sem subagentes.

**Objetivo:** montar a `v0.2.0` em rascunho por disparo manual e travar a publicação da imagem enquanto o repositório for público.

**Restrições globais:**
- O código começa depois do merge da 2026-12-12-19.
- Nenhum segredo, nenhuma dependência nova, nenhuma publicação: nem release, nem tag, nem imagem.
- `DATA_FORMAT`, `UPDATE_SOURCE`, `install.sh` e `update.sh` não mudam.
- Commits `tipo(contexto): resumo (2026-12-13-02)`, sem coautoria.

## Tarefa 0. Preparar

- [ ] Trazer a `main` com a 19 e a 21, rodar `pnpm install --frozen-lockfile --ignore-scripts`.
- [ ] Linha `em andamento`, `ledger.md`, push, PR em rascunho com `full-ci` e Auto-fix.

## Tarefa 1. Gate de CI só com Linux obrigatório

**Arquivos:** `scripts/release-ci.mjs`, `scripts/release-ci.test.ts`.

- [ ] Teste: uma execução com todos os shards do Linux verdes e sem Windows e macOS é "green"; sem um shard do Linux é "partial"; com um shard do Windows vermelho não é "green".
- [ ] Rodar; esperado: falha. Implementar; rodar; esperado: passa.

## Tarefa 2. Imagem sem publicação acidental

**Arquivos:** `.github/workflows/docker.yml`, `scripts/docker-image.test.ts`.

- [ ] Teste: os gatilhos são `workflow_call`, `workflow_dispatch`, `pull_request` e `release: published`, sem `push`; `publish` só roda em `release`; o passo da visibilidade vem antes do login e falha se o repositório não for privado ou se a leitura falhar; a plataforma é só `linux/amd64`; não há tag `latest` nem job `arm64-smoke`.
- [ ] Rodar; esperado: falha. Implementar; rodar; esperado: passa.

## Tarefa 3. Release manual em rascunho

**Arquivos:** `.github/workflows/{release,package-win,prepare-release}.yml`, exclusão de `.github/workflows/sync-published-release.yml`, `scripts/ci-workflow.test.ts`, `scripts/ci-scope.mjs` e `scripts/ci-scope.test.ts` se citarem o arquivo excluído, `apps/docs/components/release-changelog.tsx` e `apps/docs/content/docs/changelog/index.mdx`.

- [ ] Teste: `release.yml` só tem `workflow_dispatch`, sem opção `publish`; os jobs são `prepare`, `ci`, `windows`, `image` e `assemble`; `assemble` depende dos quatro e cria com `--draft` e `--prerelease`; nenhum workflow cita `dmzbot-releases`, `RELEASES_PAT` ou segredo da Apple; `release.yml` e `package-win.yml` exigem a ausência de `app-update.yml`; a retenção do artefato do instalador é 1 dia.
- [ ] Rodar; esperado: falha. Implementar; rodar; esperado: passa.

## Tarefa 4. Versão 0.2.0 e notas

**Arquivos:** `package.json`, `server/data-format-released.json`, `docs/releases/0.2.0.md`, testes que dependem da versão atual.

- [ ] Mudar a versão; rodar `server/data-format.test.ts`; esperado: falha pelo registro antigo.
- [ ] Rodar `node scripts/record-data-format.mjs`; repetir o teste; esperado: passa.
- [ ] Escrever as notas.

## Tarefa 5. Documentação

**Arquivos:** ADR 0009, `docs/releasing.md`, `docs/ci.md`, charter de Distribuição e operação, `.claude/skills/windows-release/SKILL.md`.

- [ ] `docs/releasing.md` descreve só o fluxo atual, com o passo de tornar o repositório privado antes de publicar.

## Tarefa 6. Entrega

- [ ] `pnpm lint`, `pnpm typecheck`, testes focados; no Windows, `pnpm package:win` e `pnpm test:packaged-server`, e instalar e abrir o app com dados descartáveis.
- [ ] Ledger, relatório e linha `entregue`; PR pronto; merge pela ADR 0006.

## Tarefa 7. Ensaio depois do merge

- [ ] Reativar `Release` e `Docker image` no GitHub (`gh workflow enable`). `npm package` continua desativado.
- [ ] Disparar `Release` na `main` e conferir os critérios 2 e 3. O rascunho `v0.2.0` fica para revisão do usuário.

## Efeitos externos cobertos pela aprovação deste plano

- Push da branch, PR com `full-ci` e merge.
- Exclusão do arquivo `sync-published-release.yml`.
- Reativar dois workflows e disparar `Release` uma vez, com repetição em caso de falha corrigida.
- Criar um rascunho de release, visível só para quem tem escrita no repositório.

Publicar o rascunho, criar a tag e tornar o repositório privado **não** estão cobertos.
