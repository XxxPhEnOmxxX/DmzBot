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
| F5a alcance e coordenador | #461 | 2026-12-25 |
| F7 telas de grupos atualizam na hora | #468 | 2026-12-25 |
| F6b pausa, habilidades e memória por grupo | #469 | 2026-12-25 |
| F6a3 padrões de bot novo por grupo | #474, #484 (agente) | 2026-12-25 |
| F6b computador, uso e modelo de equipe por grupo | #475 | 2026-12-25 |
| F6a2b histórico e desfazer do contexto | #476 | 2026-12-25 |
| F5b sala do grupo | #487 | 2026-12-25 |
| F6a4 linha de alcance e grupo no `list_bots` | #488 | 2026-12-25 |
| F5c `set_coordinator` | #491 | 2026-12-25 |
| F8 mapa e barra lateral | #502 | 2026-12-25 |
| F6c canal de um grupo e vaga de grupo | #505 | 2026-12-25 |
| F9 R0 e R1a varredor e primeiras lacunas | #518 | 2026-12-25 |
| F9 decisões D1–D9 e ADR 0033 | #523 | 2026-12-25 |
| R1e importar modelo cria grupo com confirmação | #530 | 2026-12-25 |
| R1c backup de time leva grupos | #533 | 2026-12-25 |
| R1b `@Grupo` na sala | #534 | 2026-12-25 |
| R1d filtro por grupo | #538 | 2026-12-25 |
| R1f `team apply`/`export` usam grupos | #540 | 2026-12-25 |
| R1e2 catálogo e biblioteca importam igual | #549 | 2026-12-25 |
| R1g pastas pessoais (tela e conversa) | #550, #554 | 2026-12-25 |
| R1h coordenador herda o Chefe (h1–h5) | #553, #560, #571, #582 | 2026-12-25 |
| Autoridade entre bots por grupo | #569, #573 | 2026-12-25 |
| R2 sai a lista de pessoas do departamento | #574 | 2026-12-25 |
| R6 preparo: compartilhar o grupo e salas do coordenador | #578, #581, #585 | 2026-12-25 |
| R7a filtros só por grupo | #587 | 2026-12-25 |
| R4 importação, biblioteca e canal sem departamento | #595 | 2026-12-25 |
| Registro da Q909 | #596 | 2026-12-25 |
| R8 textos das ferramentas de gestão | #599 | 2026-12-25 |
| R3 herança só do grupo, e D8 (pastas de arquivos) | #600 | 2026-12-25 |
| R6a substitutos do Chefe onde não há Chefe | #601 | 2026-12-25 |
| R5a sai a sala entre departamentos e a de departamento | #603 | 2026-12-25 |
| R3g contexto só do grupo (geral para bot sem grupo) | #604 | 2026-12-25 |
| R7 marcar tudo como lido na pasta pessoal | #605 | 2026-12-25 |
| R7 instruções e memória General em Ajustes › Grupos | #607 | 2026-12-25 |
| R7 ajustes para os bots do grupo na página do grupo | #609 | 2026-12-25 |
| Ledger e relatório da retirada | #611 | 2026-12-26 |
| R8-D documentos de usuário | #612 | 2026-12-26 |
| R8 textos: memória de quem não tem grupo e modelo de grupo | #613, #614 | 2026-12-26 |
| R6b telas sem Chefe de departamento | #616 | 2026-12-26 |
| R8-B computador do time sem departamento | #618 | 2026-12-26 |
| R7 chip de Automações mostra o grupo | #619 | 2026-12-26 |
| R8-A contexto geral com rota própria | #620 | 2026-12-26 |
| R8-B prova de navegador dos computadores | #625 | 2026-12-26 |
| R8-C `--team` aceita nome de grupo | #626 | 2026-12-26 |
| Ledger e relatório até o #628 | #630 | 2026-12-26 |
| Preparo do mapa de computadores no cartão General | #631 | 2026-12-26 |
| F9 teste item por item (`server/group-takes-over.test.ts`) | #632 | 2026-12-26 |
| R5b saem a parede, o ajuste de coordenação e a ponte | #635 | 2026-12-26 |
| R6c, partes 1 e 2: o primeiro bot nasce sem Chefe, a falha sem dono vai ao DmzBot, o arquivo de equipe nomeia coordenador | #639 | 2026-12-26 |
| R4b `team apply` faz grupos e não cria departamento | #639 | 2026-12-26 |
| F10: a troca de grupo feita pelo agente entra na Atividade (`server/identity/org.e2e.test.ts`, `org-defaults.e2e.test.ts`) | #640 | 2026-12-26 |
| R6c, bloco C: equipe, backup, modelo e resumo deixam de ler o Chefe | #649 | 2026-12-26 |
| F10: três exemplos e jornada da organização (`server/identity/org-journeys.e2e.test.ts`) | #652 | 2026-12-26 |
| F10: charters sem departamento e ponte que já saíram | #653 | 2026-12-26 |
| R6c, bloco B (parcial): caixa de entrada e roteamento da meta sem Chefe | #654 | 2026-12-26 |
| R7 corte da barra: sem seções de departamento | #656 | 2026-12-26 |
| R7 o destaque da barra é o DmzBot da pessoa | #657 | 2026-12-26 |
| R7 mapa do time por grupos | #660 | 2026-12-26 |

Em dia até #661 (os demais PRs do intervalo, #643 a #648, #650, #655, #658, #659 e #661, são de outra mudança ou de teste atrasado). **Falta na `main`:** a R8-E (produtores), o resto do bloco B e o bloco A da R6c (onde sai “também responsável por”, D5), a R6d, as sobras de tela, a R8 final (F a J) e o resto da F10. O teste item por item da F9 tem um só `todo`, o do Chefe (R6c). O que muda para quem usa: [report](report.md).

## Notas

- 2026-12-25 R1c (D9): o arquivo leva árvore, coordenador, contexto e padrões só quando quem exporta tem `org.manage`, e contexto e padrões só dos grupos que essa pessoa gerencia; nenhuma pessoa, modelo ou aprovação automática sai no arquivo. Quem restaura com `org.manage` vira responsável dos grupos restaurados que recebem bots (Q769); sem `org.manage` os bots voltam sem grupo e a resposta avisa. Não há tela de exportar ou importar backup: os avisos estão no arquivo e na resposta da rota.
| F9 R1d filtro por grupo nas telas (branch `dev/2026-12-13-11-r1d`, a integrar) | — | 2026-12-25 |
- 2026-12-25 R5b (exec-x1, dev/2026-12-13-11-r5b): itens 1 (parede), 2 (regras mortas do Team Cloud) e 5 (linhas do mapa) commitados; item 3 (ajuste e ponte) espera a R5a; item 4 ("também responsável por") passou à R6.
- 2026-12-25 R5b (exec-x1): item 3 (ajuste de coordenação e ponte) commitado sobre a main com a R5a; catraca 2741 → 2095 (main com o #625). Entrega com a sessão Chefe.
