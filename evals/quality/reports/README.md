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
