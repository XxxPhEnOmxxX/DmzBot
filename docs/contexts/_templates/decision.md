# Guia para ADR

Crie a ADR em `decisions/NNNN-kebab-case.md` (no contexto) ou em `docs/architecture/decisions/` (transversal). O documento final contém só informação decidida e usa um dos estados permitidos.

## Metadados

Registre número, título, estado, data e escopo (contexto ou `plataforma`). Quando aplicável, inclua `supersedes` e `superseded-by` com links relativos.

## Contexto e problema

Explique as forças, restrições e evidências que tornam a decisão necessária. Separe fatos de hipóteses.

## Decisão

Declare a escolha de forma verificável, incluindo fronteiras, contratos ou invariantes afetados.

## Alternativas

Registre as opções realmente consideradas e a razão objetiva para não escolhê-las.

## Consequências

Documente benefícios, custos, riscos, impactos de segurança e operação. Inclua contratos, dados e contextos afetados.

## Migração e verificação

Descreva compatibilidade, transição necessária e a evidência que demonstrará a aplicação da decisão. Se a ADR for aceita, atualize o `context.md` na mesma mudança.
