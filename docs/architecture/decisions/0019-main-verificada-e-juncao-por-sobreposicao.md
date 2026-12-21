# ADR 0019 — A `main` é verificada depois de cada merge, e um PR só a junta de novo com sobreposição

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-21 |
| Escopo | plataforma |
| Altera (`supersedes` parcial) | [ADR 0002](0002-pr-por-mudanca-com-ci.md), item 3 (a branch contém a `main` atual no merge) e item 4, só no push na `main`; [ADR 0006](0006-merge-pelo-agente.md), item 1 (a branch contém a `main` atual) e item 5 (a `main` trazida em cada PR). O resto das duas continua |

## Contexto e problema

O merge exigia a `main` atual na branch, e o CI não rodava na `main`. Assim, cada merge obrigava os outros PRs verdes a juntar a `main` e repetir a execução inteira, de 21 a 28 minutos. De 18 a 21/12 isso aconteceu 50 vezes, e só uma dessas execuções falhou. O registro de mudanças aumentava o custo: todo PR editava a mesma tabela e o fim do mesmo arquivo de decisões, e a junção quase sempre tinha conflito de texto.

A regra não cobria o caso contrário: o CI saía `skipped` no push na `main`, porque a ADR 0002 o desligou quando o repositório era privado e pago por minuto. Hoje ele é público, e os runners padrão são gratuitos nele.

## Decisão

1. **O CI roda na `main` depois de cada merge.** Roda o conjunto fixo da lane main, sem depender do que o `ci-scope` escolheu no PR: o build, os doze shards do Linux com os e2e lentos e todas as checagens do Linux x64. Windows e macOS seguem as variáveis deles. A variável `CI_MAIN_PUSH` passa a desligar (`off`), em vez de ligar. Um push só de documentos roda o mínimo, e só se o commit anterior teve CI verde.
2. **Um PR verde só junta a `main` de novo com sobreposição.** `scripts/pr-needs-main.mjs <branch>` responde SIM quando, desde a base comum, há conflito de texto, o mesmo arquivo ou a mesma pasta imediata dos dois lados, um arquivo que vale para tudo de um dos lados, ou uma base com mais de 10 merges ou 24 horas de atraso. Erro ou dúvida é SIM. Em documentos só conta o conflito de texto. Antes de marcar pronto, a `main` continua a ser trazida.
3. **Com a `main` vermelha, nenhum merge.** O script lê a última execução concluída na `main`; se não consegue ler, também não se faz o merge. Uma execução em curso não segura os merges. A exceção é o PR que corrige ou reverte a quebra, com o próprio CI verde. Quem fez o merge que quebrou a `main` classifica a falha e cuida dela.
4. **Cada mudança tem um arquivo no registro**, `docs/changes/registro/<id>.md`, com o estado e as decisões dela; as decisões que não são de uma mudança ficam em `docs/changes/decisions/`. A tabela do `README.md` e o `decisions.md` viram histórico, sem reescrita. `scripts/changes.mjs` junta os dois na leitura.

## Alternativas

- **Ligar `CI_MAIN_PUSH` nas configurações.** Depende de um ajuste fora do repositório, que uma cópia perde sem aviso.
- **Só o mesmo arquivo, sem a pasta.** Evitaria mais duas execuções em 21/12, mas deixaria passar mudanças vizinhas no mesmo módulo.
- **Sobreposição pelo grafo de imports.** `server/index.ts` alcança quase todo o servidor, então quase todo par de mudanças se sobrepõe.
- **Fila de merge do GitHub.** Só existe em repositórios de organização.
- **Segurar os merges durante a execução da `main`.** Volta a permitir um merge a cada 25 minutos.
- **`merge=union` nos arquivos do registro.** Pode duplicar a linha de uma mudança sem avisar.
- **Índice gerado e commitado.** Voltaria a ser o arquivo que todos editam.

## Consequências

- Na simulação da regra sobre as 50 re-execuções, 11 seriam evitadas; em 21/12, com PRs pequenos, 6 de 11. O ganho é maior quanto menores os PRs.
- A `main` pode ficar vermelha por um PR verde. A execução dela mostra isso em cerca de 25 minutos, e cada merge tem a própria execução, que aponta o culpado. Outros merges podem entrar nesse intervalo.
- A execução da `main` disputa runners com as dos PRs. Em execuções sobrepostas, a fila medida foi de até 7 minutos por job.
- `docker.yml`, `server-installer.yml` e `server-update-e2e.yml` continuam só nos PRs que tocam os arquivos deles: uma quebra ali não aparece na `main`.
- Ler o que está aberto deixa de exigir a tabela inteira do histórico.

## Migração e verificação

As mudanças com id até 2026-12-21 podem terminar no formato antigo do registro; id e decisão a partir de 2026-12-22 só entram no novo. A primeira execução na `main` é a do merge desta mudança; até ela terminar, o script responde “não sei”. Travam a decisão: `scripts/ci-workflow.test.ts`, `scripts/ci-scope.test.ts`, `scripts/pr-needs-main.test.ts`, `scripts/changes.test.ts` e `scripts/clean-branches.test.ts`.
