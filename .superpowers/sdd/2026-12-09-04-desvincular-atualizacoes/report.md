# Relatório — 2026-12-09-04, desvincular as atualizações do OpenMausBot

[Spec](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-09-desvincular-atualizacoes.md) · [plano](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-09-desvincular-atualizacoes.md) · [ledger](ledger.md)

## Resultado

- **Origem:** `UPDATE_SOURCE = { kind: "none" }`, em `electron/update-source.mjs` para o desktop e o Linux e em `shared/update-source.ts` para o servidor; um teste exige que as duas sejam iguais.
- **Desktop:** com a origem `none`, o atualizador publica o estado `manual` e não carrega o electron-updater, não agenda verificações e não cria coordenador. `electron-builder.yml` tem `publish: null`. Configurações → Atualizações mostra o texto manual sem botão nem switch automático; o menu do perfil esconde a linha do app.
- **Linux:** o aviso de pacote estrangeiro não oferece o AppImage do upstream; `verify-linux-package.mjs` falha se o pacote trouxer `app-update.yml`.
- **Servidor:** `/api/updates/check` responde `manual: true` sem rede, exceto em instalações desktop e gerenciadas, que continuam como eram. O modo do botão "Atualizar servidor" é `none`. A linha do servidor no menu e em Configurações mostra o texto manual.
- **Deploy:** `install.sh` e `podman/install.sh` param sem `OMB_INSTALL_IMAGE` e `OMB_INSTALL_SOURCE`. `update.sh` toma o repositório da própria imagem instalada e só consulta um canal nomeado em `OMB_STABLE_URL` ou `OMB_NEWEST_URL`; sem versão nem canal, recusa sem mudar nada. `docker-compose.yml` exige `OMB_IMAGE`, `update-npm.sh` exige `OMB_STABLE_URL` para atualizar, o `Dockerfile` local exige `BASE_IMAGE`, e o comando sugerido pelo sandbox deixa de baixar o instalador do upstream.
- **Guarda:** `scripts/testing/upstream-ref-ratchet.test.ts` conta `milind-soni` por arquivo de runtime; só as mudanças 05 a 11 têm ocorrências permitidas, e `scripts/tighten-ratchets.mjs` baixa as contagens.

Commits: `3ba2053`, `45b25a9`, `3af64cf`, `afe3595`, `5f5bab8`, `9c3fe98`, `7f20519`, `f924d4e`, `93d31cc`, `3e577b5` e o commit desta entrega.

## Testes e gate

- **Testes focados:** cada tarefa teve o teste novo visto falhar antes da implementação (ver ledger).
- **Testes de deploy, na cópia Linux** (WSL Ubuntu 24.04, Node 24.19.0, pnpm 10.33.0): os 12 arquivos que tocam `deploy/` passaram, com 485 testes, após a Tarefa 6. Após as correções da revisão, os 7 arquivos de script passaram, com 189 testes.
- **`pnpm lint`:** rc 0. **`pnpm typecheck`:** rc 0. **`pnpm i18n:check`:** “locale catalogs valid (19 languages, 13818 English strings)”.
- **`pnpm build`:** rc 0 com `NODE_OPTIONS=--max-old-space-size=4096`, o mesmo valor do `release.yml`. Sem ele, o `vite build` falhou por falta de memória (heap de 2 GB).
- **`pnpm test` no Windows: não concluído.** A suíte tem 4.299 arquivos e roda com um worker (`OMB_VITEST_WORKERS`, padrão 1). Foi interrompida após 2h10. Até ali, as falhas vistas eram de links simbólicos negados pelo Windows (EPERM) e de npx, em arquivos que a 04 não toca (`codex-turns-4`, `chat-apps`, memória de bots, skills). Sem linha de base no mesmo ambiente, não há como afirmar que todas são anteriores.
- **`pnpm test` na cópia Linux:** rodada completa sobre `2ce8302`, com 4 workers, em 1h52: 4.164 arquivos passaram e 16 falharam (46 testes de 55.113). Quatro falhas vinham da 04 e foram corrigidas (`6aa1f2d`, `93c15bd`, `974cba6`). Nove já falhavam no commit anterior à 04 (`ecbd550`), nas mesmas linhas: `hosted-access`, `hosted-models-api`, `deepseek-usage`, `duration-sequencer`, `EnginesSettings.gemini`, `SettingsModal.keys`, `worker-port`, `audio-length` e `verification-docs` (este procura `enterprise/server/workspace-access.ts`, que o fork não tem). Três passam rodando sozinhas, com e sem a 04: `local-computer-proxy`, `no-terminal` e `admin-activity`.
- **Rodada final enxuta em `5288ca5`** (decisão de 2026-12-10): 45 arquivos de teste, com 468 testes aprovados; falharam só os 9 arquivos anteriores à 04. `i18n:check` válido, `broker:test` com 9 arquivos aprovados, `test:electron` com 2.968 aprovados e 0 falhas, `test:packaged-server` aprovado.
- **Agregador `CI`:** não roda localmente.

## Conferência

- **Fixture isolada:** `GET /api/updates/check?fresh=1` respondeu `{"current":"0.1.200","install":"git","available":false,"manual":true}`. O log da fixture não cita `api.github.com` nem `raw.githubusercontent.com`; o log tem 8 linhas e não registra requisições de saída, então a prova de que não há rede é o teste unitário que confirma que o `fetch` não é chamado.
- **Tela:** Configurações → seção do servidor, via Vite contra a fixture, em Midnight e Daylight, a 800 px e a 375 px. A linha mostra “MausBot 0.1.200” e “As atualizações deste servidor são manuais: instale cada versão nova por conta própria.”, sem botão, sem comando e sem “versão mais recente”.
- **Não conferido na tela:** o estado manual do desktop (Configurações → Atualizações do app e menu do perfil), que só aparece num app empacotado.
- **Pacote:** `electron-builder --win --dir --publish never` parou no `afterPack` do projeto, que exige o binário do cloudflared, trazido pelo `package:prepare` com download externo. Pelo código do `app-builder-lib` 26.15.3 (`PublishManager.getPublishConfigs`), `publish: null` no topo da configuração devolve `null` e nenhum `app-update.yml` é gravado em alvo algum; nenhum bloco por plataforma redefine `publish`. O alvo `dir` não grava `app-update.yml` nem antes da mudança, porque só NSIS e AppX são alvos adequados.
- **Revisão do diff:** um subagente Sonnet, só leitura, achou três defeitos e um risco relevante, todos corrigidos com teste em `3e577b5`. Os defeitos eram `update-npm.sh` exigindo o canal até para `--help` e `--rollback`, `serverUpdateView` sem o estado manual, e `update.sh` derivando o repositório de um nome local depois de um rollback. O risco era desktop e gerenciado aparecendo como manual.

## Desvios

- **Tarefa 6 revista:** os scripts de deploy só foram travados; os fluxos de canal, release e registro do ghcr.io do upstream continuam no código, sem caminho até eles. Decisão do usuário em 2026-12-10, “Travar agora (B)”, registrada em `docs/changes/decisions.md`. Para isso, saíram os testes desses fluxos: release mais novo, token do GitHub, limite do GitHub, canal stable, sandbox pelo registro e fonte pela tag com recurso à `main`.
- **`update.sh`:** `REPO` vem do `OMB_IMAGE` do `.env` ou, sem ele ou com um nome local, da imagem do container que está rodando (`RepoDigests`, depois `RepoTags`). O fake de Docker ganhou `RepoTags`.
- **`Dockerfile` local:** sem checagem explícita, porque o Dockerfile não suporta `${VAR:?}`; o `FROM` vazio já para o build.
- **Comando de `bot-sandbox`:** o domínio de teste ficou `maus.example.com`, o do teste existente.
- **Pacote e tela do desktop:** não conferidos, pelos motivos acima.
- **`pnpm test`:** fechado na cópia Linux, sem segunda rodada completa, por decisão do usuário (“Sim, sem rodar tudo” e “Sim, rodada enxuta”).
- **Correções vindas da suíte completa na cópia Linux:**
  - `scripts/ci-scope.mjs` passou a pôr a catraca do upstream nos testes de idioma da CI, porque ela lê os catálogos de outros idiomas (`6aa1f2d`).
  - O texto de `sidebar.update.manual` mudou para “There are no automatic updates here: install each new version yourself.” / “Aqui não há atualização automática: instale cada versão nova por conta própria.”. O texto do plano dizia “server”, palavra que `everyday-words.test.ts` recusa nas telas do dia a dia.
  - `settings.updates.manual` ganhou tradução nos outros 17 idiomas, porque `settings-words.test.ts` exige toda chave da janela de Configurações em cada catálogo. O plano previa só en e pt-br.
  - O servidor importava `electron/update-source.mjs`, e a catraca de camadas (`server->electron`) passou de 53 para 54. Por decisão do usuário (“Sim, mover”), o servidor lê `shared/update-source.ts`, e `shared/update-source.test.ts` exige que as duas origens sejam iguais.

## Pendências

- Push, que exige pedido explícito, para a 04 passar a `entregue`.
- As 9 falhas anteriores à 04 ficam na mudança 2026-12-10-02.
- Conferir o estado manual do desktop num app empacotado (`pnpm package:win`, que baixa binários externos).
- **Riscos conhecidos, fora do escopo:**
  - `server/self-doctor.ts` diz “não foi possível verificar” para um servidor manual.
  - `electron/update-all-run.mjs` trata o servidor manual como atualizado.
  - Uma instalação com `deploy/docker-compose.yml` e sem `OMB_IMAGE` no `.env` deixa de subir; não há instalação do DmzBot em uso (Q14).
  - Uma instalação já rodando a imagem do upstream continua puxando desse repositório com `--version`, por ser o repositório dela.
- Limpeza, com aprovação: a cópia `~/dmzbot-verify` no WSL, o Node 24 em `~/.local/node/node-v24`, e as pastas temporárias das fixtures em `%TEMP%` (`openmausbot-verify-data-*`).
- Teste do usuário no ambiente funcional para marcar a 04 como `verificada`.
