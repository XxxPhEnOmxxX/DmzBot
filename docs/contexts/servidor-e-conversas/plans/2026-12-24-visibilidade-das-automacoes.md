# Plano — quem vê cada automação (2026-12-13-10)

Mudança [2026-12-13-10](../../../changes/registro/2026-12-13-10.md). [Spec](../specs/2026-12-24-visibilidade-das-automacoes.md) e [ADR 0027](../../../architecture/decisions/0027-quem-ve-cada-automacao.md). **Aprovado pelo usuário em 2026-12-24.** Emendado em 2026-12-25 (F4a, F4b, F4c, Q803 e Q839). F0 a F4a e o backup de quem administra estão na `main`; o que falta está no [ledger](../../../../.superpowers/sdd/2026-12-13-10-visibilidade-das-automacoes/ledger.md).

**Base:** a `main` de 2026-12-24 já tem o lote de correções (2026-12-24-33 e 24-34), com o `server/routine-visibility.e2e.test.ts`, onde os casos marcados `LEAK?` registram o que a F0 passa a exigir. Tem também o servidor do mandato e do acompanhamento da 2026-12-14-28 (`server/routes/automation-mandate.ts` e `automation-activity.ts`), que hoje decidem quem vê por `sees`, em `server/host/mandate-surface.ts`: quem vê a automação na lista. Tela do acompanhamento e do mandato: a conferir no começo da F5.

**Regras de todas as fatias:** TypeScript, sem dependência nova, sem migração. `server/index.ts` não cresce: regra em módulo novo. Teste vermelho antes, com a saída lida. Texto novo em `en.json` e `pt-br.json` (`pnpm i18n:check`). Verificação: os testes dos arquivos tocados e os que os importam, `pnpm typecheck`, `pnpm lint` e, nas rotas, o e2e que as chama. Commits `feat(servidor-e-conversas): … (2026-12-13-10)`.

Marcas: **[idx]** `server/index.ts`; **[rp]** `server/identity/route-permissions.ts`; **[loc]** `src/locales`.

## Ordem

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F0 provas | lote de correções na `main` | — |
| F1 regra única | F0 | — |
| F2 listas, consulta e eventos ao vivo | F1 | — |
| F3 ferramenta do bot e exportação | F1 | idx |
| F4a assumir e avisar | F1; o mandato é da 2026-12-14-28 | loc |
| F4b Desfazer guardado no servidor | F4a | idx loc |
| F4c webhooks e eventos de app no backup (Q839) | backup de quem administra | loc |
| F5 tela | F2 e F4a | loc |
| F6 resultado no acompanhamento (Q758) | F2 e a F4 da 2026-12-14-28 | loc (rp a conferir) |
| F7 fechamento | todas | — |

F2 e F3 rodam em paralelo depois da F1. F4, F5 e F6 usam `src/locales`: uma por vez. F4 e F6 dividem `agents-catalog.ts` e `src/components/automations/` com as F3 e F4 da 2026-12-14-28: um dono por vez.

## Tarefas

### F0 — Provas do que vale

- **Arquivos:** `server/routine-visibility.e2e.test.ts`.
- **Vermelho:** o gestor recebe o resumo, sem instruções, em rotina de tela (com e sem resultado privado), webhook e evento de app (Q760, Q762); não recebe nada da nascida em sala que não lê (Q761); automação criada por quem gerencia sem ler roda, e o caminho do resultado é medido (Q758). Também: webhook e evento de app no DmzBot próprio de outra pessoa não aparecem.
- **Saída:** se a execução de quem gerencia sem ler pausar ou falhar, reportar antes da F6.

### F1 — A regra num lugar

- **Arquivos:** `server/automation-view.ts` e `server/automation-view.test.ts` (novos); `server/bot-visibility.ts` (`routineShown`, `automationShown` e os visores passam a usá-la).
- **Produz:** `automationView(quem, item) → "full" | "summary" | "none"`, pura; recebe de fora quem gerencia o bot (hoje `bots.manage`; a 2026-12-13-11 troca por `managesBot`), se a pessoa lê a sala de origem e se o bot é DmzBot próprio alheio.
- **Teste vermelho:** a tabela da spec, caso a caso.

### F2 — Listas, consulta e eventos ao vivo

- **Arquivos:** `server/routes/routines.ts`, `server/routes/webhooks.ts`, `server/app-trigger-host.ts`, `server/bot-visibility.ts` (`routineForViewer`, `automationForViewer` por lista do que entra, quadros `routine`, `webhook` e `app-trigger`), `shared/routines.ts` e os tipos de webhook e evento (indicador de conteúdo oculto).
- **Tela:** o cliente passa a receber o resumo (a F5 desenha). **Ferramenta:** nenhuma.
- **Sem pessoa:** não muda o que roda.
- **Teste vermelho:** os casos da F0 pela API e pelo SSE; um campo desconhecido numa automação não sai no resumo.

### F3 — Ferramenta do bot e exportação [idx]

- **Arquivos:** `server/trigger-tools.ts`, `server/host/team-routines.ts` (`inTurn`, `automationInTurn` devolvem o nível), `server/host/share.ts`, `server/routes/share.ts`, `server/index.ts` (só trocar a expressão que já filtra o que `trigger_info` recebe; o arquivo não cresce).
- **Tela:** a exportação diz quantas ficaram de fora **[loc]**, se a F4 ainda não tiver o arquivo. **Ferramenta:** `trigger_info` e `share`.
- **Sem pessoa:** turno sem pessoa continua vendo só o que é da própria conversa.
- **Teste vermelho:** `trigger_info` na conversa de quem gerencia não traz instruções alheias; a exportação não as leva.

### F4a — Assumir e avisar (na `main`, PR #415)

- **Entrega:** ver o [registro](../../../changes/registro/2026-12-13-10.md). A rota é `POST /api/{routines|webhooks|app-triggers}/:id/take` (`server/routes/automation-take.ts`), a regra é `server/host/take.ts` e a ferramenta é `trigger` com `action=take`.

### Backup de quem administra o servidor (Q803, na `main`, PR #419)

- **Entrega:** `server.manage` exporta todas as rotinas dos bots que vão no arquivo, com o autor; a restauração devolve a de outra pessoa ao autor, desligada, com o motivo “aguarda o autor”. Assumir uma que aguarda não a liga.

### F4b — Desfazer guardado no servidor [idx] [loc]

- **O que muda:** `server/kept-changes.ts` (novo), `server/routine-requests.ts`, `server/webhook-requests.ts`, `server/app-trigger-requests.ts`, `server/app-trigger-host.ts`, `server/bot-automations.ts`, `server/host/automation-authority.ts` e `automation-notices.ts`, `server/doctor/checks/secret-modes.ts`, os três tipos de cartão em `packages/phone-protocol`, `src/components/ApprovalCard.tsx`, `src/locales`.
- **Teste vermelho:** o cartão de quem não vê por inteiro não leva conteúdo e tem Desfazer; o Desfazer devolve em nome do autor anterior, também depois de reiniciar; outra pessoa recebe 403; autor sem permissão recebe de volta pausada; o autor é avisado.
- **Aceite:** depois de editar ou apagar pela conversa a rotina de outra pessoa, um clique a devolve ao autor com o texto anterior, sem que o texto apareça para quem clicou.
- **Depende:** F4a. **Não muda:** o que cada um vê; quem vê por inteiro continua com o conteúdo no cartão.

### F4c — Webhooks e eventos de app no backup (Q839) [loc]

- **O que muda:** `shared/team-backup.ts` (listas opcionais de webhooks e eventos de app, com o autor), `server/team-backup.ts`, `server/routes/teams.ts`, `server/webhooks.ts` e `server/app-triggers.ts` (criar e pausar com o motivo “aguarda o autor”), `server/host/automation-authority.ts`, `src/locales`.
- **Regra:** a das rotinas. Quem tem `server.manage` leva todos; na restauração, o de outra pessoa volta ao autor, desligado. Segredo, endereço de entrada e ligação de conta **não** vão no arquivo: o webhook restaurado tem endereço e segredo novos, e o evento de app espera a conta ser ligada; a importação diz os dois.
- **Teste vermelho:** exportar e importar num servidor isolado devolve os dois desligados e do autor; o arquivo não tem segredo nem endereço; quem não tem `server.manage` não leva o alheio; uma entrega para o restaurado desligado não roda.
- **Aceite:** depois de restaurar, o autor vê o webhook e o evento de app na tela e só ele os liga.
- **Depende:** o backup de quem administra. **Não muda:** o formato das rotinas e o que o backup já exclui.
- **Continua fora do backup:** segredo, endereço de entrada e segredo guardado do webhook; conta conectada e cópia no serviço do evento de app; tentativas, amostras de verificação, contadores e entregas na fila; execuções; conversa escolhida para os resultados; mandato; o arquivo do Desfazer; canais de entrada.
- **Ligar depois de restaurar:** um webhook que aguarda o autor pede também “editar” no bot, para ligar, testar ou ler o endereço; assumir já pedia.

### F5 — Tela [loc]

- **Arquivos:** `src/components/TriggersPage.tsx`, `src/components/automations/` (painel, lista, calendário), `src/lib/automations.ts`, `src/locales`.
- **Entrega:** o item em resumo com autor, frase “As instruções são de {autor}” e o botão **Assumir**, com confirmação, pela rota da F4a. O estado “aguarda o autor” (`pausedReason: "awaiting-author"`) aparece com nome próprio em lista, painel e calendário: o autor tem “Ligar”; os demais veem o motivo e só “Assumir”. O botão “Assumir” é desta fatia; a F4 da 2026-12-14-28 o reaproveita.
- **Teste vermelho:** DOM do item em resumo: sem instruções, com autor, frase e botão; confirmação antes de assumir; item que aguarda o autor sem controle de ligar para quem não é o autor.
- **Aceite:** Marta assume pela tela a rotina de Ana e passa a ler as instruções; Ana recebe o aviso.
- **Depende:** F2 e F4a. **Não muda:** rotas e regra de quem vê.
- **Conferência:** Midnight e Daylight, larga e estreita.

### F6 — Resultado no acompanhamento (Q758) [loc]

Espera a F4 da 2026-12-14-28 (tela do acompanhamento).

- **Arquivos:** `server/routes/automation-activity.ts`, `server/routes/automation-mandate.ts`, `server/host/mandate-surface.ts` (`sees` passa a usar `automationView`), a tela do acompanhamento e a ferramenta `trigger_info`; só o autor recebe o estado e a resposta final de cada execução. Quem vê em resumo recebe só estado e contagens: o conteúdo do mandato, as esperas e os eventos ficam de fora, pela lista do que entra.
- **Teste vermelho:** quem gerencia sem ler cria, a execução roda e a resposta aparece para ela e para mais ninguém.

### F7 — Fechamento

- **Entrega:** e2e da spec; [charter de Servidor e conversas](../context.md); nota da decisão que emenda a 2026-12-17-46; ledger e relatório em `.superpowers/sdd/2026-12-13-10-visibilidade-das-automacoes/`.

## Testes que chamam rota ou ferramenta sem importar o módulo

Rodar junto, conforme o que a fatia toca:

- **Rotas de automação, assumir e Desfazer:** `server/routine-visibility.e2e.test.ts`, `server/identity/automation-authorship.e2e.test.ts`, `automation-others-{list,webhooks,notices}.e2e.test.ts`, `routine-author-list.e2e.test.ts`, `routine-room-author.e2e.test.ts`, `webhook-permission.e2e.test.ts`, `authorization.e2e.test.ts`, `internal-route-permissions.test.ts`, `server/automations-lifecycle.e2e.test.ts`, `server/triggers.e2e.test.ts`, `server/trigger-instructions.e2e.test.ts`, `server/routes/webhooks.test.ts`, `server/index-routine-server-admin.test.ts`.
- **Exportação e importação:** `server/routes/teams.test.ts`, `server/share.e2e.test.ts`, `server/team-backup.test.ts`, `server/team-setup.e2e.test.ts`.
- **Ferramentas `trigger` e `trigger_info`:** `server/drivers/agents-call-triggers.test.ts`, `agents-catalog-wire.test.ts`, `agents-bridge-wire.test.ts`, `server/trigger-tools.test.ts`, `server/identity/owner-turn-tools.e2e.test.ts`.

Para achar outros: `grep -rlE "/api/(routines|webhooks|app-triggers|teams)|/undo" server --include=*.test.ts`.

## Efeitos e segurança

Sem migração, serviço real, segredo real, dependência ou subagente. Só campos aditivos no contrato; o campo das instruções passa a faltar no resumo, e todo leitor dele no cliente é revisto na F5. Git pelo fluxo provisório do `AGENTS.md`.

## Entrega

Verificação local lida; o gate completo só com permissão do usuário. A saída é o teste do usuário no ambiente funcional.
