# 2026-12-17-43: falhas dos bots da pessoa sem Chief próprio

## Entregue
- Modo servidor, sem Chief de Staff próprio: o DmzBot da pessoa faz a tentativa automática única, agindo por quem pediu o turno que falhou, e ouve como terminou (`server/host/chief-notices.ts`).
- Só o que falhou em conversa privada dela; nunca sala, conversa de outra pessoa, turno pedido por outra, nem o próprio DmzBot. Quem pediu desconhecido: só avisa.
- DmzBot sem poder de Chief recebe o texto sem citar ferramentas; o de quem tem `bots.manage` já as tem e recebe o texto do Chief.
- DmzBot na mesma IA deslogada do bot que falhou não é acordado; a pessoa recebe um aviso só.
- O modo local não muda.
- À parte, para a 17-39 (commit `4cbe19328d`): falha ou adiamento de execução alheia não chega ao dono do bot nem ao Chief dele.

## Testes
`server/host/chief-notices-dmzbot.test.ts` (9), `server/identity/own-dmzbot-incidents.e2e.test.ts` (duas pessoas), vizinhos de incidentes, Chief, atores de turno e DmzBot; typecheck, lint e `pnpm i18n:check`. Vermelho visto antes da correção.

## Não provado
- Motor real.
- Permissões da retentativa de ponta a ponta: só por unidade (a origem enviada e o ator do turno que ela produz).
- Tela.

## Depois da 17-43

### 2026-12-17-46
- Rotina, webhook e gatilho de app de outra pessoa (nome, instruções, agenda, estado, tentativas, erros e eventos ao vivo) só aparecem ao autor e a quem tem `bots.manage`; vale também para as ferramentas e o prompt do bot.
- O autor muda e apaga a própria rotina sem poder editar o bot.
- Testes: `server/routine-author-list.test.ts`, `server/identity/routine-author-list.e2e.test.ts`, `server/identity/automation-others-list.e2e.test.ts`, `server/identity/automation-others-webhooks.e2e.test.ts`.

### 2026-12-17-47
- A tentativa automática de quem tem Chief próprio age por quem fez o pedido; sem saber quem, segue sem pessoa. Outra pessoa não passa a agir pelo dono.
- Testes: `server/identity/own-chief-retry.e2e.test.ts` (permissões e "sobre mim") e `server/host/chief-notices-dmzbot.test.ts`.
- Cofre e apps saem da mesma pessoa do turno, sem asserção própria. Fora do Cloud o servidor ainda não tem app nem chave pessoal.

## Achados fora do escopo
- `retry_thread` chamado pelo Chief age por ninguém, também no turno do aviso de falha (2026-12-17-48, só desenho).
- Rotina reescrita por release da biblioteca da organização fica sem autor e visível a quem vê o bot (lido no código, sem teste).
- `server/automations-lifecycle.e2e.test.ts` estoura o tempo da agenda na VM, também na base `e77c0b43d3`.
