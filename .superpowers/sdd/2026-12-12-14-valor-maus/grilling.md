# Grilling — valor gravado e usuário Linux `maus` (2026-12-13)

Pedido do usuário: “Sim, comece”, em resposta a “Começo o grilling da 2026-12-12-14?”. Mudanças relacionadas: 2026-12-12-08 e 2026-12-12-09 (vêm depois desta), 2026-12-12-21 (falha do "Server installer") e 2026-12-12-19 (retira os mascotes antigos). O usuário aceitou as recomendações, salvo na Q3.

## Fatos levantados

- **Valor `runOn`:** `maus` roda a rotina com o modelo do bot no computador configurado para ele, inclusive VPS; `cloud` usa o computador Boat. Aparece em rotinas, webhooks, gatilhos de apps, cartões de pedido, envio para a nuvem, padrões de bot novo, pacotes e backups de time. A ferramenta `trigger` expõe `run_on` com `maus` e `box`.
- **Leitura estrita:** `server/webhooks.ts` e `server/app-triggers.ts` validam o arquivo inteiro. Um valor desconhecido torna o arquivo ilegível: a lista fica vazia e as gravações são recusadas, sem apagar o arquivo. `server/routine-load.ts` não valida o `runOn` gravado.
- **Alcance:** cerca de 40 arquivos de produto e fixtures e 87 de teste usam o valor. As demais ocorrências de `maus` nos testes são nomes de exemplo (bots, `x.com/maus`, caminhos).
- **Usuário Linux:** `Dockerfile`, `deploy/podman/Containerfile`, `deploy/local/Dockerfile`, `server/cloud-home-start.ts` (`SERVICE_USER`), `ci.yml`, `docker.yml`, `deploy/e2e/` e os guias de VPS. O instalador Podman pergunta o UID à imagem. A pasta do usuário é `/data`.
- **`team.mausteam.json`:** formato antigo, só de importação. `readShareFolder` já aceita qualquer `*.dmzbot.json`.
- **Workflows:** "Docker image" e "Podman service" estão desligados no GitHub. "Server installer" roda quando o `Dockerfile` ou `deploy/e2e/` mudam e falha por causa da 2026-12-12-21.
- **Sobreposição com o PR #20:** nenhum arquivo que contém o valor; `src/mascot-preview.tsx` contém a palavra num rótulo.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | O valor gravado passa a ser `computer`. |
| Q2 | O usuário Linux passa a ser `dmzbot`, com o UID 1001 na imagem Podman e a pasta `/data` mantidos. Nos guias de VPS, `/home/maus` vira `/home/dmzbot`. |
| Q3 | **Escolha do usuário:** sem conversão de dados, “pois não tem instalação em funcionamento”. O código só aceita o valor novo. |
| Q4 | Exceção, só nesta mudança, à regra de que a versão N-1 lê o que a N grava. |
| Q5 | Entram também o `team.mausteam.json` e os nomes e comentários de produto. Os nomes de exemplo nos testes ficam. |
| Q6 | `team.mausteam.json` vira `team.dmzbot.json`, inclusive na biblioteca de times. |
| Q7 | Sem mensagem própria para o valor antigo e sem mudar as versões do formato de dados e dos pacotes. |
| Q8 | Prova: testes escritos antes do código, imagem Docker construída e executada na máquina e busca final por `maus` com o motivo de cada sobra. Sem teste permanente que proíba a palavra. |
| Q9 | O "Server installer" vermelho é aceito só neste PR e só pela falha `denied` ao baixar `v0.1.182`. Outra falha nele é corrigida antes do merge. |

## Fora do escopo

- `cloud` e `box`, e os textos das telas.
- Nomes de exemplo nos testes.
- Geradores dos mascotes antigos (`scripts/gen-*-bodies.ts`, `scripts/mascot-bodies/`) e `src/mascot-preview.tsx`, da 2026-12-12-19.
- Documentos históricos: `docs/superpowers/`, `docs/plans/`, registros em `docs/changes/` e `.superpowers/`.
- A correção do "Server installer" (2026-12-12-21).

## Confirmação

2026-12-13: “Q3 não existe pois não tem instalação em funcionamento. Restante todas recomendações”, na rodada 1; “Todas as recomendações”, na rodada 2; e “Sim, confirmo”, sobre o resumo do entendimento.
