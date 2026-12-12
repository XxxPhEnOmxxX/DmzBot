# ADR 0003 — Merge automático com o CI verde e grilling só no planejamento

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-11 |
| Escopo | plataforma |
| Alterada por | [ADR 0006](0006-merge-pelo-agente.md), no item 1: o merge passa a ser do agente, sem workflow |
| Altera | [ADR 0002](0002-pr-por-mudanca-com-ci.md), itens 1 e 3: o merge a pedido e o commit de registro na `main` |

## Contexto e problema

Pela ADR 0002, o PR pronto com o `CI` verde ainda espera o usuário pedir o merge, e depois dele vem um commit só para marcar a mudança `entregue`. A regra do `grilling` cobria qualquer escopo ambíguo, sem dizer a fase, e as rodadas de perguntas voltavam durante a execução. O usuário pediu: “quando uma mudança estiver pronta o Merge seja automático após o CI do git Hub actions e sem ficar durante o desenvolvimento também toda hora fazendo grilling o grilling é somente para planejamento” e “O auto fix também do Ci do PR deve ser obrigatório”.

O auto-merge do GitHub depende de checks exigidos por regra de branch, que respondem 403 neste repositório (privado, plano Free).

## Decisão

1. **Marcar pronto autoriza o merge.** O workflow `auto-merge.yml` roda quando termina cada workflow do PR e chama `scripts/auto-merge.mjs`, que faz o merge commit se o PR não é rascunho, a branch é `dev/<id>-<slug>` deste repositório, a última execução de cada workflow do último commit passou e a branch contém a `main` atual. Fora disso, não há merge. Segurar uma mudança é deixá-la em rascunho.
2. **O impedimento aparece no PR.** Com tudo verde e a branch atrasada, ou com o merge recusado pelo GitHub, o script grava no commit o status `Merge automático` em vermelho, com o motivo.
3. **A linha `entregue` vai na branch**, com o link do PR, antes de ele ficar pronto. Ela só chega à `main` com o merge, então o registro da `main` continua verdadeiro sem commit posterior.
4. **Auto-fix obrigatório.** Todo PR de mudança tem o acompanhamento do CI ligado logo depois de aberto, e só fica pronto com ele ligado. O agente corrige e empurra até o CI ficar verde. Falha anterior à mudança continua só classificada e corrigida na mudança dona dela.
5. **`grilling` só no planejamento**, antes do plano aprovado, em feature, remoção ou a pedido. A aprovação vale até o merge: o agente decide os detalhes dentro do plano e os registra. Desvio do plano vira uma pergunta direta, com recomendação.

## Alternativas

- **O agente fazer o merge.** Depende de uma sessão aberta quando o CI termina, e o Auto-fix só acorda a sessão em falha.
- **Assinar o GitHub Pro e usar o auto-merge nativo.** Custo e decisão do usuário; se acontecer, este workflow sai.
- **Exigir só o check `CI`.** Ele não agrega todos os jobs do `ci.yml` (o renderer smoke e o pacote Linux ficam fora) nem os outros workflows do PR.

## Consequências

- Nenhuma pessoa olha a mudança entre o PR pronto e a `main`. O controle é o plano aprovado antes e o teste no ambiente funcional depois.
- O job tem `contents: write`. Por isso roda o script da `main`, nunca o código do PR, e só para branches deste repositório.
- Cada workflow do PR que termina verde custa um minuto de Linux, cerca de US$ 0,006.
- Uma falha já existente na `main` segura todos os PRs que a encontram até a mudança dona dela entrar; o merge com CI vermelho continua a pedido do usuário.
- O token do Actions pode não ter permissão para o merge de um PR que altera `.github/workflows/`. Nesse caso o status fica vermelho e o merge é manual, a pedido.
- O merge feito pelo token do Actions não dispara outros workflows, como o push na `main` ou o `ci-stop-closed.yml`. Com `CI_MAIN_PUSH` desligado, nada muda; ligá-lo exige rever isto.
- Dois PRs que terminam no mesmo instante podem passar ambos pela conferência da `main` antes de qualquer merge.

## Migração e verificação

`scripts/auto-merge.test.ts` trava as condições, as permissões e a lista de workflows. O workflow só vale depois de estar na `main`: o PR desta mudança tem merge manual, autorizado no plano, e o próximo PR de mudança é a primeira execução real.
