# Identidade e acesso

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `identidade-e-acesso` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Responde quem está fazendo cada requisição, como provou isso e o que pode fazer. Hoje é dono das sessões e dos tokens, do pareamento de dispositivos e do login por código de e-mail (os dois do modo local, que sai pela 2026-12-14-26), do portão de autenticação das rotas, da auditoria de ações de admin e, no modo servidor, das contas com senha, dos convites, da verificação por e-mail, dos perfis e permissões e do `identity.db`. Nasceu da [ADR 0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), que reuniu aqui unidades de Servidor e conversas e de Integrações e serviços auxiliares.

**Um modo só (em curso).** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), o modo servidor é o único: a identidade é sempre a do `identity.db`, e a permissão vem só da pessoa. Saem pela mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md), e ainda estão no código até os passos indicados: o pareamento, as sessões locais (`server/sessions.ts`), o login por código antigo e a lista de e-mails (passo 4a); o loopback confiável, a confiança `service`, os escopos `admin` e `client` e o atalho do CLI do dono (passo 4b). O que este charter descreve do modo servidor vale hoje; onde um item é do modo local, o texto marca a saída.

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
| `server/cli-pairing.ts` | Fica em Distribuição e operação, só no modo local; sai com ele pela 2026-12-14-26 (passos 4a e 5) | — |
| `server/workspace-backup*` | Retirado com o modo local pela 2026-12-14-26 (passo 4a.3). Não há backup dentro do app; `deploy/update.sh` copia a pasta de dados inteira | 2026-12-13-04 |
| `server/workspace-banner.ts` | Fica; exige `server.manage` | 2026-12-12-08 |
| `server/team-backup*`, `team-library*`, `team-manifest`, `team-templates` | Ficam; exigem a permissão da tabela | 2026-12-12-08 |
| `server/team-memory*`, `team-mentions`, `team-presence`, `team-setup-requests` | Ficam em Servidor e conversas, que lhes entrega a pessoa do `identity.db` pela chave | 2026-12-13-04 |
| `server/team-connections` | Fica em Servidor e conversas, ainda ligado só ao Cloud; as conexões por pessoa são da mudança ao lado | 2026-12-13-12 |
| `server/team-computers.ts` | Fica; exige `bots.trust` | 2026-12-12-08 |
| `server/team-move-in`, `team-slack`, `team-tiers`, `team-welcome`, `team-coordination-rules` | Retirados: só servem ao Cloud | 2026-12-13-06 |

## Linguagem e invariantes

- **Sessão:** credencial de um dispositivo ou navegador, com escopos `admin` ou `client`, prazo e origem (pareamento, login por e-mail, token de script) (`server/sessions.ts`). As sessões locais e `server/sessions.ts` saem pela 2026-12-14-26 (passo 4a); fica a sessão do `identity.db`.
- **Pareamento:** código de uso único que vira sessão num dispositivo (`server/pairing-*.ts`, `shared/pairing-code.ts`, `shared/pairing-link.ts`). Sai pela 2026-12-14-26 (passo 4a).
- **Login por e-mail:** código enviado pelo SMTP do servidor (`DMZ_SIGNIN_SMTP_URL`), que vira uma sessão local (`server/account-signin.ts`, `server/sign-in-*.ts`). É o login do modo local e sai pela 2026-12-14-26 (passo 4a); no modo servidor o login é por senha e código (`/api/identity/*`).
- **Confiança de loopback:** um chamador local vale como `owner` ou `service` (`resolveLoopbackTrust` em `server/request-auth.ts`). Sai pela 2026-12-14-26 (passo 4b); no modo servidor já não vale ([ADR 0012](../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md)).
- **Escopo exigido (modo local):** `requiredScope()` devolve `client` para os caminhos de `CLIENT_ALLOW` e `admin` para os demais (`server/request-auth.ts`). No modo servidor o portão é a tabela de rotas. `requiredScope()` e os escopos saem pela 2026-12-14-26 (passo 4b.4).
- **Chave da pessoa:** `p_` mais 22 caracteres do hash do id do `identity.db`; não muda com o e-mail nem com a desativação, e todo dado por pessoa é gravado com ela. Fora do modo servidor deriva do e-mail ou da sessão, e essa derivação sai com o modo local (2026-12-14-26) (`server/person-key.ts`; [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md)).
- **Diretório de pessoas:** o que os outros contextos sabem de uma pessoa do modo servidor: chave, nome, e-mail, estado e se gerencia bots. É consultado a cada chamada, sem cache (`server/identity/people-directory.ts`).
- **Modo servidor:** `DMZ_MODE=server`. Pela ADR 0016 é o único modo: `DMZ_MODE` sai como interruptor no passo 4b e a partida passa a recusar sem `DMZ_PUBLIC_URL` `https:`. O servidor deixa de tratar a máquina como dona: toda requisição precisa de sessão de pessoa, e quem manda é `identity.db` (`server/identity/server-mode.ts`). Uma instalação que entrou no modo servidor não volta ao estado anterior à 07.
- **Pessoa:** e-mail, senha (`scrypt`), estado (`invited`, `active`, `disabled`) e um perfil (`server/identity/people.ts`). O papel `owner` marca só o dono; para as demais pessoas o valor `member` é gravado e não é lido.
- **Permissão:** um dos 18 identificadores de `shared/identity/permissions.ts`, onze administrativos e sete de uso. A empresa combina, não cria. Conversar, ver os bots disponíveis e cuidar da própria conta não são permissões.
- **Perfil:** conjunto de permissões mais a regra do código por e-mail. Há três de fábrica, `owner` (fixo, com tudo, só a linha de comando o concede), `admin` e `member` (editáveis, não excluíveis), e até 50 perfis da empresa (`server/identity/profiles.ts`).
- **Permissão efetiva:** a do perfil, lida do banco a cada requisição. Até a 2026-12-13-12, `connections.own` e `webhooks.create` só valem para quem também tem `bots.manage` (`effectivePermissions`).
- **Delegação:** ninguém além do dono atribui, edita ou alcança mais do que tem; ninguém muda o próprio perfil ou estado; sempre sobra alguém além do dono com `people.manage` e `profiles.manage`; nenhuma rota alcança o dono (`server/identity/delegation.ts`).
- **Tabela de rotas e portão:** `server/identity/route-permissions.ts` liga cada método e caminho a uma regra (`public`, `account`, `base`, `turn` das rotas do próprio bot, permissões, `off`); `route-gate.ts` nega o que não está nela, também para o dono ([ADR 0010](../../architecture/decisions/0010-portao-de-permissoes-por-rota.md)). A linha marcada `ownerToo` (o setup de um bot: memória base, SOUL, skills, histórico, prompt, visão geral, atividade, avatar, pastas) passa também o dono do bot, sem a permissão; quem confere o dono é `server/host/bot-owner-gate.ts`, na hora, e ele tira da resposta o que é de conversa de outra pessoa. As decisões da atividade de um bot só saem de conversas que o leitor vê, também com `bots.manage` (2026-12-17-25); as que não são de conversa nenhuma saem para quem lê a atividade, sem o texto para quem o registro não aponta como autor, e as de conversa que o servidor não atribui a ninguém, para ninguém. A mesma marca deixa quem criou uma sala apagá-la sem `server.manage`. No modo servidor, entrar e sair do nível de aprovação "Custom" por HTTP exige `bots.trust` (`mayMoveCustom`), com as recusas do canal do desktop e registro na atividade administrativa; o turno de um bot não tem sessão e nunca o muda. Depois do limite de um provedor, continuar e tentar de novo são de quem vê a conversa e a pediu, é dono do bot ou a tem só para si, ou de `providers.manage`; um membro lê só o que está bloqueado e até quando.
- **`may(auth, permissão)`:** a pergunta que o código faz; no modo local responde como `ownerOrAdmin` (`server/request-auth.ts`), que sai pela 2026-12-14-26 (passo 4b.4); então responde só pelas permissões da pessoa. No modo servidor o escopo `admin` só existe para quem tem as onze permissões administrativas, e não dá leitura de conversas.
- **Verificação por e-mail:** código de 6 dígitos preso a um desafio; obrigatória para quem tem alguma permissão administrativa, e para os demais conforme a regra do perfil ou a exceção da pessoa (`server/identity/challenges.ts`, `mfa-policy.ts`).
- **Reautenticação:** senha (e código) feitos nos últimos 10 min na mesma sessão, exigidos pelas ações do catálogo `shared/identity/sensitive-actions.ts` (`server/identity/reauth.ts`).
- **Link de uso único:** convite, redefinição, desbloqueio, confirmação de e-mail e configuração inicial; o token vai no fragmento da URL e volta por `POST` (`server/identity/links.ts`).
- **Fim de sessão:** o motivo de cada encerramento e as cópias removidas, que uma nova troca de código não reverte (`server/session-ends.ts`, `shared/session-end.ts`).

Invariantes:

- Sessões e códigos guardam só o sha256 do token (`server/sessions.ts`).
- Um navegador nunca recebe confiança de loopback.
- Uma sessão da extensão do Chrome nunca é admin (`server/request-auth.ts:623`). A extensão sai pela 2026-12-14-26 (passo 4a), e a invariante com ela.
- A remoção de uma cópia de DmzBot persiste; só um login novo a desfaz (`server/session-ends.ts`).
- A auditoria não grava valores sensíveis e não envia nada para fora (`server/admin-activity.ts`).
- No modo servidor, quem tem permissão administrativa só entra com senha e código por e-mail e não recebe link de redefinição por e-mail; o SMTP é obrigatório e a configuração inicial só termina com ele testado.
- No modo servidor, nenhuma rota `/api` responde sem regra declarada (catraca `scripts/testing/route-permission-ratchet.test.ts`), e a lista das checagens de escopo `admin` só diminui (`scripts/testing/admin-scope-ratchet.test.ts`); pela 2026-12-14-26 ela chega a zero e a catraca sai (passo 4b.4).
- Definir um programa que roda na máquina do servidor (executável de provedor, MCP por comando) exige `bots.trust` além da permissão da área.
- Mudar o perfil de uma pessoa encerra as sessões, tokens, códigos e links dela; mudar as permissões de um perfil vale na requisição seguinte e corta os streams de quem está nele.
- Um token de script pode só o que a pessoa escolheu entre as permissões de uso do perfil dela, e nunca mais que o perfil atual.
- Um convite ou link pendente só vale se quem o criou continua ativo e ainda poderia criá-lo.
- No modo servidor, senhas, códigos e tokens existem só como hash; nenhuma resposta pública distingue e-mail desconhecido, conta desativada, bloqueada ou senha errada.
- Nenhum módulo fora de `server/identity/` abre o `identity.db`; os demais perguntam ao diretório de pessoas.
- A auditoria de identidade é uma cadeia de hash (tabela `audit` do `identity.db`) verificável por `dmzbot identity audit verify`, com 12 meses de retenção (`server/identity/audit.ts`).
- Uma redefinição de senha encerra sessões e tokens da pessoa e bloqueia as ações sensíveis por 24 h.

## Dados e segurança

Possuídos, em `~/.dmzbot` ou `DMZ_DATA_DIR`:

- o arquivo de sessões, validado por zod e gravado de forma atômica com modo 0600 (`server/sessions.ts`; sai com as sessões locais, 2026-12-14-26, passo 4a);
- `admin-activity/`, NDJSON mensal com modo 0600 (`server/admin-activity.ts`);
- `identity.db` (`node:sqlite`, modo servidor, **versão 2**): pessoas, senhas, dispositivos, sessões, tokens de script, desafios, links, limites de tentativa, SMTP, perfis e permissões (`profiles`, `profile_permissions`, `people.profile_id`, `script_tokens.permissions`) e a cadeia de auditoria (`server/identity/db.ts`). A migração da versão 1 é aditiva, feita na primeira partida; a build anterior recusa o arquivo novo. Permissão desconhecida no banco é ignorada na leitura e preservada na gravação. Fica fora do backup do workspace (`excludedWorkspaceAuthPath`); o backup do servidor é da 09.

Consumidos:
- a lista de quem pode entrar (`signIn.admins` e `signIn.members` em `config.json`, ou `DMZ_SIGNIN_EMAILS` e `DMZ_SIGNIN_MEMBER_EMAILS`, que vencem enquanto o servidor roda; `server/sign-in-env.ts`). A lista sai pela 2026-12-14-26 (passo 4a): o primeiro dono nasce só por `dmzbot owner create`, e as demais pessoas por convite.

As credenciais de SMTP são só de escrita, também as guardadas no `identity.db`.

Riscos abertos, com dono:
- o auth do turno de um bot é próprio (`{ kind: "turn" }`, sem escopo nem confiança, recusado fora de `/api/internal/`; 2026-12-14-26, passo 4a.1, fechando [#turno-com-trust-service](../../changes/decisions.md#turno-com-trust-service)). Onde um código pergunta só "não é sessão?", ainda trataria o turno como o chamador local: quem impede é o portão. No modo servidor o shell de um bot já não é chamador de loopback `service` nem alcança `SERVICE_ALLOW` (2026-12-13-05, Tarefa 4);
- quem tem `bots.trust` pode chegar aos arquivos do servidor até a caixa ser obrigatória na partida: a recusa de partida existe (`server/bot-box/server-mode-box.ts`), mas a partida ainda não a chama, e o resto da 2026-12-13-05 passou à 2026-12-14-28.
Nenhuma instalação vai à internet antes da 2026-12-14-28 e da 2026-12-12-09.

## Contratos e relações

- **Portão de autenticação:** `server/index.ts` chama `server/request-auth.ts` antes de percorrer a tabela de rotas; no modo servidor ele consulta `route-gate.ts`, inclusive num upgrade de WebSocket. O resultado vai para o handler no `RouteContext.auth`, com a pessoa, o perfil e as permissões (`RequestAuth.principal`). O handler pode exigir mais que a tabela, nunca menos.
- **Rotas** (os módulos ficam em `server/routes/`, que é de Servidor e conversas):
  - `/api/auth/pair`, `/api/auth/session`, `/api/auth/stream-ticket` e `/api/auth/logout` em `server/index.ts` (`/api/auth/pair` sai pela 2026-12-14-26, passo 4a);
  - `/api/auth/pairing` em `server/routes/pairing-code.ts` (sai, passo 4a);
  - login por e-mail em `server/routes/email-sign-in.ts` (sai, passo 4a);
  - `/api/identity/*` (modo servidor) em `server/routes/identity-*.ts`: entrar, código, recuperação, links, convites, pessoas, perfis, política, SMTP, dispositivos, tokens, reautenticação e auditoria (filtros por pessoa, tipo e período); as páginas públicas `/convite`, `/redefinir`, `/desbloquear`, `/confirmar` e `/configurar` e a lista de rotas públicas ficam em `server/identity/route-permissions.ts`, e os cabeçalhos (CSP mínima, sem cache, `no-referrer`) em `server/identity/http-guard.ts`.
- **Linha de comando:** `dmzbot owner create | recover`, `dmzbot identity audit verify` e `dmzbot identity sessions revoke --all` (encerra todas as sessões, usado pelo restore do backup do host, 2026-12-12-09), rodados no próprio servidor (`server/identity/cli.ts`).
- **Credencial de operador:** `dmzbot team apply` e `team export` rodam no modo servidor só dentro do contêiner, com `--as EMAIL` obrigatório; a pessoa precisa estar ativa e ter `bots.manage` (e `providers.manage` se o arquivo grava motores). A credencial dura 10 minutos, vale uma execução, fica só como hash no `identity.db` e nunca passa por argv, ambiente, log nem saída. Cada execução grava `team.applied` ou `team.exported` na auditoria (pessoa e contagens, nunca conteúdo). Token de script não serve a esses comandos.
- **Contratos em `shared/`:** `shared/identity/` (tipos, catálogo de permissões, eventos de auditoria e catálogo de ações sensíveis), `pairing-code.ts`, `pairing-link.ts` (também usado no pareamento por QR do telefone, em Integrações e serviços auxiliares; os dois saem com o pareamento, pela 2026-12-14-26, passo 4a), `passkey-wall.ts`, `session-device.ts` e `session-end.ts`.
- **Descritor:** `/.well-known/dmzbot/environment` informa `emailSignIn` e, no modo servidor, `capabilities.identity` aos clientes (`server/environment.ts`).
- **Eventos:** nenhum evento de runtime próprio. A auditoria é gravada na mesma transação que a causa (`profile.created`, `profile.changed`, `profile.deleted`, `person.changed` com o perfil). O aviso aos clientes usa o `broadcast` `{ type: "identity", reason }` de `server/index.ts`, com o motivo `profiles`.
- **Interface** (em `src/identity/`, janela de Configurações, também no modo Simple): páginas Pessoas (`people.manage`), Perfis (`profiles.manage`, com o editor na própria página) e Auditoria (`audit.view`, com filtros; só a Atividade do servidor exporta CSV). O que a pessoa não pode usar não aparece; o link direto para uma página sem permissão diz que não há acesso, e um 403 ou o aviso do servidor recarrega `/api/identity/me`.
- **Diretório para os outros contextos:** `people` do serviço de identidade (`server/identity/service.ts`), usado por Servidor e conversas para dono, acesso, menções, presença e nomes.
- **Consumidores:** a interface (`src/pair/`, `src/lib/session.ts`, `src/components/PeopleSection.tsx` e, no modo servidor, `src/identity/` e a página Segurança), o desktop (cabeçalho de dono, `electron/desktop-server-auth.cjs`; retirado pelo passo 6 da 2026-12-14-26) e o CLI (`server/cli-pairing.ts`). `src/pair/`, o cabeçalho de dono do desktop e o `cli-pairing` saem pela 2026-12-14-26, nos passos 4a a 7.

## Operação e implementação

Pontos de entrada:
- `server/request-auth.ts` (999 linhas);
- `server/sessions.ts` (969 linhas, classe `SessionRegistry`);
- `server/admin-activity.ts` (447 linhas).

Testes ao lado do código, entre eles `server/identity/*.test.ts`, `server/identity/routes.e2e.test.ts`, `server/identity/authorization.e2e.test.ts`, `server/identity/per-person.e2e.test.ts`, `scripts/testing/browser-identity.e2e.test.ts`, `request-auth.e2e.test.ts`, `session-credentials.e2e.test.ts`, `sign-in-code.e2e.test.ts` e `admin-activity.e2e.test.ts`. A verificação usa a [fixture isolada](../../verification/README.md); o passo a passo do modo servidor está em [identity.md](../../verification/identity.md), e o checklist ASVS em [asvs-l2.md](asvs-l2.md).

Dívida conhecida:
- Fora do modo servidor, o estado de identidade continua em arquivos JSON; no modo servidor ele já está em `identity.db`. Os arquivos JSON saem com o modo local (2026-12-14-26).
- O modo local, que a ADR 0016 retira, ainda segue com os escopos `admin` e `client` e a lista de caminhos; as checagens de escopo que restam são as da lista de `admin-scope-ratchet`. Saem pela 2026-12-14-26 (passo 4b.4).
- O código novo da área vai para `server/identity/` e `shared/identity/`.

## Trabalho vigente e índices

- ADR transversal: [0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md).
- Registro do grilling: [2026-12-12-07](../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md).
- Mudança 2026-12-12-07: [spec](specs/2026-12-12-identidade.md) e [plano](plans/2026-12-12-identidade.md) aprovados; implementada no PR 9.
- Mudança 2026-12-12-08: [spec](specs/2026-12-13-autorizacao.md), [plano](plans/2026-12-13-autorizacao.md) e [ADR 0010](../../architecture/decisions/0010-portao-de-permissoes-por-rota.md).
- Mudança 2026-12-13-04, de Servidor e conversas: [ADR 0011](../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md) e [spec](../servidor-e-conversas/specs/2026-12-13-dados-por-pessoa.md).
- Mudança 2026-12-14-26, de Servidor e conversas (retirar o modo local, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). Os passos 4a e 4b retiram daqui o pareamento, as sessões locais, o loopback confiável, a confiança `service` e os escopos.

<!-- unidades: server/identity/ shared/identity/ server/sign-* server/sessions.ts server/session-ends.ts server/request-auth.ts server/account-signin.ts server/person-key.ts server/admin-activity.ts server/admin-audit-plan.ts server/pairing-base.ts server/pairing-request.ts shared/pairing-code.ts shared/pairing-link.ts shared/passkey-wall.ts shared/session-device.ts shared/session-end.ts -->
