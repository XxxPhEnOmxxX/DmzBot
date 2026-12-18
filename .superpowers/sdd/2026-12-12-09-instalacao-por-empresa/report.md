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
