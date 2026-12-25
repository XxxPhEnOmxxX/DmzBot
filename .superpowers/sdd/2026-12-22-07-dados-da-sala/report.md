# Relatório da 2026-12-22-07

Numa sala, o resultado de dados abre num painel ao lado da conversa, e o export da aba Dados baixa pelo navegador. Entrou na `main` pelos PRs #376, #411, #414 e #421 ([ledger](ledger.md)). Este relatório foi escrito em 2026-12-25, depois da entrega; nenhum teste foi rodado de novo para escrevê-lo.

## O que foi verificado

A verificação descrita em cada PR é a da branch já juntada à `main`. Os PRs não nomeiam quem rodou; pelo plano, push, PR e merge são do orquestrador.

| PR | Verificação descrita |
| --- | --- |
| #376 (D1 e D2) | 20 arquivos de teste, 387 testes, com as guardas; typecheck 0; lint 0; catálogos de tradução válidos |
| #411 (D3) | 28 arquivos de teste, 350 testes, com o e2e em servidor de teste e as guardas de junção; typecheck 0; lint 0 |
| #414 (D4) | 29 arquivos de teste, 357 testes, com as guardas de junção; typecheck 0; lint 0; catálogos válidos. Visto em servidor isolado, temas claro e escuro, 1440 e 390 px: o painel, o cartão, sem dados e falha (estes dois simulados) |
| #421 (D5) | os arquivos de teste tocados e as guardas de junção passam (o PR não dá contagem); typecheck 0; lint 0; catálogos válidos |

## Critérios de aceite da spec

A coluna “Teste” diz qual teste entrou com a mudança para o critério; o resultado dele é o descrito no PR.

| Critério | Teste |
| --- | --- |
| 1. pelo cartão, a aba abre na sala no resultado clicado | `DataResultChip.test.ts`, `RoomDataPanel.dom.test.ts` |
| 2. o seletor troca de bot; bot sem dados não aparece | `RoomDataPanel.dom.test.ts`, `server/data/routes.test.ts` |
| 3. quem não lê a sala recebe a mesma recusa | `server/data/routes.test.ts` e `per-layer.e2e.test.ts`, na rota nova; nas rotas que já existiam, não conferido |
| 4. cinco formatos baixados, sem arquivo no disco nem caminho | `server/data/routes.test.ts`, `server/data/data.e2e.test.ts` (os cinco formatos, #421) |
| 5. só o turno do bot dono recebe o resultado olhado | `server/room-viewing.e2e.test.ts`, `Composer.room-viewing.test.ts` |

## O que não foi verificado

- O teste falhar antes da implementação: nenhum dos PRs nem o registro dizem; não conferido.
- O botão de export num navegador (#376).
- Na tela: modo Avançado, a linha “Dados” em 1440 px, direita para esquerda e leitor de tela (#414; registro).
- A dica do resultado olhado no navegador (#421) e com motor real (registro).
- A suíte inteira e o gate completo (Actions desligado).
- O teste do usuário no ambiente funcional: a mudança está `entregue`, não `verificada`.
