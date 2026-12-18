# Ledger — 2026-12-12-09, instalação por empresa numa VM, no modo servidor

Spec: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md). Plano: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-14-instalacao-por-empresa.md). Grilling: [grilling.md](grilling.md). As emendas E14 a E16 e a divisão em duas trilhas estão em [decisions.md#emendas-e14-a-e16-da-12-09](../../../docs/changes/decisions.md#emendas-e14-a-e16-da-12-09).

Duas trilhas, sem arquivo em comum, cada uma com a sua branch:
- **Trilha A:** Tarefas 0, 2 e 4, os arquivos novos da 7 e a 9 em rascunho, na branch `dev/2026-12-12-09-instalacao-a`. O `publish`, a imagem do Caddy e o smoke do `docker.yml` também são dela, mas só depois do merge da 2026-12-13-06 e da decisão E13.
- **Trilha B (#9):** Tarefas 1, 3, 5 e 6, a ligação da 7 no `install.sh` e a 8. O job `tenant stack` do `docker.yml` (E6) é dela.

Branch da trilha A: `dev/2026-12-12-09-instalacao-a`, a partir da `origin/main` `4854a985`.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Base e dependências (trilha A: versões e checksums) | `a9fb32ac` | — (conferência) |
| 2. Imagem do Caddy | `eacc4c20` | `scripts/docker-image.test.ts`, "the Caddy image of a company's VM": 4 testes vermelhos (`ENOENT` em `deploy/caddy/Dockerfile` e `go.mod`) |
| 7. Backup e restore, parte da trilha A (sem a ligação no `install.sh`) | `4fdeda0e`, `d3ee3294` | `server/identity/cli.test.ts` (2 vermelhos); `scripts/testing/deploy-backup.test.ts` (14 vermelhos com os scripts ausentes; depois, 1 de caminho relativo e 2 de ponto de montagem) |
| 9. Documentação (rascunho) | `82699cd7` | — (documentação; o gate são os testes que leem as páginas e o build do site) |
| 4. Publicação assinada (E13 opção b) | `528816ec`, `5b65f570`, `ce9cbbc2`, `fd0fe75f`, `b604f923` | `scripts/testing/deploy-package.test.ts` (11 vermelhos, script ausente); `scripts/docker-image.test.ts`, "publishing" e "the private-package guard" (17 vermelhos) e o do Renovate (1); `scripts/ci-workflow.test.ts`, o pacote na release (3 vermelhos) |
| 6. Healthcheck do `Dockerfile` e smoke do `docker.yml` (parte da trilha A) | `24d1d279`, `0aa1dd2e` | `scripts/docker-image.test.ts`, "the server's health check" (2 vermelhos) e "the boot smoke" (9 vermelhos) |

## Tarefa 0 (trilha A)

### Condições de partida

- A 2026-12-13-05 está `verificada` no registro (Q329).
- O passo 2 da 2026-12-14-26 foi mergeado pelo PR #59 (`f7811b30`), conforme Q337 e E1.
- A recusa de partida sem caixa não é conferida aqui: é da 2026-12-14-28. Na VM, quem impõe a caixa é o `compose.box.yaml`.

### Versões aprovadas, conferidas de novo nas fontes oficiais em 2026-12-15

Todas iguais às de [decisions.md#dependencias-da-12-09](../../../docs/changes/decisions.md#dependencias-da-12-09). Nada volta ao usuário.

| Dependência | Aprovada | Conferido na fonte |
| --- | --- | --- |
| `caddy:2.11.9` | por digest de `linux/amd64` | índice `sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7`; `linux/amd64` `sha256:fc9cbc100585871d18d4e451cca7021785c90a7006087427ae5ceb3e4efe6424` (registry-1.docker.io) |
| `caddy:2.11.9-builder` | por digest de `linux/amd64` | índice `sha256:409a9e515de42fb07fda78ac23b0c37f75d6a039858c399cad3de5c1c97eeeeb`; `linux/amd64` `sha256:69a8293c8033dcb916b134efb57d0092ebc9f6aa1535d2dda8bda4e1f3eef003`. A configuração da imagem traz `GOLANG_VERSION=1.27.5`, `GOTOOLCHAIN=local`, `XCADDY_VERSION=v0.4.7` e `CADDY_VERSION=v2.11.9`. |
| Caddy | v2.11.9 | tag `v2.11.9` em `0d98caea58f794f88e709b1bef2880996a471bca` |
| xcaddy | v0.4.7 | tag `v0.4.7` em `e0e8f68a0f4bef11bfd04c4fb3091052ad36132f`; instalado com `go install …@v0.4.7`, conferido pelo `sum.golang.org` |
| coraza-caddy/v2 | v2.7.0, commit `989e2a80` | tag `v2.7.0` em `989e2a806a0d45c2c4211160a4265468709f3c85`; o `go.mod` dela pede `coraza/v3 v3.8.1` e `coraza-coreruleset/crs/v4 v4.30.0` |
| caddy-ratelimit | pseudo-versão do commit `5625512f` | `v0.1.1-0.20260612195517-5625512f24f6` (proxy.golang.org), commit `5625512f24f6f59d6f64fb3aafe5eecff0b286db` de 2026-06-12 |
| cosign | v3.1.6, sha256 `318a99ad…94c6` | `cosign_checksums.txt` da release: `318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6  cosign-linux-amd64`; tag em `252f10a80ba871152a12e5ee324ad1e02c85d079` |
| `sigstore/cosign-installer` | v4.1.4 por SHA | `881c63bd87e38389154debd8331404ce7ca8a3ab` |
| `anchore/sbom-action` | v0.24.4 por SHA | `dfcb83b97731532d72be422cbc51ee64adb6fd56` |
| `anchore/scan-action` | v7.4.3 por SHA | `11983a512817154c80a9db660c1a184be7513ed6` |
| `age` | do Ubuntu (`universe`) | noble: `1.1.1-1build1` (Release) e `1.1.1-1ubuntu0.24.04.3` (Updates e Security), `universe` (Launchpad) |

### `go.mod` e `go.sum` do Caddy

- **Geração.** Saíram do xcaddy v0.4.7 com `XCADDY_SKIP_BUILD=1 xcaddy build v2.11.9 --with github.com/corazawaf/coraza-caddy/v2@v2.7.0 --with github.com/mholt/caddy-ratelimit@v0.1.1-0.20260612195517-5625512f24f6`, rodado com o Go 1.27.5, o mesmo da imagem builder. O tarball do Go foi conferido pelo sha256 de go.dev (`174b28ea…ff91`).
- **Resultado.** O `go.mod` gerado resolve Coraza v3.8.1 e CRS v4.30.0. O `go.sum` tem 533 linhas, e o `main.go` é o modelo do xcaddy.
- **Por que a imagem não roda o xcaddy.** O xcaddy monta um módulo temporário e roda `go get`, então não aproveita um `go.mod` e um `go.sum` versionados com `-mod=readonly`, como a decisão pede. A imagem compila esses três arquivos com `go build -mod=readonly` e as flags padrão do xcaddy: `-ldflags '-w -s' -trimpath -tags nobadger,nomysql,nopgx`. O xcaddy v0.4.7 fica como a ferramenta que gera os dois arquivos.
- **Prova local.** Com `CGO_ENABLED=0 GOFLAGS=-mod=readonly GOTOOLCHAIN=local`, o binário diz `v2.11.9`, `caddy list-modules` mostra `http.handlers.waf` e `http.handlers.rate_limit`, e o `go.sum` fica byte a byte igual depois do build.

### Imagem de runtime e usuário sem root

A `caddy:2.11.9` roda como root, sem `User`. A camada dela traz `/usr/sbin/setcap`, e o `/usr/bin/caddy` oficial vem com `security.capability` (`cap_net_bind_service`). O estágio final copia o binário novo, reaplica a capability com `setcap` e roda com um usuário próprio, dono de `/data` e `/config`.

### Outros pontos da Tarefa 0

- **Revogar sessões (E8).** `server/identity/cli.ts` só tem `owner create`, `owner recover` e `identity audit verify` (`:26`, `:36`). Não existe comando para revogar todas as sessões; a Tarefa 7 o cria.
- **Token do GHCR.** Clássico, com `read:packages`, da conta do usuário, um por VM, com expiração ([decisão](../../../docs/changes/decisions.md#token-classico-do-ghcr)).
- **O que a 2026-12-14-26 e a 2026-12-13-05 mudaram nos arquivos em comum** desde o plano (`d031cb0b`):
  - `0692d9de`: `.github/workflows/docker.yml`, com a caixa real da imagem no modo servidor (14-26);
  - `e17bb4fd`: `server/identity/service.ts` e duas catracas de teste (13-05).
  - `deploy/` não mudou.
- **Fora da trilha A** (são da trilha B ou esperam decisão): o inventário de `deploy/`, do `install.sh`, do `update.sh` e do compose; a linha `em andamento` no registro; e o `Dockerfile` da raiz, o `docker.yml` e o `release.yml`. Estes três esperam o merge da 2026-12-13-06 e a decisão E13.

## Tarefa 2 (trilha A)

- **Arquivos.** `deploy/caddy/Dockerfile`, `go.mod`, `go.sum` e `main.go`. Os três últimos são os que o xcaddy gerou na Tarefa 0, sem edição.
- **Testes** (`describe` novo no fim de `scripts/docker-image.test.ts`, sem mexer nos laços existentes, E5):
  - as duas imagens base por digest;
  - as versões aprovadas no `go.mod`, com `h1:` no `go.sum` para o módulo e para o `go.mod` de cada uma;
  - os imports do `main.go`;
  - `go build -mod=readonly -trimpath` com `GOTOOLCHAIN=local`, sem `go get`, `go mod` nem `xcaddy build`;
  - `caddy list-modules` recusando a imagem sem `http.handlers.waf` ou `http.handlers.rate_limit`;
  - `setcap cap_net_bind_service=+ep`, um usuário que não é root e dono de `/data` e `/config`, e nenhum `apk add`.
- **O que ainda não roda no CI.** O `docker build` desta imagem, e com ele a conferência dos módulos dentro da imagem, só roda quando a Tarefa 4 puser a imagem no `docker.yml`, depois do merge da 2026-12-13-06. Até lá, a prova da compilação é a local da Tarefa 0.
- **Gate local** (`eacc4c20`):
  - `pnpm lint`: saída 0.
  - `pnpm typecheck`: saída 0.
  - `scripts/docker-image.test.ts`: 32 de 32.
  - `pnpm exec vitest run scripts/ --maxWorkers=2`: 1090 passaram e 8 falharam, em `scripts/testing/deploy-update-podman.test.ts` (6) e `scripts/testing/update-runner.test.ts` (2). As mesmas 8 falham num worktree sem a 12-09. São do ambiente, não da mudança: a VM roda os testes como root, e o `update.sh` do Podman recusa root ("run it as that user, without sudo").
- **`shellcheck`.** Não se aplica: a trilha A não tocou em script de shell.

## Tarefa 7, parte da trilha A

- **`identity sessions revoke --all`** (`server/identity/cli.ts`, `4fdeda0e`).
  - Encerra toda sessão viva com `session_revoked`, numa transação. Uma já encerrada guarda o seu motivo.
  - Grava um `sessions.ended` por pessoa na auditoria, com ator `cli`.
  - Como os outros comandos, pede `DMZ_MODE=server` e recusa se não houver `identity.db`.
  - Não reaproveita `sessions revoke`, `devices` nem `account` de `server/cli.ts` (E8).
  - Também entra em `server/cli-usage.ts` e no charter da identidade.
- **`deploy/backup.sh`** (`d3ee3294`):
  - Descobre os bancos pelo cabeçalho `SQLite format 3` de cada `*.db` sob `data/`, não por uma lista fixa (E8). Um `.db` que não é SQLite vai como arquivo comum.
  - Copia cada banco com `sqlite3 .backup` dentro do contêiner `dmz` em execução (`docker compose exec -T`).
  - Junta os bancos com os demais arquivos num tar (`data/` sem os bancos, com seus `-wal`, `-shm` e `-journal`, e sem `lost+found`; `databases/` com as cópias), cifra com `age -r` e grava em `/var/backups/dmzbot` (700).
  - Rotação: guarda 7 diárias e 4 semanais. A semanal é um hardlink da última diária da semana ISO.
  - `BACKUP_COPY_COMMAND` recebe o caminho como último argumento. Se falhar, sai com erro e o arquivo local fica, sem imprimir o comando.
  - Recusa se o `install.env` não for do usuário que roda o script ou se outros puderem escrever nele, porque ele nomeia o comando que o root roda.
  - Tem `flock` contra duas execuções ao mesmo tempo.
- **`deploy/restore.sh`** (`d3ee3294`):
  - Primeiro decifra e confere o formato. Se a chave estiver errada ou o arquivo não for um backup, não muda nada.
  - Depois para o `dmz`, troca o **conteúdo** da pasta de dados (a pasta e o `lost+found` ficam, porque ela é um sistema de arquivos próprio da cota) e guarda os dados anteriores em `data.before-restore-<hora>`.
  - Revoga as sessões com `docker compose run --rm --no-deps -T dmz dmzbot identity sessions revoke --all` e sobe com `up -d`.
  - Se a revogação falhar, o servidor fica parado e a mensagem diz o comando e onde estão os dados anteriores.
  - A chave (arquivo, ou `-` pela entrada padrão, numa cópia em `/dev/shm`) é apagada no fim, com sucesso ou falha.
- **Espaço dos backups** (decisão do orquestrador, 2026-12-15: o `install.sh` não reserva espaço para as cópias, e a constante `BACKUP_LOCAL_COPIES` da trilha B sai). Antes de copiar os bancos, o `backup.sh` confere se o livre na partição de `/var/backups/dmzbot` (`df -B1 --output=avail`) é pelo menos o que `data/` usa (`du -sx -B1`) mais 5 GiB. Se não for, sai com erro sem gravar nada (o timer fica `failed`, com a mensagem no journal) e mantém as cópias que já existem. A rotação segue igual: 7 diárias e 4 semanais. Teste vermelho antes: "writes a new backup only when its partition has the data's size and 5 GiB free". A conferência com o `df` real achou que `-P` e `--output` não andam juntos, e o `df` falso passou a recusar o que o real recusa.
- **Gate:**
  - `deploy-backup.test.ts`: 15 de 15.
  - `server/identity/` com `cli-printed-commands` e `headless/main`: 42 arquivos, 592 testes.
  - `pnpm typecheck` e `pnpm lint`: saída 0.
  - `shellcheck` 0.12.0 (tarball conferido pelo sha256 da release): limpo nos dois scripts.
- **Prova com binários reais** (`age` 1.2.1 e `sqlite3` 3.46.1 do apt da VM; só o `docker` falso):
  - Uma linha que só estava no WAL, com o banco aberto por outro processo, entrou no backup. A volta passou no `integrity_check` e encerrou as sessões.
  - A chave relativa foi apagada. Essa prova achou um defeito de caminho relativo, que virou teste.
  - O mesmo vale com a pasta de dados numa imagem ext4 montada em loop.
- **O que fica fora:** a unidade e o timer do systemd e o registro do operador (`auditd`, retenção do `sshd`), que são da trilha B. O `shellcheck` dos dois scripts no CI (`server-installer.yml`) fica para quem tocar no workflow (Tarefa 8). O e2e real na VM é da Tarefa 8.

## Tarefa 9 (rascunho, trilha A)

- **Guia do operador:** `apps/docs/content/docs/self-hosting/deploy-vps.mdx` foi reescrito só para o modo servidor, e `docs/deploy-vps.md` é a mesma página em markdown.
  - Seções: o que é preciso; pacote e conferência; instalação; espaço próprio dos dados (`DATA_QUOTA_GB`, `DATA_DISK`, a conta de 3 × cota + 5 GB); dono; e-mail e caixa local para testes; convites; borda; motores (E15); backup; restore; atualização; acesso do operador; problemas comuns; o sandbox do navegador no 24.04.
  - Saem o Path A/B/C, o pareamento, o `curl | sudo sh` e o Podman (E10).
- **Demais páginas:**
  - `index.mdx`: a seção de servidor aponta para o guia.
  - `docs/self-hosting.md`: entra a seção "For a company, on a VM"; saem o Docker local, o Podman e o link para `deploy/local/README.md` (E10); "Docker with your own domain" e "Docker (with HTTPS…)" viram ponteiros com os títulos mantidos.
  - `data-and-backups`, `redundancy` e `server-plan`: links para âncoras que saíram foram corrigidos.
- **Roteiro da VM:** `docs/verification/company-install.md` traz os atos do usuário e uma conferência por critério de aceite, e entrou no `README` das verificações.
- **Outros:** `renovate.json` (Dockerfile e Go só em `deploy/caddy`, actions por SHA) e um parágrafo da 12-09 no charter.
- **Pendências:** 36 marcadores `PENDENTE 12-09` (comentários, fora do HTML), cada um com a tarefa de que depende (3, 4, 5, 6, 8, a ligação da 7 e a E14). O fechamento exige `grep -r "PENDENTE 12-09"` vazio.
- **Gate:**
  - Testes que leem essas páginas (`analytics-docs`, `privacy-words`, `self-help`, `host-setup`, `container-init`, `process-health`): 70 de 70.
  - `pnpm lint`: 0.
  - `pnpm docs:build`: 0. A página gerada tem o título novo e as âncoras `back-up`, `restore` e `ubuntu-2404-browser-sandbox`, e nenhum `PENDENTE` no HTML.
- **Correção depois (`a8342de8`):** o `company-install.md` citava `/api/identity/*`, e o `scripts/testing/verification-docs.test.ts` ficou vermelho desde `82699cd7`. Esse teste não estava no gate acima. A conferência do WAF passa a citar `/api/identity/sign-in`.

## Tarefa 4 (trilha A)

Começou depois do merge da 2026-12-13-06 (PR #68, `8ef61361`). A `main` local `ded471ef` entrou por merge automático em `4aecf839`, sem resolução manual.

- **Pacote de provisionamento (`528816ec`):**
  - `scripts/pack-deploy.sh <versão> <pasta>` grava `dmzbot-deploy-<versão>.tar.gz`, com uma pasta de mesmo nome dentro.
  - Leva o `install.sh`, tudo o que ele baixa (`update.sh`, `update-runner.sh`, `box/compose.box.yaml`, `box/prepare-host.sh` e os perfis), o `backup.sh` e o `restore.sh`.
  - Ficam de fora o `podman/`, o `local/`, o `e2e/`, o `fly/`, o compose da raiz, os `.env*` e as fontes da imagem do Caddy (E5).
  - Os bytes são reprodutíveis: tar ordenado, dono 0, data do commit, modos 755 nos `.sh` e 644 no resto, gzip sem nome.
  - O teste confere que todo `fetch deploy/…` do `install.sh` está no pacote. Por isso, quando a trilha B juntar `lib/caddyfile.sh` e `caddy/Caddyfile.template`, a lista do script tem de crescer junto: o teste reprova enquanto não crescer.
- **`publish` (`5b65f570`), com a E13 (b):**
  - Sai a trava de repositório privado.
  - O job publica `ghcr.io/<repo>` e `ghcr.io/<repo>-caddy` por digest, sem `latest`. O build da borda tem cache próprio (`scope=caddy`).
  - SBOM SPDX de cada digest (`anchore/sbom-action` v0.24.4), sem subir artefato nem asset.
  - grype pelo SBOM (`anchore/scan-action` v7.4.3): `severity-cutoff: critical`, `only-fixed: true`, `fail-build: true`.
  - Só então `cosign sign` e `cosign attest --type spdxjson` sem chave, com o cosign v3.1.6 (`sigstore/cosign-installer` v4.1.4).
  - `id-token: write` só nesse job. O job `image` do `release.yml` concede o mesmo, porque o GitHub recusa a chamada se não conceder.
  - Os três SHAs das actions foram conferidos de novo contra as tags em 2026-12-15.
- **Trava de pacote privado (`scripts/ghcr-private.sh`):**
  - Roda antes do login e de novo depois do push, antes de assinar.
  - Recusa quando o GHCR dá token de leitura anônima, ou seja, pacote público.
  - Recusa quando o token do workflow não lê `/v2/<repo>/tags/list`: pacote inexistente, ou sem acesso do repositório. Pacote que o push criasse teria visibilidade que ninguém escolheu.
  - Recusa também resposta desconhecida e falha de rede.
  - Os tokens vão ao curl por `-K -` (entrada padrão), nunca por argumento, e o teste procura os valores nos argumentos.
  - **Fatos que levaram a ela:**
    - A documentação do GitHub se contradiz: "Configuring access control and visibility" diz que o pacote herda as permissões do repositório, mas não a visibilidade; "Publishing with GitHub Actions" diz que um pacote criado com o `GITHUB_TOKEN` herda a visibilidade do repositório.
    - A API REST de pacotes pede token clássico.
    - Uma leitura anônima ao GHCR devolve token para pacote público (`sigstore/cosign/cosign`) e `DENIED` tanto para pacote inexistente quanto para os nossos (medido em 2026-12-15).
- **Imagem da borda no CI:** o `build-and-smoke` roda `docker build -t dmzbot-caddy:ci deploy/caddy` antes da pilha. O build recusa um Caddy sem `http.handlers.waf` e `http.handlers.rate_limit`; é a evidência que ficou pendente da Tarefa 2.
- **Renovate (`ce9cbbc2`):** o `Dockerfile` da raiz entra no `includePaths` do `dockerfile`, para a base `node:24-bookworm-slim`.
- **Release (`fd0fe75f`):**
  - Job `deploy` (`contents: read`, `id-token: write`): monta o pacote no commit fixado e roda `cosign sign-blob --bundle`.
  - Confere a assinatura com `verify-blob`, na identidade `https://github.com/$GITHUB_REPOSITORY/.github/workflows/release.yml@$GITHUB_REF` e no emissor do Actions.
  - O `assemble` baixa o pacote e o bundle, aceita os dois no conjunto do rascunho e os lista no `SHA256SUMS.txt`. O teste afirma o lugar do pacote sem congelar o resto (E11).
- **Documentação (`b604f923`):**
  - O guia ensina a instalar o cosign 3.1.6 pelo checksum e a rodar o `verify-blob` com a identidade `release.yml@refs/heads/main`.
  - O roteiro da VM passa a dar a identidade das imagens: `docker.yml@refs/tags/v<versão>`.
  - O `docs/releasing.md` ganha o ato único do usuário: criar os dois pacotes privados e dar ao repositório acesso de escrita. Os marcadores que sobram citam a Tarefa 5.
- **Não rodou:** o `actionlint`; o classificador de permissões recusou baixá-lo. Os workflows passaram pelos testes que os leem e executam, pelo YAML e pelo shellcheck dos passos novos. O publish real só roda com uma release publicada.

## Tarefa 6, parte da trilha A (healthcheck e smoke)

- **Healthcheck (`24d1d279`):**
  - O `HEALTHCHECK` do `Dockerfile` roda `node -e` com `socketPath` em `DMZ_TUNNEL_SOCKET`, padrão `/run/dmzbot/http.sock`.
  - Saudável só com `GET /api/health` respondendo 200 e exatamente `{"ok":true}`. Sem `curl`, sem `HEAD`, e desiste em 4 s.
  - O teste roda o próprio comando contra um servidor num socket Unix: 200 `{"ok":true}` dá 0; `{"app"…}`, `{"ok":true}x`, `{"ok":false}`, 503 e socket ausente dão 1; servidor mudo dá 1 em menos de 5 s.
  - **Servidor real** (fontes, `DMZ_MODE=server`, socket num diretório temporário): pelo loopback, `{"app":"dmzbot","pid":…}`; pelo socket, `{"ok":true}`. O comando dá 0 no socket e 1 sem ele; `/api/bots` pelo socket dá 401.
- **Smoke (`0aa1dd2e`):**
  - O primeiro passo do `build-and-smoke` sobe a imagem com `DMZ_MODE=server` e `DMZ_TUNNEL_SOCKET`, num tmpfs `mode=1777,size=1m`, como o volume `edge` do compose.
  - Espera o `.State.Health.Status` ficar `healthy` (até 120 s) e confere pelo socket:
    - a saúde, exatamente `{"ok":true}`;
    - 401 ou 403 em `/api/bots`;
    - o `shellApi` do descritor campo a campo (1 e 1, sem `version` no descritor nem no `shellApi`).
  - O teste roda o passo com um `docker` falso e o reprova em cada desvio.
  - **Depende da trilha B:** o `shellApi` do descritor é o `dbb82edf` da trilha B. Sem ele, o smoke real falha no `jq`, então o CI desse job só fica verde depois da junção.
  - O compose da trilha B tem healthcheck próprio (`curl … 127.0.0.1:8799 … grep dmzbot`), que sobrepõe o da imagem; cabe ao #9 aplicar a mesma regra lá.


## Gate das Tarefas 4 e 6 (trilha A), em `0aa1dd2e`

- `pnpm typecheck`: 0. `pnpm lint`: 0. `pnpm docs:build`: 0. O HTML do guia traz `Verified OK` e `release.yml@refs/heads/main`, e nenhum `PENDENTE`.
- `vitest run scripts/`: 1139 passaram e 8 falharam. As 8 são as mesmas de ambiente da Tarefa 7 (`deploy-update-podman` 6, `update-runner` 2): a VM roda os testes como root.
- `verification-docs.test.ts`: 6 de 6, depois de `a8342de8`.
- shellcheck 0.12.0 limpo em `pack-deploy.sh`, `ghcr-private.sh` e nos passos novos (o `deploy` do `release.yml` e o boot do `docker.yml`). No `assemble`, sobra o SC2164 de `cd assets`, que é anterior e roda sob `bash -e`.

## Tarefa 6, ajuste do smoke

- **Decisão (18/12, `decisions.md#sem-desktop-e-celular`):** sem desktop não há leitor do `shellApi`; o smoke do job `build-and-smoke` do `docker.yml` não o confere nem lê o descritor.
- **Teste primeiro:** em `scripts/docker-image.test.ts` ("the boot smoke") saíram os quatro casos do descritor e a fixture do `shellApi`; entrou o caso que exige que o passo não cite `shellApi` nem `desktop` e não peça `.well-known`. Ficou vermelho (3 falhas) antes da mudança.
- **Mudança:** o passo mantém a saúde exatamente `{"ok":true}` pela borda, a saúde da própria máquina, 401 ou 403 em `/api/bots` e a interface servida. Nada mudou nos outros jobs.
- **Gate:** `scripts/docker-image.test.ts`, 51 de 51. Commit `f231115ffc`.

## Spec e plano sem shellApi

- Saíram `shellApi` e o desktop da spec (E7, E9, E10, Escopo, "Fica fora", "Saúde e descritor", critério 7, VM de teste, decisão 3 e tabela de rastreio) e do plano (E7, E9, E10, Escopo, Ordem com a 14-26, E6, Tarefa 6, Tarefa 10, Verificação e merge). "Baixar o app" e o passo 6b da 14-26 não aparecem mais.
- A justificativa do domínio real passou de "o desktop só aceita `https:`" para "o cookie `__Host-` só vale por HTTPS".
- Commit `5668961de2`.

## Tarefa 9, fechada

- **Marcadores:** 44 linhas com `PENDENTE 12-09` (36 comentários e as frases de explicação) em `apps/docs/.../deploy-vps.mdx`, `index.mdx`, `docs/deploy-vps.md`, `docs/self-hosting.md`, `docs/verification/company-install.md` e no charter. `grep -rn "PENDENTE 12-09" apps docs deploy` vazio.
- **Escrito pelo código real da trilha B** (árvore de trabalho de 18/12): `install.sh` (opções, `install.env` e `.env`, link do dono só em terminal, SMTP só no `.env`, cota, `--backup-copy-command-file`, timer `dmzbot-backup.timer`, `auditd` com a chave `dmzbot-docker`, journal por 180 dias e 1 GB, `prepare-host.sh`), `backup.sh`, `restore.sh`, `update.sh` (`--version`, `--check`, `--rollback`, `install.env` lido e nunca escrito, volta por cima da NC-1), `Caddyfile.template` e `lib/caddyfile.sh` (limites `EDGE_*`, WAF por rota).
- **Pelo contrato da spec, a conferir depois da Tarefa 5** (o `deploy/lib/verify.sh` da B existe, mas ainda não está ligado ao `install.sh` e ao `update.sh`): `--ghcr-token-file` (arquivo ou `-`), token em `/etc/dmzbot/ghcr-token`, cosign 3.1.6 instalado pelo script, conferência por digest contra `docker.yml@refs/tags/v<versão>`, imagens por digest em `.env`, o `update.sh` conferindo a assinatura antes de parar a versão atual, e os arquivos do instalador vindos do pacote desempacotado (hoje o `install.sh` lê de `DMZ_INSTALL_SOURCE` ou do repositório).
- **Divergências do código com a spec, documentadas pelo código:** `--backup-copy-command-file` (e não `--backup-copy-command`); `DATA_QUOTA_GB` e `DATA_DISK` ficam no `.env`, e não no `install.env`; o SMTP só no `.env`; o link do dono só quando a saída é um terminal.
- **Não provado fora da VM real:** nova seção em `docs/verification/company-install.md` com 10 itens (imagens reais do GHCR, assinatura do pacote, montagem após reinício, IP real em IPv4 e IPv6, navegador na caixa no 24.04 com `apparmor_restrict_unprivileged_userns=1`, caixa de e-mail alcançável pelo contêiner, `auditctl`, timer diário, botão Update server, disco cheio). A caixa de e-mail local deixou de ter receita no guia: o contêiner não alcança o loopback da VM.
- **Gate:** 8 arquivos de teste, 206 testes (`analytics-docs`, `verification-docs`, `self-help`, `container-init`, `browser-live` e os de vocabulário e do guia); `pnpm docs:build`, `pnpm typecheck` e `pnpm lint`: 0. Commit `guia e roteiro` na branch.
