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
- Sem Chrome nem agent-browser nesta VM: os e2e ficam para o CI; o custo abaixo é por contagem de comandos.

## Custo por ação com a gravação ligada (um clique)

- Chrome do servidor, medido no fake (`server/browser/steps.test.ts`): +6 comandos CDP (de 15 para 21), sem espera; +6 ms em processo (3 → 9 ms), sem latência de Chrome.
- agent-browser (antes), contado no código de `BrowserSteps`: a gravação soma geometria antes e depois, caixa do alvo, quadro de animação, pelo menos uma sondagem de requisições (`settle`, com espera de 50 ms até 1,5 s) e a captura: ao menos 6 leituras pelo relé, mais a espera do `settle`.
- Tempo real de parede nos dois: não medido aqui (sem Chrome na VM); o e2e do agent-browser registra `stepsMs`; no servidor, cada passo guarda `timing.engineMs` e `captureMs`, que o e2e do servidor pode ler no CI.
