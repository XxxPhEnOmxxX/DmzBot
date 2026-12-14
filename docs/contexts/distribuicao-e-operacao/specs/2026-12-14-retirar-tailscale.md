# Spec — Retirar o Tailscale do produto (2026-12-14-11)

Mudança [2026-12-14-11](../../../changes/README.md), remoção de Distribuição e operação; toca Interface e desktop, Servidor e conversas e Identidade e acesso. Decisões: o [grilling](../../../../.superpowers/sdd/2026-12-14-11-retirar-tailscale/grilling.md) (Q239 a Q249) e a [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), que resolve o acesso por HTTPS público, lista de IPs no Caddy e identidade. Base factual: o inventário só de leitura da mudança (scratch), com 254 arquivos que citam o Tailscale. Emenda de 2026-12-14 ([sem compatibilidade](../../../changes/decisions.md#14-11-sem-compatibilidade)): o projeto não tem instalação funcionando, então o código só remove o que existe, sem ler, converter nem limpar dados antigos; revê a Q244, a Q245 e a decisão 1 desta spec.

## Objetivo e experiência

O produto deixa de oferecer, configurar, detectar e aceitar o Tailscale. O que funciona sem ele continua: o link do celular pela Wi-Fi e por HTTPS, o compartilhamento pela rede de casa, o bot-link e o empréstimo de computador no modo local.

**Personagens**
- **Lia, que roda `npx dmzbot serve --lan`:** nada muda; `--tailscale` some do uso e, se digitado, é um argumento desconhecido como qualquer outro.
- **Caio, que quer usar o desktop como cliente de um servidor:** o modo cliente pelo companion sai; o modo cliente `https:` vem na 2026-12-14-22.
- **Duda, que pareou o celular pela Wi-Fi:** nada muda; a opção do Tailscale some da tela de Dispositivos.

## Escopo

**Sai**
- `serve --tailscale`, `start --tailscale`, `service install --tailscale`, o acesso salvo `tailscale` e as variáveis `DMZ_TAILNET_*` (R1).
- O compartilhamento do desktop pela tailnet: `tailnetShare`, o endereço `tailnet` de `/api/share/addresses`, `TailnetComputers` e o passo do Tailscale do `AddDevicePanel` (R2, Q241).
- O modo cliente do desktop pelo companion: `desktop-companion-client.mjs`, `desktop-remote:pair`, o relay de loopback, `--dmzbot-remote-client` e a opção "companion" do `RemoteComputerSection` (R3, Q240).
- A via Tailscale do companion do celular (R4, Q239).
- A descoberta de pares da tailnet no desktop: o handler sai com a 2026-12-13-06 (Q246); o hook `use-tailscale-peers` e o restante saem aqui, se a 13-06 não os tiver levado.
- `*.ts.net` e 100.64/10 como rede privada em todos os pontos (R8, Q243).
- Diagnósticos e rótulos do Tailscale (R9), o item `remote.tailscale` da ferramenta de configurações (R10), a nota `InstallNote "tailscale"` (R11), a seção do Tailscale do `pnpm dev:doctor` (R12, Q248).
- `deploy/update-npm.sh` e `deploy/e2e/update-npm.sh` (Q247).
- O Path C da documentação (`apps/docs` e `docs/`), `docs/desktop-companion.md`, `docs/verification/tailscale.md` e as menções nos charters e no `README.md`.
- As chaves de idioma que ficarem sem uso.

**Fica**
- O link do celular pela Wi-Fi e por origens HTTPS (`DMZ_COMPANION_EXTRA_URL`), o Bonjour, a cifra Noise e o contrato de pareamento (Q239).
- O compartilhamento pela rede de casa (`lan-share`), com `hostAllowed` e `bareAddress` fora do módulo da tailnet (Q241).
- O bot-link e o empréstimo de computador, sem as exceções de `*.ts.net` (Q242).
- O indicador `remoteClient.active` e as leituras dele em `src/`, para a 2026-12-14-22 (Q240).
- As notas antigas de `announcements/releases.json` (Q249).

## Design

### Servidor e CLI

- `server/tailscale.ts` e `server/tailnet-listener.ts` saem; as funções que o `lan-share` usa (`hostAllowed`, `bareAddress`) vão para um módulo de rede local sem Tailscale. `server/lan-address.ts` deixa de separar endereços `tailscale`.
- `cli.ts`, `cli-usage.ts`, `cli-reach.ts`, `cli-pairing.ts`, `cli-phone-setup.ts`, `service-cli.ts` e os textos de `headless/` perdem o Tailscale. `--tailscale` sai do parser e do uso; digitado, cai no `unknown argument` que o parser já dá a qualquer opção desconhecida.
- `config.ts`: `cliStartup.access` perde o valor `"tailscale"` no tipo e na leitura.
- **Marcas:** `tailscale-serve.marker`, `tailnet-serve.marker` e todo o código que as grava, lê ou limpa (`clearLeftoverTailscaleServe` e o equivalente do desktop) saem.
- `index.ts`: sai `tailnetShare`; `publicUrl()` não cai mais na origem da tailnet; sai a mensagem do desktop `dmzbot:tailnet-share`.
- `share-computer.ts`: `ShareAddress.kind` fica só `"lan"`.
- `app-settings`: sai `remote.tailscale` do registro, dos cartões e do esquema do `phone-protocol`.

### Rede privada (Q243)

- `electron/server-address.mjs` (e `shared/private-host.ts`), `server/bot-link/protocol.ts`, `server/remote-teammates.ts`, `packages/phone-protocol/src/pairing-code.ts` e `scripts/mcp-base-url.ts`: `*.ts.net` e 100.64/10 deixam de ser rede privada; `http:` nesses endereços é recusado. Loopback e rede local de verdade (10/8, 172.16/12, 192.168/16, link-local, `*.local`, nomes de um rótulo) continuam como hoje.
- `serverTransport` perde `"tailscale"`; `tailnetMismatch` sai.

### Desktop

- Saem `electron/tailnet.mjs` (o que for usado fora do Tailscale muda de lugar, respeitando `scripts/check-layer-imports.mjs`), `tailscale-check.mjs`, `tailnet-share.mjs`, `desktop-companion-client.mjs` e o que `main.mjs`, `preload.cjs`, `bridge-contract.json`, `companion.mjs`, `companion-settings.mjs`, `phone-link-routes.mjs`, `server-probe.mjs`, `place-reach.mjs` e `server-install-plan.mjs` têm do Tailscale.
- **Dados:** `desktopCompanionRemote` sai do tipo e do código do `credentials.bin`; a rota `tailscale` sai do tipo do `companion-settings.json`, sem subir a versão do arquivo.
- **Salvaguarda da origem local:** antes de `desktop-companion-client.mjs` sair, o `--dmz-local-origin` que ele gera muda de lugar, para o `preload.cjs` não tratar uma página remota como local.
- `organization-entry.mjs` deixa de chamar `withoutDesktopCompanionAccess`.

### Companion do celular

- `direct-routes.ts`, `listener.ts`, `endpoints.ts`, `mdns.ts`, `control.ts`, `index.ts` e os e2e: só a via Wi-Fi e as origens HTTPS.
- **Contrato:** `pairing-link` perde o kind `tailnet`. `routes: "local"` (hoje “Wi-Fi e Tailscale”, `packages/phone-protocol/src/responses.ts`) passa a significar só Wi-Fi, sem leitura especial de dado antigo.

### Interface

- Saem da página Dispositivos, do assistente do celular, do compartilhamento e da busca de configurações os textos, estados e opções do Tailscale; `TailnetComputers.tsx`, `use-tailscale-peers.ts` (se a 13-06 não o levou) e a opção "companion" do `RemoteComputerSection` saem; as prévias perdem os estados do Tailscale.
- `PairCodePanel` perde o comando `serve --tailscale` (deixado pela 2026-12-14-06).
- Chaves sem uso saem dos catálogos e do `source-hashes.json`.

### Documentação e scripts

- Path C de `apps/docs/.../deploy-vps.mdx` e `docs/deploy-vps.md`; `networking.mdx`; `docs/byo-vps.md`; `docs/self-hosting.md`; `docs/desktop-companion.md`; `docs/verification/tailscale.md`; o charter de Integrações e os de Distribuição e de Interface; o `README.md`.
- `scripts/doctor.mjs`: sai só a seção do Tailscale.
- A frase de uso da rede local do macOS perde a menção ao Tailscale, se houver.

## Dados antigos

Nenhum. Sem instalação funcionando, nada lê, converte ou limpa dado salvo com o Tailscale: o código e os tipos só perdem os campos, valores e marcas. Um endereço `http://*.ts.net` ou `http://100.x` digitado cai na recusa de `http:` fora de rede privada da seção acima.

## Verificação

| Decisão | Prova |
| --- | --- |
| Q239 | companion: Wi-Fi e HTTPS pareiam e respondem; nenhuma rota Tailscale existe |
| Q240 | desktop sem o modo cliente do companion; `desktopCompanionRemote` fora do código; uma página remota não recebe as chaves locais da ponte |
| Q241 | `lan-share` funciona sem o módulo da tailnet; `/api/share/addresses` só com `lan` |
| Q242, Q243 | `http://x.ts.net` e `http://100.64.0.1` recusados no servidor salvo, bot-link, colegas remotos, pareamento e MCP; `http://192.168.x` aceito |
| Q244 (emendada) | `--tailscale` dá `unknown argument`; `cliStartup.access` sem `"tailscale"`; nenhum código de marca |
| Q245 (emendada) | `pairing-link` sem o kind `tailnet`; `routes: "local"` documentado como só Wi-Fi |
| Q247, Q248, Q249 | scripts removidos; `dev:doctor` sem a seção; notas antigas intactas |
| todos | `git grep -i tailscale` só acha histórico permitido (notas de release, `docs/changes/`, ADRs, `.superpowers/`), numa lista fixa testada |

**Critérios de aceite**
1. Nenhuma tela, comando, rota ou texto vivo oferece o Tailscale.
2. Nenhum código lê, grava ou limpa campo, valor ou marca do Tailscale.
3. Celular pela Wi-Fi, compartilhamento pela rede de casa, bot-link e empréstimo seguem funcionando no modo local.
4. `http:` em `*.ts.net` e 100.64/10 é recusado em todos os pontos.
5. A catraca de menções restantes passa.

## Decisões desta spec

As do grilling (Q239 a Q249, com a Q244 e a Q245 revistas pela emenda) e, do orquestrador:
1. (Revista pela emenda.) `--tailscale` sai do parser, sem frase própria.
2. Uma catraca (`scripts/testing/no-tailscale.test.ts`) lista os arquivos onde o termo ainda pode aparecer (só histórico) e falha com qualquer outro.
3. As funções do `lan-share` vão para `server/lan-host.ts`.
