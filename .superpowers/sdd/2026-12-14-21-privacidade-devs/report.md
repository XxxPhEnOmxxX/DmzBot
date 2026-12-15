# Relatório — 2026-12-14-21: o @devs no texto de privacidade

Branch `dev/2026-12-14-21-privacidade-devs` (worktree `.claude/worktrees/2026-12-14-21-privacidade-devs`), da `main` local em `afb1e6e259`, com a `main` local em `e39843f04e` trazida por merge e, depois da Q331, a `main` local em `a21b1ae96b` (`179c76da91`). PR [#48](https://github.com/XxxPhEnOmxxX/DmzBot/pull/48), label `full-ci`. Autoria do mantenedor, sem coautoria. Nenhuma configuração do repositório mudou; nada foi disparado nem re-executado à mão.

## O que o produto faz hoje (conferido no código)

- **Nada é enviado.** `ANALYTICS_TARGET` é `null` em `src/lib/analytics-target.ts`, `electron/analytics-target.mjs` e `server/analytics-target.ts`: nenhum evento de página, snapshot, etapa de abertura do desktop ou check-in sai.
- **O interruptor de dados de uso** governa só os ícones de sites que o app não traz (`remoteIconsAllowed`, `logos.composio.dev` e o favicon do Google) e as variáveis de não telemetria do Gemini CLI, Qwen Code e Kimi CLI (`server/privacy.ts`, `drivers/acp/core.ts`).
- **O check-in diário existe como interruptor** (`DailyCheckinRow`, `privacy.dailyCheckin`, `DMZ_DAILY_CHECKIN`, `server/daily-checkin.ts`, `electron/desktop-active.mjs`) e nesta versão não envia nada. Fica citado (opção A).
- **O @devs** saiu na 2026-12-09-10; restavam menções nos textos de privacidade, na busca de Configurações e numa mensagem do servidor.

## Textos, antes e depois (pt-br)

- `settings.privacy.usageData.subtitle`: “Esta versão não envia dados de uso. Desligar isto também desliga o feedback do @devs e não carrega ícones de sites.” → “Esta versão não envia dados de uso. Com isto desligado, o DmzBot não carrega ícones de sites e pede ao Gemini CLI, ao Qwen Code e ao Kimi CLI que desliguem a telemetria deles.”
- `settings.privacy.offTheGrid.subtitle`: “… Desliga os dados de uso, o check-in diário, o feedback do @devs e os ícones de sites.” → “… Desliga os dados de uso, o check-in diário e os ícones de sites.”
- `settings.privacy.link`: “O que cada um envia” → “O que cada um controla”.
- Em inglês, o mesmo; o registro de configurações (`registry-window.ts`) usa o texto inglês novo e o `says` “Stop sharing usage data: website icons turn off too”.
- Busca: sem “@devs” nos itens `privacy` e `analytics`, e sem “devs feedback” e “bug reports”.
- `mcp-config.ts`: a mensagem termina em “…so the fault is on our side, not in your settings.”, sem “tell us with @devs in any chat”.
- `docs/analytics.md` e `analytics.mdx` (iguais, pelo `analytics-docs.test.ts`): abrem com “**This build sends nothing.**”; dizem que os interruptores governam os ícones e a não telemetria das três CLIs e que o check-in não envia nada; a tabela separa “In this build” de “In a build that names a place to send to”; saem os parágrafos do @devs.

## Escopo ampliado pela Q331

- `README.md`, seção Privacy, e `apps/docs/content/docs/security/index.mdx`, item “Settings → Privacy”: “This build sends nothing: it names no place to send usage data to.”; o interruptor de dados de uso governa os pedidos de ícones de sites e, desligado, para esses pedidos e pede ao Gemini CLI, ao Qwen Code e ao Kimi CLI que desliguem a telemetria deles; “**Daily check-in** is a switch that sends nothing in this build.”; o link para a página de privacidade “says what each one controls and lists every host DmzBot contacts”. Saíram o @devs, os eventos anônimos, o evento diário do check-in e as frases sobre o que seria enviado.
- `docs/contexts/interface-e-desktop/context.md`: “O switch de dados de uso continua valendo para ícones de sites e o pedido aos engines para desligarem a própria telemetria.”, sem “relatórios @devs”.
- `troubleshooting/index.mdx` e `connected-servers.mdx` ficaram para a 2026-12-14-29.

## Verificação

- Teste novo `src/locales/privacy-words.test.ts`: 10 falhas antes da correção; verde depois.
- `pnpm lint` e `pnpm typecheck`: exit 0. `pnpm i18n:check`: catálogos válidos (2 idiomas, 13780 textos).
- Focados com `--maxWorkers=2`: 15 arquivos verdes; `picture-file.test.ts` falha no Windows por EPERM de symlink, anterior à mudança; 4 testes de `mcp-servers.test.ts` pulados no Windows, cobertos no CI Linux.
- Q331: o teste estendido teve 3 falhas antes das correções (@devs nas três páginas; sem o @devs, as duas em inglês ainda falhavam na regra do envio) e ficou verde depois. Em `179c76da91` mais os dois commits: focados `privacy-words`, `analytics-docs`, `vocabulary` e `verification-docs` com `--maxWorkers=2`, 28 testes verdes; `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` com exit 0.
- CI: ver o PR.

## Desvios

Ver o ledger: `--accept` no lugar de `--record-hashes` para os hashes do pt-br; `settings.privacy.link` e os sinônimos “devs feedback”/“bug reports” a mais; a mensagem do `mcp-config.ts` sem próximo passo; comentários de código com @devs registrados e não mudados.
