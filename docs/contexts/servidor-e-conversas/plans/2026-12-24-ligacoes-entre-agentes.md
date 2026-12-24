# Plano — Ligações entre agentes (2026-12-13-14)

Spec: [2026-12-24-ligacoes-entre-agentes](../specs/2026-12-24-ligacoes-entre-agentes.md) · ADR: [0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md). **Aguarda a aprovação do usuário** (Q778 a Q786).

**Arquitetura:** um objeto (ligação, numa tabela genérica com tipo e id nas duas pontas) e uma porta única de alcance, `podePedir`, as duas desta mudança. A porta nasce da regra de hoje (mesmos leitores) com os caminhos à parte virados ligações; a 2026-12-13-11 (F5) depois só soma a regra de grupo dentro dela. **Stack:** a do projeto. **Restrições:** `server/index.ts` não cresce; TDD; sem limite de gasto.

Marcas: **IDX** `server/index.ts`; **RP** `server/identity/route-permissions.ts`; **LOC** `src/locales/*`; **AG** catálogo de ferramentas (`server/drivers/agents-*`, goldens). Arquivos novos são propostos.

## Ferramenta e custo

`agent_link`, carregada sob demanda no Claude (só o nome vai no início, ~24 bytes); definição de **no máximo 900 bytes** quando carregada, que os outros motores pagam sempre. Só o DmzBot de cada pessoa e o de quem gerencia bots a recebem. `list_bots` marca no resultado, sem byte no catálogo.

## Fatias

| Fatia | Em uma linha | Depende | Marcas | Precisa da 13-11? |
| --- | --- | --- | --- | --- |
| L0 | Grilling, ADR 0023, spec e este plano | — | — | não |
| L1 | Tabela de ligações, estados e regras de quem concede | aprovação | LOC | não |
| L2 | Porta única `podePedir`, sem mudar o que se alcança hoje | L1 | IDX | não |
| L3 | Atender um pedido por ligação com o conhecimento comum do bot | L2; 14-28 F1 | IDX | não |
| L4 | `agent_link`: convidar, aceitar, limitar e desfazer conversando | L1, L2; marca de conteúdo de fora da 13-13 | IDX RP LOC AG | não |
| L5 | Telas: quem pode pedir a este agente, minhas ligações, ajuste do admin | contrato da L4 | LOC | não |
| L6 | Liberar mais que o comum: apps, memória, arquivos e classes de ação | L3; portas da 13-13 | IDX | não |
| L7 | Agentes de fora por bot | L1, L2; 14-28 F1 | IDX RP LOC | não |
| L8 | Automações sem pessoa: mandato, recusa e acompanhamento | L6; 14-28 F1 e F2 | IDX LOC | não |
| L9 | Grupo como ponta: concessão pelo responsável, grupo→grupo e sala dos responsáveis | L4; 13-11 F1, F2 e F4 | IDX RP LOC AG | **sim** |
| L10 | Provas de ponta a ponta e documentos | todas | — | sim |

**Caminho mais curto até ver a rede funcionando** (antes da 13-11, sem mandato): L1 → L2 → L3 e L4 → L5. Entrega: o agente de uma pessoa pergunta ao de outra, ou a um bot específico, e recebe resposta com o conhecimento comum dele. L1 e L2 começam já; L3 quando a 14-28 F1 entrar; L4 também espera a 13-13 dizer se o turno leu conteúdo de fora, porque sem isso o aceite poderia ser induzido por um texto lido. L7 corre em paralelo.

**Em paralelo:** L1 → L2 → (L3, L4, L7) → (L5, L6) → (L8, L9) → L10; L5 começa com dados falsos. A 13-11 F5 vem depois da L2. Juntar IDX, LOC e AG uma por vez. A cada entrega parcial, o e2e e os charters do que ela entrega vão junto.

### L1 — Tabela e regras
- **Arquivos:** novos `shared/agent-link.ts`, `server/agent-links/{links,policy}.ts`; tabela nova no `identity.db` por `server/identity/` (`db.ts`, novo `agent-links.ts`), na próxima versão livre do esquema (quem entrar primeiro, esta ou a 13-11 F1, fica com a v4); `shared/identity/audit-events.ts`.
- **Teste vermelho:** pontas por tipo e id (bot, pessoa, grupo, de fora); estados; quem concede; ajuste da instalação (Q779), inclusive sobre ligação entre grupos; validade; pausa e volta; não repasse.
- **Tela:** nenhuma. **Ferramenta:** nenhuma. **Sem pessoa:** a regra recusa criar, aceitar e ampliar.

### L2 — Porta única
- **Arquivos:** novo `server/agent-links/reach.ts` (`podePedir`), `server/peer-roster.ts`, `server/host/{personal-reach,room-access,refused-handoffs}.ts`, `server/default-groups.ts`.
- **Teste vermelho:** com os dados de hoje alcança exatamente o mesmo (DmzBot da pessoa e coordenação entre departamentos como ligações calculadas); com ligação ativa alcança; nenhuma outra checagem de alcance responde sim.
- **Tela:** nenhuma. **Ferramenta:** `list_bots` marca “por ligação”. **Sem pessoa:** mesma porta; recusa devolvida ao modelo.

### L3 — Atender o pedido
- **Arquivos:** `server/audience.ts`, `server/bot-visibility.ts`, `server/host/{acting-person,turn-actor,delegated-level,consult-thread}.ts`, novo `server/agent-links/turn.ts`.
- **Teste vermelho:** o turno atendido usa só o conhecimento comum, sem memória nem conexão de pessoa; a conversa da ligação é lida só por quem concedeu; quem pede recebe só resposta e anexos; o destino nunca passa do dono dele; recusa registrada; desfazer no meio não devolve resposta.
- **Tela:** a conversa da ligação aparece para quem concede, com o nome da outra ponta. **Ferramenta:** nenhuma. **Sem pessoa:** turno atendido nunca abre cartão.

### L4 — Ferramenta, convite e aceite
- **Arquivos:** novos `server/drivers/agents-link-tool.ts`, `server/routes/agent-links.ts`; `server/drivers/agents-catalog.ts`; `server/host/team-messages.ts`.
- **Teste vermelho:** aceite só em turno da própria pessoa, conversa privada, sem conteúdo de fora; reduzir e desfazer na hora pelos dois lados; golden do catálogo dentro do teto.
- **Tela:** nenhuma (L5). **Ferramenta:** `agent_link`, até 900 bytes. **Sem pessoa:** só listar; o resto recusa.

### L5 — Telas
- **Arquivos:** `src/components/bot-panel/`, `src/components/settings/`.
- **Teste vermelho:** testes DOM de criar, aceitar, limitar e desfazer; o que a pessoa não pode não aparece.
- **Tela:** “Quem pode pedir a este agente”, “Ligações do meu agente”, ajuste do admin; conferência em 1440 e 390 px, duas aparências. **Ferramenta:** nenhuma. **Sem pessoa:** não se aplica.

### L6 — Liberar mais que o comum
- **Arquivos:** `server/agent-links/turn.ts`, `server/host/{acting-person,delegated-level}.ts`, as portas da 13-13.
- **Teste vermelho:** os dois modos (Q780); cada fonte e classe liberada vale e a não liberada é recusada; nunca além do dono do destino.
- **Tela:** escolha do que liberar, sobre a L5. **Ferramenta:** ações `accept` e `limit` ganham os campos, dentro do teto. **Sem pessoa:** nunca cartão; o não liberado é recusado.

### L7 — Agentes de fora
- **Arquivos:** `server/external-runtime.ts`, `server/bot-api.ts`, `server/remote-teammates.ts`, `server/host/remote-teammate-handoff.ts`, `server/routes/remote-teammates.ts`, `src/components/RemoteTeammatesSettings.tsx`.
- **Teste vermelho:** só os bots escolhidos enxergam cada agente de fora; o que chega é dado de fora. Combinar a ordem com correções abertas nesses arquivos.
- **Tela:** escolha de bots no cadastro. **Ferramenta:** `agent_link` lista as pontas de fora. **Sem pessoa:** recusa registrada.

### L8 — Sem pessoa
- **Arquivos:** `server/host/refused-handoffs.ts`, `server/host/event-channel-*.ts`, o mandato (`shared/mandate.ts`, `server/host/mandate.ts`) e o registro de acompanhamento (`server/host/automation-log.ts`) da 14-28.
- **Teste vermelho:** rotina, webhook, evento de app, canal e externo, cada um sem ligação e fora do mandato: recusa, registro, aviso uma vez; com os dois, a execução continua com o resultado.
- **Tela:** linha e recusas na tela de Automações; campo “pode pedir a” no mandato. **Ferramenta:** o campo entra onde a 14-28 configura o mandato. **Sem pessoa:** é o caso desta fatia.

### L9 — Grupos
- **Arquivos:** `server/agent-links/{policy,reach}.ts`, a sala dos responsáveis em `server/default-groups.ts`, as telas da L5 e do grupo.
- **Teste vermelho:** responsável do grupo concede para os bots do ramo; “os agentes das pessoas de um grupo” como ponta; grupo→grupo nos dois sentidos com sala lida só pelos responsáveis; sem coordenador, inativa; ligação explícita passa com o padrão entre grupos em “nunca” (**PENDENTE Q699**) e para com o ajuste da Q779 em “ninguém”.
- **Tela:** ligações no painel do grupo. **Ferramenta:** `agent_link` aceita grupo como ponta. **Sem pessoa:** como na L8.

### L10 — Provas e documentos
- **Arquivos:** novo `server/agent-links/agent-links.e2e.test.ts`; `context.md` dos quatro contextos; ADR 0023 aceita; `DESIGN.md`.
- **Teste vermelho:** as três histórias da spec e suas recusas. **Sem pessoa:** história (c).

## O que esta mudança pede à ADR 0021

1. **Campo do mandato** “pode pedir a”: lista de pontas (bot, grupo, agente de fora). Vale só para o que se alcança por ligação; colegas alcançados pela regra base seguem como hoje. “Só ler e responder” nasce sem ninguém.
2. **Pedido por ligação não é pedido de pessoa presente** para quem atende (item 1.3 da 0021): nunca cartão.
3. **“Nunca amplia”** (item 7.3) deve dizer: nunca além do dono do destino. No modo “liberado na ligação”, o destino pode fazer o que quem pede não poderia sozinho.
4. **Cadeia** (item 7.1): origem automação limita as classes ao mandato dela também no destino.
5. **Dar acesso** cobre criar, aceitar e ampliar ligação. O aceite de ligação é pela conversa, sem cartão (decisão de 2026-12-13), diferente da confirmação da Q775.
6. **Acompanhamento:** `subject.kind` ganha `link`, para recusas e pausas de uma ligação.

## Efeitos e segurança

Tabela nova no `identity.db` (aditiva). Sem conversão de dados, dependência nova, serviço real ou provider real. Só servidor e web.

## Verificação e entrega

Testes focados por fatia, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check` nas fatias com texto e `verify-dmz` com motor falso, conforme o fluxo provisório do `AGENTS.md`. Ledger e relatório em `.superpowers/sdd/2026-12-13-14-ligacoes-entre-agentes/`.
