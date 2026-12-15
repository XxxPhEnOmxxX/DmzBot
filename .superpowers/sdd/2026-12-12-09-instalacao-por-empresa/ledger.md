# Ledger — 2026-12-12-09, instalação por empresa numa VM, no modo servidor

Spec: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-14-instalacao-por-empresa.md). Plano: [2026-12-14-instalacao-por-empresa.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-14-instalacao-por-empresa.md). Grilling: [grilling.md](grilling.md). As emendas E14 a E16 e a divisão em duas trilhas estão em [decisions.md#emendas-e14-a-e16-da-12-09](../../../docs/changes/decisions.md#emendas-e14-a-e16-da-12-09).

Duas trilhas, sem arquivo em comum, cada uma com a sua branch:
- **Trilha A:** Tarefas 0, 2 e 4, os arquivos novos da 7 e a 9 em rascunho, na branch `dev/2026-12-12-09-instalacao-a`. O `publish`, a imagem do Caddy e o smoke do `docker.yml` também são dela, mas só depois do merge da 2026-12-13-06 e da decisão E13.
- **Trilha B (#9):** Tarefas 1, 3, 5 e 6, a ligação da 7 no `install.sh` e a 8. O job `tenant stack` do `docker.yml` (E6) é dela.

Branch da trilha A: `dev/2026-12-12-09-instalacao-a`, a partir da `origin/main` `4854a985`.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Base e dependências (trilha A: versões e checksums) | este commit | — (conferência) |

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
