# Relatório: passos do navegador no Chrome do servidor (2026-12-18-06)

## O que muda
No modo servidor, o bot com `recordBrowserSteps` ligado passa a gravar os passos no Chrome do servidor (`server/browser/steps.ts`): mesmo formato de evidência, mesma frase "Recorded as step N.", mesmas retenção, exclusão com a conversa e `.tar`. Só usa comandos CDP que `policy.ts` permite (nada de Runtime nem Console). Com a opção desligada, nada é lido nem capturado a mais (teste compara os comandos CDP).

## Perdas aprovadas e diferenças aceitas
- Console da página e erros não capturados fora da saúde do passo: aprovado pelo usuário, `docs/changes/decisions.md#console-da-pagina-fora-do-navegador-do-bot` (no #109, ainda fora da main).
- Aceitas pela Chefe: marcador na escala da imagem; role e nome do alvo vindos do último snapshot ou open.

## Verificação
- `server/browser/steps.test.ts` (10), fake Chrome; vermelho por módulo ausente no commit dos testes.
- `scripts/testing/browser-evidence.e2e.test.ts` com Chrome 159 real: 6 de 6, incluindo passos pelo servidor real, `.tar`, 404 em outra conversa, compartilhar e importar bot (flag mantida, sem passos no pacote) e exclusão com o bot.
- Custo com Chrome real (medianas): agent-browser clique +185 ms, fill +160 ms; Chrome do servidor clique +107 ms, fill +92 ms.
- Falha anterior à mudança: `service.test.ts` "a failed erase…" (VM como root), também na origin/main.
