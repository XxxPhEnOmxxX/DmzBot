# Grilling — Retirar o modo local (2026-12-14)

**Pedido do usuário:** "Eu quero retirar a possibilidade de modo local desse projeto".

**Mudanças relacionadas:** 2026-12-14-22 (desktop cliente, rodada 1 suspensa), 2026-12-13-05 (restrição “modo local intacto”), 2026-12-14-11 (Tailscale), 2026-12-13-06 (Cloud), ADR 0005.

Rodada 1: o usuário aceitou todas as recomendações e, na Q297, escolheu pausar todas as mudanças em execução. Rodada 2: todas as recomendações, menos a Q306.

## Fatos levantados

- O produto tem dois modos: o local (servidor sem `DMZ_MODE=server`, inclusive o embutido no desktop) e o servidor da empresa. A ADR 0005 mantém o modo local e a `PairPage` (`docs/architecture/decisions/0005-identidade-e-acesso-e-cliente-servidor.md:144`).
- Na abertura, a 2026-12-13-05 estava nas tarefas 4 (trilha A) e 15 (trilha C), com a restrição “modo local intacto”, e a 2026-12-14-21 estava no CI do PR.
- Inventários só de leitura (scratch): geral do #7 (~65 a 70 mil linhas de produto e outro tanto de teste só no modo local; 369 dos 400 e2e no modo local), testes e desenvolvimento do #3 (372 arquivos de teste perdem o ramo local; o `pnpm dev` não passa pela origem e pelo cookie do modo servidor) e desktop do #5 (de `electron/` saem 292 de 365 arquivos; a ponte fica com 11 chaves).
- O modo servidor só roda em Linux com a caixa (ADR 0012 §3); no Windows depende do gancho de caixa falsa da Tarefa 11 da 05.

## Decisões

| Q | Decisão |
| --- | --- |
| Q295 | Trilha remoção: grilling, ADR nova que revê a ADR 0005, spec e plano em arquivo, TDD e gate inteiro; sem migração nem dados antigos. |
| Q296 | O desktop vira só cliente do servidor da empresa, sem servidor embutido; a 2026-12-14-22 é replanejada como esse cliente único. |
| Q297 | **Escolha do usuário:** todas as mudanças em execução pausam para o foco na 14-26 (a recomendação era a 05 seguir até o merge). O que a 05 e as demais fazem depois é decidido na rodada 2. |
| Q298 | Desenvolvimento, fixture de verificação, e2e e CI passam a rodar o modo servidor, com pessoas sintéticas e login de teste; o custo volta na rodada 2 se for grande. |
| Q299 | Nenhuma mudança aberta começa durante o grilling; com a Q297, também as do modo servidor esperam. A rodada 2 decide o que some, encolhe ou é absorvido. |
| Q300 | A 05 é retomada já, como está (com o “modo local intacto”), enquanto a 14-26 é planejada; a 14-26 apaga depois os ramos do modo local que a 05 deixar. A pausa da Q297 continua para as demais. |
| Q301 | A 2026-12-14-11 é descartada e absorvida pela 14-26. A 2026-12-13-06 tem os critérios do modo local emendados e executa logo depois da 05, antes da 14-26: a ordem é 05 → 13-06 → 14-26. |
| Q302 | `DMZ_MODE` sai: o servidor é sempre o da empresa; `DMZ_PUBLIC_URL` `https:` e a recusa de `DMZ_LOOPBACK_TRUST` valem sempre; `DMZ_DESKTOP_PARENT` e `DMZ_LOOPBACK_TRUST` recusam a partida. |
| Q303 | O celular sai todo (`companion/`, `server/phones/`, app, Android, telas); fica `packages/phone-protocol`; o celular usa a web `https:` da empresa. |
| Q304 | `deploy/podman/` sai; a 2026-12-11-06 é descartada. |
| Q305 | Saem meetbot, empréstimo e MCP emprestado, VM local, frota, bot-link, backup do workspace e extensão do Chrome; voltar é mudança nova; nenhuma linha do meetbot por ora. |
| Q306 | **Escolha do usuário:** o modo servidor deve suportar todos os provedores normalmente, inclusive logins por assinatura, Grok Build, Qwen, Hermes, ACP personalizado, Bedrock/Vertex e modelo local (a recomendação era manter o código recusado até o broker cobrir). Como, vai à rodada 3 (Q311). |
| Q307 | Sai o CUA do desktop, controle de tela, voz e ditado locais e as rotas `local-computer`; ficam a tela virtual do servidor, os computadores VPS e o controle sobre eles; o plano confere que `server/computer-*` não depende do desktop. |
| Q308 | Os escopos `admin` e `client` saem; a permissão é só pela pessoa; a catraca `admin-scope-ratchet` chega a zero. |
| Q309 | Os departamentos saem na 2026-12-13-11, não na 14-26. |
| Q310 | Seguem depois sem mudar escopo: 13-10, 13-12, 13-13, 13-14, 14-15, 14-16, 14-20, 14-24, 14-25. Encolhem ao replanejar: 14-02, 14-17, 14-18, 14-13, 13-11, 12-06. Sobe de prioridade: 14-23. A 14-21 tem o merge liberado (ADR 0006, com APROVADO do #8). |

## Fora do escopo

(a definir nas próximas rodadas)

## Confirmação

(pendente)
