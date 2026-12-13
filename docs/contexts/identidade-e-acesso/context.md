# Identidade e acesso

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `identidade-e-acesso` |
| Estado | complete |
| Revisão | 2026-12-12 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Responde quem está fazendo cada requisição, como provou isso e o que pode fazer. Hoje é dono das sessões e dos tokens, do pareamento de dispositivos, do login por código de e-mail, do portão de autenticação das rotas, da auditoria de ações de admin e, no modo servidor, das contas com senha, dos convites, da verificação por e-mail e do `identity.db`. Nasceu da [ADR 0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), que reuniu aqui unidades de Servidor e conversas e de Integrações e serviços auxiliares.

Fica fora:
- o acesso a cada recurso (visibilidade de bot, compartilhamento de conversa, pedidos de acesso), que é de [Servidor e conversas](../servidor-e-conversas/context.md) e consulta esta área para saber quem é a pessoa;
- as telas, de [Interface e desktop](../interface-e-desktop/context.md);
- o sandbox dos bots e o egress-gate, de [Provedores e ferramentas](../provedores-e-ferramentas/context.md);
- provisionamento, imagens e `deploy/`, de [Distribuição e operação](../distribuicao-e-operacao/context.md).

Também ficam onde estão, até a 2026-12-12-08 decidir:
- `server/team-people.ts` (Servidor e conversas);
- `server/cli-pairing.ts` e `server/workspace-people.ts` (Distribuição e operação).

Um arquivo listado neste charter vence o prefixo de outra área.

## Linguagem e invariantes

- **Sessão:** credencial de um dispositivo ou navegador, com escopos `admin` ou `client`, prazo e origem (pareamento, login por e-mail, token de script) (`server/sessions.ts`).
- **Pareamento:** código de uso único que vira sessão num dispositivo (`server/pairing-*.ts`, `shared/pairing-code.ts`, `shared/pairing-link.ts`).
- **Login por e-mail:** código enviado pelo SMTP do servidor (`DMZ_SIGNIN_SMTP_URL`), que vira uma sessão local (`server/account-signin.ts`, `server/sign-in-*.ts`).
- **Confiança de loopback:** um chamador local vale como `owner` ou `service` (`resolveLoopbackTrust` em `server/request-auth.ts`).
- **Escopo exigido:** `requiredScope()` devolve `client` para os caminhos de `CLIENT_ALLOW` e `admin` para os demais (`server/request-auth.ts`).
- **Chave da pessoa:** identificador estável derivado da sessão (`server/person-key.ts`).
- **Modo servidor:** `DMZ_MODE=server`. O servidor deixa de tratar a máquina como dona: toda requisição precisa de sessão de pessoa, e quem manda é `identity.db` (`server/identity/server-mode.ts`). Uma instalação que entrou no modo servidor não volta ao estado anterior à 07.
- **Pessoa e papel:** `owner`, `admin` ou `member`, com e-mail, senha (`scrypt`) e estado (`invited`, `active`, `disabled`) (`server/identity/people.ts`). Os papéis são provisórios até a 08.
- **Verificação por e-mail:** código de 6 dígitos preso a um desafio; obrigatória para `owner` e `admin`, e para `member` conforme a política do servidor (`server/identity/challenges.ts`, `mfa-policy.ts`).
- **Reautenticação:** senha (e código) feitos nos últimos 10 min na mesma sessão, exigidos pelas ações do catálogo `shared/identity/sensitive-actions.ts` (`server/identity/reauth.ts`).
- **Link de uso único:** convite, redefinição, desbloqueio, confirmação de e-mail e configuração inicial; o token vai no fragmento da URL e volta por `POST` (`server/identity/links.ts`).
- **Fim de sessão:** o motivo de cada encerramento e as cópias removidas, que uma nova troca de código não reverte (`server/session-ends.ts`, `shared/session-end.ts`).

Invariantes:

- Sessões e códigos guardam só o sha256 do token (`server/sessions.ts`).
- Um navegador nunca recebe confiança de loopback.
- Uma sessão da extensão do Chrome nunca é admin (`server/request-auth.ts:623`).
- A remoção de uma cópia de DmzBot persiste; só um login novo a desfaz (`server/session-ends.ts`).
- A auditoria não grava valores sensíveis e não envia nada para fora (`server/admin-activity.ts`).
- No modo servidor, `owner` e `admin` só entram com senha e código por e-mail; o SMTP é obrigatório e a configuração inicial só termina com ele testado.
- No modo servidor, senhas, códigos e tokens existem só como hash; nenhuma resposta pública distingue e-mail desconhecido, conta desativada, bloqueada ou senha errada.
- A auditoria de identidade é uma cadeia de hash (tabela `audit` do `identity.db`) verificável por `dmzbot identity audit verify`, com 12 meses de retenção (`server/identity/audit.ts`).
- Uma redefinição de senha encerra sessões e tokens da pessoa e bloqueia as ações sensíveis por 24 h.

## Dados e segurança

Possuídos, em `~/.dmzbot` ou `DMZ_DATA_DIR`:

- o arquivo de sessões, validado por zod e gravado de forma atômica com modo 0600 (`server/sessions.ts`);
- `admin-activity/`, NDJSON mensal com modo 0600 (`server/admin-activity.ts`);
- `identity.db` (`node:sqlite`, modo servidor): pessoas, senhas, dispositivos, sessões, tokens de script, desafios, links, limites de tentativa, SMTP e a cadeia de auditoria (`server/identity/db.ts`). Fica fora do backup do workspace (`excludedWorkspaceAuthPath`); o backup do servidor é da 09.

Consumidos:
- a lista de quem pode entrar (`signIn.admins` e `signIn.members` em `config.json`, ou `DMZ_SIGNIN_EMAILS` e `DMZ_SIGNIN_MEMBER_EMAILS`, que vencem enquanto o servidor roda; `server/sign-in-env.ts`);
- o `team-people.json` do modo de equipe (`server/team-people.ts`).

As credenciais de SMTP são só de escrita, também as guardadas no `identity.db`.

Risco aberto conhecido: o shell de um bot é chamador de loopback `service` e alcança `SERVICE_ALLOW`, que inclui ler mensagens de qualquer thread e postar pela rota `guarded` (`server/request-auth.ts:53-57`). A ADR 0005 decide fechá-lo no modo servidor: a 07 entrega o fim do loopback `owner` (no modo servidor a máquina não é dona) e a 08 entrega o fim do `service`.

## Contratos e relações

- **Portão de autenticação:** `server/index.ts` chama `server/request-auth.ts` antes de percorrer a tabela de rotas; o resultado vai para o handler no `RouteContext.auth`.
- **Rotas** (os módulos ficam em `server/routes/`, que é de Servidor e conversas):
  - `/api/auth/pair`, `/api/auth/session`, `/api/auth/stream-ticket` e `/api/auth/logout` em `server/index.ts`;
  - `/api/auth/pairing` em `server/routes/pairing-code.ts`;
  - login por e-mail em `server/routes/email-sign-in.ts`;
  - `/api/identity/*` (modo servidor) em `server/routes/identity-*.ts`: entrar, código, recuperação, links, convites, pessoas, política, SMTP, dispositivos, tokens e reautenticação; as páginas públicas `/convite`, `/redefinir`, `/desbloquear`, `/confirmar` e `/configurar` e a lista de rotas públicas ficam em `server/identity/route-permissions.ts`, e os cabeçalhos (CSP mínima, sem cache, `no-referrer`) em `server/identity/http-guard.ts`.
- **Linha de comando:** `dmzbot owner create | recover` e `dmzbot identity audit verify`, rodados no próprio servidor (`server/identity/cli.ts`).
- **Contratos em `shared/`:** `shared/identity/` (tipos e catálogo de ações sensíveis), `pairing-code.ts`, `pairing-link.ts` (também usado no pareamento por QR do telefone, em Integrações e serviços auxiliares), `passkey-wall.ts`, `session-device.ts` e `session-end.ts`.
- **Descritor:** `/.well-known/dmzbot/environment` informa `emailSignIn` e, no modo servidor, `capabilities.identity` aos clientes (`server/environment.ts`).
- **Eventos:** nenhum evento de runtime próprio. A auditoria é gravada pelo próprio handler; o aviso aos clientes conectados usa o `broadcast` de `server/index.ts`.
- **Consumidores:** a interface (`src/pair/`, `src/lib/session.ts`, `src/components/PeopleSection.tsx` e, no modo servidor, `src/identity/` e a página Segurança), o desktop (cabeçalho de dono, `electron/desktop-server-auth.cjs`) e o CLI (`server/cli-pairing.ts`).

## Operação e implementação

Pontos de entrada:
- `server/request-auth.ts` (899 linhas);
- `server/sessions.ts` (965 linhas, classe `SessionRegistry`);
- `server/admin-activity.ts` (447 linhas).

Testes ao lado do código, entre eles `server/identity/*.test.ts`, `server/identity/routes.e2e.test.ts`, `scripts/testing/browser-identity.e2e.test.ts`, `request-auth.e2e.test.ts`, `session-credentials.e2e.test.ts`, `sign-in-code.e2e.test.ts` e `admin-activity.e2e.test.ts`. A verificação usa a [fixture isolada](../../verification/README.md); o passo a passo do modo servidor está em [identity.md](../../verification/identity.md), e o checklist ASVS em [asvs-l2.md](asvs-l2.md).

Dívida conhecida:
- Fora do modo servidor, o estado de identidade continua em arquivos JSON; no modo servidor ele já está em `identity.db`.
- Os papéis são só dois escopos (`admin`, `client`), e a autorização é por lista de caminhos.
- O modo de várias pessoas (`team-people.json`) depende do `CLOUD_TEAM` do Cloud hospedado, que foi retirado.
- O código novo da área vai para `server/identity/` e `shared/identity/`.
- A página de atividade mostra os eventos de identidade a admins no modo servidor (`GET /api/identity/audit`, só leitura, paginada, sem hashes nem IP completo); filtros e exportação são da 08 (Auditoria).

## Trabalho vigente e índices

- ADR transversal: [0005](../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md).
- Registro do grilling: [2026-12-12-07](../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md).
- Mudança 2026-12-12-07: [spec](specs/2026-12-12-identidade.md) e [plano](plans/2026-12-12-identidade.md) aprovados; implementada no PR 9.

<!-- unidades: server/identity/ shared/identity/ server/sign-* server/sessions.ts server/session-ends.ts server/request-auth.ts server/account-signin.ts server/person-key.ts server/admin-activity.ts server/admin-audit-plan.ts server/pairing-base.ts server/pairing-request.ts shared/pairing-code.ts shared/pairing-link.ts shared/passkey-wall.ts shared/session-device.ts shared/session-end.ts -->
