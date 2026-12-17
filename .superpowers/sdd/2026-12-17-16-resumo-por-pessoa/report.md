# 2026-12-17-16 — Resumo do dia por pessoa (opção A)

## Seção por seção do cartão local (`server/host/brief.ts`, `facts`, e `brief-cards.ts`)

| Seção | No resumo por pessoa |
| --- | --- |
| Abertura | Fica, com texto próprio: e-mail e agenda não são consultados |
| Precisa de você: perguntas, aprovações, limites, login, conexão | Fica, pelo que a pessoa lê e pode resolver |
| Precisa de você: rotina que falhou ou não rodou | Fica |
| Precisa de você: e-mails esperando resposta, com "Redigir" e "Dispensar" | Sai (e-mail) |
| Precisa de você: conflitos de agenda, app que não pôde ser lido, "não organizei" | Sai (e-mail e agenda) |
| Sua agenda, cartões de preparo e de lembrete de reunião | Sai (agenda) |
| E-mails importantes e os que esperam a próxima organização | Sai (e-mail) |
| Rotinas concluídas, com "Abrir" e "Abrir página" | Fica; sozinhas já justificam o cartão |
| Ideias do sonho noturno | Fica: o DmzBot da pessoa sonha só com as conversas privadas dela e não grava memória |
| Linha e aviso da manhã | Não existiam: `createProactive` não recebe `morning` em `server/index.ts` |
| Aviso de novidade e atualização ao voltar (1º acesso do dia ou 3 h fora) | Fica |

E-mail e agenda voltam com a 2026-12-17-21; `mayRead` em `server/host/proactive.ts` é o ponto único a trocar.

## O que some para quem usava o resumo compartilhado

No modo servidor, o Chief comum deixa de ter a rotina "Keep an eye on my day" e o cartão sobre os apps da empresa:
e-mails, agenda, conflitos, rascunhos, preparo e lembrete de reunião a partir das contas da empresa. Esse cartão
também juntava, pela leitura do código, as execuções das rotinas de todos.

## Limites decididos

- Cartões de dias anteriores ficam no histórico da pessoa, mesmo com linhas de um bot que ela depois perdeu; só o de hoje é refeito.
- O cartão é atualizado na verificação da rotina do resumo (a cada 15 minutos), na chegada e quando o acesso muda, como no modo local.
- Resultado de rotina compartilhada que fica numa conversa que a pessoa não lê não aparece no resumo dela.
- Sem `routines.create` não há resumo; com a permissão, ele é criado no acesso seguinte. A tela não tem botão que o ofereça.
- Excluir a rotina desliga o resumo de vez; pausar e reativar seguem como em qualquer rotina.
- As ideias custam uma chamada ao modelo do bot por pessoa e por noite, só com o resumo ligado e duas conversas ou mais.

## Teto de gasto do sonho

- O sonho da noite de um DmzBot de pessoa só começa se o trabalho sem ninguém esperando pode gastar: limite mensal e
  tetos de uso do servidor e do bot (`maySpend` em `server/index.ts`; `dreams` em `server/host/person-briefs.ts`).
- A chamada confere o limite mensal outra vez (`booked` em `server/side-jobs.ts`) e é lançada no uso do bot da pessoa,
  então conta nos tetos.
- Achado anterior à mudança, não corrigido: os demais trabalhos de memória (arrumação e captura) contam como "alguém
  esperando" (`assertWithinBudget` de `createSideJobs`, `server/index.ts`), e um teto de uso que para só o trabalho
  automático não os segura.

## Vistos nas capturas, anteriores à mudança e não corrigidos

- A mensagem de acompanhamento do DmzBot (`helperIntro.followup.offer`) oferece conectar e-mail e calendário, o que um
  membro não consegue no modo servidor até a 2026-12-17-21.
- O motivo de uma execução que falhou aparece em inglês no cartão e na conversa em pt-BR
  (`routines.server.overOwnLimit`, `server/routine-lines.ts`).

