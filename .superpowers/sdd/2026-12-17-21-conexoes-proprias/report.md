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
