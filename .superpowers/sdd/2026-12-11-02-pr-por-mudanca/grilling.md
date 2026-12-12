# Grilling — Finalização da 2026-12-11-02, uma branch e um PR por mudança (2026-12-11)

Pedido do usuário: “Vamos ajustar a finalização da mudança desse harness para que toda Mudança seja finalizada após o CI e o Merge do PR”. Mudanças relacionadas: 2026-12-11-03 (PR #2), 2026-12-11-06, 2026-12-10-07 (PR #3) e 2026-12-10-05. O usuário aceitou todas as recomendações em todas as rodadas (“Todas as recomendações”).

## Finalização (2026-12-11)

### Fatos levantados

- O PR #1 (rascunho) em `XxxPhEnOmxxX/DmzBot` tem o `static` verde e duas falhas conhecidas: Server installer e Podman service.
- O gate local no commit `d39ec4321d` passou no Windows (lint, typecheck, 4 arquivos de teste do `static` e `test:packaged-server`).
- O Actions está ligado, o label `full-ci` existe e nenhuma variável `CI_*` existe.

### Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Server installer vermelho no PR #1: anterior à 02, corrigido pela 2026-12-11-03 (PR #2); não misturar mudanças. |
| Q2 | O usuário aprova a regra e a ADR 0002; a ADR passa a `accepted` no commit da finalização. |
| Q3 | Podman service vermelho (execução 48889228974): anterior, do rebranding 2026-12-09-09 (`c5c8547548`); `deploy/e2e/podman.sh` chama `dmzbot` sobre a imagem publicada do OpenMausBot, que não tem o comando; o workflow está desligado manualmente. Abrir a correção 2026-12-11-06. |
| Q4 | Gate local feito no commit `d39ec4321d` (Windows): `pnpm lint` e `pnpm typecheck` com saída 0; 4 arquivos de teste, 293 aprovados e 1 pulado; `pnpm test:packaged-server` 8 de 8. |
| Q5 | Exceção única: marcar o PR #1 pronto uma vez; se todas as falhas do `CI` forem comprovadamente anteriores à 02 (com causa e a mudança que corrige: 07 no PR #3 para os evals, 05 para o NOTICE, 03 para o instalador, ou instáveis), o usuário pode pedir o merge com o `CI` vermelho só desta vez; falha da 02 para tudo. |
| Q6 | Documentação da entrega: um commit na branch com a 02 `entregue` com o link do PR #1, relatório atualizado, ADR 0002 `accepted`, `decisions.md` com a citação e a exceção da Q5, a 06 `aberta` e o corpo do PR atualizado. Resposta: “Todas as recomendações”. Substituída, junto com a Q7, pela decisão de entregar só depois do CI e do merge (Q8–Q12): a 02 fica `em andamento` até o merge. |
| Q8 | `entregue` = check `CI` verde na última execução do PR e merge feito na `main` a pedido do usuário; até lá `em andamento`, mesmo com o PR pronto; sem estado novo; `verificada` depois do teste do usuário. |
| Q9 | O pedido de merge autoriza também um único commit na `main`, só em `docs/changes/README.md`, marcando a linha `entregue` com o link do PR e o hash do merge, e o push dele. |
| Q10 | Ledger e relatório (feature e remoção) seguem commitados na branch antes de marcar pronto; o relatório não declara o estado. |
| Q11 | A 03 e a 07 (já marcadas `entregue` nas branches delas) voltam a `em andamento` no push do `git merge main` que receberão depois do merge do PR #1. |
| Q12 | Sequência: commit de finalização, testes de docs, pronto (por outro passo), classificação, merge a pedido, commit de registro na `main`. |
| Q13 | Onde fica o acompanhamento automático do PR (Auto-fix): só no guia `docs/changes/pull-requests.md`, nos passos 3 e 7; o `AGENTS.md` não muda. Resposta: “Todas as recomendações”. |
| Q14 | Quando: agora, com o PR #1 já pronto, aceitando que o push cancele o `CI` em curso e rode de novo. Resposta: “Todas as recomendações”. |
| Q15 | O `vite build` sem memória no CI (execução 48901395464, jobs `typecheck + build` e `package + smoke (Ubuntu 24.04 x64)`, heap de cerca de 2004 MB) é da 02, que fez do CI do repositório privado o gate: corrigir na branch dela, num único push depois que a execução atual terminar. Resposta: “Todas as recomendações”. |
| Q16 | Registrar a correção 2026-12-11-07 (o e2e `team-share-ui` ainda espera “Upload on GitHub”), aberta e fora da 02, no mesmo push da correção do heap. Resposta: “Todas as recomendações”. |

A primeira Q7 (entregue antes do merge) foi substituída pela decisão do usuário citada no cabeçalho; não há resposta a ela.

Citação das Q13 e Q14: “O auto fix do PR deve ser algo automático desse harness” e “Todas as recomendações”.

### Fora do escopo

Corrigir o instalador (03), os evals (07), o NOTICE (05) e o e2e do Podman (06) nesta mudança; marcar o PR pronto, aplicar labels, disparar workflows e fazer merge, que são passos posteriores a pedido.

### Confirmação

2026-12-11: “Todas as recomendações”, em todas as rodadas, e “Vamos ajustar a finalização da mudança desse harness para que toda Mudança seja finalizada após o CI e o Merge do PR”.
