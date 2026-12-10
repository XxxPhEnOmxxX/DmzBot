# Registro de mudanças

Índice do que está aberto, em andamento, entregue e verificado. As regras estão no [`AGENTS.md`](../../AGENTS.md). Decisões de ordem, delegações e marcações em lote ficam em [`decisions.md`](decisions.md), não aqui.

## Como usar

- **Uma linha por mudança**, com o id `AAAA-MM-DD-NN` do dia em que foi registrada.
- **Trilha:** `correção`, `ajuste`, `feature` ou `remoção`. O agente propõe; o usuário confirma.
- **Contexto:** o contexto ou módulo principal; os demais tocados entram no resumo. Use `plataforma` para o que não é de nenhum contexto (harness, infraestrutura, testes transversais).
- **Estado:** `aberta` → `em andamento` → `entregue` → `verificada`. `descartada` encerra uma mudança que não será feita.
- **Registro:** o commit de entrega; em feature e remoção, também os links da spec e do plano.
- O resumo cabe numa frase. Este arquivo não tem texto narrativo.

| Id | Trilha | Contexto | Resumo | Estado | Registro |
| -- | ------ | -------- | ------ | ------ | -------- |
| 2026-12-09-01 | ajuste | Interface e desktop | Remover da tela Sobre a menção à licença Apache 2.0 e o link para ela. | entregue | `76be2af` |
| 2026-12-09-02 | remoção | Servidor e conversas | Remover a exigência de chave Enterprise, com avisos e configuração de licença na interface. | aberta | |
| 2026-12-09-03 | ajuste | plataforma | Criar os charters das 5 áreas do roadmap, mapeando arquivos, pontos de entrada, eventos e dados de cada uma. | em andamento | |
