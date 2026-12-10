# Relatório — 2026-12-09-09, trocar a identidade herdada do OpenMausBot

[Spec](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-10-trocar-identidade.md) · [plano](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-10-trocar-identidade.md) · [grilling](grilling.md) · [ledger](ledger.md)

## Resultado

- **appId:** `com.dmzbot.app` e derivados (`.desktop`, `.speech-helper`, `.localapp.<id>`).
- **Protocolo:** o desktop registra e aceita só `dmzbot://`; um link `openmausbot://` é ignorado. A interface, o servidor, o pareamento e o updater vendorizado geram e reconhecem `dmzbot://`.
- **Bonjour:** o companion anuncia `_dmzbot._tcp` com host `dmzbot-<hash>.local`; `NSBonjourServices` acompanha.
- **Pacote e comando:** pacote npm, comando, executável, pacotes deb/rpm/pacman e ícone Linux `dmzbot`; perfil AppArmor `dmzbot-browser`; companion `@dmzbot/companion`, bin `dmzbot-companion`. Os textos de runtime e os 19 catálogos mandam rodar `dmzbot <subcomando>`.
- **Serviços, rótulos e partições:** `com.dmzbot.serve`, `.sentinel`, `.server`, `dmzbot-server.service` em `~/.dmzbot-server`; rótulos `com.dmzbot.<rótulo>`; partições `dmzbot-desktop-*`; `serverInfo` `dmzbot-<nome>` em todos os MCPs do servidor; fila `com.dmzbot.speech.endpoint`.
- **Documentação:** 34 arquivos de `docs/` e o charter de Distribuição e operação (identidade de build; o charter deixa de dizer que o appId é `com.openmausbot.app`). Os charters de Interface e desktop, Integrações e Provedores não citavam esses nomes e não mudaram. A catraca do upstream atribui as entradas antigas da 09 à 2026-12-10-04 e os dois comentários a citação de issue upstream.

Commits: `dcfc27fa`, `069c87ad`, `0e08a5c3`, `b4f7484c`, `c5c85475`, `a95ffcdd`, `99d630b3`, `2142f730`, `ac1a9bc7`, `306a946b` e o commit desta entrega.

## Busca do critério 1

Sobre os arquivos versionados fora de `docs/`, `apps/docs/`, `cloudflare/`, `connector/`, `relay/` e `.superpowers/`, a busca por `com.openmausbot`, `openmausbot://`, `_openmausbot._tcp`, `openmausbot-<hash>.local`, `"name": "openmausbot"`, `bin: { openmausbot` e `executableName: openmausbot` encontra:

- o pacote Kotlin em `scripts/gen-carved-bodies.ts` e `scripts/gen-mascot-bodies.ts` (exceção prevista, 2026-12-09-11);
- dois casos de `electron/app-link.node-test.mjs` que afirmam que um link `openmausbot://` é ignorado, pedidos pela Tarefa 3 do plano.

**Lição:** a busca literal não cobre formas escapadas nem o pacote e o executável fora de `package.json`. A suíte achou um regex `com\.openmausbot`, três fakes de teste e um script de produção (`deploy/update-npm.sh`) com o nome antigo; os verificadores do pacote Linux foram achados na varredura que se seguiu.

## Testes e gate

Cópia Linux no WSL Ubuntu (Node 24.19.0, pnpm 10.33.0), gate sobre `2142f730`:

- `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check`: rc 0.
- `pnpm test` (4 workers, 1h50): 4.158 arquivos aprovados e 25 com falha (41 testes de 55.132).
- `pnpm build`: rc 0. `pnpm test:packaged-server`: rc 0.
- `pnpm test:electron`: 5 falhas em 2.983.

Classificação das falhas:

| Classe | Arquivos | Prova |
| --- | --- | --- |
| Vindas da 09, corrigidas | `vps-computer`, `deploy-update`, `host-setup` e 4 casos de `server-install-plan.node-test.mjs` | Aprovados sozinhos depois da correção (`ac1a9bc7`, `306a946b`); `test:electron` de novo: 2.969 aprovados, 1 falha (`vendor-updater`) |
| Anteriores à 09 (2026-12-10-02) | `hosted-access`, `hosted-models-api`, `deepseek-usage`, `duration-sequencer`, `EnginesSettings.gemini`, `worker-port`, `audio-length`, `verification-docs` | Falham no commit-base `9f87bfae` com os mesmos números. `SettingsModal.keys`, a nona da 02, passou nesta rodada |
| Instáveis sob carga | `board/host`, `cloud-backup-stage`, `cloud-browser`, `cloud-computer-slow-start`, `engine-status-reads`, `group-goal-run-one-on-one`, `local-computer-proxy`, `registry-rows.diff`, `registry-store-narrow`, `room-sessions`, `routine-checks-engine`, `routine-results`, `runtime-coordination`, `warm-summary`; no Electron, `vendor-updater` (relançamento do AppImage) | Todos aprovados rodando sozinhos no commit corrigido; `vendor-updater` aprovado três vezes seguidas |

No Windows, as falhas conhecidas de links simbólicos (EPERM) e o ECONNRESET de `phone-relay.e2e` não aparecem na cópia Linux: `phone-relay.e2e.test.ts` passou no gate.

Depois de `306a946b`: `pnpm lint` e `pnpm typecheck` rc 0 no Windows. Não houve segunda rodada completa de `pnpm test`; os arquivos corrigidos e os instáveis rodaram sozinhos.

**Agregador `CI`:** não roda localmente.

## Revisão do diff

Entre `9f87bfae` e o fim da mudança, as contagens do que fica para a 2026-12-10-04 não mudaram: `OMB_*`, `openmausbot:<tipo>`, `MausBot`, `/.well-known/openmausbot`, `app: "openmausbot"`, `dist-server/openmausbot.js`, `/opt/openmausbot-browser` e os domínios `*.openmausbot.com`. As diferenças em `.openmausbot`, `OpenMausBot` e `@openmausbot/` são todas do escopo: `.openmausbot-server`, o appId escapado em regex, o protocolo em caixa mista e o companion.

## Desvios

- **`serverInfo`:** além de `lent-mcp` e `harness-mcp-request` (Tarefa 6), mudaram `connector-proxy`, `agents-mcp`, `phone-proxy` e `scripts/mcp-server.ts`, pela linha "serverInfo dos MCPs" da spec (Tarefa 7).
- **Restos fora da lista de arquivos do plano**, trocados pela regra da Tarefa 7: o serviço `dmzbot-server` no e2e de SSH, `deploy/update-npm.sh` e o e2e dele, `verify-linux-package.mjs`, os dois smokes do pacote Linux e os fakes de teste acima.
- **Charter:** o arquivo tinha alterações de outra sessão (camada Enterprise). Por decisão do usuário (“Só meus trechos”), o commit `2142f730` leva só os trechos da 09; os da outra sessão continuam no working tree.
- **Ledger:** as Tarefas 2 a 6 foram feitas em sessão anterior; o ledger lista os testes que cada commit atualizou.

## Ficam para outras mudanças

- **2026-12-10-04:** unidades systemd do Linux (`openmausbot.service`, `openmausbot-sentinel`, `openmausbot-update.path`, `openmausbot-fence`, `openmausbot-fleet`) e a tabela nft `openmausbot`, que a tabela de escopo da spec não lista; o contêiner `openmausbot-computer`, o projeto Compose `openmausbot`, o contêiner Podman `openmausbot`; `clientInfo` dos MCPs; cabeçalhos `x-openmausbot-*`, pipes e diretórios (`.openmausbot-companion`, `.openmausbot-profiles`, `openmausbot-sentinel/`); a chave `openmausbot-agents` do config do Antigravity; a linha de log `openmausbot server on`; e os nomes de `userData` no smoke Linux.
- **2026-12-09-11:** o pacote Kotlin e o bundle id do app iOS em `docs/phone-push.md` (`com.openmausbot.app`, `com.openmausbot.companion`).

## Pendências

- Conferir num build empacotado: o app instala como `com.dmzbot.app`, abre `dmzbot://`, o companion aparece como `_dmzbot._tcp` e o pacote Linux passa em `verify-linux-package.mjs`.
- Rodar o e2e `deploy/e2e/update-npm.sh` (Docker), que cobre a correção de `deploy/update-npm.sh`.
- Push, que exige pedido explícito.
- Limpeza, com aprovação: a cópia `~/dmzbot-verify` e os logs `~/gate-09` no WSL.
- Teste do usuário no ambiente funcional para marcar a 09 como `verificada`.
