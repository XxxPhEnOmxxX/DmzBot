# Spec — Instalação por empresa numa VM, no modo servidor (2026-12-12-09)

Mudança [2026-12-12-09](../../../changes/README.md), feature de Distribuição e operação; absorve a 2026-12-11-06. Decisões: o [grilling da 09](../../../../.superpowers/sdd/2026-12-12-09-instalacao-por-empresa/grilling.md) (Q222 a Q238), as decisões da 2026-12-12-07 que caem na 09 (Q4.1 a Q65, A5, A7, B2, B3, M1, M5, no [grilling da 07](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md)), a [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md) e a [ADR 0009](../../../architecture/decisions/0009-release-manual-em-rascunho.md). Base factual: o inventário só de leitura da mudança (scratch).

## Objetivo e experiência

Quem opera a Mega Dmz instala o DmzBot de uma empresa cliente numa VM limpa com um comando verificado, e a instalação sobe no modo servidor, atrás de um Caddy com WAF, limite de tentativas, HSTS e lista de IPs opcional, com imagens assinadas do GHCR e backup cifrado. Hoje a pilha do `deploy/` sobe no modo local, que a ADR 0005 §5 proíbe na internet; depois desta mudança, o único caminho de instalação em VM é o modo servidor.

**Personagens**
- **Rui, operador da Mega Dmz:** recebe uma VM Ubuntu 24.04 da empresa Acme, aponta `dmz.acme.com.br` para ela, baixa o pacote de provisionamento da release, confere a assinatura, e roda o script com o domínio, o token do GHCR daquela VM, a chave pública `age` e, se quiser, a lista de IPs da Acme e o SMTP. No fim, o terminal mostra o link de criação do dono, válido por 1 hora.
- **Olga, dona na Acme:** abre o link, define a senha, configura o SMTP (se o Rui não configurou) e convida a equipe.
- **Um atacante:** tenta senha em massa no `/api/identity/*`: o Caddy limita por IP e o WAF bloqueia o que casar com o CRS; a aplicação limita por conta. Uma imagem adulterada no registro é recusada pelo `update.sh`, porque a assinatura não confere.
- **Rui, num incidente:** restaura o backup de ontem; as sessões restauradas são revogadas e todos entram de novo.

## Escopo

**Entra**
- `deploy/install.sh`, `deploy/docker-compose.yml` e `deploy/update.sh` só no modo servidor (Q223), com `DMZ_MODE=server`, `DMZ_PUBLIC_URL` `https:`, caixa obrigatória e `--no-sandbox` recusado (Q62).
- Limites de memória, CPU e pids nos dois serviços (ADR 0005 §1.2).
- Um modelo único do Caddyfile e um arquivo de parâmetros da instalação preservado pelo `update.sh` (Q225).
- Imagem própria do Caddy com Coraza, OWASP CRS v4 e caddy-ratelimit (Q228, Q54), HSTS (Q26), `trusted_proxies` vazio (B2), lista de IPs opcional (Q5), `admin off`, e-mail do ACME, porta 8800 não publicada (Q28).
- Publicação no GHCR das duas imagens (`dmz` e `caddy`) com assinatura cosign sem chave, SBOM e scanner de imagem (Q227, A7), verificadas por `install.sh` e `update.sh`.
- Credencial do GHCR por VM (Q226).
- Fim do `curl | sudo sh` (A7): o pacote de provisionamento sai como asset da release, com checksum e assinatura, e é conferido antes de rodar.
- Primeiro dono por `dmzbot owner create` e SMTP opcional no provisionamento (Q236, M1).
- Health no modo servidor (Q235, M5) e `shellApi` no descritor público (Q230, B3).
- Backup do host com `sqlite .backup`, `age`, rotação, cópia fora do host por comando e restore que revoga sessões (Q234, Q18, Q65).
- Registro no host dos acessos por SSH e `docker exec` (Q64).
- e2e no Actions com o runner como VM, e a conferência à mão numa VM real antes do primeiro cliente (Q238); o e2e do Podman sobre imagem do checkout (2026-12-11-06, Q223).
- Documentação viva do modo servidor (Q237).
- Renovate para as dependências fixadas (A7).

**Entra também** a cota de disco por instalação (Q219), pela emenda de 2026-12-14.

**Fica fora**
- O desktop cliente: 2026-12-14-22 (Q222).
- Authenticode: sem mudança por enquanto (Q233).
- O Podman no produto para empresas: fica para uso local (Q223); só o e2e dele muda.
- A Local VM (Q55, Q237).
- O Path C (Tailscale): 2026-12-14-11.
- Publicar a `v0.2.0` e tornar o repositório privado: atos do usuário (Q224, ADR 0009).
- CrowdSec (Q54), syslog remoto da auditoria (M3), atualização automática (2026-12-12-06).

## Design

### Pilha e modo servidor

- `docker-compose.yml` e o compose que o `install.sh` escreve passam a definir `DMZ_MODE=server` e `DMZ_PUBLIC_URL=https://${DOMAIN}`; o pareamento deixa de ser o login (é `off` no modo servidor).
- `compose.box.yaml` é sempre aplicado; `--no-sandbox` e `DMZ_BOT_BOX=0` são recusados pelo `install.sh` e pelo `update.sh` (Q62), e o servidor da 2026-12-13-05 já recusa subir sem caixa.
- Limites: `mem_limit`, `cpus` e `pids_limit` nos serviços `dmz` e `caddy`, com padrões pela memória e CPU da VM conferidas pelo `install.sh` e ajustáveis pelo arquivo de parâmetros.
- **Cota de disco (Q219, [emenda](../../../changes/decisions.md#emenda-da-12-09-e-14-21)):** a pasta de dados fica num sistema de arquivos próprio de tamanho fixo (`DATA_QUOTA_GB` no arquivo de parâmetros): um disco dedicado, se o operador indicar, ou uma imagem ext4 em `/var/lib/dmzbot/data.img` montada pelo systemd. O kernel garante o teto. O `install.sh` confere que o disco livre comporta a cota, a cópia de volta do `update.sh` e as cópias locais do backup, e recusa se não couber. O servidor lê o espaço da pasta de dados (`statfs`) periodicamente: em 80 % avisa quem tem `server.manage` (traduzido, uma vez por subida de faixa); em 95 % recusa uploads com uma frase traduzida; o resto segue até o teto do sistema de arquivos.
- A porta 8800 não é publicada; `/hooks/*` passa pelo Caddy (A5).
- O Podman (`deploy/podman/`) não muda de comportamento: o README e o cabeçalho passam a dizer que ele é para uso local e não para empresas.

### Parâmetros da instalação e o Caddyfile

- **Arquivo de parâmetros:** `/opt/dmzbot/install.env` (modo 600, dono root), com `DOMAIN`, `ACME_EMAIL`, `ALLOWED_IPS` (opcional), limites, `AGE_RECIPIENT`, `BACKUP_COPY_COMMAND` (opcional) e as variáveis do SMTP (opcional). O `install.sh` o grava; o `update.sh` o lê e nunca o reescreve.
- **Modelo único:** `deploy/caddy/Caddyfile.template`, a única cópia no repositório. `install.sh` e `update.sh` montam o `Caddyfile` do host a partir dele e do arquivo de parâmetros (a montagem é uma função compartilhada pelos dois scripts). Saem as cópias em `deploy/Caddyfile`, `install.sh` e `update.sh`.
- **Conteúdo do modelo:** bloco global com `admin off`, `email {$ACME_EMAIL}` e `servers { trusted_proxies static }` vazio (B2); o site `{$DOMAIN}` com:
  - `header Strict-Transport-Security "max-age=31536000"` (Q26);
  - `@blocked not remote_ip {$ALLOWED_IPS}` com resposta 403, só quando a lista existe (Q5);
  - limite por IP (caddy-ratelimit) nas rotas públicas e de autenticação (`/api/identity/*`, `/hooks/*`, as páginas públicas), com número e janela no arquivo de parâmetros;
  - Coraza com CRS: modo de bloqueio nas rotas públicas e de autenticação; só detecção na API autenticada; desligado no stream de eventos, nos estáticos e no healthcheck (Q54);
  - o proxy para os sockets como hoje (`flush_interval -1`).

### Imagens, assinatura e credencial

- **Imagem do Caddy:** `deploy/caddy/Dockerfile` com xcaddy em estágio de build, Caddy, Coraza (com CRS v4) e caddy-ratelimit em versões fixas, módulos conferidos por checksum (A7), base fixada por digest.
- **`docker.yml`, job `publish`** (só em `release: published`, repositório privado, como hoje): publica `ghcr.io/<repo>` e `ghcr.io/<repo>-caddy` por digest; gera SBOM; roda o scanner de imagem e falha em vulnerabilidade crítica com correção disponível; assina cada digest com cosign sem chave (`id-token: write` só nesse job) e anexa o SBOM como atestação.
- **Verificação na VM:** `install.sh` e `update.sh` só usam imagem por digest e, antes de subir, rodam `cosign verify` com a identidade fixa (o workflow `docker.yml` deste repositório, na tag da release) e o emissor do Actions; falha = recusa, sem fallback. O cosign é instalado pelo script por versão e checksum fixos.
- **Credencial do GHCR por VM (Q226):** o token entra por arquivo ou entrada padrão (nunca por argumento de processo), vai para `/etc/dmzbot/ghcr-token` (600, root) e é usado com `docker login --password-stdin`. O GHCR só aceita token clássico (PAT) com `read:packages` para pacote privado fora do Actions. **Por enquanto, sem conta técnica** ([decisão de 2026-12-14](../../../changes/decisions.md#token-classico-do-ghcr)): um token clássico da conta do usuário por VM, só com `read:packages`, com expiração definida e revogado ao desativar a VM. Risco aceito: o escopo vale para todo pacote que a conta enxerga, sem restrição por IP; um token vazado lê essas imagens até ser revogado, e a assinatura cosign segue impedindo imagem adulterada de subir. A doc do operador registra a data de troca de cada token.
- **Pacote de provisionamento (fim do `curl | sudo sh`):** a release ganha o asset `dmzbot-deploy-<versão>.tar.gz` (scripts, modelo do Caddy, perfis da caixa), listado no `SHA256SUMS.txt` e assinado com cosign (blob). A doc manda baixar, conferir a assinatura e o checksum, e só então rodar.

### Provisionamento

- `install.sh --domain … --acme-email … --ghcr-token-file … --age-recipient … [--allowed-ips …] [--smtp-url-file … --smtp-from …] [--backup-copy-command …]`.
- Confere a VM (Docker, CPU, memória, disco, 80 e 443 livres), grava o arquivo de parâmetros, faz o login no GHCR, verifica e baixa as imagens, prepara a caixa, sobe, espera a saúde e confere o HTTPS.
- **Primeiro dono (Q236, M1):** roda `dmzbot owner create` pelo `docker compose exec` e mostra o link só no terminal (nunca em log), com validade de 1 hora.
- **SMTP:** com os parâmetros, grava `DMZ_SIGNIN_SMTP_URL` no `.env` (600) a partir de arquivo, nunca de argumento; sem eles, a Olga configura em `/configurar`.

### Saúde e descritor

- Healthcheck do contêiner, conferência HTTPS do `install.sh`, saúde do `update.sh` e smoke do `docker.yml` passam a conferir `{"ok":true}` (Q235); o smoke confere também, pela linha de partida no log, que o servidor subiu em modo servidor.
- **`shellApi` (Q230):** o descritor público do modo servidor passa a trazer `shellApi: { min, minSecure }`, inteiros, sem a versão do servidor (B3). Os valores iniciais são `1` e `1`, definidos num só lugar em `shared/`. A leitura pelo desktop é da 2026-12-14-22.

### Backup do host (Q234)

- `deploy/backup.sh` (instalado pelo `install.sh` com um timer do systemd diário):
  - para cada banco SQLite do volume de dados (`identity.db` e os bancos do servidor), `sqlite3 .backup` online pelo `docker compose exec`;
  - junta com os demais arquivos do volume num tar, cifra com `age` para `AGE_RECIPIENT` e grava em `/var/backups/dmzbot` (700, root);
  - mantém 7 diárias e 4 semanais;
  - se houver `BACKUP_COPY_COMMAND`, chama-o com o caminho do arquivo cifrado; a falha da cópia é registrada e não apaga o local.
- `deploy/restore.sh <arquivo> --identity-file <chave privada>`: para o servidor, decifra, restaura o volume, revoga todas as sessões restauradas (comando do `dmzbot` já existente ou novo `dmzbot sessions revoke --all`) e sobe. A chave privada nunca fica na VM depois do restore.
- `/api/workspace-backup/*` segue `off` no modo servidor (decisão da 2026-12-13-04).

### Acesso do operador (Q64)

- O `install.sh` liga o registro no host dos acessos por SSH (o log do `sshd` com retenção) e das execuções de `docker exec` nos contêineres do DmzBot (regra do `auditd`), e a doc declara o acesso técnico da Mega Dmz aos dados.

### Dependências fixadas (A7)

- `renovate.json` com as dependências fixadas da pilha: bases das imagens, Caddy, módulos do xcaddy, CRS, cosign e actions. Instalar o app do Renovate no repositório é uma mudança de configuração que o usuário faz; sem ele, o arquivo fica inerte.

## Dependências submetidas à aprovação (ADR 0005)

| Dependência | Papel | Onde |
| --- | --- | --- |
| Caddy (imagem base) e xcaddy | build da borda | `deploy/caddy/Dockerfile` |
| Coraza (módulo do Caddy) e OWASP CRS v4 | WAF | imagem do Caddy |
| caddy-ratelimit | limite por IP | imagem do Caddy |
| cosign (action no CI e binário na VM) | assinar e verificar | `docker.yml`, `install.sh`, `update.sh` |
| gerador de SBOM e scanner de imagem (actions fixadas por SHA) | SBOM e varredura | `docker.yml` |
| `age` | cifrar o backup | VM (pacote do Ubuntu) |
| Renovate (app do GitHub) | atualizar as fixações | configuração do repositório, pelo usuário |

As versões e checksums são fixados na Tarefa 0 e listados no ledger; nenhuma entra sem a aprovação desta spec.

## Segurança e operação

- Nenhum segredo (token do GHCR, SMTP, chave privada do `age`, link do dono) passa por argumento de processo, log ou commit.
- A verificação de assinatura não tem fallback: sem cosign ou com assinatura que não confere, o script para e mostra o motivo.
- O `update.sh` mantém a volta (dados e imagem anteriores) e passa a verificar a assinatura da imagem nova antes de parar a atual.
- A VM real com domínio é o portão antes do primeiro cliente (Q238), e a ADR 0005 §5 continua: nenhuma instalação vai à internet antes da 07, da 08 e desta.

## Verificação

| Decisão | Prova |
| --- | --- |
| Q223, Q62 | e2e: a pilha sobe com `DMZ_MODE=server`; `--no-sandbox` recusado; Podman sem mudança de comportamento |
| Q225 | o `update.sh` preserva o arquivo de parâmetros e remonta o Caddyfile; nenhuma cópia do modelo além de `deploy/caddy/` (teste) |
| Q228, Q54, Q26, Q5, B2 | e2e da borda: 403 fora da lista de IPs; 429 no limite; bloqueio do WAF numa carga do CRS na rota de autenticação e só registro na API autenticada; SSE sem WAF; HSTS presente; `X-Forwarded-For` forjado ignorado |
| Q227, Q226, A7 | testes de workflow (`docker.yml` com `id-token: write` só no `publish`, assinatura, SBOM e scanner); e2e: imagem sem assinatura ou com assinatura de outro workflow é recusada; o token não aparece em `ps` nem em log |
| Q236, M1 | e2e: o link do dono aparece só no terminal e vale para criar o dono |
| Q235, Q230, B3 | e2e: saúde `{"ok":true}`; descritor com `shellApi` e sem versão |
| Q219 (cota) | e2e: a pasta de dados num sistema de arquivos de tamanho fixo; `install.sh` recusa sem espaço; aviso em 80 % e upload recusado em 95 % |
| Q234, Q65 | e2e: backup cifrado, rotação, cópia por comando, restore que revoga sessões |
| Q64 | e2e: um `docker exec` aparece no registro do host |
| Q238 | e2e no Actions de ponta a ponta; conferência à mão numa VM real, no relatório |
| 2026-12-11-06 | `podman.sh` roda sobre imagem construída do checkout |

**Critérios de aceite**
1. Numa VM limpa, o pacote verificado provisiona uma instalação no modo servidor, com HTTPS e o link do dono só no terminal.
2. A borda bloqueia fora da lista de IPs, limita tentativas, aplica o WAF pelas regras da Q54 e envia HSTS.
3. Uma imagem sem a assinatura certa nunca sobe, nem na instalação nem na atualização.
4. O backup diário é cifrado, rotacionado e restaurável, e o restore revoga as sessões.
5. A documentação viva ensina só o modo servidor para VM.
6. Nenhum segredo aparece em log, argumento de processo ou commit.

## Decisões desta spec

As do grilling (Q222 a Q238) e, do orquestrador:
1. O arquivo de parâmetros é `/opt/dmzbot/install.env` e o modelo é `deploy/caddy/Caddyfile.template`.
2. O pacote de provisionamento é um asset da release, assinado com cosign (blob) e no `SHA256SUMS.txt`.
3. `shellApi` começa em `{ min: 1, minSecure: 1 }`, em `shared/`.
4. O restore usa um comando do `dmzbot` para revogar todas as sessões; se não existir, a Tarefa 0 o aponta e ele é criado nesta mudança.
5. O registro de acesso do operador usa o log do `sshd` e o `auditd` do host.
