# Relatório — 2026-12-12-22, idiomas só en e pt-br

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-12-idiomas-en-pt-br.md) · [plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-12-idiomas-en-pt-br.md) · [ledger](ledger.md) · [ADR 0008](../../../docs/architecture/decisions/0008-idiomas-da-interface.md)

## Resultado

- Só `en` (base e fallback universal) e `pt-br`; `pt-*` cai em `pt-br`. 17 catálogos removidos; `src/locales/index.ts`, `server/server-line-packs.ts`, `ANNOUNCEMENT_LOCALES` (e o schema) e `source-hashes.json` ajustados.
- Testes que citavam idiomas removidos migraram para en/pt-br (cerca de 60 arquivos, incluindo o do Electron). `screen-words.test.ts` usa lista fixa dos 19 idiomas, pois as palavras de `screen-words.ts` ficam.
- `CONTRIBUTING.md`, `docs/localization.md` e `DESIGN.md` falam de dois idiomas; `docs/localization-it.md` saiu. Um terceiro idioma exige nova decisão e ADR.
- Fora de escopo, para a mudança de limpeza (T7): tabelas por idioma no servidor e no Electron, aliases (`zh-hant` etc.) em `electron/native-text.cjs`, `ja` em `send-key.ts`, idiomas de voz.

## Verificação (Windows, pt-BR)

- `pnpm lint`: limpo. `pnpm typecheck`: limpo. `pnpm i18n:check`: “locale catalogs valid (2 languages, 13668 English strings)”. `node scripts/check-announcements.mjs`: válido.
- Vitest focado nos arquivos tocados e dependentes (server, shared, scripts, src/locales, componentes): verde, salvo falhas de ambiente abaixo. `node --test electron/native-language.node-test.mjs electron/native-text.node-test.mjs`: 11 passam.
- Seletor (Configurações → Este navegador): só “Seguir o sistema”, English e Português (Brasil); conferido em Marinho e Marfim, largo e estreito (375 px), contra uma instância de verificação isolada.
- Falhas de ambiente, não da mudança (anfitrião Windows, sem permissão de symlink, relógio 12 h): testes com `EPERM`, `formatTime`, semente “Memória” do `workspace.test.ts`, `saved-steps/store.test.ts` “refuses a bot id…”. Não rodei a `main` limpa para comparar; a CI Linux confirma.
- Não verificado: menus nativos no Electron real (só os testes node).
