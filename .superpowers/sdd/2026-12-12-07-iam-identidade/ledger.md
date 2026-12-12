# Ledger — 2026-12-12-07, Identidade: contas, senha, verificação por e-mail e sessões no modo servidor

Spec: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/specs/2026-12-12-identidade.md). Plano: [2026-12-12-identidade.md](../../../docs/contexts/identidade-e-acesso/plans/2026-12-12-identidade.md). Grilling: [grilling.md](grilling.md).

Branch: `dev/2026-12-12-07-iam-identidade` · PR: [#9](https://github.com/XxxPhEnOmxxX/DmzBot/pull/9) · CI: rascunho, só o job `static`

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, merge da `origin/main`, grafia MegaDmz | merge `a8a80ef24a` + o commit desta linha | — (documentação) |
| 1. Contratos e banco | `435cbea306` + `9afbf061bc` (fix) | `db.test.ts`, `audit.test.ts` e `shared/identity/types.test.ts`: `Cannot find module` de `db.ts`, `audit.ts` e dos contratos (3 arquivos) |
| 2. Modo servidor e partida | `84c8df2d46` | `request-auth.test.ts`: `expected 'owner' to be 'service'`; `server-mode.test.ts`: `Cannot find module './server-mode.ts'`; no e2e, as rotas de pareamento respondiam 200/400/401/403 e o servidor subia com `DMZ_MODE=xyz` |
| 3. Senha | `2e94f6d23a` | `password.test.ts`: `Cannot find module './password.ts'` |
| 4. Limites de tentativas | `16548f4cfe` | `throttle.test.ts`: `Cannot find module './throttle.ts'` |

## Execução

- Sessão executora separada (Sonnet 5.5), revisada pela orquestradora, no lugar do “Execução inline, nesta sessão” do plano, por decisão do usuário (“Primeira onda em três equipes”, `docs/changes/decisions.md`).
- Base para classificar falhas como anteriores à 07: `49ee117b3d` (`origin/main` trazida na Tarefa 0), no lugar de `e84745cf10`.
- Catálogo em português: `src/locales/pt-br.json` (o plano escreve `pt-BR.json`).
- Sem subagentes: a revisão final do diff é feita pelo próprio executor e revista pela orquestradora.
- O ledger versionado é este `ledger.md`; o `progress.md` que a skill de execução prevê não é usado, porque o contrato só versiona `grilling.md`, `ledger.md` e `report.md`.

## Decisões de detalhe

### Antes da Tarefa 1: interfaces compartilhadas entre tarefas

- 1 → 2 a 10: `openIdentityDb(dataDir)`, `withTransaction(db, fn)` e `appendAudit(db, entry, now)`; as tabelas do schema 1 são o contrato das tarefas 3 a 9. Sem conflito.
- 3 → 6 a 9: `hashPassword`, `verifyPassword`, `passwordRefusal`. 4 → 7 e 8: `checkThrottle`, `recordFailure`, `recordSuccess`, `clientAddress`. Sem conflito.
- 5 → 6 a 8: fila de e-mail e modelos. 6 → 7 e 8: `links.ts` e `people.ts`. 7 → 8, 9 e 10: sessões e `request-auth`. Sem conflito.
- 9 → 10 e 12 a 14: rotas e `shared/identity/types.ts`. Sem conflito.

### Tarefa 1

- `appendAudit` recusa ser chamado fora de uma transação; `withTransaction` entra na transação já aberta em vez de aninhar outra.
- `person.reset-link` entra no catálogo de ações sensíveis: a tabela HTTP da spec marca `…/reset-link` como sensível, e a lista em prosa não o cita.
- O bloqueio de 24 h fica em `people.sensitive_blocked_until` e é copiado para a sessão que nasce (`sessions.sensitive_blocked_until`), porque a redefinição encerra todas as sessões antes de o bloqueio valer.
- Colunas além da tabela da spec: `people.last_sign_in_at` (“último acesso” em Pessoas), `devices.ip_prefix` (“local aproximado”), `links.new_email` (troca de e-mail), `challenges.sent_at` (60 s entre envios), `device_hash` e `session_id`.
- O teste do modo 0600 é pulado no Windows (o sistema não tem o bit); roda no gate Linux.

### Revisão da orquestradora sobre a Tarefa 1

- `verifyAudit` passa a comparar o fim da cadeia com `sqlite_sequence` (`9afbf061bc`; 4 testes vermelhos antes, com `{ ok: true }`). Detalhe além do pedido: a poda guarda também `audit_anchor_seq`, para que uma tabela esvaziada à mão depois de uma poda parcial não passe por tabela podada.
- Os cinco arquivos `2026-12-12-identidade$page-*.png` (nome quebrado) saíram de `docs/contexts/identidade-e-acesso/specs/mockups/`, com autorização do usuário repassada pela orquestradora. A pasta `2026-12-12-identidade/` fica intacta.

### Rota pública de confirmação do e-mail novo

- A spec ganha `POST /api/identity/email/confirm` (pública, com o token) e a confirmação entra nos limites de tentativas. A tabela HTTP não tinha a rota que consome o link enviado ao endereço novo.
- Aprovação do usuário, dada na sessão da orquestradora e repassada por ela: à pergunta “Posso acrescentar a rota pública `POST /api/identity/email/confirm` à spec da 07?”, respondeu “Sim, acrescente”. Vale só para essa rota.
- Código nas Tarefas 8 (`email-change.ts`) e 9 (`identity-public.ts`, `public-routes.ts`), com teste vermelho primeiro; a tela do link na Tarefa 12. Token `email-confirm` de uso único, 30 min, por `POST` a partir do fragmento; corpo de até 8 KB; `Origin` e `Sec-Fetch-Site` conferidos; o endereço muda na mesma transação da auditoria; token inválido, expirado ou usado dá a resposta genérica de link inválido; endereço já de outra conta recusa sem revelá-la; não cria sessão.

### Tarefa 2

- `DMZ_MODE` vazio vale como ausente (um Compose costuma passar `DMZ_MODE=${DMZ_MODE:-}`); espaços nas pontas são ignorados; `Server` é recusado.
- Ruling: o 404 das rotas de entrada do modo local é uma guarda só em `server/index.ts`, antes de qualquer rota, em vez de editar `routes/email-sign-in.ts` e `routes/pairing-code.ts` — cobre também o `GET` e o `DELETE` de `/api/auth/pairing`, que vivem no `index.ts`. Custo se errado: nenhum comportamento observável muda.
- A guarda cobre todas as entradas do modo local, não só as três que a spec nomeia: `/api/pair`, `/pair/extension`, `/api/auth/member-code` e `/api/auth/cli-login` também emitiriam sessão do registro antigo. Um teste compara a lista com `remoteAccessPaths(false)`.
- A resposta é 404 com `code: "server_mode"`, que o `dmzbot pair` traduz numa frase; o `dmzbot serve` deixa de sugerir `access add` no modo servidor.
- `server/sign-in-code.e2e.test.ts` é pulado no Windows; roda no gate Linux.

### Correção da Tarefa 2, achada na Tarefa 3

- `server/bot-box/env.test.ts` exige uma decisão para cada nome `DMZ_`, e `DMZ_MODE` não tinha: `DMZ_MODE` entrou em `SERVER_ONLY_DMZ` (catraca que ganha entrada nova). Os testes focados da Tarefa 2 não incluíam esse arquivo.

### Lembretes da orquestradora

- Tarefa 7: no modo servidor, nenhuma sessão do registro antigo (`server/sessions.ts`) autentica, seja por cookie, bearer ou stream ticket; um arquivo de sessões que já exista na pasta de dados não dá acesso. Com teste vermelho.
- Entrega: o `static` pede `verify Windows locally`, então as checagens focadas do Windows de `docs/changes/pull-requests.md` entram no gate final e na tabela do PR. Os testes pulados no Windows (`sign-in-code.e2e`, `cli-service-trust.e2e`, modo 0600) têm de aparecer como rodados no gate Linux.

### Tarefa 3

- A primeira lista (`2e94f6d23a`) era o `10k-most-common.txt` sem alteração; foi trocada, abaixo.
- Com o mínimo de 12 caracteres, só 10 entradas da lista têm tamanho para chegar à comparação: a regra de senha comum barra pouco além do tamanho. Informado à orquestradora.
- A comparação com a lista, o e-mail, o nome e o nome do servidor ignora maiúsculas. Nome ou nome do servidor com menos de 3 caracteres não recusa senha. Do e-mail conta só o endereço inteiro, como a spec diz.
- O tamanho conta caracteres (pontos de código) depois do NFC, não unidades UTF-16.
- `verifyPassword` devolve `false` para hash ilegível ou com custo fora de faixa (`ln` 1–20, `r` 1–16, `p` 1–4), para que uma linha corrompida não peça gigabytes.
- Fila cheia lança `PasswordQueueFull` com `retryAfterSeconds`; a rota (Tarefa 9) responde 503.
- `scripts/bundle-server.mjs` copia a lista e a licença MIT para `dist-server/identity/`, ao lado do bundle (conferido com `pnpm build:server`).

### Tarefa 4

- Janela fixa de 15 min a partir da primeira falha; o bloqueio dura 15 min e, ao acabar, a contagem recomeça. Tentativa recusada por espera ou bloqueio não conta.
- A chave da conta é o SHA-256 do e-mail digitado (exista a conta ou não), porque há quem digite a senha no campo de e-mail. Contadores vencidos são apagados a cada falha, para que e-mails inventados não encham a tabela.
- `clientAddress(req, { proxySocket })`: `proxySocket` diz se `DMZ_TUNNEL_SOCKET` está configurado; a conexão do socket é a sem endereço de par (`ipcPeer`). Endereço que não é IP vira `unknown`.
- Para a Tarefa 7: `checkThrottle` antes do `scrypt` não impede tentativas simultâneas da mesma conta; a entrada tem de atender uma por conta de cada vez, refazer o `checkThrottle` depois de pegar a vez, limitar a espera na fila (um ataque a uma conta não pode prender conexões sem fim) e manter a resposta da conta bloqueada igual à da senha errada, também no tempo (orquestradora).

### Troca da lista de senhas comuns

- Só 10 das 10.001 entradas da primeira lista tinham 12 caracteres ou mais, então a regra quase não barrava nada.
- Aprovação do usuário, dada na sessão da orquestradora e repassada por ela: à pergunta “Posso trocar a lista atual por essas 10.000 senhas, incluindo o download do arquivo de 8,6 MB do SecLists?”, respondeu “Sim, troque a lista”. Vale só para essa lista; nenhum pacote novo.
- Lista nova: as primeiras 10.000 entradas distintas com 12 a 128 caracteres de `xato-net-10-million-passwords-1000000.txt`, no mesmo commit do SecLists. O arquivo baixado foi apagado e não entrou no repositório. Origem, filtro e SHA-256 em `third_party/seclists/README.md`.

### Correção da Tarefa 3, achada pelo CI do PR

- O check `Server installer` falhou em `2e94f6d23a`: o `.dockerignore` exclui `third_party/`, e o `pnpm build:server` da imagem não achava a licença que passou a copiar. `.dockerignore` libera `third_party/seclists/LICENSE`, com teste em `password.test.ts`. Conferido no Docker do WSL que a licença entra no contexto de build; a imagem inteira fica para o check do PR.


### Server installer vermelho: falha anterior à 07

- Execução 49005054321 (head `2e64eb05be`): a imagem do checkout constrói e instala; falha só a fase que atualiza a partir de `ghcr.io/xxxphenomxxx/dmzbot:v0.1.182` (`denied`). O nome veio do `c40244b39c` (2026-12-10-08). As branches 12-13 e 12-12 falham igual.
- Classificada como anterior à 07 (confirmada pela orquestradora, que leva a correção ao usuário como mudança à parte). Não mexer em `deploy/e2e/run.sh`.

### Tarefa 5

- Primeiro teste vermelho: os três arquivos novos, com `Cannot find module './mail.ts'`, `'./mail-templates.ts'` e `'./smtp-config.ts'`.
- A configuração fica na seção `smtp` do `config.json`, gravada por `saveConfig` e fora do `PATCH /api/config`: só a rota de identidade a altera (Tarefa 9).
- A senha gravada só é mantida, sem redigitar, para o mesmo servidor e usuário, para não ir a outro endereço.
- `DMZ_SIGNIN_SMTP_URL` ilegível conta como não configurado, sem repetir a URL.
- Fila em memória: 3 tentativas (esperas de 2 s e 10 s), 4 conexões ao mesmo tempo, 200 mensagens retidas; reiniciar o servidor descarta a fila.
- `server/sign-in-mail.ts` não mudou; a identidade tem a própria mensagem, com HTML, e reaproveita `smtpOptions`.
- Verificação: os três arquivos com 42 testes passando; `pnpm lint`, `pnpm typecheck` e `pnpm build:server` com saída 0; lote com catracas e configuração (64 arquivos): 1123 passaram, 29 pulados, 5 falharam em `server/workspace-backup.test.ts` por `EPERM` ao criar link simbólico no Windows (arquivo não tocado pela 07; rodar no gate Linux).
- Na primeira rodada desse lote também falharam `server/identity/server-mode.e2e.test.ts` (na suíte, motivo não capturado) e um teste de `server/registry-c2-env.e2e.test.ts` (tempo esgotado); os dois passaram sozinhos e na segunda rodada. Observar no gate.
- A conferir com a orquestradora: o backup do workspace não exclui o `identity.db` (`excludedWorkspaceAuthPath`), então ele leva os hashes de senha e de sessão.

### Tarefa 6

- Primeiro teste vermelho: os quatro arquivos novos, com `Cannot find module` de `cli.ts`, `import.ts`, `links.ts` e `people.ts`.
- **Regra do último admin (confirmada pela orquestradora):** recusa a mudança que tira o último admin ativo quando ainda há outra pessoa ativa além do owner, ou quando não há owner ativo. Se o owner for a única pessoa ativa que resta, a mudança passa. Lida como “o owner sempre conta”, a exceção anularia a regra.
- Só `member` tem exceção de verificação; promover a admin volta para “seguir o servidor”.
- Desativar encerra sessões e revoga tokens, e mudar de papel revoga tokens, na mesma transação (`people.ts`). A Tarefa 7 calcula os escopos pelo papel atual da pessoa.
- `owner create` de novo com outro e-mail: o pendente volta ao papel anterior, ou some se o próprio comando o criou. A senha e o código gravados pelo link anterior são apagados.
- Import: marca `imported_at` em `settings` e não roda de novo; `owner` de `team-people.json` entra como admin; quem tem `leftAt` fica de fora. A auditoria guarda só contagens. A ligação na partida do servidor é da Tarefa 9.
- Para a Tarefa 8: `owner recover` só gera o link; encerrar as sessões e ligar o bloqueio de 24 h acontece ao usá-lo.
- Para a Tarefa 9 (orquestradora): teste de que `GET /api/config` não devolve a seção `smtp`.
- Verificação: 36 testes novos passando; `pnpm lint`, `pnpm typecheck` e `pnpm build:server` com saída 0; lote (107 arquivos, com catracas e CLI): 1630 passaram, 46 pulados, 4 falharam em `server/bot-box/sign-in-masks.test.ts`, que cria links simbólicos (`EPERM` no Windows; código não tocado pela 07). Rodar no gate Linux.
- Correção (orquestradora): mudar de papel apaga os links `reset` não usados e os desafios abertos; desativar apaga todos os links não usados e os desafios. Nas Tarefas 7 e 8, quem consome link ou código confere de novo o estado e o papel no momento do uso.

### Tarefa 7

- Vermelho primeiro: os cinco arquivos novos falharam com `Cannot find module` (`sessions.ts`, `challenges.ts`, `mfa-policy.ts`).
- Portão: com `identity` ou `DMZ_MODE=server`, só o `identity.db` abre sessão; cookie, bearer e ticket do registro antigo dão 401, mesmo antes da ligação no `index.ts`.
- Escopos pelo papel atual a cada requisição; token `dmzt_` só com `client`; troca de papel encerra com `session_role_changed`, desativação com `session_revoked` (coluna `end_reason`, e não o `session-ends.ts` do registro antigo).
- Espera ou bloqueio da conta: a mesma recusa genérica, depois do mesmo `scrypt`, sem contar falha. Origem bloqueada: resposta `throttled` (429 na Tarefa 9), sem `scrypt`.
- Uma tentativa por conta de cada vez, com no máximo 5 na fila; a sexta é recusada na hora.
- Os contadores da conta só zeram quando a sessão nasce, não na senha certa, para o código não ganhar tentativas sem fim.
- Sessão com troca de senha exigida alcança também a reautenticação, `GET /api/identity/me` e `GET /api/auth/session`, além da troca e da saída: sem elas a tela não consegue trocar a senha.
- Para a Tarefa 9: passar `identity` às três chamadas de `resolveRequestAuth` (`index.ts` duas, `routes/threads.ts`); `sessions.isLive`, `onSessionRevoked`, `issueStreamTicket` e a reemissão do cookie consultam o registro antigo e precisam do ramo do modo servidor; rotas públicas antes do portão (um cookie velho dá 401); `CLIENT_ALLOW` para `/api/identity/me…`; `busy` é 503 com `Retry-After`; gravar o cookie `__Host-dmz_device`.
- Catálogo: a chave nova entrou em `en.json` e `pt-br.json` sem `--record-hashes`, que gravaria também 414 hashes alheios e que o próprio script reserva ao release; `pnpm i18n:check` passa assim. Antes das telas, confirmar com a orquestradora.
- Regressão da Tarefa 6 achada aqui: o comentário `DMZ_SIGNIN_*` em `import.ts` falhava em `server/bot-box/env.test.ts`, que só lê arquivos rastreados pelo git, então o lote anterior ao commit não a via. Corrigida em `736d75f8d1`. Desde então, as catracas rodam com os arquivos já no índice.
- Verificação: lint, typecheck e `build:server` com saída 0; lote (116 arquivos): 1823 passaram, 46 pulados, 6 falharam: 4 em `sign-in-masks.test.ts` (`EPERM` de symlink), 1 em `env.test.ts` (a regressão acima) e 1 em `mcp-sign-in-card.test.ts`, que passa sozinho e repetido (instável sob carga). Catracas depois da correção: 227 passaram, 18 pulados.
- Correção (orquestradora): a auditoria não registrava entrada recusada nem códigos. Vermelho primeiro em `sign-in.test.ts`; `signin.refused`, `code.sent`, `code.resent`, `code.accepted` e `code.refused` entram na mesma transação da contagem ou do desafio, com a pessoa (quando existe) e o prefixo do IP. Espera e origem bloqueada não gravam.
- Desvio do plano, confirmado pela orquestradora: não rodar `--record-hashes` (`docs/localization.md` reserva ao release); só `pnpm i18n:check`.

### Tarefa 8

- Vermelho primeiro: os cinco testes novos falharam com `Cannot find module` (`reauth.ts`, `recovery.ts`, `unlock.ts`, `email-change.ts`, `script-tokens.ts`).
- `attempts.ts` (novo) tira do `sign-in.ts` os limites, a linha de auditoria, a fila por conta e o envio; a fila agora é uma só para entrada, reautenticação e troca de senha.
- O bloqueio de 24 h fica em `people.sensitive_blocked_until` (vale em toda sessão da pessoa); a coluna de `sessions` não é usada. Bloqueio vem antes de `reauth_required`.
- Recuperação: no máximo 3 mensagens por conta em 1 h, contadas pela auditoria (`password.forgotten`); cada pedido conta uma vez no limite da origem; a busca da conta roda depois da resposta, numa fila de até 100.
- Redefinição concluída também apaga os demais links da pessoa (troca de e-mail pendente incluída) e zera o contador de falhas da conta.
- Trocar a própria senha encerra as outras sessões (spec, Q27) e mantém os tokens (a spec só revoga na redefinição).
- Link de `redefinir` criado por admin nunca vale para o owner; o de `owner recover` vale.
- O código de reautenticação prende-se à sessão (`device_hash` = hash do id da sessão). Sem rota de reenvio: pedir a senha de novo gera outro código.
- Verificação: `server/identity`, `request-auth`, catracas, `vocabulary` e `docs`: 350 passaram, 1 pulado; lint, typecheck e `build:server` com saída 0.
- Correção (orquestradora): o admin não redefine a própria senha por link; o link de admin só vale enquanto quem o criou é admin ativo; troca de e-mail com teto de 3 pedidos por hora, contado e auditado antes de olhar o endereço (`limit`, 429 na rota); `adminReset`, `requirePasswordChange` e `adminUnlock` recebem o `client`; teste do link de `owner recover` acrescentado. 353 passaram, 1 pulado; lint e typecheck 0.

### Tarefa 9

- Vermelho primeiro: `routes.e2e.test.ts`, 31 de 32; o primeiro foi `/api/health` respondendo `{app:"dmzbot"}` em vez de `{ok:true}`.
- Ligação: `server/identity/service.ts` (`createServerIdentity`) monta tudo; o `index.ts` ganha 6 linhas. `useIdentityGate` em `request-auth.ts` cobre as três chamadas de `resolveRequestAuth` sem editá-las. `takeOverSessions` troca `isLive`, `onSessionRevoked` e `issueStreamTicket` do registro só no modo servidor; o ticket de stream é de um uso, em memória, por 60 s.
- Encerramento vindo de outro processo: varredura de 1 s sobre as sessões já vistas, mais uma a cada mudança feita pelas rotas.
- A importação das pessoas existentes (`import.ts`) passa a rodar na partida em modo servidor.
- Ruling: `/api/health` responde `{ok:true}` a quem chega pelo proxy ou por fora; no loopback continua `{app:"dmzbot"}`, porque CLI, MCP, Electron e o healthcheck do `Dockerfile` leem esse campo. Por isso o `Dockerfile` não muda. Custo se errado: um processo local vê o mesmo que via antes.
- Ruling: o descritor visto de fora é `{environmentId, label, capabilities:{remoteSessions:true, identity:true}}`, sem versão; `identity` é o sinal que a tela da Tarefa 11 pode ler. No loopback não muda.
- Ruling: ações de admin sobre o owner respondem 403; a ordem é papel, reautenticação, alvo.
- Ruling: os cookies `__Host-` saem com `Max-Age` do prazo máximo da sessão; o prazo de inatividade vale no servidor, sem reemissão.
- ~~Atenção para as Tarefas 11 a 14: CSP com `default-src 'self'`.~~ Substituída pela decisão de 2026-12-12 (seção ao fim): a CSP é só `frame-ancestors 'none'; object-src 'none'; base-uri 'none'`.
- Cobertura acrescentada depois do verde (passou de primeira): ticket de stream, aparelhos, encerrar, link de redefinição, desbloquear, exigir troca, cancelar convite e o modo local sem `DMZ_MODE`.
- Verificação: e2e 34 passaram; lint, typecheck, `build:server` e `i18n:check` com saída 0; lote amplo: 1882 passaram, 46 pulados, 6 falharam: 4 em `sign-in-masks.test.ts` (`EPERM` de symlink, anterior) e 2 em `session-credentials.e2e.test.ts`, que passam sozinhas em duas rodadas (instável sob carga).

### Correções da revisão da Tarefa 9

- Cabeçalhos (`07849101d6`): os da spec são o padrão; CSP e Referrer-Policy do handler prevalecem, salvo o `PAGE_HEADERS` de `static-files.ts`; `nosniff` sempre e `no-store` em `/api/identity/*`. Vermelho primeiro: `http-guard.test.ts` (7 de 9).
- Envio do código e auditoria. Vermelho primeiro: 7 falhas em `code-delivery.test.ts` e `routes.e2e.test.ts` (o `signIn` respondia `code` com o SMTP fora).
- Ruling: a resposta `mail` leva `Retry-After: 60` — a spec não dá o número, e 60 s é o intervalo do reenvio — custo se errado: trocar uma constante (`UNSENT`).
- Ruling: no reenvio que falha, o código anterior volta a valer (o entregue antes continua na caixa da pessoa), mas o envio conta para o limite de 3 — devolver a contagem permitiria reenvio sem limite contra um SMTP fora.
- Ruling: falha de envio grava `code.failed` na auditoria; `code.sent`/`code.resent` passam a significar aceito pelo SMTP ou ainda a caminho depois do teto de 10 s.
- Verificação: `server/identity` 254 passed, 1 skipped; `server/bot-box/env` e `ratchet` 21 passed; lint e typecheck saíram com 0.

### Tarefa 10: catracas

- Vermelho primeiro: `get-side-effect-ratchet.test.ts` não carregava (`server/request-context.ts` não existia); a catraca de rota pública listou 2 159 respostas fora da lista (403 "pareie este aparelho" a quem chega sem credencial) e, depois, `GET /api/brand`.
- Prova de que pegam: com uma rota `/api/made-up` sem sessão e um `DELETE` em `GET /api/identity/me` injetados por um momento em `service.ts`, as duas catracas falharam; a injeção foi desfeita antes do commit.
- Correção: no modo servidor, quem chega sem credencial e não está no loopback recebe 401 `serverError.identity.signIn` (chave nova em `user-errors.ts`, `en.json` e `pt-br.json`). O modo local não muda.
- Pendência de contrato: `GET /api/brand` responde sem sessão em qualquer modo (`server/index.ts`, nome e ícone para a tela de entrada) e não está na lista pública da spec. A catraca o registra como exceção com motivo; a lista não mudou. Falta decidir se entra na spec.
- Ruling: o guarda só existe no modo servidor (o `beforeGate` marca a requisição); lança com `DMZ_GET_WRITES=throw`, que só os testes definem, e em produção registra uma vez por rota, sem corpo, identificador ou nome de arquivo — custo se errado: perder a repetição no log.
- Ruling: exceções de escrita em `GET`: `sessions.last_used_at` (prazo deslizante) e `script_tokens.last_used_at`. A do dispositivo, citada no plano, não entrou: nenhum `GET` a grava.
- Ruling: a varredura sem sessão usa GET, POST, PUT, PATCH e DELETE; `404` só é aceito nas rotas de pareamento, que não existem no modo servidor.
- Verificação: `server/identity`, as duas catracas novas, `env`, `ratchet`, `request-auth` e `atomic`: 39 arquivos, 389 passed, 5 skipped; lint, typecheck, build:server e i18n:check saíram com 0.

### Decisão do usuário sobre `/api/health` (2026-12-12)

- Aprovado o desvio do M5: `/api/health` continua `{app:"dmzbot"}` no loopback e responde `{ok:true}` a quem vem de fora ou pelo proxy. Palavras dele: “Sim, pode manter”. Spec e plano ajustados; o `Dockerfile` não muda.

### Passagem (Tarefas 11 a 15)

#### Estado

- Tarefas 0 a 10 feitas, revisadas até a 9; a 10 (`6698a5150d`) aguarda a revisão da orquestradora. A 11 não começou.
- Últimos commits: `880b78ea9c` (Tarefa 9), `07849101d6` e `e4a4070435` (correções da revisão), `6698a5150d` (Tarefa 10) e o desta passagem.
- PR em rascunho: #9. No rascunho só roda `static`, e o check `CI` fica vermelho (esperado). Dois jobs de instalador falham com `ghcr` negado, falha anterior à 07.
- Falta, pelo plano: Tarefas 11 a 15 e “Verificação e entrega” (gate inteiro na cópia Linux do WSL, ainda não rodado; parar antes do `gh pr ready`).

#### Como rodar

- Testes de identidade (PowerShell ou Bash): `pnpm exec vitest run server/identity shared/identity`; catracas: `pnpm exec vitest run scripts/testing server/bot-box/env ratchet`. Nunca `pnpm test` inteiro no Windows.
- `git add` de arquivo novo antes das catracas: `server/bot-box/env.test.ts` só lê arquivos versionados.
- Servidor em modo servidor para testar tela: `server/testing/identity-server.ts` (`startIdentityServer`) sobe a fixture isolada com pasta temporária e dá o cookie de um owner sintético. Exige `DMZ_MODE=server`, `DMZ_PUBLIC_URL` https e SMTP; para o app compilado, `pnpm exec vite build` e `DMZ_STATIC_DIR=dist` (o `pnpm build` estourou a memória aqui; `NODE_OPTIONS=--max-old-space-size=8192`).
- Os cookies são `__Host-` e `Secure`: no navegador sobre `http://localhost` é preciso um proxy de teste que reescreva `Host`, `Origin` (para o valor de `DMZ_PUBLIC_URL`) e `X-Forwarded-For` e injete o cookie.
- Dono pela linha de comando: `dmzbot owner create --email …`, `owner recover`, `identity audit verify` (`--data-dir`).

#### Contratos que as telas usam

- Tipos e validação: `shared/identity/types.ts` (pedidos em zod; `SignInResponse`, `LinkCheckResponse`, `MeResponse`, `DeviceInfo`, `ScriptTokenInfo`, `CreateTokenResponse`, `PersonInfo`, `PolicyResponse`, `SmtpResponse`). Ações sensíveis: `shared/identity/sensitive-actions.ts`.
- Sinal do modo servidor: o descritor `/.well-known/dmzbot/environment`, visto de fora, traz `capabilities.identity: true` e não traz versão.
- Páginas dos links (token no fragmento `#`): `/convite` (72 h), `/redefinir` (30 min), `/desbloquear` (15 min), `/confirmar` (30 min), `/configurar` (1 h).
- Rotas sem sessão (todas `POST`, corpo até 8 KB; lista em `server/identity/public-routes.ts`):
  - `sign-in` `{email,password,language?}` → `{status:"done"}` com cookies, ou `{status:"code",challengeId,email}` (e-mail mascarado);
  - `sign-in/code` `{challengeId,code}` → `{status:"done"}`; `sign-in/code/resend` `{challengeId}`;
  - `links/check` `{token}` → `{kind,email,serverName}`;
  - `invites/accept` `{token,name,password,language?}` → `{status:"done"}`;
  - `recovery` `{email}`; `recovery/complete` `{token,password}`; `unlock` `{token}`; `email/confirm` `{token}`;
  - `setup` `{token,name,password}` → `{status:"smtp",email,smtp}`; `setup/smtp` `{token,smtp?}` → `{status:"code",email}`; `setup/code` `{token,code}` → `{status:"done"}`.
- Com sessão: `GET /api/auth/session` (inclui `person`), `POST /api/auth/logout`, `GET /api/identity/me`, `POST /api/identity/reauth` `{password}` e `reauth/code` `{challengeId,code}`, `me/password`, `me/email` (responde `{status:"sent"}`), `me/devices` (GET, `DELETE /:id`, `POST sign-out-others`), `me/tokens` (GET, POST, `DELETE /:id`).
- Admin: `GET people`, `POST invites` → `{id,link}`, `POST invites/:id/resend`, `DELETE invites/:id`, `PATCH people/:id`, `POST people/:id/{require-password-change,reset-link,sign-out,unlock}`, `GET|PATCH policy`, `GET|PUT smtp`, `POST smtp/test`.
- Recusas (corpo com `error` e a chave `serverError.identity.*`): 401 credencial ou código errado na entrada (400 nas outras rotas); 401 `signIn` sem credencial; 401 `reauthRequired` com `code:"reauth_required"` (a sessão continua valendo: pedir a senha e repetir a ação); 403 `forbidden`, `blocked` (com `until`, 24 h após recuperação), `owner`, `origin`, `passwordChangeRequired`; 404 `missing`; 409 `exists`, `lastAdmin`, `smtpEnv`; 410 `expired`; 400 `link`, `password` (com `reason`), `email`, `exception`, `domain`, `invalid` (com `detail` no SMTP); 429 `throttled` com `Retry-After`; 502 `mail` com `Retry-After: 60` (e `detail` no SMTP); 503 `busy` com `Retry-After`.
- Avisos: evento `{kind:"identity",type:"identity",reason}` no stream, com `reason` `people`, `sessions`, `tokens`, `policy` ou `smtp`. Sessão encerrada fecha o stream dela. O ticket de stream vale uma vez, por 60 s.

#### Decisões que não se reabrem

- Grilling, ADR 0005, spec e plano estão aprovados pelo usuário; o desvio do `/api/health` também.
- Sem `DMZ_MODE`, nada muda no modo local, e nenhum teste existente é editado, salvo catracas que ganham entradas.
- SMTP obrigatório no modo servidor; papéis owner, admin e member são provisórios até a 08; a confiança `service` do loopback fica até a 08; o owner só nasce pela linha de comando e nenhuma rota de admin o alcança.
- A CSP é a da spec. Afrouxá-la é decisão do usuário.
- Nenhum pacote npm ou versão nova. Catálogo em português: `src/locales/pt-br.json`. Nome da empresa em tudo o que for criado: MegaDmz.

#### Violações de CSP medidas no app compilado (2026-12-12)

Conta sintética, modo servidor, Chromium; só medição, nada mudou. Política: `default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'`.

| Diretiva | Recurso | Tela | Efeito |
|---|---|---|---|
| `script-src` (por `default-src`) | `eval` em `template-add-*.js` | carga do chat | nenhum observado |
| `img-src` | `data:image/webp` e `data:image/png` | chat, barra lateral, Apps | avatares, mascotes e logos quebrados |
| `img-src` | `https://www.google.com/s2/favicons?domain=…` (slack, zapier, salesforce) | chat e Apps (“Conectar apps”) | ícones quebrados |
| `img-src` | `blob:` | imagem criada no teste, dentro da página | prévia de anexo e mídia em `blob:` não carrega (pelo código) |
| `font-src` | `data:font/woff2` embutida no CSS do KaTeX | resposta com fórmula | fórmula com fonte substituta |
| `style-src-elem` | `<style>` criado em tempo de execução | resposta com diagrama Mermaid | diagrama sem estilo |
| `style-src-attr` | atributo `style` em HTML inserido como texto (Shiki, Mermaid) | resposta com bloco de código | código sem realce de cor; KaTeX e estilos do React não são afetados |

- Quadros `srcdoc` herdam a política: num quadro de teste, `<style>`, `style=` e imagem `data:` foram bloqueados, e um script inline num quadro `sandbox="allow-scripts"` com a própria CSP permissiva não rodou. Atinge a prévia de “Apps publicados” e a de blocos HTML; o conteúdo real desses quadros não foi capturado.
- Não medido, só pelo código: o worklet de áudio da chamada ao vivo carrega de `blob:` (`src/lib/live-call-gemini-audio.ts`) e seria bloqueado.
- Sem violação nova nas páginas de Configurações, Mapa da equipe, Automações, Caixa de entrada e “Criar ou compartilhar”. Não percorridas: perfil do bot, “Tela do bot”, popover de contexto, chamada ao vivo e visualizadores de arquivo.

#### Testes instáveis e falhas no Windows

- `server/bot-box/sign-in-masks.test.ts`: 4 falham no Windows (`EPERM` de symlink), anterior à 07.
- `server/session-credentials.e2e.test.ts`: “keeps a thread's Claude process…” e “honours a thread's credential only while its turns run…” falham sob carga e passam sozinhas.
- Lote amplo depois da Tarefa 10 (127 arquivos): 1905 passed, 4 failed (só `sign-in-masks.test.ts`), 46 skipped; `session-credentials.e2e` sozinho: 3 passed.

#### Pendências (resolvidas em 2026-12-12, ver “Decisões do usuário de 2026-12-12 sobre as pendências”)

- CSP: decisão do usuário. Como está, o app no modo servidor perde avatares, ícones, realce de código, estilo de diagramas, fontes de fórmula e prévias em `srcdoc`.
- `GET /api/brand` responde sem sessão e não está na lista pública da spec; a catraca o registra como exceção. Recomendação: entrar na lista da spec.
- Backup do `identity.db`: sem resposta do usuário; não mudar.
- Gate inteiro no WSL e revisão final do diff: não feitos.

### Decisões do usuário de 2026-12-12 sobre as pendências (delegação em `docs/changes/decisions.md`)

Palavras dele: “Podemos implementar o CSP em algo futuro assim que consolidarmos a primeira versão funcional do projeto e definirmos as superficies vulnarávéis” e “Sim, siga todas as recomendações”. Desvios aprovados da spec e do plano, no molde do `/api/health`; spec e plano ajustados.

- **CSP adiada.** Vermelho primeiro: `http-guard.test.ts` (1 de 9, estáticos com a política antiga). Agora: `frame-ancestors 'none'; object-src 'none'; base-uri 'none'`, sem `default-src`, na API e nos estáticos; `nosniff`, `Referrer-Policy`, `no-store` em `/api/identity/*` e a precedência do `PAGE_HEADERS` ficam. A política completa tem linha própria no registro (2026-12-12-20), apontando para a tabela de violações acima, que continua valendo como medição da política antiga. As Tarefas 11 a 14 conferem as telas sob a mínima.
- **`GET /api/brand` pública.** Entrou em `PUBLIC_GETS` e na spec; a exceção `BEFORE_THIS_CHANGE` da catraca saiu. O teste não ficou vermelho antes: a catraca lê a lista, então a mudança é a própria lista.
- **`identity.db` fora do backup do workspace.** Vermelho primeiro: `workspace-backup-policy.test.ts` (`identity.db`, `-wal`, `-shm` e `-journal` não eram excluídos). `excludedWorkspaceAuthPath` agora os exclui. O backup do servidor é da 2026-12-12-09.
- **`enterWith` e temporizadores (observação da revisão da Tarefa 10): não é real nos caminhos da identidade.** O único temporizador (varredura de 1 s) nasce na partida, fora de requisição. As filas de e-mail e de recuperação só são alimentadas por `POST`; nenhum `GET` envia e-mail nem inicia temporizador. Nada mudou. Resta o risco genérico de um temporizador iniciado dentro de um `GET` de outra parte do servidor herdar `reads: true`; nenhum apareceu nas varreduras da catraca. Ignorar o contexto depois do fim da resposta enfraqueceria a catraca (escrita depois do `res.end` deixaria de ser vista), por isso não foi feito.

### Tarefa 11 (commit `5f0911ac0a`)

- `TextField` (text, email, password com mostrar/ocultar, code de 6 dígitos com colagem) e `DataList` (linhas, vazio de uma linha, carregando com `aria-busy`), mais a seção “Identity and access” do `DESIGN.md`. Vermelho primeiro: os dois testes DOM (12 testes) falharam por módulo ausente.
- Verificação: lint e typecheck 0; `check:contrast` passa; `i18n:check` válido; testes de `src/locales`, touch-actions e `Select.guard` 71 passaram.

### Tarefa 12

- Telas públicas em `src/identity/`: entrar, código (reenvio após 60 s), esqueci, redefinir, convite, link inválido, desbloquear/confirmar e-mail (agem ao apertar o botão, nunca ao abrir), configuração do servidor em 3 passos, `SmtpForm` compartilhado. Vermelho primeiro: 5 arquivos de teste DOM escritos antes das telas; agora 35 testes passam.
- O token do link só vive na memória: lido do fragmento, apagado do endereço com `replaceState`, nunca lido da query. Os presets de SMTP ficam duplicados no cliente (não importa módulo do servidor).
- `src/main.tsx`: o descritor (`capabilities.identity`) decide. Links `/convite`, `/redefinir`, `/desbloquear`, `/confirmar`, `/configurar` e `/pair` abrem antes da leitura de sessão; no modo servidor `/pair` e a sessão ausente nunca mostram a `PairPage`. No modo local o descritor não diz `identity` e nada muda. `EnvironmentDescriptor` ganhou `identity?: boolean`.
- Chave `identity.forgot.title` do inglês agora tem `{server}`, igual ao pt-br.
- Verificação: lint 0, typecheck 0, `i18n:check` válido, `src/identity`, `src/locales`, `src/pair`, `src/lib/session` 157 passaram (3 todo).

### Tarefa 13

- Código: `src/identity/use-identity.ts` (o modo servidor se reconhece por `GET /api/identity/me`, que só ele responde), `ReauthDialog.tsx` (`useReauth().ask` repete a ação após a senha e o código), `IdentityAccount.tsx` (Você, senha, e-mail, código por e-mail só como texto, aparelhos, tokens só no Advanced, Sair), `IdentityPeople.tsx` (convite, estados, painel da pessoa), nova página `security` (`src/components/settings/pages/SecurityPage.tsx`: política, domínio dos convites, grupo “E-mail do servidor”, fonte `env` só leitura, “Enviar teste”). `settings-index.ts`: contexto `identity`, `security` só para admin, também no Simple; `PeoplePage` e `AccountPage` trocam para as telas novas no modo servidor e ficam como eram no modo local. `shared/settings-places.ts` regerado (gerador não roda com `node --experimental-strip-types` por causa do import sem extensão de `settings-index.ts`, anterior à 07; regerado por um teste temporário apagado) e `electron/preload.cjs` ganhou `security` na lista de páginas.
- **Ordem do vermelho:** nesta tarefa o código veio antes dos testes de `identity-settings.dom.test.ts` (11 testes, todos passam de primeira). Desvio do TDD registrado; os testes de catraca que já existiam (`settings-places`, `settings-pages-preload`) ficaram vermelhos ao incluir a página nova e provam a ligação.
- **Não feito, por falta de contrato no servidor:** “`ActivitySection`: os eventos de identidade”. A spec diz que os eventos aparecem para os admins na atividade, mas nenhuma rota entrega a auditoria do `identity.db` à interface (só o comando `identity audit verify`). Alternativas para a orquestradora: (a) uma rota `GET /api/identity/audit` só de admin, paginada, e a seção a lê; (b) deixar a atividade para a 08, que já tem a página Auditoria. Nada foi escolhido.
- Verificação: lint 0, typecheck 0, `i18n:check` válido, `src/identity` e `src/components/settings` (ver abaixo o resultado final).
- Resultado final: lint 0, typecheck 0, i18n:check válido, `src/identity` + `src/components/settings` + PeopleSection: 37 arquivos, 517 testes passaram. Falhas no Windows fora da 07, classificadas no gate do WSL: `server/drivers/codex-shared-home` (12), `phone-shared-vm.e2e`, `shared-computers.e2e/gate`.

### Tarefa 14: galeria e conferência visual

- `identity-preview.html` + `src/identity-preview.tsx`: componentes reais, dados falsos, `?view=` entrar, código, esqueci, redefinir, convite, link inválido, desbloquear, confirmar, configurar, conta, conta-avançado, pessoas, segurança, segurança-env, reautenticação; `skin=midnight|daylight`, `lang=`, `long=1` (e-mail de 60+ caracteres e nome em árabe). Todo pedido é respondido na própria página.
- Conferido no navegador do app em Marinho e Marfim, larga (1024) e estreita (375), com conteúdo longo. Capturas em `.superpowers/sdd/2026-12-12-07-iam-identidade/capturas/` (11 imagens).
- Achados e correções, num lote só: (1) a borda dos campos de `TextField` era `border-hairline/40`, cerca de 1,2:1 contra o fundo, abaixo dos 3:1 de contorno de controle; passou a `border-ink/50` (cerca de 3:1 nos dois temas); (2) as listas e formulários das páginas de Configurações (aparelhos, tokens, convite, pessoas, política, e-mail do servidor) ficavam soltos fora de cartão, desalinhados do rótulo do grupo; agora vão num `Panel` (`SettingsRows` com o mesmo respiro das linhas). Reconferido uma vez depois do lote.
- E-mail longo quebra em qualquer ponto (`break-all`) em vez de estourar a coluna; nome em árabe respeita `dir="auto"`.
- A CSP mínima não restringe estilo nem script; as telas não usam estilo embutido novo, então a conferência sob a mínima coincide com a do servidor de desenvolvimento. Não medi violação no app compilado (a medição de 2026-12-12 acima vale).
- `.claude/launch.json` criado só para a conferência (está no `.gitignore`, não vai no commit).
- Verificação: lint 0, typecheck 0, `check:contrast` passa, `src/identity` + TextField: 7 arquivos, 53 testes.

### Tarefa 15: charter, ASVS e guia de verificação

- `docs/contexts/identidade-e-acesso/context.md`: `identity.db` entra nos dados possuídos, `/api/identity/*`, os comandos `owner` e `identity audit verify` entram nos contratos, os invariantes ganham o modo servidor (verificação obrigatória para admins, hash, cadeia de auditoria), a dívida do estado em JSON sai do modo servidor, registrado que uma instalação em modo servidor não volta ao estado anterior à 07, "Trabalho vigente" atualizado. Também registrada a dívida: sem eventos de identidade na página de atividade (ver Tarefa 13).
- `docs/contexts/identidade-e-acesso/asvs-l2.md`: V2, V3 e a parte da V4 que a 07 entrega, cada item com teste ou evidência; itens parciais e fora do escopo ditos (senha vazada só por lista local; TLS do relay conforme a configuração; sem pepper; TOTP fora; perfis finos na 08).
- `docs/verification/identity.md` + `server/testing/identity-acceptance.ts`: a caminhada de aceitação em servidor descartável com caixa de correio em loopback (16 passos, todos passam: `owner create`, configuração inicial com código, convite com reautenticação, aceite, membro sem lista de pessoas, 10 senhas erradas bloqueiam e o e-mail de desbloqueio sai, 401 sem sessão, `identity audit verify`). A espera crescente a partir da 3ª falha é atravessada movendo o relógio do servidor (`clockPreload`).
- `docs/verification/README.md` ganhou o parágrafo do guia. `scripts/testing/verification-docs.test.ts`: 6 testes passam.
- Achado ao escrever a caminhada: depois do bloqueio a resposta é a genérica 401, nunca 429, como a spec manda (a conta bloqueada responde como senha errada).

### Atualização com a main e traduções

- Merge da `main` (45 commits): conflitos só em `docs/changes/README.md` e `decisions.md`, resolvidos mantendo os dois lados. A linha de registro da CSP completa passou de `2026-12-12-15` para `2026-12-12-20`, porque a `main` já usava a 15 e outra mudança reservou a 19.
- O CI do PR 9 com `full-ci` (execução 49023254534) rodou sobre o commit `0587af4d7f`, anterior às Tarefas 11 a 15: não vale para o estado atual.
- `src/locales/settings-words.test.ts` falhou em 17 idiomas: as 15 chaves novas de `SecurityPage.tsx` não existiam fora de en e pt-br, e `common.save` faltava em `fa`. Eu tinha rodado só `src/components/settings`, não `src/locales`, na Tarefa 13: lacuna minha. Traduzi as 15 chaves nos 17 idiomas (sem `--record-hashes`) e `common.save` em `fa`; `src/locales`: 18 arquivos, 69 testes passam.

### Rota de auditoria e eventos na página de atividade

- Decisão do usuário (via orquestradora): “Sim, siga as duas recomendações”; registrada em `docs/changes/decisions.md`. A spec ganhou a rota como desvio aprovado.
- Teste vermelho primeiro: `readAudit` em `audit.test.ts` (paginação por cursor, teto de 100, sem hashes, não escreve), a rota em `routes.e2e.test.ts` (também na lista `ADMIN_ONLY`: 403 para membro e para token de script) e `IdentityAudit.dom.test.ts`.
- `server/identity/audit.ts` `readAudit`, `administration.audit` (nomes de quem agiu e do alvo), `GET /api/identity/audit` em `identity-admin.ts`, contrato em `shared/identity/types.ts`, `src/identity/IdentityAudit.tsx` montado em `DataPage` só para admin no modo servidor, galeria `?view=audit` conferida em Midnight e Daylight, larga e estreita (com `long=1`).
- Chaves `identity.audit.*` (4) em todos os 19 catálogos; `src/locales` inteiro, `src/identity` e `src/components/settings` passam (54 arquivos, 576 testes); lint, typecheck e `i18n:check` limpos.

### Verificação do Windows

- `pnpm test:packaged-server` no Windows, head `06b9d4294d`: saída 0; os 8 passos do script passaram (servidor empacotado sem `node_modules`, 13 caminhos de proxy, MCP stdio, `doctor`/`bots`, 4 apps iniciais, backup cifrado, portão de loopback, cache de compilação).
- `pnpm test:electron` (a 07 mexeu em `electron/preload.cjs`): 2693 testes, 2626 passaram, 63 pulados, **4 falharam**, todos `EPERM` em `symlinkSync` (o Windows sem privilégio de criar links simbólicos): `cloud-sync-engine.node-test.mjs:80`, `cloud-sync-scan.node-test.mjs:15`, `elevated-install.node-test.mjs:119` e `lent-staged.node-test.mjs:66`. Classificação: do ambiente, anteriores à 07; nenhum desses arquivos mudou entre a base `49ee117b3d` e este head (a 07 só tocou `preload.cjs` e três arquivos `server-*.node-test.mjs`, que passam), e no CI do Linux os mesmos testes passam. O `vendor-updater` que falhara no WSL passou no Windows.
- "Server installer" vermelho (ghcr negado, da 2026-12-10-08): aceito como falha anterior só para o PR #9, registrado em `docs/changes/decisions.md`; a correção é a mudança `2026-12-12-21`.
