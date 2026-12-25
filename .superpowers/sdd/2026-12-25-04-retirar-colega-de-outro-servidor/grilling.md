# Grilling — retirar o colega de outro servidor (2026-12-25)

Pedido do usuário, literal (relatado pelo Chefe): “Não é pra existir ainda a possibilidade de um bot se conectar com o bot de outra instância, uma instância não pode se comunicar diretamente com a outra por enquanto”. Relacionadas: 2026-12-13-14 (ligações) e 2026-12-24-36 (trabalho de fora não vai a colega de outro servidor). Recomendações aceitas.

## Fatos levantados

- A saída é `server/remote-teammates.ts`: chama a API do bot da outra instalação com a chave dela. Tela em Ajustes → Bots, avançado (`connectors.manage`). Sem chave que ligue ou desligue: vazio até alguém cadastrar; aí todo bot vê o colega em `list_bots`.
- A API do bot (entrada) atende quem tem a chave e não distingue outra instalação de outro programa.
- O runtime externo é o motor de um bot que o servidor não lançou; não é outra instalação.
- Federação ou protocolo entre servidores: nada achado por nome em `server/`, `shared/` e `src/`.

## Decisões

| Q | Decisão |
| --- | --- |
| Q867 | A função “colega de outro servidor” é retirada: módulo, rota, repasse e tela. |
| Q868 | A API do bot fica como está; `docs/bot-api.md` diz que não é para ligar uma instalação a outra. |

## Fora do escopo

API do bot, runtime externo, webhooks, canais de entrada, MCP próprio e filtro da saída de rede dos agentes.

## Confirmação

2026-12-25 — o usuário, depois de ler os fatos: “Todas recomendações” (relatado pelo Chefe). Spec e plano aprovados em seguida: à pergunta Q869, com o resumo do plano, o usuário respondeu “Sim” (2026-12-25, relatado pelo Chefe).
