# Grilling — 2026-12-13-12 (catálogo de recursos da empresa)

Base: o inventário só de leitura do #7 (P1 a P18, scratch), o grilling da 2026-12-13-04 (Q99), a spec e a ADR 0014 da 2026-12-13-11 e a spec e o plano da 2026-12-13-05.

## Rodada 1 (2026-12-14)

Resposta do usuário: “Aceito todas recomendações”.

| Q | Decisão |
| --- | --- |
| Q261 | ADR 0015, “Catálogo de recursos e concessões no modo servidor”, emendando a 0011, a 0012 e a 0014. |
| Q262 | Só recursos externos (MCP da empresa e do bot, apps da Composio, e-mail, GitHub, Postiz, gatilhos, cofre); as ferramentas próprias seguem pela 05 e por `toolsOff`/`toolScope`. |
| Q263 | No modo servidor, nada vale até ser concedido; a lista do bot (`mcpServers`, `connectorTools`) só restringe a concessão. Modo local intacto. |
| Q264 | Concessões no `identity.db` (Auditoria na cadeia); cada recurso fica onde está, referido por chave opaca `tipo:id`. |
| Q265 | Concessão a perfil vale pela interseção de quem pediu (`actor`) e do dono do bot, como `mayTurn`; turno sem `actor` não usa recurso concedido a perfil. |
| Q266 | Concessão a unidade vale para os bots da unidade e das de baixo, com a interseção da Q265 do lado da pessoa. A herança para baixo entra na ADR 0015. |
| Q267 | Empresa: `connectors.manage` cria e concede a qualquer perfil, unidade ou bot. Unidade: o Lead cria e concede à unidade, às de baixo e aos bots delas; não cria MCP por comando (exige `bots.trust`). Pessoa: `connections.own` conecta a própria e concede aos bots que usa, só nos turnos dela. |
| Q268 | A conexão pessoal vale só na conversa privada da pessoa com o bot; rotinas ficam para a 2026-12-13-10. |
| Q269 | Gatilhos: criados por quem tem `webhooks.create` para um bot que gerencia; o admin concede o tipo de gatilho (webhook, evento de app, API do bot) a perfis; um bot por gatilho; autoria e pausa da 05. **Substitui a Q99** (“criados pelo admin”). |
| Q270 | Chave da Composio por pessoa usa o id da raiz da empresa (`org_units` da 11); nunca o e-mail. |
| Q271 | Conexões e segredos pessoais gravados pelo Cloud ficam intactos e ignorados. |
| Q272 | Conectores de rede ficam fora; mudança própria. Emenda à spec da 05 (“voltam na 12”). |
| Q273 | GitHub da pessoa entra como conexão pessoal, com o token só no servidor. |
| Q274 | Duas mudanças: 12a (catálogo, concessões, recursos da empresa e da unidade) e 12b (conexões pessoais e gatilhos). |
| Q275 | Execução na ordem aprovada (11 → 13 → 10 → 12); ADR e spec durante a 11. Nota no inventário da 06 já feita (ramos de equipe ficam). |
| Q276 | No modo servidor, os padrões de bot novo da unidade não copiam `mcpServers` nem `toolScope`; o acesso vem da concessão à unidade. Emenda à spec da 11. |
| Q277 | Página “Recursos da empresa”, aba “Recursos” no painel da unidade, “Minhas conexões” para a pessoa; a seção Acesso do bot mostra o concedido. |

## Rodada 2 (2026-12-14)

Resposta do usuário: “Q278 aceito”, com a observação “lembresse que o projeto está em desenvolvimento e não tem nenhuma instalação funcionando ainda”.

| Q | Decisão |
| --- | --- |
| Q278 | O desconto `WAITING_FOR_PER_PERSON_DATA` (`permissions.ts`) sai na 12; o perfil Membro semeado continua sem `webhooks.create`; teste de que o Membro semeado não cria gatilho e de que o `mayTurn` de `trigger-requests` respeita o perfil de quem pede. |

Pela observação, a spec não prevê migração nem compatibilidade com instalações existentes (Q271 fica: dados antigos do Cloud ignorados, sem leitura).

A fronteira fica vazia; falta o usuário confirmar o entendimento.

## Confirmação

2026-12-14: “Confirmo”, ao entendimento (catálogo de recursos externos no modo servidor, negado por padrão; concessão a perfil pela interseção de quem pede e do dono, a unidade com herança para baixo, a bot; quem cria e concede por nível; conexão pessoal só na conversa privada; gatilhos por `webhooks.create` com o admin concedendo o tipo a perfis, sem o desconto; fora as ferramentas próprias e os conectores de rede, 2026-12-14-25; ADR 0015 e duas mudanças, 12a e 12b; ADR e spec escritas durante a execução da 2026-12-13-11, pela Q275).
