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

## Fora

- As rotas `/file`, até a 2026-12-23-16 entrar na integração.
- Os controles na tela.
- O piloto, que depende de autorização do usuário.
