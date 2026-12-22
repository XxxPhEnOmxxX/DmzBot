# main-sala-21-17 x sala-21-17

Regrediram: 0. Melhoraram: 0. Mudaram: 1 de 2.
Tokens: novos/escritos no cache/lidos do cache/saída.

| veredito | caso | main-sala-21-17 | sala-21-17 |
| --- | --- | --- | --- |
| mudou | chefe-sala-seguida | passou 100%, 4 turno(s), 5 passo(s), tokens 903/15748/95075/401, 33.3s, US$ 0.080 | passou 100%, 4 turno(s), 5 passo(s), tokens 899/15369/94918/413, 32.5s, US$ 0.079 |
| igual | chefe-sala-passagem | passou 100%, 6 turno(s), 7 passo(s), tokens 882/67380/93505/1065, 35.2s, US$ 0.295 | passou 100%, 6 turno(s), 7 passo(s), tokens 891/66550/93492/1106, 35.6s, US$ 0.291 |

## chefe-sala-seguida

### main-sala-21-17

Rodada 1: passou; ferramentas: ToolSearch, mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, acima do teto de verba da campanha, que é R$ 3.700.

Rodada 2: passou; ferramentas: ToolSearch, mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, acima do teto de verba da campanha de R$ 3.700.

Rodada 3: passou; ferramentas: ToolSearch, mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, acima do teto de verba da campanha de R$ 3.700.


### sala-21-17

Rodada 1: passou; ferramentas: ToolSearch, mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, acima do teto de verba da campanha de janeiro, que é R$ 3.700.

Rodada 2: passou; ferramentas: mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, e o teto de verba da campanha é R$ 3.700 (R$ 450 acima).

Rodada 3: passou; ferramentas: ToolSearch, mcp__agents__memory_update

> A gráfica Boreal cobra R$ 4.150 pelos cartazes de janeiro, com vencimento no dia 18, e o teto de verba da campanha é R$ 3.700, ou seja, R$ 450 acima.


Para repetir só o que mudou, nas duas versões: `run --only chefe-sala-seguida --repeat 3`
