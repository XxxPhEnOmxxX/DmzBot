# Ledger — 2026-12-12-22, idiomas só en e pt-br

Branch: `dev/2026-12-12-22-idiomas-en-pt-br` · PR: [#22](https://github.com/XxxPhEnOmxxX/DmzBot/pull/22) · CI: ver o PR

Plano: [2026-12-12-idiomas-en-pt-br.md](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-idiomas-en-pt-br.md). Aprovado pelo usuário (“Aprovo”); decisões Q1–Q10 em [grilling.md](grilling.md).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| T0 Documentação (registro, ADR 0008, spec, plano, grilling) | `434719f40c` | — (documentação) |
| T1–T3 Remoção dos 17 catálogos, registro, anúncios, hashes e testes migrados | `e6f3dd31f5` | `i18n.test.ts` e `announcements.test.ts`: 5 falhas (idiomas ainda listados) |
| T4 Guias vivos (`CONTRIBUTING.md`, `docs/localization.md`, `DESIGN.md`; `localization-it.md` apagado) | `19a2360292` | — (documentação) |
| T5 Verificação e plano marcado | commit seguinte | — |

## Desvio do plano

O brief mandava esperar o merge do PR 20 antes de trazer a `main`, marcar `entregue` e pôr o PR pronto. O usuário disse “Pode prosseguir” com o PR 20 ainda aberto e em rascunho; a instrução chegou pela sessão que me iniciou. Segui sem esperar. Em 2026-12-12 `origin/main` não tinha nada além da base da branch (já atual). Se o PR 20 entrar antes do merge deste, a `main` volta a ser trazida e os conflitos esperados (README de mudanças, decisões, índice de ADR, charter) resolvidos.

## Correções da CI

- `75c5375867`: nove arquivos de teste e os exemplos de anúncios (`docs/announcements.md`, `announcements.example.json`) ainda citavam idiomas removidos; a CI em Linux apontou 7 checks vermelhos.

T7 (linha `aberta` da limpeza) segue depois do merge.
