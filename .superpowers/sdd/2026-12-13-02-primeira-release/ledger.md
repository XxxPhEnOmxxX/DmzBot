# Ledger — 2026-12-13-02, primeira release própria

Branch: `dev/2026-12-13-02-primeira-release` · PR: [#28](https://github.com/XxxPhEnOmxxX/DmzBot/pull/28) · CI: ver o PR

[Spec](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-13-primeira-release.md) · [plano](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-13-primeira-release.md) · [grilling](grilling.md). Plano aprovado em 2026-12-13: “Aprovo o plano”. Execução inline, sem subagentes.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Preparar | `db221e7503`, `02d0679ac8`, `8099b95e8b`, `a3265e106a` | — (documentos e merge da `main` com a 19 e a 07) |
| 1. Gate de CI só com Linux | `0ed6f9e8f1` | `scripts/release-ci.test.ts`: 4 falhas contra o `release-ci.mjs` anterior (“is green when … every Linux shard ran”, “passes on the commit's green push run …”, “… merge_group run …”, “waits for a push's run …”) |
| 2. Imagem sem publicação acidental | `a6627aed64` | `scripts/docker-image.test.ts`: 4 falhas contra o `docker.yml` anterior (gatilhos, `ref` do chamador, `amd64` sem `latest`, visibilidade antes do login) |
| 3. Release manual em rascunho | `46c467744e` | `scripts/ci-workflow.test.ts` › “a release (ADR 0009)”: 6 falhas contra os workflows anteriores |
| 4. Versão 0.2.0 e notas | `5ea8e44b79` | `server/data-format.test.ts` › “is held against the release this tree follows”: falhou com `0.2.0` e o registro de `0.1.200`; passou depois de `node scripts/record-data-format.mjs` |
| 5. Documentação | `8912dca32c` | — |
| 6. Entrega | este commit | — |

## Decisões dentro do plano

- `ship_without_ci` continua em `release.yml`, só para emergência: o plano tira só a opção `publish`.
- `server/data-format-released.json` registra `writes 2, reads 3`, o `DATA_FORMAT` atual, sem `published`: não há release publicada deste repositório.
- `promote-stable.yml` ainda espera `linux/arm64`; fica como está até a 2026-12-12-06, registrado no ADR 0009, no charter e em `docs/releasing.md`.
- O changelog de `apps/docs` lê só este repositório.
- Os testes de `ci-workflow.test.ts` que rodam `bash` ficam pulados no Windows (`skipIf(win32)`); rodam nos shards do Linux do CI.
