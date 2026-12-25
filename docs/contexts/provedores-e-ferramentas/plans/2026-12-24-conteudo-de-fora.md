# Plano — conteúdo de fora não dá ordem (2026-12-13-13)

Estado: **aprovado** pelo usuário em 2026-12-24 ("Prossiga com as recomendações"), com a [spec](../specs/2026-12-24-conteudo-de-fora.md). A F0 é a primeira fatia. Arquitetura: [ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md). Stack do projeto; `server/index.ts` não cresce (troca de linhas); regra nova em módulo próprio; sem dependência nova, sem migração, sem serviço real.

## Ordem e paralelo

1. **F0** e **F1** primeiro (a F0 também destrava a 2026-12-14-28). **F5** pode começar junto (mesma sessão da F3, por `direct-apply.ts`).
2. Depois da F1, em paralelo: **F2**, **F3**, **F4**. F4 combina `server/outbound-hold.ts` com a F3.
3. **F6** depois da F2 (dividem `browser/dispatch.ts` e `data/tools.ts`).
4. **F7** por último: depende do módulo de mandato da 2026-12-14-28; a tela do mandato só entra na `main` com a F7.

`server/index.ts` (I), `server/identity/route-permissions.ts` (R) e `src/locales` (L) são usados por uma fatia de cada vez.

Cada tarefa: teste que falha antes, implementação mínima, testes do que foi tocado, `pnpm typecheck` e `pnpm lint`. Commits `feat(provedores-e-ferramentas): … (2026-12-13-13)`.

## Tarefas

### F0 — Classificação de ações

- Arquivos: `shared/action-class.ts` (tipo `ActionClass`), `server/action-class.ts` (novo, com teste), sobre `packages/phone-protocol/src/outbound.ts`.
- Produz: `classOf({ tool, server?, args, threadId, override?: ActionClass | "read" }) → ActionClass | null` (null é leitura). `override` é a reclassificação da automação ou, sem ela, a classe salva no MCP. Consumidores: F3, F4, F7 e o mandato (14-28).
- Teste vermelho: leitura declarada ou pelo verbo é null; envio e exclusão reconhecidos; o não reconhecido é `write`; precedência automação, classe salva no MCP, declaração.
- Sem pessoa: igual. Configura algo: não (a F4 traz tela e ferramenta).

### F1 — Registro da leitura de fora [I]

- Arquivos: `server/turn-taint.ts` (novo, com teste), `server/email/host.ts`, `server/browser/dispatch.ts`, `server/data/tools.ts`, `server/host/outside-lineage.ts`, relé de conectores em `server/index.ts`; busca nativa na web a partir dos eventos do motor, onde ele informar (conferir por motor antes).
- Produz: `markRead(conversa, fonte)`, `readSources(conversa)`, persistido; herdado no repasse.
- Teste vermelho: ler por cada fonte marca a conversa; a marca sobrevive a reinício e a repasse; texto que chega por ligação entre agentes marca (quando a 13-14 existir); contexto novo a limpa; argumento do modelo não a altera.
- Sem pessoa: igual; é automático. Configura algo: não.

### F2 — Marca no texto [I]

- Arquivos: `server/records-block.ts`, `server/read-and-draft.ts`, `server/email/tools.ts`, `server/browser/shape.ts`, `server/data/tools.ts`, `server/attachment-contents.ts`; MCP próprio no intermediário (`server/mcp-gate.ts`), se todo servidor passar por ele (F4).
- Teste vermelho: cada resultado chega marcado, imitação da marca é desarmada; o prefixo curto não estoura o orçamento de resultado.
- Sem pessoa: igual. Configura algo: não.

### F3 — Porta de risco no turno com pessoa [I][L]

- Arquivos: `server/risk-gate.ts` (novo), `server/outbound-hold.ts`, `server/direct-apply.ts`, `server/memory-write-policy.ts`, `server/skill-batch.ts`, `src/components/ApprovalCard.tsx`, `src/components/OptionCard.tsx`, `src/locales`.
- Consome F0 e F1. Produz `gate(turno, classe) → liberar | propor | recusar`.
- Teste vermelho: conversa marcada no acesso total propõe as quatro classes; não marcada segue igual; regra "enviar sem perguntar" envia (Q790); cartão vencido não executa.
- Sem pessoa: não se aplica (F7). Configura algo: não.
- Emenda da Q877 ([ADR 0030](../../../architecture/decisions/0030-aparencia-da-propria-pessoa.md)): a troca de aparência da própria pessoa não pede cartão, com o limite de folha de estilo descrito lá.

### F4 — Saídas em nome da pessoa e classificação do MCP próprio [I][L][R se houver rota nova]

- Antes: provar por onde cada chamada de MCP próprio passa em cada motor. Hoje o intermediário só entra em alguns casos (`server/drivers/turn-mcp.ts`, `server/mcp-gate-config.ts`); se não houver ponto comum, parar e voltar ao Chefe.
- Arquivos: `server/outbound-hold.ts`, `server/routes/share.ts`, `server/routes/app-hosting.ts`, `server/host/app-publisher.ts`, `server/mcp-gate.ts`, `server/mcp-remote-proxy.ts`, `server/drivers/turn-mcp.ts`, `server/routes/internal-mcp.ts`, `server/drivers/agents-catalog.ts`, `server/host/mcp-requests.ts`, `src/components/McpServerEditor.tsx`, `src/locales`.
- Tela e ferramenta: lista de ferramentas com a classe no editor do servidor; ação de classificar em `mcp_server`, com cartão.
- Teste vermelho: regra "perguntar sempre" no acesso total segura MCP próprio e publicações; padrão sem classificar (leitura passa, resto conta); rebaixar para leitura pede cartão também no acesso total (Q775) e automação não muda classe; servidor novo funciona sem classificar.
- Sem pessoa: vale a classe salva; a decisão vai à F7.

### F5 — Skill importada espera a pessoa [I, troca de linha]

- Arquivos: `server/direct-apply.ts`, `server/skill-batch.ts`, chamada em `server/index.ts`.
- Teste vermelho: importação de GitHub e de endereço, inclusive em lote, fica proposta no acesso total; skill aprendida pelo próprio bot segue como hoje.
- Sem pessoa: fica proposta para o responsável. Configura algo: não.

### F6 — Eventos de leitura, recusa e saída

- Depende, na 14-28, de `record` (`server/host/automation-log.ts`) e de `unattended`, que dá `subject`, responsável e execução. A porta chama `record` sempre; quem junta repetições é o registro.
- Arquivos: `server/turn-taint.ts`, `server/risk-gate.ts`, `server/browser/dispatch.ts`, `server/data/tools.ts`, `server/decision-log.ts` (turno com pessoa).
- Produz os três eventos da spec; consumidor: tela de Automações. Repetição na mesma execução é contada por quem grava; falha ao gravar nunca solta a ação.
- Teste vermelho: cada evento grava os campos e nenhum texto lido, endereço completo ou segredo; turno com pessoa não grava `WorkEvent`.
- Sem pessoa: é o objetivo dela. Configura algo: não.

### F7 — Portas sem pessoa: mandato e comandos, arquivos e navegador [I]

- Depende de `unattended`, `ask` e `settled` de `server/host/mandate.ts` (14-28, ADR 0021, "Contrato para as portas").
- Arquivos: `server/risk-gate.ts`, `server/outbound-hold.ts`, `server/direct-apply.ts`, `server/routines.ts`, `server/webhooks.ts`, `server/event-channels/`, `server/browser/dispatch.ts`, nível do turno em `server/index.ts`.
- Teste vermelho: com pessoa, permitir, recusar e esperar; erro do módulo recusa; depois da espera, repete `ask` com `pendingId`; comandos, arquivos e navegador recusados não rodam; skill importada não se aplica; repasse de automação e pedido por ligação não contam como pessoa; nenhum cartão aberto fora de `esperar`.
- Tela e ferramenta do mandato: da 2026-12-14-28.

## Efeitos e segurança

Sem migração, dependência, plugin, serviço externo ou modelo real. Casos de ataque ficam fora do repositório. Git e PR conforme o `AGENTS.md`.

## Verificação e entrega

Testes focados por fatia; guardas de `src/` quando tocar a tela; `pnpm i18n:check`; prova em servidor isolado (skill `verify-dmz`) com motor falso, um caso com pessoa e um sem; conferência nos dois temas, larga e estreita. Na entrega: ADR aceita, `context.md` dos três contextos, `docs/approval-levels.md`, ledger e relatório.
