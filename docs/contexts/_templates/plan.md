# Guia para plano de implementação

Crie o plano em `plans/AAAA-MM-DD-kebab-case.md` depois da aprovação da spec; só feature e remoção têm plano em arquivo, e correção e ajuste usam um plano curto no chat. O plano é executável e não introduz decisões arquiteturais novas.

## Cabeçalho

Ligue a spec e resuma objetivo, arquitetura aprovada, stack e restrições globais.

## Tarefas

Divida o trabalho em passos pequenos e ordenados. Para cada tarefa, liste arquivos exatos, interfaces consumidas e produzidas, teste vermelho, implementação mínima, refatoração, comandos, resultado esperado e atualização documental.

## Efeitos e segurança

Declare migrações, dados, serviços, dependências, plugins, subagentes e operações Git. O que não estiver autorizado permanece fora do escopo.

## Verificação e entrega

Inclua testes focados, o gate canônico do projeto, conferência na tela quando houver interface, revisão do diff, commits, push da branch e o pull request conforme o `AGENTS.md` e [`docs/changes/pull-requests.md`](../../changes/pull-requests.md). A saída é o teste funcional do usuário no ambiente funcional; o PR pronto tem merge automático com o CI verde; ledger, relatório e a linha `entregue` são commitados na branch antes de marcar pronto. Qualquer desvio retorna à spec ou ADR antes de continuar.

Se houver interface afetada, cite o nível, o contrato e os componentes reutilizados. Delimite a exploração necessária, ferramentas autorizadas, aprovação visual e testes antes de implementar a decisão nova.

## Cobertura

Numere as tarefas e ligue cada uma ao aceite e ao teste que o demonstra. Por exemplo, R1 → A1 → T1 → caminho e nome do teste. Antes de implementar, procure critérios sem tarefa e tarefas sem justificativa. Inclua atualização dos consumidores e mapa do charter. Registre a evidência por tarefa no ledger.
