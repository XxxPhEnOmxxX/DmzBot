# Spec — Interface só em inglês e português do Brasil

Mudança 2026-12-12-22 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-12-22/grilling.md). ADR: [0008](../../../architecture/decisions/0008-idiomas-da-interface.md). Decisão: [decisions.md](../../../changes/decisions.md), entrada “Idiomas da interface: en e pt-br”.

## Objetivo e experiência

A interface existe só em English (catálogo-base) e Português (Brasil). O seletor de idioma lista só essas duas opções; `pt` e `pt-*` mostram `pt-br`; qualquer outro idioma do sistema mostra inglês.

## Critérios observáveis

1. `src/locales/` contém só `en.json`, `pt-br.json`, `source-hashes.json` e os testes; os 17 outros catálogos não existem.
2. `localeChoices` é `[en, pt-br]`; `localePacks` só tem `en`, `pt` e `pt-br`; `resolveLocale("zh-TW", …)`, `"de"` e `"ja"` resolvem para `en`.
3. `ANNOUNCEMENT_LOCALES` é `["en", "pt-br"]`, o schema JSON de `announcements/` aceita só esses dois, e nenhum `announcements/*.json` usa outro.
4. `source-hashes.json` só tem `pt-br`; `pnpm i18n:check` passa.
5. `server/server-line-packs.ts` registra só `pt-br`; o build do servidor passa.
6. `src/locales/screen-words.test.ts` exige a lista fixa dos 19 idiomas alvo em `FINAL_ACTIONS` e `SECRET_FIELDS`, sem depender de `localeChoices`.
7. O seletor mostra só English e Português (Brasil), em Midnight e Daylight, em tela larga e estreita; os menus nativos do desktop continuam funcionando.
8. `docs/localization-it.md` não existe; `CONTRIBUTING.md`, `docs/localization.md`, `docs/ci.md` e `DESIGN.md` falam de dois idiomas e nenhum link aponta para o que saiu.

## Fora do escopo

Palavras de `server/saved-steps/screen-words.ts`; idiomas de voz (`VoiceHearingSetting.tsx`, `server/live-fish.ts`); tabelas por idioma do servidor e do Electron (`first-hour-words`, `brief-words`, `initial-greeting`, sementes de `workspace.ts`, `lending-words`, `routine-cron-text`, aliases de `server/language.ts` e `electron/native-text.cjs`); atalho de envio do `ja` em `send-key.ts`; `RTL_LANGUAGES`. Tudo isso cai em inglês e vira a mudança de limpeza registrada ao fim.

## Riscos

`server/server-line-packs.ts` importa os 18 JSON: sem editá-lo o build quebra. Compatibilidade de idioma salvo: não há instalações, então fica sem código.
