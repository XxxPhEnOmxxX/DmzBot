# Ledger — 2026-12-13-03, e2e de atualização sem imagens publicadas

Branch: `dev/2026-12-13-03-update-e2e` · PR: [#30](https://github.com/XxxPhEnOmxxX/DmzBot/pull/30) · CI: ver o PR

Plano aprovado pelo usuário no chat ("Aprovo os dois"), trilha correção, padrão da 2026-12-12-21 (PR #26).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| T1 Teste estático, workflow e `deploy/e2e/update.sh` | `ac6a0af7f4` | `scripts/server-update-e2e.test.ts`: 2 falhas (o script citava `ghcr.io` e não exigia `E2E_REPO`; o workflow não construía nem servia as duas versões) |

## Decisões

- `paths` do gatilho: entram `Dockerfile` (o e2e agora constrói este checkout, como o `server-installer.yml` já faz) e o teste novo. Sem o `Dockerfile`, uma mudança nele quebraria o e2e sem que ele rodasse.
- As duas versões são o mesmo build com `ENV DMZ_APP_VERSION` e `LABEL org.opencontainers.image.version`, que são o que o servidor e o `update.sh` leem. As cópias locais saem depois do push, para que `RepoDigests` exista e o `docker pull` dos passos 1 e 7 funcione.
- `shellcheck` não existe nesta máquina nem no WSL; só `bash -n` local. O passo `shellcheck` do próprio workflow cobre o `update.sh`.
