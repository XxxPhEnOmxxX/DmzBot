# 2026-12-17-21 — conexões próprias no modo servidor

## PR 1: o que entrou

Host de conexões ligado por pessoa, apps e "Minhas conexões", concessão por bot, cartões, código de login por e-mail, revogação na desativação, motivo na tela e na rotina quando não dá para usar, tela Apps do membro (com carregamento, falha com nova tentativa e foco preso no diálogo, 18c5a96217). Só com a caixa de isolamento ligada e aprovada.

## Para o corpo do PR

- Rotinas e resumo do dia não usam e-mail nem agenda de pessoa; a rotina do DmzBot dela diz isso. O PR 3 fecha.
- Rotina com coleta nativa e resumo do bot sem pessoa ainda leem a conta da empresa (testado: não chegam à de ninguém). O PR 3 fecha.
- IMAP, inclusive código de login por e-mail, é um cofre só por instalação (2026-12-17-35).
- App que a empresa não conectou vira de cada pessoa no primeiro uso; agir como admin pelo chat pede `connectors.manage`; o colega deixa de receber livre/ocupado pelo representante.
- No modo servidor, "agir como admin" (servidor MCP da empresa e `publish_to_repo`) vale pela pessoa que o portão confere (`turnActorOf`; numa rotina, o autor, enquanto ativo). Conexão pessoal continua só na conversa privada da própria pessoa (`requester`).
- Sem caixa, o Gmail da empresa para de servir nos turnos e a tela diz o motivo.
- Fixtures: exceção `DMZ_TEST_COMPANY_APPS`, lista fechada, recusada em release.

## Não provado

- Nada com a Composio real; caixa real (bubblewrap) com Gmail de pessoa (os e2e usam caixa falsa).
- `server/index*.test.ts` e a suíte ampla (CI).
- Separação de navegador e de memória por pessoa apoiada em testes já existentes; anexo baixado sem teste próprio.
- `also` julgado de novo no meio do corpo: provado só em `requireSender`.
- Leituras de fundo de `/api/connectors/connected` e `/catalog` (`src/App.tsx` e `SidebarConnectApps.tsx`) ainda respondem 403 ao membro, sem nada na tela.

## Incidente

Um script de captura validou uma vez a chave falsa `ak_fake_project` contra a Composio real (400); nenhuma chave real nem dado.

## Passagem para os PRs 2 e 3

Plano: `docs/contexts/provedores-e-ferramentas/plans/2026-12-17-conexoes-proprias.md`. Decisões: `docs/changes/decisions.md#conexoes-proprias` e `#cinco-pontos-antes-do-4b`.

**PR 2, servidor MCP com login ou chave própria (inclui Postiz).** Arquivos: `server/routes/team-connections.ts`, `server/host/team-connections-host.ts`, `server/team-connections.ts`, `src/components/PostizCard.tsx`, `MyConnections.tsx`, `AppsScreen.tsx` (o membro só vê o que essa tela monta). O login precisa de `DMZ_PUBLIC_URL` no retorno (`publicOrigin: null` em `server/index.ts`).

**PR 3, rotina própria e resumo do dia.** Espera a 2026-12-14-28 (rotina com autor) e o resumo por pessoa (17-16). Arquivos: `server/host/proactive.ts`, `routine-checks.ts` (hoje `personsOwn` só diz o motivo), `brief.ts`, `acting-person.ts` (hoje toda rotina age por ninguém; abrir só a da própria pessoa). Fecha as duas primeiras ressalvas acima: usa a conta de quem criou e nada da empresa para e-mail e agenda. A exec-autoria (17-39, automação na conversa de quem criou) deixa o ponto de encaixe.

**Decisões já tomadas.** Só com a caixa; e-mail, agenda e Outlook sempre de cada pessoa; concessão por bot; bot alheio só depois de liberado; desativar revoga; PR 4 (GitHub) é da exec-autoria.

**Onde encaixar.**
- Tela do membro: `AppsScreen.tsx` não monta o `PluginsPanel`. O que o PR 2 der a quem não tem `connectors.manage` (MCP, Postiz) precisa entrar no `OwnAppsPanel`, sem pedir rota que responda 403; `MyConnections standalone` trata carregamento e falha só da sua leitura.
- Testes em uso real: `server/identity/personal-connections-use.e2e.test.ts` (caixa falsa ligada, Composio falsa com `respond` para responder a uma ferramenta).
- PR 3: a opção escolhida para o PR 1 deixou `proactive.ts` lendo a conta da empresa; a linha `routines.server.needsAccount` e `personsOwn` existem só até a rotina usar a conta de quem a criou. A consulta de livre/ocupado continua sem nunca ler agenda pessoal.

**Armadilhas.**
- O portão lê `botBox.report()`, não `sandboxStatus()` (nulo quando a caixa não é obrigatória).
- O ambiente da fixture não repassa tudo: confira que a Composio falsa recebeu o pedido.
- A ponte pessoal chama-se `own_apps` no motor (`composioOwn` na integração); a da empresa, `composio`.
- Teste novo com `startIdentityServer` entra em `RENDERER_TESTS_ELSEWHERE`.
- `server/index.ts` não pode crescer em linhas.

**Adiantamento do motor (parte 2, fora do PR 1).** A parte 1 está feita: o turno de quem tem apps próprios não apaga o lançamento salvo do bot (`server/engine-prestart.ts`, `note`). Falta pôr `composioOwn` em `STARTS_AHEAD`, e só com e2e provando que um motor adiantado nunca serve outra pessoa: bearer, cache da lista MCP, desligar, desconectar, concessão retirada e pessoa desativada entre o adiantamento e o turno. Commit próprio, com o PR 2 ou sozinho. Se algum caso não fechar, fica sem adiantamento e mede-se a demora.

## PR 2: o que entrou

Quem tem `connectors.manage` escolhe, por servidor, "cada pessoa conecta o seu" (nada muda sozinho). A pessoa entra com o próprio login ou põe a própria chave em Apps → Minhas conexões (Postiz incluído), e só os bots que ela liberou usam, nas conversas privadas dela, com conferência a cada chamada. Chave dada por cartão em conversa privada fica no Cofre dela; o servidor guarda só o ponteiro. Só com a caixa ligada e aprovada.

## PR 2: para o corpo do PR

- Ao tornar um servidor "de cada pessoa", salas, rotinas e webhooks deixam de usá-lo (a tela confirma antes). Voltar para a empresa guarda as credenciais das pessoas sem uso; remover o servidor apaga.
- O retorno do login usa `DMZ_PUBLIC_URL`; sem ele a tela diz o motivo. Quem usa o DmzBot por outro endereço não tem o cookie no retorno: o login é recusado ali e a saída é colar o endereço de retorno na tela.
- "Desconectar" uma chave dada por cartão apaga só o ponteiro; o segredo é da pessoa e sai em Settings → Vault.
- A chave dada por cartão serve aos bots liberados em Minhas conexões; a lista de bots do item do Cofre vale só para os outros usos dele.

## PR 2: o que a pessoa não tem com servidor próprio (decidir antes do 4b)

`engineMcp` (`server/host/team-connections-host.ts:541`) deixa de fora os servidores de cada pessoa. Com isso, comparado ao servidor da empresa e ao modo local:

- **Telas de MCP App:** `server/chat-apps-mcp.ts:211`, `:273`, `:356` e `:396` leem `mountedServers` (`server/index.ts:11624`), que é `engineMcp`: a tela não abre.
- **Skills de MCP:** `server/mcp-skills.ts:260` e `:272`, mesma origem: não são listadas nem lidas.
- **"Sempre permitir":** `server/index.ts:6200-6206` e `:11358` montam a chave da permissão com `engineMcp`: o pedido de ferramenta dele não casa com um servidor configurado, e a permissão não é oferecida por servidor.
- **Lista de servidores no prompt da prévia:** `server/index.ts:2748`.

Lido no código; nenhum dos quatro tem teste.

## PR 2: achado fora do plano

Corrigido em 32db08a457: responder "sim" a um cartão que muda um servidor MCP (da empresa ou de cada pessoa) exige `connectors.manage` na sessão de quem responde, naquele momento, em conversa privada ou sala; recusar o cartão continua livre e o cartão fica aberto para quem pode. Servidor num computador emprestado segue como antes (a resposta é de quem o empresta). Testes: `routes/bot-messages-mcp.test.ts`.

`server/identity/internal-route-permissions.ts:67`: qualquer mudança por `mcp_server` pede `connectors.manage`. Um membro não consegue, pelo bot, ligar a chave do cartão a um servidor já "de cada pessoa"; ele a põe em Minhas conexões. A recusa sai do portão de rotas (`server/host/internal-turn-gate.ts`), que só conhece a permissão que falta e não distingue o servidor: ela não manda a pessoa a Minhas conexões. Não mudado.

## PR 2: não provado

- Caixa real (bubblewrap): os testes usam broker real sem a caixa; o e2e põe o broker no lugar dela.
- O e2e abre ao processo do servidor as portas dos fakes em loopback (`server/testing/loopback-fakes-hooks.mjs`, via `--import`); o produto não tem essa chave, e a trava de endereço é provada em `bot-box/broker-fixed-blocks.test.ts`.
- Com login OAuth, trocar de conta no meio da conversa não recusa as chamadas (só sair); resposta já em curso não é cortada.
- "Testar" um Postiz pessoal na tela de servidores sonda o endereço cadastrado, não o da chave da pessoa.
- Admin com o Postiz já em "cada pessoa" não muda o endereço dele pelo cartão.
- Nada com Composio, Postiz ou MCP reais.

## PR 2: scripts de verificação (ainda no modo local, passo 3d)

- `scripts/verify-mcp-sign-in.ts` deve passar a provar, no modo servidor: o administrador escolhe "cada pessoa"; duas pessoas entram em Minhas conexões; o retorno só termina no navegador de quem começou; o bot de uma não usa o login da outra; sem `DMZ_PUBLIC_URL` a tela diz o motivo; o login da empresa continua para os outros servidores.
- `scripts/verify-postiz.ts` deve provar: a empresa define o endereço; cada pessoa escolhe login (só Postiz Cloud) ou chave; a chave de uma vai ao endereço de chave e nunca serve a outra; a credencial não volta à tela.

## 2026-12-17-45 (junto no PR 2): login da empresa só de quem começou

No modo servidor, o login da empresa num servidor MCP só termina no navegador de quem o começou, enquanto ainda tiver `connectors.manage`; o colar do endereço vale só na sessão que começou; sessão sem pessoa não começa (409). Vale para a tela e o cartão. Commit 76c255e39a; `server/routes/server-company-mcp-sign-in.test.ts` e o terceiro caso de `identity/personal-mcp.e2e.test.ts` (cookie real: outro administrador 403, quem começou 200).

## PR 4: o que entrou

Em modo servidor, cada pessoa com `connections.own` conecta o próprio GitHub em Apps. O git dos bots usa o login só em turno que age por ela, em conversa privada dela, nos bots dela ou nos que ela liberou, com conferência a cada pedido do git. O login fica em `people-connections/github/<chave>/`, que a caixa não monta e o backup deixa de fora. Só com a caixa de isolamento ligada e aprovada. A linha da rota perdeu o `also: bots.manage`.

## PR 4: limites

- Sala, rotina, webhook e API não usam o GitHub de ninguém; a rotina da própria pessoa é do PR 3.
- O GitHub que o administrador conectou antes, em nome do servidor, deixa de servir a qualquer bot no modo servidor; nada é apagado.
- Desconectar apaga só a cópia do servidor; a autorização se revoga no github.com, e a tela diz isso.
- O bot ainda não mostra o cartão "Conectar GitHub" quando o git falha por falta de login (2026-12-17-33).

## PR 4: não provado

- Nada com o GitHub real, nem com a caixa real (bubblewrap) e um git de verdade.
- A tela não foi vista num navegador depois da junção.

## PR 3: o que entrou

No modo servidor, a rotina que uma pessoa criou usa as conexões dela, e só dela. A regra (`server/host/own-routine.ts`, conferida a cada uso): a rotina tem autor, não nasceu em sala nem em conversa com outras pessoas, não está pausada pela autoridade de automação, a execução é a do horário marcado ou da própria autora, e a conversa onde roda é privada dela. Valem as três coisas aprovadas em `#rotinas-com-a-conta-da-pessoa`:

- **A:** a rotina feita na tela ou na conversa privada lê e usa os apps da autora; a de sala, de bot compartilhado, webhook e API não usa os de ninguém.
- **B:** o trabalho que ela repassa a outro bot usa as contas da autora, e continua assim depois de um reinício (2026-12-17-30: a marca da rotina vai na origem do trabalho).
- **C:** "Executar agora" de outra pessoa não usa as contas da autora; a execução guarda quem a disparou (`firedBy`).
- **D (decidido depois):** a rotina própria no DmzBot da pessoa passa trabalho a bots com que ela pode conversar, em conversa privada dela, nunca a sala (`server/host/personal-reach.ts`).

A coleta (`routine-checks.ts`) lê, por rotina, a conta do autor, conferida a cada leitura; e-mail, agenda e Outlook nunca saem da conta da empresa no servidor, nem como reserva. O resumo do dia de cada pessoa passou a ler e-mail e agenda dela quando há app conectado (senão diz como conectar); só ela aperta Redigir e Dispensar nele; a triagem usa as dispensas dela e o fuso dela. A cerca de leitura e rascunho mantém `own_apps` e solta o `composio` da empresa; a caixa IMAP continua fora da cerca.

## PR 3: limites

- A caixa de e-mail (IMAP, 2026-12-17-35) já segue `connectionPerson` pela mesma ligação do `turnPerson`, sem código novo depois da junção com o #120; o e2e `own-routine-mailbox` prova (vermelho sem a ligação). Os códigos de login pelo e-mail não passam por rotina e não mudaram.
- Um bot de outro setor que a pessoa pode conversar é alcançável pelo DmzBot dela: o muro de setor vale entre bots com setor, e o DmzBot não tem. O que recusa é o nível de acesso (só ver) e a sala.
- Rotina de bot compartilhado não usa as contas de ninguém, mesmo a do autor, porque roda numa conversa compartilhada.
- Quem não tem app conectado vê o aviso de como conectar só em dia em que o cartão existe; sem nada a mostrar, não há cartão.

## PR 3: achados

- **Defeito da `main` que este PR corrige:** `personal-reach.ts` nunca funcionou no modo servidor: o DmzBot da pessoa guarda a chave `p_`, e `personKey` e `level` esperavam e-mail; o pedido da própria pessoa a um bot que ela conversa era recusado. Corrigido nas duas ligações do `index.ts` (cc526738e7). Efeito: o DmzBot de cada pessoa passa a alcançar, a pedido dela e em conversa privada, os bots que ela conversa. `own-dmzbot-reach.e2e` (a35f8e2bd7), com Ana e Bia e servidor real: o pedido da Ana passa; o bot que ela só vê e uma sala são recusados com o texto de hoje; a Bia não alcança, pelo DmzBot dela, um bot que é só da Ana. Sem a correção, o e2e falha com "only from this person's own private chats".
- O resumo do lugar não aparece no servidor (não há "Keep an eye on my day" do lugar com `people`), então não mistura pessoas; ficou teste de guarda.
- `suggestionNotNow` pega `checks.address()` de qualquer rotina, mas o servidor nunca posta oferta de chave; sem efeito, não mudei.
- O 403 de quem aperta num cartão alheio dizia "só o dono ou um admin"; agora diz de quem é (`serverError.chat.someoneElsesCard`).
- O c3 deixou `read-and-draft-fence.e2e` vermelho até o c2.

## PR 3: não provado

- Nada com a Composio, o Gmail ou o IMAP reais; os e2e usam a Composio falsa.
- O reinício a meio do trabalho repassado está provado pelos unit do c317e886b0 (vermelhos antes) e pelos e2e; revertido em memória, os dois e2e falham, mas já antes do reinício, então o e2e sozinho não separa "marca" de "persistência".
- Bia no "Executar agora", webhook, evento, sala e autora desativada diante do repasse do DmzBot: só em teste unitário (`ownRun` nulo), não em e2e.
- A tela não foi vista num navegador.
