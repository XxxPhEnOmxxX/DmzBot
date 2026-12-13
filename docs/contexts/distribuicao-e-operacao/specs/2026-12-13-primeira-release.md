# Spec — Primeira release própria

Mudança 2026-12-13-02 (feature). Grilling: [grilling.md](../../../../.superpowers/sdd/2026-12-13-02-primeira-release/grilling.md). Contexto: Distribuição e operação.

## Objetivo

Gerar, por disparo manual, a release `v0.2.0` do DmzBot em rascunho, com o instalador do Windows testado e a imagem do servidor testada, e impedir que a imagem seja publicada enquanto o repositório for público.

## Design

### Montagem (`release.yml`)

Só `workflow_dispatch`, sem opção de publicar. Jobs:

| Job | O que faz |
| --- | --- |
| `prepare` | Fixa o commit e a versão; recusa uma versão já publicada e uma versão sem arquivo de notas. |
| `ci` | Exige a suíte completa do Linux no commit (`scripts/release-ci.mjs`). |
| `windows` | Constrói o instalador NSIS e testa o servidor e o navegador empacotados. Exige que **não** exista `app-update.yml`. |
| `image` | Chama `docker.yml`: constrói a imagem `amd64` e prova servidor, UI, navegador e sandbox. Não publica. |
| `assemble` | Cria ou atualiza o rascunho `v<versão>`, marcado como pré-lançamento, com o instalador e `SHA256SUMS.txt`, e confere os bytes enviados. |

O rascunho não cria tag. A tag nasce quando o usuário publica o rascunho no GitHub.

### Publicação da imagem (`docker.yml`)

- O job `publish` roda só no evento `release: published`. O push na `main` deixa de publicar, e a tag `latest` deixa de existir.
- Antes do login no GHCR, um passo lê a visibilidade atual do repositório pela API e falha com mensagem clara se ele não for privado. A falha de leitura também impede a publicação.
- Plataforma `linux/amd64`; tags `v<versão>` e `sha-<commit>`. O job `arm64-smoke` sai.

### Gate de CI (`scripts/release-ci.mjs`)

"green" passa a significar todos os shards do Linux. Os shards de Windows e macOS, quando rodam, também precisam passar.

### Versão e notas

- `package.json` em `0.2.0`; `server/data-format-released.json` regravado sem a `0.1.199` do projeto de origem. `DATA_FORMAT` não muda.
- Notas em `docs/releases/0.2.0.md`, em PT-BR: o que é, como instalar o desktop e o servidor, o aviso do SmartScreen e a ausência de atualização automática.

### O que sai

- O espelho: `sync-published-release.yml` inteiro e as consultas a `dmzbot-releases` em `release.yml`, `prepare-release.yml` e no changelog de `apps/docs`.
- Os jobs de macOS e Linux desktop do `release.yml` e os despachos de npm, connector e relay. Os scripts e os workflows de pacote avulsos ficam.

### Decisão duradoura

ADR 0009: releases por disparo manual, em rascunho, com publicação da imagem só em repositório privado.

## Critérios observáveis

1. Um push na `main`, com ou sem mudança de versão, não dispara release nem publica imagem.
2. `Release` disparado na `main` termina verde e deixa um rascunho `v0.2.0` de pré-lançamento com `DmzBot-0.2.0-setup.exe`, `DmzBot-setup.exe` e `SHA256SUMS.txt`, sem segredo configurado.
3. Com o repositório público, nenhum pacote aparece no GHCR, e o job `publish` falharia antes do login.
4. Uma versão sem `docs/releases/<versão>.md` é recusada antes de construir.
5. Um commit com o CI do Linux vermelho ou incompleto não gera rascunho.
6. `git grep dmzbot-releases` só encontra registros históricos.
7. O instalador do rascunho instala e abre no Windows, e o app mostra a versão `0.2.0`.

## Fora do escopo

Canais de atualização e `stable` (06); assinaturas, SBOM e credencial das VMs (09); `deploy/e2e/update.sh` (13-03); tornar o repositório privado e publicar a `v0.2.0`.

## Riscos

- **Publicação manual com o repositório público.** O GitHub deixa o usuário publicar o rascunho pela tela. A trava protege a imagem, não o instalador. O guia de release avisa.
- **Artefatos do Actions.** Com o repositório público, o instalador pode ser baixado por usuários logados no GitHub enquanto durar o artefato. A retenção cai para 1 dia.
- **A publicação da imagem não é provada agora.** O job `publish` só roda de verdade depois que o repositório for privado. Até lá, só a trava e a construção são testadas.
- **Versão em testes.** Alguns testes citam `0.1.200`; os que dependem da versão atual mudam junto.
- **Conflito com a 19.** Ela altera `package.json`; o código desta mudança começa depois do merge dela.
