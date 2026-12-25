# 2026-12-13-13, conteúdo de fora: relatório (2026-12-25)

A mudança **não está entregue**: faltam os itens de "O que falta".

## O que entrou na `main`, por fatia

| Fatia | O que faz | PR |
| --- | --- | --- |
| Grilling, ADR 0022, spec, plano | decisões | #340 |
| F0 | classe de cada ação (`server/action-class.ts`) | #349 |
| F1 | marca "leu conteúdo de fora" por conversa | #366 |
| F2 | resultado entregue pelo servidor marcado como dado | #407 |
| F3a | porta no turno com pessoa; skill importada espera | #382, #400 |
| F3b | o cartão diz o que a conversa leu | #391 |
| F4a, F4a2 | publicar e mandar mensagem seguem "Enviar em seu nome" | #462, #473 |
| F4b | classificar ferramentas de MCP próprio (tela e `mcp_server`) | #470 |
| F4c1 | porta do MCP próprio no runtime de API; classe salva na porta sem pessoa | #513 |
| F6 | três eventos no acompanhamento | #498 |
| Q890 | pagamento em conversa marcada pede cartão sempre | #517 |
| F7a, F7b | porta sem pessoa: apps, e-mail, rotas, comandos, arquivos, navegador, computador, MCP próprio | #493 |
| F7c | esperar o responsável; frase da tela corrigida | #503, #506 |
| F8 | tema da própria pessoa sem cartão quando só muda o fundo | #447, #467 |

## Efeitos de comportamento

- Em conversa que leu conteúdo de fora, enviar, gravar, apagar e dar acesso esperam o sim, também no acesso total.
- Importar skill de fora sempre espera cartão; sem pessoa, é recusado.
- Automação sem mandato deixa de gravar memória, publicar página, criar bot, mexer em servidor MCP e enviar por app, mesmo quando o autor tinha a permissão.
- Com "comandos, arquivos e navegador" recusados, a automação não abre página nem roda skill que clica; quem não tem `bots.trust` não libera a chave.
- Rotina não mostra cartão de aprovação do motor. Webhook sem mandato que divide a conversa com uma pessoa em acesso total faz o motor trocar de nível a cada vez.
- Com o mandato em esperar, a execução fica parada até a resposta ou o prazo (padrão 24 h).

## Critério e teste

Linhas conferidas contra a árvore desta branch.

| Critério | Teste |
| --- | --- |
| Classe: leitura, envio, exclusão, acesso; o não reconhecido é gravação | `server/action-class.test.ts:15`; `server/action-class.test.ts:21`; `server/action-class.test.ts:26`; `server/action-class.test.ts:31`; `server/action-class.test.ts:35` |
| Precedência: automação, classe salva, declaração | `server/action-class.test.ts:56`; `server/action-class.test.ts:61` |
| Cada fonte marca: e-mail, app conectado, dados, navegador, MCP, busca, evento, anexo, ligação | `server/turn-taint.e2e.test.ts:119`; `server/turn-taint.test.ts:97`; `server/turn-taint.test.ts:135`; `server/turn-taint.test.ts:147`; `server/turn-taint.e2e.test.ts:78`; `server/email/host.test.ts:45`; `server/index-11.test.ts:115`; `server/agent-links/turn.test.ts:138` |
| A marca sobrevive a reinício e repasse; contexto novo a limpa | `server/turn-taint.test.ts:41`; `server/turn-taint.test.ts:65`; `server/turn-taint.test.ts:74`; `server/turn-taint.e2e.test.ts:47` |
| Falha ao ler a marca conta como marcada | `server/turn-taint.test.ts:84`; `server/risk-gate.test.ts:27` |
| Motor que não nomeia a chamada marca ao montar o MCP próprio | `server/turn-taint.test.ts:159` |
| Resultado chega marcado e a imitação é desarmada | `server/records-block.test.ts:16`; `server/records-block.test.ts:76`; `server/browser/engines.test.ts:106`; `server/attachment-contents.test.ts:43` |
| Conversa marcada, acesso total: o que muda algo espera o sim | `server/risk-gate.e2e.test.ts:65`; `server/risk-gate.e2e.test.ts:77`; `server/host/held-actions.test.ts:109`; `server/risk-gate.test.ts:41` |
| Conversa não marcada segue igual | `server/risk-gate.e2e.test.ts:57`; `server/risk-gate.test.ts:17` |
| "Enviar sem perguntar" continua valendo para envio (Q790) | `server/outbound-hold.test.ts:108`; `server/risk-gate.e2e.test.ts:126` |
| Cartão recusado ou vencido não executa | `server/host/held-actions.test.ts:67`; `server/outbound-hold.test.ts:186` |
| Cartão diz o que a conversa leu | `src/components/ApprovalCard.test.ts:1017`; `server/turn-taint.test.ts:177` |
| Publicação segue "Enviar em seu nome" | `server/risk-gate.e2e.test.ts:93` |
| MCP próprio: porta pela classe; sem classificar, leitura passa | `server/mcp-door.test.ts:6`; `server/mcp-door.test.ts:11`; `server/mcp-door.e2e.test.ts:34` |
| Rebaixar pede cartão; automação não muda classe | `server/risk-gate.e2e.test.ts:142` |
| Skill importada espera a pessoa em qualquer nível | `server/direct-apply.test.ts:30` |
| Sem pessoa: skill importada é recusada | `server/mandate-gate.test.ts:83` |
| Sem pessoa: ler passa; o que muda algo é recusado sem cartão e passa com o mandato | `server/mandate-gate.e2e.test.ts:12`; `server/mandate-gate.test.ts:31`; `server/mandate-gate.test.ts:52` |
| Erro do mandato vale como recusa | `server/mandate-gate.test.ts:95`; `server/host/mandate.test.ts:110` |
| Comandos, arquivos e navegador recusados não rodam; sem cartão | `server/mandate-requests.test.ts:54`; `server/mandate-requests.e2e.test.ts:19`; `server/mandate-gate.test.ts:117` |
| Repasse de automação não conta como pessoa | `server/host/mandate.test.ts:180`; `server/mandate-wait.e2e.test.ts:56` |
| Pedido por ligação não conta como pessoa | `server/agent-links/turn.test.ts:119`; `server/agent-links/agent-links.e2e.test.ts:179` |
| Esperar: permitir, recusar, vencer; o tirado depois do sim vale; uma vez por execução | `server/mandate-wait.e2e.test.ts:11`; `server/mandate-requests.e2e.test.ts:69`; `server/host/mandate.test.ts:304`; `server/host/mandate.test.ts:329`; `server/host/mandate.test.ts:402`; `server/host/mandate-wait.test.ts:35` |
| Agente de fora não espera | `server/host/mandate.test.ts:437` |
| Os três eventos, sem conteúdo nem segredo | `server/host/work-events.test.ts:29`; `server/host/work-events.test.ts:62`; `server/host/work-events.test.ts:73`; `server/work-events-outside-event.e2e.test.ts:7` |
| Turno com pessoa não grava evento de trabalho; falha ao gravar não solta a ação | `server/host/work-events.test.ts:42`; `server/host/work-events.test.ts:55` |
| Só o fundo da própria pessoa dispensa cartão (Q877, ADR 0030) | `server/themes/tool.test.ts:318`; `server/themes/tool.test.ts:328`; `server/themes/tool.test.ts:351`; `server/themes/tool.test.ts:362` |

### Critérios sem teste, ou que o código não cumpre

| Critério | Situação |
| --- | --- |
| Cada decisão da porta entra no registro de decisões (spec, "Segurança e operação") | **Não cumprido** para o cartão segurado (`server/host/held-actions.ts`): `server/host/trust-answers.ts` responde antes de `appendDecision`. Conserto em `dev/2026-12-13-13-f9b`, fora da `main` |
| Q879: mandato permite e faz sem cartão em bot "perguntar" | **Não cumprido** em `mcp_server` add/enable/update/remove (`server/routes/internal-mcp.ts`, `fullAccess()`); `server/identity/routine-room-author.e2e.test.ts` espera um cartão e passa (7/7) |
| Q881: gravar `gate-refused` na recusa de importar skill | **Não cumprido** (`server/mandate-gate.ts`); conserto em `dev/2026-12-13-13-f9b`, fora da `main` |
| Q882: marca no texto que passa entre conversas e na saída de roteiro | **Sem código nem fatia** |
| F4c2: porta e marca do MCP próprio nos motores de CLI | Da exec-p1, fora da `main` |
| Nenhum argumento do modelo altera ou apaga a marca | Sem teste próprio; vale por construção (só o servidor chama `markRead`, `freshStart` e `forget`) |
| O prefixo da marca não estoura o orçamento de resultado | Sem teste próprio |

## Limites

- **Pagamento (Q890):** é reconhecido pelo nome da ferramenta; a que não diga no nome que paga, classificada como envio, segue a regra do bot.

- **Motores sem nome de MCP** (famílias ACP, Pi, Antigravity, Muse): o turno que monta um MCP próprio marca a conversa inteira.
- **Recusa sem pessoa depende de o motor pedir permissão**; o Antigravity não pede. Nenhum motor real foi rodado.
- **Computador e tela:** não marcam a conversa e não geram evento.
- **Captura automática e linha diária de memória** gravam mesmo em conversa marcada (lacuna aceita pelo usuário).
- **Shell e ferramentas nativas no acesso total** não passam pelo servidor.
- **F6:** fora o computador da nuvem, o shell do bot, redirecionamentos e sub-recursos do navegador, anexos e leitura por MCP em motor que não nomeia a chamada. `data-egress` não tem prova ponta a ponta (pediria rede).
- **F7c:** turno sem execução retomável (colega, objetivo de sala, agente de fora, ligação) não espera: vira recusa. O pendente de link público não segura a execução. O prazo em que um motor real larga um pedido segurado não foi conferido.
- **Alvo legível da pendência:** sai só de campos de destino e passa por `redactSecretsInText`; um segredo de formato desconhecido escrito dentro de um comando pode aparecer a quem é responsável.
- **Cartões segurados não sobrevivem a reinício:** a resposta os fecha sem executar.
- **ADR 0030** é mais estreita que a resposta à Q877 (só o fundo); o usuário confirmou a opção estreita (Q883).

## Capturas devidas

Ficam com a sessão que coordena, no ambiente funcional.

| Tela | Situação |
| --- | --- |
| F4b, classe das ferramentas na edição do servidor | nenhuma, em nenhum tema ou largura (a página não carregou no navegador de teste; informado pela exec-c3) |
| F3b, linha do cartão | nenhuma conhecida |
| Mandato com "esperar" | nenhuma conhecida |
| Aviso da F7b | nenhuma conhecida |

## O que não rodou

- A suíte inteira.
- O gate completo de CI (GitHub Actions está desligado).
- Nenhum motor, provedor, conector ou correio real.
- A prova no ambiente funcional e a conferência das telas nos dois temas, larga e estreita (ficam com quem coordena).

## O que falta

F4c2 (exec-p1); juntar o evento da Q881 e o registro de decisões; a Q879; as duas fatias da Q882; e as capturas.
