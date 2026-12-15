# Relatório — 2026-12-13-05 Autoridade e rede dos agentes no modo servidor (escopo reduzido)

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-13-autoridade-dos-agentes.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) · [Ledger](ledger.md) · [ADR 0012](../../../docs/architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) · [Q329](../../../docs/changes/decisions.md#q329-divisao-da-05)

## Resultado

Pela [Q329](../../../docs/changes/decisions.md#q329-divisao-da-05), esta mudança entrega o que já estava feito quando o modo local passou a sair antes do resto dela. A emenda está no topo da spec e do plano.

**Entregue:**

- **Trilha A, tarefas 0 a 4:**
  - base e inventário (`f8bb0d7484`, `2f1af5cc54`, `886e849592`, `54ec18f187`);
  - autoridade do turno pela interseção de pessoa, dono e configuração, com o bearer de sessão por pessoa do turno (`4a0d77346e`, `03f9a63db7`);
  - regra `turn` e permissão de cada rota interna (`1697fc1dcd`);
  - permissão exata pelo corpo (`877628590b`);
  - fim da confiança `service` e do loopback confiável no modo servidor (`e17bb4fdeb`).
- **Trilha C, tarefas 11 a 15:**
  - recusa de partida do modo servidor e gancho de build de teste (`1c4f706295`, `7ff3174b5e`);
  - declaração de credencial por driver e catraca das credenciais (`2440544d08`, `05f12e2f0a`, `071b9ab287`, `a85d5a2392`);
  - todo processo de bot pela caixa, com o navegador do modo servidor só pelo Chrome na caixa e o job `bot-box` no CI (`bebdeec329`, `a722d20284`, `c1d500ed04`, `30a9d12382`);
  - bloqueios fixos de rede e busca única de URL (`e5b59ce6b3`, `450024ecb9`, `a00e44ae91`);
  - política de rede, registro de destinos e lista por bot, com as correções do Code Review (`3968a03ec1`, `5a998e8fb1`).
  - A trilha C entrou na A pelo merge `f2d8e19c57`.
- **Ligação mínima da rede** ([#ligacao-minima-da-rede-na-05](../../../docs/changes/decisions.md#ligacao-minima-da-rede-na-05), `2649763d4e`):
  - No modo servidor, `server/index.ts` cria `server/host/agent-network.ts` e liga `botBox.governNetwork` e `browserEgress.configure` (`who` e `agentNetwork`).
  - A política vem de `config.json` (Livre por padrão), a lista `networkAllow` vem do bot, e os destinos alcançados no Livre vão para o registro em `agent-network-destinations/`, podado na partida.
  - A pessoa vem do `turn-actor`.
  - Sem essa ligação, o gate da caixa e o do navegador recusariam toda conexão no modo servidor.
  - No modo local nada muda.
- **Fechamento:**
  - o ledger com o escopo da Q329 (`ac033162fe`);
  - a `main` na branch (`239b741f12`);
  - dois e2e da trilha A na lista `RENDERER_TESTS_ELSEWHERE` do `ci-scope` (`2d8e829da5`; falhava já antes do merge da `main`).
  - as chaves `serverError.agents.*` e `serverError.browser.agentBrowserServerMode` nos catálogos (`bf50483e94`): o preflight do rascunho falhou em `sent-keys.test.ts` porque as entradas tinham ficado nos commits da trilha B. As seis `agents.*` vêm revisadas de `dcfbd5a4ff`; a do navegador usa o inglês de `AGENT_BROWSER_OFF` e um pt-BR novo.

**Foi para a 2026-12-14-28** (replanejada sem o modo local, depois da 2026-12-14-26):

- as tarefas 5 a 10: recusa por falta de permissão e grupo `agents` da Auditoria, nível “perguntar”, chave “age como o dono” e as checagens `admin`, leitura de conversas pelo agente, runtime externo, rotinas e webhooks com autor;
- da 16, o que não é a ligação mínima: a recusa de partida sem caixa, a ligação da caixa e do broker na partida, as instâncias recusadas e o login por assinatura `off`;
- a 17: as rotas `GET`/`PUT /api/agent-network` e `GET /api/agent-network/destinations`, os conectores de rede `off`, o `denied` para a Auditoria e `networkAllow` no fio;
- as tarefas 18 a 22 e as telas da trilha B (`dcfbd5a4ff`, `ea45ca97ab`, na branch `-interface`, só local).

Os módulos da caixa, do broker e da declaração de credencial entram prontos e testados, sem efeito na partida do modo servidor até a 14-28. A rede vale onde a ligação mínima a liga.

## Testes e gate

Gate local no Windows, no commit `2d8e829da5` (depois do merge da `main`), com `--maxWorkers=2`:

| Comando | Resultado |
| --- | --- |
| `pnpm typecheck` | saída 0 |
| `pnpm lint` | saída 0 |
| `pnpm i18n:check` | `pt-br.json: 100% (13780/13780)`, catálogos válidos |
| `pnpm exec vitest run` em 31 arquivos (lista abaixo) | 31 arquivos passam; 1277 testes passam, 32 pulados (só Linux), 0 falhas |

**Os 31 arquivos:**

- `request-auth`, `request-auth-identity` e `request-auth.e2e`;
- `identity/route-gate`, `identity/server-mode.e2e` e `identity/internal-routes.e2e`;
- `host/session-bearer.e2e`;
- as catracas de rotas (`identity-public-route`, `index-route`, `internal-route`, `route-permission`) e `file-size-ratchet`;
- da caixa: `bot-box/env`, `credential-ratchet`, `box` e `egress-gate`;
- do navegador: `browser/egress` (`gate`, `registry`, `policy`) e `browser/config`;
- `agent-network/policy` e `destinations-log`, `host/agent-network` e `host/browser`;
- `config`, `store`, `ci-workflow`, `ci-scope`, `clean-branches`, `routes/mcp-servers` e `locales/privacy-words`.

**Depois da correção dos catálogos** (`bf50483e94`):

- `pnpm i18n:check`: 13787/13787.
- Os Source guards do preflight, rodados localmente (`src/locales/` e as guardas de `scripts/testing`): 29 arquivos, 106 testes passam, 0 falhas.

**Verificação do Windows** (o `static` pediu `verify Windows locally (.github/workflows/ci.yml)`):

- `pnpm test:packaged-server` em `4ed1446103`: saída 0, os 8 smokes passam.
- Os e2e que a mudança toca (`session-bearer`, `authorization`, `internal-routes`, `server-mode`): 4 arquivos, 44 testes passam.
- A mudança não toca `electron/` nem o controle do computador.

**Antes do merge da `main`** (em `f2d8e19c57` e `2649763d4e`), a bateria comum às trilhas A e C passou nos dois pontos: 20 arquivos com 798 testes, e 24 arquivos com 892.

**Só o CI Linux prova:**

- os `*.linux.test.ts` (`credential-ratchet`, `fixed-blocks`, `server-mode-box` e `browser/chrome/launch`), pulados no Windows;
- o job `bot-box` (bubblewrap real, que falha se alguma suíte for pulada) e a caixa real com os bloqueios fixos e o Chrome na caixa;
- `server/cli-service-trust.e2e.test.ts`.

O gate canônico é a execução do `CI` no PR, com o label `full-ci`; o link e o resultado de cada job ficam no PR e na linha de estado do ledger.

## Conferência

Sem interface nesta entrega: as telas da trilha B foram para a 2026-12-14-28. A ligação da rede foi conferida pelos gates reais:

- a caixa, pelo pipe nomeado no Windows;
- o navegador, pela decisão que o `admit` do `BrowserEgress` pede;
- `identity/server-mode.e2e`, que sobe o servidor real no modo servidor.

## Desvios

Os desvios aceitos estão no [ledger](ledger.md#desvios-aceitos):

- `server/host/browser.ts` na ligação mínima;
- os arquivos novos `server/host/agent-network*`;
- a pasta `agent-network-destinations/`;
- os limites da verificação no Windows;
- o mapa `lastBot` sem limpeza;
- a [Q330](../../../docs/changes/decisions.md#q330-e-q331): o motor reinicia quando muda quem pede, aceito pelo usuário.

O escopo reduzido é a [Q329](../../../docs/changes/decisions.md#q329-divisao-da-05), do usuário.

**Achado aberto:** [#turno-com-trust-service](../../../docs/changes/decisions.md#turno-com-trust-service). O auth do turno ainda tem `trust: "service"` no modo servidor; isso já falha fechado, porque o turno nunca é tratado como dono. Fecha na 2026-12-14-26.

## Pendências

- O teste funcional do usuário, no ambiente funcional, com o modo servidor.
- A 2026-12-14-28, com o resto da 05.
- A 2026-12-14-26, que fecha o achado #turno-com-trust-service.
- O risco levado à 14-28: no Livre, o registro de destinos grava uma linha por conexão.
