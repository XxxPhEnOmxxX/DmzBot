# Ledger — 2026-12-09-04, desvincular as atualizações do OpenMausBot

Plano: [2026-12-09-desvincular-atualizacoes.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-09-desvincular-atualizacoes.md). Aprovado em 2026-12-10 (“Aprovar plano da 04”); Tarefa 6 revista em 2026-12-10 (“Travar agora (B)”).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 1. Origem tipada e atualizador do desktop no modo manual | `3ba2053` | `electron/updater.test.mjs`: timers agendados sem origem |
| 2. Telas do desktop no modo manual | `45b25a9`, correção de tipo `3af64cf` | `SettingsModal.updates.test.ts` e `AutoUpdatesRow.dom.test.ts`: texto manual ausente, switch presente |
| 3. Linux sem AppImage do upstream | `afe3595` | `package-install-command.node-test.mjs`: `appImageUrl` inexistente |
| 4. Verificador do servidor no modo manual | `5f5bab8` | `update-check.test.ts` e `server-update.test.ts`: `updateUrls` inexistente, modo `button` |
| 5. Linha de atualização do servidor no modo manual | `9c3fe98` | `server-update.test.ts` (cliente): “up to date” em vez de manual |
| Revisão da Tarefa 6 e estado da 04 | `7f20519` | — (documentação) |
| 6. Deploy travado contra o upstream | `f924d4e` | Recusas sem imagem e sem fonte nos dois instaladores; `update.sh` sem canal e `--version` no repositório próprio; comando de `bot-sandbox` |
| 7. Catraca contra referências ao upstream | `93d31cc` | `upstream-ref-ratchet.test.ts` com `ALLOWED` vazio listou 39 arquivos; `tighten-ratchets.test.ts` sem `tightenUpstreamRefs` |
| Correções da revisão do diff | `3e577b5` | `update-npm.sh --help` sem canal; `serverUpdateView` manual; desktop e gerenciado sem origem; `update.sh` com nome local no `.env` |
| Documentação e relatório | este commit | — |
