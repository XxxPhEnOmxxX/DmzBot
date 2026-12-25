# ADR 0029 — Uma instalação não fala com outra

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-25 |
| Escopo | plataforma |
| Mudanças | 2026-12-25-04 (retirada); 2026-12-13-14 (ligações) |
| Emenda | [ADR 0023](0023-ligacoes-entre-agentes.md), itens 1.2, 3.1 e 6 |

## Contexto e problema

A ADR 0023, item 6, trata o bot de outro DmzBot como uma ponta “de fora” e mantém os colegas de outro servidor até haver a escolha de quais bots os enxergam. O DmzBot tem hoje essa saída (`server/remote-teammates.ts`): um administrador cadastra o endereço e a chave da API de um bot de outra instalação, e os bots daqui lhe passam trabalho.

**Decisão do usuário (2026-12-25, relatada pelo Chefe), literal:** “Não é pra existir ainda a possibilidade de um bot se conectar com o bot de outra instância, uma instância não pode se comunicar diretamente com a outra por enquanto”.

## Decisão

1. A rede de agentes existe **dentro de uma instalação**. Os agentes pessoais de pessoas da mesma organização se falam por ligação; nenhum bot fala diretamente com o bot de outra instalação.
2. A função “colega de outro servidor” é retirada (2026-12-25-04). Deixa de valer o trecho do item 6 da ADR 0023 sobre bot de outro DmzBot e sobre os colegas seguirem como estão.
3. A API do bot e o runtime externo ficam: são entradas para programas de fora. A API do bot não muda; a documentação dela diz que não é para ligar uma instalação a outra. O servidor não reconhece quem chama além da chave.
4. Entradas de fora aparecem na visualização da rede; não há ligação cadastrada com ponta “de fora” nem escolha de quais bots enxergam cada uma (cada chave e cada registro já são de um bot).
5. **Modo “com o que quem pede já pode” (item 3.1 da ADR 0023):** o destino atende só com o conhecimento comum do bot, mais estreito que a interseção descrita ali; o que passar disso é liberado na ligação (item 3.2). Aprovado pelo Chefe na implementação.

## Alternativas

- **Escolher quais bots enxergam cada colega de fora** (L7 do plano original): mantém uma comunicação entre instâncias que o usuário não quer agora.
- **Fazer a API do bot recusar outra instalação:** a chamada não se distingue com segurança da de outro programa.

## Consequências

- A ponta `external` das ligações e o `mayAsk` de tipo `external` do mandato ficam sem uso e saem com a retirada.
- Quem usava colega de outro servidor perde a função. Não há instalação em produção.
- Um bot com acesso a rede, terminal ou MCP próprio ainda pode chamar um endereço qualquer; essa decisão retira a função do produto, não filtra a saída de rede.

## Migração e verificação

Sem migração: os arquivos de cadastro ficam no disco, sem leitura. Evidências na retirada: e2e em que nenhum bot vê nem alcança colega de fora e a rota não existe, e catraca que impede a volta. O `context.md` de Servidor e conversas muda junto com a retirada.
