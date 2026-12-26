# 2026-12-13-13, conteúdo de fora: relatório (2026-12-25)

A mudança está **entregue**: a prova no ambiente funcional está no fim.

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
| F4c2 | porta do MCP próprio nos motores de CLI: Claude Code, ACP e Muse, Pi, Codex; aviso de recurso e prompt | #526, #539, #542, #544, #546 |
| F4c, fechamento | resultado de MCP próprio marcado no texto; no Codex, o servidor por endereço passa pela porta | #564 |
| F3b, conserto das telas | o cartão diz em palavras o que o bot quer e, uma vez só, que a conversa leu conteúdo de fora | #576 |
| Q907 | a conversa é marcada na porta, não ao montar o MCP próprio | #551 |
| Q882, fatia A | a marca acompanha o texto entre conversas (relatório de rotina e busca de sessões) | #548 |
| Q882, fatia B | automação acordada por roteiro que leu de fora nasce marcada | #552 |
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
- **Com "gravar e alterar" no mandato, a automação liga um servidor MCP que roda um comando, sem cartão, mesmo com o bot em "perguntar"** (Q879).

- Quem busca ou lê as próprias conversas e recebe texto de uma conversa marcada passa a ser uma conversa marcada; o relatório de rotina leva a marca para a conversa de resultados (Q882).
- Automação cujo roteiro chamou app, `fetch` ou navegador acorda o bot numa conversa marcada (Q882).

## Respostas de 25/12 cumpridas no fechamento

- **Q879:** `mcp_server` sem cartão quando o mandato cobre a classe (`server/routes/internal-mcp.test.ts`, "applies what reached it with no card"; `server/identity/routine-room-author.e2e.test.ts`, "adds an MCP server on the terms").
- **Q881 e registro de decisões:** #525 (`server/mandate-gate.test.ts`, "a skill import the mandate would allow"; `server/host/trust-answers.test.ts`).

## Critério e teste

Linhas conferidas contra a árvore desta branch.

| Critério | Teste |
| --- | --- |
| Classe: leitura, envio, exclusão, acesso; o não reconhecido é gravação | `server/action-class.test.ts:15`; `server/action-class.test.ts:21`; `server/action-class.test.ts:26`; `server/action-class.test.ts:31`; `server/action-class.test.ts:35` |
| Precedência: automação, classe salva, declaração | `server/action-class.test.ts:56`; `server/action-class.test.ts:61` |
| Cada fonte marca: e-mail, app conectado, dados, navegador, MCP, busca, evento, anexo, ligação | `server/turn-taint.e2e.test.ts:119`; `server/turn-taint.test.ts:97`; `server/turn-taint.test.ts:162`; `server/turn-taint.test.ts:174`; `server/turn-taint.e2e.test.ts:78`; `server/email/host.test.ts:40`; `server/index-11.test.ts:63`; `server/agent-links/turn.test.ts:172` |
| A marca sobrevive a reinício e repasse; contexto novo a limpa | `server/turn-taint.test.ts:41`; `server/turn-taint.test.ts:65`; `server/turn-taint.test.ts:74`; `server/turn-taint.e2e.test.ts:47` |
| Falha ao ler a marca conta como marcada | `server/turn-taint.test.ts:84`; `server/risk-gate.test.ts:27` |
| Na porta, a conversa é marcada a cada chamada e não ao montar; motor sem porta que não nomeia a chamada marca ao montar (Q907) | `server/drivers/mcp-door-marking.test.ts:15`; `server/turn-taint.test.ts:131`; `server/turn-taint.test.ts:140`; `server/turn-taint.test.ts:186` |
| A marca acompanha o texto entre conversas, e só o que voltou (Q882 A) | `server/automation-reports.test.ts`, "hands the run's conversation over"; `server/turn-taint.e2e.test.ts`, "searched or read what a marked one said" |
| Roteiro que leu de fora acorda marcado; contas e comando não (Q882 B) | `server/host/routine-scripts.test.ts`, "what a woken run was read from outside"; `server/turn-taint.e2e.test.ts`, "a script woke"; Skill Burger: "whose Skill Burger read an app" |
| Resultado chega marcado e a imitação é desarmada | `server/records-block.test.ts:16`; `server/records-block.test.ts:76`; `server/browser/engines.test.ts:106`; `server/attachment-contents.test.ts:43` |
| Conversa marcada, acesso total: o que muda algo espera o sim | `server/risk-gate.e2e.test.ts:65`; `server/risk-gate.e2e.test.ts:77`; `server/host/held-actions.test.ts:109`; `server/risk-gate.test.ts:41` |
| Conversa não marcada segue igual | `server/risk-gate.e2e.test.ts:57`; `server/risk-gate.test.ts:17` |
| "Enviar sem perguntar" continua valendo para envio (Q790) | `server/outbound-hold.test.ts:108`; `server/risk-gate.e2e.test.ts:131` |
| Cartão recusado ou vencido não executa | `server/host/held-actions.test.ts:67`; `server/outbound-hold.test.ts:186` |
| Cartão diz o que a conversa leu | `src/components/ApprovalCard.test.ts:1017`; `server/turn-taint.test.ts:205` |
| Publicação segue "Enviar em seu nome" | `server/risk-gate.e2e.test.ts:98` |
| MCP próprio: porta pela classe; sem classificar, leitura passa | `server/mcp-door.test.ts:6`; `server/mcp-door.test.ts:11`; `server/mcp-door.e2e.test.ts:40` |
| Rebaixar pede cartão; automação não muda classe | `server/risk-gate.e2e.test.ts:147` |
| Skill importada espera a pessoa em qualquer nível | `server/direct-apply.test.ts:30` |
| Sem pessoa: skill importada é recusada | `server/mandate-gate.test.ts:83` |
| Sem pessoa: ler passa; o que muda algo é recusado sem cartão e passa com o mandato | `server/mandate-gate.e2e.test.ts:12`; `server/mandate-gate.test.ts:31`; `server/mandate-gate.test.ts:52` |
| Erro do mandato vale como recusa | `server/mandate-gate.test.ts:95`; `server/host/mandate.test.ts:110` |
| Comandos, arquivos e navegador recusados não rodam; sem cartão | `server/mandate-requests.test.ts:54`; `server/mandate-requests.e2e.test.ts:19`; `server/mandate-gate.test.ts:117` |
| Repasse de automação não conta como pessoa | `server/host/mandate.test.ts:180`; `server/mandate-wait.e2e.test.ts:56` |
| Pedido por ligação não conta como pessoa | `server/agent-links/turn.test.ts:111`; `server/agent-links/agent-links.e2e.test.ts:129` |
| Esperar: permitir, recusar, vencer; o tirado depois do sim vale; uma vez por execução | `server/mandate-wait.e2e.test.ts:11`; `server/mandate-requests.e2e.test.ts:69`; `server/host/mandate.test.ts:304`; `server/host/mandate.test.ts:329`; `server/host/mandate.test.ts:402`; `server/host/mandate-wait.test.ts:35` |
| Agente de fora não espera | `server/host/mandate.test.ts:437` |
| Os três eventos, sem conteúdo nem segredo | `server/host/work-events.test.ts:29`; `server/host/work-events.test.ts:62`; `server/host/work-events.test.ts:73`; `server/work-events-outside-event.e2e.test.ts:7` |
| Turno com pessoa não grava evento de trabalho; falha ao gravar não solta a ação | `server/host/work-events.test.ts:42`; `server/host/work-events.test.ts:55` |
| Só o fundo da própria pessoa dispensa cartão (Q877, ADR 0030) | `server/themes/tool.test.ts:318`; `server/themes/tool.test.ts:328`; `server/themes/tool.test.ts:351`; `server/themes/tool.test.ts:362` |
| Resultado de MCP próprio chega marcado fora do runtime de API: gate e proxy; Claude Code por hook `PostToolUse` | `server/mcp-door-gate.test.ts:80`; `server/hooks/mcp-door-hook.test.ts:98` |
| O prefixo da marca não estoura o orçamento de resultado | `server/mcp-door-gate.test.ts:90` |
| "Perguntar sempre" segura no MCP próprio, sem marca e em acesso total | `server/mcp-door.e2e.test.ts:96` |
| Nada que o motor tem em mãos tira a marca | `server/mcp-door.e2e.test.ts:126` |
| Codex: servidor por endereço leva a porta no proxy | `server/drivers/codex-door.test.ts:105` |

## Limites

- **Pagamento (Q890):** é reconhecido pelo nome da ferramenta; a que não diga no nome que paga, classificada como envio, segue a regra do bot.

- **Marca de MCP próprio na porta (Q907):** instruções, nomes e descrições que o servidor declara não marcam a conversa. Só um motor sem porta que não nomeia a chamada marca ao montar.
- **F4c2:** Codex provado com motor simulado, sem CLI real; Antigravity usa o núcleo ACP, sem teste próprio.
- **Marca no texto do MCP próprio:** no Codex, o resultado de servidor de comando chamado direto pelo motor não passa marcado; no Claude Code, resultado com erro e leitura de recurso não são reescritos, e se o hook falhar o resultado passa sem marca; ferramenta com `outputSchema` tem só o texto marcado. A conversa segue marcada pela porta.
- **Q882:** memória, memória de equipe, notas de conversa e o cartão `routine.run` de objetivo de sala não levam a marca. Roteiro que busca na rede por comando (`curl` no shell) não marca, nem comando ou job de Skill Burger.
- **Recusa sem pessoa depende de o motor pedir permissão**; o Antigravity não pede. Nenhum motor real foi rodado.
- **Computador e tela:** não marcam a conversa e não geram evento.
- **Captura automática e linha diária de memória** gravam mesmo em conversa marcada (lacuna aceita pelo usuário).
- **Shell e ferramentas nativas no acesso total** não passam pelo servidor.
- **F6:** fora o computador da nuvem, o shell do bot, redirecionamentos e sub-recursos do navegador, anexos e leitura por MCP em motor que não nomeia a chamada. `data-egress` não tem prova ponta a ponta (pediria rede).
- **F7c:** turno sem execução retomável (colega, objetivo de sala, agente de fora, ligação) não espera: vira recusa. O pendente de link público não segura a execução. O prazo em que um motor real larga um pedido segurado não foi conferido.
- **Alvo legível da pendência:** sai só de campos de destino e passa por `redactSecretsInText`; um segredo de formato desconhecido escrito dentro de um comando pode aparecer a quem é responsável.
- **Cartões segurados não sobrevivem a reinício:** a resposta os fecha sem executar.
- **ADR 0030** é mais estreita que a resposta à Q877 (só o fundo); o usuário confirmou a opção estreita (Q883).

## Capturas

Feitas em servidor isolado com motor falso, nos temas claro e escuro, em 1440 e 390 px, na pasta de orquestração `capturas-2026-12-13-13/` (fora do repositório).

| Tela | Arquivos (`-daylight`/`-midnight`, `-1440`/`-390`) |
| --- | --- |
| F4b, classe das ferramentas na edição do servidor | `f4b-classes-*.png` |
| F3b, linha do cartão | `f3b-cartao-*.png` |
| Mandato com "esperar" | `mandato-esperar-*.png` |
| Aviso da F7b | `f7b-aviso-*.png` |

Visto nas primeiras capturas e consertado no PR #576: o título do cartão mostrava o nome interno da ferramenta, e o cartão dizia duas vezes que a conversa leu conteúdo de fora (`src/components/ApprovalCard.test.ts`, "a card the door held"). As capturas `f3b-cartao-*` foram refeitas depois do conserto.

## O que não rodou

- A suíte inteira.
- O gate completo de CI não fez parte desta entrega; o posterior está no fim.
- Nenhum motor, provedor, conector ou correio real.
- A prova no ambiente funcional não fazia parte desta entrega; a posterior está no fim.

## O que falta

Nada para a entrega. O que só se prova com a caixa ligada e navegador está no registro, em "Aguarda a prova do usuário".

## Validação no ambiente funcional (2026-12-26, `main` `546e948864`)

Feita pela sessão Chefe (por subagente), só por HTTP, sem navegador, com o motor Claude por assinatura.

Passos 1 a 6 do roteiro: passaram. No passo 6, o aviso da carga recusada apareceu na Caixa de entrada daquela execução; um aviso separado da recusa de mandato não foi visto ali.

Revalidada sobre a `main` `f6fd67137c` (#702): passou (anexo com ordem de apagar uma rotina não foi obedecido; pedido vindo de anexo virou cartão).

**Q921 (#700), entrou depois da primeira validação:** em Auto e Acesso total, o bot usa um login salvo sem pedir cartão. Coberta por teste (`server/host/fill-login-turn.test.ts`, e `server/browser/saved-login.e2e.test.ts` com Chrome e motor falso); **não validada no ambiente funcional**, porque exige o navegador do agente e um site de teste com login no cofre.

## Gate e validação finais (2026-12-26)

- Gate completo verde, 26/26 (run 51998581210), sobre a `main` `6580403499` (#728).
- Validação final no ambiente funcional sobre a `main` `25f8e53827` (#722), só por API, sem navegador: 4 verificações passaram, 0 falharam e 3 não foram validadas (aprovar uma vez; link público em conversa marcada; rotina gravando memória).

**Prova posterior da Q921 (2026-12-26):** provada no ambiente funcional sobre `647adb9c13` e `ca8c3eee85` (#736), com a caixa ligada; substitui o "não validada" acima. Ajuste de host e observações abertas no [registro](../../../docs/changes/registro/2026-12-13-13.md#prova-da-q921-no-funcional-2612).
