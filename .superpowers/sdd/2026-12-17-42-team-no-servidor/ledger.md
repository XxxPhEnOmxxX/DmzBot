# Ledger: team apply e team export no modo servidor (2026-12-17-42)

Aprovação: `docs/changes/decisions.md#team-no-servidor` (Q1 opção E, Q2 `--as` obrigatório, Q3 `ssh` + `exec -T` + `-`), citação "Aprovo".

| Passo | Commit |
| --- | --- |
| Decisões e emendas das ADRs 0010 e 0005 | f37438c0d8 |
| Tabela `operator_credentials` (esquema v3) e credencial de 10 minutos, só hash | cb8fe98c18 |
| Entrada do servidor: vale só no listener TCP local, sem cabeçalho de proxy | d074b33303 |
| CLI: `--as` obrigatório, `-` na entrada padrão, `--out -`, recusa fora do contêiner | 2312bb6bfd |
| Eventos `team.applied` e `team.exported` (grupo `cli`) e textos en/pt-br | 3c22910f86 |
| `docs/headless-cli.md` e charter de Identidade | 99dbe00f38 |
| e2e `team-container`; `headless-cli.e2e` migrado ao servidor e fora de STILL_LOCAL | 3f939576ad |
| Ledger, report, linha do registro e `uso único` esclarecido | este commit |
