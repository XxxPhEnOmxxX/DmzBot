# Relatório — 2026-12-12-09, instalação por empresa numa VM, no modo servidor

Ledger: [ledger.md](ledger.md). Spec e plano em `docs/contexts/distribuicao-e-operacao/`.

## O que a mudança entrega

- `deploy/install.sh` só no modo servidor: `--domain`, `--acme-email`, `--version`, `--ghcr-token-file`, `--age-recipient`, `--owner-email`, `--allowed-ips`, `--smtp-url-file` com `--smtp-from`, `--backup-copy-command-file`; primeiro dono por `dmzbot owner create`, com o link só num terminal.
- Borda própria: imagem do Caddy com Coraza (CRS v4) e caddy-ratelimit, `Caddyfile` único montado de `deploy/caddy/Caddyfile.template` e de `/opt/dmzbot/install.env`; HSTS, lista de IPs, limite só nas escritas de identidade e `trusted_proxies` vazio.
- Pasta de dados num sistema de arquivos de tamanho fixo (`DATA_QUOTA_GB` ou `DATA_DISK`), com aviso em 80 % e upload recusado em 95 %.
- Imagens `dmz` e `caddy` assinadas (cosign sem chave, SBOM, grype), pacote de provisionamento assinado na release, verificação por digest no `install.sh` e no `update.sh`, sem alternativa.
- Backup cifrado do host (`age`, 7 diárias e 4 semanais, cópia por script), restore que revoga as sessões (`identity sessions revoke --all`), registro do acesso do operador (`auditd` e journal por 180 dias).
- Saúde `{"ok":true}` pelo socket da borda no `Dockerfile`, no compose, no `update.sh` e no smoke. Sem `shellApi`: não há aplicativo de desktop nem de celular.
- e2e no Actions (`deploy/e2e/run.sh`, `deploy/e2e/update.sh`) e documentação do modo servidor, com o roteiro da VM de teste.

## O que fica para a VM real e o GHCR

Está em `docs/verification/company-install.md` ("Not proven outside the real VM") e no corpo do PR.

## O que o CI achou e o que foi corrigido (PR #137, 2026-12-18)

O e2e só roda no Actions, e a primeira vez que rodou inteiro achou os defeitos abaixo. Cada um diz o defeito, a correção, o teste e se aconteceria numa VM real. O CI de `b24c85d134` ficou todo verde (os dois instaladores e o update e rollback). O que o ledger dizia do IPv6 como risco está resolvido por esta lista.

| # | Defeito | Correção | Teste | Na VM real? |
| --- | --- | --- | --- | --- |
| 1 | O Docker publica `[::]:443` por um proxy no espaço do usuário: o Caddy via o endereço da ponte, não o do cliente em IPv6. A lista de IPs com endereço IPv6 nunca casava, e todos os clientes IPv6 dividiam um balde do limite de sign-in. | `d7f65c327f`: o Caddy usa `network_mode: host` e nada é publicado, no compose do instalador e em `deploy/docker-compose.yml`. As portas 80 e 443 passam a obedecer ao firewall do host (`ufw`), que o Docker já não contorna; o guia diz isso. A checagem "portas 80 e 443 desta instalação" reconhece o Caddy pelo PID que escuta (`ss -ltnp` contra `docker inspect .State.Pid`). | `server-installer.test.ts` (compose escrito e manual, e o Caddy próprio contra outro), `docker-image.test.ts`, e o e2e (`edge_listens`, IPv4 e IPv6). | Sim, com AAAA no DNS. |
| 2 | O restore fazia `cp -a databases/. data/`: o modo 0700 e o dono root das pastas de preparo do backup passavam para `/data/.dmzbot`. O usuário do servidor não entrava mais ali, e `identity sessions revoke --all` dizia "There is no identity database". | `5b8d9a4919`: o restore move só os arquivos dos bancos, sem tocar nas pastas. | `deploy-backup.test.ts` (pastas em 0755 e 0750 voltam iguais). | Sim, em toda restauração. |
| 3 | O `systemd-journald` desliga o audit do kernel (`audit_enabled=0`) ao parar, e o instalador o reiniciava depois de carregar as regras do auditd: a regra ficava carregada e nada era registrado. | `c82e7b6155`: o journal é reiniciado antes das regras, e o drop-in `systemd-journald.service.d/dmzbot-audit.conf` com `ExecStartPost=-/usr/sbin/auditctl -e 1` religa o audit toda vez que ele sobe. Sem `Audit=keep`, que o systemd 249 do 22.04 não conhece. O e2e exige `enabled 1`. | `server-installer.test.ts` (ordem e drop-in) e o e2e. | Sim. |
| 4 | O `ausearch` lê a entrada padrão, e não o log, quando ela não é um terminal: num passo do CI achava 0 linhas da chave que o `audit.log` tinha 315 vezes. O produto registrava; o comando é que não achava. A causa do stdin é a explicação mais forte, e o CI com `-if` passou; não foi reproduzida aqui. | `200348a015`: o mesmo comando `sudo ausearch -if /var/log/audit/audit.log -k dmzbot-docker -i` no instalador, nos guias e no e2e. | `deploy-e2e.test.ts` (o mesmo comando em todo lugar, e `ausearch -k` sem `-if` proibido) e o e2e. | Só de um script ou cron; num terminal o comando antigo funcionava. |
| 5 | `comando \| grep -q` sob `pipefail`: o `grep` sai no primeiro acerto, o comando leva SIGPIPE e o pipeline falha (corrida, só no 24.04). Era o do log do WAF; o grep também podia passar pelos bloqueios anteriores, sem a detecção da API ter escrito nada. | `5775b5636f`: o log é lido inteiro, a detecção conta as linhas de regra antes e depois do ataque a `/api/bots`, e a falha imprime o fim do log. Os demais pipes de `run.sh` e `update.sh` leem o resultado primeiro. | `deploy-e2e.test.ts` falha se aparecer outro pipe para `grep -q`. | Não: só do e2e. |
| 6 | O stand-in do `compose.yaml` no e2e de atualização era o desenho antigo (portas no `dmz`, Caddy na rede dele), já diferente do instalador. | `b24c85d134`: a borda do stand-in é como a do instalador (rede do host, nada publicado), e uma falha do `compose up` mostra o que o compose disse. | `server-update-e2e.test.ts` compara o stand-in com o instalador. | Não: só do e2e. |
| 7 | O e2e do disco lia `$API_BODY` depois de `wait_level`, que roda num subshell: o corpo era o do último envio ("content-type must be an image type"), não a leitura do disco. | `b24c85d134`: o e2e lê `GET /api/server/disk` antes de conferir a porcentagem. | `deploy-e2e.test.ts`. | Não: só do e2e. |

Outros achados menores, também só do e2e: o Caddyfile do e2e de atualização precisava do domínio escrito (`31435bd924`), o e2e reconhecia o `hello` do stream por uma linha `event:` que o servidor não escreve (`b9dd9b8ae4`), `A && B || C` recusado pelo shellcheck do CI (`2933dd5528`) e `DMZ_TEST_DISK_READING` sem destino em `server/bot-box/env.test.ts` (`c0e7e8e185`; o gancho existe só fora do build de release).

**Varredura das rotas de envio, por grep, não por prova.** O guard `refuseUploadOnFullDisk` vale para as rotas de `UPLOAD_ROUTES` (`/api/attachments`, `/api/bots/:id/browser/upload`, `/api/files`, `/api/team-files/file`, `/api/share/import`). Procurei por grep outras rotas que gravam um arquivo de uma pessoa (upload, import, attach, file, avatar, brand) e não achei nenhuma fora da lista. `/api/bot-defaults/avatar` é imagem gerada pelo servidor, `/api/brand` é só leitura pública, e `/api/internal/attach-file` é escrita do próprio bot, que a Tarefa 1 deixa de fora de propósito. Uma rota de envio nova entra em `UPLOAD_ROUTES`.

**Não foi alterado para o CI passar:** a conferência do audit continua exigindo uma linha do `docker exec` no log. O diagnóstico que o e2e imprime ao falhar (estado do auditd, regras, sonda de `execve`) ficou.
