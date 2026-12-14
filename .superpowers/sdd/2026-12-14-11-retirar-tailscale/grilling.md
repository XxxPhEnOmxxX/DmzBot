# Grilling — 2026-12-14-11 Retirar o Tailscale do produto

Base: o inventário só de leitura (scratch, `inventario.md`), a ADR 0005, o grilling da 2026-12-12-07 e as decisões da 2026-12-12-09 (Q222, Q232). A numeração continua a do registro (Q239 em diante).

## Rodada 1 (Q239 a Q249), 2026-12-14

Cada pergunta foi posta com alternativas e recomendação. Resposta: “Todas recomendações”.

- **Q239 (A)** Sai só a via Tailscale do companion do celular; a Wi-Fi e as origens HTTPS próprias (`DMZ_COMPANION_EXTRA_URL`) ficam. Retirar o link do celular inteiro é outra decisão de produto (ele já fica `off` no modo servidor, Q202).
- **Q240 (A)** O modo cliente do desktop pelo companion (R3: `desktop-companion-client.mjs`, `desktop-remote:pair`, relay de loopback, `--dmzbot-remote-client`, `RemoteComputerSection`) sai, com o pareamento por `*.ts.net`. O indicador `remoteClient.active` e as leituras dele em `src/` ficam para a 2026-12-14-22 reaproveitar ou remover.
- **Q241 (A)** Sai só o compartilhamento do desktop pela tailnet (`tailnetShare`, endereço `tailnet`, `TailnetComputers`); o compartilhamento pela rede de casa (`lan-share`) fica no modo local, e `hostAllowed`/`bareAddress` mudam de lugar para não quebrá-lo.
- **Q242 (A)** Bot-link e empréstimo de computador ficam fora: a 14-11 só tira deles as exceções de `*.ts.net`; o destino deles no modo local fica com a 2026-12-13-06.
- **Q243 (A)** `*.ts.net` e 100.64/10 saem da lista de hosts privados em todos os pontos (desktop, bot-link, colegas remotos, pareamento, MCP e servidor salvo); `http:` continua só para loopback e rede local de verdade.
- **Q244** Dados existentes: `cliStartup.access: "tailscale"` vale como `"local"` com aviso no log; `desktopCompanionRemote` é ignorado e apagado na leitura, e o app sobe normalmente; a rota `tailscale` do `companion-settings.json` é ignorada; `routes: "local"` vale como só Wi-Fi; na partida, uma marca de `tailscale serve` faz o servidor tentar uma vez `tailscale serve off` (se a ferramenta existir), apagar a marca e registrar no log.
- **Q245 (A)** O kind `tailnet` e `routes: "local"` continuam aceitos na leitura do contrato do celular e deixam de ser emitidos.
- **Q246 (A)** A 2026-12-13-06 retira o handler `workspaces:tailscale-peers` junto com `cloud-rail.mjs` e o uso dele no `PlaceAddSheet`, que passa a pedir o endereço. Entra no inventário da Tarefa 1 da 13-06.
- **Q247 (A)** `deploy/update-npm.sh` e `deploy/e2e/update-npm.sh` saem.
- **Q248 (A)** Sai só a seção do Tailscale do `pnpm dev:doctor`.
- **Q249 (A)** As notas antigas de `announcements/releases.json` ficam como histórico; a frase de uso da rede local do macOS perde a menção ao Tailscale, se houver.

## Fora do escopo

- O link do celular inteiro (Q239).
- O modo cliente `https:` do desktop: 2026-12-14-22.
- Bot-link e empréstimo de computador no modo local: 2026-12-13-06 (Q242).

## Confirmação

2026-12-14: “Confirmo”, ao entendimento (sai o Tailscale em servidor, CLI, desktop, companion, rede privada, diagnósticos, scripts e documentação; ficam Wi-Fi e HTTPS do celular, rede de casa, bot-link e empréstimo; dados antigos lidos sem travar; contrato do celular aceito na leitura; depois da 13-06).
