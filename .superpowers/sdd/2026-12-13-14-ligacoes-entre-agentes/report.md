# Relatório — 2026-12-13-14, ligações entre agentes

> Esqueleto. Fecha quando entrarem L6b, L6c, L6d, L6g, L8 e a L11.

## O que foi entregue

L1, L2, L3, L4, L5a, L5b, L6a, L6e, L6h, L7 (entradas de fora, só visualização), L9, L10a e L10b. O que cada uma faz e os limites dela estão no [registro](../../../docs/changes/registro/2026-12-13-14.md); decisões nas ADRs [0023](../../../docs/architecture/decisions/0023-ligacoes-entre-agentes.md), [0029](../../../docs/architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md) e [0032](../../../docs/architecture/decisions/0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md).

## Critério → teste

`AL/` é `server/agent-links/`.

| Critério | Estado | Prova |
| --- | --- | --- |
| Convidar e aceitar pela conversa, desfazer, nada depois de conteúdo de fora | coberto | `AL/agent-links.e2e.test.ts`, `AL/tool.test.ts` |
| Resposta numa conversa só de quem concedeu; só o texto volta | coberto | e2e, `AL/turn.test.ts` |
| Ler a agenda liberada | coberto | `AL/agent-links-apps.e2e.test.ts` |
| Agir no app liberado (criar o evento) | falta L6b | |
| Memória liberada | coberto | e2e |
| Anexos na resposta; arquivos do dono apontados | falta L6c, L6d | |
| Os agentes das pessoas de um grupo pedem; quem entra e sai vale na hora | coberto | e2e, `AL/reach.test.ts` |
| Responsável vê estrutura e o que aconteceu, nunca a conversa | coberto | `AL/view.test.ts` |
| Liberar app, arquivo e classe de um bot compartilhado; aviso da recusa | falta L6g | |
| Quem pode pedir, pela web, a um bot compartilhado | coberto | e2e, `server/routes/agent-links.test.ts`, `BotAskers.dom.test.ts` |
| Sem pessoa: com ligação e `mayAsk` continua; sem um dos dois recusa, registra e avisa uma vez | falta L8 | |
| Linha do bot na tela de Automações | falta L8 | |
| Automação não cria, aceita nem amplia | coberto | `AL/links.test.ts`, `AL/tool.test.ts` |
| Só o dono aceita, na conversa privada dele | coberto | `AL/tool.test.ts` |
| Ligação não abre conversa de ninguém; sem repasse | coberto | e2e, `AL/view.test.ts`, `AL/policy.test.ts`, `AL/reach.test.ts` |
| Desfazer corta o que está em andamento | coberto | e2e, `AL/turn.test.ts` |
| Auditoria de criar, aceitar, mudar, desfazer e recusar, sem conteúdo | coberto | `AL/links.test.ts`, `server/identity/agent-links.test.ts` |
| Grupo→grupo por tela e conversa; coordenador ou todos; "nunca" e "ninguém" | coberto | `AL/reach.test.ts`, `AL/tool.test.ts`, e2e |
| Responsáveis leem pedido e a resposta que voltou | coberto | `AL/exchange.test.ts`, e2e |
| Ajuste da instalação por tela e conversa | coberto | e2e, `AgentLinkSettings.dom.test.ts` |
| Entradas de fora na visualização | coberto | `AL/view.test.ts` (“what enters from outside”) |
| Uma porta só de alcance | coberto | `AL/reach.test.ts` |
| `en` e `pt-br`, 1440 e 390 px | coberto por captura; teclado sem teste automático | |

## Provas da L11 ainda abertas

- e2e das três histórias da spec completas, mais as recusas (depende de L6b, L6c, L6g e L8).
- Conferir teclado nas telas de ligações.

## Desvios e limites

Ver os itens “Limite” do registro. Não houve suíte inteira por fatia (regra vigente desde 24/12): o gate completo é um só, no fim da fila.
