# Plano — Ligações entre agentes (2026-12-13-14)

Spec: [2026-12-24-ligacoes-entre-agentes](../specs/2026-12-24-ligacoes-entre-agentes.md) · ADR: [0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md). **Aguarda a aprovação do usuário** (Q778 a Q786, Q791, Q793 e Q794).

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
| L4 | `agent_link`: convidar, aceitar, limitar e desfazer conversando | L1, L2; 13-13 F1 (leitura de fora) | IDX RP LOC AG | não |
| L5 | Visualização, só leitura: ligações do meu agente, pedidos e rede no mapa | L1, L2 (pedidos: L3) | IDX RP LOC | não |
| L5b | Configuração da estrutura na web: ajuste da instalação e quem pode pedir a um bot (**PENDENTE Q794**) | L4 | IDX RP LOC | não |
| L6 | Liberar mais que o comum: apps, memória, arquivos e classes de ação | L3; 14-28 F2; 13-13 F0 e portas | IDX | não |
| L7 | Agentes de fora por bot | L1, L2; 14-28 F1 | IDX RP LOC | não |
| L8 | Automações sem pessoa: mandato, recusa e acompanhamento | L6; 14-28 F1, F2 e F3 | IDX LOC | não |
| L9 | Grupo como ponta: agentes das pessoas do grupo e concessão pelo responsável | L4, L5; 13-11 F1, F2 e F4 | IDX RP LOC AG | **sim** |
| L10 | Bots do grupo como ponta, ligação grupo→grupo e sala dos responsáveis | L9; 13-11 F5 (coordenador) | IDX RP LOC AG | **sim** |
| L11 | Provas de ponta a ponta e documentos | todas | — | sim |

A 13-11 F5 vem depois da L2. A 13-11 F9 (retirar os departamentos) depende da L10.

**Caminho mais curto até ver a rede funcionando** (antes da 13-11, sem mandato): L1 → L2 → L3 e L4; a L5 mostra o resultado na web. Entrega: o agente de uma pessoa pergunta ao de outra, ou a um bot específico, e recebe resposta com o conhecimento comum dele. L1 e L2 começam já; L3 quando a 14-28 F1 entrar; L4 também espera a 13-13 dizer se o turno leu conteúdo de fora, porque sem isso o aceite poderia ser induzido por um texto lido. L7 corre em paralelo.

**Em paralelo:** L1 → L2 → (L3, L4, L7) → (L5, L5b, L6) → (L8, L9) → L10 → L11; L5 começa com dados falsos. Na web não há ação nenhuma sobre ligação entre agentes de pessoas (decisão de 2026-12-24). A 13-11 F5 vem depois da L2. Juntar IDX, LOC e AG uma por vez. A cada entrega parcial, o e2e e os charters do que ela entrega vão junto.

### L1 — Tabela e regras
- **Arquivos:** novos `shared/agent-link.ts`, `server/agent-links/{links,policy}.ts`; tabela nova no `identity.db` por `server/identity/` (`db.ts`, novo `agent-links.ts`), na próxima versão livre do esquema (quem entrar primeiro, esta ou a 13-11 F1, fica com a v4); `shared/identity/audit-events.ts`.
- **Teste vermelho:** pontas por tipo e id (bot, pessoa, grupo, de fora); estados; quem concede; ajuste da instalação (Q779), inclusive sobre ligação entre grupos; os dois sentidos do grupo como ponta; validade; pausa e volta; não repasse.
- **Tela:** nenhuma. **Ferramenta:** nenhuma. **Sem pessoa:** a regra recusa criar, aceitar e ampliar.

### L2 — Porta única
- **Arquivos:** novo `server/agent-links/reach.ts` (`podePedir`), `server/peer-roster.ts`, `server/host/{personal-reach,room-access,refused-handoffs}.ts`, `server/default-groups.ts`.
- **Teste vermelho:** com os dados de hoje alcança exatamente o mesmo (DmzBot da pessoa e coordenação entre departamentos como ligações calculadas); com ligação ativa alcança; nenhuma outra checagem de alcance responde sim.
- **Tela:** nenhuma. **Ferramenta:** `list_bots` marca “por ligação”. **Sem pessoa:** turno de automação não usa ligação cadastrada até a L8; os caminhos calculados seguem como hoje.

### L3 — Atender o pedido
- **Arquivos:** `server/audience.ts`, `server/bot-visibility.ts`, `server/host/{acting-person,turn-actor,delegated-level,consult-thread}.ts`, novo `server/agent-links/turn.ts`.
- **Teste vermelho:** o turno atendido usa só o conhecimento comum, sem memória nem conexão de pessoa; a conversa da ligação é lida só por quem concedeu; quem pede recebe só resposta e anexos; o destino nunca passa do dono dele; o turno por ligação cadastrada recusa todo pedido de aprovação, sem cartão (como `server/read-and-draft.ts`); o caminho calculado do DmzBot segue perguntando à pessoa; recusa registrada; desfazer no meio não devolve resposta.
- **Tela:** a conversa da ligação aparece para quem concede, com o nome da outra ponta. **Ferramenta:** nenhuma. **Sem pessoa:** turno atendido nunca abre cartão.

### L4 — Ferramenta, convite e aceite
- **Arquivos:** novos `server/drivers/agents-link-tool.ts`, rota interna da ferramenta em `server/routes/agent-links.ts`; `server/drivers/agents-catalog.ts`; `server/host/team-messages.ts`.
- **Teste vermelho:** aceite só em turno da própria pessoa, conversa privada, sem conteúdo de fora; reduzir e desfazer na hora pelos dois lados; a confirmação diz o que foi liberado e que basta pedir ao agente para desfazer; não há rota de pessoa que crie, aceite ou mude ligação entre agentes de pessoas; golden do catálogo dentro do teto.
- **Tela:** nenhuma. **Ferramenta:** `agent_link`, até 900 bytes; o ajuste da instalação também por `app_settings`. **Sem pessoa:** só listar; o resto recusa.

### L5 — Visualização
- **O que existe hoje:** o mapa da equipe (`src/components/TeamMapPage.tsx`, `GET /api/team-map` em `server/index.ts`) mostra, dos bots que a pessoa vê, o agrupamento por departamento, as salas entre pares de bots e os repasses na fila ou em andamento, com o motivo. Ele também edita departamentos e manda mensagens.
- **O que falta:** quem alcança quem e por qual ligação; histórico dos pedidos; recusas; agentes de fora; o que cada ligação libera e até quando.
- **Arquivos:** `server/routes/agent-links.ts` (só leitura), `src/lib/team-map.ts`, `src/components/{TeamMapPage,TeamCanvas}.tsx`, `src/components/bot-panel/`.
- **Teste vermelho:** cada pessoa vê só as ligações e os pedidos do que é dela; quem administra vê quem alcança quem sem nenhum conteúdo de conversa; a tela e a rota não têm ação de escrita.
- **Tela:** ligações do agente e pedidos feitos e recebidos; camada de ligações no mapa; conferência em 1440 e 390 px, duas aparências. Recusas e execuções de automação entram pela L8, com o acompanhamento da 14-28. **Ferramenta:** nenhuma (`agent_link` já lista). **Sem pessoa:** não se aplica.

### L5b — Configuração da estrutura (só se a Q794 confirmar)
- **Arquivos:** `server/routes/agent-links.ts`, `src/components/{bot-panel,settings}/`.
- **Teste vermelho:** só quem tem autoridade muda; a tela não alcança ligação entre agentes de pessoas.
- **Tela:** ajuste da instalação e “quem pode pedir a este agente” em bot de grupo ou de organização. **Ferramenta:** as mesmas ações já existem na L4. **Sem pessoa:** não se aplica.

### L6 — Liberar mais que o comum
- **Arquivos:** `server/agent-links/turn.ts`, `server/host/{acting-person,delegated-level}.ts`, as portas da 13-13. **Esta fatia registra no mandato da 14-28 a fonte do que cada ligação libera**, e o turno por ligação passa a ser `unattended` com `subject.kind: "link"`; fora do liberado, `outside-link`.
- **Teste vermelho:** os dois modos (Q780); cada fonte e classe liberada vale e a não liberada é recusada; nunca além do dono do destino.
- **Tela:** nenhuma entre agentes de pessoas; para bot de grupo ou de organização, a escolha entra na tela da L5b (**PENDENTE Q794**). **Ferramenta:** ações `accept` e `limit` ganham os campos, dentro do teto. **Sem pessoa:** nunca cartão; o não liberado é recusado.

### L7 — Agentes de fora
- **Arquivos:** `server/external-runtime.ts`, `server/bot-api.ts`, `server/remote-teammates.ts`, `server/host/remote-teammate-handoff.ts`, `server/routes/remote-teammates.ts`, `src/components/RemoteTeammatesSettings.tsx`.
- **Teste vermelho:** só os bots escolhidos enxergam cada agente de fora; o que chega é dado de fora. Combinar a ordem com correções abertas nesses arquivos.
- **Tela:** escolha de bots no cadastro (estrutura, **PENDENTE Q794**). **Ferramenta:** `agent_link` lista as pontas de fora. **Sem pessoa:** recusa registrada.

### L8 — Sem pessoa
- **Arquivos:** `server/agent-links/reach.ts` (chama `askPeer`), `server/host/refused-handoffs.ts`, `server/host/event-channel-*.ts`, o mandato (`shared/mandate.ts`, `server/host/mandate.ts`) e o registro de acompanhamento (`server/host/automation-log.ts`) da 14-28.
- **Teste vermelho:** rotina, webhook, evento de app, canal e externo, cada um sem ligação e fora do mandato: recusa, registro, aviso uma vez; com os dois, a execução continua com o resultado; o mandato da origem limita os dois modos; automação não cria, aceita nem amplia ligação.
- **Tela:** linha e recusas na tela de Automações; campo “pode pedir a” (`mayAsk`) no mandato, na tela e na ferramenta da 14-28 F3. **Ferramenta:** nenhuma nova. **Sem pessoa:** é o caso desta fatia.

### L9 — Grupo como ponta (pessoas)
- **Arquivos:** `server/agent-links/{policy,reach}.ts`, telas da L5 e do grupo, `server/drivers/agents-link-tool.ts`.
- **Teste vermelho:** responsável concede para os bots do ramo; “os agentes das pessoas do grupo” como ponta, com quem entra e sai do grupo valendo na hora.
- **Tela:** o grupo como ponta na visualização e, se a Q794 confirmar, na configuração. **Ferramenta:** `agent_link` aceita grupo. **Sem pessoa:** como na L8.

### L10 — Grupo com grupo
- **Arquivos:** `server/agent-links/{policy,reach}.ts`, a sala dos responsáveis em `server/default-groups.ts`, `server/routes/agent-links.ts`, `server/drivers/agents-link-tool.ts`, telas da L5 e do grupo.
- **Teste vermelho:** “os bots do grupo” como ponta, só o coordenador (padrão) e todos (**PENDENTE Q791**); sem coordenador, inativa; grupo→grupo criável por tela e por agente, sala lida só pelos responsáveis; passa com o padrão entre grupos em “nunca” (**PENDENTE Q699**) e para com o ajuste da Q779 em “ninguém”.
- **Tela:** ligações no painel do grupo (criar e mudar pela web só se a Q794 confirmar). **Ferramenta:** `agent_link` cria grupo→grupo, dentro do teto de bytes. **Sem pessoa:** como na L8.

### L11 — Provas e documentos
- **Arquivos:** novo `server/agent-links/agent-links.e2e.test.ts`; `context.md` dos quatro contextos; ADR 0023 aceita; `DESIGN.md`.
- **Teste vermelho:** as três histórias da spec e suas recusas. **Sem pessoa:** história (c).

## Contrato com a ADR 0021 (da 14-28)

- `mayAsk` no mandato, vazio por padrão, vale só para o que se alcança por ligação cadastrada; a porta `podePedir` pergunta por `askPeer(turn, {kind: bot | group | external, id})` (L8).
- Turno que atende ligação cadastrada é sem pessoa (`unattended`, `subject.kind: "link"`), decidido pelo que a ligação libera, lido de uma fonte que a **L6** registra. Antes dela, a L3 recusa todo pedido de aprovação por conta própria.
- Recusa fora do liberado: `outside-link`. O mandato da origem limita os dois modos.
- Aceitar ou ampliar ligação é pela conversa, sem cartão (exceção ao lado da Q775); automação nunca cria, aceita nem amplia.

## Efeitos e segurança

Tabela nova no `identity.db` (aditiva). Sem conversão de dados, dependência nova, serviço real ou provider real. Só servidor e web.

## Verificação e entrega

Testes focados por fatia, `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check` nas fatias com texto e `verify-dmz` com motor falso, conforme o fluxo provisório do `AGENTS.md`. Ledger e relatório em `.superpowers/sdd/2026-12-13-14-ligacoes-entre-agentes/`.
