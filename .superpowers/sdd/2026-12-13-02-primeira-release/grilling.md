# Grilling — Primeira release própria (2026-12-13)

Pedido do usuário: “Já podemos implementar release e tag também é o momento w”. Mudança 2026-12-13-02; relacionadas: 2026-12-12-21, 2026-12-13-03, 2026-12-12-06 e 2026-12-12-09. Todas as recomendações foram aceitas; na Q1 o usuário corrigiu a premissa.

## Fatos levantados

- O repositório não tem release, tag, segredo nem variável. O pacote `dmzbot` não existe no GHCR.
- Os workflows `Release`, `Docker image`, `npm package`, `Docs` e `Podman service` estão desativados no GitHub.
- `release.yml` dispara com mudança de versão na `main`, exige certificado e chaves da Apple, exige `RELEASES_PAT` para o espelho `dmzbot-releases` e despacha dois workflows que não existem mais (`connector-release.yml` e `relay-image.yml`).
- `release.yml` e `package-win.yml` exigem `app-update.yml`, que o build não gera desde a 2026-12-09-04 (`publish: null`).
- `scripts/release-ci.mjs` só aceita um commit com todos os shards de Linux, Windows e macOS. Windows e macOS estão desligados por decisão do usuário (ADR 0002).
- `docker.yml` publica a imagem `latest` a cada push na `main`, se for reativado como está.
- O GitHub documenta que um pacote criado por workflow com `GITHUB_TOKEN` herda a visibilidade do repositório; outra página diz que só as permissões são herdadas. Um pacote público não volta a ser privado.
- `server/data-format-released.json` aponta como última publicada a `0.1.199`, do projeto de origem.
- O token dos workflows não pode abrir PR neste repositório, então `prepare-release.yml` não conclui.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | **Correção do usuário:** o repositório “está publico só enquanto está em desenvolvimento para utilizar o github actions”. Não é distribuição pública. A release é um pré-lançamento. |
| Q2 | Versão `0.2.0`. |
| Q3 | Instalador do Windows e imagem do servidor. Linux desktop, macOS e npm ficam de fora. |
| Q4 | Imagem privada no GHCR. A credencial de cada VM é da 09. |
| Q5 | Só `amd64`. |
| Q6 | Instalador sem assinatura, com aviso nas notas. |
| Q7 | Disparo manual; o workflow monta um rascunho; o usuário revisa e publica. |
| Q8 | Remover o espelho `dmzbot-releases`. Tirar macOS e npm do `Release` e manter os scripts. |
| Q9 | Com o repositório público, a release fica em rascunho e a imagem não vai para o GHCR; o workflow recusa a publicação. A `v0.2.0` sai quando o repositório voltar a ser privado. |
| Q10 | Suíte completa no Linux. O instalador do Windows é construído e testado no próprio `Release`. |
| Q11 | Notas curtas em PT-BR, revisadas no PR que muda a versão. |
| Q12 | Os canais de atualização continuam desligados (06). Quem instala um servidor informa a imagem. |

## Fora do escopo

- Canais de atualização e `stable` (06).
- Assinatura do instalador e das imagens, SBOM e credencial das VMs (09).
- `deploy/e2e/update.sh` (13-03).
- Tornar o repositório privado e publicar a `v0.2.0`: são atos do usuário, depois da mudança.

## Confirmação

2026-12-13: “Sim, confirmo”, em resposta ao resumo do entendimento.
