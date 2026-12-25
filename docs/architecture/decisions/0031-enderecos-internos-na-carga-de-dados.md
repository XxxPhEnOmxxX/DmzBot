# ADR 0031 — A carga de dados alcança endereço interno liberado e obedece à política de rede

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Aprovação | 2026-12-24, usuário: “Prossiga com as recomendações” (Q742 a Q747) e “Aprovo as cinco” (spec e plano, com a emenda da ADR 0012) |
| Data | 2026-12-25 |
| Escopo | plataforma |
| Mudanças | 2026-12-23-06 |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (itens 5.1, 5.3, 5.5 e 5.6) e [ADR 0025](0025-catalogo-de-recursos-e-enderecos-internos.md) (item 7) |

## Contexto e problema

Ler um banco ou um serviço que só existe na rede do cliente é o caso comum de um motor que se pluga num negócio. A carga de dados (`data_load`) não distinguia endereço interno de externo. Ela também não se encaixa no item 5.3 da ADR 0012, que trata como busca do servidor, só com os bloqueios fixos, algo que é o agente quem pede.

## Decisão

1. **A carga de dados só alcança endereço público**, salvo o endereço exato liberado na finalidade **Dados** da lista de endereços internos (ADR 0025, item 7), por quem tem `agents.network`. A finalidade aceita `http`, `https`, `postgres` e `mysql`, só com host e porta. Vale para todos os bots com ferramentas de dados.
2. **As portas de banco de dados do item 5.6 da ADR 0012 abrem só na finalidade Dados.** O que aquele item nunca libera, fora elas, continua fechado em todas.
3. **A conexão vai a um endereço gravado ao salvar.** No MySQL interno o endereço conferido entra no lugar do nome, e a verificação de identidade do TLS é recusada (Q801).
4. **A carga obedece a “Acesso à internet dos agentes”** e à lista do bot, e registra o destino: é exceção ao item 5.3 da ADR 0012. Um endereço liberado em Dados dispensa a lista do servidor, não a do bot. Onde o servidor não vê o host escolhido (armazenamento de objetos), a carga com acesso restrito é recusada.
5. **Turno cercado não alcança endereço interno:** o que atende um pedido vindo por ligação entre agentes, ou pela API do bot sem agir como o dono.
6. **As outras buscas do servidor não mudam:** continuam como o item 5.3 da ADR 0012 e os itens 5.5 a 5.8 descrevem, e a finalidade Dados não vale para nenhuma delas, nem para o navegador ou a caixa.
7. **O script de rotina alcança, além de endereços públicos, a origem exata de `DMZ_PUBLIC_URL`** (tipo, nome e porta), sem credencial acrescentada: exceção ao item 5.1 da ADR 0012 (Q747).

## Alternativas

- **Manter só endereços públicos:** deixa de fora a fonte que a empresa mais quer ler.
- **Abrir a rede interna à carga:** entrega a rede do cliente a quem conversa com um bot.
- **Faixa de rede ou curinga:** descartada; a proteção é o endereço exato.

## Consequências

Liberar um banco deixa quem conversa com qualquer bot, e tenha uma credencial dele, carregar o que ela permite; a tela recomenda um usuário só de leitura. Recusa em automação fica no acompanhamento e avisa o responsável; nenhuma automação libera endereço.

## Migração e verificação

Sem migração. Os critérios da spec e os testes de cada um estão no [relatório da mudança](../../../.superpowers/sdd/2026-12-23-06-enderecos-internos-na-carga/report.md). Charters: Provedores e ferramentas, e Identidade e acesso.
