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
| Ledger, report, linha do registro e `uso único` esclarecido | 198d835312 |
| `request-auth.ts` de volta a 1000 linhas | dbd253b2bb |
| Checagem de permissões do `apply` sobre o plano real (`bots.create` só se o plano cria bot, `rooms.create` se cria sala, `providers.manage` se grava motor, `server.manage` se apaga sala) | 2bee47872e |
| Provas de mutação (sem commit) | c7f15fc814 |
| `bots.trust` no plano; e2e: sem `bots.trust`, recusa antes de gravar (a mutação que tira a soma de `bots.trust` deixa o e2e vermelho) | este commit |

## Provas de mutação (sem commit; cada mutação foi desfeita com `git checkout`)

| Mutação | Teste que falhou |
| --- | --- |
| M1: tirar o `isProxied` da entrada da credencial | `operator-channel.test.ts`: "is refused on the Unix socket Caddy uses", "is refused from a published port: the docker-proxy peer is the bridge address" e "is refused when the request carries any proxy header" (3 de 5) |
| M2: aceitar par que não é loopback (só conferir cabeçalhos de proxy) | `operator-channel.test.ts`: o do socket do Caddy e o da porta publicada (2 de 5) |
| M3: não conferir a expiração em `operatorCredential` | `operator-credentials.test.ts`: "issueOperatorCredential > expires in 10 minutes" (1 de 14) |
| M4: `endOperatorCredential` não encerra | `operator-credentials.test.ts`: "does not serve an ended credential, and ending twice is harmless"; `team-operator.test.ts`: "applies with a credential held in memory only… ended and audited", "writes no team.applied for --check or --dry-run, but still ends the credential" e "ends the credential when the run fails…" (4 falhas) |

Todas as mutações deixaram o teste vermelho; nenhum teste precisou ser reforçado.
