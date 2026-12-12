# Plano — Identidade: contas, senha, verificação por e-mail e sessões no modo servidor

> Execução inline, nesta sessão, conforme o [contrato](../../../../AGENTS.md). Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** com `DMZ_MODE=server`, a instalação de uma empresa tem contas locais, com senha, código por e-mail, convites, recuperação, sessões, dispositivos e tokens com dono, num banco do contexto (`identity.db`). O modo local fica como está.

**Arquitetura aprovada** ([ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md)):
- **Servidor:** o código novo fica em `server/identity/`, os contratos em `shared/identity/` e as telas em `src/identity/`.
- **Rotas:** os módulos `server/routes/identity-*.ts` são montados por `ROUTES.push(...)` em `server/index.ts`. O próprio `index.ts` recebe só a ligação, porque a catraca de tamanho de arquivo vigia o crescimento dele.
- **Autenticação:** `server/request-auth.ts` continua sendo o portão e ganha o ramo do modo servidor.
- **Sem barramento novo:** a auditoria vai na mesma transação que a causa, e o aviso aos clientes usa o `broadcast` que já existe.

**Stack:** Node 24, TypeScript, `node:sqlite`, `node:crypto` (`scrypt`), `nodemailer` (já é dependência), zod, React, Tailwind, Vitest e Oxlint.

**Spec:** [2026-12-12-identidade.md](../specs/2026-12-12-identidade.md). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md).

## Restrições globais

- **Escopo:** só o que a spec inclui. Perfis, permissões por rota, separação por pessoa, a autoridade dos agentes, o fim da confiança `service` e a página Auditoria ficam com a 08. Borda, imagens, provisionamento, desktop cliente e `shellApi` ficam com a 09.
- **Modo local intacto:** sem `DMZ_MODE`, nenhum comportamento, arquivo ou rota muda. Todo teste que já existe passa sem edição, salvo os de catraca que ganham entradas novas.
- **TDD em toda tarefa de produto:** o teste vermelho é escrito e rodado antes da implementação.
- **Após cada tarefa:** `pnpm lint`, `pnpm typecheck` e os testes focados.
- **Segredos:** nenhum teste, log, fixture ou commit contém senha, código, token ou credencial real. O SMTP dos testes é um transporte em memória.
- **Catálogos:** as chaves novas entram em `src/locales/en.json` e `src/locales/pt-BR.json`; os outros idiomas usam o inglês, como já acontece. Depois, `node scripts/generate-locale.mjs --record-hashes` e `pnpm i18n:check`.
- **Commits:** locais, ao fim de cada tarefa, no formato `tipo(identidade): resumo (2026-12-12-07)`, com autoria de Isaque Gonsalves e sem coautoria.

## Tarefas

### Tarefa 0: registro

- [x] `docs/changes/README.md`: 07 `em andamento`, com o link do plano.
- [x] Commit `docs(identidade): 07 em andamento, com o plano (2026-12-12-07)`.

### Tarefa 1: contratos e banco

**Arquivos novos:**
- `shared/identity/types.ts`: papéis, estados, finalidades de desafio, tipos de link e os pedidos e respostas das rotas, em zod;
- `shared/identity/sensitive-actions.ts`;
- `server/identity/db.ts`: abertura, modo 0600, WAL, `foreign_keys`, schema v1 e recusa de versão maior;
- `server/identity/audit.ts`: `appendAudit` na transação do chamador, `verifyAudit`, `pruneAudit` com âncora;
- os testes `db.test.ts`, `audit.test.ts` e `shared/identity/types.test.ts`.

**Produz:** `openIdentityDb(dataDir)`, `withTransaction(db, fn)` (`BEGIN IMMEDIATE`), `appendAudit`, `verifyAudit` e `pruneAudit`.

- [x] Testes vermelhos:
  - o banco nasce 0600 com `user_version = 1` e as tabelas da spec;
  - versão 2 no arquivo faz a abertura falhar com a mensagem da spec;
  - a cadeia confere, e uma linha adulterada quebra a verificação;
  - a poda de 12 meses mantém a cadeia verificável a partir da âncora;
  - o JSON canônico não depende da ordem das chaves.

  Esperado: FAIL.
- [x] Implementar no padrão de `server/burst/store.ts`. Esperado: PASS.
- [x] Commit `feat(identidade): identity.db e auditoria em cadeia de hash (2026-12-12-07)`.

### Tarefa 2: modo servidor e partida

**Arquivos:**
- novo `server/identity/server-mode.ts`, com `readServerMode(env)` e `serverModeRefusal(env)`;
- `server/request-auth.ts`: no modo servidor, `resolveLoopbackTrust` nunca devolve `owner`;
- `server/index.ts`: a recusa de partida antes de escutar, e o 404 de `/api/auth/pair` e `/api/auth/pairing`;
- `server/routes/email-sign-in.ts` e `server/routes/pairing-code.ts`: 404 no modo servidor;
- `server/cli-pairing.ts`: recusa no modo servidor;
- testes `server/identity/server-mode.test.ts`, `server/request-auth.test.ts` e o novo `server/identity/server-mode.e2e.test.ts`.

- [x] Testes vermelhos:
  - `DMZ_MODE=xyz` recusa e nomeia o valor aceito;
  - o modo servidor recusa `DMZ_DESKTOP_PARENT=1`, `DMZ_LOOPBACK_TRUST=owner` e `DMZ_PUBLIC_URL` ausente ou `http:`;
  - no modo servidor, o loopback não vale como `owner`, e `service` continua igual;
  - na fixture isolada, as rotas de pareamento e de login por código respondem 404 no modo servidor;
  - sem `DMZ_MODE`, tudo continua igual.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS. Rodar também `server/request-auth.e2e.test.ts` e `server/sign-in-code.e2e.test.ts` sem mudança.
- [x] Commit `feat(identidade): modo servidor com recusas de partida e sem loopback owner (2026-12-12-07)`.

### Tarefa 3: senha

**Arquivos:**
- novos `server/identity/password.ts` e `server/identity/common-passwords.txt` (as 10.000 senhas mais comuns com 12 a 128 caracteres, do SecLists, MIT, com a origem e a licença numa linha de cabeçalho);
- `third_party/seclists/`, com a licença MIT e um README de origem e versão, no padrão das outras pastas de `third_party/`;
- teste `password.test.ts`.

**Produz:** `normalizePassword`, `passwordRefusal(password, { email, name, serverName })`, `hashPassword` e `verifyPassword`, que lê os parâmetros do hash. Também produz um limitador de 2 cálculos simultâneos com fila de 32.

- [x] Testes vermelhos:
  - NFC;
  - 11 e 129 caracteres recusados, 12 aceito;
  - senha comum, senha com o e-mail, com o nome e com o nome do servidor recusadas;
  - hash `scrypt` com N=2^17, r=8, p=1 e verificação;
  - verificação de um hash com parâmetros antigos;
  - a 35ª chamada simultânea recebe a recusa de fila cheia.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): regras e hash de senha com limite de concorrência (2026-12-12-07)`.

### Tarefa 4: limites de tentativas

**Arquivos:** novo `server/identity/throttle.ts` e o teste `throttle.test.ts`.

**Produz:**
- `clientAddress(req, { proxySocket })`: só lê o `X-Forwarded-For` na conexão do socket do proxy, e no IPv6 usa o prefixo /64;
- `checkThrottle`, `recordFailure` e `recordSuccess`, por conta e por origem, sobre a tabela `throttles`.

- [x] Testes vermelhos, com relógio injetado:
  - espera de 1, 2 e 4 s a partir da 3ª falha;
  - bloqueio de 15 min na 10ª falha da conta e na 30ª da origem;
  - o sucesso zera a conta;
  - `X-Forwarded-For` ignorado fora do socket do proxy;
  - /64 no IPv6.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): limites de tentativas por conta e por origem (2026-12-12-07)`.

### Tarefa 5: e-mail e SMTP

**Arquivos:**
- novos:
  - `server/identity/mail.ts`: fila com até 3 tentativas e espera crescente, sobre o transporte de `server/sign-in-mail.ts`;
  - `server/identity/mail-templates.ts`: os 12 modelos da spec, em pt-BR e inglês, texto e HTML simples com a marca;
  - `server/identity/smtp-config.ts`: predefinições, prioridade de `DMZ_SIGNIN_SMTP_URL`, leitura que só mostra "configurada" e gravação da senha no `config.json`, pelo mesmo caminho só de escrita das chaves de `/api/config`;
- testes `mail.test.ts`, `mail-templates.test.ts` e `smtp-config.test.ts`, com transporte em memória.

- [x] Testes vermelhos:
  - cada modelo existe nas duas línguas, sem código ou senha em link;
  - a fila tenta de novo e desiste depois de 3;
  - a variável de ambiente vence, e a tela recebe a fonte;
  - a leitura nunca devolve a senha;
  - nenhum log contém o destinatário completo.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): fila de e-mail, modelos e configuração de SMTP (2026-12-12-07)`.

### Tarefa 6: pessoas, links de uso único, import e linha de comando

**Arquivos:**
- novos:
  - `server/identity/people.ts`: criar, mudar papel, exceção, estado e idioma, com a regra de sempre restar um admin;
  - `server/identity/links.ts`: emitir, conferir sem consumir e consumir uma vez;
  - `server/identity/import.ts`;
  - `server/identity/cli.ts`: `owner create`, `owner recover` e `identity audit verify`;
- `server/cli.ts`: os três comandos;
- testes `people.test.ts`, `links.test.ts`, `import.test.ts` e `cli.test.ts`.

- [x] Testes vermelhos:
  - papel do owner imutável;
  - recusa de deixar a instalação sem admin;
  - o token consumido duas vezes em paralelo só vence uma vez;
  - links expirados recusados;
  - o import de `signIn.*`, das variáveis `DMZ_SIGNIN_*` e de `team-people.json` é idempotente, não altera os arquivos e registra as sessões ignoradas;
  - `owner create` recusa quando já há owner, invalida o link anterior e escreve o link só na saída do comando;
  - `owner recover` gera o link de 1 h;
  - `identity audit verify` sai com código diferente de zero numa cadeia adulterada.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): pessoas, links de uso único, import e comandos owner (2026-12-12-07)`.

### Tarefa 7: entrar, código, dispositivos e sessões

**Arquivos:**
- novos:
  - `server/identity/sign-in.ts`: resposta genérica e tempo constante com hash fictício;
  - `server/identity/challenges.ts`: 6 dígitos, 10 min, 5 tentativas, 3 reenvios com 60 s;
  - `server/identity/devices.ts`;
  - `server/identity/sessions.ts`: emissão, prazos dos dois regimes, rotação, restrição de troca de senha, encerramento com motivo em `session-ends`;
  - `server/identity/mfa-policy.ts`: o papel, a regra para membros e a exceção;
- `server/request-auth.ts`: no modo servidor, autentica pelo cookie `__Host-dmz_session` e pelo bearer `dmzt_`, consultando `server/identity/sessions.ts`;
- testes ao lado de cada módulo.

- [x] Testes vermelhos:
  - e-mail desconhecido, senha errada, conta desativada e conta bloqueada dão a mesma resposta, com tempos dentro da tolerância;
  - com verificação, nasce um desafio e não uma sessão;
  - o código certo cria a sessão, e o sexto código errado esgota o desafio;
  - o reenvio respeita 60 s e 3 envios;
  - quem tem verificação tem sessão de 14 dias sem uso e 30 no máximo, sem renovação;
  - quem não tem verificação tem 30 dias, renovados até 180;
  - a troca de papel encerra com `session_role_changed`;
  - um dispositivo desconhecido gera o e-mail de alerta;
  - uma sessão com troca de senha exigida só alcança as rotas de senha e de saída.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS. Rodar também todos os `server/request-auth*.test.ts`.
- [x] Commit `feat(identidade): entrada com senha e código, dispositivos e sessões (2026-12-12-07)`.

### Tarefa 8: reautenticação, recuperação, desbloqueio, troca de e-mail e tokens

**Arquivos:**
- novos:
  - `server/identity/reauth.ts`: janela de 10 min por sessão e bloqueio de 24 h depois da recuperação;
  - `server/identity/recovery.ts`: o membro recebe o link; o owner e o admin recebem o aviso sem link; a redefinição pelo admin; os efeitos da redefinição concluída;
  - `server/identity/unlock.ts`;
  - `server/identity/email-change.ts`;
  - `server/identity/script-tokens.ts`;
- os testes deles.

- [x] Testes vermelhos:
  - uma ação sensível sem reautenticação recebe `reauth_required`, e com ela passa;
  - 10 min depois, a reautenticação expira;
  - depois de uma recuperação, as ações sensíveis ficam recusadas por 24 h, menos a troca da própria senha;
  - a recuperação de admin não envia link;
  - a redefinição concluída encerra sessões e tokens e avisa os admins;
  - o link de desbloqueio libera a conta sem trocar a senha;
  - a troca de e-mail avisa o endereço antigo e só vale depois da confirmação;
  - o token `dmzt_` é mostrado uma vez, nunca tem escopo `admin`, vale no máximo 90 dias e é revogado quando a pessoa é desativada, troca de papel ou redefine a senha;
  - o token não é aceito por cookie nem por query.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): reautenticação, recuperação, desbloqueio, troca de e-mail e tokens de script (2026-12-12-07)`.

### Tarefa 9: rotas HTTP, cabeçalhos e avisos

**Arquivos:**
- novos:
  - `server/routes/identity-public.ts`;
  - `server/routes/identity-me.ts`;
  - `server/routes/identity-admin.ts`;
  - `server/identity/public-routes.ts`;
  - `server/identity/http-guard.ts`: CSP mínima (`frame-ancestors`, `object-src` e `base-uri`, sem `default-src`; desvio aprovado em 2026-12-12) e cabeçalhos da spec, `Origin` igual a `DMZ_PUBLIC_URL`, `Sec-Fetch-Site`, corpo de até 8 KB nas rotas públicas e `Cache-Control: no-store`;
- `server/index.ts`: montagem das rotas e dos cabeçalhos no modo servidor; `/api/health` com só `{ok:true}` para quem vem de fora ou pelo proxy (no loopback continua `{app:"dmzbot"}`); descritor sem versão no modo servidor;
- `/api/auth/session` e `/api/auth/logout`, como diz a spec;
- `server/user-errors.ts`: chaves `serverError.identity.*`;
- o `broadcast` `{ type: "identity", reason }`, e o encerramento de sessão cortando o stream de eventos dela;
- `GET /api/brand` entra na lista pública, sem exceção na catraca, e o `identity.db` sai do backup do workspace (decisões de 2026-12-12);
- o healthcheck do `Dockerfile` não muda: ele chama `/api/health` no loopback, que continua respondendo "dmzbot" (decisão do usuário de 2026-12-12);
- e2e `server/identity/routes.e2e.test.ts` na fixture isolada.

- [x] Testes vermelhos (e2e com transporte de e-mail em memória):
  - a configuração inicial completa;
  - convite e aceite;
  - entrada com e sem código;
  - bloqueio e desbloqueio;
  - recuperação de membro e recusa da de admin;
  - troca de e-mail;
  - token;
  - reautenticação repetindo a ação;
  - a sessão encerrada fecha o stream de eventos;
  - os cabeçalhos presentes;
  - `Origin` errado recusado;
  - corpo de 9 KB recusado;
  - `/api/health` respondendo só `{ok:true}` a quem vem de fora, no modo servidor.

  Esperado: FAIL.
- [x] Implementar. Esperado: PASS.
- [x] Commit `feat(identidade): rotas, cabeçalhos e avisos do modo servidor (2026-12-12-07)`.

### Tarefa 10: catracas

**Arquivos:**
- novos:
  - `scripts/testing/identity-public-route-ratchet.test.ts`;
  - `scripts/testing/get-side-effect-ratchet.test.ts`;
  - `server/request-context.ts`: `AsyncLocalStorage` com o método da requisição;
- as escritas de `server/atomic.ts` e do `identity.db` consultam esse contexto.

**Como cada catraca funciona:**
- **Rota pública:** no modo servidor, qualquer caminho `/api` fora de `public-routes.ts` responde 401 sem sessão. O teste sobe a fixture e varre os caminhos `/api` citados no código do cliente (`src/**/*.ts*`) mais caminhos inventados. Também confere que cada entrada da lista pública tem handler.
- **GET sem efeito:** no modo servidor, uma escrita durante um `GET` lança erro nos testes e é logada em produção. As exceções ficam numa lista explícita e comentada (último uso de sessão e de dispositivo). O teste varre, com uma sessão de admin da fixture, os `GET` que o cliente chama e espera zero violações.

- [x] Testes vermelhos: uma rota `/api` sem sessão fora da lista e um `GET` de teste que grava. Esperado: FAIL.
- [x] Implementar. Se algum `GET` existente gravar, ele é corrigido com teste ou entra na lista de exceções com o motivo, e isso vai para o ledger. Esperado: PASS.
- [x] Commit `test(identidade): catracas de rota pública e de GET sem efeito no modo servidor (2026-12-12-07)`.

### Tarefa 11: componentes base e DESIGN.md

**Arquivos:**
- novos:
  - `src/components/TextField.tsx`, com as variantes `password` e `code`;
  - `src/components/DataList.tsx`;
  - os testes `TextField.dom.test.ts` e `DataList.dom.test.ts`;
- `DESIGN.md`: §9 com os dois componentes, e a seção nova "Identidade e acesso" com as exceções ao §2 (páginas Segurança e Pessoas e o diálogo de reautenticação) e as regras das telas públicas.

- [ ] Testes vermelhos:
  - rótulo visível;
  - erro em `aria-describedby` com `role="alert"`;
  - mostrar e ocultar a senha;
  - `inputmode` e `autocomplete` do código;
  - `DataList` com estado vazio de uma linha e linhas empilhadas no estreito.

  Esperado: FAIL.
- [ ] Implementar com os tokens e as classes do app. Esperado: PASS, mais `pnpm check:contrast`. As Tarefas 11 a 14 conferem as telas sob a CSP mínima.
- [ ] Commit `feat(interface): TextField e DataList, e a seção Identidade e acesso do DESIGN.md (2026-12-12-07)`.

### Tarefa 12: telas públicas

**Arquivos:**
- novos em `src/identity/`:
  - `SignInPage.tsx`;
  - `CodePage.tsx`;
  - `ForgotPage.tsx`;
  - `ResetPage.tsx`;
  - `InvitePage.tsx`;
  - `SetupPage.tsx`;
  - `LinkInvalidPage.tsx`;
  - `identity-api.ts`, que lê o token do fragmento, envia por `POST` e limpa o fragmento;
  - os testes `*.dom.test.ts`;
- `src/main.tsx`: `chooseRoot` leva às telas novas no modo servidor e deixa a `PairPage` só no modo local;
- os catálogos en e pt-BR.

- [ ] Testes vermelhos:
  - os fluxos da spec;
  - colar seis dígitos envia sozinho;
  - o erro genérico preserva o e-mail e limpa a senha;
  - foco no primeiro campo com erro;
  - contagem regressiva sem anunciar cada segundo;
  - o token sai da URL depois da leitura;
  - `chooseRoot` no modo servidor nunca mostra a `PairPage`.

  Esperado: FAIL.
- [ ] Implementar seguindo os mockups aprovados. Esperado: PASS, mais `pnpm i18n:check`.
- [ ] Commit `feat(interface): telas públicas de identidade no modo servidor (2026-12-12-07)`.

### Tarefa 13: Configurações

**Arquivos:**
- `src/components/settings/pages/AccountPages.tsx`: Você, Acesso, Meus dispositivos, Tokens de script (só no Advanced) e Sair, no modo servidor;
- `src/components/PeopleSection.tsx`: convite e o painel da pessoa;
- nova `src/components/settings/pages/SecurityPage.tsx`, com o grupo E-mail do servidor;
- novo `src/identity/ReauthDialog.tsx`, que repete a ação;
- `src/components/settings/settings-index.ts`: página `security` para admin, também no Simple, e `when(ctx)` sabendo do modo servidor;
- `src/components/ActivitySection.tsx`: os eventos de identidade;
- os testes `*.dom.test.ts` e os catálogos.

- [ ] Testes vermelhos:
  - Minha conta mostra o estado do código por e-mail sem controle;
  - "Encerrar" e "Encerrar os outros" chamam as rotas;
  - os tokens só aparecem no Advanced;
  - Pessoas convida e mostra os estados;
  - Segurança e E-mail só aparecem para admin;
  - a fonte "Variável de ambiente" deixa os campos só para leitura;
  - `reauth_required` abre o diálogo e repete a ação;
  - o membro não vê Pessoas nem Segurança;
  - no modo local, as páginas ficam como hoje.

  Esperado: FAIL.
- [ ] Implementar. Esperado: PASS, mais `pnpm i18n:check`.
- [ ] Commit `feat(interface): Minha conta, Pessoas, Segurança e reautenticação no modo servidor (2026-12-12-07)`.

### Tarefa 14: galeria e conferência visual

**Arquivos:** novos `identity-preview.html` e `src/identity-preview.tsx`, no padrão das galerias `*-preview.html`, que montam os componentes reais com dados falsos em todos os estados.

- [ ] Montar a galeria e conferir, com Impeccable, contra os mockups aprovados, em Marinho e Marfim, larga e estreita, com conteúdo longo (e-mail de 60 caracteres e nome em árabe). Corrigir num lote só e conferir de novo uma vez.
- [ ] Gerar as capturas para o PR em `.superpowers/sdd/2026-12-12-07-iam-identidade/capturas/`.
- [ ] Commit `feat(interface): galeria de identidade (2026-12-12-07)`.

### Tarefa 15: documentação

- [ ] Charter de Identidade e acesso, conforme a seção "Verificação e mudança" da spec.
- [ ] `docs/contexts/identidade-e-acesso/asvs-l2.md`: V2, V3 e a parte da V4 que a 07 cobre, com o teste ou a evidência de cada item.
- [ ] `docs/verification/identity.md`: como subir a fixture isolada no modo servidor e rodar a configuração inicial.
- [ ] Rodar os testes de docs (`scripts/testing/verification-docs.test.ts` e afins). Esperado: PASS.
- [ ] Commit `docs(identidade): charter, checklist ASVS e guia de verificação (2026-12-12-07)`.

## Efeitos e segurança

- **Dados:**
  - `identity.db` é novo e só existe no modo servidor;
  - o import é aditivo e idempotente;
  - `config.json`, `team-people.json` e o arquivo de sessões não são alterados nem apagados;
  - sem migração do modo local.
- **Dependência nova, aprovada com a spec:** a lista de senhas comuns do SecLists (MIT), com a atribuição. Nenhum pacote ou versão nova.
- **Serviços externos:** nenhum. Os e-mails dos testes usam transporte em memória, e nenhum SMTP real é usado sem pedido.
- **Exclusões:** nenhuma.
- **Subagentes:** nenhum.
- **Fora do escopo:** fica o que a spec exclui. Se a implementação pedir mudança de contrato, de fronteira ou de comportamento do modo local, ela para e volta à spec ou à ADR.
- **Git:**
  - commits locais na branch `dev/2026-12-12-07-iam-identidade`, no worktree próprio;
  - o push da branch e o PR seguem [`docs/changes/pull-requests.md`](../../../changes/pull-requests.md): rascunho com Auto-fix ligado, `full-ci`, `git merge main`, gate local verde e PR marcado pronto uma vez, com merge automático pelo `auto-merge.yml`.

## Verificação e entrega

- [ ] **Gate inteiro** na cópia Linux do WSL, sobre o último commit: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm check:contrast`, `pnpm test`, `pnpm build`, `pnpm test:electron` e `pnpm test:packaged-server`. Cada falha é classificada como vinda da 07 (corrigida com teste), anterior (comprovada na base `e84745cf10`) ou instável (comprovada sozinha).
- [ ] **Fixture isolada no modo servidor:**
  - `dmzbot owner create` gera o link;
  - a configuração inicial termina com o código;
  - o owner convida um membro, que aceita e entra;
  - dez senhas erradas bloqueiam e mandam o e-mail;
  - `curl` sem sessão numa rota `/api` fora da lista pública dá 401;
  - `dmzbot identity audit verify` confirma a cadeia.
- [ ] **Modo local:** a suíte atual passa, e o desktop abre e pareia como hoje.
- [ ] **Conferência na tela:** as telas públicas e as Configurações em Marinho e Marfim, larga e estreita, no Simple e no Advanced.
- [ ] **Revisão do diff inteiro.**
- [ ] **Registro em `.superpowers/sdd/2026-12-12-07-iam-identidade/`:** `ledger.md` e `report.md`, e depois a 07 `entregue` no registro, commitados na branch antes de marcar pronto.
- [ ] **PR:** push, rascunho com Auto-fix, `full-ci`, `git merge main`, gate verde, pronto uma vez e merge automático.
- A saída é o teste do usuário no ambiente funcional, com o modo servidor na fixture isolada.
