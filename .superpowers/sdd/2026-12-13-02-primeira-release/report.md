# Relatório — 2026-12-13-02, primeira release própria

[Spec](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-13-primeira-release.md) · [plano](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-13-primeira-release.md) · [ledger](ledger.md) · [ADR 0009](../../../docs/architecture/decisions/0009-release-manual-em-rascunho.md)

## Resultado

- `Release` só roda por disparo manual e deixa o rascunho de pré-lançamento `v<versão>`, com `DmzBot-<versão>-setup.exe`, `DmzBot-setup.exe` e `SHA256SUMS.txt`. Os jobs são `prepare`, `ci`, `windows`, `image` e `assemble`, e o rascunho depende dos quatro primeiros. Sem segredo, sem macOS, sem Linux desktop, sem npm e sem espelho (`sync-published-release.yml` saiu).
- `prepare` recusa uma versão já publicada (e também quando não consegue ler o GitHub) e uma versão sem `docs/releases/<versão>.md`.
- O gate de CI exige todos os shards do Linux; os de Windows e macOS que rodaram também precisam passar (`scripts/release-ci.mjs`).
- `docker.yml` publica só em `release: published`, só `linux/amd64`, com as tags `v<versão>` e `sha-<commit>`, sem `latest` e sem `arm64-smoke`. Antes do login, ele falha se o repositório não for privado ou se a visibilidade não puder ser lida.
- O instalador sai sem `app-update.yml`, e o artefato do Actions dura 1 dia (`release.yml` e `package-win.yml`).
- Versão `0.2.0`, `server/data-format-released.json` regravado (`writes 2, reads 3`, sem `published`), notas em `docs/releases/0.2.0.md`.
- O changelog de `apps/docs` lê só este repositório. `docs/releasing.md`, `docs/ci.md`, o charter, o índice de ADRs e a skill `windows-release` descrevem o fluxo novo.

## Verificação (Windows)

- `pnpm lint` e `pnpm typecheck`: limpos.
- Vitest focado: `scripts/ci-workflow.test.ts`, `ci-scope.test.ts`, `release-ci.test.ts`, `docker-image.test.ts`, `server/data-format.test.ts`, `scripts/testing/record-data-format.test.ts`, `shared/update-source.test.ts` e as catracas de tamanho e de referência ao upstream: 386 passam, 13 pulados.
- Os testes das tarefas 1 a 4 falharam contra o código anterior (ver o ledger).
- `pnpm package:win` (com `NODE_OPTIONS=--max-old-space-size=4096`; sem ele o `vite build` estoura a memória, rc 134) gerou `DmzBot-0.2.0-setup.exe`, com `server/index.js` e `ui/index.html` e sem `app-update.yml`. `scripts/smoke-packaged-server.mjs`: todos os checks passam.
- `git grep dmzbot-releases` fora dos registros históricos só encontra a regra do teste que o proíbe.

## Não verificado aqui

- O teste de `ci-workflow.test.ts` que roda `bash` nos passos de `prepare` (`skipIf(win32)`): roda nos shards do Linux do CI.
- Instalar e abrir o app: fica para o rascunho `v0.2.0` da Tarefa 7 (critério 7), revisado pelo usuário.
- Critérios 2 e 3 (o `Release` real e o GHCR vazio): Tarefa 7, depois do merge.
