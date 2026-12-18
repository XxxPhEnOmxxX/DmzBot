# 2026-12-17-21 — ledger do PR 1

Plano: [2026-12-17-conexoes-proprias](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-17-conexoes-proprias.md) · Aprovação: [conexões próprias](../../../docs/changes/decisions.md#conexoes-proprias) e [cinco pontos antes do 4b](../../../docs/changes/decisions.md#cinco-pontos-antes-do-4b). A mudança não tem spec nem grilling próprios.

Branch: `dev/2026-12-17-21-conexoes-proprias` · PR: [#107](https://github.com/XxxPhEnOmxxX/DmzBot/pull/107) · CI: pendente

"Vermelho" abaixo é o que ficou registrado na transcrição da sessão executora. "Sem registro" quer dizer que não há falha anotada antes do commit, não que o teste foi visto passar ou falhar.

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| Id da instalação e resposta única sobre conexão pessoal | 20b3dcc33a | `personal-connections.test.ts` (o arquivo falhava por faltar o módulo) |
| Concessão por bot, em arquivo | af8b79ffc5 | `personal-grants.test.ts` |
| Caixa que mostre `people-connections/` não inicia o bot | 0222cc00db | `people-connections-box.test.ts`, pasta apontando para lá |
| Só serve quem está ativo, fala com o bot e o liberou | 1b533b3644 | `server-connections-host.test.ts` (ponte própria, turno sem bot; não todos os `it`) |
| Rotas de Minhas conexões e Configurações | 648162a667 | `server-connections-routes.test.ts` |
| Revogação de quem não pode mais agir | 91e77a75bd | `server-connections-routes.test.ts`, remoção na subida e na Composio |
| Tipo da listagem sem pessoa na sessão | 6de4551e37 | sem teste; erro de typecheck |
| Código por e-mail e cartão dizem qual bot pergunta | c65e456c75 | `login-mail-codes-bot.test.ts` |
| Tela Minhas conexões | 8b72aa2f38 | sem registro |
| Pedido de uma pessoa nunca usa a conexão de outra | e25060b8e4 | `server-connections-ana-bia.test.ts` (não todos os `it`) |
| Catálogo da empresa não repete os apps da pessoa | 9062e72d68 | `PluginsPanel.my-connections.test.ts` |
| Só com a caixa ligada e aprovada | b0a13faa5f | `personal-connections.test.ts`, rotas, host e tela em verificação |
| Login do GitHub usa a mesma liberação | 44fd26e6af | `personal-grants.test.ts`, host e `MyConnections.dom.test.ts` |
| Ligação no modo servidor | 31f588995c | `server-connections.test.ts` e `personal-connections.e2e.test.ts` |
| Login guardado fora do host, repassado da sala | 0dcc22b50f | `server-connections-host.test.ts`, GitHub |
| Libera `connections.own` | 6777eff33c | sem registro de teste escrito antes; `IdentityAccount.dom.test.ts` existente falhou e foi ajustado |
| A trava lê o relatório da caixa | ca4830f254 | `personal-connections.test.ts` |
| Fixtures com as regras de cada pessoa | 6e5453a994 | testes existentes falharam ao ligar; catraca e gancho novos sem registro |
| Lançamento guardado do motor | 1ca031a6f2 | `engine-prestart.test.ts` |
| Gmail da pessoa em uso no servidor | ed63883c1b | e2e escrito depois do produto; com a recusa da chamada desligada caem 3, com a da conexão, 1 |
| `also` julgado de novo no meio do corpo | eaf9cf2318 | `request-auth-also.test.ts`, com a proteção desligada |
| Desativar tira as conexões no ar | c777a29fa2 | e2e "takes her account away when she is deactivated" |
| Rotina diz que precisa da conta da pessoa | 7be2f80007 | e2e "says in her routine that it needs a person's account" |
| App fechado diz o motivo | bcdd0c9bbf | `settings-own-apps-blocked.test.ts` e `AppTile.blocked.dom.test.ts` |
| Nada dela na Auditoria, atividade e saúde | 4b6c0a3f2b | passou de primeira; não há proteção para desligar (a única falha foi uma expectativa errada do teste) |
| Catálogo mantém os apps com a seção fechada | 58bd276a67 | `MyConnections.dom.test.ts` |
| Rascunho de quem não vê a conversa responde 404 | 5529bbc3df | e2e "runs the app's tools and the draft card" (400 no lugar de 404) |
| Tela Apps do membro | 93d5175a79 | `AppsScreen.dom.test.ts` |
| Relatório | 3ec8614a06 | só documentação |
| Carregamento, falha e foco na tela do membro | 18c5a96217 | `AppsScreen.dom.test.ts`, três `it` |

As junções da `main` (1cb35e36 e a9ff06fe) não são tarefa.

Próximo: merge do PR 1 após o CI. PRs 2 e 3 em sessão nova, pela passagem do [relatório](report.md#passagem-para-os-prs-2-e-3).

## PR 2: servidor MCP com login ou chave de cada pessoa (branch `dev/2026-12-17-21-mcp-proprio`)

| Tarefa | Commit | Teste |
|---|---|---|
| Provas de isolamento (motor adiantado, cache de tools/list) | 805109a01b | `personal-mcp-isolation.test.ts`; nenhum vazamento |
| Escolha "cada pessoa" por servidor, lista e revogação | f0e56ae18e | `server-personal-mcp.test.ts`, `connection-scopes-permission.test.ts` |
| Conferência a cada chamada no broker | 38f9b22a2b | `server-personal-mcp-calls.test.ts` |
| Retorno do login no endereço público; colar o endereço | 1b605f56a0 | `server-personal-mcp.test.ts` |
| Servidor conferido só é montado pelo broker; endereço mudado recusa | 2131d40ff6 | `server-personal-mcp-calls.test.ts` |
| Cartão e `mcp_server` agem pela pessoa com o bot | 29eca39be0 | `server-personal-mcp-chat.test.ts` |
| Login pessoal só termina no navegador de quem começou | fffc4b85cc | `server-personal-mcp.test.ts` |
| Postiz com o login ou a chave da pessoa | ab7ca4717c | `server-personal-postiz.test.ts` |
| 2026-12-17-45: login da empresa só de quem começou | 76c255e39a | `server-company-mcp-sign-in.test.ts` |
| Telas | 84d21fd84f, 66534e60bc | `MyConnections.servers.dom.test.ts`, `McpServersPanel.each-person.test.ts`, `PostizCard.test.ts` |
| Junção da `main` (17-34) | 34d0e9b7e3 | não é tarefa; sem conflito |
| Chave dada por cartão em conversa privada | 78830591e9 | `server-own-card-key.test.ts` |
| Bots de Minhas conexões; permissão ao responder o cartão | ed012713e7 | `server-own-card-key.test.ts` (vermelho antes) |
| e2e no servidor real | d03fc1cfcd | `identity/personal-mcp.e2e.test.ts`; sem a ligação `vaultSecret` do `index.ts`, o caso da chave cai |
| Cartão que muda servidor MCP pede a permissão de quem responde | 32db08a457 | `routes/bot-messages-mcp.test.ts` (vermelho antes), `server-own-card-key.test.ts` |

## PR 4: GitHub de cada pessoa (branch `dev/2026-12-17-21-github-proprio`)

Os commits até 44709b953d são de outra sessão; a ordem vermelho e verde deles não foi conferida na passagem. Os dois últimos são desta.

| Tarefa | Commit | Teste |
|---|---|---|
| Login por pessoa; o git só o usa em turno dela | 65101ad27e | `git-actor.test.ts`, `sign-in-person.test.ts`, `person-github.test.ts` |
| Ligação no servidor; desativar apaga o login | 76739a4c40 | `person-github-host.test.ts` |
| Conversa com GitHub da pessoa não divide o processo do motor | 2a41eacd4c | `acp/shared-process.test.ts` |
| Tela: desconectar não revoga no github.com; motivo de não conectar | 1a44bf66c0, d52f5e4043 | `GithubPersonCard.dom.test.ts`, `github-per-person.e2e.test.ts` |
| Conectar ou desconectar vale no turno seguinte; desconectar corta o token na hora | 9affef4880 | `claude-turns-4`, `codex-turns-5`, `pi-warm`, `git-actor` |
| `connections.own` basta; `bots.manage` sozinho não entra | c0f1178c6d | `route-gate.test.ts` |
| A caixa do bot não mostra o login | 44709b953d | `credential-ratchet.test.ts` |
| Junção da `main` com os PRs 1 e 2, 17-38 e 17-39 | 68c358a1a8 | não é tarefa; quatro conflitos, unidos |
| Releitura do `also` noutra linha | 95cdb68bd2 | `request-auth-also.test.ts`, que usava a linha do GitHub |
| Cartão do GitHub na tela do membro sem `bots.manage` | 18dafe7f14 | `AppsScreen.dom.test.ts` (vermelho antes) |

## PR 3: rotinas e resumo do dia com a conta da pessoa (branch `dev/2026-12-17-21-rotinas-da-pessoa`)

Feito pela exec-rotinas; o c5 e o teste do resumo foram a um subagente, que não commitou. "Vermelho" é o que esta sessão viu falhar antes do código.

| Tarefa | Commit | Teste que falhou primeiro |
|---|---|---|
| 2026-12-17-30: o trabalho repassado por uma rotina continua dela depois de um reinício | c317e886b0 | `turn-actor.test.ts`, `peer-provenance.test.ts`, `runtime-coordinator.test.ts` (5 falharam) |
| c1: regra da rotina própria (`own-routine.ts`), `connectionPerson`, `openedOrigin`, `firedBy` | c428e908a5 | `own-routine.test.ts`, `acting-person.test.ts` (4 falharam) |
| c3: a rotina lê e-mail e agenda só com a conta do autor, nunca a da empresa | c06f5ffdee | `routine-checks.test.ts` (3), `proactive-own-accounts.test.ts` (2) |
| c2 e c4: o turno da rotina monta `own_apps`; a cerca guarda só as conexões da pessoa | 5f0108a7c0 | `read-and-draft.test.ts` (2), `read-and-draft-fence.e2e.test.ts` (reescrito; vermelho no ponto certo) |
| c5: resumo do dia da pessoa com e-mail e agenda; só ela aperta Redigir e Dispensar; dispensas e triagem dela | d2d3223a4d | `person-briefs-own-apps.test.ts` (12 falharam, subagente); o cartão de dia só com rotinas concluídas, vermelho aqui |
| c5, ensure e upgrade da rotina do resumo (pausada, texto, apagada, intervalo) | d2d3223a4d | `person-briefs-ensure.test.ts`: nenhum falhou, já estavam certos; só caracterizam |
| c6: duas pessoas, reinício real, Executar agora de outra pessoa | 9d7bd18ed3 | `identity/own-routine-accounts.e2e.test.ts`; sem o c317 os dois repasses falham |
| Texto da recusa: "Esse cartão é de outra pessoa" | a0a1f3cb1c | `routes/bot-messages.test.ts` |
| Fuso da pessoa nas leituras | 6215c16605 | `routine-checks.test.ts` |
| D: a rotina própria no DmzBot passa trabalho a bots que ela conversa; `personal-reach` passa a valer com a chave `p_` | cc526738e7 | `personal-reach.test.ts` (2), e2e do repasse a partir do DmzBot |
| Os casos de alcance da rotina própria, em arquivo próprio (o lote B da Chefe mexe no `personal-reach.test.ts`) | 8d7f6fca3c | movidos, 14 passam |
| O DmzBot de cada pessoa alcança só os bots que ela conversa (Ana e Bia, servidor real) | a35f8e2bd7 | `own-dmzbot-reach.e2e.test.ts`; vermelho ao desfazer a correção do `index.ts` |
| Junção com a `main` (#120, #122, #123, #124); a `main` tirou o `meetingsHost`, mantido assim | 5d9340ca8d | não é tarefa; dois conflitos (`decisions.md`, `index.ts`) |
| A caixa de e-mail da rotina é a da autora (Ana e Bia) | 8f8a432753 | `own-routine-mailbox.e2e.test.ts`; vermelho ao desfazer `connectionPerson` no `turnPerson`; sem código novo |
| Docs, registro, relatório e rascunho do PR | este | não é código |

Ficou vermelho de propósito até o c2: `read-and-draft-fence.e2e.test.ts` (o c3 tirou a leitura da conta da empresa). Os e2e `personal-connections-use` e `own-brief` descreviam o comportamento antigo e foram reescritos.
