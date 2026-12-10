# Ledger — 2026-12-09-09, trocar a identidade herdada do OpenMausBot

Plano: [2026-12-10-trocar-identidade.md](../../../docs/contexts/distribuicao-e-operacao/plans/2026-12-10-trocar-identidade.md). Spec: [2026-12-10-trocar-identidade.md](../../../docs/contexts/distribuicao-e-operacao/specs/2026-12-10-trocar-identidade.md). Grilling: [grilling.md](grilling.md).

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| 0. Registro, spec, plano e mudança de remoção total | `dcfc27fa` | — (documentação) |
| 1. Atribuição na catraca do upstream | `2142f730` (com a Tarefa 8) | — (só comentários) |
| 2. appId `com.dmzbot.app` | `069c87ad` | `server/local-computer.test.ts`, `electron/cua-linux-runtime.test.mjs` e os testes de instalação de app (`app-install*`, `local-app-windows`, `screen-status`) passaram a esperar `com.dmzbot.app` |
| 3. Protocolo `dmzbot://` sem alias | `0e08a5c3` | `electron/app-link.node-test.mjs` com o caso novo: `openmausbot://` é ignorado; mais os testes de link de chat, nuvem, organização, time, pareamento e interface |
| 4. Bonjour `_dmzbot._tcp` | `b4f7484c` | `companion/test/mdns.test.ts`, `endpoints`, `control`, `proxy`, `shared/pairing-link.test.ts` e `src/lib/companion-pairing.test.ts` |
| 5. Pacote, comando e Linux `dmzbot` | `c5c85475` | `scripts/build-npm-package*`, `server/browser/chrome/host-setup.test.ts`, `scripts/linux-after-install.test.mjs`, os testes de CLI e os de catálogo |
| 6. Serviços, rótulos e partições | `a95ffcdd` | `server/service-unit.test.ts`, `service-cli`, `sentinel/cli`, `index-12`, `scripts/testing/podman-installer.test.ts` e `electron/server-install-plan.node-test.mjs` |
| 7. Restos da busca: `serverInfo` dos MCPs e serviço no e2e | `99d630b3` | 6 testes ainda esperavam o `serverInfo` antigo depois da Tarefa 6 (`harness-mcp-proxy` ×3, `lent-mcp`, `vps-computer-rpc`, `own-mcp-http`). Com os testes de `connector-proxy`, `agents-proxy`, `mcp-server` e `headless/main` esperando `dmzbot-*`: 9 falhas; depois da troca, 10 arquivos e 582 testes aprovados |
| 8. Documentação, charter e catraca do upstream | `2142f730` | — (documentação); `upstream-ref-ratchet`, `comment-history`, `verification-docs` e `analytics-docs` aprovados |
| Gate: restos achados pela suíte | `ac1a9bc7`, `306a946b` | No gate sobre `2142f730`: `vps-computer.test.ts` (regex `com\.openmausbot\.environment`), `deploy-update.test.ts` (Docker falso reconhecia só `openmausbot doctor`), `host-setup.test.ts` (executável falso `openmausbot`) e 4 casos de `server-install-plan.node-test.mjs` (npm falso com `openmausbot@*` e `node_modules/openmausbot`). Corrigidos e aprovados sozinhos na cópia Linux. No mesmo commit, sem teste no gate: `deploy/update-npm.sh` (`package_dir` e `cli`), o e2e dele e os verificadores do pacote Linux |
| Ledger, relatório e registro | este commit | — |

As Tarefas 2 a 6 foram feitas em sessão anterior; o registro de cada falha inicial ficou naquela sessão, e esta tabela lista os testes que cada commit atualizou.
