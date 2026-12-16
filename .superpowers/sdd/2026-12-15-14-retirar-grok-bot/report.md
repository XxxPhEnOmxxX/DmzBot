# Relatório — 2026-12-15-14, retirar a migração do Grok Bot

## Resultado

A migração do Grok Bot saiu inteira: o aviso da primeira abertura, o anúncio, a importação em Configurações, o conector "DmzBot MCP" com o handoff, as rotas `/api/setup-import/grok*`, a descrição de permissão do instalador e a página de documentação. Ficam a rota genérica `/api/setup-import`, a regra de backup de `grok-connector-key`, o id `grok-move-2026-11`, os dados já importados e tudo do motor xAI. Detalhe no [ledger](ledger.md).

- [Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-15-retirar-grok-bot.md) · [plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-15-retirar-grok-bot.md)
- Commits de entrega: `c92061b9` (interface), `f5807a81` (servidor e `shared/`), `baad6cfc` (desktop e scripts), `21197a34` (documentação). Merges da main na branch: `d3c56818`, `a98c4a3f`.

## Testes e gate

No HEAD `21197a34`:

| Comando | Resultado |
| -- | -- |
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 |
| `pnpm i18n:check` | exit 0 |
| `pnpm check:electron` | exit 0 |
| `vitest run` (testes alterados e `src/locales/`, `--maxWorkers=2`) | 31 arquivos passam, 1 pulado; 525 testes passam, 1 pulado, 3 todo |
| `node --test electron/clean-workspace.node-test.mjs` | 30 testes, 30 passam |
| `test:electron` inteiro (tarefa 3, em `baad6cfc`; `electron/` não mudou depois) | 2578 testes, 2565 passam, 1 falha, 12 pulados |

A falha do `test:electron` é de ambiente e anterior à mudança (`use-my-mac.node-test.mjs:286`; com `TMPDIR` em subpasta o arquivo passa 22/22).

Duas rodadas mais amplas ficaram **incompletas** e não contam como verdes:

- `vitest related`, cerca de 1 h: 1 falha vista, `server/browser/service.test.ts`, também isolada (1 falha, 46 passam). Teste e módulo iguais aos da `origin/main`; o teste depende de permissão de pasta, que não barra root nesta VM.
- Seleção focada, cerca de 20 min: 2 falhas em `update-runner.test.ts` e 6 em `deploy-update-podman.test.ts`. Não classificadas na VM; arquivos não tocados pela mudança; o CI do PR decide.

CI: o pull request ainda não existe; o link, o commit testado e o resultado de cada job entram na publicação, com `full-ci`.

## Conferência

Antes em `origin/main` `1827e013`, depois em `21197a34`, com dados temporários. Midnight e Daylight, 1440×900 e 390×844, para o que mudou.

- Primeira abertura (modo servidor e local): o aviso "Move from Grok Bot" não aparece mais.
- Configurações → Importar e exportar: sem "DmzBot MCP" e sem "Move from Grok Bot"; as outras importações e o backup continuam.
- Busca: "grok bot" e "dmzbot mcp" não acham nada; "grok" acha só a chave da xAI.
- Anúncios: "Nothing has been announced here yet."

## Desvios

| Desvio | Decisão | Quem aprovou |
| -- | -- | -- |
| A guarda também deixa `grok-move-2026-11` em `src/lib/notices.test.ts` | A spec manda o teste afirmar que o id fica | orquestrador (`exec-16-01`) |
| Importar e exportar não existe no modo servidor | Conferida, com a busca, no modo local | orquestrador |
| Sem os testes dos importadores no gate local | "Esses testes locais está demorando demais rode eles no github actions" (2026-12-16); cobertura no CI do PR | usuário, relatado pelo orquestrador |

## Pendências

- Publicação: trazer a main (`0fb0049c`, 2026-12-16-01), push, PR e CI com `full-ci`, incluindo o resultado das 8 falhas não classificadas.
- O build do site (`apps/docs`) não rodou aqui; fica para `docs.yml` no PR.
- `scripts/testing/web-app-ui.e2e.test.ts` (uma chave removida do `localStorage` do teste) não rodou: exige `DMZ_UI_E2E=1` e o job de tela do `ci.yml` não o lista.
- Achado fora do escopo, para o usuário: duas setas de voltar em Anúncios a 390px.
- O subtítulo dos círculos fixados ainda cita "Grok Bot", e o glossário de `docs/localization-pt-br.md` lista o nome; a busca "grok bot" não achou a opção.
- Teste funcional do usuário.
