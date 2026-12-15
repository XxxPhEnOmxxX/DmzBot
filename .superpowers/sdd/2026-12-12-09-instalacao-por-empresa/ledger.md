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
