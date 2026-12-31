# Ledger — 2026-12-27-94, Telegram

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-telegram.md`.

| Passo | Estado |
| --- | --- |
| Máscara do token (à parte) | na `main` (#895) |
| Corpo em fluxo no `safeFetch` (à parte) | na `main` (#902); 81 arquivos de teste de rede rodados |
| P2 | feito nesta branch |
| P3 | feito nesta branch: 16 testes, vermelhos antes; quatro proteções retiradas uma a uma, e os testes pegaram todas |
| P1 | na `main` (#909), pela exec-84b |
| P4 | feito: abre, confere token e webhook, um canal por bot |
| P5 | feito: ordem, gravação, confirmação, numeração sorteada, disputa |
| P6 | feito: texto, arquivo, ritmo, respostas; bateria comum inteira contra o falso |
| P7 | feito: botões; seis proteções de P5 a P7 retiradas uma a uma, e os testes pegaram todas |
| P8a | feito: conectar, convidar, convite vencido, bloquear, apagar e canal pessoal, só pelas rotas; seis proteções retiradas uma a uma, e os testes pegaram todas |
| P8b | feito: transferência pelo Telegram falso, linha do registro pronta e fora dele |
| P9 | espera a hora com o usuário e a linha do registro; roteiro pronto. A T20 da 87 entrou, mas a janela ainda não mostra os textos do Telegram (instruções, @nome, recusas próprias) |
| P10 | espera o P9; documentos que não dependem dele, adiantados |

## Decisões e riscos

- Ruling: `server/host/messenger-host.ts` continua imprimindo a causa ao recuperar o banco de canais. São instruções nossas, sem dado de fora nem segredo, e esconder tiraria do operador o que fazer. Acertado com o Chefe. Custo se errado: uma linha de log a mais.
- Risco resolvido em 28/12, à parte: tudo que o processo do servidor imprime passa pelo redator (`server/printed-output.ts`), num ponto só, a escrita de `stdout` e `stderr`. A cópia do log recente (`server/recent-log.ts`), citada aqui antes, não está ligada em lugar nenhum.
- Risco resolvido em 28/12, à parte: `appendAudit` mascara segredo nos detalhes, e a catraca `scripts/testing/messenger-audit-ratchet.test.ts` lista tudo que os canais gravam ali. Valor novo exige linha nova na lista, com o que ele é.
- Ruling (P3): prazo vencido ou canal fechado no meio é sempre `in-doubt`, mesmo se a conexão ainda não abriu: daqui não se distingue. Custo se errado: uma mensagem repetida, como a 84 já aceita em `unknown`.
- Ruling (P3): token fora do formato do Telegram responde 401 sem chamar ninguém, porque ele vai no endereço e um caractere solto mudaria o caminho. Custo se errado: um formato novo de token seria recusado aqui, com a mesma mensagem de token inválido.
- Ruling (P3): “método fora da lista faz o teste falhar” é `fake.check()`, chamado depois de cada teste. A camada de chamada engole o erro do falso, e por isso ele também anota.
- Sobra (28/12): `server/recent-log.ts` não é usado pelo servidor, só pelos testes. O Chefe pediu para não remover agora: exclusão de arquivo é do usuário.
- Ruling (saída impressa): sem teste barato antes do redator. A linha comum custa cerca de 15 µs, e um segredo guardado pelo valor não tem forma que um teste barato reconheça. Custo se errado: um pouco de CPU num servidor que imprima muito.
- Ruling (saída impressa): segredo partido entre duas escritas não é visto, porque juntar pedaços seguraria a saída. `console` escreve cada chamada inteira. Custo se errado: um segredo partido por quem escreve direto no `stderr`.
- Ruling (P7): em grupo os botões não são retirados ao toque. O plano manda retirar sempre, mas a conexão não sabe se quem tocou pode responder, e o núcleo só confere depois. Custo se errado: botões de pergunta já respondida ficam visíveis no grupo, e tocar neles não muda nada.
- Ruling (P5): aviso do próprio grupo (entrada, título, mensagem fixada) é `nothing`, não `unsupported`. Custo se errado: um tipo novo do Telegram com nome parecido seria calado.
- Ruling (P4): 404 no `getMe` conta como token recusado, porque é o que o Telegram responde a token com forma desconhecida. Conferir no P9.
- Ruling (P5): atualizações de uma leitura são gravadas por número crescente, para que confirmar uma nunca confirme outra ainda não gravada.
- Ruling (P7): o toque repetido tem o mesmo id (pergunta, pessoa e posição), já que o Telegram dá um número novo a cada toque.
- Risco (P9): o limite do texto de um botão não está na documentação. Opção longa recusada pelo Telegram hoje vira `unsupported`; se a prova real mostrar um limite, a saída é mandar as opções numeradas no texto.
- Risco: grupo que vira supergrupo muda de id. O Telegram recusa o envio ao id antigo e o núcleo trata o novo como outro grupo. Fora do escopo desta mudança: fica com a 2026-12-27-96 (P7).
- P8, parte adiantada: textos e e2e. O e2e achou dois defeitos que os testes de unidade não viam. (1) Parada normal do servidor com uma resposta a caminho cortava o envio, e a resposta saía duas vezes depois de religar. (2) Arquivo recusado de vez pelo Telegram era pedido de novo por três minutos, e as mensagens seguintes esperavam. Os dois têm teste que falhou antes.
- Ruling (P8): resposta cuja chegada ninguém conhece, porque o servidor morreu sem aviso, sai uma segunda vez. É a regra da 84 (“para quem espera resposta, o silêncio é pior”), e o Telegram não tem como reconhecer a repetição. Custo: uma resposta em dobro numa queda brusca bem naquele instante.
- Resposta em dobro no e2e de queda: o motor falso responde em 0,3 s, e o servidor ainda mandava a resposta entre a ordem de morrer e a morte. O falso agora ignora o que um servidor morto ainda peça.
- Ruling (P8): os três exemplos usam o DmzBot da pessoa. Bot da empresa e troca de bot no canal ficam para depois do P11 da 84.
- Emenda de ordem (Chefe, 28/12): P8a, P8b, T20 da 87, P9, P10. O P8 e o modal da 87 esperavam um pelo outro. A linha do registro não vale em produção antes da conferência do disco (U3).
- P8a: os testes são de código que já existia, então passaram sem vermelho de falta. A prova de que mordem são as mutações: convite sem prazo, bloqueio ignorado, regra do canal pessoal não conferida ao conectar, conexão recusada que ficava gravada, dois canais no mesmo bot e link do convite na resposta da rota.
- Sobra (P8a), sem código: quem tem conta e nunca abriu a web ainda não tem o próprio DmzBot, e o convite para ela é recusado com “Não há uma pessoa ativa assim que este canal atenda.”. A frase não diz o motivo. Raro, porque aceitar a conta já abre a web.
- P8b: acertar também o cabeçalho de `server/messenger-telegram.e2e.test.ts`, que ainda diz que faltam as rotas. Não foi mexido no P8a para não chocar com a exec-84b.
- P8b: a transferência está em `server/messenger-telegram-routes.e2e.test.ts`, junto do que se faz pela web. Prova o que é do Telegram: o nome do bot sai em negrito como marcação, a pergunta do bot pessoal vira dois botões, e o toque passa a conversa sem o resumo. O resto da transferência já é provado em `server/messenger-transfer.e2e.test.ts`. Os testes passaram de primeira, porque o código é da 84. Três mutações os derrubaram: Telegram no registro, passar sem perguntar e mandar o resumo apesar do não.
- Ruling (P8b), acertado antes com o Chefe: nenhuma chave de configuração. O registro segue só com o canal simulado, e `registry.test.ts` falha se o Telegram entrar, dizendo a condição (U3). O mesmo teste monta a linha pronta, para que ela não envelheça. O T20 da 87 e os e2e veem o Telegram por `server/messengers/testing/telegram-hooks.mjs`. Custo se errado: ligar o Telegram exige mudar código, e não só configurar.
- Antes do P9 (2026-12-28, exec-84a): documentos adiantados com o sim do Chefe, que são a tabela do contrato na spec da 84, o charter e o roteiro em `prova-real.md`. Relatório e fechamento (P10) ficam para depois da prova.
- U3, lida em 2026-12-28 na VM de desenvolvimento, sem mudar nada: a raiz é ext4 sobre LVM, sem camada de cifra, e o swap fica nela. Se o provedor cifra por baixo, não se vê de dentro. Decisão do usuário no mesmo dia, relatada pelo Chefe: a VM é só de desenvolvimento, sem canal real com contato de fora; cifra em repouso, com chave à parte, é requisito do servidor de canais de verdade.
- Falta para o P9, sem passo no plano até aqui: a linha do registro só entra por mudança de código, e a partir dela toda instalação atualizada mostra o Telegram a quem administra canais.

## P9b — Telegram no registro (exec-d, 29/12; branch `dev/2026-12-29-94-p9b-registro`, fora da `main` até a prova)

- Emendas de plano, aprovadas pelo Chefe em 29/12: (1) a linha entra com grupos desligados, `TELEGRAM_GROUPS = false` em
  `messengers/registry.ts`; a versão da prova da 96 troca para `true`, e vai ao usuário como pergunta. (2) Os ganchos
  `messengers/testing/telegram-hooks.mjs` e `testing/simulated-messenger-hooks.mjs` mudam com a linha; o primeiro agora só
  troca o `fetch` e os grupos da linha real.
- Achado: com `groups: "none"`, o núcleo gravava a conversa do grupo (`e2e` visto vermelho). Só não se dava a permissão.
  `intake.receive` passa a descartar o que vem de grupo, inclusive a saída e a troca de id. Ao desligar depois de ligado,
  as decisões já tomadas ficam, e nada do grupo entra.

## Janela de conectar (31/12)

Feita junto com a 95 (ledger dela, “Janela de conectar e nó”; `3a882b9d03` e `19cd50e2b3`). Para o Telegram: passo a passo e nota do @BotFather, campo “Token do bot”, “Conectado como @nome” a quem administra, recusas próprias e o aviso do disco. Provado só por testes e capturas com respostas de mentira. P9 (bot real) segue não provado: é do usuário.
