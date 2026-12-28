# ADR 0038 — Ligação da administração e o que passa entre bots pessoais

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-28 |
| Escopo | plataforma |
| Mudanças | 2026-12-27-88 |
| Emenda | [ADR 0023](0023-ligacoes-entre-agentes.md), itens 2.1, 2.3, 2.4, 3 e 4 |
| Complementa | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) e [ADR 0022](0022-conteudo-de-fora.md) |

Aceita em 2026-12-28 com a [spec](../../contexts/interface-e-desktop/specs/2026-12-27-mudancas-com-consequencia-e-ligacoes.md), a partir das Q17, Q17b e Q17c do [grilling do Studio](../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md). O usuário decidiu os pontos U1 a U5 no mesmo dia. **Citação** (repassada pelo Chefe): “Todas recomendações”.

A implementação vem em passos; o que já entrou está no [registro da 88](../../changes/registro/2026-12-27-88.md).

## Contexto e problema

A ADR 0023 deixa a ligação com o agente de outra pessoa só na conversa, com o aceite dela. O usuário quer que quem administra também ligue dois bots direto no mapa, sem perder o ciclo de pedido e permissão entre pessoas.

Duas regras de hoje não servem a isso. A conversa que atende uma ligação é aberta para quem a concedeu: um administrador gravado ali leria a conversa do bot pessoal de outro. E, pela ligação, um bot pessoal pode usar memória, apps e arquivos do dono do outro, o que o usuário não quer.

## Decisão

1. **O administrador também liga, no mapa e na hora** (emenda aos itens 2.1 e 2.3). É quem tem `bots.manage`. Entre as pessoas nada muda: pedem, aceitam e desfazem conversando com o próprio bot. O ajuste “ninguém” barra também o administrador.
2. **Quem fez a ligação não é quem lê.** A ligação da administração guarda quem a fez e de quem é a conversa que a atende. Essa conversa é do dono do destino. O administrador vê que a ligação existe e os termos dela, nunca pedido, resposta nem ferramenta recusada. Sem leitor gravado, ninguém a lê por ela.
3. **O administrador não libera nada do dono,** nem ao criar nem depois.
4. **O dono é avisado e pode pedir a retirada; não pausa, não reduz e não encerra** (emenda ao item 2.4, só para esta ligação). As que ele mesmo combinou continuam dos dois lados.
5. **Ela pausa quando quem a fez perde a permissão,** e outro administrador a assume, como no item 2.5 da ADR 0023.
6. **Entre dois bots pessoais só há conversa** (emenda aos itens 3 e 4). O par é pessoa com pessoa, e as pessoas de um grupo com uma pessoa.
   - **Avisar** é um recado que o servidor entrega na conversa do dono. Quem mandou recebe só “entregue”. Virar tarefa depende do dono.
   - **Perguntar** devolve o texto da resposta a quem perguntou.
   - **Pedir trabalho e liberar** apps, memória, arquivos ou gravação não existem nesse par, por nenhum caminho.
   - O que chega é conteúdo de fora nos dois sentidos.
7. **A regra vale ao usar a ligação, não só ao gravá-la.** Uma ligação com mais do que isso vale só no que sobra.

Substitui a decisão do usuário de 2026-12-24, registrada no item 2.3 da ADR 0023, no que ela proíbe ao administrador.

## Alternativas

- **Gravar o administrador como quem concedeu:** não pede coluna nova, mas dá a ele a leitura da conversa de outra pessoa.
- **O administrador só propõe, e o dono aceita:** é o ciclo que já existe entre pessoas; não atende ao pedido de ligar direto.
- **O dono pode encerrar:** daria no mesmo que pausar, o que a Q17b nega.
- **Tirar também “perguntar” entre bots pessoais:** recomendação inicial da spec. O usuário manteve a pergunta, sem nada liberado.

## Consequências

- **Benefícios:** a estrutura inteira se liga no mapa; nenhum bot pessoal empresta memória nem ferramenta a outro.
- **Custos:** duas origens de ligação para explicar, e função entregue que sai (pedir trabalho e liberar entre bots pessoais).
- **Riscos:** um leitor novo que use quem concedeu no lugar do leitor da ligação. Uma função só (`linkReader`) responde quem lê, e a origem da administração nunca cai em quem concedeu.
- **Contextos afetados:** Identidade e acesso, Servidor e conversas, Provedores e ferramentas, Interface e desktop.

## Migração e verificação

- `identity.db` 15, só acréscimo. Ligação que já existe lê como combinada entre os dois lados. Um servidor anterior recusa abrir a versão nova, como em toda versão.
- Evidências: cada célula das tabelas de administrador e de dono; o administrador que fez a ligação recebe recusa ao pedir a conversa; a mesma regra ao usar uma ligação gravada antes.
