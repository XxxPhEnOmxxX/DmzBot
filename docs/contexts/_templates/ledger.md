# Registro de execução

Obrigatório em feature e remoção com id a partir de 2026-12-29 ([ADR 0039](../../architecture/decisions/0039-dev-workflow-1-4-2.md)); ledger anterior não é reescrito. Use um único arquivo por ID em `.superpowers/sdd/<id>-<slug>/ledger.md`. Copie o bloco abaixo preenchido com fatos, uma linha por campo, começando pelo nome dele, sem negrito nem lista. Use o mesmo diretório do grilling. Mantenha o resumo atual no topo e o histórico de marcos abaixo. Nunca registre chaves, dados pessoais ou saídas sensíveis.

```text
Mudança: ID da mudança, só ele
Responsável: agente ou pessoa e arquivos sob sua responsabilidade
Base: data, branch, HEAD e alterações locais relevantes
Autorização: referência à decisão, limites e validade
Progresso: tarefa atual e último passo comprovado
Evidência: comando, resultado, revisão e testes ainda não executados
Bloqueios: impedimentos e decisões pendentes ou ausência confirmada
Próxima ação: passo reproduzível e condição para avançar
```

Em feature e remoção, acrescente links para spec, plano e ADRs aplicáveis e a linha de estado no GitHub de [`pull-requests.md`](../../changes/pull-requests.md#ledger). Para cada marco, acrescente data, tarefa, resultado, arquivos e commit se houver. Separe efeito solicitado, tentado e confirmado. Antes de repetir uma migração, publicação ou operação externa interrompida, confira o resultado real e a autorização.

Em correção ou ajuste interrompido, basta o bloco como checkpoint, no corpo do pull request ou, sem ele, neste arquivo, com o escopo do plano curto aprovado. Na transferência, registre também o destinatário e o que ainda não está disponível no checkout dele.

Com Git, obtenha a base com `git status --short --branch`, `git rev-parse HEAD` se houver commit, `git diff` e `git diff --cached` nos arquivos relevantes. Sem Git, anote a cópia de trabalho e os arquivos observados. Não invente uma revisão.
