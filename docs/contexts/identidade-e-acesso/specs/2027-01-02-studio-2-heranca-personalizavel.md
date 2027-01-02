# 2027-01-02-05 — Studio 2: herança personalizável e “Por que ele tem isto?”

**Situação:** aprovada pelo usuário em 2027-01-02.

## Decisão do usuário

Item obrigatório vence o bloqueio que já está num bot, com a prévia nomeando os bots afetados. Perfil de capacidades e chaves do bot continuam cortando. **Citação** (2027-01-02): “Sim”, à pergunta “Se um item vira obrigatório no setor, ele volta a valer num bot em que alguém já o tinha bloqueado?”.

Resolvido sem pergunta nova:

- Instrução obrigatória prevalece sobre a mais próxima: é o “obrigatório não se desliga abaixo” da Q9.
- Tirar uma ferramenta não interrompe o trabalho em andamento: fica como hoje (ver “Revogação”), dito na prévia.
- O responsável do setor não desfaz sozinho o “não usar” de uma ferramenta: ele reduz, nunca amplia (Q9); pede `connectors.manage`, como hoje.

## Objetivo e experiência

Quem monta liga um item a um setor, escolhe o alcance e se é obrigatório. O subsetor herda, não usa ou usa um próprio. Cada item responde “Por que ele tem isto?”, e as instruções mostram o texto final com a origem de cada parte.

## Escopo

Entra: ferramentas da empresa (MCP e app), skills da biblioteca dadas a setor ou a todos, memória de setor e instruções (contexto) de setor.

Fora: recursos pessoais e cofre; computador da equipe (segue só no próprio setor); padrões de bot novo; canais e automações (“só este”); pastas (09) e nó Humano (14), que usam a mesma função; painel e layouts (03); catálogo, Biblioteca e aprendizagem (04).

## Como é hoje

| Item | Onde se decide | Alcance | Desligar abaixo |
| --- | --- | --- | --- |
| MCP e app | `granted` em `server/identity/resource-grants.ts`; `server/company-apps.ts` | alvo `group:` vale para os de baixo | só por bot (`mcpServers`, `connectorTools`, `connectorScopes`) |
| Skill de setor | `server/department-skills.ts`, `libraryGrantFor` em `server/skill-library.ts` | só o próprio setor | opt-out do bot; atribuição direta vence |
| Memória de setor | `teamScopeOf` em `server/team-memory.ts` | só o próprio setor | não há |
| Contexto de setor | `server/unit-context.ts` | o setor e os de baixo, teto de 24.000 bytes | não há |

Bot agrupado não lê o contexto geral; a instrução da empresa que chega a todos é `everyBotRules`.

## Design

### Uma função só

`server/item-access.ts` recebe um retrato (árvore, bots, ligações, regras, recusas) e responde, por bot e item, se vale e por quê. É pura, para a prévia rodá-la antes e depois.

**Nós:** bot, setor do bot, setores acima, empresa. Cadeia com setor ausente ou arquivado não herda de setor (como `unitLine` hoje).

**Bot pessoal** não entra nessa cadeia: não pertence a setor nem herda dele. O que a pessoa alcança vem só da ligação com recurso da [14](../../servidor-e-conversas/specs/2027-01-02-studio-2-no-humano.md#ligação-com-recurso-q91-a-q95), conferida a cada chamada no turno dela. “Por que ele tem isto?” mostra a ela essa origem.

**Uma ligação L (item em N) alcança o bot B quando:**

| N | Alcance | Alcança B se |
| --- | --- | --- |
| o próprio B | — | sempre |
| empresa (`all`, `everyBot`) | todos abaixo | sempre |
| setor U | só este | B está em U |
| setor U | este e todos abaixo | U está na cadeia de B |
| setor U | escolhidos C | B está em U, ou um setor de C, abaixo de U em qualquer nível, está na cadeia de B |

**Decisão, na ordem (a primeira linha que valer encerra):**

| # | Condição | Resultado |
| --- | --- | --- |
| 1 | regras ou ligações ilegíveis | não tem |
| 2 | alguma ligação obrigatória alcança B | tem, apesar de qualquer recusa ou bloqueio |
| 3 | percorrendo do bot à empresa, o primeiro nó com ligação que alcança B ou com recusa (“não usar”) do item é uma **ligação** | tem |
| 4 | esse primeiro nó é uma **recusa** | não tem |
| 5 | nenhuma ligação alcança B | não tem |

No mesmo nó, ligação vence recusa, com uma exceção que preserva o hoje: no nó do bot, a lista própria de ferramentas (`mcpServers`, `connectorTools`) vence a liberação direta ao bot (ADR 0025, item 3). Nas skills, a atribuição direta segue vencendo o opt-out.

Sobre o resultado agem os **recortes**, que também valem contra o obrigatório: servidor desligado, chave indisponível, perfil de capacidades, `toolScope`, `toolsOff`, apps desligados no bot (`composio: false`), skill desativada. Recorte nunca dá nada.

### Conflitos

| Caso | Regra |
| --- | --- |
| Bloqueio do bot contra obrigatório | o bloqueio fica gravado, sem efeito enquanto durar a obrigação; bloquear de novo é recusado com 409. App que volta assim entra só para leitura |
| Dois ancestrais, o de perto não alcança B | vale o de longe |
| Recusa entre dois ancestrais que alcançam | tem, pela ligação de perto |
| Recusa entre o bot e todas as ligações | não tem |
| Obrigatório “só este” num ancestral | não obriga quem ele não alcança |
| Setor movido | recusas vão com ele; ligações ficam onde foram feitas; “escolhidos” olha a cadeia viva, e o setor que volta torna a receber, com prévia |
| Escolhido arquivado (nada se apaga) ou movido | ignorado; sem nenhum válido, equivale a “só este”, e a tela diz. Arquivar limpa ligações, recusas e a marca nos escolhidos |
| Bot movido | bloqueios dele vão junto |
| Ligar onde há recusa do mesmo item | a recusa sai |
| Recurso removido | regras e recusas saem; o nome reusado não herda |
| “Usar um próprio” | recusa do herdado mais ligação de outro item no subsetor; não há dado novo |

### Padrões e dados de hoje

Sem linha de regra, cada família vale como hoje: **ferramenta: abaixo; skill: só este; memória: só este; instruções: abaixo**; nada é obrigatório e não há recusa. Atualizar não muda acesso. Ligação **nova** grava “abaixo”, menos a memória, também quando feita pela tela antiga de skills.

`identity.db`, próxima versão, só tabelas novas, abertas por `server/identity/item-rules.ts`:

- `item_rules(item, node, reach, chosen, required, set_by, set_at)`, chave `(item, node)`;
- `item_offs(node, item, set_by, set_at)`.

`item` é `mcp:`, `app:`, `skill:`, `memory:<setor>` ou `context:<setor>`; `node` é `company`, `unit:<id>` ou `bot:<id>`. As ligações continuam onde estão. No bot, o “não usar” de ferramenta e skill segue no registro do bot; só memória e instruções usam `item_offs`.

### Memória e instruções

Memória herdada entra no prompt e em `session_search scope=team`, **só leitura**: propor e esquecer continuam no próprio setor. O orçamento atual do prompt atende primeiro o próprio, depois os mais próximos.

Instruções: `everyBotRules` (sem mudança, nunca substituída), setores do mais alto ao mais próximo, depois as do bot. “Substituir as de cima” num nó (`item_offs`, item `context:*`) tira os textos não obrigatórios acima dele; “não usar” tira um. No teto, entram primeiro os obrigatórios, depois os mais próximos; o que não couber é nomeado. O preâmbulo passa a dizer que o bloco posterior prevalece, salvo o obrigatório, só quando há dois blocos ou mais.

### Escrita e autorização

Quatro operações do Studio (prévia, aplicar, desfazer, `org_changes`, ferramenta `studio`): `set_item_reach`, `set_item_required`, `set_item_use`, `set_instructions_replace`. Sem rota nova de escrita.

| Ato | Quem |
| --- | --- |
| alcance e obrigatório | quem hoje liga: ferramenta `connectors.manage`; skill `server.manage`; memória `bots.manage`; instruções quem gerencia o setor |
| recusar, substituir | quem gerencia o setor, ou edita o bot |
| voltar a herdar | o mesmo; em ferramenta, `connectors.manage` |

Assim o subsetor só reduz. Ampliar pede o sim na conversa; sem pessoa, vale a classe “Dar acesso” do mandato. A `mark` da prévia recusa aplicar sobre estado mudado; cada operação grava numa transação.

### “Por que ele tem isto?”

Os itens de `GET /api/studio` ganham `why: { reach, required, off?, limit? }` ao lado de `origin`, saídos da mesma função; a tela monta a frase e o agente lê o mesmo. Quem lê é quem já lê os itens (quem só conversa segue com `withheld`). Nome de setor só aparece se estiver na leitura da estrutura daquela pessoa; senão, “um setor acima”. A lista de escolhidos só vai a quem pode mudá-la. No setor, ferramentas aparecem a `connectors.manage` e a quem o gerencia (este é o único acréscimo, necessário para recusar).

Texto final: `GET /api/studio/instructions/:node`. No bot, lê quem já lê `/api/bots/:id/system-prompt`; no setor, quem o gerencia, e o texto de um ancestral que a pessoa não gerencia vem nulo, só com a origem.

### Quem calcula ou aplica hoje, e passa a usar a função

- **Montagem do turno:** `server/host/mcp-servers-host.ts`, `server/company-apps.ts`, `server/host/team-connections-host.ts` (inclui `mcpServerApps`), `server/host/server-connections.ts`, `server/skill-library.ts`, prompt em `server/index.ts` (contexto e memória) e a conferência de retomada.
- **Chamada:** `server/connector-gate.ts`, `server/host/connector-cards.ts`, tokens em `server/bot-box/broker-mcp.ts`, `server/host/mcp-chat.ts`, busca de memória em `server/index.ts`, pedidos de memória.
- **Mapa e telas:** `server/studio/items.ts` (`originOf`), `server/routes/resource-grants.ts`, `server/routes/mcp-servers.ts`, `server/routes/bot-skills.ts`.
- **Prévia e mover:** `gains` e `losses` de `resource-grants.ts`, `server/studio/impact.ts`, `server/routes/bot-unit.ts`, `server/host/org-setup-host.ts`.
- **Nascimento e pedidos:** `server/host/born-host.ts`, `server/new-bot-start.ts`, `server/routes/bots-create.ts`, `server/bot-models.ts`, `server/host/connection-asks-host.ts`.
- **MCP interno e respostas sobre quem tem acesso (2027-01-01-23):** `server/routes/internal-mcp-release.ts` (`without`, `releaseOf`), `server/team-setup-requests.ts`, `server/host/mcp-share-host.ts`.
- **Avisos:** `regrouped` e `server/host/resource-revoked-news.ts`.

Uma catraca recusa leitura nova de `mcpServers`, `connectorTools`, `connectorScopes`, grupos de skill ou escopo de memória fora da lista permitida.

### Revogação no meio de um trabalho

| Item | Hoje | Passa a |
| --- | --- | --- |
| App | cada chamada confere: na hora | igual, também por recusa e alcance |
| MCP por URL com intermediário | token cancelado: na hora | igual |
| MCP por comando ou sem caixa | próximo turno (`mcpCutTakesEffect`) | igual |
| Skill, instruções, memória no prompt | próximo turno | igual |
| Busca de memória | cada busca confere o setor do bot | passa a conferir a função: na hora |

Chamada iniciada termina. Toda escrita de regra ou movimento dispara o mesmo aviso das liberações, para cortar tokens e registrar nas automações.

## Segurança e operação

Falha de leitura é não. Auditoria: item, nó, alcance, obrigatório e autor, sem texto de memória ou instrução. Nada depende de tela aberta.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 função única | A1 a catraca falha com leitura nova fora dela |
| R2 tabela de decisão | A2 cada linha e cada conflito têm caso de teste |
| R3 nada muda ao atualizar | A3 base de hoje com grupos em três níveis: mesmo conjunto antes e depois, nas quatro famílias |
| R4 reduzir sem ampliar | A4 responsável do subsetor recusa; não reabre ferramenta, não obriga, não alcança o pai |
| R5 obrigatório | A5 bloqueio existente perde efeito, novo bloqueio dá 409, `composio: false` segue cortando |
| R6 memória só leitura | A6 subsetor lê a herdada e não grava nem esquece nela |
| R7 instruções | A7 soma, substitui, mantém obrigatória no teto e mostra origens |
| R8 prévia igual ao efeito | A8 mover setor, bot e mudar alcance: prévia igual ao resultado, e desfazer volta |
| R9 explicação segura | A9 cada perfil recebe só o que lê; ancestral não gerenciado vem sem texto |
| R10 revogação | A10 app e URL cortam no meio do turno; comando, no seguinte; respostas sobre acesso batem com o efeito |

Gate no fim da fase 4; telas nas duas aparências e larguras. D2.

## Emendas

Nova ADR (próximo número livre) com a tabela de decisão, emendando a ADR 0014 (itens 3.1 e 3.6; substitui a Q854, de skill e memória só no próprio setor) e a ADR 0025 (itens 2 a 4: alcance, recusa e obrigatório, que vence a configuração do bot). Charters de Identidade e acesso e Servidor e conversas. `DESIGN.md`, seção 18: alcance, “Vem de cima” e “Por que”.
