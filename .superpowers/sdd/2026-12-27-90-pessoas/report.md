# 2026-12-27-90 — relatório

Studio S6: as pessoas aparecem no Studio como nós, com os canais por onde falam com o bot. **O código está completo na branch da mudança e ainda não está na `main`.** A mudança está pronta e aguarda só a prova do usuário. O nó da pessoa aberto passou pela revisora, e o Chefe leu as capturas. O detalhe de cada passo está no `ledger.md`.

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
- O que depende do usuário, abaixo.

## O que é do usuário

1. **A prova real (T12),** com você presente, pelo [roteiro](../../../docs/contexts/identidade-e-acesso/plans/2026-12-30-prova-real-das-pessoas-e-seus-canais.md). Vem depois das provas da 2026-12-27-94 e da 2026-12-27-95.
2. **O teclado virtual de um celular real** com o nó da pessoa aberto.
3. **Confirmar ou desfazer** as perguntas de “Para confirmar”, mais abaixo.

## Decisões

O usuário respondeu “Todas recomendações” em 31/12: o prazo do convite da conta aparece a quem administra pessoas; a própria pessoa vê “Web: ativo” e desfaz o vínculo também no modo Simples; “Desfazer vínculo” fica no bloco por conta; tocar na pessoa a abre, e o bot pessoal se mostra por uma seta à parte.

No nó próprio há um bloco só, “Meus canais” (decisão do Chefe por delegação de 31/12).

**Decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”), sobre as perguntas 5 a 20 do preparo: a 9 e a 17 foram feitas.

- **Erro inesperado ao aplicar o convite (9).** Quem convidou é avisado na hora, com o texto que já existia e que não nomeia nada, e o servidor tenta de novo em 1 minuto, 10 minutos e depois de hora em hora. Quando termina com falha, sai o aviso do que não foi feito. Com quem convidou desativado, o aviso vai a quem administra pessoas. Tentativas e “já avisado” ficam na memória: depois de um reinício, um erro que continua avisa de novo.
- **Nova pessoa no celular (17).** A lista do Studio tem “Nova pessoa” no topo, para quem pode convidar, com o mesmo convite do mapa: grupo e canais.

**E-mail no diretório (pergunta 20): decidido em 31/12.** Qualquer pessoa conectada recebia nome e e-mail de todos os ativos. O usuário já tinha decidido que `GET /api/team/people` dá o e-mail só a quem administra (“Todas recomendações”, item G18). **Decidido por delegação em 31/12:** o e-mail vai só a quem tem `people.manage` (e à própria pessoa), e a web, a presença e o responsável de sala passam a usar a chave da pessoa, porque hoje o e-mail é a identidade dela na web. É **mudança própria**, a abrir depois do gate desta frente; **nenhum código ainda**. Ver “Limites conhecidos”.

### Para confirmar

Seguem como estão na base, sem resposta do usuário:

| nº | o que está feito |
| --- | --- |
| 5 | Criar uma pessoa com grupo e canais só pela tela, nunca pedindo ao bot |
| 6 | Desfazer vínculo e convidar aceitam o código que o mapa usa para a pessoa, só de quem já a vê no mapa |
| 7 | A pessoa fechada leva só a contagem de canais; a busca não acha um canal sob ela |
| 8 | Desfazer um vínculo tira todas as contas da pessoa naquele mensageiro, encerra o convite que ela abriu e vence o cartão que a esperava; quem desfaz o próprio não é avisado |
| 10 | Com quem convidou desativado e sem grupo no pedido, só quem administra pessoas é avisado; de um grupo arquivado o aviso sai sem nome nem motivo |
| 11 | Convidar sem grupo nem canal apaga o pedido de um convite anterior ainda aberto |
| 12 | O DmzBot da pessoa é criado na chegada só se um canal foi pedido |
| 13 | Vínculos antigos entram na regra “uma conta, uma pessoa” só quando confirmados de novo; repetidos antigos ficam, e a recusa vem na hora do sim |
| 14 | A pessoa vê, em seus canais, que precisa confirmar de novo quando a conta mudou |
| 15 | O nome de quem recebe o que o bot não resolve não vai no catálogo que os bots leem |
| 16 | A 90 fecha com a leitura do mapa acima de 0,3 s, que fica para a 2026-12-27-85 |
| 18 | A 90 é “entregue” antes da prova com Telegram e WhatsApp reais |
| 19 | A spec e o plano aprovados pelo Chefe em 28/12 continuam valendo |

## Achados no fim, consertados

- A conta da pessoa aberta era procurada pelo id com a chave do mapa, e saía vazia.
- As contas vinculadas procuravam por id os canais que vêm por nome: não diziam o canal, e desfazer no Telegram não avisava que vale para todos.
- Escolhido na lista com o mapa afastado, o nó aberto não aparecia; com o canal isso já acontecia antes.

## Desempenho

Com 302 bots e 2.000 pessoas de três canais cada, a leitura do mapa tem 735.942 bytes, dentro de 1 MB. A mediana foi de 1,34 s, e de 1,21 s sem as pessoas, acima do alvo de 300 ms. O que passa do alvo sem as pessoas fica para a medição da 2026-12-27-85.

## Limites conhecidos

- **E-mail no diretório (pergunta 20).** Até lá continua o comportamento de hoje: o e-mail de todos os ativos sai pelo diretório, pelos quadros de presença e por `GET /api/groups/:id/tasks/:thread/owners` (os dois últimos caminhos são achado da exec-13k, relatado pelo Chefe; não conferidos aqui).
- No celular não há menu de nó: de lá, o convite sai pelo botão no topo da lista, sem grupo já escolhido.
- A busca do mapa não acha um canal sob uma pessoa fechada.
- Uma pessoa em mais de um lugar abre no primeiro, como um bot.
- Quem ainda está convidado não tem painel em Settings → People: o pedido de abri-la só mostra a lista.
- Com os canais sem funcionar no servidor, a parte dos canais espera o próximo reinício, sem aviso.
