# Resumo do dia por pessoa (2026-12-17-16)

Plano para aprovação. Causas lidas no código; nada testado.

## Hoje no modo local
- Com um app conectado, o DmzBot ganha a rotina "Keep an eye on my day" (`server/host/proactive.ts:271`), que lê Gmail ou Outlook e a agenda em modo de leitura e rascunho.
- O resumo é um cartão por dia na conversa do DmzBot, com pendências, rotinas, conflitos de agenda e e-mails, e aviso de manhã (`server/host/brief.ts:519,542`).
- Sem app conectado, não há rotina nem resumo. Pausar ou apagar a rotina desliga.

## O que falta no servidor
- `server/host/proactive-owner.ts:14` exclui todo DmzBot com pessoa, e sobra um resumo por servidor, no Chief comum.
- `brief.json` guarda um só estado (`server/host/brief.ts`); presença e dispensar pedem administrador (`brief.ts:576`, `server/routes/presence.ts`).
- Ninguém tem conexão própria: `server/index.ts:1228` cria as conexões por pessoa com `team: null`. O Composio do servidor é da empresa.

## Solução (opção A, base de todas)
- Um resumo por pessoa: estado em `brief/<pessoa>.json`, na conversa privada dela com o DmzBot dela.
- A rotina é criada no DmzBot da pessoa, como dela, com `checks: ["runs"]`. Pausar e apagar seguem iguais.
- Fontes: `needsYouNow` e `todayReport` filtrados pela visibilidade dela, mais as rotinas dela. O app da empresa nunca é lido (`mayRead` falso).
- Sem conexões (hoje, todos): o cartão traz só pendências e rotinas; sem nada a dizer, não há cartão.

## Opções para e-mail e agenda
| | Entrega | Tamanho | Depende de | A pessoa perde |
| --- | --- | --- | --- | --- |
| A | só fontes internas antes do 4b; e-mail e agenda com a 13-12b | M | 14-28 (tarefa 10), 13-12b depois | e-mail, agenda, conflitos, rascunhos e preparo de reunião até a 13-12b |
| B | A, mais o mínimo de conexão própria da 13-12b (Gmail, Outlook, Agenda), sobre `PeopleConnections` (`server/team-connections.ts`) | G | A, chave de projeto do Composio da empresa, id estável no lugar da raiz da 13-11 (Q270), liberar `connections.own` (`shared/identity/permissions.ts:61`) | nada no resumo |
| C | A, mais o app da empresa só quando o endereço do perfil do Gmail (`server/connected-reads.ts:389`) e o calendário principal são o e-mail de login da pessoa | M | A | quem não pode conectar app da empresa (membro comum) segue sem; Outlook e e-mail diferente do login também |

Recomendo **A e depois B, as duas antes do 4b**: A não é jogada fora, B é a única sem perda e devolve também as conexões próprias abaixo. C entrega e-mail pessoal a uma conta que todos os bots da empresa usam.

## Perda fora do resumo
No modo local a pessoa conectava os próprios apps e os usava em conversas, rotinas, cartões de conexão, códigos de login por e-mail e gatilhos. No servidor, o membro não conecta nada seu: `/api/connectors/*` pede `connectors.manage` e `/api/team/my-connections` responde 404 sem time (`server/routes/team-connections.ts`). O inventário cita só uma linha em "(d) 13-12", e a 13-12 não está na lista de antes do 4b: na prática é perda fora do plano de paridade.

## Quem vê o quê
- Cada um vê e dispensa só o próprio cartão. Outra pessoa, administrador incluído, não lê, não dispensa e não recebe o aviso.
- A liberação é só presença e dispensar para o dono do cartão (hoje `server.manage`, Q351).

## Arquivos
`server/host/proactive-owner.ts`, `proactive.ts`, `brief.ts`, `server/routes/presence.ts`, ligação em `server/index.ts`. B acrescenta `server/host/team-connections-host.ts`, `server/routes/team-connections.ts`, `shared/identity/permissions.ts` e a tela de conexões.

## Testes (arquivo novo, duas pessoas)
- cada pessoa recebe o próprio cartão; a segunda não o vê nem o dispensa;
- conta conectada pela empresa não aparece no cartão de ninguém;
- rotina pausada desliga só o dela; sem nada a dizer, não há cartão;
- B: a conta de uma pessoa não serve o turno nem o resumo da outra.

## Dependências e riscos
- 14-28 tarefa 10 (rotina age como quem a criou). 13-11 e 13-12: só para B. 16-15: nenhuma.
- Um resumo por pessoa multiplica rotinas; a de `runs` só chama o modelo quando há o que relatar (confirmar no teste).
- Confirmar que o membro pausa a própria rotina com `routines.create`.

## Tamanho
A: M. B: G. C: M.

## Perguntas
1. E-mail e agenda antes do 4b (B), depois (A) ou só para quem tem a conta na empresa (C)? Recomendo A e depois B, ambas antes do 4b. Com B, cada pessoa conecta o próprio e-mail e o resumo vem completo, e o 4b demora mais.
