# Ledger: motor adiantado por pessoa (2026-12-18-01)

Aprovações: plano da Chefe 2 (desenho de 18/12, com a caixa de e-mail por pessoa dentro e `PRESTART_MOST` em 2); critérios do usuário em `docs/changes/decisions.md#conexoes-proprias` e `#rotinas-com-a-conta-da-pessoa`.

| Passo | Commit |
| --- | --- |
| C1: lançamento guardado por (bot, dono), arquivo com chave `bot|dono` | f482546915 |
| C2: `composioOwn` adianta, só para a conversa privada de quem o montou | 6a6ca4b818 |
| C3: o `shape` acompanha o que o turno faria com os apps próprios (`ownAppsServe`, o mesmo `blocked()` do turno) | a973c3ebdd |
| C4: o arquivo guarda um por pessoa e nenhum bearer | eea77e7de7 |
| e2e Ana e Bia (e-mail e apps próprios) | 611d651142 |
| e2e do e-mail registra o tempo da primeira mensagem | c3ac2fa4e8 |

## Decisões tomadas na execução

- Chave do lançamento: `bot|audiência` (a audiência da conversa; vazia no modo local). Arquivo no formato antigo é ignorado, sem migração.
- `LAUNCHES_KEPT` sobe de 32 para 256 (entradas pequenas); `PRESTART_MOST` continua 2 no servidor inteiro.
- Lançamento com apps próprios: só se guarda e só se usa quando todo bearer nomeia (`connectorsFor`) a pessoa dona da conversa, que tem de ser privada dela. Rotina, webhook e turno sem pessoa não gravam nem apagam.
- O `shape` ganha "own-apps"/"no-own-apps"; se a pessoa perde o acesso entre o adiantamento e a mensagem, o recheck de 1 s solta o motor, e o `argsKey` do driver é a rede final.
- O código por e-mail do `fill_login` é resolvido por turno (`emailHost.codeAccounts`) e não faz parte do lançamento; sem teste novo.
- Desconectar um app não tira o servidor de apps próprios do turno hoje (a pessoa continua com acesso); o motor adiantado concorda com o turno.
- "Perde `connections.own`": o caso do e2e depende do #129 (17-55, `mayConnect` dentro de `blocked()`), que o `shape` usa sem mudança.

## Falha do CI no #139 (18/12)
- O `owner-configures-by-chat.e2e` falhou no shard 1/12. A causa já existia na main: na 6dd8224861, falhou 1 vez em 15 rodadas; com o #139, 5 em 19. O motor falso escolhia o passo pela contagem de turnos do bot, e a nova tentativa do DmzBot da pessoa (`host/chief-notices.ts`) depois de um turno que falhou às vezes consumia o passo seguinte. Nenhum turno rodou com as permissões de outra pessoa: os "needs bots.manage" do evidence são recusas legítimas, no turno de quem pediu.
- Correção no teste: cada pedido leva uma marca única, e o passo só vai ao turno que a traz (modo `script` do fake).
- Para avaliar depois, sem mexer agora: a recusa por permissão gera uma nova tentativa, que é um turno a mais e tem custo. Vale ver se essa recusa deveria encerrar o pedido. Observação: no fake, um resultado de ferramenta com `isError` derruba o turno. É preciso conferir se, com o motor real, uma recusa chega a contar como turno que falhou.
