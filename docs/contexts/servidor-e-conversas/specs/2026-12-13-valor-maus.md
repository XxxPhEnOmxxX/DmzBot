# Spec — Valor gravado `computer` e usuário Linux `dmzbot`

Mudança 2026-12-12-14 (feature). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-12-14-valor-maus/grilling.md). Toca Servidor e conversas, Provedores e ferramentas, Interface e desktop e Distribuição e operação.

## Objetivo

Tirar o nome `maus` do que o DmzBot grava, dos contratos e do usuário Linux das imagens antes da primeira instalação de cliente, quando a troca ainda não exige migração. O comportamento de rotinas, webhooks e gatilhos não muda.

## Design

| Item | Antes | Depois |
| --- | --- | --- |
| `RoutineRunOn` e os esquemas de `runOn` | `"maus" \| "cloud"` | `"computer" \| "cloud"` |
| Padrão quando `runOn` falta | `"maus"` | `"computer"` |
| `run_on` da ferramenta `trigger` | `maus`, `box` | `computer`, `box` (`cloud` continua aceito como `box`) |
| Usuário das imagens Docker e Podman | `maus` | `dmzbot` |
| `SERVICE_USER` em `server/cloud-home-start.ts` | `"maus"` | `"dmzbot"` |
| Arquivo antigo de times no GitHub e na biblioteca | `team.mausteam.json` | `team.dmzbot.json` |
| Conta de serviço nos guias de VPS | `maus`, `/home/maus` | `dmzbot`, `/home/dmzbot` |

- **`computer` como valor e como campo.** A rotina já tem o campo `computer`, que escolhe a máquina quando `runOn` é o computador do bot. O nome do campo não muda.
- **Valor antigo.** A API, a ferramenta, os pacotes e os backups recusam `maus` com o erro de validação que já existe. `webhooks.json` e `app-triggers.json` com `maus` ficam ilegíveis como com qualquer valor desconhecido: lista vazia, gravação recusada e arquivo preservado. `routines.json` não valida `runOn` na carga, e isso não muda.
- **Imagens.** A pasta do usuário continua `/data`. O UID 1001 continua fixo na imagem Podman. O usuário do túnel continua `dmz-tunnel`.
- **Leitura de pastas de time.** `readShareFolder` já aceita `*.dmzbot.json`, que cobre `team.dmzbot.json`, então a constante `LEGACY_MANIFEST` sai.
- **Versões.** `DATA_FORMAT` e as versões 1, 2 e 3 dos pacotes não mudam. A exceção à regra N/N-1 está em [decisions.md](../../../changes/decisions.md).

## Critérios observáveis

1. Rotina, webhook e gatilho criados sem `runOn` são gravados com `"computer"`.
2. `runOn: "maus"` é recusado na criação de rotina, webhook e gatilho, em pacotes e em backups de time; `run_on: "maus"` é recusado pela ferramenta `trigger`, sem criar pedido.
3. A lista de ferramentas enviada aos bots mostra `run_on` com `["computer", "box"]`.
4. Um `webhooks.json` e um `app-triggers.json` com `maus` não são sobrescritos.
5. Um repositório do GitHub com `team.dmzbot.json` na raiz é importado; com só `team.mausteam.json`, a resposta é que nada foi encontrado.
6. A imagem Docker `server` roda com `id -un` igual a `dmzbot`, grava em `/data` e responde em `/api/health`.
7. `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e os testes focados passam; o PR passa com `full-ci`, com a exceção registrada do "Server installer".
8. A busca por `maus`, sem diferenciar maiúsculas, só encontra o que está em Fora do escopo e a atribuição de `third_party/openmausbot`. O relatório lista cada grupo e o motivo.

## Fora do escopo

- `cloud` e `box`, e os textos das telas.
- Nomes de exemplo nos testes (bots `maus`, `maus-1`, `x.com/maus`, `/home/maus`).
- Geradores dos mascotes antigos e `src/mascot-preview.tsx` (2026-12-12-19).
- Documentos históricos: `docs/superpowers/`, `docs/plans/`, `docs/history/`, registros e specs de outras mudanças.
- Correção do "Server installer" (2026-12-12-21).

## Riscos

- **Troca a mais ou a menos nos testes.** `"maus"` é destino em uns e nome de bot em outros. A troca usa só o contexto de `runOn` e `run_on`; tipos e testes acusam o que faltar.
- **Somas das fixtures de pacotes.** `shared/package-fixtures/manifest.json` guarda o sha256 dos documentos e muda junto, de forma deliberada.
- **Imagem sem CI.** O workflow "Docker image" está desligado, então a prova da imagem é local.
- **Conflito com o PR #20.** Esperado só no registro de mudanças e em `decisions.md`.
