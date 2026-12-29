# Guia para spec de feature ou remoção

Crie a spec em `specs/AAAA-MM-DD-kebab-case.md`, no contexto principal da mudança, e ligue-a no `Registro` do arquivo da mudança (`docs/changes/registro/<id>.md`). Seja curta: só as seções que a mudança exige. Ela converte decisões aprovadas no grilling em um design implementável e não termina com questões em aberto.

## Objetivo e experiência

Defina problema, usuários, jornadas, resultado observável e critérios de sucesso.

## Escopo

Liste o comportamento incluído, as exclusões e as restrições. Identifique dependências e contratos já aprovados.

## Design

Descreva componentes, regras de domínio, casos de uso, dados, transações, fluxos e eventos. Registre estados de erro, concorrência e idempotência quando relevantes.

## Interfaces e UX

Especifique contratos, autorização, estados visuais, acessibilidade e comportamento responsivo aplicável.

## Segurança e operação

Cubra dados sensíveis, auditoria, logs, métricas, falhas, recuperação e limites operacionais.

## Verificação e mudança

Defina testes, migração, rollout, compatibilidade, critérios de aceite e as alterações necessárias no charter ou em ADRs.

Em trabalho visual, indique o impacto D1–D4, padrões aplicáveis e critérios de aprovação das decisões novas.

## Critérios rastreáveis

Identifique cada requisito dentro desta spec (R1, R2) e cada cenário de aceite (A1, A2). Para cada cenário descreva condição inicial, ação e resultado observável, incluindo falhas e limites relevantes. Relacione cada requisito a pelo menos um cenário. Não recicle IDs após aprovação.
