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

## Emenda de detalhe (2026-12-25)

Detalha o que a spec aprovada já diz, para o que falta poder ser executado sem nova conversa. Não decide nada novo: o que falta decidir está em “Pendente de decisão”. O estado de cada fatia está no [ledger](../../../../.superpowers/sdd/2026-12-13-12-catalogo-de-recursos/ledger.md).

### O que falta

| Fatia | Situação em 2026-12-25 | Depende |
| --- | --- | --- |
| F5 Ferramenta do agente | codada, em entrega | F4 (na `main`) |
| F7b Login com autorização em outra origem interna | decidida (Q804 = A), por fazer | F7 (na `main`) |
| F6 Canal e Automações | por fazer | F2 (na `main`), `record` (na `main`) |
| F8 Grupo | por fazer; faz parte do “pronto” (Q838) | 2026-12-13-11 |

O estado da 2026-12-13-11 não foi conferido nesta emenda; a F8 só começa com os grupos dela na `main`.

### F7b — Login de servidor MCP com autorização em outra origem interna

Q804 = A (2026-12-25): os pedidos de **login** de um servidor MCP também alcançam qualquer endereço que quem administra liberou para a finalidade `mcp`.

- **O que muda:** só os pedidos do fluxo de login (descoberta, autorização, troca de token, renovação). Cada salto é conferido contra a lista e conectado no IP conferido.
- **Arquivos:** `server/mcp-oauth.ts`, `server/safe-fetch.ts` (marca do conector), `server/host/mcp-config.ts`; a frase `serverError.addresses.mcpSignInElsewhere` passa a dizer que o endereço precisa ser liberado.
- **Testes vermelhos primeiro:** em `server/mcp-unreleased-address.test.ts`, o caso que hoje afirma a recusa passa a afirmar que o login **passa com** o segundo endereço liberado e é **recusado sem** ele; uma chamada de ferramenta ao segundo endereço continua recusada; um redirecionamento para endereço não liberado é recusado; nome que passa a resolver para outro IP é recusado.
- **Aceite:** com os dois endereços liberados em Configurações → Segurança, o login de um servidor MCP interno com autorização em outra origem interna conclui e a renovação funciona.
- **O que não muda:** as chamadas de ferramenta só alcançam a origem configurada do servidor; a lista continua do administrador; portas proibidas continuam fechadas; `http` puro em endereço interno segue fora.

### F6 — Canal e Automações

- **O que muda:** o responsável de cada automação (rotina, webhook, evento de app, canal) dos bots atingidos é avisado em Automações, no filtro “precisa de mim”, nos três casos: retirar a liberação, remover o servidor MCP e desconectar o app da empresa. O texto-base é o mesmo. O canal com recurso faltando mostra a pendência.
- **Arquivos:** `server/host/automation-log.ts` (tipo novo `resource-revoked`), um assinante novo de `resourceGrants.subscribe` em módulo próprio (`server/host/resource-revoked-news.ts`), `server/host/event-channel-readiness.ts` e `event-channel-view.ts`, `shared/event-channel-view.ts`, a tela de Automações que traduz o tipo, `src/locales`.
- **Testes vermelhos primeiro:** retirar, remover o servidor e desconectar o app geram, cada um, um evento por automação do bot atingido, com o nome do recurso e sem conteúdo (o assinante das concessões já recebe os três: o motivo vem como `set` ou `resource-removed`); bot sem automação não gera nada; bot que continua com o recurso por “todos os bots” não gera nada; o mesmo recurso retirado duas vezes não duplica a linha; canal que precisa de ferramenta de servidor não liberado aparece com pendência (conferir primeiro se `tool()` já responde `missing` pelo corte da F2; se já responder, o teste só fixa isso).
- **Aceite:** o segundo exemplo da spec (“Exemplo sem ninguém olhando”) passa de ponta a ponta em servidor isolado: retirar o recurso e ver o aviso em Automações, sem cartão e sem espera.
- **O que não muda:** quem concede; a rodada seguinte da automação continua apenas sem a ferramenta; nenhum turno é disparado para avisar; a resposta de `event_flow` só ganha o que as pendências já carregam.

### F5 — o que a entrega acrescenta ao texto da fatia

Aprovado pelo Chefe antes do código: ações `release`, `withdraw`, `release_address` e `withdraw_address`; pela conversa o endereço é só da finalidade `mcp` (`poll` e as demais ficam na tela). Quando a fatia entrar, a verificação dela é a do pull request.

### F8 — o que já está dito

A F8 **faz parte do pronto** desta mudança (Q838): liberar a um grupo inteiro é o que dá escala. Sem detalhe novo: o alvo `group:<id>`, a herança para os grupos de baixo e a proibição de o responsável conceder já estão na fatia acima. O detalhe de arquivos e testes se escreve quando a 2026-12-13-11 entregar o modelo de grupos, porque hoje o que seria citado não está fixado.

### Testes que chamam as rotas sem importar os módulos

Rodar junto em qualquer fatia daqui, além dos testes da pasta. A lista se regenera com:

```
grep -rln "api/mcp/servers\|api/internal/mcp-servers\|api/resource-grants\|api/agent-addresses\|releaseMcpServers\|grant-app" server scripts src --include=*.test.ts --include=*.test.tsx
```

Em 2026-12-25 os que sobem um servidor são: `server/resource-grants.e2e.test.ts`, `server/company-apps.e2e.test.ts`, `server/postiz.e2e.test.ts`, `server/mcp-{by-address,cards,own-servers,restart,selection,sign-in-card}.e2e.test.ts`, `server/{chat-apps-mcp,conversation-capabilities,event-channel-wake,live-approval,openai-prefix,openai-tools,request-auth,share,tool-scope}.e2e.test.ts`, `server/identity/{authorization,internal-addresses,internal-routes,data-internal-address,personal-mcp,personal-always-allow,personal-connections-use,admin-activity,vault-per-person,routine-script-own-origin,setup-import}.e2e.test.ts`, `server/browser/{saved-login,sign-in-code}.e2e.test.ts`, `server/index-{9,10}.test.ts`, `server/index-routine-server-admin.test.ts` e `scripts/testing/{room-pages-ui,bot-tools-ui,key-readback}.e2e.test.ts`. O gancho de teste que abre endereços falsos (`server/testing/loopback-fakes*.mjs`) precisa cobrir todo conector novo.

### Decidido em 2026-12-25

- **Q838:** a F8 faz parte do pronto. **Citação:** “Todas recomendações”, do usuário, em 2026-12-25 (transmitida pelo Chefe).
- **`MemberApps` e `AccessOverview`** (decisão do Chefe): fora do escopo desta mudança, sem religar e sem retirar. Pendência apontada para a 2026-12-13-11; não é remoção.
- **Geração de imagem pelo Higgsfield** (decisão do Chefe): limite aceito. É um servidor MCP da configuração do servidor, escolhido por quem administra e usado sem bot; a concessão responde “este bot pode usar?”, e aqui não há bot que receba o recurso.
- **F6** (decisão do Chefe): o aviso vale nos três casos, como na fatia acima.

Nada fica pendente de decisão neste plano.
