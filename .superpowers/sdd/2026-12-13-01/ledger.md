# Ledger — 2026-12-13-01, código morto por idioma

Branch: `dev/2026-12-13-01-codigo-morto-idiomas` · PR: ver o PR · CI: ver o PR

Plano: [2026-12-13-codigo-morto-idiomas.md](../../../docs/contexts/interface-e-desktop/plans/2026-12-13-codigo-morto-idiomas.md). Aprovado pelo usuário (“Aprovo tudo”); decisões Q1–Q4 em [grilling.md](grilling.md).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| T0 Registro (linha, spec, plano, grilling) | `cc7856df4b` | — (documentação) |
| T1–T3 Servidor, Electron e interface | `9656cf95cb` | 11 falhas no vitest (tabelas, aliases, sementes, `defaultSendKey`) e 1 no `node --test` (alias `zh-*`) |
| T4 Gate local e marcação `entregue` | commit seguinte | — |

## Notas

- `server/workspace.test.ts` “creates the workspace … idempotently” falha nesta máquina (sistema em pt-BR: a semente sem idioma vem em português). A falha é anterior à mudança e depende do locale do sistema; a CI em Linux não a tem.
- `RTL_LANGUAGES` saiu inteira; `i18n.test.ts` já exigia `dir="ltr"` e continua verde.

## Correções da CI

- `7ae850695f`: `server/store.test.ts` e `server/routes/setup-request.test.ts` ainda esperavam espanhol (shard 6/8 do vitest em Linux); migrados para pt-br. Busca nos demais testes: os que sobram com es, de e similares só usam o idioma como valor de configuração, não leem as tabelas podadas.
