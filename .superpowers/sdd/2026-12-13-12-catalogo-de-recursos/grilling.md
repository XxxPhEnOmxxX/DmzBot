# Grilling — 2026-12-13-12 (catálogo de recursos da empresa) (2026-12-14, revisto em 2026-12-24)

Pedido (registro da mudança, resumo): “Criar no modo servidor o catálogo de recursos externos da empresa (servidores MCP, integrações, conectores e, se o grilling os mantiver, os conectores de rede)”. Sobre a revisão: “Pronto vamos ajustar a mudança conforme os achados que você encontrou” (usuário, 2026-12-24).

Mudanças relacionadas: [2026-12-13-11](../../../docs/changes/registro/2026-12-13-11.md) (grupos), [2026-12-13-13](../../../docs/changes/registro/2026-12-13-13.md) (conteúdo de fora), [2026-12-13-14](../../../docs/changes/registro/2026-12-13-14.md) (ligações), [2026-12-14-25](../../../docs/changes/registro/2026-12-14-25.md) (conectores de rede), [2026-12-14-28](../../../docs/changes/registro/2026-12-14-28.md) (mandato).

Na rodada 3 o usuário aceitou todas as recomendações.

## Fatos levantados

Levantamento de 2026-12-24 sobre a `main` (b62961a020):

- Hoje o padrão é o contrário de “negado”: bot sem lista `mcpServers` recebe todos os servidores MCP da empresa (`customMcpServers`, `server/config.ts`), e `composio`/`connectorTools` ausentes valem “tudo” (`server/connector-app-tools.ts`). Quem tem `edit` no bot, inclusive o dono, muda essas listas.
- As conexões pessoais (a antiga 12b) já foram entregues pelas 2026-12-17-21, -35 e -55. Sobra o desconto de `webhooks.create` (`shared/identity/permissions.ts`, `effectivePermissions`).
- O cofre já concede por bot (`bots: "all" | [ids]`, `server/vault-store.ts`).
- O canal de entrada (2026-12-22-15) já entrega o gatilho por webhook; o catálogo de capacidades (2026-12-16-03) já recorta as ferramentas próprias.
- No modo servidor os conectores de rede não funcionam por construção (`server/index.ts`, `NetworkLinks` com lista vazia; `server/bot-box/egress-gate.ts`).
- O modo servidor fecha endereços privados para MCP remoto e sondagem (`server/safe-fetch.ts`, `server/event-channels/poll-run.ts`); a liberação por administrador existe só para `apps` e `browser` (`server/internal-addresses.ts`). Lido no código; não provado em servidor.
- O broker não cobre servidor MCP por comando: as variáveis `env` vão para o processo do motor.

## Decisões

### Rodada 1 (2026-12-14, “Aceito todas recomendações”) e rodada 2 (2026-12-14, “Q278 aceito”)

A coluna “Situação” diz o que vale hoje.

| Q | Decisão | Situação em 2026-12-24 |
| --- | --- | --- |
| Q261 | ADR 0015, “Catálogo de recursos e concessões no modo servidor”, emendando a 0011, a 0012 e a 0014. | Vale, com outro número: ADR 0025 (o 0015 fica vazio). |
| Q262 | Só recursos externos (MCP da empresa e do bot, apps da Composio, e-mail, GitHub, Postiz, gatilhos, cofre); as ferramentas próprias seguem pela 05 e por `toolsOff`/`toolScope`. | Vale. |
| Q263 | No modo servidor, nada vale até ser concedido; a lista do bot (`mcpServers`, `connectorTools`) só restringe a concessão. Modo local intacto. | Substituída pela Q721 e Q722; “modo local intacto” é obsoleto (ADR 0016). |
| Q264 | Concessões no `identity.db` (Auditoria na cadeia); cada recurso fica onde está, referido por chave opaca `tipo:id`. | Vale. |
| Q265 | Concessão a perfil vale pela interseção de quem pediu (`actor`) e do dono do bot, como `mayTurn`; turno sem `actor` não usa recurso concedido a perfil. | Adiada: não há concessão a perfil (Q723). |
| Q266 | Concessão a unidade vale para os bots da unidade e das de baixo, com a interseção da Q265 do lado da pessoa. A herança para baixo entra na ADR 0015. | Vale só na segunda fase, para grupo (2026-12-13-11). |
| Q267 | Empresa: `connectors.manage` cria e concede a qualquer perfil, unidade ou bot. Unidade: o Lead cria e concede à unidade, às de baixo e aos bots delas; não cria MCP por comando (exige `bots.trust`). Pessoa: `connections.own` conecta a própria e concede aos bots que usa, só nos turnos dela. | Vale para a empresa (`connectors.manage`) e a pessoa; o responsável de grupo não concede (Q727). |
| Q268 | A conexão pessoal vale só na conversa privada da pessoa com o bot; rotinas ficam para a 2026-12-13-10. | Entregue (2026-12-17-21). |
| Q269 | Gatilhos: criados por quem tem `webhooks.create` para um bot que gerencia; o admin concede o tipo de gatilho (webhook, evento de app, API do bot) a perfis; um bot por gatilho; autoria e pausa da 05. **Substitui a Q99** (“criados pelo admin”). | Emendada pela Q524 e pela Q724: o gatilho é a permissão `webhooks.create`, sem segundo mecanismo. |
| Q270 | Chave da Composio por pessoa usa o id da raiz da empresa (`org_units` da 11); nunca o e-mail. | Obsoleta: entregue de outra forma. |
| Q271 | Conexões e segredos pessoais gravados pelo Cloud ficam intactos e ignorados. | Vale. |
| Q272 | Conectores de rede ficam fora; mudança própria. Emenda à spec da 05 (“voltam na 12”). | Substituída pela Q726. |
| Q273 | GitHub da pessoa entra como conexão pessoal, com o token só no servidor. | Entregue. |
| Q274 | Duas mudanças: 12a (catálogo, concessões, recursos da empresa e da unidade) e 12b (conexões pessoais e gatilhos). | Obsoleta: a 12b foi feita por outras mudanças. |
| Q275 | Execução na ordem aprovada (11 → 13 → 10 → 12); ADR e spec durante a 11. Nota no inventário da 06 já feita (ramos de equipe ficam). | Obsoleta: não espera a 2026-12-13-11. |
| Q276 | No modo servidor, os padrões de bot novo da unidade não copiam `mcpServers` nem `toolScope`; o acesso vem da concessão à unidade. Emenda à spec da 11. | Vale, junto da 2026-12-13-11. |
| Q277 | Página “Recursos da empresa”, aba “Recursos” no painel da unidade, “Minhas conexões” para a pessoa; a seção Acesso do bot mostra o concedido. | “Minhas conexões” existe; a tela da empresa é desta mudança. |
| Q278 | O desconto `WAITING_FOR_PER_PERSON_DATA` (`permissions.ts`) sai na 12; o perfil Membro semeado continua sem `webhooks.create`; teste de que o Membro semeado não cria gatilho e de que o `mayTurn` de `trigger-requests` respeita o perfil de quem pede. | Vale. |

Pela observação da rodada 2 (“o projeto está em desenvolvimento e não tem nenhuma instalação funcionando ainda”), não há migração nem compatibilidade com dados antigos.

Emenda de 2026-12-22 (Q524): um canal pode ter vários destinos; a concessão é ao bot (ver Q723).

### Rodada 3 (2026-12-24)

Perguntas do levantamento de 2026-12-24 (decisões D1 a D7, na ordem Q721 a Q727), com a opção recomendada.

| Q | Decisão |
| --- | --- |
| Q721 | Recurso da empresa recém-conectado não vale para ninguém até escolher; a tela pergunta no mesmo passo da conexão, com “Todos os bots” como primeira opção. |
| Q722 | O dono do bot só liga e desliga dentro do que foi liberado; o resto aparece como “peça ao administrador”. |
| Q723 | Na primeira entrega, a concessão é a “todos os bots” ou a bots escolhidos. |
| Q724 | Gatilhos: permissão única `webhooks.create`, sem o desconto; o Membro semeado continua sem. |
| Q725 | Sistema em endereço interno: o administrador libera o endereço exato para um servidor MCP ou para a sondagem de um canal. |
| Q726 | Conectores de rede saem do catálogo; mudança própria quando houver cliente com o DmzBot fora da rede dele; o código parado sai em remoção separada, com aprovação. |
| Q727 | O responsável de grupo não concede recursos na primeira entrega; só o administrador. |

Ligada: Q712 (2026-12-14-28): aquela mudança fecha a rota dos conectores de rede e deixa o destino deles para esta.

## Fora do escopo

Concessão a perfil de pessoa; credenciais próprias de um grupo; recursos pessoais (e-mail, GitHub, apps e MCP da pessoa), que continuam como estão; o cofre, que já concede por bot; religar ou apagar os conectores de rede; permissão por tipo de gatilho; limites de gasto ou de tokens.

## Confirmação

2026-12-14: “Confirmo”, ao entendimento das rodadas 1 e 2.

2026-12-24, usuário, depois de ler a lista de perguntas com as recomendações: “Prossiga com as recomendações” (transmitida pelo Chefe). Vale para Q721 a Q727 e Q712.

2026-12-24, spec, plano e ADR 0025: “Aprovo as cinco”, em resposta aos PRs #343 a #347 (transmitida pelo Chefe).
