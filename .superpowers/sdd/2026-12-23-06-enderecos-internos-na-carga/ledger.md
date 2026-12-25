# Ledger — 2026-12-23-06

Spec e plano aprovados pelo usuário em 2026-12-24.

- Correção (Q742), a carga só alcança endereço público (2026-12-24, #354).
- L5 (script de rotina e origem pública): desenho aprovado pelo Chefe em 2026-12-24; TDD, vermelho com 11 falhas na recusa anterior, verde depois (2026-12-24, #377).
- L1 (finalidade data e porta por finalidade): TDD, vermelho com 9 falhas, verde depois (2026-12-24, #377).
- L0 (prova com as extensões reais): Postgres fixa o IP, MySQL não; sem carga de servidor real.
- L2 (carga usa a lista): TDD, vermelho com 19 falhas, verde depois; e2e em servidor isolado (2026-12-24, #385).
- MySQL em endereço interno pelo IP conferido, Q801 (2026-12-24, #406).
- L3 (carga na política de rede, em entrega): desenho aprovado pelo Chefe em 2026-12-25, com armazenamento de objetos recusado em acesso restrito; TDD, vermelho por módulo ausente, verde depois.
- L4 (cartão do agente e aviso, em entrega): desenho aprovado pelo Chefe em 2026-12-25; TDD, vermelho nos cinco arquivos de teste antes, verde depois; e2e em servidor isolado e prova visual.
- Falta, pelo plano: L6 (documentos e e2e).
