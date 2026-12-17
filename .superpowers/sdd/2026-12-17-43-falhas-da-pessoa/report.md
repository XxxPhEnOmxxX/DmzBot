# 2026-12-17-43: falhas dos bots da pessoa sem Chief próprio

## Entregue
- Modo servidor, sem Chief de Staff próprio: o DmzBot da pessoa faz a tentativa automática única, agindo por quem pediu o turno que falhou, e ouve como terminou (`server/host/chief-notices.ts`).
- Só o que falhou em conversa privada dela; nunca sala, conversa de outra pessoa, turno pedido por outra, nem o próprio DmzBot. Quem pediu desconhecido: só avisa.
- DmzBot sem poder de Chief recebe o texto sem citar ferramentas; o de quem tem `bots.manage` já as tem e recebe o texto do Chief.
- Quem tem Chief próprio e o modo local: sem mudança.
- À parte, para a 17-39 (commit `4cbe19328d`): falha ou adiamento de execução alheia não chega ao dono do bot nem ao Chief dele.

## Testes
`server/host/chief-notices-dmzbot.test.ts` (9), `server/identity/own-dmzbot-incidents.e2e.test.ts` (duas pessoas), vizinhos de incidentes, Chief, atores de turno e DmzBot; typecheck, lint e `pnpm i18n:check`. Vermelho visto antes da correção.

## Não provado
- Motor real.
- Permissões da retentativa de ponta a ponta: só por unidade (a origem enviada e o ator do turno que ela produz).
- Tela.

## Achados fora do escopo
- Retentativa automática do Chief próprio age por ninguém no modo servidor (`turn-actor.ts`, `directOrigin`); levado ao usuário.
- `retry_thread` chamado pelo Chief também age por ninguém.
