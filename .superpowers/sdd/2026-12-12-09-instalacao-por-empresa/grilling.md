# Grilling — 2026-12-12-09 Instalação por empresa em VM

Base: o inventário só de leitura (scratch, `inventario.md`) e as decisões da 2026-12-12-07 que caem na 09 (Q4.1 a Q65, A5, A7, B2, B3, M5, no [grilling da 07](../2026-12-12-07-iam-identidade/grilling.md)). A numeração continua a do registro (Q222 em diante).

## Rodada 1 (Q222 a Q238), 2026-12-14

Cada pergunta foi posta com alternativas e recomendação. Resposta: “Q233 não vamos ter por enquanto. As decisões restante prossiga com todas as recomendações”.

**Escopo e ordem**
- **Q222 (A)** A 09 fica com a instalação na VM (pilha, Caddy, imagens, credencial, assinatura, backup, provisionamento e documentação). O desktop como cliente genérico (modo cliente, `shellApi` no lado do app, sessões por servidor, APIs mínimas para páginas remotas) vira a mudança [2026-12-14-22](../../../docs/changes/README.md).
- **Q223 (A)** `deploy/install.sh`, `deploy/docker-compose.yml` e `deploy/update.sh` passam a instalar só o modo servidor; o Podman (`deploy/podman/`) fica fora do produto para empresas, como uso local, e o e2e dele (a 2026-12-11-06, absorvida) passa a rodar sobre uma imagem construída do checkout.
- **Q224 (A)** Publicar a `v0.2.0` com o repositório privado (Tarefa 7 da 2026-12-13-02) é pré-requisito só do teste final de baixar a imagem do GHCR; a 09 desenvolve e testa com imagens do checkout. Tornar o repositório privado e publicar seguem atos do usuário (ADR 0009).

**Borda e imagens**
- **Q225 (A)** Um modelo único do Caddyfile no repositório, montado pelo `install.sh` de um arquivo de parâmetros da instalação (domínio, lista de IPs, e-mail do ACME), que o `update.sh` preserva e usa para remontar.
- **Q226 (A)** Credencial do GHCR por VM: um token só de leitura de pacotes, de uma conta técnica, um por VM, emitido pelo usuário, guardado na VM só para root e usado com `docker login --password-stdin`; revogar a VM é revogar o token. A spec confirma o tipo de token que o GHCR aceita.
- **Q227 (A)** cosign sem chave (identidade OIDC do Actions), assinando por digest a imagem `dmz` e a do Caddy, com SBOM anexado; `install.sh` e `update.sh` verificam contra o workflow e o repositório fixos e recusam na falha. O cosign vai à aprovação na spec (ADR 0005).
- **Q228 (A)** Imagem própria do Caddy construída com xcaddy em `deploy/caddy/`, publicada pelo `docker.yml` com a `dmz`, com Coraza, OWASP CRS e caddy-ratelimit em versões fixas e checksums conferidos, aprovados na spec.

**Desktop (vão para a 2026-12-14-22)**
- **Q229 (A)** O modo cliente é um modo do mesmo instalador, escolhido na primeira tela (“Endereço da sua empresa”), sem subir o servidor embutido; o código dele fica (Q4.1).
- **Q230 (A)** O descritor público traz `shellApi: { min, minSecure }`, inteiros da versão da API do desktop, sem a versão do servidor (B3); abaixo de `minSecure` o desktop recusa e manda baixar o app, entre `minSecure` e `min` avisa e segue. A 09 publica o campo no descritor; a 2026-12-14-22 o lê.
- **Q231 (A)** Uma sessão própria do Electron por servidor salvo (cookies e armazenamento separados), apagada ao remover o servidor.
- **Q232 (A)** A 2026-12-14-22 executa depois da 2026-12-13-06 e da 2026-12-14-11, sem conviver com o relay do Tailscale nem com as entradas `team` e `cloud`.
- **Q233** Assinatura Authenticode do instalador do Windows: **não por enquanto** (“não vamos ter por enquanto”). Nenhuma mudança registrada; o instalador segue sem assinatura, com o aviso do SmartScreen, e o tema volta quando o usuário o reabrir.

**Operação**
- **Q234 (A)** Backup do host: script com `.backup` do sqlite em todos os bancos, cifrado com `age` para a chave pública do provisionamento (a privada fica com o usuário, fora da VM); diário, 7 diárias e 4 semanais em `/var/backups/dmzbot`; cópia fora do host por um comando configurável no provisionamento; restore que revoga sessões, testado no e2e.
- **Q235 (A)** Healthcheck do contêiner, `install.sh` e smoke do `docker.yml` conferem `{"ok":true}`; o smoke também confere pela linha de partida que o servidor subiu em modo servidor (Q28 mantida).
- **Q236 (A)** O script roda `dmzbot owner create` e mostra o link só no terminal; o SMTP é parâmetro opcional do provisionamento e configurável em `/configurar`.
- **Q237 (A)** A Local VM (Q55) fica fora e desligada, sem socket do runtime no contêiner. A 09 reescreve `deploy-vps.mdx`, `self-hosting/index.mdx` e `docs/self-hosting.md` para o modo servidor; o Path C (Tailscale) sai na 2026-12-14-11.
- **Q238 (A)** e2e no Actions com o runner como VM, domínio `.internal` e a CA do Caddy (como o `run.sh`): provisiona, cria o dono, entra, atualiza com volta, faz backup e restore. Antes do primeiro cliente, uma conferência à mão numa VM real com domínio, registrada no relatório.

## Fora do escopo

- Desktop cliente: 2026-12-14-22.
- Authenticode: sem mudança por enquanto (Q233).
- Local VM: desligada (Q55, Q237).
- Retirada do Path C: 2026-12-14-11.

## Confirmação

2026-12-14: “Prossiga com as recomendações”, à confirmação do entendimento (só a VM no modo servidor; desktop na 2026-12-14-22; sem Authenticode; Podman só local; Local VM fora).

## Emenda da Q226 (2026-12-14)

Depois da pesquisa da Tarefa 0 (o GHCR só aceita token clássico com `read:packages`): “Vamos por enquanto utilizar token clássico sem conta técnica”. Um token clássico da conta do usuário por VM, só `read:packages`, com expiração; a conta técnica fica para depois.
