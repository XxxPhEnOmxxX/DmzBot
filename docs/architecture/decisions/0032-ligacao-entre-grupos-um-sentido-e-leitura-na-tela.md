# ADR 0032 — A ligação entre grupos tem um sentido e se lê na tela da ligação

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-25 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-14 |
| Emenda | [ADR 0023](0023-ligacoes-entre-agentes.md) (item 1.2, só a ligação grupo→grupo) |

Aceita em 2026-12-25: o usuário confirmou pelas recomendações o sentido único (Q895) e os membros diretos (Q889), relatado pelo Chefe.

## Contexto e problema

O item 1.2 da ADR 0023 diz que a ligação grupo→grupo vale “nos dois sentidos, com a sala dos responsáveis”. O item 1.3 da mesma ADR diz que toda ligação “tem um sentido; mão dupla são duas ligações criadas juntas”, e a [spec](../../contexts/servidor-e-conversas/specs/2026-12-24-ligacoes-entre-agentes.md) descreve um sentido. A implementação precisava escolher uma leitura. ADR aceita não se edita.

## Decisão

1. A ligação entre os bots de dois grupos tem **um sentido**: o grupo que pede e o grupo que atende. Mão dupla são duas ligações.
2. Os responsáveis dos dois grupos, e dos grupos acima deles, leem **cada pedido e a resposta final** escrita para ele, na própria tela da ligação. Não há sala nova nem audiência nova. A “sala dos responsáveis de uma ligação entre grupos”, que a linha de emenda da [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) cita a partir da ADR 0023, deixa de existir.
3. Essa leitura vem só da responsabilidade: nenhuma permissão a dá (ADR 0011). Atividade, ferramentas, anexos e o resto da conversa que atende não saem dela.

O item 1 foi confirmado pelo usuário. Os itens 2 e 3 foram decididos pelo orquestrador, por delegação do usuário, e a L10 os entrega.

## Alternativas

- **Os dois sentidos numa ligação só**, como o item 1.2 da ADR 0023: um “sim” de um responsável abriria os pedidos nos dois sentidos, e a tabela de ligações passaria a ter duas formas.
- **Sala dos responsáveis**, como o item 1.2: cria uma conversa e uma audiência a mais para mostrar o que a tela da ligação já mostra.

## Consequências

- **Benefícios:** uma forma só de ligação; quem lê é quem responde pelos grupos.
- **Custos:** mão dupla pede dois convites e dois aceites.
- **Riscos:** quem pede pode escrever no pedido algo da pessoa com quem conversa; os responsáveis dos dois grupos leem, e a tela avisa.
- **Contextos afetados:** Servidor e conversas, Identidade e acesso, Interface e desktop.

## Migração e verificação

Sem instalação em produção: nenhuma migração. A direção se decide num ponto só (`groupPair`, `server/agent-links/policy.ts`). Evidências: `server/agent-links/agent-links.e2e.test.ts` e `view.test.ts`.
