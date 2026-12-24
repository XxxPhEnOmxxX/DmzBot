# Plano — Catálogo de recursos da empresa (2026-12-13-12)

Estado: **aprovado** em 2026-12-24 (usuário, 2026-12-24: “Aprovo as cinco”, em resposta aos PRs #343 a #347 (transmitida pelo Chefe)), com a [spec](../specs/2026-12-24-catalogo-de-recursos.md). Arquitetura: [ADR 0025](../../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md). Stack do projeto; `server/index.ts` não cresce (troca de linhas); regra nova em módulo próprio; sem dependência nova, sem migração de dados antigos, sem serviço real.

## Ordem e paralelo

1. **F0**, **F1** e **F7** podem começar juntas.
2. Depois da F1: **F2**, **F3** e **F4** em paralelo, revezando `server/index.ts`.
3. Depois: **F5** (após a F4) e **F6** (após a F2).
4. **F8** só depois da 2026-12-13-11.

Marcas: **I** `server/index.ts`; **R** `server/identity/route-permissions.ts`; **L** `src/locales`. Cada marca é de uma fatia por vez.

| Fatia | I | R | L | Depende |
| --- | --- | --- | --- | --- |
| F0 Desconto | | | | nada |
| F1 Concessões | | | | nada |
| F2 Corte no MCP | I | | | F1 |
| F3 Corte nos apps | I | | | F1 |
| F4 Rotas e telas | I | R | L | F1 |
| F5 Ferramenta do agente | | | L | F4 |
| F6 Canal e Automações | | | L | F2; 2026-12-14-28 (`record`) |
| F7 Endereço interno | | | L | nada |
| F8 Grupo | | R | L | 2026-12-13-11 |

Dependências de fora:

- **2026-12-13-11 (grupos):** só a F8. O esquema do `identity.db` usa o próximo número livre no momento da F1 (a 13-14 e a 13-11 reservam os seguintes ao atual, v3).
- **2026-12-13-13 (conteúdo de fora):** liberar recurso é “Dar acesso”; a classificação e a porta são dela. F5 divide `server/drivers/agents-catalog.ts` com a F4 dela.
- **2026-12-14-28 (mandato):** F5 consulta `unattended` e `ask`; F6 usa `record`. Sem eles, sem pessoa a ação é recusada. F5 divide o catálogo com a F3 dela. A rota dos conectores de rede é fechada pela F7 dela, não aqui.
- **2026-12-23-06 (dados):** divide com a F7 a lista, a rota e a tela de endereços internos. Ela cria a finalidade `data` (com as portas de banco e os esquemas de banco); a F7 cria `mcp` e `poll`. Quem entregar primeiro cria o comum: a regra de porta por finalidade em `server/internal-addresses.ts` e a tela montada a partir da lista de finalidades. A F7 não roda em paralelo com as fatias L1 e L4 dela. Cada uma acrescenta a sua finalidade na emenda da ADR 0012, itens 5.5 e 5.6.
- **2026-12-13-14 (ligações):** nenhuma. A ligação não concede recurso; o filtro daqui vale no bot de destino.

Cada tarefa: teste que falha antes, implementação mínima, testes do que foi tocado, `pnpm typecheck` e `pnpm lint`. Commits `feat(provedores-e-ferramentas): … (2026-12-13-12)`.

## Tarefas

### F0 — Desconto de `webhooks.create` (Q278)

- Arquivos: `shared/identity/permissions.ts`, testes em `server/identity/`, o que em `src/` lê `effectivePermissions`, `docs/contexts/identidade-e-acesso/context.md`.
- Teste vermelho: perfil com `webhooks.create` e sem `bots.manage` cria gatilho; o Membro semeado não cria; `trigger-requests` respeita o perfil de quem pede.
- Tela: a que já mostra gatilhos passa a aparecer para quem tem a permissão. Ferramenta: `trigger`, já existe. Sem pessoa: a automação continua parando se o autor perde a permissão.

### F1 — Concessões: dado e regra

- Arquivos: `server/identity/db.ts` (tabela aditiva), `server/identity/resource-grants.ts` e `shared/resource-grants.ts` (novos), `shared/identity/audit-events.ts`.
- Produz: `granted(botId, recurso) → boolean`, `grant`, `revoke`, `forgetResource`, `forgetBot`, assinante de mudança; recurso é `mcp:<nome>` ou `app:<slug>`; alvo é “todos” ou `bot:<id>`.
- Teste vermelho: sem linha é não; “todos” alcança bot criado depois; remover recurso ou bot apaga; erro de leitura é não; Auditoria na cadeia.
- Sem pessoa: igual. Configura: pela F4 e F5.

### F2 — Corte no MCP [I]

- Arquivos: `server/config.ts`, `server/host/mcp-servers-host.ts`, `server/routes/mcp-servers.ts`, `server/routes/internal-mcp.ts`, `server/host/event-channel-mcp.ts`, `server/bot-box/broker-mcp.ts`, `server/config-reload.ts`, `server/index.ts`.
- Antes: listar todos os chamadores que montam MCP e pôr a lista no teste.
- Teste vermelho: não liberado não aparece no turno, nas telas de app, nas skills, na sondagem nem no prompt; MCP preso a um bot vale só nele; retirar revoga o broker e reinicia o motor adiantado; pacote exportado e bot criado por bot não levam concessão.
- Sem pessoa: a ferramenta não é montada; nada pergunta.

### F3 — Corte nos apps conectados [I]

- Arquivos: `server/connector-app-tools.ts`, `server/connector-gate.ts`, `server/composio.ts`, `server/connector-proxy.ts`, `server/host/connector-cards.ts`, `server/index.ts`.
- Teste vermelho: app da empresa não liberado não vira ferramenta, o relé e o portão de páginas recusam, e o cartão de conexão não o oferece; app da pessoa continua como hoje.
- Sem pessoa: igual à F2. A conta Composio é falsa nos testes.

### F4 — Rotas e telas “Quem pode usar” [I][R][L]

- Arquivos: `server/routes/resource-grants.ts` (novo), `route-permissions.ts` (ler e escrever com `connectors.manage`; o bot devolve só o liberado dele), `src/components/McpServerEditor.tsx`, `McpServersPanel.tsx`, `PostizCard.tsx`, `AppsSection.tsx`, a seção de acesso do bot, `src/locales`. Conferir `MemberApps` e a visão de acesso, que a 2026-12-21-07 deixou para esta mudança: religar ou liberar para retirada.
- Teste vermelho: quem não tem `connectors.manage` recebe 403; a conexão nova pergunta e “ninguém ainda” é o padrão; o dono vê “peça ao administrador” e não liga; 1440 e 390 px, dois temas.
- Sem pessoa: não se aplica (é tela). Ferramenta: F5.

### F5 — Ferramenta do agente [L]

- Arquivos: `server/drivers/agents-catalog.ts` e goldens, `agents-call.ts`, `server/host/internal-body-needs.ts`, `server/identity/internal-route-permissions.ts`, `server/routes/internal-mcp.ts`, o cartão de confirmação, `src/locales`.
- Teste vermelho: liberar abre cartão e só grava depois do sim; retirar vale na hora; quem não tem `connectors.manage` é recusado; automação sem “Dar acesso” é recusada e registrada; golden até **+500 bytes**.
- Tela: a da F4. Sem pessoa: pelo mandato.

### F6 — Canal e Automações [L]

- Arquivos: `server/host/event-channel-readiness.ts`, `server/host/event-channel-view.ts`, `shared/event-channel-view.ts`, o assinante de retirada que chama `record` (`server/host/automation-log.ts`, tipo novo `resource-revoked`), `src/locales`.
- Teste vermelho: canal com recurso faltando mostra a pendência; retirar gera um evento por automação do bot atingido, sem conteúdo.
- Ferramenta: a resposta de `event_flow` já leva as pendências. Sem pessoa: é o objetivo dela.

### F7 — Endereço interno para MCP e sondagem [L]

- Arquivos: `server/internal-addresses.ts`, `server/safe-fetch.ts`, `server/event-channels/poll-run.ts`, `server/mcp-remote-proxy.ts`, `server/routes/internal-addresses.ts`, `server/host/internal-addresses.ts`, `src/components/settings/InternalAddresses.tsx`, a ação em `mcp_server`, `src/locales`. A rota já exige `agents.network`.
- Teste vermelho: endereço privado não liberado segue fechado; o liberado abre só aquele host e porta, só para o uso dado; portas proibidas continuam fechadas; nome que passa a resolver para outro endereço é recusado; automação não libera.
- A ação do agente entra depois da F5, por dividir o catálogo.
- Sem pessoa: a conexão usa o já liberado; nunca libera.

### F8 — Liberar para um grupo (segunda fase) [R][L]

- Arquivos: `server/identity/resource-grants.ts`, `shared/resource-grants.ts`, `server/identity/org.ts`, a tela do grupo, `mcp_server`.
- Teste vermelho: alvo `group:<id>` vale para os bots do grupo e dos de baixo; mover o bot muda o que ele recebe; responsável não concede.

## Efeitos e segurança

Sem dependência, plugin, serviço externo ou modelo real. Casos de ataque ficam fora do repositório. Git e PR conforme o `AGENTS.md`.

## Verificação e entrega

Testes focados por fatia; guardas de `src/` quando tocar a tela; `pnpm i18n:check`; prova em servidor isolado (skill `verify-dmz`) com motor falso, um caso com pessoa e um sem; conferência nos dois temas, larga e estreita. Na entrega: ADR aceita, `context.md` dos contextos tocados, ledger e relatório. Gate completo só com permissão do usuário.
