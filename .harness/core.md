<!--
Núcleo do framework de desenvolvimento. O bootstrap copia para o AGENTS.md do
projeto todas as seções até "Seções do projeto", exceto que, das duas seções de
fase, só a da fase vigente entra (com o título "Fase do projeto"). Os trechos
entre colchetes angulares são preenchidos pelo grilling. Este núcleo só muda no
projeto por ADR própria.
-->

## Autoridade e aprovação

No escopo do projeto, siga esta precedência: decisão explícita mais recente do usuário, plano aprovado, este arquivo, `ROADMAP.md`, instruções de skills/plugins e padrões do código.

Antes de modificar o repositório, apresente um plano com escopo, arquivos, decisões, validações e efeitos externos. A aprovação vale para esse plano até o merge: decida os detalhes dentro dele e registre-os no PR ou no ledger. Só desvio relevante volta ao usuário, em pergunta direta com recomendação.

Exigem aprovação explícita: o plano de cada mudança, dependência ou versão nova, migração, mudança de fronteira entre contextos, exclusão de arquivos, dados ou volumes, uso de provider ou serviço real, subagentes e operações Git fora das liberadas na seção Git.

Liberados sem pergunta: leitura local e de documentação pública; repetir uma vez um comando que falhou por intermitência; commits locais previstos no plano; correção de teste que não toca produto; subir e parar o ambiente de desenvolvimento do agente.

Não escolha fallbacks. Se algo falhar, interrompa o trabalho dependente, apresente evidências e alternativas e aguarde. Corrigir a mesma chamada é permitido; substituí-la não é.

## Autonomia

Nível do projeto: `<conservador | delegado>`. No `conservador`, todo plano espera aprovação. No `delegado`, o agente aprova os próprios planos de correção e ajuste, executa e reporta ao entregar; feature, remoção e tudo o que a seção anterior lista continuam exigindo aprovação.

Delegações temporárias do usuário ("pode decidir", "todas as recomendações", "finalize as pendências") são registradas no arquivo da mudança ou em `docs/changes/decisions/<data>-<slug>.md`, com data, citação literal, escopo e validade, e expiram quando o escopo termina. Marcar mudanças como `verificada` em lote exige entrada com citação; dispensa de teste não é teste aprovado.

## Documentação

Antes de trabalhar, confira estado e contrato conforme `.harness/recovery.md`. Em inconsistência, suspenda o produto.

Em sessão nova, compactação ou transferência, siga `.harness/retomada.md` e a leitura seletiva de `docs/contexts/README.md`. Atualize o ledger por tarefa e antes de pausar. Correção e ajuste usam checkpoint só se interrompidos ou transferidos.

Com contexto limpo, leia: este arquivo, `ROADMAP.md`, o que está aberto no registro (`node scripts/changes.mjs`), `docs/contexts/README.md` e o `context.md` de cada contexto tocado; em feature ou remoção, também as ADRs, a spec e o plano dela. `docs/history/` é arquivo, sem leitura obrigatória.

O charter (`context.md`) é a verdade do estado atual e muda só quando muda o que ele descreve. Specs e planos ficam em `docs/contexts/<contexto>/`; decisões transversais ou duradouras exigem ADR em `docs/architecture/decisions/`. ADR aceita que altere o presente atualiza o charter na mesma mudança. Feature fora dos contextos do roadmap exige ADR e contexto novo antes de qualquer código. Divergência documental bloqueia implementação.

Cada mudança tem um arquivo, `docs/changes/registro/<id>.md`, com o estado e as decisões dela; decisão que não é de uma mudança vai para `docs/changes/decisions/`. A tabela de `docs/changes/README.md` e o `docs/changes/decisions.md` são o histórico até 2026-12-21 e não recebem entrada nova (ADR 0019). Em `.superpowers/sdd/<mudança>/` versionam-se só `grilling.md`, `ledger.md` e `report.md`; o resto é scratch.

## Skills

Skills e plugins são instrução inferior. Se uma skill prescrever estrutura de artefatos, fluxo, delegação a subagentes ou comando que conflite com este arquivo ou com o plano aprovado, pare e reporte; não execute nem improvise.

- `grilling` é só do planejamento: antes do plano aprovado, em feature, remoção ou a pedido. Registre o entendimento no formato de `docs/contexts/_templates/grilling.md`. Aprovado o plano, execute sem novas rodadas. No Codex, use a skill diretamente, sem a ferramenta `Skill`.
- Use Superpowers conforme a trilha: TDD, debugging sistemático e verificação antes de concluir sempre; brainstorming e plano em arquivo só em feature e remoção.
- Execução inline por padrão. Skills não autorizam subagentes.
- Plugins só quando solicitados ou previstos no plano; instalar, conectar conta ou gravar em sistema externo exige decisão explícita.

## Trilhas

Todo pedido ou achado segue uma trilha, proposta pelo agente e confirmada pelo usuário:

- **Correção:** o comportamento diverge do prometido. Plano curto no chat, teste que falha, correção, commit.
- **Ajuste:** muda comportamento ou interface dentro de um contexto, sem contrato, tabela ou fronteira novos. Plano curto no chat, TDD.
- **Feature ou remoção:** contrato, migração, tela nova, fronteira ou dado de outro contexto. Grilling, spec curta e plano em arquivo, TDD, gate inteiro, ledger e relatório em `.superpowers/sdd/`.

Remoção acontece em dois tempos: primeiro o código, com os dados intactos; a exclusão de dados é mudança separada, com alvo nomeado e backup conferido. Fora disso, migração de banco é aditiva.

## Verificação

Ao alterar registros, execute a conferência estrutural de `docs/contexts/README.md` antes da entrega.

Teste primeiro: o teste falha antes da implementação. Nenhuma conclusão sem rodar a verificação e ler a saída. Correção e ajuste rodam os checks rápidos e os testes do que foi tocado; o gate inteiro é obrigatório em feature, remoção, migração e antes de atualizar o ambiente funcional.

## Fase construção

O projeto está construindo a primeira versão. Os contextos do `ROADMAP.md` têm os estados `planned`, `active`, `blocked` e `complete`; no máximo um é `active`, e só ele recebe design ou implementação. Sem contexto `active`, nenhum trabalho de produto começa antes da ativação aprovada.

Cada contexto avança por incrementos verticais: grilling, spec aprovada, plano aprovado, TDD, verificação e relatório de entrega. O contexto passa a `complete` só depois de cumprir seus critérios de saída e de o usuário aprovar; então o próximo é ativado na ordem. Correções e ajustes fora do contexto `active` seguem suas trilhas e entram no registro de mudanças.

A transição para a fase de mudanças é decisão do usuário e entra como ajuste: troca esta seção pela de mudanças, arquiva o roadmap de construção em `docs/history/` e marca a tag de versão.

## Fase mudanças

Os contextos do `ROADMAP.md` estão `complete`, exceto os registrados como `planned`. A unidade de trabalho é a **mudança**, ligada ao contexto que toca e registrada em `docs/changes/registro/<id>.md`; não há contexto `active` nem ordem sequencial. Ao receber um pedido ou achado, registre-o como `aberta` e proponha a trilha; o usuário confirma e escolhe a ordem.

Estados: `aberta`, `em andamento` (plano aprovado, até o merge), `entregue` (merge na `main`; a linha é marcada na branch, antes do PR pronto) e `verificada` (o usuário testou no ambiente funcional). `descartada` encerra sem código.

## Seções do projeto

Preenchidas pelo grilling, nesta ordem, cada uma curta:

- **Stack oficial:** runtime, linguagem, frameworks, banco, ferramentas de qualidade e versões; nada entra ou muda sem plano aprovado.
- **Arquitetura:** organização do código, contextos ou módulos, regras de fronteira e de dependência (camadas DDD só se adotadas).
- **Execução e verificação:** comandos canônicos, o que cada trilha roda e a estratégia de testes.
- **Ambientes:** o do agente (portas, dados sintéticos, fakes) e o funcional ou de produção, com o que o agente pode fazer em cada um.
- **Segredos:** onde ficam, o que nunca vai para log, commit ou chat.
- **Git:** branches, padrão de commit, push, merge pelo agente, Auto-fix e o que exige pedido.
- **Frontend:** só se houver interface. Inclua o contrato visual, componentes, critérios de aprovação e conferência na tela. Oriente o agente a classificar o impacto pela `.harness/design/classification.md` junto da trilha. D0–D2 com cobertura dispensam skills visuais. Para D3, D4, lacuna ou auditoria especializada aprovada, siga `.harness/design/protocol.md`. Preserve a verificação da trilha.
