# Distribuição e operação

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `distribuicao-e-operacao` |
| Estado | complete |
| Revisão | 2026-12-15 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Leva o código do commit até a instalação e o mantém operável: gate de verificação e CI, empacotamento (imagem Docker e pacote de provisionamento assinado), canal de release e atualização, deploy em VPS, diagnóstico e desempenho, medição e limites de uso e a infraestrutura de processo dos agentes.

**Sem desktop.** Pela decisão de 2026-12-18 ([sem desktop e celular](../../changes/decisions.md#sem-desktop-e-celular)), o produto é o servidor com a interface web. O instalador do Windows, o `electron-builder.yml`, o `package-win.yml`, os jobs `electron-smokes` e `windows-cua`, os pacotes de macOS e Linux, o pacote npm, `deploy/podman/` e a skill `windows-release` saíram da árvore (2026-12-14-26, passos 5 e 6); a release leva o pacote `dmzbot-deploy-<versão>.tar.gz`, a assinatura `.sigstore.json` e `SHA256SUMS.txt`.

**Um modo só.** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), o único caminho de instalação é o servidor da empresa. Ficam `deploy/docker-compose.yml`, `install.sh`, `update.sh`, `backup.sh`, `restore.sh`, `deploy/box/`, `deploy/caddy/` e os scripts que o `Dockerfile` usa; a instalação por VM é a da 2026-12-12-09.

Fica fora: a lógica de runtime que consome limites ([Servidor e conversas](../servidor-e-conversas/context.md), [Provedores e ferramentas](../provedores-e-ferramentas/context.md)); a UI de configurações ([Interface](../interface-e-desktop/context.md)); a integração com telefones, apps conectados e computadores remotos ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)).

`docs/` pertence a esta área como infraestrutura de documentação; um documento temático (`docs/composio.md`, `docs/byo-vps.md`) segue a área do tema que descreve.

## Linguagem e invariantes

- **Gate:** o job agregador `CI` em `.github/workflows/ci.yml` exige que os jobs selecionados passem e os demais tenham sido pulados.
- **Escopo de CI:** seleção de jobs pelos arquivos alterados (`scripts/ci-scope.mjs`; `scripts/ci-scope.test.ts` mantém as listas iguais ao repositório; detalhes em [docs/ci.md](../../ci.md)).
- **CI da `main`:** cada merge roda na `main` a lane main inteira no Linux; `scripts/pr-needs-main.mjs` diz se um PR verde precisa juntar a `main` antes do merge e se a `main` está verde ([ADR 0019](../../architecture/decisions/0019-main-verificada-e-juncao-por-sobreposicao.md)).
- **Registro de mudanças:** um arquivo por mudança em `docs/changes/registro/`, lido por `scripts/changes.mjs`; `--check`, chamado por `.harness/check-context.sh`, confere também o roadmap e os ledgers ([ADR 0039](../../architecture/decisions/0039-dev-workflow-1-4-2.md)).
- **Catraca (ratchet):** teste que só deixa um número melhorar: tamanho de arquivo, rotas em `server/index.ts`, imports entre camadas e leituras do store (`scripts/testing/*ratchet*`).
- **Release:** rascunho de pré-lançamento `v<versão>` montado por disparo manual a partir de um commit, com o CI do Linux verde, a imagem do servidor testada, o pacote de provisionamento assinado e as notas de `docs/releases/<versão>.md`; quem publica é uma pessoa, no GitHub ([ADR 0009](../../architecture/decisions/0009-release-manual-em-rascunho.md), `.github/workflows/release.yml`, `scripts/release-ci.mjs`, [guia](../../releasing.md)).
- **Publicação da imagem:** `docker.yml` publica `ghcr.io/xxxphenomxxx/dmzbot` (`linux/amd64`, tags `v<versão>` e `sha-<commit>`) só quando a release é publicada e só com o repositório privado; o push na `main` não publica.
- **Canal stable:** `stable.json` na branch `channels`, promovido manualmente (`.github/workflows/promote-stable.yml`, `scripts/stable-channel.mjs`).
- **Identidade de build:** o comando `dmzbot` (dentro da imagem; `pnpm dmz` a partir do código-fonte), as imagens `ghcr.io/xxxphenomxxx/dmzbot`, os rótulos `com.dmzbot.*` do `deploy/update.sh` e o perfil AppArmor do sandbox dos bots (`deploy/box/`). Não há alias para os nomes do projeto de origem.
- **Servidor empacotado:** bundle iniciado fora do repositório, sem `node_modules` (`scripts/bundle-server.mjs`, `scripts/smoke-packaged-server.mjs`).
- **Edição única:** não há licença, chave nem camada Enterprise. Teto de gasto mensal (`budgets`), preços de venda (`billing`), marca de `brand.json` e Configurações → Instalações ficam disponíveis em todo servidor, cada um pela própria configuração. Com `DMZ_ADMIN_URL`, `DMZ_ADMIN_WORKSPACE` ou `DMZ_ADMIN_MEMBERSHIP` definidos, o servidor recusa a inicialização: não há login de workspace hospedado (mudança 2026-12-10-07).
- **Teto de uso (usage cap):** limite diário ou mensal em dólares ou tokens, por servidor e por bot (`server/usage-caps.ts`).
- **Reset de limite:** volta do limite de plano de um provedor (`server/limit-resets.ts`).

Invariantes:

- Chaves e segredos são só de escrita e nunca saem em log, evento, commit ou argumento de processo ([CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Secrets).
- Arquivos acima de 1.000 linhas só encolhem, com teto de 2.000 para os novos (`scripts/testing/file-size-ratchet.test.ts`).
- Rotas novas não entram em `server/index.ts` (`scripts/testing/index-route-ratchet.test.ts`).
- Os fakes de `server/testing/` não têm dependências (`server/testing/fakes-self-contained.test.ts`).

## Dados e segurança

Possuídos:

- Artefatos de release: o pacote de provisionamento `dmzbot-deploy-<versão>.tar.gz`, a assinatura `.sigstore.json` e `SHA256SUMS.txt`, sem feed de atualização, e as notas de cada versão em `docs/releases/`.
- Avisos e notas de release em `announcements/`, servidos por `server/announcements/`. O build não tem fonte para eles (`ANNOUNCEMENTS_SOURCE = null` em `shared/announcements-source.ts`): o servidor não baixa os anúncios, as notas de versão nem o switch dos prompts de upgrade, e não mostra nenhum deles, nem as cópias empacotadas.
- Ledger de uso, tetos e resets (`server/usage-ledger.ts`, `server/usage-caps-config.ts`, `server/limit-resets.ts`) e traços em `server/usage-trace/`.
- Relatórios de diagnóstico, backups e histórico de desempenho (`server/doctor/`, `server/perf/`, `server/cache-sweep/`).

Lê: o diretório de dados `~/.dmzbot` e `config.json`, possuídos por [Servidor e conversas](../servidor-e-conversas/context.md).

## Contratos e relações

- **Scripts do gate** (`package.json`): `lint`, `typecheck`, `test`, `build`, `i18n:check`, além de `check:layers` e `check:contrast`.
- **Jobs de CI** (`.github/workflows/ci.yml`): `static`, `build`, `vitest` em shards, `behavior-evals`, `packaged-server`, `bot-box`, `ui-smoke`, `browser-identity`, `browser-driver`, `cloudflared-linux-arm64` e `gate`. Não há mais jobs de relay, control plane, deploy de worker nem de desktop.
- **Workflows de release:** `prepare-release.yml`, `release.yml`, `promote-stable.yml`, `docker.yml`, `server-installer.yml` e `server-update-e2e.yml`, em `.github/workflows/`.
- **Atualização:** a origem é `UPDATE_SOURCE` em `shared/update-source.ts`, hoje `{ kind: "none" }`: `server/update-check.ts` (exposto por `server/routes/update-check.ts`) responde `manual: true` sem rede. Instalações de VPS usam `deploy/update.sh`, que só toma o repositório da própria imagem instalada e só consulta um canal nomeado em `DMZ_STABLE_URL` ou `DMZ_NEWEST_URL`.
- **Rotas HTTP desta área** (`server/routes/`): `usage.ts`, `usage-caps.ts`, `limit-resets.ts`, `update-check.ts`, `perf-diagnostics.ts`.
- **Hook pre-push:** `scripts/git-hooks/pre-push` chama `scripts/pre-push-check.mjs`; `pnpm install` o instala pelo script `prepare` (`scripts/install-git-hooks.mjs`, que configura `core.hooksPath`).
- **Eventos de runtime:** não produz eventos. Consome pelo barramento em `server/perf/perf-host.ts` (desempenho) e em `server/usage-trace/recorder.ts` (traços de turno), este alimentado por uma inscrição em `server/index.ts`; o resto se expõe por rotas HTTP.

## Operação e implementação

No servidor: `server/doctor/`, `server/perf/`, `server/sentinel/` (varredura de custo, repetições e erros de ferramenta), `server/cache-sweep/`, `server/usage-trace/`, `server/announcements/`, `server/headless/` (CLI cliente usada na verificação), e os prefixos `server/limit-*`, `server/usage-*`, `server/fleet-*`, `server/server-*` (lançador, atualização e textos do servidor), `server/self-*` (autodiagnóstico e ajuda), `server/workspace-*` (hoje só o aviso do workspace) e `server/cli-*` (CLI e setup do produto; as sondas de CLI dos engines são de [Provedores e ferramentas](../provedores-e-ferramentas/context.md)). A frota (`server/fleet-*`) e o backup do workspace já saíram, e o CLI perdeu os comandos `pair`, `devices`, `access`, `service`, `fleet` e `login` (2026-12-14-26).

Pontos de entrada: `scripts/ci-scope.mjs`, `scripts/release-ci.mjs`, `scripts/bundle-server.mjs`, `scripts/doctor.mjs`, `deploy/install.sh`, `deploy/update.sh`, `server/update-check.ts`.

Outras pastas desta área: `evals/` (avaliações offline de comportamento), `third_party/` (componentes vendorizados ligados ao `NOTICE`), `apps/` (site de documentação, com `apps/docs/AGENTS.md` próprio), `.oss-scanner/`, `.harness/` e `.superpowers/` (processo dos agentes), `.claude/` (skills de release e verificação).

Testes: `scripts/*.test.*`, as catracas em `scripts/testing/`, `server/usage-caps.e2e.test.ts`, `server/doctor/doctor.e2e.test.ts`, `evals/evals.test.ts`.

Dívida e riscos conhecidos do fork:

- **Sem canal de atualização próprio.** O servidor está no modo manual (origem `none`). O `deploy/install.sh` pede `--version` e `--ghcr-token-file` e só usa imagens de release com assinatura conferida. A imagem própria só existe depois da primeira release publicada; o canal `stable` e `promote-stable.yml` (que ainda espera `linux/arm64`) ficam para a mudança 2026-12-12-06.
- **Referências ao upstream travadas:** `scripts/testing/upstream-ref-ratchet.test.ts` conta o dono do repositório de origem, lido do `NOTICE`, por arquivo em código de runtime; nenhuma ocorrência é permitida (`scripts/tighten-ratchets.mjs`).
- **Workflows dependem de infraestrutura do upstream:** a Boat exige segredos que o fork não tem; o espelho de releases legado saiu na mudança 2026-12-13-02. Os workflows de pacote avulsos de desktop, Linux e npm saíram (2026-12-14-26). Não há mais workflows nem deploy de relay, connector, workers da Cloudflare ou imagem do Cloud home (mudança 2026-12-09-10); o estágio `cloud-home` do `Dockerfile` fica como código morto, sem mudança planejada, e `deploy/fly/` já não existe. O registro do canal stable não tem mais o campo `cloudHomeImage`. Os perfis seccomp e AppArmor do sandbox moraram em `connector/profiles` e agora ficam em `deploy/box/profiles/`.
- **O hook pre-push não está ativo nesta máquina:** as dependências foram instaladas com `--ignore-scripts`, então `core.hooksPath` não foi configurado.
- **Marca:** o produto é DmzBot, da MegaDmz. O projeto de origem só é citado na [atribuição](../../../third_party/openmausbot/NOTICE), no `LICENSE` e nos registros do processo (mudança 2026-12-10-08).
- **Licença:** o DmzBot é proprietário da MegaDmz ([`LICENSE`](../../../LICENSE)). O código herdado do projeto de origem segue sob Apache 2.0, e o texto da licença e o `NOTICE` dele ficam em `third_party/openmausbot/` e acompanham a imagem do servidor.

## Trabalho vigente e índices

Mudança 2026-12-12-19: as camadas WebP e as prévias dos avatares vão no servidor web e funcionam sem internet. As matrizes de `artwork/` e a página de desenvolvimento ficam fora, e `scripts/testing/ipe-assets.test.ts` confere isso. O passo a passo está no [guia](../interface-e-desktop/guia-avatares.md). Ver [ADR 0007](../../architecture/decisions/0007-ipe-motion.md) e [plano](../interface-e-desktop/plans/2026-12-12-estacao-ipe.md).

Mudança 2026-12-14-26, retirar o modo local (remoção, em andamento): [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md). A [ADR 0009](../../architecture/decisions/0009-release-manual-em-rascunho.md) foi emendada por ela (sem instalador do Windows; o rascunho leva o pacote de provisionamento assinado). O `deploy/` e o empacotamento do desktop já foram limpos (passos 5 e 6).

Mudança 2026-12-12-09, instalação por empresa no modo servidor (em andamento, em duas trilhas): [spec](specs/2026-12-14-instalacao-por-empresa.md) e [plano](plans/2026-12-14-instalacao-por-empresa.md). Não há aplicativo de desktop nem de celular ([decisão](../../changes/decisions.md#sem-desktop-e-celular)): o descritor público não leva `shellApi` e o smoke do `docker.yml` confere o servidor por `{"ok":true}` e por 401 ou 403 em `/api/bots` sem sessão. Ela entrega:
- a imagem própria do Caddy em `deploy/caddy/` (Coraza com o CRS e caddy-ratelimit, por `go.mod` e `go.sum` versionados) e o `Caddyfile` único, montado de `deploy/caddy/Caddyfile.template` e de `/opt/dmzbot/install.env` (limites por endereço, lista de endereços). O log do Caddy sai sem os cabeçalhos da requisição e sem o segredo do endereço ou da query (não alcança a mensagem escrita pelo WAF), e o log dos dois contêineres tem rotação (5 arquivos de 10 MB) (mudança 2026-12-27-22); o servidor que fica de pé como `unhealthy` é reiniciado pelo host, não por um contêiner: `deploy/health.sh`, rodado a cada minuto pelo `dmzbot-health.timer` que o instalador cria, poupa o servidor parado, o que subiu há menos de 5 minutos e o que uma atualização está trocando (2026-12-27-72);
- o `install.sh` só no modo servidor, com `--domain`, `--acme-email`, `--age-recipient`, `--owner-email`, `--allowed-ips`, `--smtp-url-file` com `--smtp-from` (a URL só no `.env`) e `--backup-copy-command-file`; o primeiro dono por `dmzbot owner create`, com o link só num terminal; a pasta de dados num sistema de arquivos próprio (`DATA_QUOTA_GB` ou `DATA_DISK`);
- o backup cifrado do host (`deploy/backup.sh`: `sqlite3 .backup` de cada banco SQLite, `dmzbot data snapshot` de cada `data.duckdb` dos bots, `age`, 7 diárias e 4 semanais em `/var/backups/dmzbot`, a guarda de espaço e a cópia por script do root), ligado pelo `install.sh` ao `dmzbot-backup.timer`; cada execução grava como terminou em `/var/lib/dmzbot-backup/status/last` (e o `OnFailure=` do serviço registra a execução cortada), pasta que o servidor lê montada só para leitura (`server/server-backup-alert.ts`) e, numa falha, avisa uma vez, pelo sino, com o rótulo "Backup" (tipo `backup`, 2026-12-27-73; não há linha na caixa de entrada), quem tem `bots.manage`. O DuckDB tranca contra outros processos o banco que o servidor tem aberto, então é o próprio servidor que faz a cópia (`server/data/snapshot.ts`): o comando pede por um socket ao lado do socket do Caddy (`/run/dmzbot/data-snapshot.sock`, só do usuário do servidor, fora da caixa dos bots), o servidor fecha o banco, o que grava o WAL no arquivo, copia e devolve; o que chega nesse instante espera (2026-12-27-08);
- o restore que revoga as sessões (`deploy/restore.sh`, com `dmzbot identity sessions revoke --all`) e, havendo canais, encerra a sessão dos pareados por código (`dmzbot messengers sign-out --all`), que só diz que restaurou depois de o servidor responder à sonda de saúde (prazo de 120 s; mudança 2026-12-27-22);
- o registro do acesso do operador: `auditd` com a chave `dmzbot-docker` e o journal persistente por 180 dias;
- a publicação das duas imagens e do pacote de provisionamento assinados com cosign, e a conferência da assinatura por digest no `install.sh` e no `update.sh` (`deploy/lib/verify.sh`);
- o guia do operador ([`apps/docs/.../self-hosting/deploy-vps.mdx`](../../../apps/docs/content/docs/self-hosting/deploy-vps.mdx), com cópia em `docs/deploy-vps.md`) e o [roteiro da VM](../../verification/company-install.md), com a lista do que só a VM real prova.

ADRs vigentes: [ADR 0001](../../architecture/decisions/0001-adocao-do-framework.md), adoção do framework de desenvolvimento, na versão 1.5.0 pela [ADR 0039](../../architecture/decisions/0039-dev-workflow-1-4-2.md); [ADR 0009](../../architecture/decisions/0009-release-manual-em-rascunho.md), release por disparo manual, em rascunho, e imagem só com o repositório privado (mudança 2026-12-13-02, [spec](specs/2026-12-13-primeira-release.md), [plano](plans/2026-12-13-primeira-release.md)). Mudança entregue: 2026-12-09-04, desvincular as atualizações do projeto de origem (commit `f4ce0fe`, [spec](specs/2026-12-09-desvincular-atualizacoes.md), [plano](plans/2026-12-09-desvincular-atualizacoes.md), [relatório](../../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/report.md)). Mudança 2026-12-10-07, retirar a camada Enterprise do projeto de origem (commits `3d82abf9ea` e `727034f71c`, [spec](specs/2026-12-10-retirar-enterprise.md), [plano](plans/2026-12-10-retirar-enterprise.md), [relatório](../../../.superpowers/sdd/2026-12-10-07-retirar-enterprise/report.md)).

<!-- unidades: .github/ deploy/ scripts/ evals/ third_party/ .oss-scanner/ .harness/ .superpowers/ .claude/ announcements/ docs/ apps/ server/doctor/ server/perf/ server/usage-trace/ server/cache-sweep/ server/announcements/ server/limit-* server/usage-* server/sentinel/ server/headless/ server/server-* server/self-* server/workspace-* server/cli-* -->
