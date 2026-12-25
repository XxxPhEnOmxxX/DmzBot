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
- Sem pessoa: não se aplica, mesmo com "Gravar e alterar" no mandato (spec, "Como funciona sem ninguém olhando"; ADR 0021, 2.3). Ver a emenda de 25/12. Configura algo: não.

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

## Emenda de 25/12 (detalha a spec; não a muda)

Decisão nova aqui é pergunta (Q881 a Q882), no fim.

### O que já está na `main`

F0 (#349), F1 (#366), F3a (#382, consertos #400), F3b (#391), F2 (#407) e os testes da ferramenta de tema (#447). Estado por fatia no ledger.

### F5 — o que resta

Com pessoa, está entregue (#382: `server/direct-apply.ts`, `skillImportApplies`; `server/skill-batch.ts`). Sem pessoa, a recusa vai na F7a e o evento `gate-refused` na F6. A F5 não tem fatia própria pela frente; a espera é a Q881.

### F4 — resultado da prova: não há ponto comum hoje

Conferido no código (leitura, sem rodar motor):

- Claude Code: `server/drivers/claude.ts` só põe o intermediário quando `gateServer` devolve um; sem seleção de ferramentas, teto de resultado, app ou perfil, `server/mcp-gate-config.ts` não devolve nenhum e o servidor é montado direto no motor.
- Codex (`server/drivers/codex.ts`, `scopedServer`): servidor de comando sem seleção, app ou busca vai direto; servidor de endereço vai pela ponte remota.
- ACP e Muse (`server/drivers/turn-mcp.ts`): servidor de comando vai direto, salvo com seleção, app ou perfil.
- Pi (`server/drivers/pi-mcp-servers.ts`): o intermediário é opcional do mesmo modo (não conferido em execução).
- Runtime de API (`server/drivers/chat-mcp-tools.ts`): a chamada passa pelo processo do servidor.
- `server/mcp-gate.ts` e `server/mcp-remote-proxy.ts` não consultam o servidor por chamada.

Pelo plano, a F4 para aqui e o caminho é a Q880. Não dependem dele, e podem começar: publicar app com link público e publicar modelo (`server/routes/share.ts`, `server/routes/app-hosting.ts`, `server/host/app-publisher.ts`, `server/outbound-hold.ts`) e a classificação (ação em `mcp_server`, lista no editor, classe salva).

- **F4a — publicações seguem "Enviar em seu nome".** Depende da F1. Teste vermelho: com "perguntar sempre", publicar app e publicar modelo no acesso total mostram o cartão; sem regra e sem marca, seguem como hoje. Aceite: nada sai antes do sim. Não muda: conectores, e-mail e o envio sem regra.
- **F4b — classificar ferramentas de MCP próprio.** Teste vermelho: os da F4 acima sobre classificação (rebaixar pede cartão, subir vale na hora, automação não muda). Aceite: a tela lista cada ferramenta com a classe e o agente propõe pela conversa. Não muda: servidor novo funciona sem classificar; nenhuma ferramenta nova.
- **F4c — porta e marca no MCP próprio.** Depende da Q880 e da F4b. O resultado chega marcado (`markOutside`, `server/records-block.ts`); "perguntar sempre" e conversa marcada seguram a chamada que não é leitura. Aceite em cada motor, com servidor MCP falso. Não muda: ferramentas de leitura.
- **Busca nativa na web:** o resultado é entregue pelo motor, não pelo servidor; a spec, item 2, marca o que o servidor entrega. Fica a marca na conversa (F1) onde o motor informa; sem marca no texto, como limite declarado.

### F6 — eventos

Depende de `record` e `unattended` (cumpridas). Arquivos: `server/turn-taint.ts`, `server/risk-gate.ts`, `server/mandate-gate.ts` (F7a), `server/browser/engines.ts`, `server/data/rpc.ts`, `server/decision-log.ts`. Os `gate-refused` de ligação entre agentes já são da 13-14 (`server/agent-links/turn.ts`, `server/host/agent-denials.ts`) e não se repetem aqui. Teste vermelho: `outside-content-read` e `data-egress` numa execução de rotina; `gate-refused` na importação de skill que o mandato permitiria; turno com pessoa não grava `WorkEvent`. Aceite: os três aparecem na atividade da automação, sem texto lido, endereço completo nem segredo. Não muda: o que a porta deixa ou segura.

### F7 — três fatias

- **F7a — apps, e-mail e rotas internas** (permitir ou recusar). `server/mandate-gate.ts` e as chamadas dele. Teste vermelho: rotina sem mandato lê e resume sem recusa; o que muda algo é recusado sem cartão e passa com o mandato; erro recusa; turno com pessoa e Bot API não mudam. **Entra no mesmo merge que a 14-28 F3 ponta 2**, nunca sozinha: sem a tela do mandato, automação não teria como ser autorizada.
- **F7b — nível, comandos, arquivos, navegador, computador e MCP próprio.** Depende da F7a; o MCP próprio depende da F4c. Todo turno sem pessoa roda em "perguntar" e o servidor responde os pedidos do motor; comandos, arquivos e navegador seguem a chave `native`, por consulta que não grava em `server/host/mandate.ts`. Rotas `vm-exec`, `computer/mcp` e `browser/mcp` (o que não é leitura) consultam a mesma chave. A rota de servidor MCP próprio em bot no nível "perguntar", com o mandato permitindo, segue a resposta da Q879. Teste vermelho: recusados não rodam; livres rodam no nível do bot; nenhum cartão aberto. Não muda: turno com pessoa.
- **F7c — esperar.** Depende da F7a. Antes de codar: provar que a execução de rotina fica estacionada e retoma; se não, voltar ao Chefe. A porta recusa na hora e solta uma vez a mesma chamada quando o responsável responde (`settled`, `ask` com `pendingId`). Teste vermelho: permitir, recusar e vencer; o que foi tirado depois da resposta ainda vale. Não muda: automação que escolheu recusar.

### F8 — tema da própria pessoa sem cartão (Q877, exec-c2)

Em conversa marcada, a mudança da própria aparência deixa de pedir cartão só para o fundo (`canvas`) e o arquivo (`add_theme_asset`): tem Desfazer e nada sai do servidor. Tema com `css`, novo ou salvo, segue com cartão. ADR nova que emenda a 0022. Arquivos: `server/host/held-actions.ts` (a descrição de `app_settings`), `server/themes/tool.ts`. Teste vermelho: em conversa com anexo, o fundo e o arquivo da própria pessoa aplicam e deixam o Desfazer; tema com `css` segue pedindo o sim; a ferramenta confere o arquivo antes de pedir o sim; o anexo segue marcando a conversa e a próxima ação de risco segue pedindo o sim. Não muda: a marca; as outras configurações; automação sem pessoa (o mandato continua decidindo).

### F9 — fechamento

Depende de todas. ADR, `context.md` dos três contextos, `docs/approval-levels.md`, relatório, prova em servidor isolado com e sem pessoa e a conferência na tela nos dois temas, larga e estreita (a da F3b não foi feita).

### Dependências de outras mudanças

A 14-28 F3 ponta 2 entra com a F7a. A 21-03 F6 espera a F7. A 13-14 L6 espera as portas (F3 e F7). `server/index.ts` e `src/locales`: uma fatia por vez.

### Testes que chamam rota ou ferramenta sem importar o módulo

Rodar os da fatia junto com os dos arquivos tocados. A lista envelhece: antes de entregar, repetir a busca pela rota (`/api/internal/...`) e pelo nome da ferramenta.

- F4: `server/identity/internal-routes.e2e.test.ts`, `server/identity/personal-mcp.e2e.test.ts`, `server/identity/vault-per-person.e2e.test.ts`, `server/index-9.test.ts`, `server/index-routine-server-admin.test.ts`, `server/mcp-cards.e2e.test.ts`, `server/mcp-own-servers.e2e.test.ts`, `server/mcp-restart.e2e.test.ts`, `server/mcp-share.e2e.test.ts`, `server/mcp-sign-in-card.e2e.test.ts`, `server/routine-visibility.e2e.test.ts`, `server/share.test.ts`, `server/drivers/agents-proxy.test.ts`.
- F6: `server/turn-taint.e2e.test.ts`, `server/agent-links/agent-links.e2e.test.ts`, `server/host/agent-denials.test.ts`.
- F7a, F7b e F7c: `server/mandate-gate.e2e.test.ts`, `server/app-settings.e2e.test.ts`, `server/event-channel-tool.e2e.test.ts`, `server/trust-controls.e2e.test.ts`, `server/proactive-routines.e2e.test.ts`, `server/index-routine-server-admin.test.ts`, `server/identity/automation-authorship.e2e.test.ts`, `server/identity/org.e2e.test.ts`, `server/identity/published-page-link.e2e.test.ts`, `server/identity/routine-room-author.e2e.test.ts`, `server/connected-app-tools.e2e.test.ts`, `server/email-draft-card.e2e.test.ts`, `server/company-apps.e2e.test.ts`, `server/identity/internal-routes.e2e.test.ts`; na F7b também `server/drivers/*.test.ts` dos motores tocados.
- F8: `server/themes.tool.e2e.test.ts`, `server/themes/tool.test.ts`, `server/app-settings.e2e.test.ts`, `server/app-settings/host.test.ts`.

### Perguntas respondidas

Respondidas em 2026-12-25 na recomendação de cada uma; o que já vale no código está no registro da mudança.

- **Q879 — servidor MCP próprio em bot no nível "perguntar", numa automação com mandato.** Hoje a rota (`server/routes/internal-mcp.ts`, `fullAccess`) publica cartão mesmo depois de o mandato permitir, e `server/identity/routine-room-author.e2e.test.ts` espera esse cartão. Opções: (A) o mandato permite e a ação é feita, sem cartão (spec, item 6: "permitir faz"; nenhum cartão fora de esperar); (B) manter o cartão para o dono do bot, o que deixa a automação esperando quem não está olhando; (C) recusar quando o bot está no nível "perguntar", mesmo com mandato, lendo o nível como recorte. Recomendação: A, na F7b.
- **Q880 — por onde a porta vê a chamada de um MCP próprio?** Recomendação: todo servidor próprio passa pelo intermediário (ou pela ponte remota) em todos os motores, e ele pergunta ao servidor a cada chamada por uma rota interna nova. Custo: um processo a mais por servidor de comando e uma ida local por chamada. Alternativas: usar o pedido de permissão do motor, só onde existe; ou limitar a F4c ao runtime de API e declarar o resto.
- **Q881 — importar skill em automação que escolheu esperar.** A spec diz "recusada (ou pendente)", mas não há o que deixar pendente: o mandato já permite "gravar" ou pergunta só pela classe. Recomendação: recusar sempre, gravar `gate-refused` e o responsável importa pela conversa (muda a frase da spec, então vai ao usuário). Alternativa: pendência própria de importação para o responsável.
- **Q882 — lacunas da marca sem fatia** (registro, F1 e F2): tela e computador; saída de roteiro de Skill Burger e de rotina; texto que passa por relatório de rotina ou leitura de outra conversa; erro JSON-RPC do relé. Recomendação: fatia para o texto que passa entre conversas e para a saída de roteiro; tela e erro do relé ficam como limite declarado. Alternativas: tudo limite declarado, ou tudo com fatia.

## Efeitos e segurança

Sem migração, dependência, plugin, serviço externo ou modelo real. Casos de ataque ficam fora do repositório. Git e PR conforme o `AGENTS.md`.

## Verificação e entrega

Testes focados por fatia; guardas de `src/` quando tocar a tela; `pnpm i18n:check`; prova em servidor isolado (skill `verify-dmz`) com motor falso, um caso com pessoa e um sem; conferência nos dois temas, larga e estreita. Na entrega: ADR aceita, `context.md` dos três contextos, `docs/approval-levels.md`, ledger e relatório.
