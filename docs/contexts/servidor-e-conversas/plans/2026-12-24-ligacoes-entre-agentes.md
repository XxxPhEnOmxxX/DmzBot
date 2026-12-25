# Plano — Ligações entre agentes (2026-12-13-14)

Spec: [2026-12-24-ligacoes-entre-agentes](../specs/2026-12-24-ligacoes-entre-agentes.md) · ADR: [0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md). **Aprovado pelo usuário em 2026-12-24** (“Prossiga com as recomendações”), com as Q778 a Q786 e Q791 a Q794. O que falta está detalhado na [emenda de 2026-12-25](#emenda-de-2026-12-25--o-que-falta), que prevalece sobre o texto das fatias acima dela onde for mais precisa.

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
| L5b | Configuração da estrutura na web: ajuste da instalação e quem pode pedir a um bot | L4 | IDX RP LOC | não |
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
- **Arquivos:** novos `shared/agent-link.ts`, `server/agent-links/{links,policy}.ts`; tabela nova no `identity.db` por `server/identity/` (`db.ts`, novo `agent-links.ts`), na **v4** do esquema (a L1 entra primeiro; a 13-11 F1 fica com a v5); `shared/identity/audit-events.ts`.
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

### L5b — Configuração da estrutura
- **Arquivos:** `server/routes/agent-links.ts`, `src/components/{bot-panel,settings}/`.
- **Teste vermelho:** só quem tem autoridade muda; a tela não alcança ligação entre agentes de pessoas.
- **Tela:** ajuste da instalação e “quem pode pedir a este agente” em bot de grupo ou de organização. **Ferramenta:** as mesmas ações já existem na L4. **Sem pessoa:** não se aplica.

### L6 — Liberar mais que o comum
- **Arquivos:** `server/agent-links/turn.ts`, `server/host/{acting-person,delegated-level}.ts`, as portas da 13-13. **Esta fatia registra no mandato da 14-28 a fonte do que cada ligação libera**, e o turno por ligação passa a ser `unattended` com `subject.kind: "link"`; fora do liberado, `outside-link`.
- **Teste vermelho:** os dois modos (Q780); cada fonte e classe liberada vale e a não liberada é recusada; nunca além do dono do destino.
- **Tela:** nenhuma entre agentes de pessoas; para bot de grupo ou de organização, a escolha entra na tela da L5b. **Ferramenta:** ações `accept` e `limit` ganham os campos, dentro do teto. **Sem pessoa:** nunca cartão; o não liberado é recusado.

### L7 — Agentes de fora
- **Arquivos:** `server/external-runtime.ts`, `server/bot-api.ts`, `server/remote-teammates.ts`, `server/host/remote-teammate-handoff.ts`, `server/routes/remote-teammates.ts`, `src/components/RemoteTeammatesSettings.tsx`.
- **Teste vermelho:** só os bots escolhidos enxergam cada agente de fora; o que chega é dado de fora. Até esta fatia, os agentes de outro servidor seguem como hoje (Q792). Combinar a ordem com correções abertas nesses arquivos.
- **Tela:** escolha de bots no cadastro (estrutura). **Ferramenta:** `agent_link` lista as pontas de fora. **Sem pessoa:** recusa registrada.

### L8 — Sem pessoa
- **Arquivos:** `server/agent-links/reach.ts` (chama `askPeer`), `server/host/refused-handoffs.ts`, `server/host/event-channel-*.ts`, o mandato (`shared/mandate.ts`, `server/host/mandate.ts`) e o registro de acompanhamento (`server/host/automation-log.ts`) da 14-28.
- **Teste vermelho:** rotina, webhook, evento de app, canal e externo, cada um sem ligação e fora do mandato: recusa, registro, aviso uma vez; com os dois, a execução continua com o resultado; o mandato da origem limita os dois modos; automação não cria, aceita nem amplia ligação.
- **Tela:** linha e recusas na tela de Automações; campo “pode pedir a” (`mayAsk`) no mandato, na tela e na ferramenta da 14-28 F3. **Ferramenta:** nenhuma nova. **Sem pessoa:** é o caso desta fatia.

### L9 — Grupo como ponta (pessoas)
- **Arquivos:** `server/agent-links/{policy,reach}.ts`, telas da L5 e do grupo, `server/drivers/agents-link-tool.ts`.
- **Teste vermelho:** responsável concede para os bots do ramo; “os agentes das pessoas do grupo” como ponta, com quem entra e sai do grupo valendo na hora.
- **Tela:** o grupo como ponta na visualização e na configuração. **Ferramenta:** `agent_link` aceita grupo. **Sem pessoa:** como na L8.

### L10 — Grupo com grupo
- **Arquivos:** `server/agent-links/{policy,reach}.ts`, a sala dos responsáveis em `server/default-groups.ts`, `server/routes/agent-links.ts`, `server/drivers/agents-link-tool.ts`, telas da L5 e do grupo.
- **Teste vermelho:** “os bots do grupo” como ponta, só o coordenador (padrão) e todos (Q791); sem coordenador, inativa; grupo→grupo criável por tela e por agente, sala lida só pelos responsáveis; passa com o padrão entre grupos em “nunca” (Q699) e para com o ajuste da Q779 em “ninguém”.
- **Tela:** ligações no painel do grupo (criar e mudar também pela web). **Ferramenta:** `agent_link` cria grupo→grupo, dentro do teto de bytes. **Sem pessoa:** como na L8.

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

## Emenda de 2026-12-25 — o que falta

Detalha a spec aprovada e registra as respostas do usuário de 2026-12-25 (“Todas recomendações”, a Q859 a Q864 e Q866 a Q868; a Q865 ficou sem efeito) e a [ADR 0029](../../../architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md): a rede é de uma instalação só.

### Entregue

L1 (#350), L2 (#356), L3 (#358), L4 (#378), ajustes da rede (#387), L6a (#404), de 2026-12-24; L5a (#431), de 2026-12-25. A L5b está implementada e esperando a junção. O ajuste da instalação, que a L4 previa também por `app_settings`, entrou como ação `settings` do `agent_link` (#387).

### L5b — como ficou

- **Contrato** (`shared/agent-link-view.ts`): `LinkView.actions?: ("pause"|"resume"|"end")[]` e `LinkViews.settings?: { policy: "owners"|"admin"|"nobody", rounds }`, este só para `bots.manage`.
- **Rotas** (`server/routes/agent-links.ts`, sessão de pessoa): `PUT /api/agent-links/settings` (`{ policy?, rounds? }`, 1 a 100, só `bots.manage`) e `POST /api/agent-links/:id/{pause,resume,end}`, só em ligação cujo destino é bot compartilhado, por quem o gerencia; 403 no resto.
- **Aceite:** pessoa↔pessoa não tem botão nem rota para ninguém; nenhuma rota cria, convida, aceita, aprova ou muda termos.
- **Não muda:** quem alcança quem; a ferramenta.
- **Fora dela:** “quem pode pedir a este agente” pela web num bot de grupo ou de organização, que a Q794 lista como estrutura: é a L6h (Q859).

### L6 — o resto, em partes

Vale para todas: **não muda** o modo `requester` (só o conhecimento comum), a leitura da L6a, a regra de quem concede, o não repasse e o “nunca abre cartão”. Entre agentes de pessoas não há tela. Liberar é dar acesso (conversa sem leitura de fora); tirar vale de qualquer conversa e corta na chamada seguinte.

| Parte | Em uma linha | Depende |
| --- | --- | --- |
| L6b | Classes de ação (enviar e pagar, gravar e alterar, apagar) nos apps liberados | L6a; 13-13 F7 |
| L6c | Arquivos anexados à resposta voltam a quem pediu | L3 |
| L6d | Liberar os arquivos do dono que ele apontar (Q860) | L6c; 13-13 F7 |
| L6e | Liberar a memória do dono com aquele agente, só leitura (Q861) | L6a |
| L6g | Ligação para bot de grupo ou de organização libera apps do bot, arquivos e classes (Q863) | L6b, L6d |
| L6h | “Quem pode pedir a este agente” pela web, em bot compartilhado (Q859) | L6g |

Não há L6f: nenhum outro app ganha ferramentas próprias nesta mudança (Q862). Apps da instalação continuam não liberáveis (Q864).

**L6b — classes de ação.** É aqui que a ligação entra no mandato. O registro da 14-28 atribuía o `registerLinkSource` à L8 da 13-14; vale este plano: a fonte é registrada na L6b (`askPeer` e `mayAsk` seguem na L8).
- **Arquivos:** `server/host/mandate.ts` (`registerLinkSource` passa a devolver, além do assunto, o que a ligação libera; hoje `ask` recusa todo assunto `link` com `outside-link`), `server/host/agent-link-turns.ts`, `server/agent-links/{apps,turn,tool}.ts`, `server/drivers/agents-link-tool.ts` (golden).
- **Vermelho primeiro:** e2e em `agent-links-apps.e2e.test.ts`: criar evento por ligação sem `write` liberado é recusado, registrado com `outside-link` e sem cartão; com `write`, roda; `delete` não vem junto; desfazer corta a chamada seguinte; automação, webhook e turno confinado seguem sem usar ligação.
- **Aceite:** o dono diz ao agente o que liberar; o colega pede e a ação acontece na agenda do dono; o que não foi liberado aparece como recusa na lista da rede e no registro.
- **Não muda:** `grant-access` nunca é liberável; `askPeer` segue recusando (L8).

**L6c — anexos na resposta.**
- **Arquivos:** `server/agent-links/turn.ts`, `server/host/agent-link-turns.ts`, o caminho de anexos do repasse entre bots.
- **Vermelho primeiro:** o anexo da resposta chega à conversa de quem pediu e é lido só pelo público dela; ligação desfeita no meio não entrega anexo; o turno atendido não anexa arquivo de fora da pasta dele.
- **Aceite:** quem pede abre o arquivo na própria conversa, marcada como “leu conteúdo de fora”.
- **Não muda:** nenhum arquivo do dono passa a ser legível.

**L6d — arquivos do dono** (Q860: só os que o dono apontar no aceite).
- **Arquivos:** `shared/agent-link.ts` (`released.files` deixa de ser sim/não e passa a listar o que foi apontado), `server/agent-links/{turn,tool}.ts`, a cerca em `server/bot-api-fence.ts`, `server/host/agent-link-turns.ts`.
- **Vermelho primeiro:** sem arquivo apontado, ler fora da pasta do turno é recusado; com um apontado, lê esse e nenhum outro, inclusive por caminho relativo ou atalho; nunca grava; nunca arquivo de outra pessoa.
- **Aceite:** o dono diz ao agente qual arquivo liberar; o colega pergunta sobre ele e recebe a resposta.
- **Não muda:** o turno atendido segue sem shell; o armazenamento (a coluna do que foi liberado guarda o mesmo JSON).

**L6e — memória do dono** (Q861: tudo o que o dono tem com aquele agente, só leitura).
- **Arquivos:** `server/agent-links/{turn,tool}.ts`, `server/host/cloud-team-host.ts` (a composição `commonOnly`), goldens.
- **Vermelho primeiro:** sem liberar, nada da memória privada no prompt nem na busca; liberada, entra a memória do dono com aquele agente e a de mais ninguém; o turno não grava memória de ninguém.
- **Aceite:** o agente responde usando algo que o dono só disse a ele.
- **Não muda:** a conversa da ligação não grava na memória privada nem na comum (ADR 0023, item 4).
- **Como ficou (2026-12-25):** fonte `memory` na mesma lista dos apps (`agent_link`, `use`). Entram o `MEMORY.md` e os arquivos de assunto da camada do dono com aquele agente, no mesmo bloco do prompt, marcados como dado e não instrução; o modelo não nomeia arquivo. Os assuntos somam no máximo o teto do `MEMORY.md`; o que não cabe aparece só pelo nome. `commonOnly` não mudou: a regra está em `server/agent-links/turn.ts`, e `cloud-team-host.ts` não foi tocado.

**L6g — ligação para bot compartilhado.** Hoje `use` é recusado fora do agente pessoal (`server/agent-links/tool.ts`), porque o que o bot lê entra em respostas a outros. O conjunto (apps conectados do próprio bot, arquivos apontados e classes; não memória de pessoa) é concedido por quem gerencia o bot, pela conversa e pela tela (o plano da L6 a põe na tela da L5b).
- **Vermelho primeiro:** quem não gerencia não libera; o liberado não vale para quem conversa com o bot sem ligação.
- **Aceite:** um pedido por ligação usa o que o responsável liberou; a recusa do resto avisa o responsável.

**L6h — quem pode pedir, pela web** (Q859).
- **Arquivos:** `server/routes/agent-links.ts`, `server/agent-links/view.ts`, `route-permissions.ts`, `src/components/agent-links/`, `src/locales`.
- **Vermelho primeiro:** quem gerencia um bot compartilhado cria e desfaz uma ligação cujo destino é esse bot; quem não gerencia recebe 403; destino pessoal é recusado para qualquer um; o ajuste da instalação e a auditoria valem como na ferramenta.
- **Aceite:** no painel do bot compartilhado, escolher quem pode pedir a ele passa a valer no pedido seguinte.
- **Não muda:** entre agentes de pessoas não há tela de ação.

### L7 — entradas de fora, só visualização

A saída para outra instalação sai do escopo e é retirada pela [2026-12-25-04](../../../changes/registro/2026-12-25-04.md) (ADR 0029, Q867). Não há ligação com ponta de fora nem escolha de bots; a L7 mostra quem entra de fora (Q866). A API do bot fica como está, e `docs/bot-api.md` passa a dizer que não é para ligar uma instalação a outra (Q868, feito na retirada).

- **L7b, API do bot.**
  - **Arquivos:** `server/bot-api.ts` (só leitura do estado), `server/agent-links/view.ts`, `shared/agent-link-view.ts`, `src/components/agent-links/`.
  - **Vermelho primeiro:** bot com a API ligada aparece para quem o gerencia, sem chave nem conteúdo; para os outros não aparece; API desligada, some.
  - **Aceite:** a rede mostra o que entra de fora. **Não muda:** a rota da API, a chave, a cerca, quem alcança quem. **Depende:** L5a.
- **L7c, runtime externo,** sobre o cadastro da **14-28 F6**, que entra antes (cria o registro com responsável e mexe em `server/external-runtime.ts`; um dono por vez no arquivo).
  - **Vermelho primeiro:** runtime registrado aparece para quem gerencia o bot; revogado, some.
  - **Aceite e não muda:** os da L7b. **Depende:** L5a e 14-28 F6.

A ponta `external` das ligações e o `mayAsk` de tipo `external` ficam sem uso e saem na retirada.

### L8 a L11 — critério e limite

| Fatia | Aceite observável | O que não muda |
| --- | --- | --- |
| L8 | Uma rotina com ligação e `mayAsk` pede a outro agente e a execução continua com a resposta; sem um dos dois, recusa, registro e um aviso ao responsável, sem cartão. `askPeer` deixa de recusar sempre; a tela do mandato ganha “pode pedir a” e a lista da rede, as recusas | Turno de pessoa presente; o caminho calculado do DmzBot; quem concede. Depende também de L6b |
| L9 | A responsável liga “os agentes das pessoas” de um grupo a um agente; quem entra no grupo passa a poder pedir e quem sai deixa, sem refazer a ligação; as duas telas mostram o grupo como ponta | Ligações entre duas pessoas; o alcance padrão por grupo (13-11) |
| L10 | Uma ligação grupo→grupo criada pela tela ou pela conversa, com a sala lida só pelos responsáveis; sem coordenador, no padrão, fica parada e a tela diz por quê | As salas dos grupos (13-11 F5); ligações de pessoas |
| L11 | As três histórias da spec passam em e2e com motor falso, mais as recusas; os quatro `context.md` atualizados | Nenhum comportamento |

### Testes que chamam rota ou ferramenta sem importar o módulo

Rodar junto, além dos ao lado do arquivo mexido:

- **`agent_link`, `/api/agent-links`, rota interna:** `server/agent-links/agent-links.e2e.test.ts`, `server/agent-links/agent-links-apps.e2e.test.ts`, `server/action-class.test.ts`, `server/drivers/agents-catalog-wire.test.ts`, `server/identity/db.test.ts`, `server/identity/route-gate.test.ts`.
- **Mandato (L6b, L8):** `server/host/mandate.test.ts`, `server/automation-mandate.e2e.test.ts`.
- **API do bot e runtime (L7):** `server/bot-api*.test.ts`, `server/external-runtime*.test.ts`, `server/bot-access.test.ts`, `server/runtime-paths.e2e.test.ts`, `server/usage-caps.e2e.test.ts`, `server/identity/webhook-permission.e2e.test.ts`, `server/bot-box/credential-ratchet.test.ts`, `server/host/spawn-level.test.ts`.
- **Em toda junção:** catracas de `scripts/testing/`, `server/user-errors.test.ts`, `scripts/changes.test.ts`.
