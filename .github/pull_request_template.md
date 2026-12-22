<!--
Título: tipo(contexto): resumo (id-da-mudança), como os commits.
Fluxo: docs/changes/pull-requests.md. Abra em rascunho; ligue o Auto-fix ao abrir e marque pronto uma vez, com o gate local verde e a main atual na branch: pronto pede a execução completa do CI, e o agente faz o merge quando todos os requisitos da mudança estão cumpridos (ADRs 0006 e 0019).
Nada de segredos aqui: nem valores, nem trechos de log com eles.
-->

## Mudança

- **Id:** <!-- AAAA-MM-DD-NN -->
- **Trilha e contexto:** <!-- correção | ajuste | feature | remoção · contexto -->
- **Registro:** <!-- docs/changes/registro/<id>.md nesta branch -->
- **Ledger:** <!-- feature e remoção: link para .superpowers/sdd/<id>-<slug>/ledger.md nesta branch; correção e ajuste: "sem ledger" -->
- **Spec, plano e ADR:** <!-- links, ou "não se aplica" -->

## O que muda

<!-- Uma ou duas frases, no presente, e as tarefas do plano. Marque as concluídas: é o handoff de quem retomar. -->

- [ ] Tarefa 1

## Gate local

<!-- Comandos rodados neste commit, com o resultado literal (testes, falhas). -->

| Comando | Commit | Resultado |
| --- | --- | --- |
| `pnpm lint` | | |
| `pnpm typecheck` | | |
| testes focados: `pnpm exec vitest run …` | | |
| Windows, se o `static` pediu `verify Windows locally (…)`: os comandos do guia | | |

Conferência na tela (se houver interface): <!-- larguras, temas, estados -->

## O que o CI cobre

<!-- O que a linha "CI scope:" do job static escolheu, ou o label usado. -->

- **Seleção:** <!-- ex.: server -> build, vitest (12 shards Linux), behavior evals, packaged server, ui-smoke… -->
- **Label:** <!-- full-ci (obrigatório em feature e remoção) | nenhum -->
- **Fica de fora:** <!-- Windows (verificado localmente) e macOS enquanto CI_WINDOWS e CI_MACOS não forem on; e2e lentos adiados (sem full-ci) -->
- **Execução:** <!-- link do run, commit testado, verde ou os jobs vermelhos e a classificação de cada falha -->

## Checklist

- [ ] Branch `dev/<id>-<slug>` com a `main` atual (`git merge main`, sem push forçado)
- [ ] Commits no formato `tipo(contexto): resumo (id)`, autoria do mantenedor, sem coautoria
- [ ] Teste que falhou antes da implementação (ou a dispensa registrada no arquivo da mudança)
- [ ] Charter, ADR ou docs atualizados quando muda o que descrevem
- [ ] Ledger e relatório commitados (feature e remoção)
- [ ] Auto-fix ligado nesta sessão
- [ ] Mudança `entregue` em `docs/changes/registro/<id>.md`, com o link deste PR, commitada antes de marcar pronto
- [ ] Antes do merge, a linha de `node scripts/pr-needs-main.mjs <branch>` colada aqui, com código 0
