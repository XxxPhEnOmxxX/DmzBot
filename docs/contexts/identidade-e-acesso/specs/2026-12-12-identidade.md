# Spec — Identidade: contas, senha, verificação por e-mail e sessões no modo servidor

Mudança 2026-12-12-07 (feature). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md). Decisão: [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md). Mockups: [mockups/](mockups/2026-12-12-identidade/README.md).

## Objetivo e experiência

**Problema.** A instalação de uma empresa precisa de contas próprias. Hoje a identidade vem do loopback, de pareamento por código e de uma lista de e-mails no `config.json`.

**O que a 07 entrega:** contas locais com senha, verificação por e-mail (MFA), convites, recuperação, sessões e tokens com dono, guardados num banco do contexto (`identity.db`). Perfis e permissões finas ficam para a 08, e a topologia e o desktop cliente para a 09.

**Pessoas:**
- **Responsável da empresa (owner):** cria a própria conta a partir de um link gerado no servidor.
- **Admins:** convidam pessoas e cuidam da segurança e do e-mail.
- **Membros:** entram e cuidam da própria conta.

**Jornadas:**
1. **Configuração inicial.** O operador roda `dmzbot owner create`. O owner abre o link e escolhe nome e senha. Depois configura o e-mail (SMTP), recebe um código e o confirma, e cai no app.
2. **Convite.** O admin convida por e-mail com um papel. A pessoa abre o link, escolhe nome e senha e entra.
3. **Entrar.** E-mail e senha. Se a pessoa precisa de verificação, vem a tela do código, e depois o app.
4. **Esqueci a senha.** A pessoa recebe um link de uso único e cria uma senha nova. Admins não recuperam a senha só pelo e-mail.
5. **Minha conta.** A pessoa troca senha e e-mail, vê e encerra os dispositivos conectados e, no modo Advanced, cria tokens de script.

**Resultado observável:**
- Com `DMZ_MODE=server`, nenhuma rota privada responde sem sessão, e a tela inicial de quem não entrou é **Entrar**.
- O owner é criado sem acesso pela web e entra com senha e código.
- Admin convida, membro aceita, e os dois entram. Senha errada repetida bloqueia a conta por 15 min e avisa a pessoa por e-mail.
- Sem `DMZ_MODE`, desktop e servidor local funcionam como hoje.

**Critérios de sucesso:** a checklist do OWASP ASVS nível 2 para autenticação e sessão é atendida, com teste ou evidência por item (Q21).

## Escopo

**Incluído:**
- O modo servidor (`DMZ_MODE=server`) e as validações de partida.
- O banco `identity.db` e o import dos arquivos de hoje.
- Contas com três papéis provisórios (owner, admin e membro).
- Senha e verificação por código de e-mail.
- Convites, recuperação e desbloqueio.
- Sessões, dispositivos e tokens de script.
- Configuração de SMTP pela interface e a política de verificação.
- Limites de tentativas.
- Cabeçalhos e cookie de sessão.
- Catraca de rotas públicas e de GET sem efeito.
- Auditoria de identidade em cadeia de hash.
- Os comandos `dmzbot owner create` e `dmzbot owner recover`.
- As telas públicas, Minha conta, Pessoas (convite e ações), Segurança e E-mail.
- Os componentes base de campo de texto e de lista de dados.
- As alterações do `DESIGN.md`.

**Excluído:**
- **Na 08:** perfis com permissões selecionáveis, declaração de permissão por rota, separação de dados por pessoa sem `CLOUD_TEAM`, a autoridade dos agentes (incluindo o fim da confiança `service` e o token de capacidade do shell dos bots), a política de rede dos agentes e a página Auditoria com filtros.
- **Na 09:** o Caddy, o WAF e o limite por IP na borda, imagens, provisionamento, backup, syslog remoto, o desktop cliente, `shellApi` e as telas Servidor indisponível, Atualize o app e Baixar o app.
- **Na 06:** a atualização automática.
- **Fora do escopo do grilling:** OIDC, LDAP, TOTP, passkey, whitelabel, cadastro aberto e migração dos dados atuais do usuário.

**Restrições:**
- O modo local fica como está.
- Nada é exposto à internet antes da 09.
- Nenhum pacote npm novo: `scrypt` e `node:sqlite` são do Node, e `nodemailer` já é dependência.

**Dependência nova, submetida com esta spec:** a lista das 10.000 senhas mais comuns com 12 a 128 caracteres, tirada do SecLists (licença MIT), versionada em `server/identity/common-passwords.txt` (ASVS 2.1.7).

**Contratos já aprovados:** ADR 0005 (contexto, unidades, `identity.db`, eventos e auditoria, modelo de confiança).

## Design

### Modo servidor

- `DMZ_MODE` aceita só `server`. Se ausente, o servidor roda no modo local, como hoje. Com qualquer outro valor, o servidor não sobe e diz o valor aceito.
- No modo servidor, o servidor **não sobe** quando:
  - roda como filho do desktop (`DMZ_DESKTOP_PARENT=1`);
  - `DMZ_LOOPBACK_TRUST=owner`;
  - `DMZ_PUBLIC_URL` está ausente ou não é `https:`.

  Cada recusa diz o que mudar.
- **Efeitos do modo servidor:**
  - o loopback nunca vale como `owner`;
  - `/api/auth/pair`, `/api/auth/pairing`, as rotas de login por código de `server/routes/email-sign-in.ts` e o pareamento do CLI respondem 404;
  - a `PairPage` não é servida;
  - a confiança `service` continua até a 08 trocar o shell dos bots pelo token de capacidade.
- **Modo local:** sem mudança de comportamento, de arquivos ou de rotas.

### Pessoas e papéis provisórios

Cada conta tem **um** papel: `owner`, `admin` ou `member`.

- **Escopos:**
  - `owner` e `admin` → `["admin", "client"]`;
  - `member` → `["client"]`.

  É o mesmo portão de `requiredScope()` de hoje.
- **Owner:** existe um só e não é rebaixado, desativado nem removido pela interface.
- **Admins:** o servidor recusa a mudança que deixaria a instalação sem nenhum admin ativo além do owner, exceto quando o owner é o único que resta.
- **Na 08:** os papéis viram os perfis de fábrica Owner, Administrador e Membro, com as mesmas regras.
- **Estado da conta:** `invited`, `active` ou `disabled`.
  - Desativar encerra as sessões e os tokens.
  - Ninguém é apagado pela interface, para que a auditoria continue legível.

### Verificação por e-mail (MFA)

**Quando vale para a pessoa:**
- `owner` e `admin`: sempre (Q59).
- `member`: segue a regra do servidor, "Pedir código também para membros", que vem desligada (Q3.2, Q7). O admin pode definir uma exceção para um membro: "Seguir o servidor", "Sempre pedir" ou "Nunca pedir".

**Quando o código é pedido:** em toda entrada de quem tem verificação. Uma entrada só acontece num dispositivo novo, depois de a sessão expirar ou depois de sair. O código também é pedido na reautenticação das ações sensíveis.

**O código:**
- 6 dígitos, gerados com `crypto.randomInt`, guardados como hash;
- vale 10 min e é de uso único;
- aceita 5 tentativas;
- pode ser reenviado até 3 vezes, com 60 s entre envios (Q23);
- é preso a um **desafio** do servidor, de 10 min, que ainda não é sessão.

**SMTP é obrigatório no modo servidor.** O MFA obrigatório para admins (Q59) só funciona com e-mail. Por isso:
- a Configuração inicial só termina com SMTP configurado e testado (pela interface ou por `DMZ_SIGNIN_SMTP_URL`);
- depois disso, o SMTP pode ser trocado, mas não removido.

Com isso, o modo "sem SMTP" da Q19.3 deixa de existir no modo servidor. O que fica dela: quando um envio falha, o admin recebe o link do convite ou da redefinição para copiar.

### Senha

- **Regras:** de 12 a 128 caracteres depois da normalização NFC, sem regras de composição.
- **Recusada quando:**
  - está na lista de senhas comuns;
  - contém o e-mail, o nome da pessoa ou o nome do servidor.
- **Hash:** `scrypt` com N=2^17, r=8 e p=1 e sal de 16 bytes. Os parâmetros ficam guardados no hash, para que possam subir depois.
  - No máximo 2 cálculos simultâneos, com fila de 32 (M6).
  - Com a fila cheia, a resposta é 503 com `Retry-After`.
- **Troca de senha:** exige a senha atual e encerra as outras sessões (Q27).
- **"Exigir troca":** o admin pode exigir que a pessoa troque a senha no próximo acesso, e isso encerra as sessões dela e revoga os tokens de script (Q11).

### Entrar

`POST /api/identity/sign-in` com e-mail e senha.

1. **E-mail desconhecido, conta desativada ou senha errada:** mesma resposta genérica ("E-mail ou senha incorretos.") e mesmo tempo de resposta. O `scrypt` roda contra um hash fictício quando a conta não existe (Q23).
2. **Conta bloqueada:** a mesma resposta genérica. O aviso de bloqueio vai só por e-mail.
3. **Senha certa e verificação exigida:** a resposta abre o desafio e diz para onde o código foi, com o e-mail mascarado (`a•••@empresa.com`). A sessão só nasce com o código certo.
4. **Senha certa sem verificação:** a sessão nasce.
5. **Troca de senha exigida:** a sessão nasce restrita às rotas de troca de senha e de saída.
6. **Primeira entrada num dispositivo desconhecido:** um e-mail de alerta, com local aproximado (prefixo do IP), navegador e hora, e o link "Não fui eu" para "Redefinir senha" (Q27).

### Dispositivos e sessões

- **Dispositivo.** É o cookie `__Host-dmz_device`, com 32 bytes aleatórios e validade de 400 dias, do qual só o hash é guardado. Ele agrupa as sessões em "Meus dispositivos" e decide o alerta de dispositivo novo. Não dispensa o código.
- **Cookie de sessão:** `__Host-dmz_session` com `Secure`, `HttpOnly`, `SameSite=Lax` e `Path=/` (Q26). É o único cookie que abre sessão (2026-12-27-47).
  - Não é `Strict` porque os links que chegam por e-mail abrem o app numa navegação vinda de outro site.
  - A proteção contra CSRF vem da checagem de `Origin` e de `Sec-Fetch-Site`.
- **Rotação.** Uma sessão nova nasce em toda entrada e depois do código. Uma troca de papel encerra as sessões da pessoa com `session_role_changed`, que já existe (Q27).
- **Prazos (Q61):**
  - Com verificação: 14 dias sem uso e no máximo 30 dias, sem renovação silenciosa.
  - Sem verificação: 30 dias, renovada com uso até o máximo de 180, como hoje.
- **Encerramento:** a pessoa encerra uma sessão ou todas as outras. O admin encerra todas as sessões de alguém, e a saída registra o motivo em `session-ends`.

### Reautenticação e ações sensíveis

As ações sensíveis formam um catálogo fechado em `shared/identity/sensitive-actions.ts` (Q61):
- trocar a própria senha;
- trocar o próprio e-mail;
- criar token de script;
- convidar pessoa;
- mudar o papel, a exceção de verificação ou o estado de alguém;
- exigir troca de senha;
- encerrar as sessões de outra pessoa;
- mudar a política de verificação ou o domínio de convites;
- mudar o SMTP (B4).

A 08 acrescenta as ações de perfis e de rede dos agentes. A [2026-12-27-84](../../../changes/registro/2026-12-27-84.md) acrescenta vincular um mensageiro à própria conta (`messenger.link`).

**Como funciona:**
- Toda ação sensível exige uma reautenticação feita nos últimos 10 min na mesma sessão: senha e, para quem tem verificação, o código. Se ela não existir, a resposta é `401` com `reauth_required`, e a interface abre a reautenticação e repete a ação.
- **Depois de uma recuperação de senha:** as ações sensíveis ficam bloqueadas por 24 h (Q58). A única exceção é a troca da própria senha.

### Convites

- O admin convida por e-mail e escolhe o papel.
  - Com domínio de convites definido, o domínio do e-mail tem de ser **igual** a ele (B1). A comparação usa o domínio em minúsculas e em ASCII (punycode).
  - Repetir o convite de um e-mail pendente renova o mesmo convite, sem criar outro.
- **O token:** 32 bytes, guardado como hash, de uso único, válido por 72 h.
- **O link:** `https://<servidor>/convite#<token>`.
  - O token vai no fragmento, que não chega ao servidor nos logs nem no `Referer`.
  - A tela o envia por `POST`.
- **Aceitar:** a pessoa escolhe nome e senha, o e-mail fica verificado e a sessão nasce. Se o papel exigir verificação, o código é pedido na primeira entrada (a conta só existe a partir do aceite).
- O convite vai por e-mail para a pessoa. O admin só recebe o link para copiar quando o envio falha, inclusive num servidor sem e-mail configurado, porque com ele se cria a conta no lugar da pessoa (mudança [2026-12-27-53](../../../changes/registro/2026-12-27-53.md)).
- O admin reenvia ou cancela um convite pendente.

### Recuperação e desbloqueio

- **Esqueci a senha.** `POST /api/identity/recovery` responde sempre "Se houver uma conta com esse e-mail, enviamos um link." O envio vai para uma fila, para que a resposta tenha sempre o mesmo tempo.
  - **Membro sem verificação ou com verificação:** recebe o link `…/redefinir#<token>`, de uso único, válido por 30 min.
  - **Owner ou admin:** recebe um e-mail que diz que a senha dele só é redefinida por outro admin ou pelo responsável do servidor. Nenhum link vai junto (Q58).
- **Redefinição pelo admin.** O admin exige a troca ou gera um link de redefinição, que vai por e-mail para a pessoa. O admin só recebe o link para copiar quando o envio falha, porque com ele se define a senha e se entra como a pessoa (mudança [2026-12-27-35](../../../changes/registro/2026-12-27-35.md)).
- **Toda redefinição concluída:**
  - encerra as sessões e os tokens da pessoa;
  - avisa os admins por e-mail;
  - vai para a auditoria;
  - liga o bloqueio de 24 h das ações sensíveis (Q58).
- **Troca de e-mail:** exige reautenticação. O endereço novo recebe um link de confirmação de 30 min, e o antigo recebe um aviso (Q58).
- **Desbloqueio.** O e-mail de bloqueio traz um link `…/desbloquear#<token>`, de uso único e válido por 15 min, que desbloqueia sem trocar a senha (M8). O admin também desbloqueia.

### Limites de tentativas (Q22, M6)

- **Por conta:** a partir da 3ª falha seguida, a espera dobra a cada falha (1 s, 2 s, 4 s…). Na 10ª falha em 15 min, a conta fica bloqueada por 15 min, e a pessoa recebe o e-mail de bloqueio com o link de desbloqueio.
- **Por origem:** são 30 falhas em 15 min por endereço IP (o prefixo /64 no IPv6) antes de um bloqueio de 15 min para essa origem. O IP vem do `X-Forwarded-For` só quando a conexão chega pelo socket do proxy (`DMZ_TUNNEL_SOCKET`). Em qualquer outra conexão, vale o endereço do socket (Q25).
- **Valem para:** entrar, código, reautenticação, recuperação, aceite de convite, desbloqueio e confirmação de e-mail.
- **Limite de corpo:** as rotas públicas aceitam até 8 KB.
- **Sem captcha.**

### Tokens de script (Q12, Q60)

- **Dono e escopo:** pertencem a uma pessoa e têm o escopo `client`; nunca `admin`. Na 08, o escopo passa a ser um subconjunto das permissões do perfil, sem as administrativas.
- **Formato:** prefixo `dmzt_` seguido de 32 bytes em base64url. O token é mostrado uma vez e guardado como hash.
- **Validade:** 30, 60 ou 90 dias, sem renovação.
- **Criação:** exige reautenticação e manda um e-mail de alerta.
- **Fim:** são revogados quando a pessoa é desativada, troca de papel ou redefine a senha, e quando um admin encerra as sessões dela ou exige a troca de senha. Com a troca pendente, nenhum token é aceito.
- **Uso:** só no cabeçalho `Authorization: Bearer`. Nunca por cookie nem por query.

### Owner pela linha de comando (Q24, M1, Q58)

Os dois comandos rodam dentro do contêiner (`docker exec … dmzbot owner …`) e gravam direto no `identity.db`, porque o SQLite em WAL aceita outro processo.

- **`dmzbot owner create --email <e-mail>`:**
  - só funciona enquanto não existe owner;
  - imprime **só no terminal**, nunca no log do servidor, o link `…/configurar#<token>`, de uso único e válido por 1 h;
  - rodar de novo invalida o link anterior.
- **`dmzbot owner recover`:**
  - imprime um link de redefinição para o owner, de uso único e válido por 1 h;
  - ao ser usado, encerra as sessões do owner e liga o bloqueio de 24 h.
- **Configuração inicial no navegador:**
  1. nome e senha;
  2. SMTP, já preenchido e só para conferência quando `DMZ_SIGNIN_SMTP_URL` está definida;
  3. o código enviado ao e-mail do owner;
  4. a sessão.

  Fechar no meio não perde o que já foi salvo. O link vale até o fim do prazo ou até a sessão nascer.

### SMTP (Q19, Q19.2, B4)

- **Configurador:** predefinições Google Workspace, Microsoft 365 e Personalizado. Os campos são servidor, porta, segurança (`TLS` ou `STARTTLS`), usuário, senha e remetente.
  - A senha é só de escrita e vai para o `config.json` pelo mecanismo de chaves que já existe em `/api/config`.
  - Na leitura, aparece só como "configurada".
- **"Enviar teste":** manda uma mensagem para o próprio admin e mostra o erro do servidor de e-mail, sem a senha, quando falha.
- **Prioridade:** `DMZ_SIGNIN_SMTP_URL` vence quando está definida, e a tela mostra "Fonte · Variável de ambiente" com os campos só para leitura.
- **Alterar:** exige reautenticação, vai para a auditoria e avisa os outros admins por e-mail.

### E-mails

- **Envio:** pelo SMTP configurado, com texto puro e uma versão HTML simples, com a marca MegaDmz (Q47). Nenhum e-mail traz senha ou código em link.
- **Idioma:** o da conta. Nasce com o idioma da tela na configuração inicial e no aceite do convite; a entrada com senha não o muda, só a própria pessoa, em Configurações. A tela de quem entrou segue o idioma da conta em qualquer navegador; antes da entrada valem a escolha do navegador, o idioma do servidor e o do navegador. Em automático (vazio), a tela usa o idioma do servidor ou o do navegador, e o e-mail usa o do servidor, senão inglês. (Decisão do usuário, 2026-12-24: "a tela seguir o idioma da conta: sim"; mudança [2026-12-24-17](../../../changes/registro/2026-12-24-17.md).) Um convite usa o idioma do admin que convidou. Os modelos ficam em pt-BR e inglês, e os outros idiomas usam o inglês (Q30).
- **Tipos:**
  - código de verificação;
  - convite;
  - redefinição de senha;
  - aviso de que a senha de admin não se redefine por e-mail;
  - bloqueio com desbloqueio;
  - dispositivo novo;
  - senha alterada;
  - e-mail alterado (para o endereço antigo);
  - confirmação do e-mail novo;
  - token criado;
  - redefinição concluída (para os admins);
  - SMTP alterado (para os admins).

### Dados: `identity.db`

O arquivo fica em `<data>/identity.db`, com modo 0600. Usa `node:sqlite` em WAL e `foreign_keys=ON`, e a versão fica em `PRAGMA user_version` (versão 1).

| Tabela | Conteúdo |
| --- | --- |
| `people` | id, e-mail (minúsculas, NFC, único), nome, papel, estado, exceção de verificação, idioma, `must_change_password`, datas |
| `passwords` | pessoa, hash `scrypt` com parâmetros, data da troca |
| `links` | tokens de uso único (convite, redefinição, desbloqueio, confirmação de e-mail, configuração inicial): tipo, pessoa, hash, criado por, expira, usado |
| `challenges` | desafios de código: pessoa, finalidade (entrar, reautenticar, configuração inicial), hash do código, tentativas, envios, expira, dispositivo |
| `devices` | pessoa, hash do cookie, rótulo, plataforma, primeira e última vez |
| `sessions` | pessoa, dispositivo, hash do token, escopos, verificação feita, criada, último uso, expira, máximo, reautenticada em, bloqueio sensível até, fim e motivo |
| `script_tokens` | pessoa, nome, hash, prefixo visível (`dmzt_ab12`), escopos, criado, expira, último uso, revogado |
| `throttles` | chave (conta ou origem), falhas, janela, bloqueado até |
| `settings` | verificação para membros, domínio de convites, id da instalação |
| `audit` | sequência, data, autor (pessoa, `cli` ou `system`), evento, alvo, prefixo do IP, detalhes sem dados sensíveis, hash anterior e hash |

- **Transações:**
  - cada caso de uso grava a mudança e a linha de auditoria numa transação só (`BEGIN IMMEDIATE`);
  - o uso de um token de uso único é um `UPDATE … WHERE used_at IS NULL`, e só o primeiro vence (idempotência).
- **Auditoria:** o hash de cada linha é `sha256(hash anterior ‖ JSON canônico da linha)`. A retenção é de 12 meses (Q32), e a poda guarda o hash da última linha removida como âncora.
  - Um comando `dmzbot identity audit verify` confere a cadeia.
  - Os eventos aparecem para os admins na atividade que já existe (`ActivitySection`). A página Auditoria com filtros é da 08.
  - Desvio aprovado: `GET /api/identity/audit` (só admin, sem reautenticação por ser leitura; paginada por cursor, `before` e `limit` até 100; só leitura) devolve as linhas já gravadas, com o nome de quem agiu e do alvo, sem hashes da cadeia, tokens nem IP completo (só o prefixo). Contrato `AuditPage` em `shared/identity/types.ts`. Em modo servidor a página de atividade mostra os eventos (`src/identity/IdentityAudit.tsx`); o modo local não muda.
- **Import (Q13)** na primeira partida no modo servidor, aditivo e idempotente:
  - os e-mails de `signIn.admins` e `signIn.members` (`config.json` ou as variáveis `DMZ_SIGNIN_*`) viram contas `invited` com o papel correspondente, sem convite enviado;
  - `team-people.json` entra do mesmo jeito;
  - as sessões do arquivo de sessões **não** são importadas, porque não têm pessoa nem verificação. A auditoria registra quantas foram ignoradas.
  - Os arquivos de origem não são alterados nem apagados.
- **Compatibilidade de versão:** o modo local não lê nem grava o `identity.db`, então a regra "N grava, N-1 lê" vale como hoje. Uma instalação em modo servidor não volta para antes da 07, porque essa versão não tem modo servidor. Isso fica documentado no charter.

### Eventos

A 07 não cria barramento.
- **Auditoria:** cada mudança de identidade grava uma linha na mesma transação que a causa.
- **Aviso aos clientes conectados:** pelo `broadcast` que já existe, com `{ type: "identity", reason }`, sem dados pessoais. A interface reage recarregando `/api/identity/me` ou a lista de pessoas.
- **Sessão encerrada:** o encerramento corta o stream de eventos dessa sessão na hora.

## Interfaces e UX

### HTTP

Todas as rotas a seguir existem só no modo servidor e ficam em `server/routes/identity-*.ts`, com a lógica em `server/identity/`. Os tipos de pedido e de resposta ficam em `shared/identity/`, validados por zod.

| Rota | Quem chama | Notas |
| --- | --- | --- |
| `POST /api/identity/sign-in` | público | e-mail e senha; resposta `done`, `code` (com o e-mail mascarado) ou genérica |
| `POST /api/identity/sign-in/code` e `…/code/resend` | público, com o desafio | 5 tentativas e 3 reenvios |
| `POST /api/identity/links/check` | público | diz o tipo do link e o e-mail mascarado, sem consumir o token |
| `POST /api/identity/invites/accept` | público, com o token | nome e senha |
| `POST /api/identity/recovery` e `…/recovery/complete` | público | resposta sempre igual / token e senha |
| `POST /api/identity/unlock` | público, com o token | |
| `POST /api/identity/email/confirm` | público, com o token | conclui a troca de e-mail |
| `POST /api/identity/setup`, `…/setup/smtp` e `…/setup/code` | público, com o token de configuração | os três passos da configuração inicial |
| `GET /api/identity/me` | sessão | conta, idioma, papel, verificação, prazos e bloqueio de ações sensíveis |
| `POST /api/identity/reauth` e `…/reauth/code` | sessão | abre a janela de 10 min |
| `POST /api/identity/me/language` | sessão | o idioma da própria conta; vazio é automático (2026-12-24-17) |
| `POST /api/identity/me/password`, `…/me/email` | sessão, sensível | |
| `GET /api/identity/me/devices`, `DELETE …/me/devices/:id`, `POST …/me/devices/sign-out-others` | sessão | |
| `GET`, `POST /api/identity/me/tokens` e `DELETE /api/identity/me/tokens/:id` | sessão; criar é sensível | |
| `GET /api/identity/people`, `POST /api/identity/invites`, `POST …/invites/:id/resend`, `DELETE …/invites/:id` | admin | convidar é sensível |
| `PATCH /api/identity/people/:id`, `POST …/people/:id/require-password-change`, `…/reset-link`, `…/sign-out`, `…/unlock` | admin, sensível (exceto desbloquear) | |
| `GET`, `PATCH /api/identity/policy` | admin; mudar é sensível | verificação para membros e domínio de convites |
| `GET`, `PUT /api/identity/smtp`, `POST …/smtp/test` | admin; mudar é sensível | senha só de escrita |

**Rotas existentes:**
- `/api/auth/session` passa a incluir a pessoa e o papel no modo servidor.
- `/api/auth/logout` também encerra a sessão no `identity.db`.

**Rotas públicas.** A lista vive em `server/identity/public-routes.ts`:
- as públicas da tabela acima;
- `/api/health`, que responde só `{ok:true}` a quem vem de fora ou pelo proxy e continua `{app:"dmzbot"}` no loopback (M5, Q28; desvio aprovado pelo usuário em 2026-12-12);
- `GET /api/brand`, nome e ícone da instalação que a tela de entrada mostra (desvio aprovado pelo usuário em 2026-12-12: “Sim, siga todas as recomendações”);
- o descritor `/.well-known/dmzbot/environment`, mínimo e sem a versão do servidor (B3);
- os estáticos do app.

**Duas catracas:**
- uma falha quando aparece uma rota `/api` que, no modo servidor, responde sem sessão e não está na lista pública;
- outra falha quando um `GET` muda estado (M4).

**Cabeçalhos no modo servidor (Q26):**
- `Content-Security-Policy` com só `frame-ancestors 'none'`, `object-src 'none'` e `base-uri 'none'`, sem `default-src`, nas respostas da API e nos estáticos. Desvio aprovado pelo usuário em 2026-12-12: a CSP completa fica para depois da primeira versão funcional e do mapeamento das superfícies vulneráveis (mudança 2026-12-12-20, com a tabela de violações do ledger da 07);
- `Referrer-Policy: same-origin`;
- `X-Content-Type-Options: nosniff`;
- `Cache-Control: no-store` nas respostas de `/api/identity/*`.

O HSTS fica no Caddy (09).

**Backup do workspace:** o `identity.db`, com os arquivos `-wal`, `-shm` e `-journal`, fica fora do backup do workspace (`excludedWorkspaceAuthPath`), como os outros arquivos de credencial, porque leva hashes de senha e de sessão (desvio aprovado em 2026-12-12). O backup do servidor é da mudança 2026-12-12-09.

**Checagens em requisições que alteram estado:** `Origin` igual a `DMZ_PUBLIC_URL` e `Sec-Fetch-Site` igual a `same-origin` quando o navegador o envia. O bearer de token de script dispensa as duas.

**Erros** usam `userError()` com chaves de catálogo novas (`serverError.identity.*`).

### Telas

Ficam em `src/identity/`. `chooseRoot` (`src/main.tsx`) leva quem não entrou, no modo servidor, às telas públicas (Q40). Os textos passam por `t()`, nos catálogos pt-BR e en (Q30).

**Telas públicas:**
- Elas mostram a assinatura MegaDmz (a versão principal em Marfim e a reversa em Marinho, DESIGN.md §7).
- Usam uma coluna única de 420 px de largura máxima, como a `PairPage`, centrada, e o fundo `app`.
- Abaixo de 480 px, a coluna ocupa a largura com 16 px de margem.

| Tela | Conteúdo |
| --- | --- |
| **Entrar** | nome do servidor; campos E-mail e Senha (com botão mostrar ou ocultar); botão primário "Entrar"; link "Esqueci a senha". O erro aparece numa linha acima do botão, e os campos mantêm o que foi digitado, exceto a senha. |
| **Código de verificação** | "Enviamos um código para a•••@empresa.com"; seis dígitos num campo único com `inputmode="numeric"` e `autocomplete="one-time-code"`; "Verificar"; "Reenviar código" com contagem regressiva; "Usar outra conta". Colar os seis dígitos envia sozinho. |
| **Esqueci a senha** | E-mail e "Enviar link", depois a confirmação genérica. |
| **Redefinir senha** | senha nova com o medidor só de tamanho (12 ou mais) e "Salvar senha". |
| **Aceitar convite** | "Você foi convidado para {servidor}"; e-mail fixo; Nome; Senha; "Criar conta". |
| **Configuração inicial** | três passos com indicação de progresso ("Passo 1 de 3"): conta, e-mail do servidor e código. |
| **Link inválido** | uma linha ("Este link expirou ou já foi usado.") e a ação "Ir para Entrar". |

**Configurações** (janela de Configurações; Q38, Q41):
- **Minha conta** (`account`), no modo servidor:
  - **Você:** nome e e-mail ("Alterar…").
  - **Senha:** "Alterada há 3 meses", com "Alterar senha…".
  - **Código por e-mail ao entrar:** "Ligado", com o motivo embaixo ("Exigido para administradores" ou "Exigido pelo servidor"), ou "Desligado". A linha só mostra o estado, sem controle, porque quem decide é o papel ou o admin.
  - **Meus dispositivos:** lista de dados com navegador e sistema, local aproximado e último uso. "Este dispositivo" vem marcado. Cada item tem "Encerrar", e a lista termina com "Encerrar todas as outras".
  - **Tokens de script** (só no Advanced): lista com nome, prefixo, validade e último uso, "Criar token…" e "Revogar".
  - **Sair.**
- **Pessoas** (`people`, só admin): lista de dados com nome, e-mail, papel, estado (Ativa, Convidada, Bloqueada, Desativada) e último acesso, mais "Convidar pessoa…". Cada pessoa abre um painel com:
  - papel;
  - exceção de verificação, só para membros;
  - exigir troca de senha;
  - gerar link de redefinição;
  - encerrar sessões;
  - desbloquear;
  - desativar ou reativar.

  A 08 transforma essa página em Pessoas com perfis.
- **Segurança** (`security`, nova, só admin, aparece também no Simple):
  - "Pedir código também para membros" (switch);
  - "Domínio de convites" (valor ou "Qualquer domínio");
  - o grupo **E-mail do servidor**, com fonte, predefinição, campos, "Enviar teste" e estado ("Funcionando · último envio há 2 min" ou o erro).

**Reautenticação.** Um diálogo (`.ui-modal`) pede a senha e, quando é o caso, o código. Depois ele repete a ação que pediu a reautenticação. É a única confirmação nova, e o `DESIGN.md` registra a exceção.

**Componentes novos (Q42), registrados no DESIGN.md §9:**
- **`TextField`** (`src/components/TextField.tsx`): rótulo visível, ajuda, erro ligado por `aria-describedby`, estado desabilitado e variantes `password` (mostrar ou ocultar) e `code`.
- **`DataList`** (`src/components/DataList.tsx`): linhas com título, meta e ações. No estreito, cada linha vira um bloco empilhado. Inclui estado vazio de uma linha e carregamento com espaço reservado.

**Estados (DESIGN.md §12):**
- **Cobertos em todas as telas:** padrão, foco visível, envio em andamento ("Entrando…"), erro inline, servidor de e-mail falhando e conta bloqueada (genérica na tela, explicada no e-mail).
- **Conteúdo longo:** e-mail de 60 caracteres e nome em árabe.
- **Teclado:** `Enter` envia, e o foco vai para o primeiro campo com erro.
- **Acessibilidade:**
  - rótulos visíveis;
  - erros anunciados por `role="alert"`;
  - contagem regressiva sem anunciar cada segundo;
  - `autocomplete` correto (`email`, `current-password`, `new-password`, `one-time-code`);
  - alvos de 36 px no largo e 44 px no toque.

**Mockups (Q37, Q43):** Entrar, Código de verificação e Minha conta, em Marinho e Marfim, larga e estreita, em [mockups/2026-12-12-identidade/](mockups/2026-12-12-identidade/README.md). Na implementação, a galeria `identity-preview.html` monta os componentes reais com todos os estados e gera os screenshots do PR.

**DESIGN.md (Q39):**
- uma seção nova, "Identidade e acesso", que justifica as exceções ao §2: as páginas Segurança e Pessoas e o diálogo de reautenticação;
- as regras das telas públicas;
- os dois componentes no §9.

## Segurança e operação

- **Dados sensíveis:**
  - senhas, códigos e tokens nunca são gravados, logados nem enviados em claro, só os hashes;
  - a senha do SMTP é só de escrita;
  - os e-mails aparecem mascarados nas respostas públicas;
  - o prefixo do IP fica só na auditoria e nos alertas.
- **Logs:** uma linha por evento de identidade, sem e-mail completo, token, código ou senha. O link do `owner create` sai só no terminal do comando.
- **Auditoria:**
  - **Eventos:** entrada com e sem sucesso, código, bloqueio e desbloqueio, convite (criado, reenviado, cancelado, aceito), redefinição, troca de senha e de e-mail, sessão encerrada, token criado e revogado, mudança de papel, exceção ou estado, política, SMTP, configuração inicial, comandos `owner` e import.
  - **Formato:** em cadeia de hash, com 12 meses de retenção.
- **Falhas:**
  - SMTP fora do ar: a entrada de quem tem verificação mostra "Não foi possível enviar o código agora. Tente de novo em alguns minutos." O admin ainda pode usar `owner recover` pelo terminal.
  - `identity.db` ilegível ou com versão maior que a conhecida: o servidor não sobe e diz o motivo.
- **Recuperação de acesso:** quando nenhum admin consegue entrar, a saída é `dmzbot owner recover`.
- **Limites operacionais:**
  - `scrypt` com no máximo 2 cálculos simultâneos;
  - fila de envio de e-mail com até 3 tentativas por mensagem, com espera crescente;
  - corpo de até 8 KB nas rotas públicas.
- **Modelo de confiança:** o da ADR 0005. A 07 entrega o fim do loopback `owner` no modo servidor, e a 08 entrega o fim do `service`.

## Verificação e mudança

**Testes, escritos antes do código (TDD):**
- **Unidade (`server/identity/*.test.ts`):**
  - normalização e regras de senha;
  - `scrypt` e o limite de concorrência;
  - códigos (validade, tentativas, reenvio, uso único);
  - tokens de uso único sob corrida;
  - limites por conta e por origem;
  - prazos de sessão nos dois regimes;
  - catálogo de ações sensíveis e janela de reautenticação;
  - bloqueio de 24 h;
  - comparação exata do domínio de convites;
  - cadeia de hash, poda e âncora;
  - import idempotente.
- **Partida:**
  - `DMZ_MODE` inválido;
  - modo servidor com `DMZ_DESKTOP_PARENT`, com `DMZ_LOOPBACK_TRUST=owner` e sem `DMZ_PUBLIC_URL` `https:`;
  - `identity.db` de versão futura.
- **Catracas:**
  - rota `/api` sem sessão fora da lista pública;
  - `GET` que altera estado;
  - loopback sem confiança `owner` no modo servidor;
  - pareamento e login por código desligados no modo servidor.
- **e2e do servidor (`server/identity/*.e2e.test.ts`), na fixture isolada:**
  - configuração inicial completa com um SMTP de teste em memória;
  - convite e aceite;
  - entrada com e sem código;
  - bloqueio e desbloqueio por link;
  - recuperação de membro;
  - recusa da recuperação de admin;
  - troca de e-mail;
  - token de script;
  - reautenticação;
  - sessão encerrada cortando o stream de eventos;
  - respostas genéricas com tempo dentro de uma tolerância.
- **Interface (`src/identity/*.dom.test.ts`):**
  - fluxos das telas públicas;
  - colar o código;
  - erros inline;
  - diálogo de reautenticação repetindo a ação;
  - Minha conta, Pessoas e Segurança com e sem permissão.
- **Visual:** a galeria `identity-preview.html` nas duas skins, larga e estreita.

**Gate:** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm i18n:check` e `pnpm check:contrast`, na cópia Linux do WSL.

**ASVS nível 2:** a checklist V2 (autenticação), V3 (sessão) e a parte da V4 que a 07 cobre fica em `docs/contexts/identidade-e-acesso/asvs-l2.md`, com teste ou evidência por item. O restante da V4 é da 08.

**Migração e rollout:**
- O modo local não muda.
- O modo servidor só existe a partir desta versão e só é usado em testes e homologação até a 09.
- O import roda uma vez e é idempotente.

**Critérios de aceite:**
- Com `DMZ_MODE=server` numa fixture limpa:
  - `dmzbot owner create` gera o link;
  - a configuração inicial termina com o código;
  - o owner convida um membro, e o membro aceita e entra;
  - dez senhas erradas bloqueiam e mandam o e-mail;
  - `dmzbot identity audit verify` confirma a cadeia.
- `curl` sem sessão em qualquer rota `/api` fora da lista pública responde 401.
- Sem `DMZ_MODE`, a suíte atual passa sem mudança.

**Charter de Identidade e acesso, atualizado na mesma mudança:**
- `identity.db` passa aos dados possuídos;
- as rotas `/api/identity/*` e os comandos `owner` entram nos contratos;
- as invariantes ganham o modo servidor, a verificação obrigatória para admins e a cadeia de auditoria;
- a dívida "estado em JSON" sai para o modo servidor;
- o charter registra que uma instalação em modo servidor não volta para antes da 07.
