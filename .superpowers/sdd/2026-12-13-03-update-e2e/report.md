# Relatório — 2026-12-13-03

O "Server update e2e" deixou de puxar `ghcr.io/.../dmzbot:v0.1.150` e `v0.1.151`, que nunca foram publicadas. O workflow sobe `registry:2` em `127.0.0.1:5000`, constrói este checkout, gera as duas versões (`DMZ_APP_VERSION` e o label de versão) e as envia, removendo as cópias locais. O `deploy/e2e/update.sh` exige `E2E_REPO` e falha com `FAILED:` sem ele. `deploy/update.sh` não mudou.

- Teste: `scripts/server-update-e2e.test.ts` (falhou antes, 2 testes).
- Gate local: lint, typecheck e o teste novo verdes; `shellcheck` só no CI.
- Prova de verdade: "Server update e2e" verde nas duas matrizes, no PR #30.
