# Relatório — 2026-12-12-14, valor `computer` e usuário `dmzbot`

## O que mudou

- **Valor gravado.** `runOn` aceita e grava `"computer"` ou `"cloud"`. A ferramenta dos bots mostra `run_on` com `["computer", "box"]`. `"maus"` é recusado, sem alias nem conversão.
- **Arquivo antigo de times.** A importação do GitHub lê `team.dmzbot.json` na raiz, e o índice da biblioteca exige o sufixo `.dmzbot.json`. `team.mausteam.json` não é mais lido.
- **Usuário Linux.** As imagens (`Dockerfile`, Podman, local) criam e usam `dmzbot`, com o mesmo uid 1001 no Podman. O supervisor do `cloud-home` usa o mesmo nome.
- **Nomes internos e documentação.** Variáveis, comentários e guias deixam de citar `maus`. Dois guias prometiam importar `.mausbackup.json`, nome que o código não trata; a promessa saiu.

## Critérios da spec

| Critério | Prova |
| --- | --- |
| 1. Sem `runOn`, grava `"computer"` | testes de rotinas, webhooks e gatilhos; na tela, rotina e webhook criados na fixture isolada gravaram `"computer"` em `routines.json` e `webhooks.json` |
| 2. `"maus"` recusado | testes de criação, pacotes, backup de time e ferramenta `trigger` |
| 3. `["computer", "box"]` | goldens do catálogo, regenerados |
| 4. Arquivos com `maus` não são sobrescritos | testes de `webhooks.json` e `app-triggers.json` |
| 5. `team.dmzbot.json` importado, `team.mausteam.json` não | `server/share-github.test.ts`, `server/team-library.test.ts` |
| 6. Imagem como `dmzbot` | ver “Imagem Docker” |
| 7. Gate | tabela do PR |
| 8. Sobras de `maus` | ver “Sobras” |

## Conferência na tela

Fixture isolada (motor falso, dados temporários, porta 20603). Ao reabrir em edição, a rotina mostra “Configuração atual do bot” selecionada e o webhook mostra “Este computador”. Sem erro no console nem no log do servidor.

## Imagem Docker: desvio do plano

O plano previa construir a imagem nesta máquina. O Docker Desktop foi fechado pelo usuário durante a execução e não foi religado. A prova veio do GitHub, no commit `c0569525a6`:

- **Server installer** ([execução 49075076365](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49075076365)), em Ubuntu 22.04 e 24.04: construiu a imagem `server` deste commit, instalou, esperou a saúde, fez backup e restauração, reiniciou, desinstalou e reinstalou sobre os dados mantidos. Falhou só no passo seguinte, ao baixar a imagem antiga `ghcr.io/xxxphenomxxx/dmzbot:v0.1.182` (`denied`), falha já conhecida.
- **browser driver S4**, do CI: rodou o estágio `runtime` com `--user dmzbot`.
- `scripts/docker-image.test.ts` exige `USER dmzbot` no estágio `server`. O comando `id -un` não foi executado na imagem `server`.

**Não provado em execução:** o estágio `cloud-home` e seu supervisor, e a imagem do Podman. Os dois têm só testes unitários. Os workflows “Docker image” e “Podman service”, que os exercitariam em parte, estão desativados no repositório.

## Testes

- **Linux (WSL), arquivos da tarefa 1:** 96 de 102 arquivos passaram e 1 foi pulado, com 8 processos. Os 5 que falharam estouraram o tempo: 4 passaram na repetição com 2 processos, e o de `routine-reliability` passa sozinho, no branch e na base.
- **Linux (WSL), tarefas 2 a 4:** 11 arquivos, 249 testes passaram e 1 foi pulado.
- **Windows, os 99 arquivos de teste tocados:** 2663 testes passaram, 46 foram pulados e 2 falharam. Nos dois (`server/cloud-lending.test.ts` e `server/share.test.ts`), o Windows nega a criação de links simbólicos (`EPERM`).
- **Windows, `pnpm test:packaged-server`:** passou.
- **Windows, `pnpm test:electron`:** 2627 passaram, 63 pulados e 4 falharam, também por `EPERM` em link simbólico. A mudança não toca `electron/`.

## Sobras de `maus`

| Grupo | Motivo |
| --- | --- |
| `third_party/openmausbot/` e quem a cita (`LICENSE`, `README.md`, `CONTRIBUTING.md`, `ROADMAP.md`, empacotadores, ADR 0001) | atribuição e licença |
| Testes com `maus` como nome de bot, pessoa, host ou pasta | dado de exemplo, fora do escopo |
| Testes que provam a recusa de `maus` e de `team.mausteam.json` | necessários |
| `scripts/gen-*`, `scripts/mascot-bodies/`, `src/mascot-preview.tsx` | geradores e prévia do mascote |
| `docs/superpowers/`, `docs/plans/`, `docs/bootstrap/`, `docs/contexts/`, `docs/changes/`, `.superpowers/` | documentos históricos e desta mudança |

## Risco aceito

Dados gravados com `maus` deixam de ser lidos: `webhooks.json` e `app-triggers.json` ficam ilegíveis e preservados. Não há instalação em uso. A exceção à regra de dados está em `docs/changes/decisions.md`.
