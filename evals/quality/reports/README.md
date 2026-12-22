# Primeira comparação real (2026-12-21-15)

Claude Sonnet 5.5 pelo login de assinatura, uma rodada por caso, base `7e2254ab46` x main. Dados sintéticos.

- `comparacao-base-x-main.md`: a comparação, de `base-7e2254ab46-final.json` contra `main.json`.
- `base-7e2254ab46.json`: a primeira passada na base, como saiu.
- `base-7e2254ab46-reavaliado.json`: a mesma, com `atd-ferramenta-negada` reavaliado sem modelo (a expressão reprovava uma negativa).
- `base-7e2254ab46-repetidos.json`: os 4 casos repetidos com o harness corrigido.
- `base-7e2254ab46-final.json`: o reavaliado com esses 4 casos substituídos.

## Ao ler

- O bot Dev roda em `edits` e o runner nega o Bash dele. `dev-corrige-bug` falha nas duas versões quando o modelo tenta o Bash primeiro e desiste: não mede a versão.
- O juiz só recebe o texto da conversa, sem os resultados de ferramenta; os alertas "não dá para verificar" vêm disso.
- Uma rodada por caso não separa regressão de variação do modelo.
- A escrita e a leitura de cache dependem da ordem dos casos; um caso que abre a passada paga o cache frio.

## Depois da comparação

`sala-passagem-3x.md` repete `chefe-sala-passagem` 3 vezes por versão (`*-sala-3x.json`). O `dev-corrige-bug` foi reescrito depois da primeira comparação; a medida da tarefa nova (`*-dev.json`) está no anexo de `comparacao-base-x-main.md`.

## Sessões de sala por padrão (2026-12-21-17)

`main-sala-21-17.json` (main `3b6260bdc3`) contra `sala-21-17.json` (branch em `12be15b2a2`), 3 rodadas por caso, comparadas em `comparacao-sala-21-17.md`. As 12 rodadas passaram. Custo registrado: US$ 1,18 e US$ 1,10.

- `chefe-sala-seguida` é o caso que exercita a mudança; em `chefe-sala-passagem` os bots se alternam e recebem a janela inteira nas duas versões.
- A primeira rodada da main pagou o cache frio (US$ 0,352 contra cerca de US$ 0,29 nas outras).
- As falas são curtas, então a janela repetida pesa pouco: o ganho de tokens aqui é pequeno.
- A latência inclui a espera de 6 s de silêncio depois de cada fala; não é o tempo até a primeira resposta.
- Nenhum dos dois casos usa o juiz.
