# 2026-12-27-91 — relatório

**Rascunho (2026-12-31): a mudança segue em andamento.** Faltam entregas, o gate e a prova do usuário; este arquivo será fechado quando entrarem. O detalhe de cada passo está no `ledger.md`.

## O que já está na branch da mudança

| Parte | O que ficou |
| --- | --- |
| Ferramenta `studio` (T1 a T4) | o DmzBot de cada pessoa acha, pausa e bloqueia, com recibo que se desfaz; o que dá acesso espera o sim num cartão |
| Seleção junto da mensagem (T5, T6) | a mensagem guarda ids; a etiqueta é resolvida para cada leitor |
| Marca no mapa (T7 a T9) | contorno, “Mudou agora”, aviso por pedido com a frase do Histórico, “Desfazer” e “Ver no mapa” |
| Desfazer pela conversa (T13) | lista as últimas mudanças e desfaz uma, com o sim quando dá ou tira acesso |
| Retirar e liberar recurso pelo bot (T11a) | pelo executor, com histórico e desfazer — PARCIAL |
| Pedidos pendentes para o mapa (T10, servidor, parte 1) | só os da ferramenta `studio` — PARCIAL |

## O que falta

- **Entregas:** a tela do pedido do bot no mapa e o resto do servidor dela (T10); a correção de permissão do “montar equipe” (91.7, ver “Decisões”); T11b, T12 e o cartão de “sim quando atinge várias pessoas ou bots”, com a emenda da spec; o “Desfazer” no cartão aceito e o contorno do nó aberto, entregues à branch e esperando a junção.
- **Fechamento:** rodada no Chrome nos três papéis e nos dois idiomas, registro e ledger finais.
- Nenhum gate, suíte inteira, typecheck ou lint inteiros rodou sobre a mudança; só testes focados, tipos e lint dos arquivos tocados.

## Com o usuário

1. **Prova com modelo real (T14, U1), com você presente:** servidor isolado, organização inventada, nenhum canal. Os 12 pedidos estão no [plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-configurar-a-estrutura-por-linguagem-natural.md). Até lá, nenhum modelo real usou a ferramenta.
2. **Ver as telas no ambiente funcional** (marca, aviso, pedido no mapa, cartão com “Desfazer”) e marcar a mudança como verificada. As capturas foram lidas pelo Chefe, não por você.
3. **Rever ou desfazer** as decisões tomadas por delegação e as de “Para confirmar”.

## Decisões

### Do usuário, 31/12

“Todas recomendações”, às decisões que estavam em aberto:

- Tirar acesso pela conversa vale na hora para um alvo, e pede o sim quando atinge várias pessoas ou bots (91.4, com emenda da spec).
- Retirar um recurso de “todos” faz o mesmo que a tela (91.6).
- Permissão no cartão de “montar equipe” (91.7): provar com teste e, confirmando, exigir o que a tela exige.
- O aviso do mapa diz o que mudou e junta só o mesmo pedido (91.11).
- Ligações entre bots e conexões do bot ficam nas ferramentas próprias (91.14).
- A prova com modelo real fica para o fim (91.15).

### Do Chefe, por delegação de 31/12

“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”.

- **91.7, defeito de permissão na `main`, confirmado por teste:** quem não tem “gerenciar conexões” consegue ligar servidor MCP a um bot pelo “montar equipe” na conversa. Conserta já, na 91, com revisora: a regra da tela no pedir e no aprovar; nome não liberado não é gravado; turno sem pessoa não amplia. Desfazer uma montagem que devolve servidores ou conexões também pede essa permissão.
- **91.9, marca:** liberada pelas capturas, com o contorno no cartão do nó aberto, o aviso fora do título e a palavra alinhada.
- **91.10 e 91.12:** sem aviso do que a pessoa não vê; a palavra fica dentro do nó e desfazer no mapa marca o cartão.
- **91.11:** com uma mudança, a linha do Histórico; cartão aplicado na hora, “Seu DmzBot mudou {nome}.”; pedido novo toma o lugar do aviso. Ao desfazer várias: “{done} de {total} desfeitas. O restante não se desfaz por aqui.”.
- **91.13:** cartão respondido com sim tem “Desfazer”, com a autoridade do recibo; a etiqueta da seleção quebra em linhas.
- **T10:** protótipo liberado; não há rota nova para responder pelo mapa, a resposta é a do cartão da conversa.
- **T11a:** retirar de todos é uma retirada por nó; passa a exigir “gerenciar conexões” (91.5); com bot que quem pede não vê e que continua com o recurso, a resposta diz “Outros bots, que você não pode ver, podem continuar com ele.”, sem nomear nem contar.

### Para confirmar

Tomadas por delegação antes de 31/12 e sem resposta sua; seguem como estão.

| nº | o que está feito |
| --- | --- |
| 1 | A spec e o plano aprovados pelo Chefe em 28/12 valem |
| 2 | Pedindo ao bot, “quem usa” um bot só se reduz |
| 3 | Conversa que leu conteúdo de fora espera o sim em toda mudança de estrutura, inclusive criar e mover bots |
| 8 | O cartão de equipe passa pelo histórico por uma operação interna nova (entra na T11b) |
| 16 | Só o DmzBot de cada pessoa recebe a ferramenta; trabalho repassado só lê e restringe; duas pessoas no mesmo turno são recusadas |
| 17 | Bot que opera outro responde só com o que os leitores da conversa do operador também veem; fechada em grupo de mensageiro |
| 18 | Envio em seu nome, pesquisa paga e “sempre permitido” só restringem pela conversa |

## Achados

- **Texto difícil de ler:** “Concedido: vem do grupo, também para quem entrar depois” (`studio.meaning.granted`) aparece em cinco telas. Não foi trocado; sugestão: reescrever nas cinco, em mudança à parte.
- **Desfazer do “montar equipe” difere da tela:** na tela, quem pediu volta o que acabou de fazer; aqui, desfazer que amplia pede “gerenciar conexões”.
- **Microfone do compositor** aparece em cores diferentes entre capturas. Não foi investigado.

## Limites conhecidos

- Desfazer pela conversa não acende destaque no mapa; canal, conexões e ligações só se desfazem no Studio.
- Em conversa com mais leitores, a lista de mudanças pode dizer que há mais sem haver outra que todos leiam.
- Prévia nova trocada no cartão não repassa pela checagem de parte escondida na janela entre a prévia e a gravação.
- Mensagem na fila só mostra a etiqueta depois de recarregar; uma aba já aberta mantém a etiqueta que recebeu.
- A marca vive 10 minutos na memória: reiniciar o servidor tira só o destaque.
