# Relatório — 2026-12-13-01, código morto por idioma

## O que mudou

- Tabelas só com `en` e `pt-br`: `first-hour-words.ts`, `brief-words.ts`, `initial-greeting.ts` (três tabelas), `MEMORY_SEEDS` de `workspace.ts` e `electron/lending-words.mjs`. Cerca de 1.050 linhas a menos.
- `routine-cron-text.ts` formata só em `en-US` e `pt-BR`; `routine-cron-text-zh.test.ts` saiu.
- Aliases `zh-hant`, `zh-hk` e `zh-mo` saíram de `native-text.cjs`, `server/language.ts` e `lending-words.mjs`; `pt` fica.
- `defaultSendKey` e o ramo `ja` saíram; o padrão é sempre Enter. `RTL_LANGUAGES` saiu; `dir` é sempre `ltr`.
- Qualquer outro idioma cai em inglês; os testes novos exigem isso.

## Fora do escopo, como decidido

`screen-words.ts`, idiomas de voz, `wrapper.ts` e a regex de escrita de `setup-suggestions.ts`.

## Verificação

`pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` verdes; vitest focado (14 arquivos, 316 passam; as 4 falhas iniciais fora dos testes de tabela foram migradas, resta a do locale do sistema descrita no ledger); `node --test` de `native-text`, `lend-automatically`, `native-language` e `desktop-prefs`: verdes.

## Risco aceito

`MEMORY.md` semeado em es, ko ou zh-tw passa a valer como nota do usuário (Q4); não há instalações em uso.
