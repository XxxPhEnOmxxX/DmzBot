# Relatório — 2026-12-09-10: retirar as conexões com os serviços do OpenMausBot

Branch `dev/2026-12-09-10-retirar-servicos` (worktree `DmzBot-10`), partindo da `main` em `d905b5299e` (que já contém a 07). Nada foi publicado: sem push, sem merge. Autoria do usuário, sem coautoria.

## O que saiu
- **Servidor:** boot recusa `OMB_CLOUD_*` (código 1); login por e-mail só com SMTP próprio; apps conectados só com chave própria da Composio; pareamento do celular só por rede local, Tailscale ou domínio próprio; sem contas, túnel nem push do OpenMausBot; sem páginas publicadas nem serviços incluídos do OpenMausBot; sem @devs.
- **Desktop/UI:** sem Cloud (compra, conta, plano, boas-vindas, trial), sem a pergunta "Receber novidades?", sem slides de Cloud/Teams no "O que há de novo", sem anúncios internos de Teams/Cloud, sem a opção Cloud na primeira configuração, sem o popup de limite de bots, sem a entrada Files, sem o botão de plano no rodapé da barra, sem o link "Get a Cloud" em Dispositivos.
- **Repositório:** `relay/`, `cloudflare/`, `connector/` (os perfis seccomp e AppArmor foram movidos para `deploy/box/profiles/`, decisão do usuário); workflows `relay-image`, `connector-release`, `connector-e2e`, `connector-rust`; jobs `control-plane`, `relay`, `deploy-composio-broker` do `ci.yml`; publicação da imagem Cloud home no `docker.yml`; campo `cloudHomeImage` do canal stable; `wrangler`; `broker:*` e `control-plane:*`.
- **Docs:** apagados `cloud-pro`, `team-cloud`, `phone-relay-server`, `phone-push` e três receitas de verificação; `composio.md` sem broker; `self-hosting.md` ganhou a seção "External access without OpenMausBot services"; `deploy-vps.md` sem `--tunnel`/`--relay`; `analytics.md` sem eventos do Cloud; charters de Integrações e Distribuição atualizados. `install.sh` sem o fluxo "conectar por código".

## Desvios do plano (todos registrados no ledger)
- `account.productEmails` saiu de `phone-protocol`; saiu o login padrão do Admin/portal; os tipos de lugar `accounts` e `cloud` saíram das marcas de abertura; 149 chaves de idioma removidas (13.508 strings em inglês restam).
- Workflows `connector-e2e` e `connector-rust` apagados (não estavam no plano; só testavam `connector/`).
- `server/app-triggers.test.ts` e `server/testing/broker-fake.ts` apagados: dependiam do worker do broker. Eventos de apps (automações disparadas por app) deixam de ter cobertura; `server/app-triggers.ts` fica como código morto.
- Perda aceita: conector Grok (`server/grok-link.ts`).

## Verificação
- **Gate completo no WSL** (commit `298722986a`, que inclui a 07): lint, typecheck, i18n e build passam. Electron 2.697/2.711, a falha é um flake (`vendor-updater` relaunch, 3/3 passa isolada na 10 e na base). Vitest: 3.923 de 4.023 arquivos; as 21 falhas foram reclassificadas contra a base `1b977a30e5`: 5 anteriores (`evals` ×4, `social-posts-template`), 8 intermitentes, 8 da 10 e corrigidas em `b5825b9af2`. Reexecutados no WSL: todos passam, exceto o teste do Caddyfile do instalador, que falha só na cópia por CRLF.
- **Fixture isolado** (`control-omb launch`): o servidor sobe sem variável de serviço; `OMB_CLOUD_ROLE=home` encerra com código 1 e a mensagem "Cloud mode is not available"; `/api/devs`, `/api/bug-reports`, `/api/cloud/*`, `/api/relay` respondem 404. A rota interna `/api/internal/devs/report` responde 401, igual a qualquer caminho interno inexistente (a autenticação vem antes do roteamento); o código não tem mais nenhuma referência a ela.
- **Telas** (interface com o fixture, dados de teste): conversa inicial, menu do usuário, Configurações, Dispositivos, "Adicionar um dispositivo" (celular, computador, servidor próprio) e Aparência, em Midnight e Daylight, largo (1440×900) e estreito (375×812). Sem plano, sem cobrança, sem compra de Cloud.
- Não verifiquei: Configurações de apps conectados sem chave e acesso remoto em detalhe; o fluxo de login por e-mail na tela.

## Pendências e decisões para o usuário
1. **Rótulo de Cloud em Dispositivos:** a seção ainda se chama "Clouds e seus próprios servidores" com o botão "Adicionar um Cloud ou servidor próprio" (o fluxo já só oferece celular, computador e servidor próprio). Mexe nos 19 catálogos de idioma.
2. **Popup "Migrar do Grok Bot"** ainda aparece na primeira abertura, apesar de o conector Grok ter saído.
3. **Links mantidos** para `docs.openmausbot.com` e `www.openmausbot.com` (`src/lib/app-links.ts`, `packages/phone-protocol/src/computer-ask.ts`), `workers.dev` na lista de sufixos públicos, e "mausbot.com" em um fixture de skill.
4. **Código morto para a mudança 2026-12-09-11:** `server/cloud-*.ts`, `server/cloud-home*.ts`, `server/host/team-*.ts`, estágio `cloud-home` do `Dockerfile`, `deploy/fly/`, `server/app-triggers.ts`, `src/components/files/FilesView.tsx`, exports mortos de `src/lib/notices.ts`. Muitos comentários citam docs apagados.
5. **`apps/docs`** (`connected-servers`, `server-plan`, `computers`) ainda cita connector e Cloud; `deploy/install.sh` ainda procura containers `mausbot-connector` no uninstall.
6. Marcar a 10 como "entregue" só depois de um merge na `main` que o usuário peça.
