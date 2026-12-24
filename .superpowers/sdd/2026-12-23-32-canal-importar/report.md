# Relatório 2026-12-23-32, importar e exportar

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-32.md)

## Medida

Só as funções, sem rede nem banco, 1.000 voltas, com a máquina carregada:

| Fluxo | Arquivo | Exportar (p50 / p95) | Importar (p50 / p95) |
| --- | --- | --- | --- |
| pequeno | 4.259 bytes | 8,0 / 16,9 ms | 14,0 / 26,8 ms |
| perto do teto | 62.931 bytes | 14,9 / 23,7 ms | 23,4 / 38,0 ms |

Os dois só rodam quando uma pessoa pede. O caminho de um evento e o que o bot recebe não mudam.

## Paridade

`parity.test.ts` cobre as linhas da tabela que são do núcleo. Ficam de fora: conversa nova na transferência, um aviso por vez e falha de aviso, que são da fila e da conversa.

## Rotas

- `POST /api/event-channels/file` cria um canal em rascunho; `GET` e `PUT /api/event-channels/:id/file` exportam e atualizam.
- Sem o sim, um arquivo válido volta 409 com os textos, o outro fluxo e as vagas que saem. Num canal ligado, o que faltaria é recusado antes do pedido do sim.
- `GET /api/event-channels/:id` diz em `fileValues` que campos têm valores no arquivo e quantos, nunca os valores.
- Ida e volta conferida num servidor real isolado: exportar, criar, exportar de novo com o mesmo arquivo e atualizar com o sim.

## Fora

- Os controles na tela, entregues pela 2026-12-23-40.
- O piloto, que depende de autorização do usuário: pendência `piloto-do-canal`, no registro.
