# Plano — Instalação por empresa numa VM, no modo servidor (2026-12-12-09)

> Execução por um executor do canvas, uma tarefa por vez, numa sessão limpa por tarefa. O orquestrador revisa cada commit antes da tarefa seguinte, e o Code Review aprova o fechamento. Sem subagentes. Cada passo usa `- [ ]` para acompanhamento.

**Objetivo:** a instalação numa VM por empresa sobe só no modo servidor, atrás de um Caddy próprio com WAF, limite, HSTS e lista de IPs, com imagens assinadas e verificadas, credencial do GHCR por VM, primeiro dono pelo terminal, backup cifrado e documentação do modo servidor.

**Spec:** [2026-12-14-instalacao-por-empresa](../specs/2026-12-14-instalacao-por-empresa.md). **Grilling:** [Q222 a Q238](../../../../.superpowers/sdd/2026-12-12-09-instalacao-por-empresa/grilling.md).

**Stack:** Bash (POSIX onde der), Docker Compose, Caddy com xcaddy, GitHub Actions, Node 24 e Vitest para os testes de scripts e workflows. Dependências novas só as da tabela da spec, com versões aprovadas na Tarefa 0.

**Quando:** na raia da distribuição, a partir da entrega da 2026-12-13-05 ([ordem](../../../changes/decisions.md#ordem-depois-da-04)). A Tarefa 0 confere isso.

## Restrições globais

- **Escopo:** só o da spec. O desktop é da 2026-12-14-22; o Podman só muda no e2e.
- **Conflito com a 2026-12-13-06:** ela retira o estágio `cloud-home`, o `deploy/fly/`, o `fly-api-hidden` e testes do `Dockerfile` e do `docker.yml`, que esta mudança também toca. Quem fizer merge depois traz a `main` e resolve; o Code Review revisa esse delta.
- **Segredos:** token do GHCR, SMTP, chave privada do `age` e link do dono nunca em argumento de processo, log, commit ou captura. Os testes usam valores falsos.
- **Sem serviço externo novo e sem configuração do repositório:** instalar o app do Renovate, tornar o repositório privado e publicar a release são atos do usuário.
- **Commits** `tipo(contexto): resumo (2026-12-12-09)`, autoria Isaque Gonsalves, sem coautoria. Testes vermelhos vistos antes de cada implementação. `shellcheck` em todo script tocado. Vitest com `--maxWorkers=2`.

## Tarefas

### Tarefa 0: base e dependências

- [ ] Conferir que a 2026-12-13-05 está `entregue` na `main`, com o servidor recusando subir sem caixa no modo servidor.
- [ ] Worktree `.claude/worktrees/2026-12-12-09-instalacao-por-empresa`, branch `dev/2026-12-12-09-instalacao-por-empresa`, a partir da `main`; `pnpm install --frozen-lockfile`.
- [ ] Refazer no código atual os pontos do inventário (`deploy/`, workflows, Caddy, saúde, descritor, backup) com `arquivo:linha`.
- [ ] Usar as versões aprovadas em [decisions.md#dependencias-da-12-09](../../../changes/decisions.md#dependencias-da-12-09), conferindo de novo cada digest, checksum e SHA na fonte oficial; uma versão diferente volta ao usuário. Os módulos do Caddy entram com `go.mod` e `go.sum` versionados (`-mod=readonly`, `GOTOOLCHAIN=local`).
- [ ] Token do GHCR: clássico com `read:packages`, da conta do usuário, um por VM, com expiração ([decisão](../../../changes/decisions.md#token-classico-do-ghcr)).
- [ ] Conferir se existe um comando do `dmzbot` para revogar todas as sessões; se não, anotar que a Tarefa 7 o cria.
- [ ] Ledger com o quadro das tarefas; linha `em andamento`.

### Tarefa 1: pilha só no modo servidor

**Arquivos:** `deploy/docker-compose.yml`, `deploy/install.sh` (compose escrito, recusa do `--no-sandbox`), `deploy/update.sh` (compose escrito, recusa de `DMZ_BOT_BOX=0`), `deploy/podman/README.md` e cabeçalho, `scripts/server-installer.test.ts`, `scripts/docker-image.test.ts`, `scripts/testing/deploy-update.test.ts`.

- [ ] **Testes vermelhos:** compose com `DMZ_MODE=server` e `DMZ_PUBLIC_URL` `https:`; `compose.box.yaml` sempre; `--no-sandbox` e `DMZ_BOT_BOX=0` recusados; limites de memória, CPU e pids nos dois serviços; porta 8800 não publicada; paridade entre o compose do `install.sh` e o do `update.sh`.
- [ ] **Cota de disco:** `DATA_QUOTA_GB`, sistema de arquivos próprio (disco dedicado ou imagem ext4 montada pelo systemd), conferência de espaço no `install.sh`; no servidor, `statfs` da pasta de dados com aviso em 80 % a `server.manage` e recusa de upload em 95 %, com testes vermelhos.
- [ ] Implementar; o Podman só ganha o aviso de uso local. Commit `feat(distribuicao): pilha da VM só no modo servidor (2026-12-12-09)`.

### Tarefa 2: imagem do Caddy

**Arquivos:** `deploy/caddy/Dockerfile` (novo), teste em `scripts/docker-image.test.ts`.

- [ ] **Testes vermelhos:** base por digest; xcaddy e módulos com versões e checksums fixos; o binário lista os módulos Coraza e rate_limit (no CI); usuário sem root.
- [ ] Implementar. Commit `feat(distribuicao): imagem própria do Caddy com WAF e limite (2026-12-12-09)`.

### Tarefa 3: modelo do Caddyfile e parâmetros da instalação

**Arquivos:** `deploy/caddy/Caddyfile.template` (novo), função de montagem compartilhada (`deploy/lib/caddyfile.sh`, novo), `deploy/install.sh`, `deploy/update.sh`; sai `deploy/Caddyfile` e as cópias nos dois scripts; testes.

- [ ] **Testes vermelhos:** uma única cópia do modelo no repositório; `admin off`, `email`, `trusted_proxies` vazio, HSTS, `remote_ip` só com lista, limite nas rotas públicas e de autenticação, WAF por rota pela Q54; `install.env` gravado com 600 e lido pelo `update.sh` sem reescrever; a lista de IPs e o domínio sobrevivem a uma atualização.
- [ ] Implementar. Commit `feat(distribuicao): Caddyfile único montado dos parâmetros da instalação (2026-12-12-09)`.

### Tarefa 4: publicação assinada

**Arquivos:** `.github/workflows/docker.yml` (job `publish` e a imagem do Caddy), `.github/workflows/release.yml` (asset do pacote de provisionamento), `scripts/docker-image.test.ts`, `scripts/release-ci.test.ts`.

- [ ] **Testes vermelhos:** `publish` só em `release: published` e com repositório privado (como hoje); as duas imagens por digest; SBOM; scanner que falha em crítica com correção; cosign sem chave com `id-token: write` só nesse job; o pacote `dmzbot-deploy-<versão>.tar.gz` no `SHA256SUMS.txt` e assinado; actions fixadas por SHA.
- [ ] Implementar. Commit `feat(distribuicao): imagens e pacote de provisionamento assinados (2026-12-12-09)`.

### Tarefa 5: verificação e credencial na VM

**Arquivos:** `deploy/install.sh`, `deploy/update.sh`, `deploy/lib/verify.sh` (novo); testes.

- [ ] **Testes vermelhos:** instalação do cosign por versão e checksum; `cosign verify` com identidade e emissor fixos antes de subir, na instalação e na atualização, sem fallback; imagem só por digest; token do GHCR por arquivo ou entrada padrão, gravado em `/etc/dmzbot/ghcr-token` (600) e usado com `--password-stdin`, nunca em argumento (teste que procura o valor falso em `ps` e no log); o `update.sh` verifica a imagem nova antes de parar a atual.
- [ ] Implementar. Commit `feat(distribuicao): assinatura e credencial do GHCR conferidas na VM (2026-12-12-09)`.

### Tarefa 6: provisionamento, primeiro dono, saúde e `shellApi`

**Arquivos:** `deploy/install.sh`, `Dockerfile` (healthcheck), `deploy/docker-compose.yml` (healthcheck), `.github/workflows/docker.yml` (smoke), `server/identity/service.ts` e `shared/` (`shellApi`), testes.

- [ ] **Testes vermelhos:** parâmetros de provisionamento da spec; `dmzbot owner create` pelo `docker compose exec` com o link só no terminal (nunca no log do script) e validade de 1 hora; SMTP opcional lido de arquivo; healthcheck, conferência HTTPS e smoke com `{"ok":true}`, e o smoke conferindo o modo servidor pela linha de partida; descritor público com `shellApi: { min: 1, minSecure: 1 }` e sem versão; o modo local sem mudança no descritor completo.
- [ ] Implementar. Commit `feat(distribuicao): provisionamento com o primeiro dono e saúde do modo servidor (2026-12-12-09)`.

### Tarefa 7: backup, restore e acesso do operador

**Arquivos:** `deploy/backup.sh` e `deploy/restore.sh` (novos), unidade e timer do systemd escritos pelo `install.sh`, o comando de revogar sessões (se a Tarefa 0 apontou a falta), regras de registro do operador; testes.

- [ ] **Testes vermelhos:** `.backup` de cada banco; tar cifrado para o destinatário `age`; rotação 7 + 4; `BACKUP_COPY_COMMAND` chamado com o caminho e falha registrada sem apagar o local; restore que para, decifra, restaura, revoga as sessões e sobe; a chave privada não fica na VM; regra do `auditd` para `docker exec` e retenção do log do `sshd`.
- [ ] Implementar. Commit `feat(distribuicao): backup cifrado do host e registro do operador (2026-12-12-09)`.

### Tarefa 8: e2e da VM e do Podman

**Arquivos:** `deploy/e2e/run.sh`, `deploy/e2e/update.sh`, `deploy/e2e/podman.sh`, `.github/workflows/server-installer.yml`, `server-update-e2e.yml`, `podman-service.yml`.

- [ ] `run.sh` no modo servidor, com domínio `.internal` e a CA do Caddy: provisiona a partir do pacote, confere a assinatura (imagens do checkout assinadas no próprio job com uma identidade de teste e verificadas por ela), cria o dono pelo link, entra, testa a borda (lista de IPs, limite, WAF por rota, HSTS, `X-Forwarded-For` forjado), atualiza com volta, faz backup e restore com revogação, e confere o registro do `docker exec`.
- [ ] O Caddy vê o IP real do cliente em IPv4 e IPv6 (o limite por IP depende disso); se o encaminhamento do Docker o esconder, o Caddy passa a usar a rede do host.
- [ ] A cota de disco: o teto do sistema de arquivos, o aviso e a recusa de upload.
- [ ] `podman.sh` sobre imagem construída do checkout (2026-12-11-06).
- [ ] Commit `test(distribuicao): e2e da instalação no modo servidor (2026-12-12-09)`.

### Tarefa 9: documentação e Renovate

**Arquivos:** `apps/docs/content/docs/self-hosting/deploy-vps.mdx`, `self-hosting/index.mdx`, `docs/self-hosting.md`, `docs/verification/`, `renovate.json` (novo), charters de Distribuição e operação e de Identidade e acesso.

- [ ] Reescrever as páginas para o modo servidor: baixar e conferir o pacote, provisionar, dono, SMTP, convites, backup e restore, atualização, acesso do operador; sem pareamento como login nem `curl | sudo sh`. O Path C fica para a 2026-12-14-11.
- [ ] `renovate.json` com as fixações da pilha (inerte até o usuário instalar o app).
- [ ] Roteiro da conferência à mão numa VM real com domínio, para antes do primeiro cliente.
- [ ] Commit `docs(distribuicao): instalação por empresa no modo servidor (2026-12-12-09)`.

### Tarefa 10: fechamento

- [ ] Ledger e relatório; linha `entregue` com o link do PR; a 2026-12-11-06 marcada como absorvida.
- [ ] `pnpm lint`, `pnpm typecheck`, `shellcheck` e os testes de scripts; push; PR em rascunho com `full-ci`; pronto uma vez; CI verde.
- [ ] Code Review do agente #8; correções até APROVADO; merge pela ADR 0006.

## Verificação e entrega

- Cada critério de aceite da spec tem prova nas Tarefas 1 a 8; a VM real fica como portão antes do primeiro cliente (Q238), registrada no relatório quando feita.
- O que só roda em Linux ou com Docker é provado pelo CI.
- O merge segue a ADR 0006.
