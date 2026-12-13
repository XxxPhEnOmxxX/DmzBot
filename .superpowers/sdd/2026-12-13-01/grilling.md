# Grilling — código morto por idioma (2026-12-13)

Pedido: "Execute a mudança 2026-12-13-01: remover o código morto por idioma que a 2026-12-12-22 deixou." Relacionada: 2026-12-12-22 (ADR 0008). Rodada única; todas as recomendações aceitas.

## Fatos levantados

- A worktree partiu da `origin/main` atual (`e5e7ef743e`); branch renomeada para `dev/2026-12-13-01-codigo-morto-idiomas`.
- Tabelas por idioma: `first-hour-words.ts` (15 idiomas, `WORDS` l.460), `brief-words.ts` (13, l.842), `initial-greeting.ts` (en, es, pt-br, ko, zh-tw, zh, it), `workspace.ts` `MEMORY_SEEDS` (en, pt-br, es, ko, zh-tw) e `memorySeedFor` (l.73), `electron/lending-words.mjs` (18 idiomas) e `ALIASES` (l.309), `routine-cron-text.ts` (de, zh, zh-tw em `lineLocale` e `presetText`).
- Aliases: `native-text.cjs:8` e `language.ts:1` trazem `pt` (fica) e `zh-hant`, `zh-hk`, `zh-mo` (saem).
- `send-key.ts:13`: `ja` torna Ctrl/⌘+Enter o padrão; `imeComposing` é outra coisa e fica.
- `i18n.ts:16`: `RTL_LANGUAGES` = ar, fa, he, ur, só alimenta `root.dir`. A direção do conteúdo do chat vem de `textDirection` (`ChatMarkdown.tsx`), sem relação com a lista.
- `workspace-backup*.test.ts` usam `language: "ja"` só como valor de config; não são tabelas.

## Decisões

| Q | Decisão |
|---|---|
| Q1 `RTL_LANGUAGES` inteira ou só `fa` | Inteira; `dir` fixo `ltr` |
| Q2 `ja` em `defaultSendKey` | Remover |
| Q3 regex de escrita em `setup-suggestions.ts:109` | Fica |
| Q4 sementes de memória de idiomas removidos deixam de ser `isMemorySeed` | Aceito |

## Fora do escopo

`screen-words.ts`, idiomas de voz (`VoiceHearingSetting.tsx`, `live-fish.ts`), `wrapper.ts` (`ko-KR` do Chrome), catálogos.

## Confirmação

2026-12-13: “Aprovo tudo”.
