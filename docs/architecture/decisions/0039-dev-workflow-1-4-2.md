# ADR 0039 — Dev Workflow 1.4.2, com a conferência sobre um arquivo por mudança

> **Emenda de 2026-12-29:** o framework passa à 1.5.0, que só acrescenta à tabela de [capacidades de design](../../../.harness/design/capabilities.md) a origem de cada skill, a regra de ler antes de instalar e o aviso sobre hook automático. Nada do núcleo muda. As skills adotadas e a revisão lida de cada uma estão na [decisão de 2026-12-29](../../changes/decisions/2026-12-29-skills-de-design.md). `.harness/state.json` passa a dizer 1.5.0.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-28 |
| Escopo | plataforma |
| Mudanças | 2026-12-28-19 |
| Emenda | [ADR 0001](0001-adocao-do-framework.md), só na versão do framework |

O usuário aprovou o plano em 2026-12-28, depois de ver a comparação das duas versões. **Citação:** “Aprovo”.

## Contexto e problema

O DmzBot usa o Dev Workflow desde 2026-12-09, na versão 1.0.0, e mudou o núcleo dele várias vezes desde então (ADRs 0002, 0003, 0006 e 0019). A 1.4.2 traz recuperação do estado, retomada entre sessões, um ledger com campos fixos, conferência estrutural dos registros e design sob demanda. Copiar o modelo novo por cima apagaria as emendas locais, e a conferência dele não serve como veio: lê só a tabela de `docs/changes/README.md`, que aqui é histórico desde a ADR 0019, e acusa 20 erros na `main`.

## Decisão

1. **O framework passa à 1.4.2 por junção, não por cópia.** O núcleo (`.harness/core.md`) recebe as frases novas e mantém todas as emendas locais. Em `.harness/state.json` muda só `version`; cenário, estado e datas ficam. O bootstrap não se repete.
2. **Entram** a recuperação (`.harness/recovery.md`), a retomada (`.harness/retomada.md`), a classificação, o protocolo e as capacidades de design (`.harness/design/`), os guias de `docs/design/_templates/`, os modelos de ledger e de diagnóstico, o mapa de implementação do charter, a rastreabilidade de spec, plano e relatório, e os scripts do hook da 1.4.2.
3. **A conferência é a do DmzBot.** As mesmas regras ficam em `scripts/changes.mjs`, sobre `docs/changes/registro/<id>.md`, e `scripts/changes.test.ts` as roda no job `static`. `.harness/check-context.sh` e `.ps1` são só lançadores. A tabela histórica também é conferida.
4. **O ledger de oito campos vale para mudança com id a partir de 2026-12-29.** A data está em `LEDGER_FIELDS_FROM`. As mudanças abertas até 2026-12-28, em andamento ou não, e os ledgers delas ficam como estão.
5. **Cada agente adota a retomada e o ledger novo a partir da próxima tarefa dele,** não no meio de uma entrega.
6. **O design passa a ser sob demanda.** O agente propõe o nível D0–D4 junto da trilha, no registro da mudança; na dúvida entre D2 e D3, é D3. O `DESIGN.md` vale sempre, e a conferência em Midnight e Daylight e os roteiros de tela continuam em toda mudança de tela.

## A regra local que mudou

É a única regra local que a 1.4.2 mudou:

| Antes, no `AGENTS.md` | Na 1.4.2, que passa a valer |
| --- | --- |
| “Siga DESIGN.md e use Impeccable.” | “D0–D2 com cobertura dispensam skills visuais. Para D3, D4, lacuna ou auditoria especializada aprovada, siga `.harness/design/protocol.md`.” |

O Impeccable deixa de ser obrigatório em D0 a D2 com o padrão coberto e continua em D3, D4, lacuna e auditoria aprovada. A decisão foi do Chefe, por delegação, em 2026-12-28, e o usuário pode revê-la. O motivo: o design sob demanda é o propósito declarado da 1.1.0 do framework, que é do próprio usuário.

## O que foi adaptado

- **Recuperação:** sem as linhas do bootstrap em andamento. Um estado `virgem` aqui é sempre inconsistência.
- **Retomada:** lê o arquivo da mudança e `docs/changes/decisions/`, não a tabela nem o `decisions.md`. O checkpoint de correção e ajuste vai no corpo do pull request, que já é o registro deles.
- **Protocolo de design:** o grilling continua só no planejamento; uma lacuna durante a execução vira pergunta direta ao usuário quando é desvio relevante.
- **Capacidades de design:** só o Impeccable está adotado; as outras skills da tabela são exemplos.

## O que não entrou

- **O hook ligado.** Os scripts foram atualizados, mas o hook segue desativado (ADR 0001).
- **Skills novas.** Nenhuma é instalada.
- **O roteiro de bootstrap.** O projeto já está inicializado.
- **As frases do núcleo 1.4.2 que as emendas locais substituíram:** aprovação só do plano, delegações em `decisions.md`, registro numa tabela, grilling para qualquer escopo ambíguo e `entregue` antes do merge.
- **As colunas novas da tabela de contextos** (responsabilidade, entradas e testes). A responsabilidade já está no `ROADMAP.md` e as entradas, em cada charter.

## Alternativas

- **Copiar o modelo e reaplicar as emendas:** o risco de perder uma regra é maior do que ao juntar frase a frase.
- **Trazer a conferência em Bash e PowerShell adaptada:** seriam três leitores do registro para manter iguais.
- **Exigir os oito campos de todos os ledgers:** reescreveria história e interromperia as entregas em curso.
- **Ficar na 1.0.0:** a retomada entre sessões continuaria sem formato fixo, e a VM caiu duas vezes em 2026-12-28.

## Consequências

- Uma feature nova em andamento sem ledger, ou com campo faltando, deixa o `static` vermelho.
- Os guias adaptados divergem do modelo. A próxima atualização compara de novo, a partir desta ADR.
- A conferência olha a forma. Se a aprovação vale ou a evidência é real, quem confere é o agente.

## Verificação

`scripts/changes.test.ts` prova cada regra com casos que falham e passa na `main` sem tocar em registro ou ledger existente. O hook novo, rodado à mão, aceita o estado e o contrato do DmzBot em silêncio.
