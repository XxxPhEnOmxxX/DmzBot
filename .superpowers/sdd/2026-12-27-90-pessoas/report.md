# 2026-12-27-90 — relatório

Studio S6: as pessoas aparecem no Studio como nós, com os canais por onde falam com o bot. **O código está completo na branch da mudança e ainda não está na `main`.** O nó da pessoa aberto passou pela revisora, e o Chefe leu as capturas. O detalhe de cada passo está no `ledger.md`.

## O que está feito

| Entrega | O que ficou | Pull request |
| --- | --- | --- |
| Servidor (T5, T1, T2, T3, T6, T7) | pedido no convite e a chegada que o aplica; humano de recurso como lugar; Outras pessoas e convidados; canais como itens da pessoa | #1088, #1095, #1096, #1097, #1141 |
| Desfazer por quem administra (T4) e uma conta, uma pessoa (T4b) | rota de desfazer com aviso à pessoa; recusa da mesma conta de mensageiro para duas pessoas | #1161, #1197 |
| Tela (T8, T9) | Outras pessoas, papel e canais no mapa e na lista; janela Nova pessoa | #1141, #1161 |
| Componentes do nó aberto (parte da T10) | `PersonOpen` e `PersonChannels`, e desfazer e convidar pela chave do mapa | na base da mudança |
| Correção e preparo da ligação | a conta é achada pela chave do mapa; Settings → People abre a pessoa que outra tela pedir | branch da mudança |
| Nó da pessoa aberto (T10 e T11) | abre pelo mapa, pela lista, pelo Enter e como página no celular; cada leitor vê só a sua parte | branch da mudança |
| Prova real | [roteiro](../../../docs/contexts/identidade-e-acesso/plans/2026-12-30-prova-real-das-pessoas-e-seus-canais.md), não executado | branch da mudança |

## O que falta

- Entrar na `main`: gate e pull request são do Chefe. Nenhum gate, suíte completa, typecheck ou lint inteiros rodou sobre o nó aberto; só os testes focados, as catracas, os tipos e o lint dos arquivos tocados e o roteiro `studio-people-ui`.
- A prova real, com o usuário presente (T12). Depende das provas da 2026-12-27-94 e da 2026-12-27-95.
- O teclado virtual de um celular real com o nó aberto.

## Decisões

O usuário respondeu “Todas recomendações” em 31/12: o prazo do convite da conta aparece a quem administra pessoas; a própria pessoa vê “Web: ativo” e desfaz o vínculo também no modo Simples; “Desfazer vínculo” fica no bloco por conta; tocar na pessoa a abre, e o bot pessoal se mostra por uma seta à parte.

No nó próprio há um bloco só, “Meus canais” (decisão do Chefe por delegação de 31/12).

As perguntas 5 a 20 do preparo, já decididas por delegação, não estavam na lista respondida: seguem como estão na base, sem confirmação do usuário. Entre elas, pôr “Nova pessoa” na lista do celular, que não foi feito.

## Achados no fim, consertados

- A conta da pessoa aberta era procurada pelo id com a chave do mapa, e saía vazia.
- As contas vinculadas procuravam por id os canais que vêm por nome: não diziam o canal, e desfazer no Telegram não avisava que vale para todos.
- Escolhido na lista com o mapa afastado, o nó aberto não aparecia; com o canal isso já acontecia antes.

## Desempenho

Com 302 bots e 2.000 pessoas de três canais cada, a leitura do mapa tem 735.942 bytes, dentro de 1 MB. A mediana foi de 1,34 s, e de 1,21 s sem as pessoas, acima do alvo de 300 ms. O que passa do alvo sem as pessoas fica para a medição da 2026-12-27-85.

## Limites conhecidos

- No celular não há menu de nó: ali o convite é pela tela Pessoas, sem grupo nem canais.
- A busca do mapa não acha um canal sob uma pessoa fechada.
- Uma pessoa em mais de um lugar abre no primeiro, como um bot.
- Quem ainda está convidado não tem painel em Settings → People: o pedido de abri-la só mostra a lista.
- Erro inesperado na chegada deixa a parte em espera até o servidor reiniciar, e o aviso espera com ela.
