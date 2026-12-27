# Identidade e acesso

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `identidade-e-acesso` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Responde quem está fazendo cada requisição, como provou isso e o que pode fazer. Hoje é dono das sessões e dos tokens do `identity.db`, do portão de autenticação das rotas, da auditoria de ações de admin, das contas com senha, dos convites, da verificação por e-mail, dos perfis e permissões e do próprio `identity.db`. Nasceu da [ADR 0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), que reuniu aqui unidades de Servidor e conversas e de Integrações e serviços auxiliares.

**Um modo só.** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), o modo servidor é o único: a identidade é sempre a do `identity.db`, e a permissão vem só da pessoa. A mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md) já tirou do código o pareamento por código, as sessões locais (`server/sessions.ts`), o login por código do modo local, a confiança de loopback (`resolveLoopbackTrust`) e a confiança `service`; a partida recusa sem `DMZ_PUBLIC_URL` `https:` e recusa `DMZ_LOOPBACK_TRUST` e `DMZ_DESKTOP_PARENT` (`server/identity/server-mode.ts`). Ainda restam, e o texto abaixo marca onde: os escopos `admin` e `client` (agora derivados das permissões do perfil), algumas rotas de pareamento declaradas `off` na tabela, os contratos `shared/pairing-*.ts` (usados pelo QR do telefone) e a lista de e-mails `signIn` de `config.json`.

Fica fora:
- o acesso a cada recurso (quem usa cada bot, quem lê cada conversa, dono do bot), que é de [Servidor e conversas](../servidor-e-conversas/context.md) e consulta esta área para saber quem é a pessoa;
- as telas, de [Interface e desktop](../interface-e-desktop/context.md);
- o sandbox dos bots e o egress-gate, de [Provedores e ferramentas](../provedores-e-ferramentas/context.md);
- provisionamento, imagens e `deploy/`, de [Distribuição e operação](../distribuicao-e-operacao/context.md).

Um arquivo listado neste charter vence o prefixo de outra área.

A fronteira com Servidor e conversas: esta área diz **quem** é a pessoa e **o que o perfil dela permite**, e guarda a tabela de rotas, a pergunta `may()` e o diretório de pessoas; Servidor e conversas diz o que cada **recurso** exige além do mínimo da tabela (o bot, a conversa, o campo alterado) e o que cada stream de eventos recebe.

Destino dos módulos deixados pela [ADR 0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), pela [spec da 08](specs/2026-12-13-autorizacao.md):

| Módulo | Destino | Mudança |
| --- | --- | --- |
| `server/team-people.ts` | Retirado; as pessoas vêm do `identity.db`, por `server/identity/people-directory.ts` | 2026-12-13-04 |
| `server/workspace-people.ts` | Absorvido em `server/identity/workspace-requester.ts`, com a pessoa pela chave | 2026-12-13-04 |
| `server/cli-pairing.ts` | Retirado com o pareamento pela 2026-12-14-26 | — |
| `server/workspace-backup*` | Retirado com o modo local pela 2026-12-14-26 (passo 4a.3). Não há backup dentro do app; `deploy/update.sh` copia a pasta de dados inteira | 2026-12-13-04 |
| `server/workspace-banner.ts` | Fica; exige `server.manage` | 2026-12-12-08 |
| `server/team-backup*`, `team-library*`, `team-manifest`, `team-templates` | Ficam; exigem a permissão da tabela | 2026-12-12-08 |
| `server/team-memory*`, `team-mentions`, `team-presence`, `team-setup-requests` | Ficam em Servidor e conversas, que lhes entrega a pessoa do `identity.db` pela chave | 2026-12-13-04 |
| `server/team-connections` | Fica em Servidor e conversas, ainda ligado só ao Cloud; as conexões por pessoa são da mudança ao lado | 2026-12-13-12 |
| `server/team-computers.ts` | Fica; exige `bots.trust` | 2026-12-12-08 |
| `server/team-move-in`, `team-slack`, `team-tiers`, `team-welcome`, `team-coordination-rules` | Retirados: só servem ao Cloud | 2026-12-13-06 |

## Linguagem e invariantes

- **Sessão:** credencial de um navegador ou dispositivo da pessoa, com prazo e escopos `admin` ou `client` derivados das permissões do perfil, guardada no `identity.db` (`server/identity/sessions.ts`, `server/identity/session-record.ts`). Não há mais sessão local nem `server/sessions.ts`.
- **Pareamento (resto):** o código de uso único do modo local saiu; ficam `shared/pairing-code.ts` e `shared/pairing-link.ts`, usados pelo QR do telefone (`src/lib/companion-pairing.ts`), e as rotas `/api/auth/pair`, `/api/pair` e `/api/auth/pairing/*` aparecem na tabela como `off` (`server/identity/route-permissions.ts`).
- **Login:** senha e código por e-mail, enviado pelo SMTP do servidor (`DMZ_SIGNIN_SMTP_URL`), em `/api/identity/*` (`server/identity/sign-in.ts`, `server/sign-in-mail.ts`). O login por código que virava sessão local saiu.
- **Sem confiança de loopback:** nenhum chamador vale como `owner` ou `service` pelo endereço de origem; só a sessão de pessoa ou o bearer do turno ([ADR 0012](../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md)). `resolveLoopbackTrust` saiu de `server/request-auth.ts`.
- **Endereço interno:** só quem tem `agents.network` libera, troca ou retira um endereço, na tela ou pelo cartão que o agente mostra na conversa privada de quem pediu; automação não libera. O turno que atende um pedido vindo por ligação entre agentes, ou pela API do bot sem agir como o dono, não alcança endereço interno ([ADR 0031](../../architecture/decisions/0031-enderecos-internos-na-carga-de-dados.md)).
- **Escopos:** `admin` e `client` são derivados das permissões do perfil (`scopesForPermissions`). O portão é a tabela de rotas; `requiredScope()` e `CLIENT_ALLOW` já não o decidem (`CLIENT_ALLOW` só é citado em comentários da tabela).
- **Chave da pessoa:** `p_` mais 22 caracteres do hash do id do `identity.db`; não muda com o e-mail nem com a desativação, e todo dado por pessoa é gravado com ela. (`server/person-key.ts`; [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)).
- **Diretório de pessoas:** o que os outros contextos sabem de uma pessoa do modo servidor: chave, nome, e-mail, estado e se gerencia bots. É consultado a cada chamada, sem cache (`server/identity/people-directory.ts`).
- **Modo servidor:** o único modo. A partida só aceita `DMZ_MODE` ausente ou `server` e exige `DMZ_PUBLIC_URL` com `https:` (`startRefusal` em `server/identity/server-mode.ts`). O servidor não trata a máquina como dona: toda requisição precisa de sessão de pessoa, e quem manda é `identity.db`. Uma instalação que entrou no modo servidor não volta ao estado anterior à 07.
- **Pessoa:** e-mail, senha (`scrypt`), estado (`invited`, `active`, `disabled`) e um perfil (`server/identity/people.ts`). O papel `owner` marca só o dono; para as demais pessoas o valor `member` é gravado e não é lido.
- **Permissão:** um dos 20 identificadores de `shared/identity/permissions.ts`, doze administrativos, sete de uso e um do próprio agente (`mandate.own`, que todo perfil tem de fábrica, também os novos, e pode perder; não exige código por e-mail e não vai em token de script). A empresa combina, não cria. Conversar, ver os bots disponíveis e cuidar da própria conta não são permissões.
- **Perfil:** conjunto de permissões mais a regra do código por e-mail. Há três de fábrica, `owner` (fixo, com tudo, só a linha de comando o concede), `admin` e `member` (editáveis, não excluíveis), e até 50 perfis da empresa (`server/identity/profiles.ts`).
- **Grupo** (`unit` no código, porque `group` é a sala): árvore de grupos com rótulo livre, vários no topo, até 5 níveis, 500 grupos e 2.000 pessoas por grupo; cada pessoa é membro ou responsável, e cada grupo tem no máximo um bot coordenador (`server/identity/org.ts`; [ADR 0014](../../architecture/decisions/0014-modelo-da-organizacao.md)). Quem gerencia um grupo ou um bot é respondido por `server/identity/manages.ts`. As rotas `/api/org` e a dupla `list_team_setup`/`propose_team_setup` leem e mudam os grupos (`server/host/org-host.ts`, `server/org-setup-requests.ts`): no agente, com a autoridade de quem pediu, na hora com desfazer, salvo dar acesso e arquivar, que pedem o sim da pessoa; sem pessoa, recusa, registro e aviso. Grupo com bots e sem membros não perde o último responsável ativo, nem rebaixando-o a membro. Grupo sem responsável ativo, nele ou acima, avisa quem tem `org.manage`; o que nunca teve responsável avisa só quando tem bots, na partida e quando uma conta muda. A tela é Settings → Grupos (`src/identity/GroupsPage.tsx`). Gerencia um bot quem tem `bots.manage` ou é responsável ativo do grupo dele ou de um acima, nunca o DmzBot pessoal (`server/bot-responsibility.ts`, `server/host/bot-manages.ts`): a ficha, a configuração (também pelo agente) e apagar; não as conversas de outros, quem pode usar, setor, dono, nem o que pede `bots.trust`. O dono apaga o próprio bot sem permissão só enquanto ninguém mais depende dele: conversa ou memória de outra pessoa; sala, rotina, webhook, gatilho de app ou canal de entrada que aponte para o bot; ligação entre agentes, não encerrada, pedida ou concedida por outra pessoa; ou a coordenação de um grupo (`server/host/bot-delete-refusal.ts`). Apagar o bot, por quem pode, também o tira da coordenação. `PUT /api/bots/:id/unit` põe o bot num grupo, e então as pessoas dele o usam e leem as conversas compartilhadas: membro no nível padrão do grupo, responsável (também dos de cima) editando (`server/unit-access.ts`). Pelo agente, `move_bot` em `propose_team_setup` faz o mesmo, com cartão quando dá acesso. Na tela, o grupo do bot se escolhe em Grupos, no painel do bot e ao criar um bot; dar acesso pede confirmação. Pausa, habilidade e memória de equipe também são do grupo: quem gerencia o grupo o pausa, e a pausa desce aos grupos de baixo e recusa trabalho por todos os caminhos (`server/host/bot-holds.ts`); habilidade da biblioteca dada a um grupo e memória de equipe valem só para os bots do próprio grupo, com a mesma autoridade do departamento (`server/department-skills.ts`, `server/team-memory.ts`). O computador da equipe e o uso de um bot em grupo são os do próprio grupo (`server/team-computers.ts`, `server/usage-attribution.ts`). Um grupo se salva como modelo de equipe só com os bots dele; importado por quem tem `org.manage`, o modelo vira um grupo novo na raiz, com essa pessoa como responsável; o brief vira o contexto dele, e o líder, o coordenador, só com a confirmação de quem importa ([ADR 0033](../../architecture/decisions/0033-coordenador-herda-o-chefe-e-importacao-com-confirmacao.md)), e nada mais do arquivo além do nome escolhe algo (`server/host/org-setup-host.ts`). O responsável vê os controles do bot (`yourManage` na cópia dele), menos o que passa do bot (2026-12-13-11).
- **Coordenador do grupo:** o bot que lidera os bots do próprio grupo e dos de baixo (`server/unit-lead.ts`, [ADR 0033](../../architecture/decisions/0033-coordenador-herda-o-chefe-e-importacao-com-confirmacao.md)): configura-os pelas ferramentas de gestão, ouve os incidentes deles, passa o nível de aprovação da conversa ao trabalho que delega dentro do ramo, fecha conversas que um colega abriu em outro e lidera a meta de sala sem responsável. Onde o motor não adia ferramentas, ele não recebe `create_bot`, `manage_room` nem `list_team_library`: cria pelo `propose_team_setup` e gere salas pela tela. Fora do ramo, nada muda. É escolhido na tela do grupo por quem o gerencia.
- **Alcance entre grupos:** um ajuste da instalação, de `org.manage`, pela tela Grupos ou pela conversa: livre, só entre coordenadores (padrão) ou nunca (`server/unit-wall.ts`, `server/unit-reach.ts`). O coordenador alcança o próprio grupo e os de baixo em qualquer valor; uma ligação explícita entre agentes continua valendo.
- **Sala do grupo:** nasce ao ser aberta na tela do grupo, tem só os bots do próprio grupo, e o servidor mantém participantes e nome. Leem os membros do grupo e os responsáveis dele e dos de cima, na hora (`server/unit-rooms.ts`).
- **Contexto do grupo:** texto da organização que quem gerencia o grupo escreve e que os bots dele e dos grupos abaixo leem no prompt (`server/unit-context.ts`); o agente só propõe: a pessoa lê o texto inteiro no cartão e confirma, e sem pessoa na conversa é recusado. Cada texto substituído fica numerado no histórico, e quem gerencia volta à versão anterior.
- **Padrões de bot novo do grupo:** o que um bot criado no grupo começa tendo (modelo, nível de aprovação, instruções e perfil de capacidades), herdado dos grupos acima. Nunca ferramentas nem conectores. O agente lê e propõe os padrões (`get_group_defaults`, `set_group_defaults`), sempre com cartão, e sem pessoa na conversa é recusado.
- **Entrar num grupo pergunta antes:** mover ou criar um bot num grupo, ou um grupo dentro de outro, nomeia os recursos da empresa que os bots passam a receber, na tela e no cartão do agente; sem conseguir lê-los, a tela não pergunta nem move (`server/routes/bot-unit.ts`, `server/org-setup-requests.ts`, [ADR 0025](../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md)).
- **Permissão efetiva:** a do perfil, lida do banco a cada requisição, sem desconto. `webhooks.create` abre gatilhos (webhook, evento de app, canal de entrada, API do bot); ligar ou redirecionar um deles exige também o nível “editar” no bot que ele acorda (`server/host/automation-authority.ts`, `server/host/event-channel-view.ts`; 2026-12-13-12). A chave da API do bot é de quem a criou e pausa como as demais (chamada recusada com 423, chave guardada, aviso na caixa de entrada) enquanto essa pessoa está inativa, sem `webhooks.create` ou sem acesso ao bot; volta com o acesso, ou quando quem tem a permissão e edita o bot a assume no card (`server/bot-api-host.ts`; 2026-12-27-02).
- **Autoridade das automações:** rotina, webhook, evento de app e canal de entrada pausam quando a pessoa deles é desativada ou perde a permissão ou o acesso ao bot, e as execuções em andamento ou esperando em nome dela são canceladas, com o turno interrompido; um turno que alguém digitou na mesma conversa segue (`server/host/automation-authority.ts`, `server/routine-stops.ts`; [ADR 0012](../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md); 2026-12-27-42).
- **Mandato e permissões** ([ADR 0021](../../architecture/decisions/0021-mandato-das-automacoes.md)): o mandato de uma automação nunca concede. Marcar classes de ação ou liberar comandos para o que roda sozinho exige `bots.trust` do responsável; sem ela, ele só escolhe o que fazer com o que fica de fora. Perdida a permissão, as ações passam a ser recusadas sem pausar a automação (`server/host/mandate.ts`).
- **“Sempre permitir” é de quem edita o bot** (2026-12-27-36): a lista de ferramentas e as regras de comando são do bot e valem nos turnos de todos, então só quem tem o nível “editar” grava nelas, pelo cartão (`server/routes/bot-settings.ts`, `server/routes/bot-messages.ts`) ou pelas regras de comando (`server/host/bot-access-gate.ts`, que além disso pedem `bots.trust`). Para quem só conversa, um “sempre” vale como permitir uma vez, sem gravar e sem falhar o turno, e a web não oferece o botão. A permissão de um servidor que cada pessoa conecta (`own-tool:`) é da própria pessoa e continua com ela.
- **Delegação:** ninguém além do dono atribui, edita ou alcança mais do que tem; ninguém muda o próprio perfil ou estado; sempre sobra alguém além do dono com `people.manage` e `profiles.manage`; nenhuma rota alcança o dono (`server/identity/delegation.ts`).
- **Tabela de rotas e portão:** `server/identity/route-permissions.ts` liga cada método e caminho a uma regra (`public`, `account`, `base`, `turn` das rotas do próprio bot, permissões, `off`); `route-gate.ts` nega o que não está nela, também para o dono ([ADR 0010](../../architecture/decisions/0010-portao-de-permissoes-por-rota.md)). A linha marcada `ownerToo` (o setup de um bot: memória base, SOUL, skills, histórico, prompt, visão geral, atividade, avatar, pastas) passa também o dono do bot, sem a permissão; quem confere o dono é `server/host/bot-owner-gate.ts`, na hora, e ele tira da resposta o que é de conversa de outra pessoa. As decisões da atividade de um bot só saem de conversas que o leitor vê, também com `bots.manage` (2026-12-17-25); as que não são de conversa nenhuma saem para quem lê a atividade, sem o texto para quem o registro não aponta como autor, e as de conversa que o servidor não atribui a ninguém, para ninguém. A mesma marca deixa quem criou uma sala apagá-la sem `server.manage`. A linha marcada `managerToo` passa também o responsável do grupo do bot, conferido no portão e de novo no mesmo gate. No modo servidor, entrar e sair do nível de aprovação "Custom" por HTTP exige `bots.trust` (`mayMoveCustom`), com registro na atividade administrativa; o turno de um bot não tem sessão e nunca o muda. Depois do limite de um provedor, continuar e tentar de novo são de quem vê a conversa e a pediu, é dono do bot ou a tem só para si, ou de `providers.manage`; um membro lê só o que está bloqueado e até quando.
- **`may(auth, permissão)`:** a pergunta que o código faz; responde só pelas permissões da pessoa (`server/request-auth.ts`), e o turno de um bot não tem nenhuma. O escopo `admin` só existe para quem tem as onze permissões administrativas, e não dá leitura de conversas.
- **Verificação por e-mail:** código de 6 dígitos preso a um desafio; obrigatória para quem tem alguma permissão administrativa, e para os demais conforme a regra do perfil ou a exceção da pessoa (`server/identity/challenges.ts`, `mfa-policy.ts`).
- **Reautenticação:** senha (e código) feitos nos últimos 10 min na mesma sessão, exigidos pelas ações do catálogo `shared/identity/sensitive-actions.ts` (`server/identity/reauth.ts`).
- **Link público de página:** torná-la pública, renovar ou aumentar a validade é da dona da página com `publish.create`, pela própria sessão de navegador (token, credencial de operador e turno de bot não confirmam); no mandato de uma automação, só o responsável, com a mesma permissão. Ligar a chave e tirar o link de qualquer pessoa é de quem tem "Gerenciar o servidor". O visitante de `/p/` não tem sessão e a rota não lê nem grava cookie ([ADR 0026](../../architecture/decisions/0026-link-publico-de-paginas.md)).
- **Log de rotas:** não escreve segmentos variáveis do caminho; a regra é por posição (`server/request-context.ts`).
- **Link de uso único:** convite, redefinição, desbloqueio, confirmação de e-mail e configuração inicial; o token vai no fragmento da URL e volta por `POST` (`server/identity/links.ts`).
- **Fim de sessão:** o motivo de cada encerramento e as cópias removidas, que uma nova troca de código não reverte (`shared/session-end.ts`, `server/identity/session-record.ts`).

Invariantes:

- Sessões e códigos guardam só o sha256 do token (`server/identity/sessions.ts`).
- O único cookie que abre uma sessão de pessoa é `__Host-dmz_session` (`server/request-auth.ts`); o mesmo token sob outro nome não vale nada. O servidor só o grava na entrada, com a validade máxima da sessão, e não o renova a cada pedido.
- Ninguém recebe confiança por vir de loopback: um navegador nunca a recebe.
- Uma sessão da extensão do Chrome (a que está presa a uma instalação) nunca é admin: `server/request-auth.ts` a reduz ao escopo `client`.
- A remoção de uma cópia de DmzBot persiste; só um login novo a desfaz (`shared/session-end.ts`, `server/identity/sessions.ts`).
- A auditoria não grava valores sensíveis e não envia nada para fora (`server/admin-activity.ts`).
- A Atividade do servidor também registra o Cofre (segredos, logins e gerenciadores de senhas) e o setup de um bot (memória, instruções e skills), com o id e o nome do item e o que mudou, nunca o valor nem o texto (`server/admin-audit-items.ts`). Segredo ou login da própria pessoa e o DmzBot pessoal dela não deixam linha.
- No modo servidor, quem tem permissão administrativa só entra com senha e código por e-mail e não recebe link de redefinição por e-mail; o SMTP é obrigatório e a configuração inicial só termina com ele testado.
- O link de redefinição gerado por um admin e o link de convite vão por e-mail para a pessoa; o admin só os recebe quando o envio falha (`server/identity/recovery.ts`, `server/identity/onboarding.ts`), porque com eles se entra como a pessoa.
- Nenhuma rota `/api` responde sem regra declarada (catraca `scripts/testing/route-permission-ratchet.test.ts`), e a lista das checagens de escopo `admin` só diminui (`scripts/testing/admin-scope-ratchet.test.ts`; restam 4 checagens em 3 arquivos, com o motivo de cada).
- Definir um programa que roda na máquina do servidor (executável de provedor, MCP por comando) exige `bots.trust` além da permissão da área.
- Mudar o perfil de uma pessoa encerra as sessões, tokens, códigos e links dela; mudar as permissões de um perfil vale na requisição seguinte e corta os streams de quem está nele.
- Um token de script pode só o que a pessoa escolheu entre as permissões de uso do perfil dela, e nunca mais que o perfil atual.
- Um convite ou link pendente só vale se quem o criou continua ativo e ainda poderia criá-lo.
- No modo servidor, senhas, códigos e tokens existem só como hash; nenhuma resposta pública distingue e-mail desconhecido, conta desativada, bloqueada ou senha errada.
- Nenhum módulo fora de `server/identity/` abre o `identity.db`; os demais perguntam ao diretório de pessoas.
- A auditoria de identidade é uma cadeia de hash (tabela `audit` do `identity.db`) verificável por `dmzbot identity audit verify`, com 12 meses de retenção (`server/identity/audit.ts`).
- Uma redefinição de senha encerra sessões e tokens da pessoa e bloqueia as ações sensíveis por 24 h.
- “Encerrar sessões” e “exigir troca de senha”, feitas por um admin, também revogam os tokens de script da pessoa; enquanto a troca está pendente, nenhum token de script dela é aceito.

## Dados e segurança

Possuídos, em `~/.dmzbot` ou `DMZ_DATA_DIR`:

- `admin-activity/`, NDJSON mensal com modo 0600 (`server/admin-activity.ts`);
- `identity.db` (`node:sqlite`, **versão 5**): pessoas, senhas, dispositivos, sessões, tokens de script, desafios, links, limites de tentativa, SMTP, perfis e permissões (`profiles`, `profile_permissions`, `people.profile_id`, `script_tokens.permissions`) e a cadeia de auditoria (`server/identity/db.ts`). A versão 3 somou a credencial de operador da CLI (`operator_credentials`) e a 4, a tabela `agent_links` das ligações entre agentes ([ADR 0023](../../architecture/decisions/0023-ligacoes-entre-agentes.md)), aberta só por `server/identity/agent-links.ts`; as regras de quem concede ficam em `server/agent-links/`, e ainda nenhum alcance nem tela as usa. As migrações são aditivas, feitas na primeira partida; a build anterior recusa o arquivo novo. Permissão desconhecida no banco é ignorada na leitura e preservada na gravação. O backup do servidor é da 09. A versão 5 acrescenta `org_units`, `org_unit_people`, `org_coordinators` e `org_version` e dá `org.manage` ao administrador e a todo perfil que tinha todas as permissões administrativas.

Consumidos:
- a lista de quem pode entrar (`signIn.admins` e `signIn.members` em `config.json`, ou `DMZ_SIGNIN_EMAILS` e `DMZ_SIGNIN_MEMBER_EMAILS`, que vencem enquanto o servidor roda; `server/sign-in-env.ts`, `signInListsOf` em `server/admin-activity.ts`). É resto do modo local: o primeiro dono nasce só por `dmzbot owner create`, e as demais pessoas por convite.

As credenciais de SMTP são só de escrita, também as guardadas no `identity.db`.

Riscos abertos, com dono:
- o auth do turno de um bot é próprio (`{ kind: "turn" }`, sem escopo nem confiança, recusado fora de `/api/internal/`; 2026-12-14-26, passo 4a.1, fechando [#turno-com-trust-service](../../changes/decisions.md#turno-com-trust-service)). Onde um código pergunta só "não é sessão?", ainda trataria o turno como um chamador de confiança: quem impede é o portão. O shell de um bot não é chamador de loopback nem de `service` (2026-12-13-05, Tarefa 4);
- quem tem `bots.trust` pode chegar aos arquivos do servidor onde o operador desliga a caixa (`DMZ_BOT_BOX=0`); sem isso ela é obrigatória, e onde não parte nenhum programa de bot roda (2026-12-14-27).
Nenhuma instalação vai à internet antes da 2026-12-14-28 e da 2026-12-12-09.

## Contratos e relações

- **Portão de autenticação:** `server/index.ts` chama `server/request-auth.ts` antes de percorrer a tabela de rotas; no modo servidor ele consulta `route-gate.ts`, inclusive num upgrade de WebSocket. O resultado vai para o handler no `RouteContext.auth`, com a pessoa, o perfil e as permissões (`RequestAuth.principal`). O handler pode exigir mais que a tabela, nunca menos.
- **Rotas** (os módulos ficam em `server/routes/`, que é de Servidor e conversas):
  - `/api/auth/session`, `/api/auth/stream-ticket`, `/api/auth/logout` e `/api/auth/sessions` em `server/index.ts` e `server/routes/identity-me.ts` (a sessão e o logout do navegador);
  - `/api/org*` em `server/routes/org.ts`: toda pessoa ativa lê a árvore; criar, mudar e arquivar pede `org.manage`; o contexto de um grupo, ler e escrever, só quem o gerencia; quem muda as pessoas de um grupo é respondido por `server/identity/org.ts`;
  - `/api/identity/*` (modo servidor) em `server/routes/identity-*.ts`: entrar, código, recuperação, links, convites, pessoas, perfis, política, SMTP, dispositivos, tokens, reautenticação e auditoria (filtros por pessoa, tipo e período); as páginas públicas `/convite`, `/redefinir`, `/desbloquear`, `/confirmar` e `/configurar` e a lista de rotas públicas ficam em `server/identity/route-permissions.ts`, e os cabeçalhos (CSP mínima, sem cache, `no-referrer`) em `server/identity/http-guard.ts`.
- **Linha de comando:** `dmzbot owner create | recover`, `dmzbot identity audit verify` e `dmzbot identity sessions revoke --all` (encerra todas as sessões, usado pelo restore do backup do host, 2026-12-12-09), rodados no próprio servidor (`server/identity/cli.ts`).
- **Credencial de operador:** `dmzbot team apply` e `team export` rodam no modo servidor só dentro do contêiner, com `--as EMAIL` obrigatório; a pessoa precisa estar ativa e ter `bots.manage` (e `providers.manage` se o arquivo grava motores). A credencial dura 10 minutos, vale uma execução, fica só como hash no `identity.db` e nunca passa por argv, ambiente, log nem saída. Cada execução grava `team.applied` ou `team.exported` na auditoria (pessoa e contagens, nunca conteúdo). Token de script não serve a esses comandos.
- **Contratos em `shared/`:** `shared/identity/` (tipos, catálogo de permissões, eventos de auditoria e catálogo de ações sensíveis), `pairing-code.ts`, `pairing-link.ts` (usados no pareamento por QR do telefone, em Integrações e serviços auxiliares), `passkey-wall.ts`, `session-device.ts` e `session-end.ts`.
- **Descritor:** `/.well-known/dmzbot/environment` informa `emailSignIn` e, no modo servidor, `capabilities.identity` aos clientes (`server/environment.ts`).
- **Eventos:** nenhum evento de runtime próprio. A auditoria é gravada na mesma transação que a causa (`profile.created`, `profile.changed`, `profile.deleted`, `person.changed` com o perfil). O aviso aos clientes usa o `broadcast` `{ type: "identity", reason }` de `server/index.ts`, com o motivo `profiles`.
- **Interface** (em `src/identity/`, janela de Configurações, também no modo Simple): páginas Pessoas (`people.manage`), Perfis (`profiles.manage`, com o editor na própria página) e Auditoria (`audit.view`, com filtros; só a Atividade do servidor exporta CSV). O que a pessoa não pode usar não aparece; o link direto para uma página sem permissão diz que não há acesso, e um 403 ou o aviso do servidor recarrega `/api/identity/me`.
- **Diretório para os outros contextos:** `people` do serviço de identidade (`server/identity/service.ts`), usado por Servidor e conversas para dono, acesso, menções, presença e nomes.
- **Consumidores:** a interface (`src/lib/session.ts`, `src/components/PeopleSection.tsx`, `src/identity/` e a página Segurança) e o CLI (`server/identity/cli.ts`). O desktop, que mandava o cabeçalho de dono, saiu pelo passo 6 da 2026-12-14-26; `src/pair/` e `server/cli-pairing.ts` também já não existem.

## Operação e implementação

Pontos de entrada:
- `server/request-auth.ts` (531 linhas);
- `server/identity/sessions.ts` (as sessões do `identity.db`);
- `server/admin-activity.ts` (452 linhas).

Testes ao lado do código, entre eles `server/identity/*.test.ts`, `server/identity/routes.e2e.test.ts`, `server/identity/authorization.e2e.test.ts`, `server/identity/per-person.e2e.test.ts`, `server/request-auth.e2e.test.ts`, `server/session-credentials.e2e.test.ts` e `server/identity/admin-activity.e2e.test.ts`. A verificação usa a [fixture isolada](../../verification/README.md); o passo a passo do modo servidor está em [identity.md](../../verification/identity.md), e o checklist ASVS em [asvs-l2.md](asvs-l2.md).

Dívida conhecida:
- Os escopos `admin` e `client` e as poucas checagens de escopo que restam (as da lista de `admin-scope-ratchet`) ainda existem no código; a ADR 0016 manda tirá-los (2026-12-14-26, passo 4b.4).
- O código novo da área vai para `server/identity/` e `shared/identity/`.

## Trabalho vigente e índices

- ADR transversal: [0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md).
- Registro do grilling: [2026-12-12-07](../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md).
- Mudança 2026-12-12-07: [spec](specs/2026-12-12-identidade.md) e [plano](plans/2026-12-12-identidade.md) aprovados; implementada no PR 9.
- Mudança 2026-12-12-08: [spec](specs/2026-12-13-autorizacao.md), [plano](plans/2026-12-13-autorizacao.md) e [ADR 0010](../../architecture/decisions/0010-portao-de-permissoes-por-rota.md).
- Mudança 2026-12-13-04, de Servidor e conversas: [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) e [spec](../servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md).
- Mudança 2026-12-14-26, de Servidor e conversas (retirar o modo local, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). O pareamento, as sessões locais, o loopback confiável e a confiança `service` já saíram; falta tirar os escopos.

<!-- unidades: server/identity/ shared/identity/ server/sign-* server/request-auth.ts server/person-key.ts server/admin-activity.ts server/admin-audit-plan.ts server/admin-audit-items.ts shared/pairing-code.ts shared/pairing-link.ts shared/passkey-wall.ts shared/session-device.ts shared/session-end.ts -->
