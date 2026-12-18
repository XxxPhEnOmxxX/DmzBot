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

---

# Trilha B (ledger fundido na junção)

## Trilha B: Tarefa 1

### Decisões do orquestrador

- **O job `tenant stack` (E6):** a trilha B edita só esse job do `docker.yml` (linhas 95-161), no mesmo commit do `DMZ_MODE=server`. A trilha A fica com o `publish`, a imagem do Caddy e o smoke.
- **`--email`:** o `install.sh` o recusa com uma frase clara, sem fallback, até a Tarefa 6 criar o primeiro dono.
- **(b) Reversão para versão sem caixa:** uma reversão do `update.sh` que devolve uma imagem sem a caixa dos bots devolve a versão e os dados e deixa o servidor **parado**, com a frase pedindo para rodar o instalador de novo. É o que a spec manda (o `update.sh` recusa `DMZ_BOT_BOX=0`), e não há instalação antiga a preservar.
- **(a) Aviso de disco:** um tipo próprio de notificação, `disk`, em `NotifyKind`, com o cliente (`src/lib/notify.ts`, `src/state/notification-click.ts`) e o filtro de `server/bot-visibility.ts`. O texto fica em `server.*`, no idioma do lugar, uma vez por subida de faixa, só para `server.manage`.
  - É uma extensão de escopo aceita: o plano pedia um módulo próprio com ganchos mínimos, e cumprir a spec (linha 70) pede as camadas do protocolo e do cliente.
  - Nenhuma branch da 2026-12-13-06 toca esses arquivos.
- **Cota no host (`DATA_QUOTA_GB`), as quatro definições aprovadas:**
  1. Sem valor, a cota é o menor entre 50 GB e `floor((livre − 5) / 3)` GB, com no mínimo 10 GB. Com menos que isso, o instalador recusa. O valor escolhido fica gravado e estável. (Corrigida em 2026-12-15: "um terço do livre", a primeira redação, nunca passava na conta da definição 3.)
  2. `DATA_DISK=/dev/…` só formata um disco sem sistema de arquivos nem partição (`blkid` vazio). Recusa qualquer outro, dizendo por quê. Com ele, `DATA_QUOTA_GB` é ignorado, com aviso.
  3. A conta do espaço livre é: livre ≥ 3 × cota + 5 GB, ou seja, a imagem, a cópia de volta do `update.sh` e o equivalente a um backup (constante `DATA_COPIES=3`). Com `DATA_DISK`, o livre ao lado precisa ser 2 × o disco + 5 GB. (Substitui em 2026-12-15 a redação com N cópias do backup: o #5 mediu um pico de 11 cópias locais, e contar cada uma como uma cota inteira tornava a conta impossível. A constante `BACKUP_LOCAL_COPIES` saiu: o próprio `backup.sh` recusa gravar sem espaço para os dados e mais 5 GiB, na Tarefa 7.)
  4. A montagem é uma unidade `.mount` com `systemd-escape --path`, com `RequiresMountsFor` no serviço do Compose e ext4 `-m 0`. Um `data/` com arquivos e sem montagem faz o instalador recusar, sem migrar nada.
- **O e2e vermelho:** o workflow `server-installer.yml` (`deploy/e2e/run.sh`) fica vermelho nesta branch desde o `69249b2c`, até a Tarefa 8. O e2e pareia e instala uma imagem sem caixa, e os dois caminhos deixaram de existir. A branch só vira PR com a Tarefa 8.
- **`shellcheck`:** autorizado na VM. Os dois comandos do CI passam.

- **NC-1 do #10 (2026-12-15 19:30), a volta do `update.sh` com a cota:** a volta RESTAURA POR CIMA, sem estágio dentro da cota.
  1. Para o servidor.
  2. Confere a cópia de volta, que fica fora da cota e já foi verificada quando foi feita.
  3. Esvazia o conteúdo de `data/`, mantendo o `lost+found` e o ponto de montagem.
  4. Copia a cópia de volta para dentro.
  5. Confere com o mesmo `same`.
  6. Sobe.
  - Se a cópia falhar no meio, a cópia de volta fica intacta fora da cota, o servidor fica parado e a mensagem diz para repetir o `--rollback`.
  - Os dados de depois da atualização são descartados na volta: é o que a spec chama de volta (dados e imagem anteriores).
  - A troca deixa de ser por `rename`.
  - O teste reproduz a falta de espaço do estágio antigo e prova que a nova volta passa com os dados a ~70 % da cota.
- **NC-2 do #10:** um teste de servidor em modo servidor para a ligação da cota no `server/index.ts` (507 depois do portão, rota que não é upload passa, aviso só para `server.manage`), com o gancho mínimo para trocar a leitura do volume. Mata M9 e M10.

### Decisões de implementação

- **Linha do modo (E3):** o `DMZ_MODE: server` aparece uma vez em cada compose: no gerador do `install.sh`, na cópia do `update.sh` e no `deploy/docker-compose.yml`. Um só teste o afirma (`scripts/server-installer.test.ts`), e outro mantém as duas cópias do gerador iguais, linha por linha.
- **Limites dos serviços:**
  - o servidor tem `mem_limit: ${DMZ_MEM_LIMIT:-3g}`, `cpus: ${DMZ_CPUS:-2}` e `pids_limit: ${DMZ_PIDS_LIMIT:-4096}`;
  - o Caddy tem `256m`, `1` e `256`;
  - o `install.sh` grava `DMZ_MEM_LIMIT` (memória da VM menos 1 GB) e `DMZ_CPUS` no `.env` quando não existem, e mantém um valor já gravado. Os padrões no compose são os mínimos do instalador. Memória e CPU ficam no `.env`, que o Compose lê; o `install.env` da Tarefa 3 guarda só os limites da borda (decisão de 2026-12-15).
- **Leitura da cota no servidor (`server/data-quota.ts`):**
  - o `statfs` da pasta de dados é lido a cada 30 s, e a recusa usa a última leitura, para que nenhuma requisição espere o disco;
  - a recusa (507, `serverError.disk.full`) vem depois do portão de identidade e do acesso, e só nas rotas que gravam um arquivo de uma pessoa (`UPLOAD_ROUTES`);
  - uma leitura que falha mantém a anterior;
  - a leitura começa no evento `listening` do servidor, porque o `index.ts` tem `await` de topo, e o aviso chama o `broadcast`.
- **`GET /api/server/disk`:** mostra o nível só para quem tem `server.manage`.
- **`shellApi`:** ainda não existe no código; é da Tarefa 6. Até lá, o job `tenant stack` afirma do descritor só o `environmentId`.
- **Texto do `pair`:** o texto que o `install.sh` imprime no fim sobre o `pair` fica para a Tarefa 6.
- **A volta por cima (NC-1, `bff31565`):**
  - O auxiliar lê a cópia inteira (`find -exec cat`) e recusa uma cópia vazia antes de tocar nos dados. Depois disso, qualquer falha sai com `PARTLY_PUT_BACK=7`, e o `roll_back` dá a mensagem da cópia que parou no meio, sem oferecer subir o servidor nos dados como estão.
  - Uma falha antes de tocar nos dados (o auxiliar que não sobe, por exemplo a imagem antiga apagada, como no e2e) mantém a mensagem "Neither was changed".
  - O `lost+found` sai do manifesto do `same` nos dois lados: é do sistema de arquivos da cota, nunca dado do servidor. Uma cópia feita sem ele (dados que ainda não tinham montagem) não falha a conferência por isso.
  - O docker falso do teste ganhou `quotaKb`: um `cp` que falha como disco cheio quando a pasta de dados passa da cota, pelo tamanho dos arquivos. Só o volume de dados tem a cota.
- **O gancho da leitura do disco (NC-2, `3f1b51da`):**
  - `server/data-quota-test-hook.ts`, com `DMZ_TEST_DISK_READING` apontando um JSON `{bsize, blocks, bavail}`, relido a cada 200 ms.
  - Segue o padrão do gancho da caixa: some do build de release (marca `__DMZ_RELEASE_BUILD__`, provado por um bundle com a marca no teste) e escreve no log que está ativo.
  - Diferente do gancho da caixa, não pede chave: num servidor rodado do código-fonte, ele só muda o que a cota acredita, sem abrir nada.
  - O `createDataQuota` ganhou `refreshMs`.

## Trilha B: Tarefa 3

### Decisões do orquestrador

- **Merge da trilha A em `16905919` (decisão (1), 2026-12-15):** o modelo usa `coraza_waf` e `rate_limit`, que o `caddy:2` oficial recusa. Por isso, esta branch recebe por merge, sem cherry-pick, só as Tarefas 0 e 2 da trilha A, já aprovadas pelo #10, no commit de merge `d8862541`. O topo da A (a Tarefa 7, em revisão) não vem.
  - O job `tenant stack` constrói `deploy/caddy/Dockerfile` como `dmzbot-caddy:ci`.
  - O compose pede `CADDY_IMAGE` obrigatório, como `DMZ_IMAGE`.
  - O `install.sh` recebe o nome por `DMZ_INSTALL_CADDY_IMAGE` até a Tarefa 4 trocar isso por um digest verificado.
- **Arquivos do Caddy na VM:** o `install.sh` baixa `deploy/lib/caddyfile.sh` e `deploy/caddy/Caddyfile.template` da mesma origem dos arquivos da caixa (`DMZ_INSTALL_SOURCE`; o pacote assinado a substitui na Tarefa 4), para `$INSTALL_DIR/lib/caddyfile.sh` e `$INSTALL_DIR/Caddyfile.template`. O `install.sh` e o `update.sh` montam o `Caddyfile` com eles, a partir do `install.env`.
- **Limites da borda no `install.env`:** `EDGE_RATE_EVENTS=20` e `EDGE_RATE_WINDOW=1m`, por IP, nas rotas públicas e de autenticação. Memória e CPU dos contêineres ficam no `.env`.
- **Prova do modelo nesta VM:** a VM não tem Go nem Docker. O modelo é validado com um Caddy dos mesmos `go.mod` e `go.sum` da trilha A, compilado no scratchpad pelo Go 1.27.5 oficial, conferido pelo SHA-256 publicado em go.dev (`174b28ea…`). Nada fica no sistema.
- **Sockets do servidor abertos a todo usuário (decisão (a), 2026-12-15), extensão de escopo:** o Caddy da trilha A roda como o usuário `caddy`. O servidor, como `dmzbot`, criava `http.sock` e `hooks.sock` com a umask, sem dar escrita aos outros, e o Caddy não conectaria.
  - O `server/edge-socket.ts` faz `chmod 0666` logo depois do `listen`, no socket do túnel (`server/index.ts`) e no dos hooks (`server/webhook-ingress.ts`). Está no commit `10c38885`.
  - **Os testes provam três coisas:**
    1. o modo 0666 com a umask 077;
    2. uma requisição pelo socket continua remota (`ipcPeer`, `isProxied`), mesmo com `Host: 127.0.0.1`;
    3. a caixa dos bots tem `/run` próprio e não vê `/run/dmzbot` com nenhuma mutação. No compose, só `dmz` e `caddy` montam `edge`, e o `compose.box.yaml` não monta nada.
  - **Nota:** o servidor só acredita no `X-Forwarded-For` que chega pelo socket (`server/identity/throttle.ts:111`), e o Caddy o reescreve (`trusted_proxies` vazio). Dentro do contêiner do servidor, além do próprio `dmzbot`, que já conectava, o 0666 abre a conexão ao usuário `dmz-tunnel`, o do cloudflared de uma Cloud home, que já é um proxy desse mesmo socket.
- **Pastas do Caddy:** `caddy/data` e `caddy/config` passam ao uid e gid da imagem do Caddy, como o `prepare_data` faz com a pasta de dados. Fica dentro da Tarefa 3.
- **Limites da borda e a montagem:** a função recusa um valor que poderia escrever Caddyfile próprio (chaves, aspas, espaços fora da lista de IPs, quebras de linha), e lê o `install.env` sem nunca executá-lo.
- **A ligação nos scripts (`45a99b15`):**
  - **O `install.sh`:**
    - grava o `install.env` (600, root) com `DOMAIN`, `ACME_EMAIL`, `ALLOWED_IPS` e os limites da borda;
    - instala `lib/caddyfile.sh` e `Caddyfile.template` ao lado, pela mesma origem da caixa;
    - escreve o `Caddyfile` e reinicia o Caddy só quando o arquivo mudou, porque a API de administração está desligada.
  - **O `update.sh`:**
    - reescreve o `Caddyfile` pela mesma função antes de subir;
    - o devolve na volta;
    - recusa, sem mudar nada, uma instalação sem `install.env`, `lib/caddyfile.sh` ou `Caddyfile.template`, ou seja, uma instalação de antes da 12-09: a migração do layout antigo saiu.
  - **Saíram** o `deploy/Caddyfile` e as cópias em heredoc. Um teste (E5) prova que não voltam; ele não olha `deploy/podman`, `deploy/local` nem `deploy/fly`.
  - **O caminho manual (`deploy/docker-compose.yml`, `.env.example`):** pede `CADDY_IMAGE` e ensina a escrever o `Caddyfile` com a função.
  - **O job `tenant stack`:** constrói `dmzbot-caddy:ci`, escreve o `install.env` e o `Caddyfile` pela função e confere o HSTS. Usa `EDGE_RATE_EVENTS=100000`, porque o passo pede as mesmas páginas muitas vezes.
  - **O nome de um rótulo só:** a função aceita um nome sem ponto, como o `localhost` do CI. Quem pede um domínio completo é o instalador.
  - **O e2e do `update.sh`:** usa um `Caddyfile` substituto que só responde, sobre o `caddy:2`. Ele prova o `update.sh`, não a borda.
  - **Links da documentação:** só o alvo de `deploy/Caddyfile` mudou para o modelo (`docs/self-hosting.md` e `docs/bot-api.md`). O texto fica para a Tarefa 9.
- **Decisão do orquestrador (2026-12-16), limite da borda, sobre o ponto do #10 (00:25).** Substitui os limites `EDGE_RATE_EVENTS=20` e `EDGE_RATE_WINDOW=1m`, que saem.
  - **Zona `identity_writes`:** o limite por IP vale só para as escritas de identidade, padrão 30 por minuto (`EDGE_AUTH_RATE_EVENTS=30`, `EDGE_AUTH_RATE_WINDOW=1m`).
  - **Zona `flood`:** o `GET /api/identity/me` e as páginas não entram no limite apertado. As páginas e a API ficam só com uma zona larga contra enxurrada, `EDGE_PAGE_RATE_EVENTS=1200` por minuto por IP.
  - O limite por conta continua na aplicação.
  - **Na implementação (`c3ee188c`):**
    - As escritas são os `POST` da lista `PUBLIC_IDENTITY_POSTS` do servidor: entrada, código e reenvio, recuperação, desbloqueio, aceite de convite, confirmação de e-mail e os links de setup. Um teste prende o modelo a essa lista.
    - A `flood` pega tudo menos `/assets/*`, o que inclui os hooks, que antes tinham zona própria.
    - Acrescentei `EDGE_PAGE_RATE_WINDOW=1m`, para o modelo não ter valor próprio.
    - O CI sobe só a `flood`, para 100000.
  - **Verificação:** o Caddy real valida o arquivo. O smoke local deu 429 na 4ª escrita com limite 3, deixou passar `GET /me`, um `POST` de admin e os assets, e deu 429 na `flood` no 13º com limite 12.

## Trilha B: Tarefa 1, re-revisão (N3 e N4 do #10, 00:20)

- **`1bf0e80d`:** um teste com a cópia de volta vazia. Os dados ficam intactos, a mensagem é "Neither was changed", a saída é 2, o journal fica e o servidor fica parado. Ele mata a N3 (a guarda `ls -A /from/` trocada por `true`).
- **N4:** um `lost+found` com um arquivo recuperado depois da cópia continua no lugar depois da volta, com a cota do fake ligada. Mata a mutação que apaga também o `lost+found`.

## Trilha B: Tarefa 7 (a ligação no install.sh)

### Decisões do orquestrador

- Trazer da trilha A só o necessário, por merge de um commit já aprovado: `cc696265`, com a Tarefa 7 inteira aprovada pelo #10 às 18:45. Sem cherry-pick. O merge é o `12821401`, sem conflito.
- A ligação no `install.sh`:
  - instalar `backup.sh` e `restore.sh`;
  - a unit e o timer diário como root;
  - o pacote `age`;
  - `AGE_RECIPIENT` e `BACKUP_COPY_COMMAND` no `install.env`, no formato `KEY=value`.

### Decisões de implementação (`6017e19a`)

- **`--age-recipient`:**
  - é obrigatório na primeira instalação; depois, é lido do `install.env`;
  - é conferido como bech32 (`age1` e 58 caracteres);
  - uma chave privada (`AGE-SECRET-KEY-…`) é recusada sem ser repetida na mensagem.
- **`--backup-copy-command`:**
  - é opcional, e `""` o tira;
  - vai entre aspas do tipo que o comando não usa, porque o `backup.sh` tira um par de aspas e não lê escapes;
  - um comando com os dois tipos, ou com quebra de linha, é recusado.
  - O `set_param` passou a levar o valor pelo ambiente (`ENVIRON`), porque o `awk -v` interpretaria as barras invertidas.
- **Os scripts e o `age`:**
  - os dois scripts vêm pela mesma origem da caixa, com modo 755; se não vierem, a instalação para;
  - o `age` vem pelo `apt-get update` e `install -y age` quando falta; se falhar, para antes de subir.
- **A unit e o timer:**
  - `dmzbot-backup.service` (oneshot, sem `User=`, ou seja, root) roda `backup.sh --dir <pasta>`;
  - `dmzbot-backup.timer` tem `OnCalendar=daily`, `RandomizedDelaySec=1h` e `Persistent=true`;
  - o `enable --now` acontece antes de subir o servidor.
- **O `--uninstall`** desliga o timer, se o `backup.sh` estiver instalado, e diz que os backups ficam em `/var/backups/dmzbot`.
- **Fora daqui:** o registro do operador (`auditd` para `docker exec` e a retenção do log do `sshd`, spec linha 117). O ledger da trilha A diz que essa parte é da trilha B, mas a ordem do orquestrador não a cita; a pergunta está no relatório.

## Trilha B: Respostas do orquestrador ao relatório de 2026-12-16 01:30

- Os três ajustes do limite estão APROVADOS: os hooks na `flood`, o `EDGE_PAGE_RATE_WINDOW` e a lista das escritas com links/check, email/confirm e setup* (o reauth fica fora).
- O registro do operador (`auditd` para `docker exec` e a retenção do log do `sshd`, spec linha 117) é da trilha B. Vai num commit próprio depois da Tarefa 6, com relatório ao #10.
- Este ledger é versionado com `git add -f`, como o ledger da 13-06, num commit só de docs.

## Trilha B: Tarefa 6 (sem o healthcheck do Dockerfile e o smoke do docker.yml, que são da trilha A)

### Decisões do orquestrador

- O escopo é o `owner create` no `install.sh` (`--owner-email`), a saída do `--email` recusado e os textos finais.

### Decisões de implementação (`7d843f63`)

- **`--owner-email`:**
  - é conferido como endereço no parse;
  - é obrigatório quando ainda não há `install.env`, isto é, na primeira instalação; depois, não.
- **O link do primeiro dono:**
  - Depois que o HTTPS responde, `docker compose exec -T dmz dmzbot owner create --email …`.
  - O link de uma hora vai só a um terminal (`[ -t 1 ]`). Fora de um terminal, o instalador mostra o comando e diz por que não o rodou.
  - Se o servidor já tem dono, aponta o `owner recover`.
  - Qualquer outra falha para a instalação com a mensagem do CLI e o comando para repetir.
- **Saíram** o `--email` (que agora é opção desconhecida), o `dmzbot pair` e o texto do primeiro admin.
- **Os testes do terminal** rodam num pty (`script` do util-linux) e só no Linux.
- **Não feito aqui:** o SMTP por arquivo, a conferência HTTPS por `{"ok":true}` e o `shellApi` do descritor também estão no plano da Tarefa 6, mas a ordem não os incluiu. A pergunta está no relatório.

## Trilha B: Registro do acesso do operador (spec "Acesso do operador", Q64; `9a2aafe6`)

- **`auditd`:** é instalado por apt quando falta o `augenrules`. A regra `/etc/audit/rules.d/dmzbot.rules` traz `-w <cliente docker, por readlink -f> -p x -k dmzbot-docker`; depois vêm o `systemctl enable --now auditd` e o `augenrules --load`.
- **Journal:** o drop-in `/etc/systemd/journald.conf.d/dmzbot.conf` traz `Storage=persistent`, `MaxRetentionSec=180day` e `SystemMaxUse=1G`, seguido do restart do `systemd-journald`. O prazo de 180 dias e o teto de 1 GB são minha proposta; a spec não dá número.
- **Ordem e desinstalação:** os dois ligam antes de o servidor subir e ficam depois do `--uninstall`.
- **Não provado na VM:** a VM não tem `auditctl`. O `systemd-analyze timespan 180day` confere 180 dias.

## Trilha B: Decisões do orquestrador sobre o bloco das 02:00 do #10

- **Item 2 (`96d7f6cb`):** `--backup-copy-command-file`, sem compatibilidade com `--backup-copy-command`.
  - O arquivo não pode ter permissão para o grupo nem para os outros (`mode & 077 == 0`), e não pode estar vazio.
  - A recusa nunca mostra o conteúdo.
  - A spec mudou na linha 95 e na lista de segredos.
- **Item 3 (`708f9c99`):**
  - o teste das aspas simples nas pontas, pelo `param()` do `backup.sh`, mata a B3;
  - a recusa de `INSTALL_DIR` com espaço já existia (a classe de caracteres do parse) e ganhou teste por `--dir` e por `DMZ_INSTALL_DIR`.

## Trilha B: Resto da Tarefa 6 da trilha B (ordem do orquestrador depois do bloco das 21:45)

- O orquestrador aprovou os 180 dias e 1 GB do registro do operador.
- **HTTPS (`ff38219c`):** `https_answers` exige o corpo exatamente igual a `{"ok":true}`, pelo Caddy (Q235). O servidor dá `{app, pid}` à própria máquina e `{"ok":true}` pela borda. O e2e das rotas fixa os bytes crus.
- **`shellApi` (`dbb82edf`):**
  - os valores estão em `shared/shell-api.ts` (`SHELL_API = { min: 1, minSecure: 1 }`), espalhados no descritor da borda em `server/identity/service.ts`;
  - o teste afirma campo a campo (E7): `shellApi`, inteiros, sem `version`, e a versão do servidor ausente do texto.
- **SMTP (`53ca70de`):**
  - `--smtp-url-file` (600) e `--smtp-from` andam juntos; com eles, o instalador grava `DMZ_SIGNIN_SMTP_URL='…'` e `DMZ_SIGNIN_SMTP_FROM=…` no `.env`;
  - a URL fica entre aspas simples, que o Compose lê literalmente (documentação do Compose: "Single-quoted values are used literally"). Por isso aspa e barra invertida são recusadas, e se escrevem `%27` e `%5C`;
  - o `environment:` sem valor do `compose.yaml` é resolvido pelo `.env` do projeto (cena e2e do Compose "without flags the project's .env applies"), e por isso ficou como estava;
  - a conferência do arquivo secreto é a mesma do comando de cópia (`private_file`).
- **Em aberto:** a spec, na linha 76, lista "as variáveis do SMTP" no `install.env`, e na linha 98 manda gravar a URL no `.env`. Implementei só no `.env`; a pergunta está no relatório.

## Trilha B: NC do item C (bloco das 22:30 do #10) e a decisão do orquestrador (`2bf36839`)

- **NC:** o `backup.sh` rodava `sh -c "$COPY_COMMAND"' "$1"'`, e isso punha o comando, credencial incluída, no argv a cada backup.
- **Decisão:**
  - o `install.sh` copia o conteúdo do `--backup-copy-command-file`, byte a byte, para `backup-copy.sh` (700, root), ao lado do `backup.sh`;
  - o `install.env` guarda só `BACKUP_COPY_SCRIPT=<caminho>`;
  - o `backup.sh` roda `sh <script> <arquivo>` e recusa um script que não seja só do root (dono ≠ root, ou `& 077`), ou que falte.
- **Saíram** as regras de uma linha e de um tipo de aspas do comando. Elas existiam só pelo formato do `install.env`, e com elas sai o teste da B3 (aspas simples nas pontas pelo `param()`), que deixou de ter objeto. O teste novo confere a cópia byte a byte, com duas linhas, as duas aspas e barra invertida.
- **Teste da NC:**
  - durante a cópia, o script lê `/proc/*/cmdline` de todos os processos;
  - o teste exige que nenhum contenha a marca, um UUID novo a cada execução, porque a VM tem outros processos;
  - as asserções são booleanas, para que uma falha não imprima as linhas de comando da máquina.
  - A volta ao `sh -c` é pega pela asserção da marca.
- **Spec:** as linhas 76, 95 e 111 dizem que a credencial fica num arquivo que o comando nomeia, nunca na linha de comando do programa chamado (o ponto 2 do #10).
- **Fora do commit:** o plano (Tarefa 7, linha 117) ainda cita `BACKUP_COPY_COMMAND`, como registro do que foi pedido. O guia da trilha A ainda ensina `--backup-copy-command`; isso é da Tarefa 9.

## Trilha B: Respostas do orquestrador ao bloco das 23:02

- **(1) SMTP só no `.env` (`e1a3856e`):** a linha 76 da spec deixa de listá-lo no `install.env`, para a senha ter um só lugar.
- **(2) Saúde pelo socket da borda, exigindo `{"ok":true}`.** O pedido pelo socket é tratado como vindo do proxy (`ipcPeer`). A imagem já tem `curl`, então nenhum pacote novo entrou.
  - **Compose (`ee346759`):** o healthcheck do serviço `dmz` no `compose.yaml` do instalador e no `deploy/docker-compose.yml` passa a ser `curl -sf --max-time 4 --unix-socket /run/dmzbot/http.sock http://localhost/api/health | grep -qxF '{"ok":true}'`. O e2e `server/edge-health.e2e.test.ts` roda o comando lido do arquivo contra o servidor real no modo servidor, com o socket, e o vê falhar contra outra resposta e sem socket.
  - **`update.sh` (`fd06a2e7`):**
    - o ramo Docker pergunta pelo socket (`${DMZ_TUNNEL_SOCKET:-/run/dmzbot/http.sock}`) e só conta `{"ok":true}`; o ramo Podman fica com a pergunta antiga (E4);
    - o fake responde `{"ok":true}` só pelo socket e ganhou os comportamentos `no-edge` e `edge-other`;
    - o `compose.yaml` substituto do e2e de update (layout `installer`) ganhou o socket, o modo servidor e o healthcheck novo, porque sem eles a pergunta nova quebraria esse e2e na CI. Ele não roda na VM, que não tem Docker.
  - **Fora:** o healthcheck do Dockerfile (trilha A, com o #5), o `docker.yml`, o Podman e os compose do e2e da VM (`deploy/e2e/run.sh`, Tarefa 8).

## Trilha B: Tarefa 5 (verificação e credencial do GHCR na VM)

### Decisões de implementação

- **`deploy/lib/verify.sh` (novo, POSIX sh, carregado pelo `install.sh` e pelo `update.sh`):**
  - cosign `v3.1.6`, sha256 `318a99ad…94c6` (do `cosign-linux-amd64`, o da Tarefa 0 da trilha A), atribuídos no arquivo sem `${…:-}`: nada do ambiente os troca. O download vem do release do sigstore, é gravado ao lado do destino e só fica se o checksum bate. Um cosign já no lugar com o checksum certo não é baixado de novo; um com outro checksum é substituído. Só `x86_64`.
  - `image_verify COSIGN IMAGEM VERSÃO` roda `cosign verify --certificate-identity https://github.com/XxxPhEnOmxxX/DmzBot/.github/workflows/docker.yml@refs/tags/v<versão> --certificate-oidc-issuer https://token.actions.githubusercontent.com <imagem>` (identidade exata, sem regexp, sem flag que pule o log de transparência) e devolve `repo@sha256:…` pelo **digest que o cosign verificou**: é o único nome que o chamador usa depois. Uma imagem pedida por digest só passa se for o digest verificado; resposta com zero ou mais de um digest é recusa. Falha = recusa com o motivo do cosign, sem segunda tentativa.
  - Token: `ghcr_token_store ORIGEM DESTINO` lê de arquivo ou de `-` (entrada padrão), exige uma linha de letras, dígitos e `_`, grava em `/etc/dmzbot/ghcr-token` (600; a pasta, 700 quando é criada aqui; `prepare-host.sh` a deixa 755 depois, o arquivo segue 600). `ghcr_login` roda `docker login ghcr.io -u dmzbot --password-stdin <arquivo`. O token nunca é argumento nem é impresso.
- **Como o digest sai da versão (sem rede insegura):** a versão (`--version X.Y.Z`) vira a tag `ghcr.io/xxxphenomxxx/dmzbot:vX.Y.Z` (e `-caddy`), o cosign a resolve e devolve o digest assinado, e só esse digest é baixado e gravado no `.env`. Se o registro mentisse, o digest não teria assinatura da identidade da tag. Nada foi inventado como fallback.
- **`install.sh`:**
  - `--version X.Y.Z` e `--ghcr-token-file ARQUIVO|-` entram; `DMZ_INSTALL_IMAGE` e `DMZ_INSTALL_CADDY_IMAGE` saem, e com eles o código morto da sondagem do registro (`registry_*`, `newest_release`, canal `stable`).
  - A ordem em `install_server`: baixa `lib/verify.sh` da mesma origem dos outros arquivos (pela tag da versão quando não há `DMZ_INSTALL_SOURCE`), guarda o token, faz o login, instala o cosign, verifica as duas imagens, **só então** escreve o compose e o `.env` (com os digests), baixa e sobe. Uma falha em qualquer passo para antes de gravar `.env`.
  - Rodar de novo **sem** `--version` mantém os digests que `.env` já tem (foram verificados quando gravados) e não chama o cosign; sem versão e sem digests fixados, o `--check` aponta o que falta.
  - `--check` valida o arquivo do token (modo) e a falta dele, e não grava nada.
- **`update.sh`:** no ramo Docker, `verify_target` roda depois do `phase pull` e **antes** de baixar, parar ou copiar qualquer coisa: login, cosign checado e instalado, `image_verify`. O alvo passa a ser o digest verificado. A versão vem do canal, de `--version` ou da tag de `--image`; `--image …@sha256:` sem `--version` é recusado. Falha = `refuse` (saída 4, "Nothing was changed"), sem `--allow-older` ou `--replace-local-build` que a levante. A volta (`--rollback`) não verifica: repõe o que já rodava. O ramo Podman fica intocado, com o comentário "sai no passo 5.2 da 14-26".
- **Caminhos e variáveis de teste:** o cosign fica em `<pasta da instalação>/bin/cosign`; o token em `/etc/dmzbot/ghcr-token`, trocável no `update.sh` por `DMZ_GHCR_TOKEN_FILE` (só o caminho do arquivo; nada desliga a verificação, e um teste procura qualquer variável assim no script).
- **O Caddy no `update.sh`:** o `update.sh` só move a imagem do servidor. A imagem do Caddy muda quando o instalador roda de novo com `--version`. Não mudei isso (fora do plano da Tarefa 5).
- **CI:** `deploy/lib/verify.sh` entrou na linha do `shellcheck` de `server-installer.yml`; os `paths` já cobriam `deploy/lib/**`.

### Testes

- **Novos/ajustados:** `scripts/testing/deploy-verify.test.ts` (o rascunho de 16/12, com 14 testes mais os de identidade/emissor/digest contra um cosign exato), `scripts/testing/fake-cosign.ts` (cosign de teste que só aceita a identidade, o emissor e a imagem registrados), `scripts/server-installer.test.ts` (7 testes novos; os que usavam `DMZ_INSTALL_IMAGE` passam a `--version`), `scripts/testing/deploy-update.test.ts` (14 testes novos; `install()` põe `lib/verify.sh` com o checksum do cosign de teste, o cosign de teste e o token), `scripts/testing/update-runner.test.ts` (assinaturas das imagens do teste) e `fake-compose-docker.mjs` (`docker login`).
- **Vermelhos vistos:**
  - `deploy-verify.test.ts`: o rascunho não tinha o `deploy/lib/verify.sh` (vermelho por ausência); os testes contra o cosign exato foram escritos depois da lib e passam por construção da identidade, do emissor e do digest que a lib manda.
  - `server-installer.test.ts`, bloco "signatures and the GHCR credential": **7 de 7 vermelhos** antes do `install.sh` (`Unknown option --version`).
  - `deploy-update.test.ts`, bloco "the signature of the image it moves to": **14 de 14 vermelhos** contra o `update.sh` anterior (rodado numa cópia limpa do HEAD com os testes novos).
- **Portão:** os sete arquivos (`deploy-verify`, `deploy-update`, `update-runner`, `deploy-update-podman`, `stable-channel`, `server-update-e2e`, `server-installer`): 242 passam, 1 pulado, **8 falham, as mesmas 8 que falham no HEAD limpo** (rodando como root nesta VM: 6 do Podman, que recusam root, e 2 do `update-runner`, o dono da pasta e o `--install`). `shellcheck` limpo nos comandos dos dois jobs do CI e no `-x` com `deploy/lib/verify.sh`.

### O que não foi provado (só VM real e GHCR provam)

- Que `cosign verify` 3.1.6 imprime o JSON com `docker-manifest-digest` na saída padrão para uma assinatura feita pelo `cosign sign` da trilha A (formato novo de bundle). Os testes usam um cosign de teste com o JSON que a documentação mostra. Se o formato mudar, `image_verify` recusa (fecha para o lado seguro).
- Que o GHCR aceita `docker login -u dmzbot` com um token clássico (o nome de usuário não importa para PAT; é o que se espera, não foi tentado).
- Que o cosign lê a credencial do `docker login` em `/root/.docker/config.json` para ler a assinatura de um pacote privado.
- O download real do cosign (o checksum é o da Tarefa 0 da trilha A, conferido por ela no `cosign_checksums.txt`).
- `deploy/e2e/run.sh` e `deploy/e2e/update.sh` ainda usam `DMZ_INSTALL_IMAGE` e o `update.sh` sem cosign: ficam vermelhos até a Tarefa 8.

## Trilha B: Tarefa 8 (e2e da VM)

### Decisões de implementação

- **Imagens assinadas, sem abrir seam em produção (a decisão que a ordem pediu para descobrir):**
  - O `verify.sh` fixa identidade, emissor, versão do cosign e checksum; o `install.sh` fixa `ghcr.io/xxxphenomxxx/dmzbot` e `-caddy`. Nenhum job assina como `docker.yml@refs/tags/v…`, e uma assinatura keyless de verdade pede Fulcio e Rekor. Então o e2e **não troca a identidade**: a identidade e o emissor do `verify.sh` ficam como estão, e o e2e assina com uma chave sua exatamente essa identidade, esse emissor e o digest.
  - O que muda é só o que o e2e roda, nunca o arquivo do repositório (`deploy/e2e/signing.sh`):
    - um **cosign de teste** (`deploy/e2e/test-cosign.sh`) só aceita `verify --certificate-identity X --certificate-oidc-issuer Y IMAGEM` (qualquer outra opção é recusada, o que pega quem enfraquecer a chamada), resolve o digest no registro da runner e só responde se houver assinatura da chave do e2e sobre exatamente os três; senão `no matching signatures`, saída 1. Cada chamada vai a `calls.log`, que o e2e lê;
    - o e2e roda **cópias** de `lib/verify.sh` (checksum do cosign de teste e o registro do `docker login`) e de `install.sh` (os dois nomes de imagem, na runner `localhost:5000`). Cada cópia é feita por um `sed` por linha e comparada com o original: `e2e_changed_lines` exige **exatamente 2 linhas** diferentes, e um teste (`scripts/testing/deploy-e2e.test.ts`) monta o pacote e confere o `diff` linha a linha e a igualdade byte a byte de todos os outros arquivos. O padrão já existia nos testes (`verifyLibFor` troca só o checksum).
  - O pacote é a lista de arquivos de `deploy/` que o `install.sh` baixa (`E2E_PACKAGE_FILES`); um teste a iguala à lista dos `fetch` do `install.sh`. O `scripts/pack-deploy.sh` é da trilha A.
  - Caminho com mudança em produção que ficou **de fora**: ler a identidade de um arquivo ou do ambiente. Não foi preciso.
- **O dono (E16):** o e2e roda `dmzbot owner create --email` ele mesmo (o instalador não faz o link fora de terminal), guarda o link numa variável, sem mostrá-lo, e segue o fluxo real: `links/check`, `setup`, `setup/smtp`, `setup/code`. O código chega a uma caixa de e-mail (`deploy/e2e/mailbox.cjs`, SMTP mínimo) que roda **dentro do contêiner do servidor**, em `127.0.0.1:2525`: o servidor exige STARTTLS para qualquer endereço que não seja loopback, e dentro do contêiner o loopback é o dele. O `--smtp-url-file` do instalador aponta para `smtp://127.0.0.1:2525`. A caixa é religada sempre que o contêiner é outro. Token do link, código e senha vão por ambiente e entrada padrão (`jq` com `env.`, `curl --data-binary @-`), nunca em argumento; um teste procura isso.
- **A cota sem o gancho de teste:** o gancho `DMZ_TEST_DISK_READING` não existe na imagem (o bundle do servidor define a marca de release e o código sai). Então o e2e usa o sistema de arquivos de verdade: `DATA_QUOTA_GB=10`, `fallocate` na pasta de dados até 82 % (aviso, e o fluxo de eventos do dono leva `"kind":"disk"`) e 96 % (`POST /api/attachments` dá 507 `disk_full`; uma escrita que não é upload continua), `fallocate -l 11G` falha (o teto), e ao liberar volta a `ok`. A leitura leva até 30 s; o e2e espera até 120 s.
- **A borda:** cada endereço de cliente é um endereço do próprio host (`198.51.100.7/8` e `fd00:e2e::7/8` em `lo`, destino `fd00:e2e::1`), com `curl --interface`: o Docker não esconde a origem de um pedido a um endereço que não seja 127.0.0.1 no IPv4. Confere 200 para o da lista, 403 para outro, 403 com `X-Forwarded-For`/`Forwarded`/`X-Real-IP` forjados, 403 para 127.0.0.1 (que chega pelo proxy do Docker com o endereço da ponte), a Caddyfile com `not remote_ip` e o `install.env` guardando a lista. O limite: 45 POSTs em `/api/identity/sign-in` de um endereço, e o 429 do Caddy se reconhece por **não ter corpo** (o do servidor tem JSON); nenhum nos 25 primeiros, pelo menos 5 depois, leituras do mesmo endereço não param, e outro endereço tem a sua conta. WAF: 403 em páginas, hooks e `/api/identity/*` (bloqueio), 200 em `/api/bots` com sessão (só detecta, e o log do Caddy tem a detecção), `/api/health`, `/api/events` e `/assets/*` sem WAF. HSTS no `/api/health`. SSE com sessão, `text/event-stream`, `event: hello`, com e sem consulta que parece ataque; cookie `__Host-dmz_session` com `Path=/; HttpOnly; Secure; SameSite=Lax` e sem `Domain`.
- **Mantido da `main`:** `free_the_ports`, `HOST_KEEPS_PORT`, `start_stopped_units`, `prepare_like_a_server` como estavam; o gancho é o `trap cleanup EXIT`, que chama `start_stopped_units` e desfaz os endereços de `lo`.
- **Saiu do `run.sh`:** o pareamento (`pair`, `pair-cli.js`, `/api/auth/pair`), `DMZ_INSTALL_IMAGE`, `OLD_IMAGE` e a atualização de uma imagem sem sandbox (o instalador não aceita mais `--no-sandbox`; a recusa de uma imagem sem sandbox pelo `update.sh` continua, com a 0.0.3), o passo da disposição antiga com o Caddy na rede do servidor (sem instalações em produção), o backup e restore por `tar` (agora são `backup.sh` e `restore.sh`), e o `DMZ_INSTALL_GITHUB_TOKEN` (o instalador não consulta mais a API do GitHub).
- **Versões do e2e:** o workflow monta as imagens 0.0.1 (instalada), 0.0.2 (alvo da atualização), 0.0.3 (sem sandbox), 0.0.4 (imagem do servidor nunca assinada) e 0.0.5 (imagem da borda nunca assinada), em `localhost:5000`. O e2e de atualização (`deploy/e2e/update.sh`) assina FROM, TO e a versão que não responde, que agora é publicada no registro (o `update.sh` só aceita imagem que o cosign resolve), e acrescenta o passo 9b: uma imagem nunca assinada e outra assinada como a release de outra versão são recusadas (saída 4, "Nothing was changed", `.env`, cópias e diário intactos), e o `calls.log` mostra a identidade e o emissor exatos.
- **Workflows:** `server-installer.yml` troca `deploy/caddy/Caddyfile.template` por `deploy/caddy/**` (a lista já tinha `deploy/lib/**`) e inclui `deploy/backup.sh` e `deploy/restore.sh`; o `shellcheck -x` cobre agora `backup.sh`, `restore.sh`, `lib/*.sh` e os três arquivos novos do e2e; a folga de disco pede 45 GB (a cota de 10 GB pede 35). `server-update-e2e.yml` ganha `signing.sh` e `test-cosign.sh` nos `paths` e no `shellcheck`. `docker.yml`, `release.yml` e `ci-scope.mjs` não foram tocados e nada pede linha nova ali.

### Testes

- `scripts/testing/deploy-e2e.test.ts` (novo, 17 testes): o contrato do `run.sh` (só os comandos permitidos, sem pareamento, sem `DMZ_INSTALL_IMAGE`, pelo pacote, recusa do não assinado, o dono pelo link, segredos fora de argumento, a borda, a cota sem o gancho, backup/restore, o registro do `docker exec`, o que veio da `main` mantido), a diferença exata das cópias (2 linhas de cada), a lista do pacote igual à dos `fetch`, o rigor do cosign de teste, e o workflow (`paths`, `shellcheck`, imagens, `E2E_REPO`, folga de disco). `scripts/server-update-e2e.test.ts` (2 novos) e `scripts/server-installer.test.ts` (o teste antigo do `OLD_IMAGE` virou um que o proíbe).
- **Vermelhos vistos:** com `run.sh`, `update.sh` e os dois workflows do HEAD, 12 dos 17 de `deploy-e2e` e os 2 novos de `server-update-e2e` falham (os 5 que passam são os do contrato do pacote, do cosign de teste e das cópias, que não dependem do `run.sh`); com os arquivos novos, 22 de 22 passam. Os testes do `run.sh` foram escritos depois do script, e o vermelho foi visto trocando os arquivos pelos do HEAD, não por teste escrito antes.
- O pipeline de assinatura (`openssl dgst -sign`/`-verify` por stdin, `base64`) e a leitura do `Docker-Content-Digest` por `curl -sfI` foram rodados à mão contra um registro de mentira em Python; a assinatura certa confere e a de outra identidade falha.
- `shellcheck -x` limpo (todas as severidades) em `install.sh`, `backup.sh`, `restore.sh`, `lib/*.sh`, `update-runner.sh`, `e2e/run.sh`, `e2e/signing.sh`, `e2e/test-cosign.sh`, `box/prepare-host.sh`; e `-x -S warning` em `update.sh` e `e2e/update.sh`.

### O que NÃO foi provado (só o Actions roda)

- **Tudo do `run.sh` e do `update.sh` do e2e**: não há Docker, Go, cosign nem systemd de verdade aqui. Só foram provados por teste estático, `shellcheck`, YAML e a parte do pacote e da assinatura rodada à mão.
- **IPv6:** (resolvido em 18/12, ver "O CI do #137") o Docker publicava `[::]:443` por um proxy no espaço do usuário e o Caddy via a ponte; o Caddy passou à rede do host.
- Que `--resolve nome:443:[fd00:e2e::1]` e `curl --interface` com IPv6 funcionam na runner; que `docker login localhost:5000` passa num registro sem autenticação; que a imagem tem `curl`, `node` e `/tmp` gravável no contêiner (a caixa de e-mail os usa); que `auditctl -l` e o `ausearch -if` respondem no kernel da runner (provado no CI de `b24c85d134`); que a leitura da cota chega em 120 s; que o texto do código ("verification code is NNNNNN") não muda.
- A unidade do botão "Update server" sob systemd e o `update.sh` rodado por ela agora verificam a assinatura: o e2e de atualização grava o token em `/etc/dmzbot/ghcr-token` e põe `bin/cosign` e `lib/verify.sh` na pasta, mas o passo 11 nunca rodou com a verificação.

## Junção das trilhas e o fechamento (Etapa 2, 2026-12-18)

Decisões do Chefe (18/12), conforme [decisions.md#sem-desktop-e-celular](../../../docs/changes/decisions.md#sem-desktop-e-celular): um PR só, pela branch A, com `full-ci`; merge da main em cada trilha e depois a B na A, sem rebase nem push forçado.

| O que | Commit | Prova |
| --- | --- | --- |
| Main (`f5fb18a7`) na A e na B | `ced30e15`, `f52eebc3` | A: sem conflito. B: só `src/locales/source-hashes.json`, refeito por `generate-locale.mjs --record-hashes` (só as 6 chaves do disco); `--check` válido |
| Sem `shellApi` (decisão de 18/12): desfaz o `dbb82edf` por commit novo | `c120cd60` (B), `f231115f` (smoke), `5668961d` (spec e plano) | `server/identity/routes.e2e.test.ts` 43 de 43; "the boot smoke" reprova se o passo citar `shellApi` (3 vermelhos antes) |
| `server/index.ts` sem crescer: 14504 linhas, as da main | `542c71bf` | `refuseUploadOnFullDisk` em `server/data-quota.ts`; o teste novo ficou vermelho por mutação (a guarda trocada por `true`) e a catraca `file-size-ratchet` passa |
| Tarefa 5 (verificação e GHCR) | `714dbff0` | ver a seção da Tarefa 5 |
| Tarefa 8 (e2e) | `643a5959`, `9ff6361f` | ver a seção da Tarefa 8 |
| Tarefa 9 fechada | `a0b0158b` | `grep PENDENTE 12-09` vazio; `pnpm docs:build` |
| Junção da B na A | `5bd3681e` | só `docs/self-hosting.md` conflitou: ficou o ponteiro da A, e o link do Caddyfile da B |
| O pacote leva `lib/caddyfile.sh`, `lib/verify.sh` e `caddy/Caddyfile.template` | `e5394f34` | `deploy-package.test.ts` vermelho (1) e depois 11 de 11 |
| Notas da 0.2.0 e charter sem `DMZ_INSTALL_IMAGE` nem `curl \| sudo sh` | `3eba3958`, `de396696` | leitura |
| Linha da 12-09 em `docs/changes/README.md` (E12) | `2035182c` | leitura; a linha segue `em andamento` até o PR |
| E2e do cota e da saúde na lista do renderer | `1fb800d2` | `ci-scope.test.ts` vermelho (2 arquivos fora da lista) e depois 231 de 231 com `ci-linux-lanes` |

**Gate da branch unida** (tudo pela trava, `--maxWorkers=2`):
- 39 arquivos de teste que citam o que mudou (docker-image, ci-workflow, release-ci, server-installer, server-update-e2e, deploy-*, ci-scope, cota, borda, identidade, notificações, docs, catracas): 38 passaram e 1 vermelho, o `ci-scope`, corrigido no `1fb800d2`; depois, `ci-scope` e `ci-linux-lanes` 231 de 231.
- `pnpm lint` e `pnpm typecheck`: saída 0. `pnpm i18n:check`: válido. `pnpm docs:build`: saída 0.
- `shellcheck` 0.12 limpo nos scripts de `deploy/`, `deploy/e2e/` e `scripts/` tocados.
- Fora do gate local, por regra: a suíte ampla (é do CI, `full-ci`). As 8 falhas de root dos scripts (`deploy-update-podman` 6 e `update-runner` 2) são do ambiente e iguais no HEAD limpo.

## Commits de todas as trilhas

```
a9fb32ace9 docs(distribuicao): versões e checksums da trilha A conferidos nas fontes (2026-12-12-09)
3877646341 feat(distribuicao): cota da pasta de dados no modo servidor (2026-12-12-09)
69249b2c89 feat(distribuicao): compose da VM no modo servidor, sem as listas de e-mail (2026-12-12-09)
eacc4c20d1 feat(distribuicao): imagem própria do Caddy com WAF e limite (2026-12-12-09)
16905919a5 docs(distribuicao): ledger da Tarefa 2 da trilha A (2026-12-12-09)
1de3d76895 feat(distribuicao): a caixa dos bots sempre ligada na VM (2026-12-12-09)
86ab9bee32 feat(distribuicao): reversão para versão sem caixa deixa o servidor parado (2026-12-12-09)
0f8bad9cff feat(distribuicao): recusa de upload com o disco cheio traduzida (2026-12-12-09)
4fdeda0e25 feat(distribuicao): comando identity sessions revoke --all para o restore (2026-12-12-09)
d3ee329449 feat(distribuicao): backup cifrado do host e restore que revoga as sessões (2026-12-12-09)
9d58d7d650 feat(distribuicao): aviso de disco aos admins, uma vez por subida de faixa (2026-12-12-09)
e4984350ed docs(distribuicao): ledger da Tarefa 7 da trilha A (2026-12-12-09)
cc6962652e feat(distribuicao): backup recusa gravar sem espaço para os dados e 5 GiB (2026-12-12-09)
5e3ebd55e2 feat(distribuicao): pasta de dados num sistema de arquivos próprio, do tamanho da cota (2026-12-12-09)
d886254116 Merge da trilha A em 16905919 (Tarefas 0 e 2 da 12-09) na trilha B (2026-12-12-09)
c413c4116a Merge remote-tracking branch 'origin/main' into dev/2026-12-12-09-instalacao-a
e8d719a9bd feat(distribuicao): modelo único do Caddyfile e a função que o monta do install.env (2026-12-12-09)
82699cd71a docs(distribuicao): rascunho da instalação por empresa no modo servidor (2026-12-12-09)
ab64c09ad0 docs(distribuicao): ledger da Tarefa 9 da trilha A (2026-12-12-09)
10c388850b feat(distribuicao): sockets do servidor para o Caddy abertos a todo usuário (2026-12-12-09)
45a99b1541 feat(distribuicao): Caddyfile único montado dos parâmetros da instalação (2026-12-12-09)
6df283a3c1 docs(distribuicao): disco de 35 GB e marcadores das promessas pendentes no guia (2026-12-12-09)
bff315653d fix(distribuicao): a volta do update.sh restaura por cima dos dados, sem estágio dentro da cota (2026-12-12-09)
3f1b51dac1 test(distribuicao): a cota no servidor em modo servidor, com a leitura do volume trocável (2026-12-12-09)
128214016d Merge da trilha A em cc696265 (Tarefa 7 da 12-09, aprovada) na trilha B (2026-12-12-09)
6017e19ae0 feat(distribuicao): instalador liga o backup diário do host (2026-12-12-09)
1bf0e80dd9 test(distribuicao): a volta não apaga os dados por uma cópia vazia e deixa o lost+found (2026-12-12-09)
c3ee188cbb feat(distribuicao): limite por IP só nas escritas públicas de identidade, largo no resto (2026-12-12-09)
67075df386 docs(distribuicao): ledger da trilha B (2026-12-12-09)
7d843f63f8 feat(distribuicao): primeiro dono pelo owner create no instalador (2026-12-12-09)
9a2aafe6cb feat(distribuicao): registro do acesso do operador no host (2026-12-12-09)
96d7f6cb14 feat(distribuicao): comando de cópia do backup lido de arquivo (2026-12-12-09)
708f9c9997 test(distribuicao): aspas simples nas pontas do comando de cópia e pasta sem espaço (2026-12-12-09)
113ac68411 docs(distribuicao): ledger da trilha B, Tarefa 6, registro do operador e itens do #10 (2026-12-12-09)
ff38219c31 feat(distribuicao): conferência HTTPS do instalador por {"ok":true} (2026-12-12-09)
dbb82edf9f feat(identidade): shellApi no descritor público do modo servidor (2026-12-12-09)
53ca70de13 feat(distribuicao): SMTP opcional do instalador, lido de arquivo (2026-12-12-09)
2bf3683951 fix(distribuicao): comando de cópia do backup como script, rodado pelo caminho (2026-12-12-09)
f923c4bb58 docs(distribuicao): ledger da trilha B, resto da Tarefa 6 e NC do comando de cópia (2026-12-12-09)
4aecf8399c Merge branch 'main' into dev/2026-12-12-09-instalacao-a
e1a3856ea6 docs(distribuicao): SMTP só no .env, na spec da instalação por empresa (2026-12-12-09)
528816ec6c feat(distribuicao): pacote de provisionamento reprodutível, sem Podman (2026-12-12-09)
ee346759a8 feat(distribuicao): healthcheck do Compose pelo socket da borda, exigindo {"ok":true} (2026-12-12-09)
5b65f57072 feat(distribuicao): imagens dmz e caddy em pacotes privados, com SBOM, scanner e cosign (2026-12-12-09)
ce9cbbc22f feat(distribuicao): Renovate vigia a base node:24-bookworm-slim do Dockerfile (2026-12-12-09)
fd0fe75f43 feat(distribuicao): release com o pacote de provisionamento assinado (2026-12-12-09)
a8342de811 fix(distribuicao): roteiro da VM cita a rota de entrada que o servidor registra (2026-12-12-09)
b604f923e5 docs(distribuicao): conferir o pacote assinado e preparar os pacotes privados do GHCR (2026-12-12-09)
24d1d279f4 feat(distribuicao): healthcheck da imagem pelo socket da borda, exigindo {"ok":true} (2026-12-12-09)
fd06a2e7cb feat(distribuicao): saúde do update.sh pelo socket da borda, exigindo {"ok":true} (2026-12-12-09)
0aa1dd2e65 feat(distribuicao): smoke da imagem no modo servidor, pelo socket da borda (2026-12-12-09)
ec5fd9f76b docs(distribuicao): ledger da trilha B, SMTP só no .env e saúde pela borda (2026-12-12-09)
d2f9904ff1 docs(distribuicao): ledger das Tarefas 4 e 6 da trilha A (2026-12-12-09)
ce45bd78d2 fix(distribuicao): volume edge do e2e de update igual ao do instalador, preso por teste (2026-12-12-09)
e05ea027e1 fix(distribuicao): checkout do publish sem guardar o token (2026-12-12-09)
ced30e154a Merge da main em f5fb18a7 na trilha A (2026-12-12-09)
f52eebc3fe Merge da main em f5fb18a7 na trilha B (2026-12-12-09)
c120cd6065 refactor(identidade): sem shellApi no descritor, porque não há cliente desktop (2026-12-12-09)
f231115ffc fix(distribuicao): o smoke não confere shellApi, sem cliente desktop (2026-12-12-09)
5668961de2 docs(distribuicao): spec e plano da 12-09 sem shellApi e sem desktop (2026-12-12-09)
a0b0158b60 docs(distribuicao): guia e roteiro da instalação por empresa sem pendências (2026-12-12-09)
c8ee6e9bbb docs(distribuicao): ledger da A, smoke, spec e documentação (2026-12-12-09)
542c71bfe2 refactor(distribuicao): recusa de upload com o disco cheio no módulo da cota, index.ts sem crescer (2026-12-12-09)
714dbff09d feat(distribuicao): assinatura e credencial do GHCR conferidas na VM (2026-12-12-09)
104232a69d docs(distribuicao): ledger da Tarefa 5, assinatura e credencial do GHCR (2026-12-12-09)
643a5959a4 test(distribuicao): o e2e de atualização passa pela verificação do cosign de teste (2026-12-12-09)
9ff6361f7d test(distribuicao): e2e da instalação no modo servidor (2026-12-12-09)
9781341899 docs(distribuicao): ledger da Tarefa 8, e2e da VM (2026-12-12-09)
5bd3681e09 Merge da trilha B em 9781341899 na trilha A (2026-12-12-09)
e5394f3405 fix(distribuicao): o pacote de provisionamento leva lib/, o modelo do Caddyfile e o verify.sh (2026-12-12-09)
3eba395849 docs(distribuicao): notas da 0.2.0 com a instalação pelo pacote assinado, sem curl | sudo sh (2026-12-12-09)
de396696ab docs(distribuicao): charter sem o DMZ_INSTALL_IMAGE do instalador de VM (2026-12-12-09)
2035182c36 docs(changes): descrição da 12-09 sem o desktop cliente e sem a 11-06 absorvida (2026-12-12-09)
1fb800d204 test(distribuicao): os e2e da cota e da saúde pela borda entram na lista dos testes do renderer (2026-12-12-09)
```

## O CI do #137 (2026-12-18): o que achou e o que foi corrigido

Detalhe, com o defeito, a correção, o teste e se aconteceria na VM real, em [report.md](report.md), seção "O que o CI achou e o que foi corrigido". Commits locais, cada um com teste visto vermelho antes quando dava:

- `d7f65c327f` Caddy na rede do host (IPv6 real; portas 80 e 443 pelo firewall do host; a checagem de portas reconhece o Caddy pelo PID).
- `5775b5636f` e2e: a detecção do WAF por contagem de linhas antes e depois, sem `comando | grep -q` em pipe, portas pelo processo do Caddy.
- `5b8d9a4919` o restore move só os arquivos dos bancos e não estraga dono e modo do `/data`.
- `52c2af0869` e `092b64bcea` diagnóstico do audit no e2e (estado, regras, sonda de `execve`).
- `c82e7b6155` o journal antes das regras do auditd e o drop-in `ExecStartPost` que religa o audit.
- `200348a015` o comando de auditoria nomeia o arquivo (`ausearch -if`).
- `1e2d57f14b` merge da main (conflitos só em `server/index.ts` e `server/bot-box/env.test.ts`).
- `b24c85d134` o e2e relê o disco, o stand-in do update com a borda do instalador e a saída do `compose up` na falha.
- A varredura das rotas de envio foi feita **por grep**, não por prova.
- CI de `b24c85d134`: tudo verde, os dois instaladores (22.04 e 24.04) e o update e rollback.
