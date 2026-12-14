# Ledger — 2026-12-14-19, retirar o workflow Branch cleanup

Branch: `dev/2026-12-14-19-retirar-branch-cleanup` · PR: [#47](https://github.com/XxxPhEnOmxxX/DmzBot/pull/47) · CI: [execução 49408565736](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49408565736) verde em `72f4af8f2f`; o head seguinte no PR é o commit da 2ª rodada do Code Review, cuja execução está no PR

Plano: [plano curto](../../../docs/changes/decisions.md#plano-da-14-19). Contexto: [agent-browser-e-14-19](../../../docs/changes/decisions.md#agent-browser-e-14-19). Sem spec nem grilling próprios: o plano curto foi aprovado pelo usuário em “Prossiga com as recomendações”. Execução inline, sem subagentes. Retirada pura: não há teste novo, e o teste que cobria o workflow sai com ele.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 1. Worktree, branch e linha `em andamento` | `06679f6bee` | — (documentação) |
| 2. Workflow, bloco de teste e comentário do script | `d48d0cd2a5` | — (retirada pura; sai o teste `cleans after a manual merge…`) |
| 3 e 4. `docs/ci.md`, emendas das ADRs 0004 e 0006, `pull-requests.md` | `e656846ead` | — (documentação) |
| Correção do piso de ações fixadas | `8410db4835` | `scripts/ci-workflow.test.ts` › `pins every external action to a full commit SHA`: `expected 100 to be greater than 100`, visto no job `preflight` do CI (execução 49402881889) |
| 5. Ledger, relatório e linha `entregue` | `f58929ac79` | — |
| Code Review do #8, 1ª rodada: achados 1 e 2 (`docs/ci.md` e comentário do script dizem que o agente roda o script depois do merge) e sugestões 3 e 4 (ADR 0004 item 5; Emendas das ADRs 0004 e 0006 ligadas à correção da premissa) | `18e92db24a` | — (documentação) |
| Merge da `main` local na branch, sem rebase; conflito só na linha da 14-19 do README, resolvido com a descrição do orquestrador e o estado `entregue` | `72f4af8f2f` | — |
| Code Review do #8, 2ª rodada: `when it` a mais na linha 114 de `docs/ci.md`; ledger com a rodada e a linha de CI | este commit | — (documentação) |

## Desvios e decisões

- **`docs/changes/pull-requests.md`, passo 8.** A frase do passo 8 ligava o `branch-cleanup.yml` e o link ficaria quebrado; trocada por “o agente roda o `scripts/clean-branches.mjs`”. Não estava no plano.
- **`scripts/ci-workflow.test.ts`.** O teste de ações fixadas por SHA exigia mais de 100 usos; o workflow retirado tinha um, e a contagem caiu para 100. O piso passou para 90. Não estava no plano; só o CI o acusou, porque a rodada local foi limitada ao teste da limpeza.
- **Texto do plano sobre as branches remotas.** O plano diz que o script só apaga branch de mudança `verificada` (`clean-branches.mjs:309`). Essa linha é a da branch local e do worktree; a varredura remota (`:292`) apaga a branch de qualquer mudança com PR mergeado. As emendas descrevem o que o script faz: o agente o roda depois do merge e ao verificar (passos 8 e 10 de `pull-requests.md`) e o hook de início de sessão o roda também. Então as três branches remotas pendentes (13-04, 14-14, 14-12) podem ser apagadas na primeira varredura depois do merge, não só na verificação.
- **`core.hooksPath`.** Já valia `scripts/git-hooks` na configuração do repositório antes do `pnpm install` deste worktree; não mexi nela.
- **Auto-fix.** Este agente não tem o recurso; acompanhei o CI com `gh pr checks` e `gh run list`.
- **Windows.** O `static` pediu `verify Windows locally` só por causa do label `full-ci`. Rodei no Windows o teste focado da mudança (`scripts/clean-branches.test.ts`, 37 testes). `pnpm test:packaged-server` do guia não rodou, pela instrução de limitar os testes locais a esse arquivo e ao lint (outros agentes testando); a mudança não toca o servidor nem o instalador.
- **Label no rascunho.** Apliquei o `full-ci` ao abrir o PR, e por isso a execução do rascunho já foi completa (a do commit `8410db4835`); o guia manda aplicá-lo antes de marcar pronto. Custo a mais: uma execução completa no Linux.
