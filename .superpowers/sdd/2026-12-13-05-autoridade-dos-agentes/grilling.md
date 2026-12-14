# Grilling — Autoridade e rede dos agentes no modo servidor (2026-12-13-05)

Pedido do usuário: “Sim, abre o grilling da 05”, conduzido pela sessão orquestradora durante a execução da 2026-12-13-04, como manda a [ordem aprovada](../../../docs/changes/decisions.md#ordem-depois-da-04). Mudanças relacionadas:
- 2026-12-13-04 (dados por pessoa, da qual a 05 depende);
- 2026-12-14-02 (limites por pessoa, aberta por este grilling);
- 2026-12-13-06, 10, 13 e 14, e 2026-12-12-09, que dependem da 05.

A numeração continua a do grilling da 08 e da 04 (a última usada foi Q102). As decisões Q1 a Q65 do [grilling da 07](../2026-12-12-07-iam-identidade/grilling.md) e Q66 a Q102 do [grilling da 08](../2026-12-12-08-autorizacao/grilling.md) continuam valendo. O usuário aceitou todas as recomendações das três rodadas.

## Fatos levantados

Pesquisa só de leitura, feita por agentes na `main` em `8ccdd19f7a`; nenhum teste rodado.

- [Inventário](inventario.md): confiança `service` e loopback, autoridade do turno, rede e sandbox, limites e entradas da catraca do escopo `admin`. As perguntas da seção 7 do inventário são só a proposta do agente; a numeração que vale é a desta página.
- [Confirmações](confirmacoes.md):
  - a chave da API que "age como o dono" está disponível num modo servidor recém-instalado, porque `oneOwner` lê só `config.signIn`, que o `identity.db` não atualiza;
  - nenhum caminho oficial de instalação liga o modo servidor hoje; a 2026-12-12-09 reaproveita o `deploy/install.sh` com a caixa obrigatória.
- [Broker](broker.md):
  - o broker de credenciais da caixa (`server/bot-box/broker.ts`) existe e só liga com a caixa;
  - ele cobre as chaves da Anthropic, da OpenAI e do Gemini, os cabeçalhos de MCP por URL e o GitHub;
  - não cobre as chaves de provedores sem endereço base nem `DMZBOT_CODEX_API_KEY`;
  - os logins por assinatura ficam montados e legíveis na caixa;
  - ele não conhece pessoa nem mede gasto.

## Já decidido no grilling da 07 (sem pergunta nova)

- **Q62:** no modo servidor o servidor não sobe sem o sandbox e `--no-sandbox` é recusado. `identity.db`, sessões, credenciais e backups ficam fora de qualquer caminho montado na caixa, com teste. As chaves de LLM passam só pelo broker. **Consequência registrada aqui:** o modo servidor fica só em Linux com a caixa. Windows, macOS, Node sem caixa e Podman sem caixa não sobem no modo servidor.
- **Q63:**
  - bloqueios fixos para rede interna, privada e metadados, também nas URLs que o servidor busca;
  - a política "Acesso à internet dos agentes" fica em Configurações → Segurança, com a permissão `agents.network`;
  - modo Livre (padrão, com registro dos destinos) ou "Só destinos permitidos";
  - a lista por bot só restringe;
  - mudanças e negações vão para a Auditoria.
- **C1:** nenhum loopback confiável no modo servidor, nem `service`; o shell dos bots chama o servidor só por token de capacidade ligado a pessoa, bot e conversa, com teste-catraca.

## Decisões da rodada 1

O usuário aceitou todas as recomendações ("Sim, todas as recomendações", 2026-12-14).

| Q | Decisão |
| --- | --- |
| Q103 | Os limites por pessoa (gasto, tokens, turnos, upload e conexões; Q72 da 08, Q62 e M6 da 07) saem da 05 para uma mudança nova, a 2026-12-14-02, executada logo depois da 05 na raia do servidor. A 05 fica com autoridade do turno, fim do `service`, sandbox, broker e rede. |
| Q104 | Um turno age com a interseção entre as permissões de quem pediu, as permissões atuais do dono do bot (Q70) e o que a configuração do bot permite. Na rotina e no webhook, quem pediu é o autor (Q69). No repasse entre bots vale a autoridade do turno de origem. Um bot sem dono só tem as permissões de uso. |
| Q105 | Quando falta a permissão, o agente recusa. Ele e a pessoa recebem o motivo e a permissão que faltou. Não há cartão para terceiros. |
| Q108 | Os provedores por API, que rodam no processo do servidor, ficam como estão. Um teste prova que todo processo de bot no modo servidor passa pela caixa. |
| Q110 | Webhooks e rotinas ganham `createdBy` (id da pessoa) no modo servidor e pausam quando o autor perde a permissão ou é desativado. O catálogo de gatilhos continua na 12; a reativação das rotinas da equipe, na 10. |
| Q111 | O "assistente que responde pela pessoa" continua desligado na 05 (D3 da 04). Volta numa mudança própria depois da 13. |
| Q112 | No modo servidor, o atalho do token de dono do CLI em `/api/auth/pairing` é cortado. O comando do dono continua sendo `dmzbot owner …`. |
| Q113 | A chave da API que "age como o dono" fica desligada no modo servidor. As chaves já marcadas perdem o efeito, e a rota recusa marcar. O modo local fica como está. |
| Q114 | No modo servidor, o servidor recusa usar as instâncias de provedor cuja chave o broker não cobre (sem endereço base, e a chave do endpoint do Codex). A configuração mostra o motivo, e o servidor sobe sem elas. Cada provedor volta quando o broker passar a cobri-lo. |
| Q115 | O modo servidor usa só chave de API pelo broker. O login por assinatura (Claude, Codex e outros) fica só no modo local. |
| Q116 | Um teste-catraca falha se algum processo de bot no modo servidor receber, no ambiente ou num arquivo montado, uma credencial que não seja token do broker. Ele cobre também `identity.db`, sessões, `config.json` e backups. |

As perguntas Q106, Q107 e Q109 da rodada 1 foram retiradas: a Q62, a Q63 e a C1 da 07 já as respondiam.

## Decisões da rodada 2

O usuário aceitou todas as recomendações ("Sim, todas as recomendações", 2026-12-14).

| Q | Decisão |
| --- | --- |
| Q117 | A pessoa e a autoridade da Q104 moram no registro do turno no servidor (`InternalCapability` ganha `actor`), gravadas no início do turno. O token continua estável por conversa, para manter o motor aquecido. Cada chamada é resolvida pelo turno ativo, e as permissões da pessoa são relidas a cada chamada. Quem perde uma permissão no meio do turno perde o efeito na hora. |
| Q118 | Cada rota de `/api/internal/*` declara a permissão que exige, ou declara que só usa as de conversar, numa tabela como a da ADR 0010. Um teste-catraca falha quando surge rota interna sem declaração. As rotas do Cloud (`guarded`, `interrupt`, `queue`) ficam `off` no modo servidor. |
| Q119 | `canManageCommandAllowlist` passa a `bots.trust`. A chave que "age como o dono" sai no modo servidor (Q113). `ownerReview` do cartão de equipe e de MCP passa a `connectors.manage`, com `bots.trust` também quando o MCP é por comando. `ownerCanOpenOutside` passa a `bots.trust`. |
| Q120 | O agente só lê, por `session-read`, `session-search` e `recall`, as conversas que quem pediu poderia ler, além do filtro de audiência da 04. Um teste prova que o bot de uma pessoa não traz o conteúdo de uma conversa privada de outra. |
| Q121 | No modo servidor, os scripts de atualização (`GET /api/health/engines`) e o conector DmzBot (`GET /api/seats`) usam token de script com a permissão da rota: `server.manage` e `usage.manage`. `GET /api/health` continua público, sem a versão do servidor (B3 da 07). |
| Q122 | Sem migração: não há instalação no modo servidor. Webhook ou rotina sem autor nasce pausado no modo servidor, com aviso para quem tem `bots.manage`, até alguém assumir. A partir daí roda com a autoridade de quem assumiu. |
| Q123 | O token permanente de um runtime externo só identifica o runtime; a autoridade vem do turno que ele executa (Q117). Fora de um turno, o runtime não alcança nada além do próprio status. |

## Decisões da rodada 3

O usuário aceitou todas as recomendações ("Sim, todas as recomendações", 2026-12-14).

| Q | Decisão |
| --- | --- |
| Q124 | O turno de quem não tem `bots.trust` roda em "perguntar", mesmo num bot em Full ou com aprovação automática. A pessoa vê os cartões das próprias ações e decide. As concessões lembradas do bot (comandos sempre permitidos) não valem para ela. Rotina e webhook seguem a mesma regra pela autoridade do autor. |
| Q125 | Cada recusa por falta de permissão (Q105) vai para a Auditoria, com quem pediu, o bot, a permissão que faltou e a rota interna, sem o conteúdo da conversa. Recusas repetidas do mesmo turno para a mesma permissão viram uma linha só, com contagem. |

## Fora do escopo

- Limites por pessoa (gasto, tokens, turnos, upload, conexões) e orçamento por bot e por pessoa: vão para a 2026-12-14-02 (Q103).
- O “assistente que responde pela pessoa”: mudança própria depois da 13 (Q111).
- Marcar conteúdo de fora como não confiável e aprovar ação de risco que ele provoque: é da 2026-12-13-13.
- Catálogo de gatilhos e de recursos: é da 12. Reativar as rotinas da equipe: é da 10.
- Retirar o código do Cloud: é da 06. Na 05, as rotas do Cloud só ficam `off` no modo servidor (Q118).
- Cobrir no broker os provedores sem endereço base e o login por assinatura: futuro, uma mudança por provedor (Q114, Q115).
- Cota de disco: é da 2026-12-12-09 (Q72 da 08).

## Confirmação

2026-12-14: “Sim, confirmo e pode mandar pro Claude Code #3”.

Ao [plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) e à [ADR 0012](../../../docs/architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), com as recomendações para `POST /api/testing/internal-capability` (`public`, com o motivo) e para as rotas internas num arquivo próprio (`internal-route-permissions.ts`), e à execução por sessões em três trilhas, respondeu em 2026-12-14: “Sim, todas as recomendações”.

## Rodada do inventário (Q180 a Q205), 2026-12-14

A Tarefa 1 do plano (inventário, `886e849592`, partes A a E e “Achados fora do esperado” no [ledger](ledger.md)) levantou 8 dúvidas de credencial, 16 de rota interna e 12 achados. O plano manda as dúvidas ao usuário antes das tarefas 3 e 12. Cada pergunta foi posta com alternativas e recomendação; a resposta foi “Autorizo aceito”: todas as recomendações.

**Credenciais por motor no modo servidor**
- **Q180** Claude pelo Bedrock (`~/.aws`): recusado, como chave que o broker não cobre.
- **Q181** `settings.json` do Claude com `env` ou `apiKeyHelper`: no modo servidor o arquivo não é copiado; a instância segue só com a chave coberta.
- **Q182** Codex com outro provedor no `config.toml`: recusado sempre.
- **Q183** Gemini: aceito por chave comum, se a catraca das credenciais provar que só o token do broker chega ao processo; o modo Vertex é recusado.
- **Q184** OpenCode, omp e Pi: a classe é da instância inteira, e a pior decide (uma chave não coberta ou um arquivo de login recusa a instância).
- **Q185** Qwen, Hermes e ACP personalizado: recusados sempre.
- **Q186** Provedores por API com chave (openai-compat, grok, mistral, cerebras, groq, greenference, modelgo, meta, minimax): nova classe “chave que fica no servidor”, aceita; a catraca prova que a chave nunca chega a processo de bot.
- **Q187** Modelo local injetado em Claude e outros motores (loopback): fora do modo servidor; o Ollama como provedor por API, no processo do servidor, continua.

**Permissão de cada rota interna** (`chat` = basta a capacidade viva; `off` = desligada no modo servidor)
- **Q188** `trigger-requests`: “qualquer uma de” `routines.create` e `webhooks.create`, e a rota confere a exata pelo `kind`; `triggers` e `trigger-events` são `chat`.
- **Q189** `app-settings`: ler e mudar pela área do campo; campos do próprio bot `bots.manage`; do perfil de quem pediu `chat`; aparência e o resto `server.manage`.
- **Q190** `GET mcp-servers` e a ação `list`: `chat`; adicionar segue `connectors.manage`.
- **Q191** `team-setup-requests`: a permissão de cada coisa criada (`bots.create`, `rooms.create`).
- **Q192** `share`: publicar `publish.create`; importar `bots.create`; exportar `bots.manage`.
- **Q193** Repasse e mensagens entre bots, salas e pessoas, e `bursts`: `chat`.
- **Q194** `check-backs`: `chat`.
- **Q195** `memory`, `memory/log`, `team-memory` e `skills/stage`: `bots.manage`; o “Sobre você” por pessoa da 04 segue `chat`.
- **Q196** Editar ou apagar bot: a regra da rota HTTP equivalente (dono do bot ou `bots.manage`); conversa principal e pastas `chat`.
- **Q197** Usar conector ligado, e-mail e dados, e pedir ou procurar conexão: `chat`; ligar segue `connectors.manage`.
- **Q198** Pedir segredo e pedir login: `chat`; `fill-login`: `bots.trust`.
- **Q199** Navegador do bot: `chat`, com o navegador sob a caixa e os bloqueios fixos (Tarefa 13).
- **Q200** Skill Burger: `run` e `resume` `chat`; `edit` e `undo` `bots.manage`.
- **Q201** Reuniões: `off`.
- **Q202** Computador emprestado, MCP emprestado e celular: `off`.
- **Q203** `mcp-http/:kind`: `chat`, com teste de que a rota de dentro confere a própria permissão.

**Achados**
- **Q204** MCP por comando: a catraca das credenciais aceita o `env` declarado do próprio MCP (configurado por quem tem `connectors.manage`) e os bearers do turno (`DMZ_COMMS_TOKEN`, `DMZ_CONTROL_TOKEN`), e recusa qualquer credencial de provedor ou do servidor.
- **Q205** O plano é emendado com os achados: Tarefa 13 (chamadas de fundo do Claude e do Codex e o navegador pela caixa); Tarefa 12 (máscaras de login para os motores fora de `ENGINE_FOLDERS`, recusa da instância por chave com arquivo de login no HOME, `UNBROKERED_KEY_ENV` completa, Devin recusado como o Grok Build); Tarefa 14 (o broker confere o endereço e não alcança loopback; o MCP remoto confere cada redirecionamento); Tarefa 9 (o runtime externo sem repasse perde `GET agents`); catraca das rotas por padrão de caminho para as rotas montadas por prefixo e para as entradas sem rota (`escalate`, `box-probe`, `computer-control`).

Confirmação: “Autorizo aceito” (2026-12-14).
