# Spec — Retirar o Tailscale do produto (2026-12-14-11)

Mudança [2026-12-14-11](../../../changes/README.md), remoção de Distribuição e operação; toca Interface e desktop, Servidor e conversas e Identidade e acesso. Decisões: o [grilling](../../../../.superpowers/sdd/2026-12-14-11-retirar-tailscale/grilling.md) (Q239 a Q249) e a [ADR 0005](../../../architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md), que resolve o acesso por HTTPS público, lista de IPs no Caddy e identidade. Base factual: o inventário só de leitura da mudança (scratch), com 254 arquivos que citam o Tailscale.

## Objetivo e experiência

O produto deixa de oferecer, configurar, detectar e aceitar o Tailscale. O que funciona sem ele continua: o link do celular pela Wi-Fi e por HTTPS, o compartilhamento pela rede de casa, o bot-link e o empréstimo de computador no modo local. Quem já usava o Tailscale com o DmzBot não fica travado: o servidor e o desktop sobem como no modo local, e um `tailscale serve` deixado pelo produto é desligado uma vez.

**Personagens**
- **Lia, que rodava `npx dmzbot serve --tailscale`:** na próxima versão, `--tailscale` é recusado com uma frase que diz o que usar no lugar; o servidor salvo com acesso `tailscale` sobe como local, com um aviso no log, e o `tailscale serve` que o produto tinha ligado é desligado.
- **Caio, que usava o desktop como cliente pelo companion (`*.ts.net`):** o app sobe com o próprio servidor, como qualquer desktop; o pareamento antigo é apagado. O modo cliente `https:` vem na 2026-12-14-22.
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
- `cli.ts`, `cli-usage.ts`, `cli-reach.ts`, `cli-pairing.ts`, `cli-phone-setup.ts`, `service-cli.ts` e os textos de `headless/` perdem o Tailscale. `--tailscale` passa a ser recusado com a frase “O DmzBot não usa mais o Tailscale. Para acesso remoto, use HTTPS com um domínio; na rede de casa, use --lan.” (e a versão em inglês).
- `config.ts`: `cliStartup.access` continua lendo `"tailscale"` e o trata como `"local"` (Q244); deixa de gravá-lo.
- **Marca esquecida (Q244):** na partida, se existir `tailscale-serve.marker` na pasta de dados, o servidor tenta uma vez `tailscale serve --https=<porta> off` (só se a CLI existir), apaga a marca e registra o resultado no log. O desktop faz o mesmo com `tailnet-serve.marker`.
- `index.ts`: sai `tailnetShare`; `publicUrl()` não cai mais na origem da tailnet; sai a mensagem do desktop `dmzbot:tailnet-share`.
- `share-computer.ts`: `ShareAddress.kind` fica só `"lan"`.
- `app-settings`: sai `remote.tailscale` do registro e dos cartões; o esquema do `phone-protocol` continua aceitando a chave na leitura e a ignora.

### Rede privada (Q243)

- `electron/server-address.mjs` (e `shared/private-host.ts`), `server/bot-link/protocol.ts`, `server/remote-teammates.ts`, `packages/phone-protocol/src/pairing-code.ts` e `scripts/mcp-base-url.ts`: `*.ts.net` e 100.64/10 deixam de ser rede privada; `http:` nesses endereços é recusado. Loopback e rede local de verdade (10/8, 172.16/12, 192.168/16, link-local, `*.local`, nomes de um rótulo) continuam como hoje.
- `serverTransport` perde `"tailscale"`; `tailnetMismatch` sai.

### Desktop

- Saem `electron/tailnet.mjs` (o que for usado fora do Tailscale muda de lugar, respeitando `scripts/check-layer-imports.mjs`), `tailscale-check.mjs`, `tailnet-share.mjs`, `desktop-companion-client.mjs` e o que `main.mjs`, `preload.cjs`, `bridge-contract.json`, `companion.mjs`, `companion-settings.mjs`, `phone-link-routes.mjs`, `server-probe.mjs`, `place-reach.mjs` e `server-install-plan.mjs` têm do Tailscale.
- **Dados (Q244):** `desktopCompanionRemote` no `credentials.bin` é ignorado e apagado na leitura, e o app sobe o próprio servidor; a rota `tailscale` do `companion-settings.json` é ignorada (a versão do arquivo sobe e a rota sai ao regravar).
- `organization-entry.mjs` deixa de chamar `withoutDesktopCompanionAccess`.

### Companion do celular

- `direct-routes.ts`, `listener.ts`, `endpoints.ts`, `mdns.ts`, `control.ts`, `index.ts` e os e2e: só a via Wi-Fi e as origens HTTPS.
- **Contrato (Q245):** `pairing-link` continua aceitando o kind `tailnet` na leitura e não o emite; `routes: "local"` continua aceito e vale como só Wi-Fi.

### Interface

- Saem da página Dispositivos, do assistente do celular, do compartilhamento e da busca de configurações os textos, estados e opções do Tailscale; `TailnetComputers.tsx`, `use-tailscale-peers.ts` (se a 13-06 não o levou) e a opção "companion" do `RemoteComputerSection` saem; as prévias perdem os estados do Tailscale.
- `PairCodePanel` perde o comando `serve --tailscale` (deixado pela 2026-12-14-06).
- Chaves sem uso saem dos catálogos e do `source-hashes.json`.

### Documentação e scripts

- Path C de `apps/docs/.../deploy-vps.mdx` e `docs/deploy-vps.md`; `networking.mdx`; `docs/byo-vps.md`; `docs/self-hosting.md`; `docs/desktop-companion.md`; `docs/verification/tailscale.md`; o charter de Integrações e os de Distribuição e de Interface; o `README.md`.
- `scripts/doctor.mjs`: sai só a seção do Tailscale.
- A frase de uso da rede local do macOS perde a menção ao Tailscale, se houver.

## Compatibilidade

| Dado | Leitura na versão nova |
| --- | --- |
| `config.json` `cliStartup.access: "tailscale"` | vale como `"local"`, com aviso no log |
| `tailscale-serve.marker`, `tailnet-serve.marker` | uma tentativa de `serve off`, marca apagada, resultado no log |
| `credentials.bin` `desktopCompanionRemote` | ignorado e apagado; o app sobe o próprio servidor |
| `companion-settings.json` rota `tailscale` | ignorada; sai ao regravar |
| `devices.json` `routes: "local"` | só Wi-Fi |
| link de pareamento com kind `tailnet` | aceito na leitura, sem uso |
| lugares salvos `http://*.ts.net` ou `http://100.x` | recusados por `http:` fora de rede privada, com a frase de endereço inválido |
| unidade de serviço com `serve --tailscale` | o `serve` recusa `--tailscale` com a frase acima; o operador reinstala o serviço |

A volta de versão não perde dados: a versão anterior lê o que a nova grava, porque a nova só deixa de gravar campos.

## Verificação

| Decisão | Prova |
| --- | --- |
| Q239 | companion: Wi-Fi e HTTPS pareiam e respondem; nenhuma rota Tailscale existe |
| Q240, Q244 | desktop com `desktopCompanionRemote` salvo sobe o próprio servidor e o dado sai do documento |
| Q241 | `lan-share` funciona sem o módulo da tailnet; `/api/share/addresses` só com `lan` |
| Q242, Q243 | `http://x.ts.net` e `http://100.64.0.1` recusados no servidor salvo, bot-link, colegas remotos, pareamento e MCP; `http://192.168.x` aceito |
| Q244 | `cliStartup.access: "tailscale"` vira local com aviso; marca esquecida gera uma tentativa de `serve off` e some |
| Q245 | `pairing-link` com kind `tailnet` lido; nenhum emitido |
| Q247, Q248, Q249 | scripts removidos; `dev:doctor` sem a seção; notas antigas intactas |
| todos | `git grep -i tailscale` só acha histórico permitido (notas de release, `docs/changes/`, ADRs, `.superpowers/`) e as leituras de compatibilidade, numa lista fixa testada |

**Critérios de aceite**
1. Nenhuma tela, comando, rota ou texto vivo oferece o Tailscale.
2. Quem usava o Tailscale sobe sem travar, e nenhum `tailscale serve` do produto fica ligado.
3. Celular pela Wi-Fi, compartilhamento pela rede de casa, bot-link e empréstimo seguem funcionando no modo local.
4. `http:` em `*.ts.net` e 100.64/10 é recusado em todos os pontos.
5. A catraca de menções restantes passa.

## Decisões desta spec

As do grilling (Q239 a Q249) e, do orquestrador:
1. `--tailscale` é recusado com frase (não ignorado em silêncio), para quem tem serviço instalado saber o que mudou.
2. Uma catraca (`scripts/testing/no-tailscale.test.ts`) lista os arquivos onde o termo ainda pode aparecer (compatibilidade e histórico) e falha com qualquer outro.
3. As funções do `lan-share` vão para `server/lan-host.ts`.
