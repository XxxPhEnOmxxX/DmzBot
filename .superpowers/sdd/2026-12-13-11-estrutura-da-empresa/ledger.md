# Ledger — 2026-12-13-11 (grupos)

Fatias entregues na `main`:

| Fatia | PR | Data |
| --- | --- | --- |
| F1 núcleo no `identity.db` | #353 | 2026-12-24 |
| F2 etapa 1, servidor e ferramenta | #360 | 2026-12-24 |
| F2 etapa 2, tela e cartão | #364 | 2026-12-24 |
| F3 poder do responsável | #370 | 2026-12-24 |
| F4a e F4b, bot no grupo (servidor e agente) | #379 | 2026-12-24 |
| F4c, bot no grupo na tela | #398 | 2026-12-24 |
| F6a1 contexto do grupo escrito por pessoa | #425 | 2026-12-25 |
| F6a2 ferramenta única de grupos e contexto do grupo pelo agente | #453 | 2026-12-25 |

- 2026-12-25 F5a (alcance e coordenador): implementada na branch dev/2026-12-13-11-f5; desenho aprovado pelo Chefe (P1=A, P2=A → Q884/Q885). Faltam F5b (sala) e F5c (set_coordinator).
| F7 atualização na hora (branch `dev/2026-12-13-11-f7`, a integrar) | — | 2026-12-25 |
- 2026-12-25 F5b (sala do grupo): implementada na branch dev/2026-12-13-11-f5b, sobre a F5a. Falta F5c (set_coordinator em group_setup).
- 2026-12-25 F5c (set_coordinator) e aviso do histórico da sala: branch dev/2026-12-13-11-f5c. F5 completa com a junção.
| F8 mapa e barra lateral (branch `dev/2026-12-13-11-f8`, a integrar) | — | 2026-12-25 |
| F6c canal de um grupo e vaga de grupo (branch `dev/2026-12-13-11-f6c-canal`, a integrar) | — | 2026-12-25 |
| R1c o backup de time leva grupos (branch `dev/2026-12-13-11-r1c`, a integrar) | — | 2026-12-25 |
- 2026-12-25 R1c (D9): o arquivo leva árvore, coordenador, contexto e padrões só quando quem exporta tem `org.manage`, e contexto e padrões só dos grupos que essa pessoa gerencia; nenhuma pessoa, modelo ou aprovação automática sai no arquivo. Quem restaura com `org.manage` vira responsável dos grupos restaurados que recebem bots (Q769); sem `org.manage` os bots voltam sem grupo e a resposta avisa. Não há tela de exportar ou importar backup: os avisos estão no arquivo e na resposta da rota.
| F9 R1d filtro por grupo nas telas (branch `dev/2026-12-13-11-r1d`, a integrar) | — | 2026-12-25 |
- 2026-12-25 R5b (exec-x1, dev/2026-12-13-11-r5b): itens 1 (parede), 2 (regras mortas do Team Cloud) e 5 (linhas do mapa) commitados; item 3 (ajuste e ponte) espera a R5a; item 4 ("também responsável por") passou à R6.
- 2026-12-25 R5b (exec-x1): item 3 (ajuste de coordenação e ponte) commitado sobre a main com a R5a; catraca 2844 → 2263. Entrega com a sessão Chefe.
