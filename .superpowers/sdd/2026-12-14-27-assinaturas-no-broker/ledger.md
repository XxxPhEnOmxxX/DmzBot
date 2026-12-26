# Ledger: 2026-12-14-27, provedores pelo broker no modo servidor

Plano: docs/contexts/provedores-e-ferramentas/plans/2026-12-24-provedores-pelo-broker.md.

| Fatia | Estado | PR | Data na `main` |
| --- | --- | --- | --- |
| Spec, plano e ADR 0024 | na `main` | #369 | 2026-12-24 |
| F1, broker: credencial por requisição e destino declarado | na `main` | #384 | 2026-12-24 |
| F2, declaração e catraca | na `main` | #372 | 2026-12-24 |
| F3, cofre e contrato da IA | na `main` | #380 | 2026-12-24 |
| F4, motor por declaração | na `main` | #389 | 2026-12-24 |
| F5, Codex por endereço e organização | na `main` | #399 | 2026-12-24 |
| Q802, endereço interno pela lista de liberados | na `main` | #417 | 2026-12-24 |
| F11, ferramenta do agente | na `main` | #422 | 2026-12-25 |
| F2b, proteger `providers/` | na `main` | #450 | 2026-12-25 |
| Provas E2 e E1 | programas entregues; quem roda é o usuário; sem resultado | | |
| F6, caixa obrigatória | entregue ao orquestrador; entra na junção | | |
| F7, IA recusada visível | entregue ao orquestrador; entra na junção | | |
| F8, Claude por token | entra na junção; E2 sim em 26/12 com o token do login, com ressalva por decisão do usuário; `setup-token` a provar no funcional | | |
| F9, plano ChatGPT | entra na junção; E1 sim em 26/12 (renovação por provar no funcional); a forma de entrar em servidor remoto é a linha abaixo | | |
| Login remoto do plano ChatGPT (Q923) | preparado (`dev/2026-12-14-27-login-remoto`); só emissor falso | | |
| F10, tela do provedor | na `main` | #532 | 2026-12-25 |
| F12, ligar | preparada (`dev/2026-12-14-27-f12`), entra no merge de F6 a F10 | | |
| Perfil do Antigravity fora de `providers/` | na `main` | #608 | 2026-12-25 |
| F13, retiradas | modelo local injetado retirado em branch própria (entra depois da junção); entrada pessoal aguarda o `setup-token` provado | | |
| F14, fechamento | feito; `entregue` entra depois do gate completo e da validação no funcional; o que aguarda prova está no registro | | |
