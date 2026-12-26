# Relatório — 2026-12-13-10, quem vê cada automação

Quem gerencia um bot deixa de ler as instruções que outra pessoa escreveu para uma rotina, um webhook ou um evento de app. Vê o que existe, quando roda, de quem é e como vai; para ler, assume, com confirmação e aviso ao autor. Fatias e PRs no [ledger](ledger.md).

## Critério da spec → prova

`RV` = `server/routine-visibility.e2e.test.ts` (servidor isolado, motor falso).

| Critério | Prova |
| --- | --- |
| Três níveis por tipo e pessoa (Q760 a Q762) | `server/automation-view.test.ts`; `RV` “list and API: …” |
| Resumo é lista do que entra; conteúdo ausente, não vazio | `server/automation-summary.test.ts`; `RV` “a summary names its author…” |
| Eventos ao vivo | `RV` “live events carry the summary…” (rotina, webhook, evento de app) |
| Calendário | `src/components/RoutineCalendarPage.simple.test.ts` |
| Ferramenta do bot e contexto do modelo | `RV` “model context: …”; `server/trigger-tools.test.ts` |
| Exportação, tela e ferramenta, também departamento, com a contagem | `RV` “export: …” |
| Backup de quem administra (Q803, Q839) e restauração | `server/identity/automation-authorship.e2e.test.ts`; `server/team-backup-automations.test.ts` |
| Assumir: permissão, “editar”, aviso, Auditoria, sem herdar mandato | `RV` “take over: …”; `server/host/take.test.ts`; `automation-authorship.e2e` (`agents.work-taken`); `server/host/automation-notices.test.ts` |
| Assumir pela conversa, com cartão | `RV` “take over by talking…” |
| Assumir durante uma execução não a move | `server/host/automation-authority.test.ts` “stays that of a run already going…” |
| Pausar e apagar sem ler | `RV` “receipts: who does not see one whole…”; `server/identity/automation-others-{list,webhooks}.e2e.test.ts` |
| Desfazer sem ler | `RV` “receipts: Undo…”; `server/kept-changes.test.ts` |
| Acompanhamento em resumo: só contagens (rota, ferramenta, mandato) | `RV` “who only sees one in summary gets how many…”; `server/host/mandate-surface.test.ts`; `server/routes/automation-activity.test.ts` |
| Quem gerencia sem ler vê o resultado; só o autor (Q758) | `RV` “who manages a bot without reading it…”; `server/host/automation-followup.test.ts` |
| Rodar agora sem responsável é recusado | `RV` “run now: refused…” |
| Tela: frase, Assumir com confirmação, sem editor, aguarda o autor | `src/components/automations/follow-up.test.ts` |
| Midnight e Daylight, 1440 e 390 px | capturas da F5 e da F6, fora do repositório (servidor isolado) |

## Diferenças do plano

- O calendário não mostra rotina desligada, então “aguarda o autor” aparece na lista e no painel.
- Na tela, um só botão que confirma assume; religar uma rotina alheia pausada não aparece, porque o servidor a assumiria sem perguntar.

## Q897 (decidida depois da entrega)

Quem vê só o resumo não roda a automação de outra pessoa: sem botão e recusado no servidor (`mayFire`). Prova: `automation-authority.test` “is not run by another who could take it over…”, `RV` “who may take another's automation over…” e o teste DOM em `follow-up.test.ts`.

A tela do mandato é da 2026-12-14-28 (na `main`, #493); nada desta mudança depende dela.

## Limites conhecidos

- Entrega de webhook ou de app já na fila na hora de assumir fica no nome anterior.
- O mandato retirado na troca de mãos não volta com o Desfazer.
- `routine-visibility` “model context: no address of a webhook known only in summary” falhou uma vez com a VM carregada e passou nas rodadas seguintes.

## Não rodado

- **Gate completo.** Não rodou por mudança: no goal de 25/12 há um só, no fim da fila, e pede o sim do usuário. A suíte inteira também não rodou; só os testes dos arquivos tocados, os e2e das rotas e as catracas.
- **Prova no ambiente funcional.** Não feita por esta entrega; a posterior está no fim deste relatório. A conferência na tela foi em servidor isolado com motor falso.

## Falhas de ambiente em scripts/testing

Três casos falharam nesta máquina, em arquivos que a mudança não toca: dois de `update-runner.test.ts` e o de `app-frame-shell-ui.e2e.test.ts` (“Chrome did not start”). A classificação da suíte feita no goal atribui os três a rodar como root: os dois primeiros supõem um usuário comum, e o Chrome recusa root sem `--no-sandbox`.

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passos 1 a 6 do roteiro: passaram (1 e 2 só pela API). Nenhum passo foi conferido na tela. Q919 (webhooks e eventos de app no mesmo caso da Q917) não faz parte desta prova.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 6 verificações passaram, 0 falharam e 2 não foram validadas (rotina de sala que a pessoa não lê; contagens de execuções). A Q919 (webhook e evento de app em resumo) não foi validada.
