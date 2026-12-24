# Relatório 2026-12-23-31, quadro por nós do canal

[Ledger](ledger.md) · [registro](../../../docs/changes/registro/2026-12-23-31.md)

## O que o bot recebe

| Medida | Antes | Depois |
| --- | --- | --- |
| guia geral | 3.638 bytes | 3.695 bytes (teto do teste: 4.000) |
| guia do tipo `wait` | 252 bytes | 252 bytes |

O nome do passo é opcional: um fluxo sem nome fica igual. Com nome, a leitura do canal cresce `,"name":"…"`, 10 bytes mais o texto, por passo nomeado. O aviso que acorda o bot não leva o nome.

## Verificação

- Testes antes do código: 54 dos 174 falharam na primeira rodada e 47 de 50 na segunda, contra cascas vazias.
- Defeitos plantados e desfeitos: o nome de um tipo em `FlowStep.tsx` e a saída da conta sem apagar rascunhos. O teste de cada um falhou. A frase nova da guia também falhou com a guia antiga.
- Chrome real, servidor isolado com motor falso, pela prévia `scripts/testing/flow-canvas-preview.tsx`: 16 conferências de 16. Só com teclado: chegar a um passo, entrar nas saídas, abrir o menu, sair dele, adicionar, mover e apagar. Com mouse: ligar arrastando, recusa com motivo, mover. O servidor gravou a ligação e nenhuma posição.
- Fotos em Marinho e Marfim a 1440 px e em Marfim a 768 px. Elas mostraram o título do passo fora da altura do ponto de entrada; corrigido.

## Fora desta fatia

- Editor, painel do passo, controle `duration` na tela, teste de um evento e entrada na página de gatilhos: segunda parte da F8.
- Digitar o nome do passo: é do painel. O quadro já o mostra.
