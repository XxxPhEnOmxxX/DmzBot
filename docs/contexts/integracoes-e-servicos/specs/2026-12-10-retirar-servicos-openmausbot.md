# Spec — Retirar as conexões com os serviços do OpenMausBot

Mudança 2026-12-09-10 (remoção). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-09-10-retirar-servicos/grilling.md). Mapa dos pontos de código: [mapa.md](../../../../.superpowers/sdd/2026-12-09-10-retirar-servicos/mapa.md).

## Objetivo e experiência

O DmzBot é um app privado e auto-hospedado. Nenhuma parte dele fala com serviços operados pelo OpenMausBot: relay, contas e control plane, push, broker Composio, Cloud e Admin, @devs e páginas `*.mausbot.page`. O núcleo continua inteiro: bots, conversas, ferramentas, provedores com chave própria, integrações com conta própria e acesso pela rede local, pelo Tailscale ou por domínio próprio.

Resultado observável:

- O build empacotado, recém-instalado e sem configuração, não faz nenhuma requisição a `*.openmausbot.com`, `*.mausbot.com`, `*.mausbot.page`, `*.mausbot.cloud` nem `*.workers.dev` do criador.
- Apps conectados: sem chave própria da Composio, a tela pede a chave. Com a chave, tudo funciona como hoje.
- Login por código de e-mail aparece só com `OMB_SIGNIN_SMTP_URL`. O login por código de pareamento continua.
- O celular pareia pela rede local e pelo Tailscale. Não existem mais relay, push nem endereço público automático.
- Com qualquer variável de `CLOUD_HOME_KEYS` (`OMB_CLOUD_ROLE`, `OMB_CLOUD_MACHINE_ID`, `OMB_CLOUD_ADMIN_URL`, `OMB_CLOUD_BOOTSTRAP_SECRET`), o servidor não sobe e diz que o modo Cloud não está disponível no DmzBot. Isso cobre o Cloud home e o Team Cloud.
- O desktop não tem conta Cloud, compra, planos, teste, pesquisa de cancelamento, novidades do Cloud nem o @devs.

## Escopo

Incluído:

| Área | O que sai ou muda |
| --- | --- |
| Modo Cloud | O boot de `server/index.ts` e o supervisor `server/cloud-home-start.ts` recusam `CLOUD_HOME_KEYS`. O código do Cloud home e do Team Cloud que fica morto continua até a 2026-12-09-11 (grilling Q3 e Q7). |
| Cloud no desktop | O ponto de entrada da conta Cloud (`electron/cloud-account.mjs`, `cloud-accounts.mjs`, `cloud-signin.mjs`, `cloud-entry.mjs`), compra e planos (`cloud-buy.mjs`, `cloud-plan-ipc.mjs`, `cloud-team-plan.mjs`, `cloud-trial-notice.mjs`, `cloud-cancel-survey.mjs`) e as telas e entradas de interface correspondentes (`src/components/Cloud*`, `src/lib/cloud-*` de compra, oferta e plano, `src/lib/whats-new.ts` na parte do Cloud, `src/lib/app-links.ts` `CLOUD_PLAN_URL`/`PRICING_URL`). Sem conta, os módulos que só servem a um Cloud conectado (sync, envio, trilho, energia, lugares) ficam inalcançáveis e saem com a 11. |
| Serviços incluídos | `server/included-services.ts` deixa de ler `OMB_CLOUD_{BOAT,VOICE,DECIDER,AI,X,HOSTING}_*`; a chave própria de cada serviço continua. |
| Broker Composio | Saem `electron/managed-composio.mjs`, `server/composio-broker-access.ts`, a parte de broker de `server/cloud-connected-apps.ts`, `OMB_COMPOSIO_BROKER*` e o registro da instalação. |
| Contas e control plane | Saem `electron/control-plane-client.mjs`, `companion-account-service.mjs` e os módulos do companion gerenciado que dependem do control plane (`managed-companion-*`, `companion-origin-gateway`, `companion-endpoint-need`), `server/tunnel.ts`, `server/phone-push.ts`, o comando `login` de `server/cli.ts` e o caminho por control plane de `server/account-signin.ts`. |
| Relay | Saem `server/phone-relay.ts` (`serve --relay`), `electron/relay-token.mjs`, o cliente de relay em `companion/src/e2e/` e `src/lib/e2e/relay-link.ts`. O descritor de pareamento deixa de emitir e de aceitar o campo de relays (`r`); os vetores de `companion/src/e2e/vectors/v1.json` perdem os casos de relay. Pareamento local e Tailscale ficam. |
| @devs | Saem `server/devs-report*.ts`, a rota, o bot ou a ferramenta que envia e a interface do relatório. |
| Páginas publicadas | Sai a publicação em `*.mausbot.page` (`src/lib/page-open.ts` `PAGES_DOMAIN`, `server/routes/published-apps.ts`, o relay de hospedagem). A publicação pela conta Netlify fica. |
| Infra dos serviços | `git rm -r relay cloudflare connector`; `cloudflare/control-plane` sai de `pnpm-workspace.yaml` e do lockfile; saem `relay-image.yml`, `connector-release.yml`, os trechos de `docker.yml` que publicam a imagem do Cloud home, os scripts `broker:*` de `package.json`, `connector/**` de `vite.config.ts` e as entradas `relay`, `control-plane` e `e2e-vectors`/relay de `scripts/ci-scope.mjs`. |
| Catálogos | Chaves usadas só pelo que sai deixam os catálogos de `src/locales/`. |
| Documentação | Charters de Integrações e de Distribuição; saem `docs/cloud-pro.md`, `docs/team-cloud.md`, `docs/phone-relay-server.md` e a parte de broker de `docs/composio.md`; `docs/self-hosting.md` ganha a seção “Acesso externo e apps conectados sem serviços do OpenMausBot”. |

Excluído (grilling, “Fora do escopo”): apagar dados locais (`phone-relay-key.json`, contas Cloud salvas, tokens do broker, `.omb-cloud-home.json`); relay, push ou servidor central próprios e o código morto do Cloud home e do Team Cloud (2026-12-09-11); marca, links de documentação e do repositório do criador, `User-Agent` e `OMB_*` (2026-12-10-04); destino próprio para o @devs; serviços de terceiros usados com conta própria; `docs/history/` e `apps/docs/`.

Restrições: sem migração (decisão “Sem usuários em produção”). Nenhuma dependência nova; o lockfile só perde o pacote do workspace.

## Design

- **Corte na entrada.** Cada serviço sai pelo ponto onde o app o alcança: endereço padrão, cliente e rota. O que só tinha utilidade depois desse ponto e pertence ao Cloud fica morto para a 11; o resto sai junto.
- **Boot com modo Cloud.** Como na 07: antes de aceitar requisições, `cloudHomeConfigured()` verdadeiro escreve uma linha nomeando as variáveis e encerra com código 1. `cloud-home-start.ts` faz o mesmo antes de supervisionar. Desktop e servidor comum não definem essas variáveis.
- **Composio.** O estado de apps conectados passa a depender só de `composioApiKey` salva ou `COMPOSIO_API_KEY`. Sem nenhuma, a tela mostra o pedido de chave que hoje aparece em builds de desenvolvimento.
- **Login por e-mail.** `createEmailSignIn` sem `OMB_SIGNIN_SMTP_URL` devolve um login desativado (`enabled()` falso, `start` responde indisponível); a tela de entrada não oferece e-mail.
- **Pareamento do celular.** O QR passa a levar só endereços diretos (rede local, Tailscale, domínio próprio). Um descritor com `r` é recusado como formato inválido.
- **Dados.** Arquivos ligados aos serviços retirados não são lidos, escritos nem apagados.
- Não há eventos, tabelas ou contratos novos; saem produtores e consumidores dos contratos com os serviços (control plane, relay, broker, Admin) e o campo `r` do descritor.

## Interfaces e UX

- Saem as rotas do @devs, de publicação em `mausbot.page` e as rotas assinadas pelo Admin ficam inalcançáveis (o modo Cloud não sobe).
- Configurações perde conta Cloud, planos, push e relay; apps conectados pede a chave; a entrada perde o login por e-mail sem SMTP. Conferir em Midnight e Daylight, tela larga e estreita.
- CLI perde `login` e `serve --relay`.

## Segurança e operação

- Nenhuma credencial vai mais a serviços do OpenMausBot: token de instalação do broker, credencial de instalação do control plane, tokens de relay e segredo de bootstrap do Admin deixam de ser usados.
- Um servidor com modo Cloud configurado falha cedo e explica.
- Acesso externo depende de configuração do operador (Tailscale ou domínio próprio, já documentados em `docs/self-hosting.md`).

## Verificação e mudança

- TDD onde o comportamento muda (grilling Q13): boot recusado com `OMB_CLOUD_ROLE`; apps conectados sem chave pedem a chave e o build empacotado não registra instalação; login por e-mail sem SMTP indisponível; descritor com `r` recusado. Retiradas puras não ganham teste de ausência; testes que só cobrem o que sai saem junto.
- Gate inteiro: `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm test`, `pnpm build`, `pnpm test:electron`, `pnpm test:packaged-server` e o agregador `CI` aplicável, na cópia Linux do WSL.
- Critérios de aceite:
  - `git ls-files relay cloudflare connector` vazio;
  - `git grep -nE "openmausbot\.com|mausbot\.(com|page|cloud)|workers\.dev"` sem ocorrências em `server/`, `src/`, `electron/`, `shared/`, `packages/`, `companion/` e `deploy/` fora de testes de recusa e de `docs/history/`, `apps/docs/` e desta spec;
  - numa fixture isolada, o servidor sobe sem nenhuma variável de serviço, `/api/devs-report` (ou a rota equivalente) responde 404 e o servidor com `OMB_CLOUD_ROLE=home` encerra com código 1.
- Charter de Integrações: saem relay, Admin, Boat relay incluído, broker, Cloud home e Team Cloud como capacidades ativas (ficam registrados como código morto até a 11), os workers D1 e as rotas retiradas. Charter de Distribuição: saem os workflows e o deploy dos serviços.
