# Relatório — 2026-12-13-14, ligações entre agentes

> Sobre a `main` em `294158787a` (2026-12-26). O código está na `main`, menos o que a tabela diz; o estado da mudança não foi alterado, porque falta a prova no ambiente funcional. Uma linha “coberto” diz que o teste existe, não que a suíte inteira rodou.

## O que foi entregue

L1 a L10b, L12a, L12b e os e2e das histórias (a) e (c). O que cada fatia faz está no [registro](../../../docs/changes/registro/2026-12-13-14.md), com os limites reunidos em “Limites na entrega”; decisões nas ADRs [0023](../../../docs/architecture/decisions/0023-ligacoes-entre-agentes.md), [0029](../../../docs/architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md) e [0032](../../../docs/architecture/decisions/0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md) e em [Q910 e Q912](../../../docs/changes/decisions/2026-12-26-ligacoes-q910-q912.md).

## O que falta

- Na fila: a história (b) completa, com o arquivo na resposta (`f478695da6`, exec-g3).
- Gate completo no fim da fila (regra vigente) e prova no ambiente funcional (sessão Chefe). Nela entram os nomes de argumentos da Composio, ainda não conferidos.

## Critério → teste

`AL/` é `server/agent-links/`; `AC/` é `src/components/agent-links/`.

| Critério | Estado | Prova |
| --- | --- | --- |
| Convidar, aceitar, limitar, pausar e desfazer pela conversa | coberto | `AL/agent-links.e2e.test.ts`, `AL/tool.test.ts` |
| Nada se cria nem amplia depois de conteúdo de fora; o outro lado é avisado, sem motivo | coberto | `AL/tool.test.ts` |
| Só o dono aceita, na conversa privada dele; automação não cria, aceita nem amplia | coberto | `AL/tool.test.ts`, `AL/links.test.ts` |
| Resposta numa conversa só de quem concedeu; só o texto e o anexo voltam | coberto | e2e, `AL/turn.test.ts` |
| Ligação não abre conversa de ninguém; sem repasse; uma porta só de alcance | coberto | e2e, `AL/view.test.ts`, `AL/policy.test.ts`, `AL/reach.test.ts` |
| Idas e voltas limitadas; validade; pausa quando quem concedeu perde o que tinha | coberto | `AL/turn.test.ts`, `AL/policy.test.ts` |
| Desfazer corta o que está em andamento; auditoria sem conteúdo | coberto | e2e, `AL/turn.test.ts`, `AL/links.test.ts`, `server/identity/agent-links.test.ts` |
| Agenda (ler, criar, apagar), Gmail (ler, rascunho, envio, lixeira), memória e arquivos apontados | coberto, com os nomes da Composio por provar | `AL/agent-links-apps.e2e.test.ts`, `AL/apps.test.ts`, `AL/recipients.test.ts`, `AL/files.test.ts`, e2e |
| Bot compartilhado libera arquivos apontados por quem o gerencia; apps e classes, não (Q910) | coberto | `AL/tool.test.ts`, `AL/files.test.ts` |
| Recusa avisa quem concedeu (bot compartilhado) e conta na ligação | coberto | `AL/turn.test.ts`, e2e |
| Grupos como quem pede; grupo→grupo por tela e conversa; responsáveis leem pedido e resposta | coberto | `AL/reach.test.ts`, `AL/exchange.test.ts`, `AC/GroupLinks.dom.test.ts`, e2e |
| Visualização: ligações, o que podem, validade, último uso, recusas, pedidos em andamento e histórico; entradas de fora | coberto | `AL/view.test.ts`, `AL/requests.test.ts`, `AC/AgentLinks.dom.test.ts` |
| Quem pode pedir, pela web, a um bot compartilhado | coberto | e2e, `server/routes/agent-links.test.ts`, `AC/BotAskers.dom.test.ts` |
| Automação pede com ligação e mandato; sem um dos dois recusa, registra e avisa uma vez, sem cartão | coberto | `AL/agent-links-automations.e2e.test.ts`, `server/host/mandate.test.ts` |
| Ajuste da instalação por tela e conversa | coberto | e2e, `src/components/settings/AgentLinkSettings.dom.test.ts` |
| História (a): ligar conversando, ler só o liberado, resposta onde pediu | coberto | `AL/agent-links-story-a.e2e.test.ts` |
| História (b): agente de segundo plano de um grupo, com o arquivo | na fila | `AL/agent-links-story-b.e2e.test.ts` (na `main`, ainda sem o arquivo) |
| História (c): dois agentes sem ninguém olhando | coberto | `AL/agent-links-story-c.e2e.test.ts` |
| `en` e `pt-br`, 1440 e 390 px, teclado | coberto por tradução conferida, capturas e prova avulsa de teclado | `generate-locale --check`; foco em `AC/*.dom.test.ts` |

## Desvios

- Sem suíte inteira por fatia (regra vigente desde 24/12).
- Na história (c) a ligação vem antes de o mandato nomear o agente, na ordem inversa da spec.
- A história (c) da spec também diz “nas duas linhas de Automações”; o agente de Estoque, que só atende, não tem linha lá. O responsável dele acompanha na ligação, como na Q912, mas a spec não foi emendada neste ponto.
