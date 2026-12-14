# Ledger — 2026-12-13-05 Autoridade e rede dos agentes no modo servidor

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-13-autoridade-dos-agentes.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-13-autoridade-dos-agentes.md) · [Grilling](grilling.md) · [ADR 0012](../../../docs/architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) · [Decisões](../../../docs/changes/decisions.md#plano-da-05) · [Paralelismo com a 14-12](../../../docs/changes/decisions.md#paralelo-da-05)

Branches: `dev/2026-12-13-05-autoridade-dos-agentes` (trilha A, servidor), `-interface` (trilha B) e `-caixa` (trilha C), as duas últimas só locais. Push, PR e merge são do orquestrador, que revisa cada commit antes da tarefa seguinte.

## Tarefas

| Tarefa | Trilha | Estado | Commit | Teste que falhou primeiro / revisão do orquestrador |
| --- | --- | --- | --- | --- |
| 0 base | A | feita, aguarda revisão | `f8bb0d7484` e este commit | Sem código. Ver “Base”. |
| 1 inventário | A | pendente | | |
| 2 autoridade do turno | A | pendente; só depois do merge da 2026-12-14-12 | | |
| 3 regra `turn`, tabela das rotas internas e catraca | A | pendente | | |
| 4 fim da confiança `service` e do loopback | A | pendente | | |
| 5 recusa por falta de permissão e grupo `agents` da Auditoria | A | pendente | | |
| 6 nível “perguntar” | A | pendente | | |
| 7 chave “age como o dono” e as quatro checagens `admin` | A | pendente | | |
| 8 leitura de conversas pelo agente | A | pendente | | |
| 9 runtime externo | A | pendente | | |
| 10 rotinas e webhooks com autor | A | pendente | | |
| 11 recusa de partida e gancho de build de teste | C | pendente | | |
| 12 declaração de credencial por driver e catraca das credenciais | C | pendente | | |
| 13 todo processo de bot pela caixa | C | pendente | | |
| 14 bloqueios fixos e busca única de URL | C | pendente | | |
| 15 política de rede, registro de destinos e lista por bot | C | pendente | | |
| 16 ligação da partida, das instâncias e do login por assinatura | A | pendente | | |
| 17 rotas da rede, conectores `off` e Auditoria da rede | A | pendente | | |
| 18 interface da rede dos agentes | B | pendente | | |
| 19 interface da instância recusada, do item pausado, do aviso, da chave e galeria | B | pendente | | |
| 20 e2e do modo servidor e catraca final | A | pendente | | |
| 21 conferência na tela | A | pendente | | |
| 22 documentos | A | pendente | | |
| 23 fechamento | A, orquestrador | pendente | | |

## Base

Em 2026-12-14, no Windows.

- **2026-12-13-04:** `entregue` na `main`, e o merge dela, `f6083ff522`, é ancestral da `main` local.
- **Merge da `main` local:** `f8bb0d7484`, com a `main` em `fd82dd317a`. O pedido citava `2d7a4da33f`; a diferença é só a entrada `paralelo-da-05` em `docs/changes/decisions.md`. A 2026-12-14-12 não está na base.
- **Conflitos, só de documentação:** em `docs/changes/README.md`, as linhas da 04 e da 06 são as da `main`, e a da 05 é a da branch, `em andamento`, que já tinha todos os links da outra. Em `docs/architecture/decisions/README.md`, ficaram a 0011 e a 0012, nessa ordem.
- **Dependências:** `pnpm install --frozen-lockfile`, saída 0.
- **Âncoras do plano:** todas existem.

| Âncora | Onde |
| --- | --- |
| `PER_PERSON` | `server/index.ts:699` |
| `personKeyOf` | `server/person-key.ts:8` |
| `managersOfBots` | `server/identity/people-directory.ts:46` |
| `botOwner` | `shared/bot-owner.ts:19` |
| `InternalCapability` | `server/index.ts:1585` |
| `EXTERNAL_RUNTIME_GENERATION` | `server/index.ts:1626` |
| `externalRuntimeMayCall` | `server/index.ts:1628` |
| `mintInternalCapability` | `server/index.ts:1678` |
| `SERVICE_ALLOW` | `server/request-auth.ts:80` |
| `row(ALL, "/api/internal/*", "service"` | `server/identity/route-permissions.ts:383` |
| `openCredentialBroker` | `server/bot-box/broker.ts:133` |
| `BoxRequiredError` | `server/bot-box/box.ts:239` |

- **Catraca de tamanho:** `server/index.ts` tem limite de 14.915 linhas e está com 14.876, folga de 39.
- **`REMAINING` do escopo `admin`:** 55 checagens em 33 arquivos. Citam a 05: duas das dez de `server/index.ts`, uma das duas de `server/routes/bot-messages.ts` e a de `server/routes/threads.ts`, as quatro da Tarefa 7.
- **Bateria da Tarefa 0**, com `--maxWorkers=2`: saída 0; 43 arquivos aprovados e 1 pulado; 518 testes aprovados e 17 pulados. Os pulados não rodam no Windows: 10 de `server/bot-box/egress-gate.test.ts` (o arquivo inteiro), 6 de `server/bot-box/broker.test.ts` e 1 de `server/identity/db.test.ts`. Ficam para o CI.
