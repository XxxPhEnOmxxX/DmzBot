# Plano — Código morto por idioma

Mudança 2026-12-13-01. Spec: [specs/2026-12-13-codigo-morto-idiomas.md](../specs/2026-12-13-codigo-morto-idiomas.md). Cada tarefa: testes primeiro (falham), código depois.

- [x] T0 Registro: linha `em andamento`, spec, plano, grilling confirmado.
- [x] T1 Servidor: `first-hour-words`, `brief-words`, `initial-greeting`, `workspace.ts`, `routine-cron-text.ts`, `language.ts` e os testes deles.
- [x] T2 Electron: `lending-words.mjs`, `native-text.cjs` e os testes node.
- [x] T3 Interface: `send-key.ts` e `i18n.ts` e os testes.
- [x] T4 Gate local (lint, typecheck, i18n:check, testes focados, node --test) e documentos vivos que citem os idiomas.
- [x] T5 PR em rascunho com `full-ci`, Auto-fix, linha `entregue`, ledger e relatório; pronto uma vez; merge.
