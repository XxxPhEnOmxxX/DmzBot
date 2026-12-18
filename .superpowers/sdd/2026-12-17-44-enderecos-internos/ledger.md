# Ledger — endereços internos liberados e prévia do bot (2026-12-17-44, -49 e -54)

Aprovado pelo usuário em 17/12 (`docs/changes/decisions.md#enderecos-internos-liberados` e `#previa-do-bot`). A emenda à
ADR 0012 (§5.1, itens 5.5 a 5.8) veio antes do código, em commit próprio.

## Decisões

- Duas listas (`apps`, `browser`), vazias no começo, de endereço exato (esquema, host, porta). IPs gravados ao salvar e
  conferidos a cada conexão e redirecionamento. Só `agents.network`; cada mudança vai à Auditoria (grupo `agents`).
- Nunca se libera: metadados de nuvem, link-local, reservados, fdaa::/16, portas do DmzBot, 2375, 2376, 5432, 3306, 6379,
  27017, 9200 e 2019. Só classes privada, loopback e esta máquina.
- Aplicativos vale pela identidade do conector (a entrada `postiz` do cartão), não pelo par host:porta; um MCP próprio de
  alguém no mesmo endereço continua recusado (teste obrigatório em `server/postiz/release.test.ts`).
- Regra de http: só em loopback; rede privada só com https (o usuário confirmou que o Postiz da empresa tem https).
- Sites vale só no portão do navegador, e passa na lista do servidor só ali; a lista própria do bot continua restringindo
  (um bot com `networkAllow` só alcança site liberado dado por nome). O shell não ganha nada.
- Prévia: cada bot vê só a própria. `who` ganhou `threadId` (turno que detém a sessão; senão a última conversa que a
  deteve). Ponte Node (alternativa A) porque a caixa com relay não usa `socat`.

## Memória do relay compilado (limite aprovado: 70 MB por motor)

Método: `server/bot-box/box-bridge.ts` compilado com esbuild (inclui `relay.ts`), Node 24.24; rodado direto e dentro de
`bwrap --unshare-net --unshare-pid` com um relay aberto por `openBoxRelay` e um app de resposta de 64 KB; lido de
`/proc/<pid>/smaps_rollup`. A VM não tem `socat`.

| Situação | RSS | PSS | Privada |
|---|---|---|---|
| Node vazio | 42,7 MiB | 9,6 | 8,1 |
| Ponte parada, fora da caixa | 49,3 | 11,0 | 9,3 |
| Ponte parada, dentro da caixa | 48,9 | 10,8 | 9,3 |
| Após 200 pedidos pelo relay | 63,7 | 20,1 | 18,4 |

Os sinalizadores de memória (max-old-space 16, semi-space 1, v8-pool-size 1, --jitless) não mudaram nada relevante. A
medição é anterior ao byte de confirmação do relay (mudança de poucas linhas).

## Limites

- Sem preview para navegador dividido entre bots, nem para processo que várias conversas dividem (OpenCode compartilhado).
- O motor fica ligado enquanto um painel olha a prévia: até 30 min contados do primeiro acesso, e a falta de memória o
  fecha como a qualquer motor mantido.
- Conexões MCP por SSE já abertas seguem depois de retirar a entrada da lista; a conexão seguinte é recusada.
- Verificação de chave do Postiz antes de salvar usa o endereço digitado (ainda não há entrada guardada); o cartão é só de
  `connectors.manage` e a lista continua exigindo o endereço exato.
