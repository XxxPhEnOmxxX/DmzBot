# Ledger — 2026-12-09-10, retirar as conexões com os serviços do OpenMausBot

Plano: [2026-12-10-retirar-servicos-openmausbot.md](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-10-retirar-servicos-openmausbot.md). Spec: [2026-12-10-retirar-servicos-openmausbot.md](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-10-retirar-servicos-openmausbot.md). Grilling: [grilling.md](grilling.md). Execução inline, sem subagentes. Retiradas puras sem teste novo, pela decisão “Retiradas sem teste novo na mudança 10”.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, spec e plano | `1e0f4b88` | — (documentação) |
| 1. O boot recusa o modo Cloud | `e38afff9` | `server/cloud-home-refused.test.ts`, novo: servidor e supervisor com `OMB_CLOUD_ROLE` ou `OMB_CLOUD_ADMIN_URL` (4 falhas) |
| 2. Apps conectados só com a chave própria | `2c582bcb` · `b0ebf31a` | `server/composio.test.ts`: com o serviço no ambiente e sem chave, o modo era `managed` (1 falha) |
| 3. Login por e-mail só com SMTP próprio | `b3571d3d` | `server/account-signin.test.ts`: sem `OMB_SIGNIN_SMTP_URL`, `enabled()` era verdadeiro (1 falha) |
| 4. Pareamento sem relay | `5b87615c` | `companion/test/e2e/credentials.test.ts` (descritor com relay), `shared/pairing-link.test.ts` (QR) e `electron/companion-e2e.test.mjs` (chave sem conta): 3 falhas |
| 5. Sem contas, túnel nem push | neste commit | — (retirada pura) |

## Desvios e decisões

- **Eventos de apps.** Só funcionavam pelo serviço retirado; ficam indisponíveis, com o gerenciador mantido. O usuário escolheu a opção 1 (“Sim, opção 1”), e a retomada com chave própria foi registrada como 2026-12-11-01, `aberta`. O cliente HTTP passou para `server/testing/app-event-client.ts`, só para os testes do gerenciador.
- **Corte da Tarefa 2.** Saíram o registro da instalação, a entrega do token pelo desktop, o endereço padrão, o compartilhamento entre instalações e o caminho do usuário comum. `server/cloud-connected-apps.ts` era todo do serviço e saiu inteiro. O parâmetro `as` (instalação de um membro do Team Cloud) continua em `server/composio.ts` e nos hosts de time, sem quem o produza: código morto para a 2026-12-09-11.
- **Nomes que ficam.** `OMB_COMPOSIO_BROKER*` continua só nas listas que ocultam segredos (`credential-env`, `bot-box`, diagnóstico), e o conector do Grok passou a ter como padrão nenhum serviço.
- **Testes da Tarefa 2.** Saíram `server/app-events.e2e.test.ts`, `app-event-account-limit.e2e.test.ts`, `app-events.ui.e2e.test.ts` e `grok-handoff.e2e.test.ts` (recursos que ficaram indisponíveis), os testes dos módulos apagados e os casos que só cobriam o serviço gerenciado; os de cache de catálogo, inventário e slugs passaram a usar um Composio falso com chave própria (`server/testing/fake-catalog-service.ts`). Os testes de permissões por ferramenta, `/setup`, cartão de conexão e ronda proativa passaram a usar chave própria contra um Composio falso; `scripts/control-omb.ts` agora só deixa a chave chegar à fixture junto de um Composio em loopback.
- **Verificação da Tarefa 2.** Na cópia Linux, 231 arquivos afetados: 6.266 testes aprovados e 44 falhas, todas vindas da própria retirada; corrigidas, os arquivos que falharam passaram em nova rodada. A rodada dos 231 não foi repetida inteira; o gate completo ainda está por rodar.
- **Ordem.** A Tarefa 3 veio antes da 2, que ficou parada à espera de uma decisão sobre os eventos de apps.
- **Testes de login.** `server/email-signin.test.ts` e `server/people-invite.test.ts` passaram do control plane falso para uma caixa de correio local (`server/testing/mailbox.ts`, novo), que adianta o relógio do servidor para pular a espera entre dois códigos.
- **Conector do Grok Bot.** O link da importação “mudar do Grok” (`server/grok-link.ts`) é servido pelo broker da Composio hospedado pelo OpenMausBot. Sem o broker, o conector fica indisponível, sem substituto; o plano e o grilling não citavam essa perda. O usuário foi avisado e respondeu “pode seguir o plano e registrar no ledger”.
- **Hook do git.** `pnpm install` gravou `core.hooksPath` na configuração do repositório; foi retirado, porque o contrato pede o hook desativado.

## Restos para as próximas tarefas

- A interface ainda tem os ramos do modo `managed` e do estado `service-unavailable` (`src/components/AppTile.tsx`, `src/lib/app-catalog-cache.ts`, `src/components/keys/key-catalog.ts`, analytics e previews); o servidor não os envia mais.
- `docs/composio.md` ainda descreve o serviço gerenciado e os eventos de apps (Tarefa 8); `cloudflare/composio-broker/` sai na Tarefa 7.
- O teste da Tarefa 2 sobre o build empacotado cobre o servidor; o registro no desktop saiu sem teste próprio, e `pnpm test:electron` ainda não rodou depois dela.

## Tarefa 1: testes que saíram

Com o boot recusando o modo Cloud, saíram os testes que sobem um Cloud home ou um Team Cloud, apagados com autorização do usuário (“Sim, pode apagar”). O código que eles cobriam continua até a 2026-12-09-11; para recuperar os testes, usar o commit base `d905b529`.

- Parcialmente: `server/live-call.e2e.test.ts`, `server/live-azure-access.e2e.test.ts`, `server/parallel-threads.e2e.test.ts` e `scripts/testing/automations-journey.ui.e2e.test.ts` perderam só os casos de Cloud.
- `server/no-terminal.e2e.test.ts` e `server/opencode-provider-keys.e2e.test.ts` cobriam também comportamento fora do Cloud, mas só sobre um Cloud home; saíram inteiros.
- As receitas de `docs/verification/` perderam as citações desses arquivos; parte delas ainda descreve o Cloud (código morto até a 11).
- Apagados:

  - `scripts/testing/cloud-sleep-wake.e2e.test.ts`
  - `scripts/testing/department-access-ui.e2e.test.ts`
  - `scripts/testing/department-reach-ui.e2e.test.ts`
  - `scripts/testing/one-workspace-ui.e2e.test.ts`
  - `scripts/testing/rail-profile-ui.e2e.test.ts`
  - `scripts/testing/team-conversation-share-ui.e2e.test.ts`
  - `scripts/testing/team-own-chat.e2e.test.ts`
  - `scripts/testing/team-private-default-ui.e2e.test.ts`
  - `scripts/testing/team-reach-ui.e2e.test.ts`
  - `scripts/testing/team-side-switch-ui.e2e.test.ts`
  - `scripts/testing/work-status-ui.e2e.test.ts`
  - `server/app-events-cloud.e2e.test.ts`
  - `server/body-thread-guards.e2e.test.ts`
  - `server/bot-api-team.e2e.test.ts`
  - `server/bot-link-mesh.e2e.test.ts`
  - `server/check-work-team.e2e.test.ts`
  - `server/client-notifications.e2e.test.ts`
  - `server/cloud-connected-apps.e2e.test.ts`
  - `server/cloud-connections.e2e.test.ts`
  - `server/cloud-credit.e2e.test.ts`
  - `server/cloud-guest-shell.e2e.test.ts`
  - `server/cloud-home-server.test.ts`
  - `server/cloud-legacy-origin.e2e.test.ts`
  - `server/cloud-lending-browser.e2e.test.ts`
  - `server/cloud-lending-chrome.e2e.test.ts`
  - `server/cloud-lending-memory.e2e.test.ts`
  - `server/cloud-lending.e2e.test.ts`
  - `server/cloud-lent-mcp.e2e.test.ts`
  - `server/cloud-lent-screen.e2e.test.ts`
  - `server/cloud-onepassword.e2e.test.ts`
  - `server/cloud-personal-slack.e2e.test.ts`
  - `server/cloud-personal.e2e.test.ts`
  - `server/cloud-routine-level.e2e.test.ts`
  - `server/cloud-send-all-bots.e2e.test.ts`
  - `server/cloud-send-kinds.e2e.test.ts`
  - `server/cloud-send-move.e2e.test.ts`
  - `server/cloud-send-rooms.e2e.test.ts`
  - `server/cloud-send-routine-merge.e2e.test.ts`
  - `server/cloud-send-store.e2e.test.ts`
  - `server/cloud-send.e2e.test.ts`
  - `server/cloud-sharing.e2e.test.ts`
  - `server/cloud-sign-in.e2e.test.ts`
  - `server/cloud-sync.e2e.test.ts`
  - `server/cloud-team-admin.e2e.test.ts`
  - `server/cloud-team-asker-owns.e2e.test.ts`
  - `server/cloud-team-away.e2e.test.ts`
  - `server/cloud-team-bitwarden.e2e.test.ts`
  - `server/cloud-team-board-dispatch.e2e.test.ts`
  - `server/cloud-team-board.e2e.test.ts`
  - `server/cloud-team-bot-access.e2e.test.ts`
  - `server/cloud-team-box-audience.e2e.test.ts`
  - `server/cloud-team-browser.e2e.test.ts`
  - `server/cloud-team-check-backs.e2e.test.ts`
  - `server/cloud-team-connections.e2e.test.ts`
  - `server/cloud-team-conversation-share.e2e.test.ts`
  - `server/cloud-team-engine-homes.e2e.test.ts`
  - `server/cloud-team-files.e2e.test.ts`
  - `server/cloud-team-first-look.e2e.test.ts`
  - `server/cloud-team-gateway-mcp.e2e.test.ts`
  - `server/cloud-team-inbox-reasons.e2e.test.ts`
  - `server/cloud-team-inbox.e2e.test.ts`
  - `server/cloud-team-included-hosting.e2e.test.ts`
  - `server/cloud-team-mausbot-own-chat.e2e.test.ts`
  - `server/cloud-team-mausbot-reach.e2e.test.ts`
  - `server/cloud-team-member-secrets.e2e.test.ts`
  - `server/cloud-team-network-connector.e2e.test.ts`
  - `server/cloud-team-new-chat-private.e2e.test.ts`
  - `server/cloud-team-one-answer.e2e.test.ts`
  - `server/cloud-team-onepassword.e2e.test.ts`
  - `server/cloud-team-open-reach.e2e.test.ts`
  - `server/cloud-team-own-key-apps.e2e.test.ts`
  - `server/cloud-team-owners.e2e.test.ts`
  - `server/cloud-team-people.e2e.test.ts`
  - `server/cloud-team-per-person.e2e.test.ts`
  - `server/cloud-team-phone-push.e2e.test.ts`
  - `server/cloud-team-phones.e2e.test.ts`
  - `server/cloud-team-pictures.e2e.test.ts`
  - `server/cloud-team-preference.e2e.test.ts`
  - `server/cloud-team-presence.e2e.test.ts`
  - `server/cloud-team-privacy-holes.e2e.test.ts`
  - `server/cloud-team-private-default.e2e.test.ts`
  - `server/cloud-team-private.e2e.test.ts`
  - `server/cloud-team-profile.e2e.test.ts`
  - `server/cloud-team-published-apps.e2e.test.ts`
  - `server/cloud-team-requests.e2e.test.ts`
  - `server/cloud-team-routines.e2e.test.ts`
  - `server/cloud-team-rules-running-turn.e2e.test.ts`
  - `server/cloud-team-rules.e2e.test.ts`
  - `server/cloud-team-setup-request.e2e.test.ts`
  - `server/cloud-team-skills-all-bots.e2e.test.ts`
  - `server/cloud-team-slack.e2e.test.ts`
  - `server/cloud-team-sleep.e2e.test.ts`
  - `server/cloud-team-templates.e2e.test.ts`
  - `server/cloud-team-tiers.e2e.test.ts`
  - `server/cloud-team.e2e.test.ts`
  - `server/connector-stayed.e2e.test.ts`
  - `server/first-hour.e2e.test.ts`
  - `server/lent-folders.e2e.test.ts`
  - `server/move-back.e2e.test.ts`
  - `server/move-chosen-bots.e2e.test.ts`
  - `server/no-terminal.e2e.test.ts`
  - `server/one-home-keep.e2e.test.ts`
  - `server/one-home-outdated.e2e.test.ts`
  - `server/one-home-retry.e2e.test.ts`
  - `server/one-home-session.e2e.test.ts`
  - `server/one-home-trial-key.e2e.test.ts`
  - `server/one-home-two-desks.e2e.test.ts`
  - `server/one-home.e2e.test.ts`
  - `server/opencode-provider-keys.e2e.test.ts`
  - `server/outside-lineage.e2e.test.ts`
  - `server/outside-work-threads.e2e.test.ts`
  - `server/place-inbox.e2e.test.ts`
  - `server/places/place-proxy.e2e.test.ts`
  - `server/question-cards.e2e.test.ts`
  - `server/question-routing.e2e.test.ts`
  - `server/recall-memory-layers.e2e.test.ts`
  - `server/room-thread-close.e2e.test.ts`
  - `server/room-thread-summaries.e2e.test.ts`
  - `server/same-name-mentions.e2e.test.ts`
  - `server/secret-requests.e2e.test.ts`
  - `server/skill-batch-restart.e2e.test.ts`
  - `server/starter-bots.e2e.test.ts`
  - `server/team-mausbot-followup.e2e.test.ts`
  - `server/team-move.e2e.test.ts`
  - `server/team-no-ai.e2e.test.ts`
  - `server/team-phone-data.e2e.test.ts`
  - `server/team-protocol.e2e.test.ts`
  - `server/team-refused-handoff.e2e.test.ts`
  - `server/team-small-fixes.e2e.test.ts`
  - `server/team-welcome.e2e.test.ts`
  - `server/thread-pages-team.e2e.test.ts`
  - `server/use-my-mac.e2e.test.ts`
  - `server/wait-follow-up-lineage.e2e.test.ts`
  - `server/workspace-banner.e2e.test.ts`
  - `scripts/testing/cloud-send-fixture.ts`
  - `scripts/testing/one-workspace-fixture.ts`
  - `server/testing/cloud-left-behind.ts`
  - `scripts/verify-team-bot-access.ts`
  - `scripts/testing/team-access-preview.tsx`

## Tarefa 4

- **Corte.** Saiu o relay de `companion/`, `packages/phone-protocol/`, `electron/`, servidor, CLI (`--relay`), `deploy/` e interface; `src/lib/relay-server.ts` virou `fetch` comum e manteve o nome. Apagados `src/lib/e2e/` (autorizado: “Apagar a pasta”), o cliente de relay do sidecar e os testes que só cobriam o relay. A especificação `companion/src/e2e/README.md` e os vetores perderam o relay.
- **Ruling:** a chave de conexão passa a ser criada quando o vínculo do telefone roda, sem conta (antes só nascia com o relay) — mantém a conexão cifrada na rede local; se errado, instalações novas ganham cifragem não pedida.
- **Ruling:** o vetor V2 virou handshake direto com credencial de dispositivo; o descritor recusa `h` e `r`.
- **Ruling:** a opção por telefone “de onde conectar” só limitava o relay: sai da tela; o campo salvo e a rota do sidecar ficam inertes.
- **Ruling:** a preferência `remote.relay`, que um bot podia ligar pelas configurações, saiu junto.
- **Textos.** Três frases citavam o relay (aviso do ufw, link só no mesmo Wi-Fi, “ligue o mesmo Wi-Fi”): ajustadas nos idiomas que as tinham, e `phone.reach.wifiLine` entrou em `fa.json`. Os hashes foram atualizados só para essas chaves; `--record-hashes` gravaria também centenas de hashes alheios à mudança.
- **Gerador.** `node --experimental-strip-types scripts/gen-settings-places.ts` falha por importação sem extensão; `shared/settings-places.ts` foi editado à mão e conferido pelo teste.
- **Verificação.** Interface, sidecar, desktop, protocolo, scripts e servidor/CLI tocados (6 arquivos por vez): 19.748 aprovados e 17 falhas. Uma já existia em `056c0c38` (`src/lib/social-posts-template.test.ts`), quatro eram reais e foram corrigidas, as demais liam arquivos apagados ainda no índice da cópia. `SettingsModal.keys.dom.test.ts` falhou uma vez sob carga e passou sozinho. Lint, typecheck e `i18n:check` passam.
- `core.hooksPath` estava gravado de novo no início da sessão e foi retirado.

## Tarefa 5

- **Corte.** Saíram o push do telefone, `account login`/`logout`, `serve --tunnel`, o endereço HTTPS gerenciado, a conta do companion no desktop, `server/phone-link.ts` e as telas correspondentes (login por e-mail no pareamento, linha “HTTPS address”, aviso de telefone com app antigo, comando “Anywhere” do servidor).
- **Pareamento sem conta.** “Pair a device” abre direto o código do Wi-Fi, ou o do Tailscale quando só ele está ligado; a tela de falha oferece tentar de novo e a outra rota. A rota “automatic” (só endereço hospedado) saiu de `src/lib/companion-pairing.ts`.
- **Ruling:** `account status` ficou, por ser o único caminho até o estado do servidor — se errado, sobra um subcomando com nome antigo.
- **Ruling:** uma preferência de CLI salva como `tunnel` agora faz o `serve` pedir `setup` ou `--local`, sem escolher outra rota sozinho.
- **Ruling:** o aviso “atualize o app no telefone” e a linha de telefones antigos em “Update all” só existiam quando o túnel era encerrado: saíram com ele.
- **Restos para a 2026-12-09-11.** Empacotamento do `cloudflared` (electron-builder, `after-pack`, verificação Linux, workflows, `scripts/prepare-cloudflared.mjs`, túnel Cloud do Dockerfile) e o ouvinte privado de origem do sidecar (`/hosted-endpoint`, `OMB_COMPANION_HOSTED_URL`) ficaram, inertes: o plano não os cita.
- `docs/phone-push.md` e os links para ele ficam para a Tarefa 8.
- **Verificação.** Typecheck, lint e `i18n:check` passam. Na cópia Linux, 87 arquivos tocados (6 por vez): 2.155 aprovados e 9 falhas; uma já conhecida (`social-posts-template.test.ts`) e as 8 de `server/index*.test.ts` e `bot-link/link.test.ts` passaram rodando um arquivo por vez (184 de 184). `pnpm test:electron`: 2.962 aprovados, 0 falhas (primeira rodada completa desde a Tarefa 2). A suíte inteira foi interrompida a pedido do usuário, que preferiu os testes tocados; ela fica para o gate final.
- Daqui em diante, por tarefa só os testes tocados; o gate completo uma vez, no final.

## Tarefa 6: feita (commit local)

- **Corte.** `@devs`; consulta do host doctor a `app.openmausbot.com`; serviços incluídos; `mausbot.page` e publicação pública de página; ligação da conta Cloud; telas e pontes de Cloud, Plan & billing, contas, Files e abertura de página no painel. A linha “uso desta semana” foi mantida e passou para a página Account (`UsageSummaryCard`).
- **Também saíram (informar no report).** Pergunta “Get MausBot updates?”; slides de Cloud e Team do What's new; anúncios embutidos de Teams e Cloud; opção Cloud na primeira configuração; popup de limite de bots; entrada de Files no menu (só existia com My Cloud); botão de plano no rodapé do trilho; link “Get a Cloud” em Devices.
- **Desvios a informar.**
  - `packages/phone-protocol/src/app-settings.ts`: saiu o campo `account.productEmails` (contrato do celular).
  - Organization settings e onboarding perderam o botão de entrada no portal padrão; sobra “outro endereço de Admin”. `DEFAULT_ADMIN_ORIGIN` e `DEFAULT_PORTAL_ORIGIN` apagados.
  - `launch-marks`/`launch-probes`: os tipos de host `accounts` e `cloud` saíram (`HostKind` = `updates | other`).
  - 149 chaves de idioma sem uso apagadas dos 19 catálogos e dos hashes (só remoção).
  - A folha “＋” do trilho abre direto o formulário do servidor quando é a única opção.
  - Testes apagados com o que testavam: `FilesView.test.ts`, trechos de Cloud em AppNotices, SidebarProfileMenu, PlacesRail, DevicesPage, ChatMarkdown, WidgetMessage, PublishedPageCard, StorageNotice, BotApiCard, CloudWelcome, WelcomeGate, mentions, default-bot.
  - `shared/settings-places.ts` regenerado do índice.
- **Mortos para a 2026-12-09-11.** `FilesView.tsx`, `lib/cloud-files.ts` (a ponte devolve `undefined`), `components/cloud-buy/` (e chaves `cloudBuy.*`), constantes sem uso em `src/lib/notices.ts` (`CLOUD_INTRO`, `CLOUD_TRIAL_NOTICE`, `CLOUD_NOTICE`, `CLOUD_OFFER_NOTICE`, `UPDATES_CONSENT_NOTICE`), as linhas “sempre ligado / dorme” de `DesktopWorkspaceSwitcher.tsx`, os módulos de Cloud que só rodam com conta conectada. Restam menções a `openmausbot.com` só em previews, fixtures e amostras (`devices-preview.tsx`, `local-apps-preview.tsx`, `electron/fixtures/home-window-world.mjs`, `shared/widget-samples.ts`): vão para a busca final da tarefa 8.
- **Verificação.** `pnpm typecheck` sem erros; `oxlint --deny-warnings` sem achados; `pnpm i18n:check` válido (13.508 textos em inglês). No WSL (cópia em LF): `vitest run src shared packages` teve 107 falhas na primeira rodada; as de teste da tarefa foram corrigidas e reexecutadas, os testes de servidor (`phone-shared-vm`, `shared-process`, `shared-computers`, `shared-user-profile`, `CopilotModelPicker`, `approval-request-contract`) falharam só porque a cópia tinha CRLF no `#!` do `fake-acp-cli.ts`; com a cópia em LF passam (127/128). `social-posts-template` falha por falta de `NOTICE` na cópia, e já falhava antes. `node --test electron/*.node-test.mjs`: 2.696 passam e 2 falham de forma intermitente (`vendor-updater` relançamento do AppImage e `device-link` limite de silêncio); isolados e no commit anterior passam em parte das rodadas, não ligados à mudança. A rodada completa fica para a verificação final.

## Tarefa 7: feita (commit local)

- **Retirado.** `relay/`, `cloudflare/` (control-plane e composio-broker) e `connector/` (menos `profiles/`); `scripts/verify-cloud-account.mjs`; os workflows `relay-image.yml` e `connector-release.yml` (do plano) e também `connector-e2e.yml` e `connector-rust.yml`, que só testavam `connector/` e não constavam do plano; os jobs `control-plane`, `relay` e `deploy-composio-broker` de `ci.yml`; os passos do Cloud home em `docker.yml` (boot, own-server, publicação da imagem e o passo `keys` dos motores); `cloudHomeImage` e a tag `cloud-home:stable` de `promote-stable.yml`, `scripts/stable-channel.mjs` e seu teste (nada lia o campo); `broker:*`, `control-plane:*` e a dependência `wrangler` de `package.json`; `connector/**` de `vite.config.ts`; `/cloudflare/control-plane/` do CODEOWNERS; `COPY cloudflare/...` do `Dockerfile` e do `Containerfile`; entradas de `.gitignore`, `.gitattributes` e `.dockerignore`; as áreas `relay`, `control-plane` e `e2e-vectors` de `scripts/ci-scope.mjs` (`QUEUED_SCOPE` agora não roda nada além do estático); 5 pesos de testes que já não existem em `vitest-shard-weights.json`.
- **Decisão do usuário.** `connector/profiles/` (seccomp e AppArmor do sandbox) era usado por `deploy/install.sh`, `deploy/box`, `deploy/e2e` e dois workflows. Foi movido com `git mv` para `deploy/box/profiles/` e todas as referências foram ajustadas (`install.sh` baixa agora de `deploy/box/profiles/...`; `prepare-host.sh` lê `profiles/` ao lado). Instaladores já publicados que buscam o caminho antigo na branch principal deixam de achar os perfis.
- **Lockfile.** `pnpm install --lockfile-only`: sai o pacote `cloudflare/control-plane`, o `wrangler` e o que só eles traziam; reaparecem só chaves de resolução de pares de versões que já estavam no arquivo, nenhuma versão nova.
- **Não mexido (para a 11 ou a busca da tarefa 8).** O estágio `cloud-home` do `Dockerfile` e `deploy/fly/`; `deploy/install.sh` ainda tem o passo `connect_server` (instalador do conector servido pelo Admin) e `server-installer.test.ts` o cobre; `scripts/prepare-cloudflared.mjs` e o job `cloudflared-linux-arm64` (túnel); `.oss-scanner/threat_model.md` e docs que citam os serviços; `docs/analytics.md` e `docs/verification/*.md` citam arquivos e eventos que saíram (as duas suítes de docs falham até a tarefa 8).
- **Ajuste fora do escopo, de um teste da 5.** `server/config.ts` tinha crescido uma linha de comentário no commit da tarefa 5 e o ratchet de tamanho reprovava; o comentário foi para a linha existente.
- **Verificação.** `pnpm typecheck` e `oxlint --deny-warnings` limpos; `scripts/ci-scope.test.ts`, `ci-workflow.test.ts`, `docker-image.test.ts`, `ci-linux-lanes.test.ts`, `stable-channel.test.ts` e `file-size-ratchet.test.ts` passam; `pnpm install --frozen-lockfile` passa. No WSL, `vitest run scripts`: 969 passam e 5 falham: `analytics-docs` e 2 de `verification-docs` (docs, tarefa 8) e `server-installer` (Caddyfile com CRLF só na cópia do WSL; no commit anterior passa). O `server-locale-plugin.test.ts` procurava uma linha `server.reports.*` apagada na tarefa anterior e passou a usar `server.questions.notAsked`.

### Notas que vieram da tarefa 6 (já tratadas na 7)

`scripts/ci-scope.test.ts` (linha ~170) usa `cloud-buy-preview.html`, apagado, como exemplo; `scripts/verify-cloud-account.mjs` importa módulo removido; `CONTRIBUTING.md:17` cita `room-card-preview.html` (tarefa 8).

## Task 8 — docs, charters e guias sem os serviços do OpenMausBot

- Apagados: `docs/cloud-pro.md`, `team-cloud.md`, `phone-relay-server.md`, `phone-push.md`; receitas `docs/verification/cloud-account.md`, `cloud-send.md`, `included-hosting.md`. Links corrigidos fora de `docs/history` e dos planos/specs.
- `docs/composio.md`: sem as seções de Cloud e de serviço gerido; App events reduzido a uma nota.
- Charters de Integrações e de Distribuição atualizados (código morto até a mudança 11 registrado).
- `docs/analytics.md` (+ espelho em `apps/docs`): sem os eventos e propriedades do Cloud; `analytics-docs.test.ts` ajustado.
- `docs/self-hosting.md`: seção nova "External access without OpenMausBot services"; sem `--tunnel`/`--relay`. `docs/deploy-vps.md`: Path A virou proxy/túnel próprio com `--public-url`.
- `deploy/install.sh`: fluxo "conectar este servidor por código" removido; hosts de exemplo trocados por `example.*`.
- Testes: `scripts` 744 pass; 3 falhas em `prepare-duckdb.test.mjs` (links simbólicos no Windows, ambiente). typecheck, oxlint, i18n:check limpos.
- Deixado e a reportar: login por e-mail ainda usa `accounts.openmausbot.com` (seção em self-hosting.md mantida); links `docs.openmausbot.com`/`www.openmausbot.com`; `apps/docs` (connected-servers, server-plan, computers) ainda cita connector/Cloud; comentários em `server/cloud-*` citam docs apagados (mudança 11); `install.sh` uninstall ainda checa `mausbot-connector`.

## Verificação final — correções do gate completo (WSL, 4.023 arquivos)

Primeira rodada: 21 arquivos com falha (52 testes). Reclassificação contra a base `1b977a30e5`:
- Anteriores à mudança (falham também na base): `evals/evals`, `evals/golden`, `run-skill-bench`, `run-learned-skill-bench` (`extraProviders.includes`) e `social-posts-template` (sem `NOTICE` na cópia).
- Intermitentes (passam ao repetir): `wait-probes`, `person-waits.e2e`, `limit-handoff.e2e`, `index-16`, `hooks.e2e`, `engine-status-reads.e2e`, `chatgpt-plan-api`, `automations-lifecycle.e2e`.
- Da mudança 10 (corrigidos): `app-triggers.test.ts` e `server/testing/broker-fake.ts` apagados (dependiam do worker do broker removido na Task 7); `published-pages` e `chat-pages.e2e` (host de `fake-pages`); `app-settings/host` (lugar Plan & billing removido); `app-settings/places` (texto "Plan & billing" em `electron/cloud-send-main.mjs` e `server/routes/shared-computers.ts`); `cloud-clock-signing` (um assinante a menos: piso 7→6); `system-prompt` (descrição nova de `publish_page`); `server-installer` (recusa de argumento sem o fluxo de código; o teste do Caddyfile falha só na cópia por CRLF).
- Suíte Electron: 2.697/2.711; a falha (`vendor-updater` relaunch) é intermitente, passa 3/3 isolada na 10 e na base.
