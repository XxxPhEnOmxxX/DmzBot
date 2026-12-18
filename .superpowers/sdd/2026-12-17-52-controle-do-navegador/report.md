# Relato — 2026-12-17-52

## Vermelho antes

- `server/identity/browser-view-control.e2e.test.ts` (servidor de identidade inteiro, rotas e websocket reais): 3 de 6
  falharam. `view` recebia `canOperate: true` e suas ações chegavam ao Chrome; rebaixado com o controle na mão, seguia
  clicando, digitando e navegando; a posse do v1 não se soltava.
- `server/browser/desktop/views.operate.test.ts`: a tecla de quem foi rebaixado chegava à tela.
- `src/components/browser/ChromeRow.watchOnly.test.ts`: o botão de tomar o controle aparecia.

## Verde depois

- Visores, visor desktop, rotas dos visores, `server/host/browser.test.ts`, `server/host/bot-*`, rede dos bots, o e2e
  novo, catraca do `index.ts` (14505) e `ci-scope`: 415 passaram, 22 pulados. `server/host/bot-operate.test.ts` (a regra pela chave): 2 passaram.
- `ChromeRow`, `browser-stream-v1` e `BrowserPanel*`: 100 passaram.
- Typecheck e lint limpos.

## Testes existentes mudados

`server/routes/browser-viewers.test.ts` e `server/browser/viewers/stream-v2.e2e.test.ts`: só `mayOperate: () => true`
na montagem da rota.

## Não provado

Com um Chrome de verdade; a tela num navegador de verdade; a reconexão automática do painel depois do 1012 (o e2e abre
um visor novo).
