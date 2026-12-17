# Ledger — controle do navegador (2026-12-17-52)

Correção aprovada pelo usuário em 17/12 (`decisions.md#controle-do-navegador`). Sai da branch da 2026-12-17-50 (#113).

## Causa

O portão de acesso pede só `view` para GET, e o v2 é um upgrade de websocket. A rota passava `canOperate` só pelo
`?interactive` do cliente, desde e887f7034d. O v1 recusava as ações (POST pede `chat`), mas a posse tomada antes de um
rebaixamento durava até o visor fechar.

## Decisões

- Uma regra só, em `server/host/bot-operate.ts`: nível `chat` ou `edit` lido a cada uso. A rota dos visores a usa pelo
  pedido e o portão de rede (`mayDrive`, 2026-12-17-50) pela chave da pessoa.
- Pela chave, quem tem `bots.manage` conta como quem gerencia: antes, `mayDrive` não via essa permissão, e a pessoa
  podia operar o visor e ter a conexão recusada.
- v2: `canOperate` na abertura é `interactive` e permissão. Rebaixado, a mensagem seguinte (ou a conferência de 5 s)
  fecha o visor com a reconexão (1012), que solta a posse; o painel volta sozinho, só assistindo.
- v1: a posse é solta na mudança de audiência ou em até 5 s; o visor segue aberto e passa a dizer `canOperate: false`.
- Desktop (VNC): `allowInput` confere a permissão a cada mensagem.
- Tela: sem botão de tomar o controle, com `serverError.bot.viewOnly` como motivo; sem texto novo.

## Limites

- Quem é promovido de `view` a `chat` com o visor aberto precisa reabrir o painel.
- O motor `agent-browser` recusa as ações pelo portão, como antes, mas não ganhou a soltura da posse no rebaixamento; no
  modo servidor o motor é sempre `chrome`.
- Painel nativo do aplicativo de computador e computadores (VM, nuvem, telefone) não foram tocados.
- Não exercitado com um Chrome de verdade: a VM não tem um. No e2e só o processo do Chrome é falso.
