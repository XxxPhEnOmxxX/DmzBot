# Ledger: passos do navegador no Chrome do servidor (2026-12-18-06)

Aprovações: desenho aceito pela Chefe 2 e pela Chefe em 18/12; pergunta 7a decidida por elas (mantém o conjunto de ferramentas gravadas de hoje).

| Passo | Commit |
| --- | --- |
| Testes vermelhos: `server/browser/steps.test.ts`, fake com leitura de geometria, e2e do servidor com pacote e separação | (ver `git log`) |
| `server/browser/steps.ts` e a passagem do contexto até o driver (`engines.ts`, `service.ts`, `host/browser.ts`) | (ver `git log`) |
| Linha da 18-06, plano do navegador e este ledger | (ver `git log`) |

## Decisões tomadas na execução

- A gravação mora em `server/browser/steps.ts`; `service.ts` só embrulha a execução da ferramenta e devolve a falha do driver como resposta (a mesma que já devolvia), para anexar a frase.
- Só se grava com `ctx.record`; sem ele nada é lido nem capturado (teste compara os comandos CDP com e sem contexto).
- Exportados de `server/browser-steps.ts` (sem mudar comportamento): `parseGeometry`, `pageKey`, `labelFocus`, `clean`, `FRAME_SCRIPT`, `JPEG_QUALITY`, `CODE_LATCH_MS`, `SECRET_TARGET`.
- O marcador usa a escala da imagem (1 pixel por pixel CSS), não o dpr: o agent-browser desenhava em pixels de dispositivo.
- `health` do passo vem do relatório que o driver já lê para a linha do resultado (falhas de requisição e Log); `errors` e `console` de página não existem sem Runtime/Console.
- O Chrome e o agent-browser pinados foram baixados para a pasta do próprio worktree (aprovado pelo usuário em 17/12, memória `testes-amplos-vao-para-o-ci`).

## Custo por ação com a gravação ligada (um clique)

- Chrome do servidor, medido no fake (`server/browser/steps.test.ts`): +6 comandos CDP (de 15 para 21), sem espera; +6 ms em processo (3 → 9 ms), sem latência de Chrome.
- agent-browser (antes), contado no código de `BrowserSteps`: a gravação soma geometria antes e depois, caixa do alvo, quadro de animação, pelo menos uma sondagem de requisições (`settle`, com espera de 50 ms até 1,5 s) e a captura: ao menos 6 leituras pelo relé, mais a espera do `settle`.
- Tempo real, Chrome 159 pinado (`.dmz-scratch/verify-tools`), página local, medianas de 14 ações alternando gravação desligada e ligada na mesma sessão, VM com memória apertada (18/12):
  - agent-browser: clique 190 → 375 ms (+185), fill 227 → 387 ms (+160).
  - Chrome do servidor (`DMZ_BROWSER_SANDBOX=0`, por ser root): clique 68 → 175 ms (+107), fill 74 → 166 ms (+92).
  - A gravação custa menos no Chrome do servidor e o clique desligado já é 3x mais rápido; não piorou. Os números têm ruído (VM compartilhada); a medição foi um teste temporário, não commitado.

## Perdas aprovadas e diferenças aceitas

- Console da página e erros não capturados saem da saúde do passo no Chrome do servidor (exigiriam Runtime ou Console, proibidos pela política anti-detecção): aprovado pelo usuário, âncora `docs/changes/decisions.md#console-da-pagina-fora-do-navegador-do-bot` (no #109, ainda fora da main). A asserção "Boom on load" do e2e saiu de vez.
- Aceitas pela Chefe: marcador na escala da imagem (1 px por px CSS) e role/nome do alvo vindos do último snapshot ou open.

## Falha anterior à mudança

- `server/browser/service.test.ts` "a failed erase reaches the caller and leaves the profile restartable, not stuck closing" falha também na origin/main (rodada pela Chefe 2: 1 falha, 46 passam), por a VM rodar como root.

## Vermelho

- `steps.test.ts` no commit 7d22986864 (só os testes): `Error: Cannot find module './steps.ts'`, "Test Files 1 failed, Tests no tests". É o vermelho por módulo ausente, não por comportamento errado.
