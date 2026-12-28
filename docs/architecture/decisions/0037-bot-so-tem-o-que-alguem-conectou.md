# ADR 0037 — O bot só tem o que alguém conectou

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-28 |
| Escopo | plataforma |
| Mudanças | 2026-12-27-89 |
| Complementa | [ADR 0014](0014-modelo-da-organizacao.md), [ADR 0021](0021-mandato-das-automacoes.md) e [ADR 0025](0025-catalogo-de-recursos-e-enderecos-internos.md) |

Aceita em 2026-12-28 com a [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-27-bot-com-o-minimo-e-conexoes.md), aprovada pelo Chefe por [delegação do usuário](../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), a partir da Q13 do [grilling do Studio](../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md). O usuário decidiu os cinco pontos que faltavam (P1, P5, P7, P8 e P9) em 2026-12-28, como recomendados. **Citação** (repassada pelo Chefe): “Prossiga com as recomendações”.

## Contexto e problema

Num bot, limite ausente quer dizer liberado. Por isso ele nasce com todas as capacidades, o navegador e um computador automático, sem ninguém ter pedido. A capacidade que o produto ganha depois aparece em todos os bots. Quem quer um bot restrito precisa lembrar de desligar, e o que nunca foi pedido não se distingue do que alguém fechou de propósito.

## Decisão

1. **São três conceitos, e cada um tem o seu lugar.** *Conexão* diz “este bot tem isto”. *Limite* diz “este bot não pode isto”. *Concessão* (ADR 0025) diz “este recurso da empresa é deste bot, do grupo ou de todos”.
2. **Conexão ausente quer dizer que não tem.** É o contrário do limite, em que ausente é liberado. Lista ausente, vazia ou ilegível é a mesma coisa: só o mínimo, que é memória, conversas, cartões e o pedido de conexão. Há um regime só, sem bot “anterior” à regra.
3. **O alcance é conexão ∩ limites ∩ o que a instalação e o motor têm.** O limite sempre vence. Conectar não tira limite, e nascer sem uma conexão não é limite posto por alguém.
4. **A lista é fechada:** capacidades do catálogo, navegador e computador. Capacidade nova do produto só chega ao bot quando alguém a conecta. Servidores MCP e apps continuam por concessão e não entram nela.
5. **Uma função única** diz o que o bot tem, e todo leitor passa por ela.
6. **Só a criação, a restauração de um backup e as operações de conectar e desconectar gravam a lista,** com a mesma conferência de permissão no servidor. Texto de bot, modelo ou pacote pede; nunca conecta.
7. **Grupo não conecta capacidade, navegador nem computador** (ADR 0014, Q276 e Q704). Traz o que já se concede a ele.
8. **Um turno sem pessoa não conecta nada a um bot que já existe,** nem com “Dar acesso” no mandato (ADR 0021). A um bot que ele cria, só dá conexão além do mínimo com “Dar acesso”.

## Alternativas

- **Gravar o mínimo como limites, com tudo desligado:** a capacidade nova do produto nasceria ligada nesses bots, e o mínimo se confundiria com o limite de quem gerencia, que o dono não desfaz.
- **Manter como estão os bots sem a lista:** dois regimes para sempre, e todo leitor teria de tratar os dois. Só serviria a dado antigo, e não há instalação em produção.
- **Tratar capacidade como concessão da ADR 0025:** a concessão é da empresa e exige `connectors.manage`. Uma capacidade do produto não é recurso de ninguém.

## Consequências

- **Benefícios:** o que o bot tem é o que se vê no mapa; o pedido ao modelo fica menor; capacidade nova não se espalha sozinha.
- **Custos:** um conceito a mais para explicar. Todo teste que cria um bot e usa uma ferramenta passa a dizer qual.
- **Mudança para quem usa:** o bot novo faz menos até alguém conectar. Ele diz o que falta, e modelos trazem listas prontas.
- **Riscos:** um leitor que escape da função única. Uma catraca recusa leitura direta nova, e um teste lê o que foi enviado ao motor.
- **Contextos afetados:** Provedores e ferramentas, Servidor e conversas, Identidade e acesso, Interface e desktop.

## Migração e verificação

- Sem migração. O campo entra antes e não muda nada até a virada (T14 do [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-27-bot-com-o-minimo-e-conexoes.md)). A partir dela, todo bot tem só o mínimo e o que está na lista.
- Evidências: um teste por célula da tabela “quem pode”; a lista enviada ao motor em cada caminho de criação; capacidade fictícia posta no catálogo não aparece em bot nenhum.
