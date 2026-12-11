# Grilling — retirar as conexões com os serviços do OpenMausBot (2026-12-10)

Pedido do usuário: “Vamos iniciar essa mudança, vamos mapear todos os pontos do codigo que mencionam e dependem de serviços externos”, depois “Como eu estou aprimorando minha aplicação privada se eu remover todo tipo de conexão externa do openmaus bot vou perder algum funcionalidade relevante ?” e “Prossiga”.

Mudanças relacionadas: 2026-12-09-10 (esta), 2026-12-09-11 (arquitetura multi-tenant), 2026-12-10-01 (só pt-BR), 2026-12-10-04 (menções ao OpenMausBot), 2026-12-10-07 (retirar `enterprise/`), 2026-12-09-04 (atualizações desvinculadas).

Todas as recomendações foram aceitas, nas duas rodadas (“Todas recomendações”).

## Fatos levantados

O mapa completo, com arquivo e linha, está em [mapa.md](mapa.md). Em resumo:

- **Chamadas padrão no build empacotado:** o broker Composio `mcp.mausbot.com` (`electron/managed-composio.mjs:4`, registra a instalação; aceita ainda tokens de `openmausbot-composio.milindsoni201.workers.dev`), o control plane `accounts.openmausbot.com` (`electron/companion-account-service.mjs:53`, pareamento, push, túnel e login por e-mail sem SMTP) e o relatório @devs para `cloud.openmausbot.com` (`server/devs-report-send.ts:12`).
- **Travas de domínio:** a regex `relay[1-9][0-9]?\.openmausbot\.com` em `companion/src/e2e/descriptor.ts:9`, `electron/relay-token.mjs:12` e `packages/phone-protocol/src/pairing-link.ts:21`; as imagens `ghcr.io/milind-soni/*` no `connector/`; `*.mausbot.page` em `src/lib/page-open.ts:12` e `server/routes/published-apps.ts:22`; a conta Cloud do desktop só aceita `cloud.openmausbot.com` e o staging deles (`electron/cloud-account.mjs:11-13`).
- **Só no Cloud:** o Admin deles cria e assina o Cloud home e o Team Cloud; os serviços incluídos (`server/included-services.ts`), modelos hospedados, Postiz da nuvem e o relógio do Cloud (`server/cloud-clock.ts:21`) só existem lá.
- **Já travados pela 09-04:** os instaladores de VPS param sem imagem explícita.
- **O app do celular não está neste repositório:** aqui há só o protocolo (`packages/phone-protocol`) e o companion; o cliente do celular é o app do OpenMausBot nas lojas.
- **O Team Cloud depende do Admin** para ser criado, convidar pessoas e assinar pareamentos ([docs/team-cloud.md](../../../docs/team-cloud.md)).
- **Perda relevante sem substituto:** só o push no celular. Acesso de fora tem substituto (Tailscale ou domínio próprio); apps conectados, chave própria da Composio; login por e-mail, SMTP próprio; os serviços incluídos, chaves próprias.

## Decisões

| Q | Decisão |
| --- | --- |
| 1 | Trilha **remoção**, contexto Integrações e serviços auxiliares. Resumo: “Retirar as conexões com os serviços do OpenMausBot: relay, contas, push, broker Composio, Cloud e Admin, @devs, páginas `mausbot.page` e imagens do connector.” |
| 2 | **Retirar o código** que fala com os serviços do OpenMausBot, como na 07, em vez de só desligar. Dados locais (`phone-relay-key.json`, contas Cloud salvas, configurações e tokens da Composio) ficam intactos; apagá-los é mudança separada. |
| 3 | Cloud e Admin saem nesta mudança: conta Cloud do desktop, telas de compra e planos, serviços incluídos e connector. O boot recusa o modo Cloud home, como a 07 fez com o modo hospedado; o código que fica morto sai com a 11. |
| 4 | A 10 retira só os links e textos que levam a serviço ou funcionalidade retirada. Marca, documentação e links do repositório do criador ficam com a 04. |
| 5 | O servidor continua aceitando celulares pela rede local e pelo Tailscale (pareamento por QR e companion). Saem relay, push e endereço público automático. O lado do servidor fica para o app próprio que a 11 definir. |
| 6 | O @devs sai inteiro. Um destino próprio (issues do DmzBot) fica para outra mudança. |
| 7 | Recusar o modo Cloud no boot desliga também o Team Cloud. O código dele fica, morto, para a 11 avaliar como base do servidor central. |
| 8 | Apagar `relay/`, `cloudflare/control-plane/`, `cloudflare/composio-broker/`, `connector/` e os workflows que publicam esses serviços (`relay-image.yml`, `connector-release.yml` e os trechos do `docker.yml` da imagem do Cloud home). `companion/` fica. |
| 9 | Sem broker, conectar apps exige a chave própria da Composio; sem chave, a tela pede uma. Tokens do broker já salvos ficam como dado intacto. |
| 10 | O login por código de e-mail só existe com `OMB_SIGNIN_SMTP_URL`; sem SMTP, a opção some. O login por código de pareamento continua. |
| 11 | Saem o túnel `c-*.openmausbot.com`, o comando `login` da CLI e o push no celular. Acesso de fora pelo domínio próprio ou pelo Tailscale. |
| 12 | Sai a publicação de páginas em `*.mausbot.page`; fica a publicação pela conta Netlify do usuário. |
| 13 | Mesma regra da 07: retiradas puras não ganham teste de ausência. TDD onde o comportamento muda: o boot recusa o modo Cloud; Composio sem chave pede a chave; login por e-mail sem SMTP fica indisponível. Gate inteiro obrigatório. Registrar em `decisions.md`. |
| 14 | Atualizar os charters de Integrações e de Distribuição; apagar `docs/cloud-pro.md`, `docs/team-cloud.md`, `docs/phone-relay-server.md` e a parte de broker de `docs/composio.md`; acrescentar ao guia de hospedagem existente uma seção curta sobre acesso externo e apps conectados sem os serviços do OpenMausBot (Tailscale, domínio próprio, SMTP, chave da Composio). Sem guia novo. |
| 15 | Ordem 07 → (01 ∥ 10) → 04, registrada em `decisions.md`. A 10 roda em worktree próprio, em paralelo com a 01. |

## Fora do escopo

- Apagar dados locais ligados aos serviços retirados (chaves de relay, contas Cloud, tokens do broker): mudança separada, com alvo nomeado e backup conferido.
- Relay, push e servidor central próprios: 2026-12-09-11.
- Retirar o código morto do Cloud home e do Team Cloud: 2026-12-09-11.
- Marca, links de documentação, links do repositório do criador e `User-Agent`: 2026-12-10-04.
- Destino próprio para relatórios @devs.
- Serviços de terceiros neutros usados com conta própria (Composio direto, Boat, ElevenLabs, provedores de modelo, GitHub, Netlify).

## Confirmação

2026-12-10: “Confirmo”.
