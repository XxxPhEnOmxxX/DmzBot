# Plano — Instalação por empresa numa VM, no modo servidor (2026-12-12-09)

> Execução por um executor do canvas, uma tarefa por vez, numa sessão limpa por tarefa. O orquestrador revisa cada commit antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** a instalação numa VM por empresa sobe só no modo servidor, atrás de um Caddy próprio com WAF, limite, HSTS e lista de IPs, com imagens assinadas e verificadas, credencial do GHCR por VM, primeiro dono pelo terminal, backup cifrado e documentação do modo servidor.

**Spec:** [2026-12-14-instalacao-por-empresa](../specs/2026-12-14-instalacao-por-empresa.md). **Grilling:** [Q222 a Q238](../../../../.superpowers/sdd/2026-12-12-09-instalacao-por-empresa/grilling.md).

**Stack:** Bash (POSIX onde der), Docker Compose, Caddy com xcaddy, GitHub Actions, Node 24 e Vitest para os testes de scripts e workflows. Dependências novas só as da tabela da spec, com versões aprovadas na Tarefa 0.

**Quando:** na raia da distribuição, ao fim do passo 2 da 2026-12-14-26 (fixture e desenvolvimento no modo servidor), que começa logo depois do merge da 2026-12-13-05 (Q337; [ordem anterior](../../../changes/decisions.md#ordem-depois-da-04)). A Tarefa 0 confere isso. A E1 emenda a regra.

## Emendas da 2026-12-14-26

O levantamento de impacto da 2026-12-14-26 sobre este plano (scratch: `impacto-na-12-09.md`, na pasta da 14-26) gerou as emendas E1 a E12, aprovadas com a [spec da 14-26](../../../changes/decisions.md#spec-da-14-26-aprovada) e com as respostas Q338 a Q340 ([decisão](../../../changes/decisions.md#q338-a-q348)). Cada emenda abaixo traz a sua origem entre parênteses. Não há instalação em produção: nenhuma emenda planeja compatibilidade com o que esta mudança grava antes de a 14-26 apagá-lo.

- **E1:** a Tarefa 0 não exige mais "servidor recusa subir sem caixa"; isso é da 2026-12-14-28 (Q329 item 4, ADR 0016 §3.3). A caixa segue obrigatória na VM por `DMZ_BOT_BOX=required` do `compose.box.yaml`. A condição passa a ser a 05 reduzida entregue e o passo 2 da 14-26 mergeado (Q337).
- **E2:** um só caminho para o primeiro dono, `owner create`. Saem `DMZ_SIGNIN_EMAILS`, `DMZ_SIGNIN_MEMBER_EMAILS`, `--email`, `access add` e `dmzbot pair` do `deploy/`; entra `--owner-email` (ADR 0016 §1.3, Q320, passo 4a.8 e a lacuna do `importExistingPeople`).
- **E3:** `DMZ_MODE=server` fica, num só lugar e num só teste, com a nota de que é variável morta depois do passo 4b.1 e sai no passo 5.2 (Q302, ADR 0016 §1.1).
- **E4:** o Podman sai deste plano: o ramo Podman do `update.sh` fica intocado e fora da verificação até o passo 5.2 da 14-26; `podman.sh`, `podman-service.yml` e o marco da 2026-12-11-06 saem (Q304, Q336; D1, opção A).
- **E5:** os testes não estendem os laços do compose da raiz, do Podman e de `deploy/local`; o compose da raiz e `deploy/local/` saem no passo 5.2 e este plano não os toca (Q333).
- **E6:** o dono do job Compose do `docker.yml` é esta mudança, no formato da Q319; o que ele deixa de provar passa ao e2e da Tarefa 8 (Q319, Q340).
- **E7:** o smoke não confere o modo pela linha de partida; o teste do descritor não afirma o objeto inteiro; `shellApi` lido pelo passo 6b.1 (Q230, passo 4b.6).
- **E8:** o comando de revogar sessões não existe na identidade e é criado na Tarefa 7; o backup descobre os bancos (ADR 0016 §1.3, passos 4a.8 e 5.1).
- **E9:** nova Tarefa 10, "VM de teste", com os atos do usuário (Q327, Q338). O destino de "Baixar o app" não é daqui (Q339).
- **E10:** a documentação sem Path C, sem Podman, sem Compose local e sem descrever o app cliente (Q301, Q304, Q333, Q339).
- **E11:** o teste do `release.yml` não congela a lista de assets (Q326, passo 6a.9).
- **E12:** o fechamento não marca a 2026-12-11-06 como absorvida; ela está descartada (Q304, Q321).

## Restrições globais

- **Escopo:** só o da spec. O desktop cliente é do passo 6b da 2026-12-14-26 (a 2026-12-14-22 foi absorvida, Q321). O Podman não muda aqui e sai no passo 5.2 da 14-26 (E4; Q304); a 2026-12-11-06 foi descartada.
- **Conflito com a 2026-12-13-06:** ela retira o estágio `cloud-home`, o `deploy/fly/`, o `fly-api-hidden` e testes do `Dockerfile` e do `docker.yml`, que esta mudança também toca. Quem fizer merge depois traz a `main` e resolve; o Code Review revisa esse delta.
- **Ordem com a 14-26 (Q336, Q340):**
  - O passo 5 e o 6b da 14-26 esperam o merge desta mudança; o 4a.8 (lista de e-mails e `access add`) também. Se esta atrasar, o 4a.8 passa ao 4b, para a `main` ficar verde.
  - Os passos 3, 4a (sem o 4a.8), 4b e 6a não dependem desta mudança, e esta não depende deles. Quem fizer merge depois traz a `main` e resolve; o Code Review revisa esse delta.
  - Arquivos que as duas mudanças tocam: `deploy/docker-compose.yml`, `install.sh`, `update.sh`, `deploy/e2e/*`, `docker.yml`, `server-installer.yml`, `release.yml`, `server/identity/service.ts` e os testes `scripts/docker-image.test.ts`, `scripts/server-installer.test.ts` e `scripts/testing/deploy-update*.test.ts`. A Tarefa 0 lista no ledger o que a 14-26 já mudou neles.
- **Comandos do `dmzbot` (E8; passos 4a.8 e 5.1 da 14-26):** os scripts e os e2e usam só `owner create`, `owner recover`, `identity audit verify`, `token create`, `doctor`, `config backups/restore` e `browser install/status`. Não usam `pair`, `login`, `connect --code`, `access`, `devices`, `sessions`, `service`, `setup` nem `start`, que saem da 14-26.
- **Testes de servidor (Q314, passo 2.4 da 14-26):** os testes novos que sobem servidor usam a fixture do modo servidor (`serverMode: true`). Um arquivo novo sem isso falha a catraca `fixture-mode-ratchet`. Código novo de permissão usa `may(auth, "<permissão>")`, nunca o escopo `admin` nem `ownerOrAdmin` (Q308).
- **Segredos:** token do GHCR, SMTP, chave privada do `age` e link do dono nunca em argumento de processo, log, commit ou captura. Os testes usam valores falsos.
- **Sem serviço externo novo e sem configuração do repositório:** instalar o app do Renovate, tornar o repositório privado e publicar a release são atos do usuário.
- **Commits** `tipo(contexto): resumo (2026-12-12-09)`, autoria Isaque Gonsalves, sem coautoria. Testes vermelhos vistos antes de cada implementação. `shellcheck` em todo script tocado. Vitest com `--maxWorkers=2`.

## Tarefas

### Tarefa 0: base e dependências

- [ ] Conferir que a 2026-12-13-05 reduzida está `entregue` na `main` (Q329) e que o passo 2 da 2026-12-14-26 está mergeado (Q337, E1). Não conferir a recusa de partida sem caixa: ela é da 2026-12-14-28; a caixa é imposta aqui pelo `compose.box.yaml` (`DMZ_BOT_BOX=required`).
- [ ] Worktree `.claude/worktrees/2026-12-12-09-instalacao-por-empresa`, branch `dev/2026-12-12-09-instalacao-por-empresa`, a partir da `main`; `pnpm install --frozen-lockfile`.
- [ ] Refazer no código atual os pontos do inventário (`deploy/`, workflows, Caddy, saúde, descritor, backup) com `arquivo:linha`, lendo o código depois dos passos 1 e 2 da 14-26 e listando no ledger os arquivos de `deploy/` que a 14-26 já mudou (E1).
- [ ] Usar as versões aprovadas em [decisions.md#dependencias-da-12-09](../../../changes/decisions.md#dependencias-da-12-09), conferindo de novo cada digest, checksum e SHA na fonte oficial; uma versão diferente volta ao usuário. Os módulos do Caddy entram com `go.mod` e `go.sum` versionados (`-mod=readonly`, `GOTOOLCHAIN=local`).
- [ ] Token do GHCR: clássico com `read:packages`, da conta do usuário, um por VM, com expiração ([decisão](../../../changes/decisions.md#token-classico-do-ghcr)).
- [ ] Conferir se existe um comando do `dmzbot` para revogar todas as sessões. O levantamento da 14-26 já responde: não existe na identidade (`server/identity/cli.ts` só tem `owner create`, `owner recover` e `identity audit verify`); o `sessions revoke <id>` de `server/cli.ts` é do modo local e sai no passo 4a.8. Anotar que a Tarefa 7 o cria (E8).
- [ ] Ledger com o quadro das tarefas; linha `em andamento`.

### Tarefa 1: pilha só no modo servidor

**Arquivos:** `deploy/docker-compose.yml`, `deploy/.env.example` (E2), `deploy/install.sh` (compose escrito, recusa do `--no-sandbox`), `deploy/update.sh` (compose escrito, recusa de `DMZ_BOT_BOX=0`), `.github/workflows/docker.yml` (job `tenant stack`, E6), `scripts/server-installer.test.ts`, `scripts/docker-image.test.ts`, `scripts/testing/deploy-update.test.ts`. O Podman não entra (E4).

- [ ] **Testes vermelhos:** compose com `DMZ_MODE=server` e `DMZ_PUBLIC_URL` `https:` (a linha do modo escrita num só lugar do gerador do compose e afirmada num só teste, com o comentário "sai no passo 5.2 da 14-26: variável morta depois do 4b.1", E3); `compose.box.yaml` sempre; `--no-sandbox` e `DMZ_BOT_BOX=0` recusados; limites de memória, CPU e pids nos dois serviços; porta 8800 não publicada; paridade entre o compose do `install.sh` e o do `update.sh`; nenhum compose escrito com `DMZ_SIGNIN_EMAILS` nem `DMZ_SIGNIN_MEMBER_EMAILS` (só `DMZ_SIGNIN_SMTP_URL` e `DMZ_SIGNIN_SMTP_FROM`; o `scripts/server-installer.test.ts` que afirma hoje os quatro nomes muda, E2).
- [ ] **E2:** tirar os dois nomes de lista do compose do `install.sh`, do `update.sh`, do `docker-compose.yml` e do `.env.example` (que ainda ensina `pair-cli.js`). Por quê: a lista sai com o pareamento (ADR 0016 §1.3, passo 4a.8) e, hoje, `server/identity/service.ts:77` importa a lista na partida como contas convidadas, o que criaria um segundo caminho para o primeiro admin ao lado do `owner create`.
- [ ] **E6:** reescrever o job `tenant stack` do `docker.yml` no formato da Q319, no mesmo commit em que o compose ganha `DMZ_MODE=server`, porque o job de hoje pareia (`pair-cli.js`, `/api/auth/pair`) e quebra: descritor com `shellApi`, `{"ok":true}`, 401 ou 403 em `/api/bots` sem sessão, a página de `/configurar` servida, HTTP redirecionado para HTTPS (308) e `/hooks/*` alcançável sem sessão; sem pareamento, cookie, SSE nem webhooks com sessão. O passo 4b.8 da 14-26 só confere.
- [ ] **E5:** os testes novos não estendem o laço de `scripts/docker-image.test.ts` que itera `compose.yaml` da raiz e `deploy/podman/compose.yaml` (`:382`); só `deploy/docker-compose.yml`.
- [ ] **Cota de disco:** `DATA_QUOTA_GB`, sistema de arquivos próprio (disco dedicado ou imagem ext4 montada pelo systemd), conferência de espaço no `install.sh`; no servidor, `statfs` da pasta de dados com aviso em 80 % a `server.manage` e recusa de upload em 95 %, com testes vermelhos.
- [ ] **Código novo da cota:** um módulo próprio (`statfs`, aviso, recusa de upload) com ganchos mínimos no `server/index.ts`, porque os passos 4a e 4b da 14-26 editam as mesmas linhas; o aviso vai a quem tem `server.manage` por `may`, e os testes de servidor usam `serverMode: true`.
- [ ] Implementar; o Podman não muda (E4). Commit `feat(distribuicao): pilha da VM só no modo servidor (2026-12-12-09)`.

### Tarefa 2: imagem do Caddy

**Arquivos:** `deploy/caddy/Dockerfile` (novo), teste em `scripts/docker-image.test.ts`.

- [ ] **Testes vermelhos:** base por digest; xcaddy e módulos com versões e checksums fixos; o binário lista os módulos Coraza e rate_limit (no CI); usuário sem root.
- [ ] Os testes novos entram em `scripts/docker-image.test.ts` sem reordenar os laços existentes, porque o passo 5.2 da 14-26 tira dali as entradas do Podman e do compose da raiz (E5, Q333).
- [ ] Implementar. Commit `feat(distribuicao): imagem própria do Caddy com WAF e limite (2026-12-12-09)`.

### Tarefa 3: modelo do Caddyfile e parâmetros da instalação

**Arquivos:** `deploy/caddy/Caddyfile.template` (novo), função de montagem compartilhada (`deploy/lib/caddyfile.sh`, novo), `deploy/install.sh`, `deploy/update.sh`; sai `deploy/Caddyfile` e as cópias nos dois scripts; testes.

- [ ] **Testes vermelhos:** uma única cópia do modelo no repositório; `admin off`, `email`, `trusted_proxies` vazio, HSTS, `remote_ip` só com lista, limite nas rotas públicas e de autenticação, WAF por rota pela Q54; `install.env` gravado com 600 e lido pelo `update.sh` sem reescrever; a lista de IPs e o domínio sobrevivem a uma atualização.
- [ ] **E5:** o teste da cópia única varre só `deploy/Caddyfile` e as cópias dentro de `install.sh` e `update.sh`, não todo `Caddyfile` do repositório: `deploy/podman/Caddyfile` e `deploy/local/Caddyfile` saem no passo 5.2 da 14-26 e `deploy/fly/Caddyfile*` fica (Q333). No laço de `scripts/docker-image.test.ts:407`, só o par `deploy/docker-compose.yml` e `deploy/Caddyfile` passa ao modelo novo; o par do compose da raiz com `deploy/local/Caddyfile` não se mexe.
- [ ] Implementar. Commit `feat(distribuicao): Caddyfile único montado dos parâmetros da instalação (2026-12-12-09)`.

### Tarefa 4: publicação assinada

**Arquivos:** `.github/workflows/docker.yml` (job `publish` e a imagem do Caddy), `.github/workflows/release.yml` (asset do pacote de provisionamento), `scripts/docker-image.test.ts`, `scripts/release-ci.test.ts`.

- [ ] **Testes vermelhos:** `publish` só em `release: published` e com repositório privado (como hoje); as duas imagens por digest; SBOM; scanner que falha em crítica com correção; cosign sem chave com `id-token: write` só nesse job; o pacote `dmzbot-deploy-<versão>.tar.gz` no `SHA256SUMS.txt` e assinado; actions fixadas por SHA.
- [ ] **E11:** hoje o `release.yml` tem só o instalador do Windows e o `SHA256SUMS.txt`, com a conferência do conjunto de assets do rascunho. O teste afirma que o `dmzbot-deploy-<versão>.tar.gz` está nessa lista e assinado, sem congelar as demais entradas, porque o passo 6a.9 da 14-26 mexe no mesmo arquivo (Q326).
- [ ] **E5:** o pacote de provisionamento não leva `deploy/podman/`, `deploy/local/` nem o `compose.yaml` da raiz (Q333).
- [ ] Implementar. Commit `feat(distribuicao): imagens e pacote de provisionamento assinados (2026-12-12-09)`.

### Tarefa 5: verificação e credencial na VM

**Arquivos:** `deploy/install.sh`, `deploy/update.sh`, `deploy/lib/verify.sh` (novo); testes.

- [ ] **Testes vermelhos:** instalação do cosign por versão e checksum; `cosign verify` com identidade e emissor fixos antes de subir, na instalação e na atualização, sem fallback; imagem só por digest; token do GHCR por arquivo ou entrada padrão, gravado em `/etc/dmzbot/ghcr-token` (600) e usado com `--password-stdin`, nunca em argumento (teste que procura o valor falso em `ps` e no log); o `update.sh` verifica a imagem nova antes de parar a atual.
- [ ] **E4:** o `update.sh` tem um ramo Podman (`podman.unit`, `STORE=Podman`, `podman_compose`) sem `install.env`, sem GHCR e sem Caddy. Ele fica intocado e fora da verificação do cosign, com o comentário "sai no passo 5.2 da 14-26"; a regra "sem fallback" vale para a instalação Docker. Os testes `scripts/testing/deploy-update-podman.test.ts` e `scripts/testing/podman-installer.test.ts` seguem verdes sem edição (Q304, Q336; spec: "Podman sem mudança de comportamento").
- [ ] Implementar. Commit `feat(distribuicao): assinatura e credencial do GHCR conferidas na VM (2026-12-12-09)`.

### Tarefa 6: provisionamento, primeiro dono, saúde e `shellApi`

> **Revisto em 2026-12-18 ([decisão](../../../changes/decisions.md#sem-desktop-e-celular)):** sem desktop, não há leitor do `shellApi`: ele não entra no descritor, e o smoke confere o servidor por 401 ou 403 em `/api/bots` sem sessão e por `{"ok":true}`.

**Arquivos:** `deploy/install.sh`, `Dockerfile` (healthcheck), `deploy/docker-compose.yml` (healthcheck), `.github/workflows/docker.yml` (smoke), `server/identity/service.ts` e `shared/` (`shellApi`), testes.

- [ ] **Testes vermelhos:** parâmetros de provisionamento da spec, com `--owner-email` (E2); `dmzbot owner create --email` pelo `docker compose exec` com o link só no terminal (nunca no log do script) e validade de 1 hora; SMTP opcional lido de arquivo; healthcheck, conferência HTTPS e smoke com `{"ok":true}`; o smoke confere o servidor por 401 ou 403 em `/api/bots` sem sessão e pelo `shellApi` no descritor, não pela linha de partida (hoje ela é `dmzbot server on http://127.0.0.1:PORT`, sem o modo, e depois do passo 4b só existe um modo; E7); descritor público com `shellApi: { min: 1, minSecure: 1 }` e sem versão, afirmado campo a campo e não pelo objeto inteiro, porque o passo 4b.6 da 14-26 tira `remoteSessions` da mesma linha (`server/identity/service.ts`, E7).
- [ ] **E2:** sem `--email`, sem `access add`, sem `dmzbot pair` e sem a mensagem "Or open https://…/pair" no `install.sh`; o `owner create` os substitui. O teste "o modo local sem mudança no descritor completo" não existe mais: o modo local sai da 14-26.
- [ ] **E6:** o job `tenant stack` do `docker.yml` já foi reescrito na Tarefa 1; aqui o smoke confere `{"ok":true}` e o `shellApi`.
- [ ] A leitura do `shellApi` pelo desktop é do passo 6b.1 da 14-26, que só começa depois desta tarefa (Q336). O smoke do 6b usa a fixture, então o `shellApi` não depende da VM.
- [ ] Implementar. Commit `feat(distribuicao): provisionamento com o primeiro dono e saúde do modo servidor (2026-12-12-09)`.

### Tarefa 7: backup, restore e acesso do operador

**Arquivos:** `deploy/backup.sh` e `deploy/restore.sh` (novos), unidade e timer do systemd escritos pelo `install.sh`, o comando de revogar sessões em `server/identity/cli.ts` (E8), regras de registro do operador; testes.

- [ ] **E8:** criar `identity sessions revoke --all` em `server/identity/cli.ts`, operando direto no `identity.db` com o servidor parado, como o `owner recover` (teste com a fixture). Não reaproveitar `sessions revoke`, `devices` nem `account` de `server/cli.ts`: saem nos passos 4a.8 e 5.1 da 14-26 (ADR 0016 §1.3).
- [ ] **E8:** o `backup.sh` descobre os `*.db` do volume em vez de uma lista fixa, porque o passo 4a da 14-26 retira módulos com banco próprio; o ledger lista os que restam. `config backups/restore` do CLI fica e não se confunde com este backup.
- [ ] **Testes vermelhos:** `.backup` de cada banco; tar cifrado para o destinatário `age`; rotação 7 + 4; `BACKUP_COPY_COMMAND` chamado com o caminho e falha registrada sem apagar o local; restore que para, decifra, restaura, revoga as sessões e sobe; a chave privada não fica na VM; regra do `auditd` para `docker exec` e retenção do log do `sshd`.
- [ ] Implementar. Commit `feat(distribuicao): backup cifrado do host e registro do operador (2026-12-12-09)`.

### Tarefa 8: e2e da VM

**Arquivos:** `deploy/e2e/run.sh`, `deploy/e2e/update.sh`, `.github/workflows/server-installer.yml` (a lista `paths` troca `deploy/Caddyfile` por `deploy/caddy/**`), `server-update-e2e.yml`. O Podman saiu (E4): nem `podman.sh` nem `podman-service.yml`. Os scripts `ssh-install*.mjs`, `ssh-box.mjs` e `own-server-link-ssh.mjs` de `deploy/e2e/` saem no passo 6a da 14-26 e não são tocados aqui.

- [ ] `run.sh` no modo servidor, com domínio `.internal` e a CA do Caddy: provisiona a partir do pacote, confere a assinatura (imagens do checkout assinadas no próprio job com uma identidade de teste e verificadas por ela), cria o dono pelo link, entra, testa a borda (lista de IPs, limite, WAF por rota, HSTS, `X-Forwarded-For` forjado), atualiza com volta, faz backup e restore com revogação, e confere o registro do `docker exec`.
- [ ] O Caddy vê o IP real do cliente em IPv4 e IPv6 (o limite por IP depende disso); se o encaminhamento do Docker o esconder, o Caddy passa a usar a rede do host.
- [ ] A cota de disco: o teto do sistema de arquivos, o aviso e a recusa de upload.
- [ ] **E6:** o e2e prova o que o job do Compose deixou de provar (Q319): sessão real por senha depois do link do dono, SSE autenticado atrás do Caddy sem WAF e o cookie `__Host-`. O `run.sh` hoje pareia (`:44-45`, `:259-261`); passa ao link do dono, sem usar os comandos que saem da 14-26.
- [ ] Commit `test(distribuicao): e2e da instalação no modo servidor (2026-12-12-09)`.

### Tarefa 9: documentação e Renovate

**Arquivos:** `apps/docs/content/docs/self-hosting/deploy-vps.mdx`, `self-hosting/index.mdx`, `docs/self-hosting.md`, `docs/verification/`, `renovate.json` (novo), charters de Distribuição e operação e de Identidade e acesso.

- [ ] Reescrever as páginas para o modo servidor: baixar e conferir o pacote, provisionar, dono, SMTP, convites, backup e restore, atualização, acesso do operador; sem pareamento como login nem `curl | sudo sh`.
- [ ] **E10:** a página reescrita não tem o Path C (a 2026-12-14-11 foi descartada e o Tailscale sai no passo 4a.9 da 14-26; Q301), nem Podman (`docs/self-hosting.md`, `docs/deploy-vps.md`, `docs/byo-vps.md`; Q304), nem o Compose local `http://localhost:8080` e o link para `deploy/local/README.md` (`docs/self-hosting.md:162-176` e `:562-563`; Q333). Descreve só a web `https:` da empresa: o app cliente é do passo 6b da 14-26 e o destino de "Baixar o app" é decidido no 6b.5 (Q339). O passo 7.6 da 14-26 só confere a sobra.
- [ ] `docs/verification/README.md` e a skill `verify-dmz` já foram reescritos no passo 2.6 da 14-26, e os charters no passo 1.2: a tarefa acrescenta o roteiro da VM e o que esta mudança entrega, sem reescrevê-los.
- [ ] `renovate.json` com as fixações da pilha (inerte até o usuário instalar o app).
- [ ] Roteiro da conferência à mão numa VM real com domínio, para antes do primeiro cliente.
- [ ] Commit `docs(distribuicao): instalação por empresa no modo servidor (2026-12-12-09)`.

### Tarefa 10: VM de teste (E9; Q327, Q338)

É a VM que o usuário usa para verificar esta mudança e, depois, o desktop cliente (passo 6b da 14-26) e as mudanças seguintes (ADR 0016 §3.5). Ela só roda imagem assinada de release, então **cada verificação usa uma release de teste, publicada pelo fluxo de rascunho da ADR 0009**, sem canal novo (Q338). O desktop empacotado só aceita `https:` (Q325), então a VM tem **domínio real com certificado válido**, nunca o `.internal` do e2e.

- [ ] **O executor:** deixa o roteiro da Tarefa 9 pronto para esta VM, com os comandos do `install.sh` e a conferência de cada critério de aceite da spec; confere na VM o que o e2e não prova (domínio real, certificado, IP real do cliente) e registra o resultado no relatório.
- [ ] **Atos do usuário** (listados no roteiro e no relatório; o executor não os faz):
  - uma VM Ubuntu 24.04 com Docker, CPU, memória e disco do plano e as portas 80 e 443 livres;
  - um domínio real com registro A para a VM (na Cloudflare, "DNS only"), com certificado emitido pelo Caddy;
  - o repositório privado (ADR 0009);
  - a release de teste pelo fluxo da ADR 0009: o workflow `Release` (disparo manual) deixa o rascunho `v<versão>` do commit com CI verde e notas em `docs/releases/<versão>.md`; o usuário publica o rascunho, e a tag e a imagem assinada nascem aí;
  - um token clássico do GHCR com `read:packages`, da conta do usuário, um por VM e com expiração (decisão do token clássico);
  - o par de chaves `age`, com a chave pública no provisionamento e a privada fora da VM;
  - o e-mail do ACME e, se quiser, a lista de IPs e o SMTP.
- [ ] **Verificada:** a linha da 2026-12-12-09 só vira `verificada` depois desta conferência feita pelo usuário. O passo 6b da 14-26 espera a Tarefa 6 e esta VM; o 6a registra o que não pôde ver enquanto ela não existe.
- [ ] **Fora daqui:** o destino de "Baixar o app" (6b.5 da 14-26, Q339) e os provedores por assinatura (2026-12-14-27).

### Tarefa 11: fechamento

- [ ] Ledger e relatório, com o resultado da Tarefa 10 quando feita; linha `entregue` com o link do PR. A 2026-12-11-06 já está `descartada` (Q304) e não é marcada aqui.
- [ ] Corrigir a descrição da linha da 12-09 em `docs/changes/README.md`: a 2026-12-11-06 foi descartada e o desktop cliente é do passo 6b da 2026-12-14-26, não da 2026-12-14-22 (E12; Q304, Q321).
- [ ] `pnpm lint`, `pnpm typecheck`, `shellcheck` e os testes de scripts; push; PR em rascunho com `full-ci`; pronto uma vez; CI verde.
- [ ] Code Review do agente #8; correções até APROVADO; merge pela ADR 0006. O merge libera o passo 5, o 6b e o 4a.8 da 14-26 (Q336, Q340).

## Verificação e entrega

- Cada critério de aceite da spec tem prova nas Tarefas 1 a 8; a VM real é a Tarefa 10 e fica como portão antes do primeiro cliente (Q238) e antes da verificação do desktop cliente (Q327, Q338), registrada no relatório quando feita.
- O `podman-service.yml` está desligado desde a 2026-12-11-06 e não conta para o "CI verde em todos os workflows" (E4).
- O que só roda em Linux ou com Docker é provado pelo CI.
- O merge segue a ADR 0006.
