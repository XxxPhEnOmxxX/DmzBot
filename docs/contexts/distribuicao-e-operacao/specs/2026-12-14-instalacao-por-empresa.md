# Spec — Instalação por empresa numa VM, no modo servidor (2026-12-12-09)

Mudança [2026-12-12-09](../../../changes/README.md), feature de Distribuição e operação; a 2026-12-11-06 foi descartada pela 2026-12-14-26 (Q304). Decisões: o [grilling da 09](../../../../.superpowers/sdd/2026-12-12-09-instalacao-por-empresa/grilling.md) (Q222 a Q238), as decisões da 2026-12-12-07 que caem na 09 (Q4.1 a Q65, A5, A7, B2, B3, M1, M5, no [grilling da 07](../../../../.superpowers/sdd/2026-12-12-07-iam-identidade/grilling.md)), a [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md) e a [ADR 0009](../../../architecture/decisions/0009-release-manual-em-rascunho.md). Base factual: o inventário só de leitura da mudança (scratch).

## Emendas da 2026-12-14-26

O levantamento de impacto da [2026-12-14-26](../../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) (retirar o modo local, [ADR 0016](../../../architecture/decisions/0016-somente-modo-servidor.md)) gerou as emendas E1 a E12 desta spec e do plano, aprovadas com a [spec da 14-26](../../../changes/decisions.md#spec-da-14-26-aprovada) e com as respostas Q338 a Q340 ([decisão](../../../changes/decisions.md#q338-a-q348)). Cada ponto emendado traz a sua origem.

- **E1:** a recusa de partida do servidor sem caixa é da 2026-12-14-28 (Q329 item 4, ADR 0016 §3.3); a caixa segue obrigatória por `DMZ_BOT_BOX=required`.
- **E2:** o primeiro dono é só `owner create`, com `--owner-email`; saem a lista `DMZ_SIGNIN_EMAILS`, `--email`, `access add` e `dmzbot pair` (ADR 0016 §1.3, Q320, passo 4a.8).
- **E3:** `DMZ_MODE=server` fica até o passo 4b.1 da 14-26 e sai no 5.2 (Q302).
- **E4:** o Podman não muda aqui e sai no passo 5.2 da 14-26 (Q304, Q336).
- **E5:** o compose da raiz e `deploy/local/` saem no passo 5.2 e esta mudança não os toca (Q333).
- **E6:** o job Compose do `docker.yml` é desta mudança, no formato da Q319; o e2e prova o que ele deixa de provar (Q319, Q340).
- **E7:** o smoke não usa a linha de partida; o descritor é afirmado campo a campo; o `shellApi` é lido pelo passo 6b.1 (Q230, passo 4b.6).
- **E8:** o comando de revogar sessões é criado aqui; o backup descobre os bancos (ADR 0016 §1.3, passos 4a.8 e 5.1).
- **E9:** a VM de teste é uma entrega (Q327), com uma release de teste por verificação, pelo fluxo de rascunho da ADR 0009, sem canal novo, e domínio real com certificado válido (Q338). O destino de "Baixar o app" é decidido no 6b.5 da 14-26 (Q339).
- **E10:** a documentação sem Path C, sem Podman, sem Compose local (Q301, Q304, Q333, Q339).
- **E11:** o teste do `release.yml` não congela a lista de assets (Q326, passo 6a.9).
- **E12:** a 2026-12-11-06 e a 2026-12-14-22 não aparecem mais como absorvidas por esta mudança (Q304, Q321).

**Ordem com a 14-26 (Q336, Q340):** os passos 5 e 6b e o 4a.8 da 14-26 só entram depois do merge desta mudança; se ela atrasar, o 4a.8 passa ao 4b. Não há instalação em produção, então nada aqui planeja compatibilidade com o que a 14-26 apaga.

## Objetivo e experiência

Quem opera a Mega Dmz instala o DmzBot de uma empresa cliente numa VM limpa com um comando verificado, e a instalação sobe no modo servidor, atrás de um Caddy com WAF, limite de tentativas, HSTS e lista de IPs opcional, com imagens assinadas do GHCR e backup cifrado. Hoje a pilha do `deploy/` sobe no modo local, que a ADR 0005 §5 proíbe na internet; depois desta mudança, o único caminho de instalação em VM é o modo servidor.

**Personagens**
- **Rui, operador da Mega Dmz:** recebe uma VM Ubuntu 24.04 da empresa Acme, aponta `dmz.acme.com.br` para ela, baixa o pacote de provisionamento da release, confere a assinatura, e roda o script com o domínio, o token do GHCR daquela VM, a chave pública `age` e, se quiser, a lista de IPs da Acme e o SMTP. No fim, o terminal mostra o link de criação do dono, válido por 1 hora.
- **Olga, dona na Acme:** abre o link, define a senha, configura o SMTP (se o Rui não configurou) e convida a equipe.
- **Um atacante:** tenta senha em massa no `/api/identity/*`: o Caddy limita por IP e o WAF bloqueia o que casar com o CRS; a aplicação limita por conta. Uma imagem adulterada no registro é recusada pelo `update.sh`, porque a assinatura não confere.
- **Rui, num incidente:** restaura o backup de ontem; as sessões restauradas são revogadas e todos entram de novo.

## Escopo

**Entra**
- `deploy/install.sh`, `deploy/docker-compose.yml` e `deploy/update.sh` só no modo servidor (Q223), com `DMZ_MODE=server`, `DMZ_PUBLIC_URL` `https:`, caixa obrigatória no compose (`compose.box.yaml`, `DMZ_BOT_BOX=required`; a recusa de partida do servidor sem caixa é da 2026-12-14-28, E1) e `--no-sandbox` recusado (Q62).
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
- e2e no Actions com o runner como VM, e a conferência à mão na VM de teste, com domínio real e uma release de teste, antes do primeiro cliente (Q238, Q327, Q338, E9).
- Documentação viva do modo servidor (Q237).
- Renovate para as dependências fixadas (A7).

**Entra também** a cota de disco por instalação (Q219), pela emenda de 2026-12-14.

**Fica fora**
- O desktop cliente: passo 6b da 2026-12-14-26, que absorveu a 2026-12-14-22 (Q222, Q321). O destino de "Baixar o app" é decidido no 6b.5 (Q339).
- Authenticode: sem mudança por enquanto (Q233).
- O Podman: fora do produto para empresas (Q223) e removido pela 2026-12-14-26 no passo 5.2 (Q304). Esta mudança não o toca, nem o e2e dele (E4).
- A Local VM (Q55, Q237).
- O Path C (Tailscale): sai com a 2026-12-14-26, no passo 4a.9; a 2026-12-14-11 foi descartada (Q301).
- Publicar a `v0.2.0` e tornar o repositório privado: atos do usuário (Q224, ADR 0009).
- CrowdSec (Q54), syslog remoto da auditoria (M3), atualização automática (2026-12-12-06).

## Design

### Pilha e modo servidor

- `docker-compose.yml` e o compose que o `install.sh` escreve passam a definir `DMZ_MODE=server` e `DMZ_PUBLIC_URL=https://${DOMAIN}`; o pareamento deixa de ser o login (é `off` no modo servidor). `DMZ_MODE=server` é necessário até o passo 4b.1 da 14-26 e variável morta depois; a linha fica num só lugar do gerador e num só teste, e sai no passo 5.2 (Q302, E3). Os compose não levam `DMZ_SIGNIN_EMAILS` nem `DMZ_SIGNIN_MEMBER_EMAILS` (E2).
- `compose.box.yaml` é sempre aplicado; `--no-sandbox` e `DMZ_BOT_BOX=0` são recusados pelo `install.sh` e pelo `update.sh` (Q62), e a recusa de partida do servidor sem caixa é da 2026-12-14-28 (Q329); até lá a caixa é imposta pelo `DMZ_BOT_BOX=required` do `compose.box.yaml` (E1).
- Limites: `mem_limit`, `cpus` e `pids_limit` nos serviços `dmz` e `caddy`, com padrões pela memória e CPU da VM conferidas pelo `install.sh` e ajustáveis pelo arquivo de parâmetros.
- **Cota de disco (Q219, [emenda](../../../changes/decisions.md#emenda-da-12-09-e-14-21)):** a pasta de dados fica num sistema de arquivos próprio de tamanho fixo (`DATA_QUOTA_GB` no arquivo de parâmetros): um disco dedicado, se o operador indicar, ou uma imagem ext4 em `/var/lib/dmzbot/data.img` montada pelo systemd. O kernel garante o teto. O `install.sh` confere que o disco livre comporta a cota, a cópia de volta do `update.sh` e as cópias locais do backup, e recusa se não couber. O servidor lê o espaço da pasta de dados (`statfs`) periodicamente: em 80 % avisa quem tem `server.manage` (traduzido, uma vez por subida de faixa); em 95 % recusa uploads com uma frase traduzida; o resto segue até o teto do sistema de arquivos.
- A porta 8800 não é publicada; `/hooks/*` passa pelo Caddy (A5).
- O Podman (`deploy/podman/`) não muda: o ramo Podman do `update.sh` (`podman.unit`, `STORE=Podman`) fica intocado e fora da verificação do cosign até o passo 5.2 da 14-26, que o remove; o README e o cabeçalho dele não são editados (E4, Q304).

### Parâmetros da instalação e o Caddyfile

- **Arquivo de parâmetros:** `/opt/dmzbot/install.env` (modo 600, dono root), com `DOMAIN`, `ACME_EMAIL`, `ALLOWED_IPS` (opcional), limites, `AGE_RECIPIENT` e `BACKUP_COPY_SCRIPT` (opcional, só o caminho do script de cópia). O `install.sh` o grava; o `update.sh` o lê e nunca o reescreve. O SMTP não fica aqui: a URL e o remetente vão só para o `.env` (600), de onde o servidor os lê, para que a senha tenha um só lugar.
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

- `install.sh --domain … --acme-email … --ghcr-token-file … --age-recipient … --owner-email … [--allowed-ips …] [--smtp-url-file … --smtp-from …] [--backup-copy-command-file …]`. O comando de cópia do backup vem de um arquivo de modo 600, como o SMTP, e o `install.sh` o guarda byte a byte num script do root ao lado do `backup.sh` (`/opt/dmzbot/backup-copy.sh`, modo 700), porque pode levar credencial: nem um argumento do instalador nem o backup o põem no `ps`. Uma credencial fica num arquivo que o comando nomeia (por exemplo, o `--config` do `rclone`), nunca na linha de comando do programa que ele chama, que o `ps` mostra.
- Confere a VM (Docker, CPU, memória, disco, 80 e 443 livres), grava o arquivo de parâmetros, faz o login no GHCR, verifica e baixa as imagens, prepara a caixa, sobe, espera a saúde e confere o HTTPS.
- **Primeiro dono (Q236, M1):** roda `dmzbot owner create --email <--owner-email>` pelo `docker compose exec` e mostra o link só no terminal (nunca em log), com validade de 1 hora. É o único caminho para o primeiro admin: não há `--email`, `access add`, `dmzbot pair` nem lista `DMZ_SIGNIN_EMAILS` (ADR 0016 §1.3, E2).
- **SMTP:** com os parâmetros, grava `DMZ_SIGNIN_SMTP_URL` no `.env` (600) a partir de arquivo, nunca de argumento; sem eles, a Olga configura em `/configurar`.

### Saúde e descritor

- Healthcheck do contêiner, conferência HTTPS do `install.sh`, saúde do `update.sh` e smoke do `docker.yml` passam a conferir `{"ok":true}` (Q235); o smoke confere também que o servidor está em modo servidor por 401 ou 403 em `/api/bots` sem sessão e pelo `shellApi` no descritor, e não pela linha de partida, que não diz o modo (E7). O job do Compose do `docker.yml` fica no que se prova sem sessão (Q319, E6): descritor, `{"ok":true}`, 401 ou 403, redirecionamento e `/configurar`. O que ele deixa de provar (sessão real, SSE autenticado atrás do Caddy sem WAF, cookie `__Host-`) é provado no e2e da VM.
- **`shellApi` (Q230):** o descritor público do modo servidor passa a trazer `shellApi: { min, minSecure }`, inteiros, sem a versão do servidor (B3). Os valores iniciais são `1` e `1`, definidos num só lugar em `shared/`. A leitura pelo desktop é do passo 6b.1 da 2026-12-14-26, que espera esta tarefa (Q336). O teste afirma `shellApi` e a ausência de versão campo a campo, sem fixar o objeto inteiro, porque o passo 4b.6 da 14-26 tira `remoteSessions` do mesmo descritor (E7).

### Backup do host (Q234)

- `deploy/backup.sh` (instalado pelo `install.sh` com um timer do systemd diário):
  - para cada banco SQLite do volume de dados (`identity.db` e os bancos do servidor), `sqlite3 .backup` online pelo `docker compose exec`;
  - junta com os demais arquivos do volume num tar, cifra com `age` para `AGE_RECIPIENT` e grava em `/var/backups/dmzbot` (700, root);
  - mantém 7 diárias e 4 semanais;
  - se houver `BACKUP_COPY_SCRIPT`, roda `sh <script> <arquivo cifrado>`, pelo caminho, de modo que o argv mostra só os dois caminhos; o script é recusado se não for do root ou se outro usuário puder lê-lo ou mudá-lo; a falha da cópia é registrada e não apaga o local.
- `deploy/restore.sh <arquivo> --identity-file <chave privada>`: para o servidor, decifra, restaura o volume, revoga todas as sessões restauradas (comando novo `identity sessions revoke --all`, em `server/identity/cli.ts`, direto no `identity.db` com o servidor parado; a identidade não tem comando assim, e o `sessions revoke` do modo local sai da 14-26, E8) e sobe. A chave privada nunca fica na VM depois do restore.
- O backup do workspace (`/api/workspace-backup/*`) sai com o modo local no passo 4a.3 da 14-26; este backup é o do host. O `backup.sh` descobre os `*.db` do volume em vez de uma lista fixa, porque o passo 4a retira módulos com banco próprio (E8).

### Acesso do operador (Q64)

- O `install.sh` liga o registro no host dos acessos por SSH (o log do `sshd` com retenção) e das execuções de `docker exec` nos contêineres do DmzBot (regra do `auditd`), e a doc declara o acesso técnico da Mega Dmz aos dados.

### VM de teste (Q327, Q338, E9)

- É a VM em que o usuário verifica esta mudança e, depois, o desktop cliente (passo 6b da 14-26) e as mudanças seguintes (ADR 0016 §3.5).
- Só roda imagem assinada de release. **Cada verificação usa uma release de teste**, publicada pelo fluxo da [ADR 0009](../../../architecture/decisions/0009-release-manual-em-rascunho.md): o workflow `Release` deixa o rascunho e o usuário o publica. Não há canal novo nem imagem de pré-lançamento.
- Tem **domínio real com certificado válido**: o desktop empacotado só aceita `https:` (Q325), então o `.internal` com a CA do Caddy fica só no e2e do Actions.
- Os atos do usuário (VM, domínio, repositório privado, release de teste, token clássico do GHCR, chave `age`, e-mail do ACME, e a lista de IPs e o SMTP se quiser) ficam listados no roteiro e na Tarefa 10 do plano. O executor prepara o roteiro e registra o resultado; a linha da 12-09 só vira `verificada` depois da conferência do usuário.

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

- Nenhum segredo (token do GHCR, SMTP, comando de cópia do backup, chave privada do `age`, link do dono) passa por argumento de processo, log ou commit.
- A verificação de assinatura não tem fallback: sem cosign ou com assinatura que não confere, o script para e mostra o motivo.
- O `update.sh` mantém a volta (dados e imagem anteriores) e passa a verificar a assinatura da imagem nova antes de parar a atual.
- A VM real com domínio é o portão antes do primeiro cliente (Q238), e a ADR 0005 §5 continua: nenhuma instalação vai à internet antes da 07, da 08 e desta.

## Verificação

| Decisão | Prova |
| --- | --- |
| Q223, Q62 | e2e: a pilha sobe com `DMZ_MODE=server`; `--no-sandbox` recusado; o ramo Podman do `update.sh` intocado |
| Q225 | o `update.sh` preserva o arquivo de parâmetros e remonta o Caddyfile; nenhuma cópia do modelo além de `deploy/caddy/` (teste) |
| Q228, Q54, Q26, Q5, B2 | e2e da borda: 403 fora da lista de IPs; 429 no limite; bloqueio do WAF numa carga do CRS na rota de autenticação e só registro na API autenticada; SSE sem WAF; HSTS presente; `X-Forwarded-For` forjado ignorado |
| Q227, Q226, A7 | testes de workflow (`docker.yml` com `id-token: write` só no `publish`, assinatura, SBOM e scanner); e2e: imagem sem assinatura ou com assinatura de outro workflow é recusada; o token não aparece em `ps` nem em log |
| Q236, M1 | e2e: o link do dono aparece só no terminal e vale para criar o dono |
| Q235, Q230, B3 | e2e: saúde `{"ok":true}`; descritor com `shellApi` e sem versão |
| Q219 (cota) | e2e: a pasta de dados num sistema de arquivos de tamanho fixo; `install.sh` recusa sem espaço; aviso em 80 % e upload recusado em 95 % |
| Q234, Q65 | e2e: backup cifrado, rotação, cópia por comando, restore que revoga sessões |
| Q64 | e2e: um `docker exec` aparece no registro do host |
| Q238, Q327, Q338 | e2e no Actions de ponta a ponta; conferência à mão na VM de teste (Tarefa 10 do plano), com domínio real e uma release de teste, no relatório |
| Q319, E6 | job Compose do `docker.yml` só com o que se prova sem sessão; o e2e prova sessão real, SSE autenticado e cookie `__Host-` |

**Critérios de aceite**
1. Numa VM limpa, o pacote verificado provisiona uma instalação no modo servidor, com HTTPS e o link do dono só no terminal.
2. A borda bloqueia fora da lista de IPs, limita tentativas, aplica o WAF pelas regras da Q54 e envia HSTS.
3. Uma imagem sem a assinatura certa nunca sobe, nem na instalação nem na atualização.
4. O backup diário é cifrado, rotacionado e restaurável, e o restore revoga as sessões.
5. A documentação viva ensina só o modo servidor para VM.
6. Nenhum segredo aparece em log, argumento de processo ou commit.
7. A VM de teste, com domínio real e uma release de teste, foi conferida pelo usuário antes do primeiro cliente e antes da verificação do desktop cliente (Q327, Q338).

## Decisões desta spec

As do grilling (Q222 a Q238) e, do orquestrador:
1. O arquivo de parâmetros é `/opt/dmzbot/install.env` e o modelo é `deploy/caddy/Caddyfile.template`.
2. O pacote de provisionamento é um asset da release, assinado com cosign (blob) e no `SHA256SUMS.txt`.
3. `shellApi` começa em `{ min: 1, minSecure: 1 }`, em `shared/`.
4. O restore usa o comando novo `identity sessions revoke --all`, criado nesta mudança: a identidade não tinha comando para isso (E8).
5. O registro de acesso do operador usa o log do `sshd` e o `auditd` do host.
6. As emendas E1 a E12 da 2026-12-14-26 (seção "Emendas da 2026-12-14-26"), com as respostas Q338 a Q340.
