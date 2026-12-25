# ADR 0027 — Quem vê o conteúdo de cada automação

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-24 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-10; 2026-12-14-28 (acompanhamento e mandato); 2026-12-13-11 (responsável de grupo) |
| Emenda | [decisão de 2026-12-17-46](../../changes/decisions.md#rotina-so-do-autor-na-lista), que entregava as instruções a quem tem `bots.manage` |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-13-10-visibilidade-das-automacoes/grilling.md) |
| Spec e plano | [spec](../../contexts/servidor-e-conversas/specs/2026-12-24-visibilidade-das-automacoes.md) · [plano](../../contexts/servidor-e-conversas/plans/2026-12-24-visibilidade-das-automacoes.md) |

As escolhas de produto (Q758, Q760 a Q762) foram confirmadas pelo usuário em 2026-12-24. Aceita em 2026-12-24, com a aprovação da spec e do plano pelo usuário.

## Contexto e problema

Rotina, webhook e evento de app têm um autor e agem por ele. Quem gerencia o bot precisa saber o que roda nele, pausar e assumir, mas hoje recebe também o texto das instruções, que pode carregar dado de qualquer negócio, inclusive de uma sala que essa pessoa não lê. O acompanhamento das automações (ADR 0021) e os responsáveis de grupo ([ADR 0014](0014-modelo-da-organizacao.md)) criam mais leitores e mais caminhos; sem uma regra única, cada um decide de novo.

## Decisão

1. Para uma pessoa e uma automação há três níveis: **completo**, **resumo** e **nada**. Uma função só os decide, e todo caminho de leitura a consulta.
2. **Completo:** o autor. Na meta e no webhook de sala, também quem lê a sala.
3. **Resumo:** quem gerencia o bot (`bots.manage` e, com os grupos, o responsável), na automação de outra pessoa criada na tela, no webhook e no evento de app, também quando os resultados vão à conversa privada do autor. O resumo é uma lista do que entra: nome, bot, tipo, quando roda, estado, contagens e autor. Campo novo nasce fora.
4. **Nada:** os demais; a automação nascida na conversa privada de outra pessoa; a nascida numa sala que a pessoa não lê; a do DmzBot próprio de outra pessoa, como hoje.
5. Ler o conteúdo de uma automação alheia exige **assumi-la**: ato explícito, na tela ou pela conversa com confirmação, registrado na Auditoria e avisado ao autor anterior. Quem assume dá o próprio mandato (ADR 0021). As execuções anteriores não vêm junto.
6. Execuções continuam só do autor. Quem gerencia um bot sem ler as conversas dele pode criar automação e vê o resultado das próprias no acompanhamento.
7. Forma nova de disparo entra com os mesmos três níveis. O canal de entrada fica como a [ADR 0020](0020-canal-de-entrada.md) o define.

## Emenda de 2026-12-25

- **Backup (Q803, decisão do usuário):** quem tem `server.manage` leva no backup de time o conteúdo de todas as rotinas dos bots exportados. É a exceção aos itens 3 e 5: a leitura acontece pelo arquivo, sem assumir. Webhooks e eventos de app seguem a mesma regra quando entrarem no backup (Q839). Na restauração cada uma volta ao autor, desligada.
- **Desfazer:** desfazer uma mudança que tomou a automação de outra pessoa a devolve ao autor anterior. O servidor guarda o conteúdo anterior fora do cartão; isso não dá a quem desfaz leitura alguma.

## Alternativas

- **Manter:** quem gerencia lê tudo. Simples, mas a instrução de qualquer processo fica legível a quem só administra.
- **Nada para quem gerencia:** ninguém pausaria nem assumiria a automação de quem saiu.
- **Regra por rota, como hoje:** cada caminho novo pode esquecer um campo.

## Consequências

- **Benefícios:** uma regra para telas, ferramenta, exportação e acompanhamento; ler vira ato visível.
- **Custos:** um indicador de conteúdo oculto no contrato; a ação de assumir; a lista do resumo a manter.
- **Risco:** não é sigilo absoluto. Quem gerencia e pode editar o bot consegue assumir e ler.
- **Contextos:** Servidor e conversas, Identidade e acesso, Provedores e ferramentas (ferramenta do bot), Interface.

## Migração e verificação

Sem instalação em produção: nenhuma migração. Prova: teste em servidor isolado com cada tipo de automação e cada pessoa, por todos os caminhos de leitura. Ao ser aceita, atualiza o `context.md` de Servidor e conversas na entrega da mudança.
