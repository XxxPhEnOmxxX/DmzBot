# Grilling — Desvincular as atualizações do OpenMausBot (2026-12-09)

Pedido do usuário: “Registrar o feed antes”, depois da análise que mostrou o app e o servidor buscando atualizações no repositório do OpenMausBot.

Mudança: 2026-12-09-04. Mudanças originadas ou relacionadas: 2026-12-09-05 a 2026-12-09-10 (registradas por outra sessão e adotadas) e 2026-12-09-11 (arquitetura multi-tenant). O usuário aceitou todas as recomendações, com resposta própria na Q5.

## Fatos levantados

- **Desktop.** `electron-builder.yml` grava no build um feed público do GitHub em `milind-soni/OpenMausBot`. O atualizador verifica 15 segundos depois de abrir e depois a cada hora. Há uma preferência do usuário (`autoUpdates`) que suspende a verificação automática, mas a verificação manual continua consultando o feed. Um feed ausente ou inacessível vira estado de erro na tela e nova tentativa na hora seguinte.
- **Servidor.** `server/update-check.ts` consulta o último release e o `stable.json` do upstream quando a interface pede. O cache é de uma hora. O resultado só notifica e sugere um comando de atualização por tipo de instalação, como `npm install -g openmausbot`. Não há chave para desligar.
- **VPS.** `deploy/install.sh` e `deploy/update.sh` têm imagem, scripts e releases do upstream fixos no código. `deploy/update.sh` só aceita imagens `ghcr.io/milind-soni/openmausbot`. `deploy/docker-compose.yml` aceita trocar a imagem por `OMB_IMAGE`. O update roda só a pedido, pelo runner do host.
- **Connector.** Só serve ao Cloud hospedado do upstream. Um servidor independente, que é o padrão, não usa connector.
- **Outras saídas ligadas por padrão.** Telemetria de uso e check-in diário no PostHog do upstream. Anúncios, notas de release, prompts de upgrade, flag de thread-rows, manifesto de modelos e biblioteca de times, todos baixados do GitHub do upstream.
- **Navegador de agentes no Windows.** O binário vem de um release do upstream, mas é verificado por SHA-256 fixo no código.
- **Repositório.** O repositório do DmzBot é privado. Releases de repositório privado não abrem sem token.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | A atualização automática fica desligada por enquanto, sem canal próprio. Cada versão é instalada à mão a partir de um build próprio. |
| Q2 | O connector fica fora da 04. Ele vai para a mudança 10. |
| Q3 | A marca (appId, nome do produto, diretório de dados, URLs de documentação) é mudança separada: a 09. |
| Q4 | Os workflows de `.github/` e o site `apps/docs` ficam fora da 04. |
| Q5 | **Escolha do usuário:** o DmzBot será multi-tenant, com clientes desktop, iOS e Android, e o macOS será só interface de interação. A solução ainda precisa de análise. |
| Q5b | A 04 só trava o servidor e o deploy em VPS contra o upstream. O canal próprio do servidor será definido pela arquitetura multi-tenant. |
| Q6 | A telemetria vira mudança própria e prioritária. Ela está coberta pelas mudanças 05 e 06. |
| Q7 | O conteúdo remoto do upstream fica desligado por padrão no código. Pela reconciliação de registro, o trabalho fica nas mudanças 06, 07 e 08, não na 04. |
| Q8 | A arquitetura multi-tenant é mudança própria, com grilling, ADR e spec: a 11. |
| Q9 | O build do desktop sai sem bloco de publicação. O atualizador fica no estado manual fixo, sem rede, sem erro e sem nova tentativa. Configurações → Atualizações informa que as atualizações são manuais. |
| Q10 | A origem das atualizações é uma configuração tipada única, compartilhada pelo desktop e pelo servidor, com as formas `nenhuma`, repositório GitHub ou URL própria. O valor atual é `nenhuma`. |
| Q11 | Com a origem `nenhuma`, `/api/updates/check` responde "atualização manual" sem fazer rede. A interface esconde o botão de atualizar o servidor e o comando sugerido. |
| Q12 | `deploy/install.sh`, `deploy/update.sh` e `deploy/docker-compose.yml` perdem as origens do upstream. Sem imagem explícita, eles param com uma mensagem clara. |
| Q13 | Um teste de guarda falha quando o código de runtime cita `milind-soni`. As ocorrências cobertas pelas mudanças 05 a 10 ficam numa lista de exceções que só encolhe. |
| Q14 | Não existe instalação do DmzBot em uso. A mudança não precisa de migração nem de aviso. |

## Fora do escopo

- Canal próprio e imagem própria do servidor (mudança 11).
- Telemetria (05 e 06).
- Conteúdo remoto, manifesto de modelos e binário do navegador (06 a 08).
- Marca e identidade (09).
- Nuvem, contas e connector (10).
- Workflows de `.github/` e o site `apps/docs`.

## Confirmação

Em 2026-12-09, depois do resumo do entendimento com escopo, exclusões e critérios de aceite, o usuário confirmou: “Confirmo”.
