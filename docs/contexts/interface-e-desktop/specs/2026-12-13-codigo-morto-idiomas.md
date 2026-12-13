# Spec — Código morto por idioma

Mudança 2026-12-13-01 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-01/grilling.md). Antecedente: 2026-12-12-22 ([ADR 0008](../../../architecture/decisions/0008-idiomas-da-interface.md)). Plano aprovado pelo usuário (“Aprovo tudo”), com as recomendações Q1–Q4.

## Objetivo

A interface só existe em `en` e `pt-br`. As tabelas por idioma do servidor e do Electron, os aliases e os ramos de idiomas removidos não têm mais como ser alcançados: saem, com os testes que só os cobrem. O fallback continua sendo o inglês.

## Critérios observáveis

1. `first-hour-words`, `brief-words`, `initial-greeting` (três tabelas), `MEMORY_SEEDS`/`memorySeedFor` e `electron/lending-words.mjs` só têm `en` e `pt-br`; `FIRST_HOUR_LANGUAGES` é `["en", "pt-br"]`.
2. `routine-cron-text.ts` só formata em `en-US` e `pt-BR`; `routine-cron-text-zh.test.ts` não existe.
3. `native-text.cjs`, `server/language.ts` e `lending-words.mjs` só têm o alias `pt` → `pt-br`; `zh-hant`, `zh-hk` e `zh-mo` não resolvem.
4. `defaultSendKey()` devolve `enter` para qualquer idioma, inclusive `ja`.
5. `RTL_LANGUAGES` não existe; `<html dir>` é sempre `ltr`. `textDirection` do chat não muda.
6. Qualquer outro idioma cai em inglês nas tabelas e no Electron.
7. `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados passam.

## Fora do escopo

`server/saved-steps/screen-words.ts`; idiomas de voz (`VoiceHearingSetting.tsx`, `server/live-fish.ts`); `wrapper.ts` (`ko-KR`); a regex de escrita de `setup-suggestions.ts` (decisão Q3); catálogos.

## Riscos

- `MEMORY.md` semeado em es, ko ou zh-tw deixa de ser reconhecido por `isMemorySeed` e passa a valer como nota (Q4). Não há instalações em uso.
