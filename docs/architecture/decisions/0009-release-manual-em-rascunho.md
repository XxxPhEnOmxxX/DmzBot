# ADR 0009 — Release por disparo manual, em rascunho, e imagem só com o repositório privado

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): o item 3 da decisão (o que a release leva): o instalador do Windows é o do desktop cliente, sem servidor. O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-13 |
| Escopo | Distribuição e operação |
| Mudança | 2026-12-13-02 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-13-02-primeira-release/grilling.md), Q1 a Q12 · [spec](../../contexts/distribuicao-e-operacao/specs/2026-12-13-primeira-release.md) |

## Contexto e problema

O `release.yml` herdado do projeto de origem disparava sozinho no push de uma versão nova na `main`, construía macOS, Windows e Linux com segredos da Apple, podia publicar direto e espelhava cada release no repositório `dmzbot-releases`. O `docker.yml` publicava a imagem do servidor no GHCR a cada push na `main`, com a tag `latest`. O DmzBot não tem esses segredos, não tem espelho e, por enquanto, tem o repositório público para usar a cota grátis do Actions: uma imagem publicada agora ficaria pública.

## Decisão

1. `Release` só roda por `workflow_dispatch` e só deixa um rascunho de pré-lançamento `v<versão>`, sem tag. Ninguém publica pelo workflow; a tag nasce quando uma pessoa publica o rascunho no GitHub.
2. O rascunho exige, do mesmo commit: o CI verde em todos os shards do Linux (`scripts/release-ci.mjs`; os de Windows e macOS, quando rodaram, também precisam passar), o instalador do Windows construído e testado, a imagem do servidor construída e testada, e as notas em `docs/releases/<versão>.md`.
3. A release leva só o instalador do Windows (`DmzBot-<versão>-setup.exe`, `DmzBot-setup.exe`) e `SHA256SUMS.txt`. Saem o macOS, o Linux desktop, o npm e o espelho `dmzbot-releases` (`sync-published-release.yml`). Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §2.5): o instalador do Windows é só o cliente, sem servidor, motor de navegador, `cloudflared`, CUA nem Speech, e é a única coisa publicada além do `SHA256SUMS.txt`; a imagem do servidor segue pelo item 5.
4. O instalador não tem `app-update.yml`: a origem de atualização continua `none`. O artefato do Actions dura 1 dia.
5. `docker.yml` publica só em `release: published`, só `linux/amd64`, com as tags `v<versão>` e `sha-<commit>`, sem `latest`. Antes do login no GHCR, ele lê a visibilidade do repositório e falha se não for privado ou se a leitura falhar.

## Alternativas

- **Manter o disparo pelo push da versão.** Rejeitada: uma mudança de `package.json` não deve, sozinha, construir e expor um instalador.
- **Publicar a release pelo workflow.** Rejeitada: com o repositório público, publicar é decisão do usuário, depois de torná-lo privado.
- **Exigir o CI de Windows e macOS.** Rejeitada: o CI do fork não roda esses shards em todo push, e o instalador do Windows já é testado no próprio `Release`.

## Consequências

- Um push na `main` não gera release nem imagem.
- A trava protege a imagem, não o instalador: o GitHub ainda deixa publicar o rascunho pela tela. O [guia de release](../../releasing.md) manda tornar o repositório privado antes.
- O job de publicação da imagem só roda de verdade depois que o repositório ficar privado; até lá, só a trava e a construção são provadas.
- `promote-stable.yml` ainda espera `linux/arm64` e não é usado até haver canal de atualização (mudança 2026-12-12-06).

## Migração e verificação

Sem migração de dados. `scripts/ci-workflow.test.ts`, `scripts/docker-image.test.ts` e `scripts/release-ci.test.ts` fixam os itens 1 a 5. O primeiro `Release` na `main` depois do merge deve deixar o rascunho `v0.2.0` sem segredo configurado.
