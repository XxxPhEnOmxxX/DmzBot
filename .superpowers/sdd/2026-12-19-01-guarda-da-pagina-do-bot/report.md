# Relatório 2026-12-19-01, guarda de navegação da página do bot

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-19-guarda-da-pagina-do-bot.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-19-guarda-da-pagina-do-bot.md) · [Ledger](ledger.md)

Parcial: tarefas 1 a 4. A tarefa 5 (6.6 na `main`, CI, charter, conferência na tela, PR) falta.

## Resultado

A página do bot fica numa casca do servidor com `frame-src 'none'`: nenhuma navegação dela sai. Link `https://` clicado abre pelo `dmzbot.open`, `#secao` rola, a miniatura do app salvo usa a mesma casca. Melhora: CSS, script e imagem de página de pasta voltam a carregar no modo servidor (F-5). Commits no ledger.

## Correção de defeito anterior

A segunda página do bot não respondia ao clique até clicar fora: o foco que passa direto de um quadro a outro não avisa a página do app, e o quadro não era dado como engajado. `trackAppEngagement` passou a julgar a entrada quando a página olha (movimento do ponteiro, saída do quadro, pedido da página), com a mesma regra: sem ponteiro, o foco não engaja. Vai também no corpo do PR.

## Testes e gate (2026-12-19, em `d3a8bc8ae8`)

| Comando | Resultado |
| --- | --- |
| `pnpm lint` | saída 0 |
| `pnpm typecheck` (`tc`) | saída 0 |
| `vitest run shared/app-frame server/static-files.test.ts server/app-frame-shell.e2e.test.ts scripts/dev-proxy.test.ts src/components/app src/components/published-apps src/components/WebPanelPage.test.ts server/chat-apps.test.ts server/identity/http-guard.test.ts scripts/testing/*ratchet*.test.ts scripts/ci-scope.test.ts` | 57 arquivos verdes, 1 vermelho; 852 testes passam, 1 falha: `ui-e2e-ratchet`, o arquivo novo ainda fora do `ui-smoke` (tarefa 5) |
| `DMZ_UI_E2E=1`, `app-frame-shell-ui`, `published-apps-ui`, `page-point-highlight-ui`, `room-pages-ui`, `inline-page-height-ui` | 26 passam, 1 falha: `inline-page-height-ui` não subiu (`agent-browser open` passou de 25 s logo depois de baixar o Chrome) |
| `inline-page-height-ui` de novo, sozinho | 1 passa |

`smoke-app-frames.mjs` (job `electron-smokes`) não foi rodado; pelo desenho ele quebra, porque não serve a casca, e sai com o 6.6.

Depois da correção do F-6 e da `origin/main` com o #159, em `5401fd5016`:

| Comando | Resultado |
| --- | --- |
| `pnpm lint` e `tc` | saída 0 |
| o mesmo `vitest run` focado | `Test Files 1 failed \| 57 passed (58)`, `Tests 1 failed \| 853 passed (854)`: só o `ui-e2e-ratchet` (tarefa 5) |
| `DMZ_UI_E2E=1`, as cinco provas de tela | `Test Files 5 passed (5)`, `Tests 27 passed (27)` |

## Conferência

Na tela: falta (tarefa 5).

## Desvios

- Prova no Chrome por CDP próprio, e não pelo `agent-browser`: clique em quadro aninhado, outras abas, bloqueador de popup e flags do Chrome.
- Arquivo não previsto: `src/testing/frame-window.ts` (o happy-dom não dá janela a iframe com `src`); quatro testes de `src/` passaram a ler a página pela mensagem.

## Pendências do usuário

- Provas na VM real: abrir uma página do bot no **Safari** e no **Firefox** (conferir que aparece, que um link abre em outra aba e que a página não navega sozinha). Não testados.
