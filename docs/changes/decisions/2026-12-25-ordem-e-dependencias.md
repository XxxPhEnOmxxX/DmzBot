# 2026-12-25 — Ordem e dependências das fatias abertas

O estado de cada fatia está no registro e no ledger da mudança; esta tabela só diz o que espera o quê. Tirada dos planos. “Cumprida em #NNN” marca a dependência cujo pull request foi conferido na `main` em 3f397ef897; dependência sem a marca não diz se está pronta.

O efeito das respostas Q828 a Q840 e Q852 a Q856 aparece na fatia; o texto delas está nas [decisões](2026-12-25-decisoes-de-24-a-25-12.md), e o escopo e o fim do trabalho no [goal das abertas](2026-12-25-goal-das-abertas.md). A 2026-12-12-06 não entra: foi descartada (Q850).

Caminhos usados nas referências:

- 13-10: [plano](../../contexts/servidor-e-conversas/plans/2026-12-24-visibilidade-das-automacoes.md)
- 13-11: [plano](../../contexts/identidade-e-acesso/plans/2026-12-14-estrutura-da-empresa.md)
- 13-12: [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-catalogo-de-recursos.md)
- 13-13: [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-conteudo-de-fora.md)
- 13-14: [plano](../../contexts/servidor-e-conversas/plans/2026-12-24-ligacoes-entre-agentes.md)
- 14-27: [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-provedores-pelo-broker.md)
- 14-28: [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-autoridade-dos-agentes-e-mandato.md)
- 21-03: [plano](../../contexts/integracoes-e-servicos/plans/2026-12-24-link-publico-de-paginas.md)
- 23-06: [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-enderecos-internos-na-carga.md)
- 22-08: [registro](../registro/2026-12-22-08.md), que traz o plano
- 24-32: [registro](../registro/2026-12-24-32.md), sem plano no repositório

## Fatias e dependências

| Fatia | Espera | Referência |
| --- | --- | --- |
| 13-10 F5 tela | F2 (cumprida em #388) e F4 (a F4a, cumprida em #415) | 13-10 plano:20 |
| 13-10 F6 resultado no acompanhamento | F2 (cumprida em #388) e a F4 da 14-28 (tela) | 13-10 plano:21 |
| 13-10 F7 fechamento | todas | 13-10 plano:22 |
| 13-10 webhooks e eventos de app no backup de time | Q839: é fatia da 13-10; voltam ao autor, desligados, como as rotinas | [registro](../registro/2026-12-13-10.md) |
| 13-11 F5 alcance, sala, coordenador | F4 (cumprida em #398) e a 13-14 L2 (cumprida em #356). Q853: a sala do grupo reúne só os bots dele e nasce ao ser aberta. Q835: sem subir o custo fixo por turno (operações novas em ferramenta carregada só com o assunto grupo; bytes no PR) | 13-11 plano:27, :36 |
| 13-11 F6a contexto, padrões, diretório | F4 (cumprida em #398). Q854: além de contexto e padrões, só a pausa desce pela árvore. Q835: mesma regra de bytes da F5 | 13-11 plano:28 |
| 13-11 F6b o que seguia o departamento | F4 (cumprida em #398). Q854: memória de equipe, habilidades e computador são do próprio grupo | 13-11 plano:29 |
| 13-11 F6c canal de entrada | F4 (cumprida em #398) | 13-11 plano:30 |
| 13-11 F7 atualização na hora | F2 (cumprida em #364) e F4 (cumprida em #398) | 13-11 plano:31 |
| 13-11 F8 mapa e barra lateral | F2 (cumprida em #364) | 13-11 plano:32 |
| 13-11 F9 retirar departamentos | F5 a F8 e 13-14 L10. Q831: sim antecipado, que vale com as fatias anteriores na main e um teste por item que o departamento fazia. Q856: o chefe de departamento vira o coordenador do grupo | 13-11 plano:33, :114 |
| 13-11 F10 provas e documentos | todas | 13-11 plano:34 |
| 13-12 F5 ferramenta do agente | F4 (cumprida em #420) | 13-12 plano:21 |
| 13-12 F6 canal e Automações | F2 (cumprida em #420) e `record` da 14-28 (cumprida em #352) | 13-12 plano:22 |
| 13-12 F8 liberar para um grupo | 13-11. Q838: faz parte do “pronto” da 13-12 | 13-12 plano:10, :24 |
| 13-13 F4 saídas em nome da pessoa e MCP próprio | F1 (cumprida em #366) | 13-13 plano:8, :45 |
| 13-13 F6 eventos de leitura, recusa e saída | F2 (cumprida em #407); `record` (cumprida em #352) e `unattended` (cumprida em #363) da 14-28 | 13-13 plano:9, :59 |
| 13-13 F7 portas sem pessoa | mandato da 14-28 (cumprida em #363); entra no mesmo merge que a 14-28 F3 ponta 2 | 13-13 plano:10, :67; 14-28 plano:17 |
| 13-14 L5 visualização | L1 (cumprida em #350) e L2 (cumprida em #356) | 13-14 plano:22 |
| 13-14 L5b configuração na web | L4 (cumprida em #378) | 13-14 plano:23 |
| 13-14 L6 liberar mais que o comum | L3 (cumprida em #358), 14-28 F2 (cumprida em #363), 13-13 F0 e portas (F3, cumprida em #382; F7) | 13-14 plano:24; [registro](../registro/2026-12-13-14.md) |
| 13-14 L7 agentes de fora | L1 (cumprida em #350), L2 (cumprida em #356) e 14-28 F1 (cumprida em #352). Divide `server/external-runtime.ts` com a 14-28 F6 | 13-14 plano:25, :75 |
| 13-14 L8 sem pessoa | L6 e 14-28 F1 (cumprida em #352), F2 (cumprida em #363) e F3; a tela de Automações é a F4 da 14-28 | 13-14 plano:26 |
| 13-14 L9 grupo como ponta (pessoas) | L4 (cumprida em #378), L5, 13-11 F1, F2 (cumprida em #364) e F4 (cumprida em #398) | 13-14 plano:27 |
| 13-14 L10 grupo com grupo | L9 e 13-11 F5 | 13-14 plano:28 |
| 13-14 L11 provas e documentos | todas | 13-14 plano:29 |
| 14-27 F2b proteger `providers/` | F5 (cumprida em #399) | 14-27 plano:37 |
| 14-27 F6 caixa obrigatória | F1 (cumprida em #384). Entra junto com F7 a F9 | 14-27 plano:38, :130 |
| 14-27 F7 IA recusada visível | F3 (cumprida em #380). Entra junto com F6, F8 e F9 | 14-27 plano:39, :130 |
| 14-27 F8 Claude por token | prova E2 (quem roda é o usuário) e F3 (cumprida em #380). Q833: se a E2 der não, o motor segue por chave de API e a fatia fica “não entregue por limite do provedor”; se E1 e E2 falharem, volta ao usuário | 14-27 plano:40 |
| 14-27 F9 plano ChatGPT | prova E1 (quem roda é o usuário) e F5 (cumprida em #399). Q833: o mesmo, com a E1 | 14-27 plano:41 |
| 14-27 F10 tela do provedor | F3 (cumprida em #380) e F7 | 14-27 plano:42 |
| 14-27 F12 ligar | F4 a F11; F6 a F9 entram juntas | 14-27 plano:44, :130 |
| 14-27 F13 retiradas | F12. Q832: sim antecipado, que vale com as fatias do broker que substituem o que sai já na main | 14-27 plano:45 |
| 14-27 F14 fechamento | todas | 14-27 plano:46 |
| 14-28 F3 ponta 2 (mandato na tela e na ferramenta) | só entra na `main` com a 13-13 F7 | 14-28 plano:17; [registro](../registro/2026-12-14-28.md) |
| 14-28 F4 acompanhamento e item pausado | F2 (cumprida em #363) | 14-28 plano:18 |
| 14-28 F6 agente de fora | F2 (cumprida em #363). Q840: só quem administra o servidor cadastra; os cadastrados em arquivo seguem valendo e aparecem na tela | 14-28 plano:20 |
| 14-28 F9 fechamento | todas | 14-28 plano:23 |
| 21-03 F5 ferramenta do agente | F3 (cumprida em #386) | 21-03 plano:17 |
| 21-03 F6 automação e mandato | F3 (cumprida em #386), F5 (cumprida em #423), 14-28 F3 ponta 2 e F4, 13-13 F7. Q837 e Q852: o link “atualizar sozinho” só se renova por automação com aquela página no mandato | 21-03 plano:18 |
| 21-03 F6a “atualizar sozinho” deixa de acompanhar a pasta “ao vivo” e a frase da tela muda | não depende da 14-28 | Q852 nas [decisões](2026-12-25-decisoes-de-24-a-25-12.md) |
| 21-03 F7 fechamento | todas | 21-03 plano:19 |
| 22-08 ligar a limpeza e textos | Q834: padrão ligado no código, chave para desligar, no mesmo PR dos textos de confirmação | 22-08 registro |
| 23-06 L3 política, lista do bot e destinos | L2 (cumprida em #385); par da 14-28 F7 (cumprida em #352) | 23-06 plano:18 |
| 23-06 L4 tela e cartão do agente | L1 (cumprida em #377). A tela de endereços é comum com a 13-12 F7 | 23-06 plano:19 |
| 23-06 L6 documentos e e2e | todas | 23-06 plano:21 |
| 24-32 rede para scripts Node | prova real: o usuário roda (Q813, Q825). Q828: DeepSeek fica “não provado” | 24-32 registro |

Fora das fatias: Q829 e Q830 estão no [goal das abertas](2026-12-25-goal-das-abertas.md). Pela Q836, o responsável de grupo não recebe perguntas de bot sem dono, resumo diário nem assume execução alheia (revê a Q168).

## Ordem que atravessa mudanças

1. **14-28 F3 ponta 2 e 13-13 F7** entram no mesmo merge (14-28 plano:17; 13-13 plano:10).
2. A **14-28 F3 ponta 2 e a F4** vêm antes da 21-03 F6 (21-03 plano:18); a **F4** antes da 13-10 F6 (13-10 plano:21); a **F3** antes da 13-14 L8 (13-14 plano:26).
3. **14-28 F6 e 13-14 L7** mexem em `server/external-runtime.ts` (14-28 plano:73; 13-14 plano:75).
4. **13-11 F5** vem antes da 13-14 L10 (13-14 plano:28).
5. **13-14 L9 e L10** vêm antes da 13-11 F9 (13-11 plano:33, :114; 13-14 plano:31).
6. **13-12 F8** espera a 13-11 (13-12 plano:24).
7. **14-27 F6 a F9** entram juntas, e a F12 as liga (14-27 plano:130).

## Recursos com um dono por vez

- `server/index.ts`, `server/identity/route-permissions.ts` e `src/locales`: uma fatia por vez, entre todas as mudanças (cada plano marca as suas).
- `server/drivers/agents-catalog.ts`: 13-10 F4 a F6 e 14-28 F3 e F4 (13-10 plano:24; 14-28 plano:25), 13-12 F5 (13-12 plano, “Dependências de fora”) e 21-03 F5 (21-03 plano:21).
- `src/components/automations/`: 14-28 F3 e F4, 13-10 F5 e F6 e 21-03 F6.
