# Registro de mudanças

Índice do que está aberto, em andamento, entregue e verificado. As regras estão no [`AGENTS.md`](../../AGENTS.md). Decisões de ordem, delegações e marcações em lote ficam em [`decisions.md`](decisions.md), não aqui.

## Como usar

- **Uma linha por mudança**, com o id `AAAA-MM-DD-NN` do dia em que foi registrada.
- **Trilha:** `correção`, `ajuste`, `feature` ou `remoção`. O agente propõe; o usuário confirma.
- **Contexto:** o contexto ou módulo principal; os demais tocados entram no resumo. Use `plataforma` para o que não é de nenhum contexto (harness, infraestrutura, testes transversais).
- **Estado:** `aberta` → `em andamento` → `entregue` → `verificada`; `entregue` só com o `CI` verde na última execução do PR e o merge feito a pedido do usuário. `descartada` encerra uma mudança que não será feita.
- **Registro:** o link do pull request e o hash do merge (gravados no commit pós-merge); em feature e remoção, também os links da spec e do plano. Branch, PR e handoff seguem [`pull-requests.md`](pull-requests.md).
- O resumo cabe numa frase. Este arquivo não tem texto narrativo.

| Id | Trilha | Contexto | Resumo | Estado | Registro |
| -- | ------ | -------- | ------ | ------ | -------- |
| 2026-12-09-01 | ajuste | Interface e desktop | Remover da tela Sobre a menção à licença Apache 2.0 e o link para ela. | entregue | `76be2af` |
| 2026-12-09-03 | ajuste | plataforma | Criar os charters das 5 áreas do roadmap, mapeando arquivos, pontos de entrada, eventos e dados de cada uma. | entregue | `5367a2b` |
| 2026-12-09-04 | feature | Distribuição e operação | Desvincular do OpenMausBot os canais de atualização do desktop, do servidor e do deploy em VPS. | entregue | `f4ce0fe` · [spec](../contexts/distribuicao-e-operacao/specs/2026-12-09-desvincular-atualizacoes.md) · [plano](../contexts/distribuicao-e-operacao/plans/2026-12-09-desvincular-atualizacoes.md) · [relatório](../../.superpowers/sdd/2026-12-09-04-desvincular-atualizacoes/report.md) |
| 2026-12-09-05 | ajuste | Interface e desktop | Parar de enviar telemetria ao PostHog do OpenMausBot pelo desktop e pela interface. | entregue | `b7dbd3a` |
| 2026-12-09-06 | ajuste | Servidor e conversas | Desvincular do OpenMausBot o check-in diário no PostHog, a flag remota de thread-rows e a biblioteca de times. | entregue | `604e7f4` |
| 2026-12-09-07 | ajuste | Distribuição e operação | Desvincular do repositório do OpenMausBot os anúncios, prompts de upgrade e notas de versão buscados pelo servidor. | entregue | `2252487` |
| 2026-12-09-08 | ajuste | Provedores e ferramentas | Desvincular do repositório do OpenMausBot o manifesto de modelos e o binário Windows do motor de navegador. | entregue | `bfb88d4` |
| 2026-12-09-09 | feature | Distribuição e operação | Trocar a identidade herdada do OpenMausBot: appId, protocolo de deep link, nome do pacote e serviço Bonjour. | entregue | `306a946b` · [spec](../contexts/distribuicao-e-operacao/specs/2026-12-10-trocar-identidade.md) · [plano](../contexts/distribuicao-e-operacao/plans/2026-12-10-trocar-identidade.md) · [relatório](../../.superpowers/sdd/2026-12-09-09-trocar-identidade/report.md) |
| 2026-12-09-10 | remoção | Integrações e serviços auxiliares | Retirar as conexões com os serviços do OpenMausBot: relay, contas, push, broker Composio, Cloud e Admin, @devs, páginas `mausbot.page` e imagens do connector. | entregue | [spec](../contexts/integracoes-e-servicos/specs/2026-12-10-retirar-servicos-openmausbot.md) · [plano](../contexts/integracoes-e-servicos/plans/2026-12-10-retirar-servicos-openmausbot.md) · [relatório](../../.superpowers/sdd/2026-12-09-10-retirar-servicos/report.md) · merge `56018259fa` |
| 2026-12-09-11 | feature | plataforma | Analisar e definir a arquitetura multi-tenant, com servidor central e clientes desktop, iOS, Android e macOS só como interface. | aberta | |
| 2026-12-10-01 | remoção | Interface e desktop | Deixar a interface só em português do Brasil, com o inglês só como catálogo-base e sem os outros 17 idiomas. | aberta | |
| 2026-12-10-02 | correção | plataforma | Corrigir os 9 arquivos de teste que já falhavam antes da 04 na cópia Linux, entre eles `hosted-access`, `deepseek-usage` e `verification-docs`. | entregue | `512b805a` · `6e4de2d1` · `455b8ed6` · `verification-docs`, `hosted-access`, `hosted-models-api`, `duration-sequencer` e `worker-port` passam com a `enterprise/` da 2026-12-10-04; `SettingsModal.keys` não falhou de novo |
| 2026-12-10-03 | ajuste | Integrações e serviços auxiliares | Desvincular do repositório `openmausbot-teams` o envio de templates à comunidade (`COMMUNITY_UPLOAD_URL` e `COMMUNITY_REPOSITORY_URL`). | entregue | `14e2b43a` · sem repositório da comunidade, conforme a decisão de 2026-12-10 |
| 2026-12-10-04 | feature | plataforma | Remover todas as menções restantes ao OpenMausBot, ao MausBot, a `OMB` e ao criador (marca, diretório de dados, `OMB_` → `DMZ_`, pacotes, nomes de arquivo, docs, links de suporte e nomes em testes), fora `third_party/openmausbot/`, a linha do `LICENSE` que aponta para ele e os domínios e serviços da 10; roda depois da 07 e da 01. | aberta | |
| 2026-12-10-05 | ajuste | Distribuição e operação | Copiar a pasta `enterprise/` do commit `edecb2c` do OpenMausBot com a licença original. | entregue | `2e602c26` · idêntica ao `edecb2c`, arquivo por arquivo |
| 2026-12-10-06 | ajuste | Distribuição e operação | Tornar o DmzBot proprietário da Mega Dmz, com a Apache 2.0 e o `NOTICE` do OpenMausBot só como atribuição em `third_party/openmausbot/`. | entregue | `6987897b` |
| 2026-12-10-07 | remoção | Distribuição e operação | Retirar a `enterprise/` do OpenMausBot e deixar `admin`, `billing`, `budgets` e `whitelabel` ativos por padrão no núcleo, sem chave de licença; sai o login no workspace hospedado pelo portal. | em andamento | [spec](../contexts/distribuicao-e-operacao/specs/2026-12-10-retirar-enterprise.md) · [plano](../contexts/distribuicao-e-operacao/plans/2026-12-10-retirar-enterprise.md) |
| 2026-12-11-01 | feature | Integrações e serviços auxiliares | Automações disparadas por eventos de apps (e-mail novo, mensagem no Slack, negócio no HubSpot) com a chave própria da Composio; hoje ficam indisponíveis, porque dependiam do serviço retirado na 2026-12-09-10. | aberta | |
| 2026-12-11-02 | ajuste | plataforma | Trabalhar com uma branch e um pull request por mudança, com o GitHub Actions como gate e os disparos caros desligados por variável no repositório privado. | em andamento | `caebc3d6` · `43fdb0dc` · `f023579e` · [ADR 0002](../architecture/decisions/0002-pr-por-mudanca-com-ci.md) · [relatório](../../.superpowers/sdd/2026-12-11-02-pr-por-mudanca/report.md) · [PR #1](https://github.com/XxxPhEnOmxxX/DmzBot/pull/1) |
| 2026-12-11-06 | correção | Distribuição e operação | Fazer o e2e do Podman (`deploy/e2e/podman.sh`) rodar sobre uma imagem que tenha o comando `dmzbot`, em vez da imagem publicada do OpenMausBot. | aberta | |
