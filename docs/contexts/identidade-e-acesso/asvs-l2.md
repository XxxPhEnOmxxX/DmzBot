# Checklist ASVS nível 2: autenticação e sessão

Cobre o modo servidor das mudanças 2026-12-12-07, 2026-12-12-08 e 2026-12-13-04. Os capítulos são os da ASVS 4.0.3: **V2** (autenticação), **V3** (sessão) e **V4** (controle de acesso). Os itens que dependiam da 2026-12-13-05 (autoridade dos agentes) ou de conexões por pessoa dizem hoje o estado dessas entregas. Cada item aponta o teste que o prova ou a evidência que o sustenta. Os testes ficam em `server/identity/` salvo indicação em contrário. "Passo" é um passo da caminhada `server/testing/identity-acceptance.ts`, descrita em [identity.md](../../verification/identity.md).

Estado: **atende** (teste ou evidência), **parcial** (o que falta está dito) ou **fora** (não se aplica, com o motivo).

## V2 Autenticação

| Item | Estado | Prova |
| --- | --- | --- |
| 2.1.1 Senha com no mínimo 12 caracteres | atende | `password.test.ts` ("accepts 12 to 128 characters") |
| 2.1.2 Aceita pelo menos 64 e no máximo 128 | atende | `password.test.ts` (mesmo teste) |
| 2.1.3 Sem truncar; espaços preservados; Unicode normalizado | atende | `password.test.ts` ("normalizes to NFC", "matches however the same characters were typed") |
| 2.1.4 Qualquer caractere Unicode | atende | `password.test.ts` (NFC) |
| 2.1.5 Troca de senha pede a atual e a nova | atende | `recovery.test.ts` ("needs a reauthentication and the current one") |
| 2.1.7 Recusa senha vazada ou comum | parcial | `password.test.ts` ("refuses a password from the common list"); lista local de senhas comuns, sem consulta a serviço externo |
| 2.1.8 Medidor de força | atende | `src/identity/PasswordMeter.tsx`, usado em `ResetPage`, `InvitePage` e `SetupPage` (`src/identity/*.dom.test.ts`) |
| 2.1.9 Sem regras de composição | atende | `password.test.ts` (só tamanho, lista comum e dados da conta) |
| 2.1.10 Sem troca periódica | atende | desenho: não há expiração de senha; a troca só é exigida pelo admin (`recovery.test.ts`, "can require a new password") |
| 2.1.11 Colar senha permitido | atende | o campo de senha não intercepta a colagem; só o campo de código trata a colagem, para enviar sozinho (`src/components/TextField.dom.test.ts`) |
| 2.1.12 Mostrar a senha por pedido | atende | `src/components/TextField.dom.test.ts` ("shows and hides a password") |
| 2.2.1 Resistência a força bruta e bloqueio | atende | `throttle.test.ts`, `sign-in.test.ts` ("blocks an origin after 30 failures"); passo "ten wrong passwords lock the account" |
| 2.2.2 Sem fatores fracos como único (SMS, perguntas) | atende | só senha e código por e-mail; sem perguntas de segurança |
| 2.2.3 Aviso seguro de atividade (novo dispositivo, bloqueio) | atende | `sign-in.test.ts` ("records the device and alerts only for a new one", "mails one unlock link") |
| 2.3.1 Credencial inicial aleatória e de uso único | atende | convite e configuração inicial são links de 32 bytes, uso único (`links.test.ts`) |
| 2.4.1 Hash com função apropriada | atende | `password.test.ts` ("is scrypt with N=2^17, r=8, p=1 and a fresh 16-byte salt") |
| 2.4.2 Sal de pelo menos 32 bits | atende | sal de 16 bytes (mesmo teste) |
| 2.4.3 Parâmetros guardados e atualizáveis | atende | `password.test.ts` ("verifies a hash made with other parameters") |
| 2.4.5 Segredo adicional | fora | sem pepper nesta versão; a proteção é o arquivo `identity.db` com modo 0600 e fora do backup do workspace |
| 2.5.1 Segredo de recuperação nunca em claro | atende | `links.test.ts` ("keeps only the hash of a 32-byte token"), `challenges.test.ts` ("keeps neither the code nor a reversible form") |
| 2.5.2 Sem dicas ou perguntas de segurança | atende | não existem |
| 2.5.3 Recuperação não revela a senha atual | atende | `recovery.test.ts` ("answers every address alike") |
| 2.5.4 Sem contas padrão | atende | o `owner` nasce só por `dmzbot owner create` (`cli.test.ts`) |
| 2.5.5 Aviso quando o fator muda | atende | `email-change.test.ts` (aviso ao e-mail antigo) e o aviso de redefinição aos admins (`recovery.test.ts`, "ends sessions, tokens and codes, tells the admins") |
| 2.5.6 Recuperação por canal seguro e sem enumeração | atende | `recovery.test.ts`; `sign-in.test.ts` ("answers an unknown address, a wrong password, a disabled and a locked account alike, in like time") |
| 2.6.1 Segredo de busca de uso único | atende | `links.test.ts` ("is used once, however many connections try"), `challenges.test.ts` |
| 2.7.1 Código fora de banda de uso único e que expira | atende | `challenges.test.ts` ("accepts the right code once ... within 10 minutes") |
| 2.7.2 Código com entropia mínima | atende | 6 dígitos de `crypto.randomInt`, 5 tentativas (`challenges.test.ts`, "is spent after five wrong codes") |
| 2.7.3 Código fora de banda só uma vez e vida curta | atende | 10 min, reenvio limitado (`challenges.test.ts`, "sends a new code at most three times") |
| 2.7.4 Canal fora de banda seguro | parcial | e-mail via SMTP com TLS conforme a configuração; o servidor não força TLS em relay local (`smtp-config.test.ts`) |
| 2.8.x Verificadores de uso único (TOTP) | fora | a 07 usa código por e-mail; TOTP e passkeys ficam para depois |
| 2.9.x Criptográficos | fora | sem dispositivo criptográfico de autenticação |
| 2.10.1 Segredos de serviço fora do código | atende | sem credencial no código; a senha do SMTP é só de escrita (`smtp-config.test.ts`) |
| 2.10.2 Sem credencial padrão de serviço | atende | idem |

## V3 Sessão

| Item | Estado | Prova |
| --- | --- | --- |
| 3.1.1 Token nunca na URL | atende | só cookie e `Authorization: Bearer`; links por e-mail levam o token no fragmento e o enviam por `POST` (`links.test.ts`, "puts the token in the fragment") |
| 3.2.1 Sessão nova em cada entrada | atende | `sign-in.test.ts` (sessão só nasce com a senha ou o código) |
| 3.2.2 Token com no mínimo 64 bits de entropia | atende | 32 bytes aleatórios, só o hash guardado (`sessions.test.ts`, "opens with the person's scopes and keeps only the token's hash") |
| 3.2.3 Cookie com as marcas certas | atende | `__Host-dmz_session`, `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` (`routes.e2e.test.ts`, que confere `Path=/; HttpOnly; Secure; SameSite=Lax`) |
| 3.2.4 Token gerado por CSPRNG | atende | `node:crypto` (`sessions.ts`) |
| 3.3.1 Sair invalida a sessão | atende | `sessions.test.ts` ("stops authenticating when it ends, saying why") |
| 3.3.2 Prazo por inatividade e absoluto | parcial | os prazos existem, mas são maiores que os do nível 2 (reautenticar em 12 horas, ou após 30 minutos de inatividade): sessão com código, 14 dias sem uso e 30 no total; sem código, 30 dias sem uso e 180 no total (`TERMS` em `server/identity/sessions.ts`). `sessions.test.ts` ("ends a verified session after 14 idle days, and 30 days after it opened", "renews an unverified session for 30 days at each use, up to 180") |
| 3.3.3 Encerrar as outras sessões ao trocar a senha | atende | `recovery.test.ts` ("needs a reauthentication and the current one, ends the other sessions") |
| 3.3.4 Ver e encerrar as sessões ativas | atende | `devices.test.ts`; interface em `src/identity/identity-settings.dom.test.ts` |
| 3.4.1 Cookie `Secure` | atende | ver 3.2.3 |
| 3.4.2 Cookie `HttpOnly` | atende | ver 3.2.3 |
| 3.4.3 `SameSite` | atende | `Lax`, e a checagem de `Origin` e de `Sec-Fetch-Site` cobre o CSRF (`foreignChange` em `http-guard.ts`, exercida em `routes.e2e.test.ts`) |
| 3.4.4 Prefixo `__Host-` | atende | só o nome com o prefixo abre sessão (`request-auth-identity.test.ts`; `routes.e2e.test.ts`, "neither takes nor renews a session under the cookie name without __Host-") |
| 3.4.5 Caminho do cookie | atende | `Path=/` exigido pelo prefixo |
| 3.5.x Tokens sem estado | fora | as sessões são opacas, com estado no servidor |
| 3.5.2 Token de script separado da sessão do navegador | atende | `script-tokens.test.ts` ("needs a reauthentication, shows the token once, never as admin"); só `Authorization: Bearer` |
| 3.6.x Federação | fora | não há identidade federada |
| 3.7.1 Reautenticação em ações sensíveis | atende | `reauth.test.ts`; catálogo em `shared/identity/sensitive-actions.ts`; passo "an invite asks for a fresh confirmation first" |

## V4 Controle de acesso

Os testes sem pasta ficam em `server/identity/`; as catracas, em `scripts/testing/`.

| Item | Estado | Prova |
| --- | --- | --- |
| 4.1.1 Controle aplicado no servidor | atende | portão em `server/request-auth.ts` e `route-gate.ts`, antes de qualquer handler (`route-gate.test.ts`, `authorization.e2e.test.ts`); `identity-public-route-ratchet.test.ts` fixa as rotas sem sessão |
| 4.1.2 Atributos de acesso não editáveis pelo usuário | atende | perfil, exceção e estado próprios não se mudam (`authorization.test.ts`, "lets nobody change their own profile, exception or state"); o resto passa por delegação (`delegation.test.ts`) |
| 4.1.3 Menor privilégio | parcial | 18 permissões em perfis, cada uma abrindo só a sua área (`authorization.e2e.test.ts`, "passes in its own area and is refused, by name, in every other"); token de script nasce sem permissão (`script-tokens.test.ts`, "is born with no permission"); nem as onze permissões administrativas abrem a conversa de outra pessoa (`per-person.e2e.test.ts`, "gives nobody another's conversation by a route, and answers as if it did not exist"; `server/host/visibility-host.test.ts`, "gives bots.manage the settings of every bot, and no conversation it would not read without it"). Os limites dos agentes foram entregues (2026-12-13-05 e 2026-12-14-28); o que resta está na linha “4.x Autoridade dos agentes” |
| 4.1.5 Falha segura | atende | rota sem linha é negada também ao dono (`route-gate.test.ts`, "refuses a route without a line"; `route-permission-ratchet.test.ts`); pessoa sem perfil não tem permissão (`route-gate.test.ts`); escopo `admin` só com todas as permissões administrativas (`authorization.test.ts`) |
| 4.2.1 Dados e API sem IDOR | parcial | dispositivos e tokens de `me/*` só tocam o dono (`devices.test.ts`, `script-tokens.test.ts`, "is revoked by its owner only"); o bot sem permissão de campo é recusado (`authorization.e2e.test.ts`, "keeps what a bot may reach apart from how it looks"). Conversas, memória e bots são por pessoa: rota, stream e busca (`per-person.e2e.test.ts`, "sends nobody another's conversation with the same bot by stream, live or replayed", "finds in a search only the searcher's own conversation, though every one has the word", "is the bot's main one: whoever made the bot reads it, and nobody else by a route, a stream or a search"), memória (`server/host/cloud-team-host.test.ts`, "does not hand Ana's memory to a turn in Diego's conversation") e bots ("is seen by them and by who manages bots, and for anyone else does not exist"); as tabelas e a folha de dados do bot são de cada pessoa e de cada sala (`server/data/per-layer.e2e.test.ts`, "answers another person's conversation, another bot's, a room without the bot and one that never was alike", "is closed to everyone else, whatever they manage"); o backup do servidor, que levaria tudo, é recusado a todos ("gives nobody a backup, whatever they manage: it would carry everyone's conversations"). As conexões por pessoa existem (`server/team-connections.ts`, `server/email/people.ts`) e a confiança `service` do shell dos bots acabou (2026-12-13-05); o item segue parcial até ser reavaliado com essas duas entregas |
| 4.2.2 CSRF forte | atende | `Origin` e `Sec-Fetch-Site` em toda mudança, com cookie `Lax` (`routes.e2e.test.ts`) |
| 4.3.1 Administração com verificação forte | atende | quem tem permissão administrativa sempre usa código (`mfa-policy.test.ts`, `profiles.test.ts`, "turns the code on when any administrative permission is held"); mudar perfil é ação sensível, com reautenticação (`shared/identity/sensitive-actions.ts`) |
| 4.3.2 Sem listagem de diretórios e arquivos sensíveis | atende | respostas de identidade sem cache e com `no-referrer` (`http-guard.test.ts`, "never let a handler sniff, or cache an identity answer") |
| 4.3.3 Autorização adicional e separação de deveres | parcial | programa no servidor exige `bots.trust` além da área (`authorization.e2e.test.ts`, "keeps a program apart from an address"); sempre sobra alguém além do dono para gerenciar (`delegation.test.ts`, "someone is left to manage"); sem autenticação adaptativa |
| 4.x Autoridade dos agentes | parcial | o que roda sozinho só age dentro do mandato do responsável e das permissões de hoje dele (`server/identity/agent-authority.e2e.test.ts`, `server/identity/external-agents.e2e.test.ts`); nenhum chamador vale pelo endereço de origem (ADR 0012); parcial porque a recusa de comando pelo motor depende de o motor pedir permissão, e o Antigravity não pede |
| 4.x Rede dos agentes | parcial | `agents.network` governa endereços internos e o modo de internet; o alcance do shell depende da caixa do bot (`server/host/load-network.ts`) |

## Auditoria e operação (V7 e V8, fora do escopo ASVS pedido)

Incluídas porque o desenho depende delas:

- Cadeia de auditoria verificável: `audit.test.ts`, passo "`dmzbot identity audit verify` confirms the chain".
- Sem valores sensíveis nos logs e na auditoria: `sign-in.test.ts` ("audits refused entries and every code, ... but never what was typed").
- Servidor que não sobe com `identity.db` ilegível ou de versão maior: `db.test.ts`, `server-mode.e2e.test.ts`.
