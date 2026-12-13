# Plano — Interface só em inglês e português do Brasil

> Execução inline, conforme o [contrato](../../../../AGENTS.md). Sem subagentes.

**Objetivo:** cumprir os critérios da [spec](../specs/2026-12-12-idiomas-en-pt-br.md). **Grilling:** [grilling.md](../../../../.superpowers/sdd/2026-12-12-22/grilling.md).

## Restrições

- Branch `dev/2026-12-12-22-idiomas-en-pt-br`. Commits `tipo(contexto): resumo (2026-12-12-22)`, autoria de Isaque Gonsalves, sem coautoria.
- TDD: os testes novos falham antes da implementação. Retirada pura de catálogo não ganha teste de ausência além dos listados.
- A `main` só entra depois do merge do PR 20; o PR fica em rascunho até lá.

## Tarefas

- [ ] **T0 Documentação:** registro, decisões, ADR 0008, spec, plano, grilling, charter (feito antes do código).
- [ ] **T1 Testes primeiro:** `screen-words.test.ts` com a lista fixa dos 19; `i18n.test.ts` (`localeChoices` só en e pt-br, `zh-TW` cai em `en`, `documentLanguage`); `announcements.test.ts` (`["en","pt-br"]`). Devem falhar.
- [ ] **T2 Código:** apagar os 17 JSON; `src/locales/index.ts`; `server/server-line-packs.ts`; `shared/announcements.ts` e o schema; regenerar `source-hashes.json`.
- [ ] **T3 Testes que citam idiomas removidos:** `command-words`, `everyday-words`, `server-lines`, `vocabulary`, `routine-cron-text-zh`, testes do Electron, `ci-scope`, `ci-workflow`, `generate-locale`.
- [ ] **T4 Documentação viva:** `CONTRIBUTING.md`, `docs/localization.md`, apagar `docs/localization-it.md`, `docs/localization-pt-br.md` (links), `docs/ci.md`, `DESIGN.md`.
- [ ] **T5 Verificação:** `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, testes focados; seletor em Midnight e Daylight, largo e estreito; menus nativos; Windows se o `static` pedir.
- [ ] **T6 Entrega:** push, PR em rascunho com `full-ci`, Auto-fix; depois do merge do PR 20, `main` na branch, gate de novo, linha `entregue`, ledger e relatório, pronto uma vez, merge pelo agente (ADR 0006).
- [ ] **T7 Depois do merge:** registrar como `aberta` a limpeza do código por idioma do servidor e do Electron.
