# Grilling — Retirar o modo local (2026-12-14)

**Pedido do usuário:** "Eu quero retirar a possibilidade de modo local desse projeto".

**Mudanças relacionadas:** 2026-12-14-22 (desktop cliente, rodada 1 suspensa), 2026-12-13-05 (restrição “modo local intacto”), 2026-12-14-11 (Tailscale), 2026-12-13-06 (Cloud), ADR 0005.

Rodada 1: o usuário aceitou todas as recomendações e, na Q297, escolheu pausar todas as mudanças em execução.

## Fatos levantados

- O produto tem dois modos: o local (servidor sem `DMZ_MODE=server`, inclusive o embutido no desktop) e o servidor da empresa. A ADR 0005 mantém o modo local e a `PairPage` (`docs/architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md:144`).
- Na abertura, a 2026-12-13-05 estava nas tarefas 4 (trilha A) e 15 (trilha C), com a restrição “modo local intacto”, e a 2026-12-14-21 estava no CI do PR.
- Inventário só de leitura em andamento (executor #7); entra aqui na rodada 2.

## Decisões

| Q | Decisão |
| --- | --- |
| Q295 | Trilha remoção: grilling, ADR nova que revê a ADR 0005, spec e plano em arquivo, TDD e gate inteiro; sem migração nem dados antigos. |
| Q296 | O desktop vira só cliente do servidor da empresa, sem servidor embutido; a 2026-12-14-22 é replanejada como esse cliente único. |
| Q297 | **Escolha do usuário:** todas as mudanças em execução pausam para o foco na 14-26 (a recomendação era a 05 seguir até o merge). O que a 05 e as demais fazem depois é decidido na rodada 2. |
| Q298 | Desenvolvimento, fixture de verificação, e2e e CI passam a rodar o modo servidor, com pessoas sintéticas e login de teste; o custo volta na rodada 2 se for grande. |
| Q299 | Nenhuma mudança aberta começa durante o grilling; com a Q297, também as do modo servidor esperam. A rodada 2 decide o que some, encolhe ou é absorvido. |

## Fora do escopo

(a definir nas próximas rodadas)

## Confirmação

(pendente)
