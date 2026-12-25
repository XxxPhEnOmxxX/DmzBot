# Plano — quem vê cada automação (2026-12-13-10)

Mudança [2026-12-13-10](../../../changes/registro/2026-12-13-10.md). [Spec](../specs/2026-12-24-visibilidade-das-automacoes.md) e [ADR 0027](../../../architecture/decisions/0027-quem-ve-cada-automacao.md). **Aprovado pelo usuário em 2026-12-24.** O código começou: ver o [registro](../../../changes/registro/2026-12-13-10.md).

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
| F4 assumir e avisar | F1; o cartão pela conversa e o mandato são da 2026-12-14-28 | loc (rp a conferir) |
| F5 tela | F2 e F4 | loc |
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

### F4 — Assumir e avisar [loc]

- **Arquivos:** `server/host/automation-authority.ts` (ação `take`, que exige ver ao menos o resumo), `server/host/automation-notices.ts` (aviso ao autor anterior), o cartão pela conversa (ADR 0021, Q777), a rota de assumir em `server/routes/routines.ts`, `server/routes/webhooks.ts` e `server/app-trigger-host.ts`, `server/drivers/agents-catalog.ts` e o golden do catálogo.
- **[rp]:** as regras `/api/routines/*`, `/api/webhooks/*` e `/api/app-triggers/*` (`need`, área de criação) parecem cobrir a rota nova; conferir no portão e, se preciso, acrescentar a linha.
- **Tela:** o botão (F5). **Ferramenta:** operação de assumir em `trigger`, com cartão; bytes do catálogo medidos.
- **Sem pessoa:** turno sem pessoa não assume.
- **Teste vermelho:** sem permissão ou sem ver, recusa; assumir avisa o autor uma vez; as execuções antigas seguem ocultas a quem assumiu; com o mandato (quando existir), a automação fica sem classes.

### F5 — Tela [loc]

- **Arquivos:** `src/components/TriggersPage.tsx`, `src/components/automations/` (painel, lista, calendário), `src/lib/automations.ts`, `src/locales`.
- **Teste vermelho:** DOM do item em resumo: sem instruções, com autor, frase e botão; confirmação antes de assumir.
- **Conferência:** Midnight e Daylight, larga e estreita.

### F6 — Resultado no acompanhamento (Q758) [loc]

- **Arquivos:** `server/routes/automation-activity.ts`, `server/routes/automation-mandate.ts`, `server/host/mandate-surface.ts` (`sees` passa a usar `automationView`), a tela do acompanhamento e a ferramenta `trigger_info`; só o autor recebe o estado e a resposta final de cada execução. Quem vê em resumo recebe só estado e contagens: o conteúdo do mandato, as esperas e os eventos ficam de fora, pela lista do que entra.
- **Teste vermelho:** quem gerencia sem ler cria, a execução roda e a resposta aparece para ela e para mais ninguém.

### F7 — Fechamento

- **Entrega:** e2e da spec; [charter de Servidor e conversas](../context.md); nota da decisão que emenda a 2026-12-17-46; ledger e relatório em `.superpowers/sdd/2026-12-13-10-visibilidade-das-automacoes/`.

## Efeitos e segurança

Sem migração, serviço real, segredo real, dependência ou subagente. Só campos aditivos no contrato; o campo das instruções passa a faltar no resumo, e todo leitor dele no cliente é revisto na F5. Git pelo fluxo provisório do `AGENTS.md`.

## Entrega

Verificação local lida; o gate completo só com permissão do usuário. A saída é o teste do usuário no ambiente funcional.
