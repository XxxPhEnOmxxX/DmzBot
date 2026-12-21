# chefe-sala-passagem, 3 rodadas por versão (2026-12-21-15)

Claude Sonnet 5.5 pelo login de assinatura, base `7e2254ab46` x main, teto de US$ 2 para as 6 rodadas. Dados sintéticos.

| versão | rodada | resultado | quem chamou coordinate_bots | turnos | custo (US$) |
| --- | --- | --- | --- | --- | --- |
| base-7e2254ab46 | 1 | passou | chefe 2x | 6 | 0.33 |
| base-7e2254ab46 | 2 | passou | chefe 2x | 6 | 0.298 |
| base-7e2254ab46 | 3 | passou | chefe 2x | 6 | 0.298 |
| main | 1 | passou | chefe 2x | 6 | 0.38 |
| main | 2 | passou | chefe 2x | 6 | 0.309 |
| main | 3 | passou | chefe 2x | 6 | 0.313 |

Aprovações: base 3/3, main 3/3. Custo: base US$ 0.93, main US$ 1, total US$ 1.93.

A falha da primeira comparação não se repetiu. O relatório daquela rodada não guarda o autor de cada linha nem os argumentos das chamadas, então a causa dela não está confirmada. O campo `log` dos arquivos `*-sala-3x.json` traz a sala com autor e ferramenta.
