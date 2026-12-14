# Relatório — 2026-12-14-19: retirar o workflow Branch cleanup

Branch `dev/2026-12-14-19-retirar-branch-cleanup` (worktree `.claude/worktrees/2026-12-14-19-retirar-branch-cleanup`), partindo da `main` local em `24ef04868c`, com os commits só de docs que ela tinha à frente da `origin/main`. PR [#47](https://github.com/XxxPhEnOmxxX/DmzBot/pull/47), label `full-ci`. Autoria do mantenedor, sem coautoria. Nada foi disparado nem re-executado à mão, e nenhuma configuração do repositório mudou.

## O que saiu e o que mudou
- **Removido:** `.github/workflows/branch-cleanup.yml` e o teste dele em `scripts/clean-branches.test.ts` (com o `workflow`, o `credentials` e o import de `yaml`, que ficaram sem uso).
- **Mantido:** o modo `--remote <branch>` do script, para uso manual.
- **Texto:** comentário de `scripts/clean-branches.mjs:3`; `docs/ci.md` (a entrada “Branch cleanup” agora diz que a limpeza é do agente); emendas de 2026-12-14 nas ADRs 0004 (item 2 e a consequência do custo) e 0006 (item 3), cada uma com linha “Emenda” no cabeçalho e link para o plano; passo 8 de `docs/changes/pull-requests.md`.

## Verificação
- `pnpm lint`: exit 0. `pnpm typecheck`: exit 0.
- `pnpm vitest run scripts/clean-branches.test.ts --maxWorkers=2`: 1 arquivo, 37 testes passaram.
- CI: o primeiro push acusou `scripts/ci-workflow.test.ts` (piso de ações fixadas, 100 contra “maior que 100”) no job `preflight`; corrigido em `8410db4835`. Resultado do CI do commit final no PR.
- Windows: ver a linha `CI scope` do `static` no PR.

## Desvios
Ver o ledger: `pull-requests.md`, o piso do `ci-workflow.test.ts`, a imprecisão do plano sobre `:309` (a varredura remota não exige `verificada`) e o `core.hooksPath` já configurado.
