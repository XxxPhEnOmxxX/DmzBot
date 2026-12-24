# Plano — Ligações entre agentes (2026-12-13-14)

Spec: [2026-12-24-ligacoes-entre-agentes](../specs/2026-12-24-ligacoes-entre-agentes.md) · ADR: [0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md). **Aguarda a aprovação do usuário** (Q778 a Q786).

**Arquitetura:** um objeto (ligação), uma função de alcance (a da 2026-12-13-11, F5, que ganha uma fonte), autoridade e leitura por ligação. **Stack:** a do projeto. **Restrições:** `server/index.ts` não cresce; TDD; sem limite de gasto.

Marcas: **IDX** `server/index.ts`; **RP** `server/identity/route-permissions.ts`; **LOC** `src/locales/*`; **AG** catálogo de ferramentas (`server/drivers/agents-*`, goldens). Arquivos novos são propostos.

## Ferramenta e custo

`agent_link`, carregada sob demanda no Claude (só o nome vai no início, ~24 bytes); definição de **no máximo 900 bytes** quando carregada, que os outros motores pagam sempre. Só o DmzBot de cada pessoa e o de quem gerencia bots a recebem. `list_bots` marca no resultado, sem byte no catálogo.

## Tarefas

| Fatia | Depende | Marcas |
| --- | --- | --- |
| L1 ligação e regras | 13-11 F1 | LOC |
| L2 alcance | L1; 13-11 F5 | IDX |
| L3 autoridade e leitura | L2; 14-28 F1; 13-13 (portas) | IDX |
| L4 ferramenta, convite e aceite | L1, L2; 13-11 F2 | IDX RP LOC AG |
| L5 telas | contrato da L4 | LOC |
| L6 sem pessoa | L3; 14-28 F1 e F2 | IDX LOC |
| L7 agentes de fora | L1, L2 | IDX RP LOC |
| L8 provas e documentos | todas | — |

**Em paralelo:** L1 → L2 → (L3, L4) → (L6, L7) → L8; L5 começa com dados falsos. Juntar IDX, LOC e AG uma por vez.

### L1 — Ligação e regras
- **Arquivos:** novos `shared/agent-link.ts`, `server/agent-links/{links,policy}.ts`; `shared/identity/audit-events.ts`; a tabela de ligações de `server/identity/` criada pela 13-11 F1.
- **Teste vermelho:** estados; quem concede por tipo de ponta; ajuste da instalação; validade; pausa e volta; não repasse.
- **Tela:** nenhuma. **Ferramenta:** nenhuma. **Sem pessoa:** a regra recusa criar, aceitar e ampliar.

### L2 — Alcance
- **Arquivos:** a função única da 13-11 F5, `server/peer-roster.ts`, `server/host/{personal-reach,room-access,refused-handoffs}.ts`.
- **Teste vermelho:** com ligação ativa alcança, sem ela recusa como hoje; nenhuma outra checagem de alcance responde sim; o caminho do DmzBot da pessoa continua igual.
- **Tela:** nenhuma. **Ferramenta:** `list_bots` marca “por ligação”. **Sem pessoa:** mesma função; recusa devolvida ao modelo.

### L3 — Autoridade e leitura
- **Arquivos:** `server/audience.ts`, `server/bot-visibility.ts`, `server/host/{acting-person,turn-actor,delegated-level,consult-thread}.ts`, novo `server/agent-links/turn.ts`.
- **Teste vermelho:** os dois modos (Q780); o destino nunca passa do dono dele; origem automação não passa do mandato; conversa da ligação lida só por quem concedeu; quem pede recebe só resposta e anexos; desfazer no meio não devolve resposta.
- **Tela:** a conversa da ligação aparece para quem concede, com o nome da outra ponta. **Ferramenta:** nenhuma. **Sem pessoa:** turno atendido nunca abre cartão.

### L4 — Ferramenta, convite e aceite
- **Arquivos:** novos `server/drivers/agents-link-tool.ts`, `server/routes/agent-links.ts`; `server/drivers/agents-catalog.ts`; `server/host/team-messages.ts`.
- **Teste vermelho:** aceite só em turno da própria pessoa, conversa privada, sem conteúdo de fora; reduzir e desfazer na hora pelos dois lados; golden do catálogo dentro do teto.
- **Tela:** nenhuma (L5). **Ferramenta:** `agent_link`, até 900 bytes. **Sem pessoa:** só listar; o resto recusa.

### L5 — Telas
- **Arquivos:** `src/components/bot-panel/`, `src/components/settings/`.
- **Teste vermelho:** testes DOM de criar, aceitar, limitar e desfazer; o que a pessoa não pode não aparece.
- **Tela:** “Quem pode pedir a este agente”, “Ligações do meu agente”, ajuste do admin. **Ferramenta:** nenhuma. **Sem pessoa:** não se aplica.

### L6 — Sem pessoa
- **Arquivos:** `server/host/refused-handoffs.ts`, `server/host/event-channel-*.ts`, o mandato (`shared/mandate.ts`, `server/host/mandate.ts`) e o registro de acompanhamento (`server/host/automation-log.ts`) da 14-28.
- **Teste vermelho:** rotina, webhook, evento de app, canal e externo, cada um sem ligação e fora do mandato: recusa, registro, aviso uma vez; com os dois, a execução continua com o resultado.
- **Tela:** linha e recusas na tela de Automações; campo “pode pedir a” no mandato. **Ferramenta:** o campo entra onde a 14-28 configura o mandato. **Sem pessoa:** é o caso desta fatia.

### L7 — Agentes de fora
- **Arquivos:** `server/external-runtime.ts`, `server/bot-api.ts`, `server/remote-teammates.ts`, `server/host/remote-teammate-handoff.ts`, `server/routes/remote-teammates.ts`, `src/components/RemoteTeammatesSettings.tsx`.
- **Teste vermelho:** só os bots escolhidos enxergam cada agente de fora; o que chega é dado de fora.
- **Tela:** escolha de bots no cadastro. **Ferramenta:** `agent_link` lista as pontas de fora. **Sem pessoa:** igual à L6.

### L8 — Provas e documentos
- **Arquivos:** novo `server/agent-links/agent-links.e2e.test.ts`; `context.md` dos quatro contextos; ADR 0023 aceita; `DESIGN.md`.
- **Teste vermelho:** as três histórias da spec e suas recusas. **Tela:** conferência em 1440 e 390 px, duas aparências. **Sem pessoa:** história (c).

## O que esta mudança pede à ADR 0021

1. **Campo do mandato** “pode pedir a”: lista de pontas (bot, grupo, agente de fora). Vale só para o que se alcança por ligação; colegas alcançados pela regra base seguem como hoje. “Só ler e responder” nasce sem ninguém.
2. **Pedido por ligação não é pedido de pessoa presente** para quem atende (item 1.3 da 0021): nunca cartão.
3. **“Nunca amplia”** (item 7.3) deve dizer: nunca além do dono do destino. No modo “liberado na ligação”, o destino pode fazer o que quem pede não poderia sozinho.
4. **Cadeia** (item 7.1): origem automação limita as classes ao mandato dela também no destino.
5. **Dar acesso** cobre criar, aceitar e ampliar ligação. O aceite de ligação é pela conversa, sem cartão (decisão de 2026-12-13), diferente da confirmação da Q775.
6. **Acompanhamento:** `subject.kind` ganha `link`, para recusas e pausas de uma ligação.

## Efeitos e segurança

Sem migração, dependência nova, serviço real ou provider real. Só servidor e web.

## Verificação e entrega

Testes focados por fatia, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check` nas fatias com texto e `verify-dmz` com motor falso, conforme o fluxo provisório do `AGENTS.md`. Ledger e relatório em `.superpowers/sdd/2026-12-13-14-ligacoes-entre-agentes/`.
