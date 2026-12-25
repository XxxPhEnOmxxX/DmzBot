# Plano — Grupos de pessoas e de bots (2026-12-13-11)

> **Emenda de 2026-12-25:** detalha as fatias que faltam (F5 a F10) e aplica Q831, Q835, Q836. Q853 a Q856 respondidas em 2026-12-25 (usuário: “Todas recomendações”, transmitido pela sessão Chefe) e escritas nas fatias.
>
> **Aprovado em 2026-12-24** junto com a [spec](../specs/2026-12-14-estrutura-da-empresa.md) (usuário: “Prossiga com as recomendações”). Substitui o plano de 14/12, que não se executava. **F9:** o sim foi antecipado (Q831, 2026-12-25); vale só com as fatias anteriores na `main` e a prova item a item descrita na F9.

**Objetivo:** grupos em árvore que dão acesso aos bots, responsável com poder só no próprio ramo, alcance entre bots, e tudo configurável pela tela e pelo agente.

**Arquitetura:** [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md) e [spec](../specs/2026-12-14-estrutura-da-empresa.md). **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: o teste falha antes. Por fatia: testes dos arquivos tocados e dos que os importam, `pnpm typecheck` e `pnpm lint` (fluxo provisório). Gate completo só com o sim do usuário.
- `server/index.ts` não cresce (12.718 linhas em 5e4b0b01d6): só ligação; regra nova em módulo próprio.
- Código usa `unit`; a tela usa “Grupos”.
- Provas em servidor isolado, motor falso, dados sintéticos.
- Cada commit: `tipo(contexto): resumo (2026-12-13-11)`, sem coautoria.

## Tarefas

Marcas: **IDX** `server/index.ts`; **RP** `server/identity/route-permissions.ts`; **LOC** `src/locales/*`; **AG** catálogo e chamada de ferramentas (`server/drivers/agents-*`, goldens). “Sem pessoa” = rotina, webhook ou canal, sem ninguém na conversa.

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F1 núcleo | 13-14 L1 (fica com a v4) | LOC |
| F2 grupos e pessoas | F1 | IDX RP LOC AG |
| F3 poder do responsável | F1 | IDX RP |
| F4 bot no grupo e acesso | F2, F3 | IDX RP LOC AG |
| F5 alcance, sala, coordenador | F4 e 13-14 L2 | IDX LOC AG |
| F6a1 contexto escrito por pessoa (entregue, #425) | F4 | RP LOC |
| F6a2 contexto proposto pelo agente | F6a1 | AG LOC |
| F6a2b versões do contexto e desfazer | F6a2 | RP AG LOC |
| F6a3 padrões de bot novo | F6a2 | IDX RP LOC AG |
| F6a4 diretório no prompt | F5 | IDX |
| F6b o que seguia o departamento | F4 | IDX |
| F6c canal de entrada | F4 | IDX LOC AG |
| F7 atualização na hora | F2, F4 | IDX |
| F8 mapa e barra lateral | F2 (contrato) | LOC |
| F9 retirar departamentos (separável) | F5 a F8 na `main`, 13-14 L10 e a prova item a item (Q831) | IDX RP LOC AG |
| F10 provas e documentos | todas | — |

**Em paralelo:** 13-14 L1 → F1 sozinha → F2 e F3 (entregam IDX e RP uma por vez, F2 primeiro) → F4 sozinha → F6a, F6b, F6c, F7 e F8, enquanto a 13-14 faz L1 e L2 → F5 (juntar IDX, LOC e AG uma por vez) → F9 → F10. A 13-14 depende da F1, da F2 e da F4 (para usar o grupo como ponta), não da F5; só a L10 (grupo→grupo e sala dos responsáveis) depende da F5. A F5 espera a porta única de alcance da 13-14 (L2). F3, F4 e F6c tocam pontos que a 2026-12-14-28 e a 2026-12-13-13 também tocam: combinar a ordem antes.

### F1 — Núcleo de identidade

- **Arquivos:** `server/identity/{db,db.test,org,org.test,manages,manages.test,profiles}.ts`, `shared/identity/{permissions,audit-events}.ts`, `src/locales/*` (nome da permissão).
- **Não cria:** tabela de ligação (é da 13-14).
- **Produz:** tabelas na v5 do `identity.db` (a 13-14 L1 entra primeiro e fica com a v4), `org.manage`, `managesBot`, `managesUnit`, leitura com retrato em memória.
- **Teste vermelho:** o banco da versão anterior, com dados, sobe e o admin mantém o escopo; ciclo, profundidade, limites e versão; responsável de cima, de grupo irmão e de grupo arquivado.
- **Tela:** nenhuma. **Ferramenta:** nenhuma. **Sem pessoa:** não se aplica (nada é exposto).

### F2 — Grupos, pessoas e responsável

- **Arquivos:** `shared/org.ts`, `server/routes/org.ts` e teste, `server/identity/route-permissions.ts`, `server/index.ts`, `server/chief-level.ts`, `server/routes/internal-chief-team.ts`, `server/team-setup-requests.ts`, `server/drivers/{agents-catalog,agents-call}.ts` e goldens, `src/components/settings/Groups*`, `src/locales/*`.
- **Teste vermelho:** responsável põe membro no ramo e é recusado fora dele; grupo só de bots exige responsável (Q769); único responsável desativado passa a `org.manage` (Q772); pela ferramenta, a operação que a pessoa não pode é recusada; turno sem pessoa é recusado e registrado; golden com o teto de bytes.
- **Tela:** página “Grupos” (criar, renomear, mover, arquivar, rótulo, nível padrão, responsáveis) e membros no painel.
- **Ferramenta:** `propose_team_setup` ganha operações de grupo e de pessoa; `list_team_setup` devolve grupos e pessoas do ramo de quem pediu. Descrições e esquema: **até mais 800 bytes** nas duas (hoje 2.690). Confirmação ao dar acesso (Q773).
- **Sem pessoa:** nunca abre cartão; recusa, registra e avisa o responsável. Quando a ADR 0021 existir, passa a consultar o mandato; pôr e tirar pessoas e bots é da classe “Dar acesso” (Q771).

### F3 — Poder do responsável

- **Arquivos:** `server/host/{bot-owner-gate,member-bots,person-cards,run-owner,team-owners,bot-delete-refusal,person-briefs}.ts`, `server/routes/{bot-access,bot-messages,setup-request,tasks,team-owners,channels}.ts`, `server/skill-burger/routes.ts`, `server/identity/route-permissions.ts`, `server/index.ts`, `scripts/testing/manages-bot-ratchet.test.ts`. Primeiro passo: refazer a lista dos pontos `may(…, "bots.manage")` (28 linhas na `main` em b62961a020; nem todas sobre um bot).
- **Teste vermelho:** o varredor falha com rota de bot que checa `bots.manage` direto; responsável edita bot do ramo, não o de fora, e não dá acesso individual nem troca dono (Q477).
- **Tela:** os botões aparecem só a quem pode (sem tela nova). **Ferramenta:** as recusas valem também pelo agente. **Sem pessoa:** a autoridade do turno usa a mesma função.

### F4 — Bot no grupo e acesso de membro

- **Arquivos:** `server/{store,bot-visibility,admin-activity}.ts`, `server/host/visibility-host.ts`, `server/routes/{bots-create,bot-patch}.ts`, `packages/phone-protocol/src/wire.ts`, `server/drivers/*` e goldens, painel do grupo, diálogo de bot novo, `server/index.ts`, `route-permissions.ts`.
- **Teste vermelho:** entrar e sair do grupo muda o acesso na hora, também com stream aberto; “vale para subgrupos” (Q700); bot em um grupo só (Q701).
- **Tela:** grupo no bot novo e no painel; aviso de que membros passam a ler os atendimentos.
- **Ferramenta:** mover bot, criar bot no grupo e marcar subgrupos, pela mesma dupla de ferramentas e `create_bot` (mesmo teto). Mover vale na hora com desfazer; marcar subgrupos pede confirmação (dá acesso).
- **Sem pessoa:** mover bot é da classe “Dar acesso” do mandato; sem ela, recusado, registrado e avisado.

### F5 — Alcance, sala do grupo e coordenador

Depois da 13-14 L1 e L2: a regra de grupo entra como fonte na porta única de alcance que a L2 entrega. Nenhuma tabela, tela, ferramenta ou sala de ligação aqui.

- **O que muda:** `server/{peer-roster,department-wall,chief-level,chief-of-staff,default-groups}.ts`, `server/host/{chief-rooms,personal-reach}.ts`, `server/app-settings/*` (ajuste de alcance), `shared/{bot-owner,department-reach}.ts`, tela de Grupos, ferramenta (ver “Ferramenta de grupo” abaixo), `server/index.ts` só ligação.
- **Sala do grupo (ADR 0014, 3.1):** cada grupo tem uma sala mantida pelo servidor, lida pelos membros e responsáveis do momento; a memória dela é a camada de sala. Como hoje na sala de departamento (`ensureDepartmentDefaultGroup`, `server/default-groups.ts`): os bots da sala acompanham os do grupo; a regra “quem lê vê os dois bots” continua valendo. **Q853:** entram só os bots do próprio grupo (não os dos subgrupos); a sala nasce ao ser aberta pela primeira vez; grupo sem bot não tem sala.
- **Testes vermelhos, nesta ordem:** (1) dois bots do mesmo grupo se alcançam e, de grupos diferentes, seguem os três valores do ajuste (Q699), sempre pela porta única; (2) bot sem grupo segue só a regra de leitores; (3) a sala do grupo é lida por membro e responsável, e quem sai do grupo deixa de lê-la na hora, também com stream aberto; (4) quem só tem `org.manage` não lê a sala; (5) bot movido sai da sala antiga e entra na nova; (6) o coordenador alcança o grupo e os de baixo dentro da autoridade do turno (ADR 0012); (7) mudar o ajuste sem administrador presente é recusado.
- **Aceite:** pela tela e pela conversa se escolhe o coordenador e o ajuste; o mapa de quem alcança quem muda no turno seguinte; a sala aparece a quem é do grupo e some a quem sai.
- **Não muda:** ligações entre agentes (13-14), bots sem grupo, o DmzBot pessoal (nunca em grupo).
- **Testes que chamam sem importar:** `server/{department-access,departments,department-wall}.test.ts`, `server/department-wall.e2e.test.ts`, `server/handoff-in-my-folder.e2e.test.ts`, `server/host/handoff-sent.test.ts`, `server/identity/manager-opens-conversation.e2e.test.ts`, `server/chief-rooms.e2e.test.ts`.

### Ferramenta de grupo, sob demanda (Q835, opção D)

Há motores que listam o esquema inteiro em todo turno (a marca de adiada é só do Claude com busca de ferramentas; a ponte vem desligada). Por isso **todas** as operações de grupo, inclusive as da F2 e da F4b, moram numa ferramenta pequena, `group_setup`, mostrada só a quem gerencia grupos:

- chamada **sem** `operations`: devolve o esquema das operações e os grupos; não muda nada;
- chamada **com** `operations`: a mesma rota interna de antes, com o mesmo cartão, autoridade e recusas; não exige ter pedido o esquema antes;
- o par `list_team_setup`/`propose_team_setup` volta exatamente ao tamanho sem grupos, e o teste do teto (`server/drivers/agents-catalog-wire.test.ts`) passa a afirmar isso;
- **PR:** bytes antes e depois, sem grupos e com quem gerencia, com e sem adiamento. Se um modelo real acha a ferramenta: **não conferido**.

As operações novas (contexto na F6a2, coordenador na F5, padrões na F6a3) entram nela.

### F6a2 — Contexto proposto pelo agente (Q788)

- **O que muda:** a ferramenta de grupo (`set_group_context` e a leitura do texto atual dos grupos que a pessoa gerencia), rota interna em `server/routes/internal-org.ts`, `server/org-setup-requests.ts` (cartão), `src` (cartão com o texto inteiro), `src/locales/*`, goldens.
- **Testes vermelhos:** (1) propor abre cartão sempre, mesmo para responsável, com o texto inteiro, e nada é gravado; (2) o sim grava exatamente o texto mostrado; (3) quem perdeu o grupo entre o pedido e o sim é recusado; (4) texto acima de 24 KB é recusado; (5) sem pessoa: recusa, registro e aviso, sem cartão; (6) a leitura só traz os grupos que a pessoa e o dono do bot gerenciam (ADR 0012); (7) em conversa marcada por conteúdo de fora, vale a ADR 0022, e o PR diz como; (8) o par de todo turno não cresce um byte.
- **Aceite:** pela conversa, o responsável pede a mudança, lê o texto inteiro no cartão, confirma, e os bots do grupo o recebem no turno seguinte.
- **Não muda:** a tela da F6a1, o formato do arquivo, o prompt de quem não tem grupo.
- **Depois do mandato (14-28):** sem pessoa passa a valer a classe “Gravar e alterar”.

### F6a2b — Versões do contexto e desfazer (fecha a Q788)

A spec pede que toda versão do contexto fique na Auditoria e possa ser desfeita. Vale para o texto escrito na tela e o proposto pelo agente.

- **O que muda:** um histórico por grupo na pasta de dados, fora do arquivo lido a cada turno (`server/unit-context.ts`); a linha `org.context-changed` da Auditoria ganha o número da versão, nunca o texto; rota e tela para ver a versão anterior e voltar a ela (`server/routes/org.ts`, `src/identity/GroupContext.tsx`); operação em `group_setup` (`server/org-setup-requests.ts`, `server/drivers/agents-group-tool.ts`); `src/locales/*`.
- **Testes vermelhos:** (1) cada escrita guarda a versão anterior e a Auditoria diz qual, sem texto; (2) só quem gerencia o grupo naquele momento lê uma versão ou volta a ela; `audit.view` sem gerir não vê texto; (3) voltar pela tela pede confirmação e grava uma versão nova, sem apagar nenhuma; (4) pelo agente, cartão sempre, com o texto que vai voltar e o atual, e o sim recusa texto mudado no meio; (5) sem pessoa: recusa, registro e aviso; (6) o prompt não muda de tamanho com o histórico.
- **Aceite:** depois de uma troca, quem gerencia volta ao texto anterior pela tela e pela conversa, e os bots do grupo o recebem no turno seguinte.
- **Não muda:** o formato de `unit-contexts.json`, o limite de 24 KB, o custo fixo por turno.

### F6a3 — Padrões de bot novo do grupo

- **O que muda:** um módulo de padrões por id do grupo, no modelo de `server/unit-context.ts`; `server/department-defaults.ts` (`mergeBotCreationDefaults`) passa a ler o grupo; `server/routes/org.ts`, tela do grupo, ferramenta de grupo.
- **Testes vermelhos:** (1) bot criado num grupo recebe os padrões herdados da raiz até ele, o mais próximo valendo campo a campo; (2) o que o pedido diz vence o padrão; (3) `mcpServers` e `toolScope` não são copiados (Q276); (4) perfil de capacidades como padrão só recorta (Q704); (5) só quem gerencia o grupo escreve.
- **Aceite:** criar bot num grupo pela tela e pela conversa dá o mesmo resultado. **Não muda:** padrões da instalação para quem não tem grupo.
- **Testes que chamam sem importar:** `server/{department-defaults,departments}.test.ts`, `server/identity/{org,org-access,org-power}.e2e.test.ts`, `server/routes/org.test.ts`.

### F6a4 — Diretório no prompt

- **O que muda:** `server/section-context.ts` (`departmentDirectoryPrompt`) passa a resumir os grupos; a ligação em `server/index.ts`; segue dentro da parte do elenco (`teamRosterPart`, `server/system-prompt.ts`), fora da chave do processo.
- **Testes vermelhos:** (1) o diretório lista só os outros grupos cujos bots o turno alcança e quem lê vê; (2) mudar um grupo não muda a chave do processo (como na 2026-12-21-11); (3) instalação sem grupo tem o prompt byte a byte de hoje.
- **Aceite:** o bot sabe a quem pedir em outro grupo. **Não muda:** as permissões de alcance (são da F5).

### F6b — O que seguia o departamento

Cada item troca a chave “nome do departamento” pelo id do grupo, sem converter dados antigos. **Q854:** além de contexto e padrões, só a pausa desce pela árvore; memória de equipe, habilidades e computador são do próprio grupo.

| Item | Arquivos | Comportamento | Teste vermelho |
| --- | --- | --- | --- |
| Memória de equipe | `server/{team-memory,team-memory-requests}.ts`, `server/routes/team-context.ts` | o bot propõe fato para o seu grupo, com desfazer | bot de outro grupo não lê; mover o bot troca o que ele lê |
| Habilidades | `server/{department-skills,skill-library}.ts`, `server/routes/bot-skills.ts` | habilidade dada a um grupo vale para os bots dele | o bot entra e ganha; sai e perde |
| Pausa | `server/host/bot-holds.ts`, `server/routes/bot-holds.ts` | pausar um grupo; o responsável pausa o seu | mensagem, rotina, webhook, passagem e sala recusam |
| Computador | `server/team-computers.ts`, `server/routes/computers.ts` | um computador por grupo; destino explícito continua vencendo | bot no grupo usa o dele em “Auto” |
| Atribuição de uso | `server/usage-attribution.ts` | o grupo do bot na hora do lançamento | mover o bot não muda linha já lançada |
| Modelos de equipe | `server/{share,package-import}.ts`, `server/routes/share.ts`, `server/drivers/agents-share-tool.ts`, `src/lib/template-share.ts` | “bot ou departamento” vira “bot ou grupo”; importar cria o grupo, nunca grava contexto (ADR 0014, 3.6) | exportar um grupo leva só os bots dele, sem os subgrupos (Q855); importar não cria acesso para ninguém |

- **Aceite:** cada item funciona pela tela e pela conversa onde hoje funciona com departamento. **Não muda:** quem pode cada ação além da troca de chave. Pergunta de bot sem dono, resumo diário e assumir execução alheia **não** passam ao responsável (Q836).
- **Testes que chamam sem importar:** memória `server/{team-memory-integrity,trust-controls,no-dmz-cards}.e2e.test.ts`, `server/drivers/agents-{bridge,call,proxy}.test.ts`; pausa `server/{bot-pause,pause-all,room-quoted-replies}.e2e.test.ts`, `server/headless/fleet-operator.test.ts`, `server/identity/{automation-others-notices,headless-cli-commands,model-and-paused-room,routine-author-list}.e2e.test.ts`; computador `server/index-{3,4,8}.test.ts`, `server/{parallel-threads,computer-take-control,cloud-computer-auto-sleep,incidents}.e2e.test.ts`, `scripts/testing/{team-canvas-ui,team-computers-ui}.e2e.test.ts`; modelos `server/{share,team-package-skills}.e2e.test.ts`, `server/share-team-templates.test.ts`, `scripts/testing/{off-routes,route-permission}-ratchet.test.ts`.

### F6c — Canal de entrada

- **O que muda:** `server/event-channels/{groups,channels}.ts`, `server/host/event-channel-{host,view}.ts`, `server/routes/{channels,event-channel-tool}.ts`, `shared/event-channel*.ts`, `server/index.ts`, `src/locales/*`.
- **Testes vermelhos:** (1) vaga de grupo lê os bots na hora; (2) canal de grupo liga (hoje é recusado) e é visto e mudado pelo responsável e pelo administrador, com `webhooks.create` e autor responsável como hoje; (3) grupo arquivado ou vazio não entrega e registra.
- **Aceite:** tela e ferramenta do canal escolhem grupo como vaga e como dono. **Não muda:** um canal não muda canal (ADR 0020).
- **Testes que chamam sem importar:** `server/event-channel-{cycle,group,routes,tool,wake}.e2e.test.ts`, `server/routes/{event-channels,event-channel-files}.test.ts`, `server/drivers/agents-event-channel-tool.test.ts`.

### F7 — Atualização na hora

- **O que muda:** `server/host/stream-authority.ts`, `src/state/*`, `server/index.ts`.
- **Testes vermelhos:** (1) cada escrita publica `org` com a versão crescente; (2) salto de versão faz o cliente reler `GET /api/org`; (3) mudança de pessoa, grupo, árvore ou perfil reabre os streams com a permissão nova.
- **Aceite:** duas janelas abertas: o que uma muda aparece na outra sem recarregar. **Não muda:** a autoridade continua lida a cada chamada. Sem ferramenta.
- **Testes que chamam sem importar:** `server/host/stream-authority.test.ts`, `server/identity/{event-socket,visibility-filters,server-mode}.e2e.test.ts`, `server/sse-fanout.test.ts`.

### F8 — Mapa e barra lateral

- **O que muda:** `src/components/{TeamMapPage,TeamCanvas*,Sidebar*}`, `src/locales/*`.
- **Testes vermelhos:** (1) a árvore mostra os grupos e só os bots visíveis; (2) navegação completa por teclado; (3) instalação sem grupo continua como hoje sem departamento.
- **Aceite:** 1440 e 390 px, dois temas. **Não muda:** no servidor, só o id do grupo do bot na cópia entregue à pessoa que lê os grupos (detalhe decidido em 2026-12-25). Sem ferramenta (só visualiza).

### F9 — Retirar os departamentos (separável)

A saída está decidida (Q705) e o sim foi **antecipado** (Q831), com duas condições: as fatias anteriores já na `main`, e um teste que prove, item por item, que o grupo faz o que o departamento fazia: contexto, padrões, memória de equipe, habilidades, pausa, computador, atribuição de uso, modelos de equipe, diretório no prompt, canal de entrada, sala padrão, chefe e sua sala, coordenação entre departamentos.

- **O que muda:** saem `server/department-*.ts`, `server/routes/sidebar-sections.ts`, `shared/{departments,department-*}.ts`, diálogos `Department*` e `InterDepartment*`, catálogos, o `section` do `propose_team_setup`.
- **Teste vermelho:** o teste item por item acima; um varredor que falha com `department`/`section` restante fora das exceções listadas com motivo.
- **Chefe de departamento (Q856, relida pela D4):** vira o coordenador do grupo, que herda as ferramentas de Chefe, os incidentes e o nível delegado no próprio grupo e nos de baixo ([ADR 0033](../../../architecture/decisions/0033-coordenador-herda-o-chefe-e-importacao-com-confirmacao.md)).
- **Depende:** 13-14 L10 (liga grupo→grupo com a sala dos responsáveis), sem a qual a coordenação entre departamentos não sai.
- **Aceite:** nenhuma tela nem ferramenta cita departamento, e a lista item por item passa. **Não muda:** nada do que os grupos já fazem.

#### Emenda de 2026-12-25: fatias da F9 (D1 a D9)

Retirada não perde funcionalidade: primeiro se fecham as lacunas, depois se retira. Toda lacuna com teste vermelho antes; o teste de um departamento só é apagado na fatia que apaga o código dele.

| Fatia | Entrega | Teste por item |
| --- | --- | --- |
| R0 (entregue) | varredor `scripts/testing/department-removal-ratchet.test.ts`, que só diminui | o próprio varredor; sala com bots de dois grupos |
| R1a (entregue) | a visão geral e o cartão de configuração falam do grupo | `org.e2e`, `bot-overview.test`, `setup-suggestions.test` |
| R1b | `@Grupo` na sala (D6) | roteamento e desenho da menção |
| R1c | o backup de time leva grupos (D9) | ida e volta, sem pessoas, só `org.manage` |
| R1d | filtros por grupo; arquivos por departamento viram pastas comuns (D8) | DOM por tela |
| R1e | importação de modelo (D2, D3) | os três perfis de quem importa; nada gravado sem confirmação |
| R1f | `team apply` da linha de comando cria e usa grupo | e2e da linha de comando |
| R1g | pastas pessoais na barra lateral (D1) | uma pessoa não vê nem muda as pastas de outra; acesso e alcance não mudam |
| R1h | coordenador herda o Chefe (D4), ainda convivendo com ele | um por poder, mais recusa fora do ramo e sem pessoa |
| R2 | retira pessoas e Lead por e-mail e o diálogo | `org-access.e2e`; rota antiga 404 |
| R3 | retira padrões, memória, habilidades, computador, pausa e uso por departamento | os da F6, mais “bot sem grupo não herda nada” |
| R4 | canal, modelos, biblioteca, publicação e backup param de falar departamento; `/api/teams/import` (API do dono do servidor) perde o departamento junto com os testes que semeiam por ela | R1c, R1e e os da F6c |
| R5 | retira a parede, o ajuste de coordenação, a sala entre departamentos e a sala de departamento; “também responsável por” sai (D5, **depois da 13-14 L8**) | os três valores do alcance só com grupos |
| R6 | o Chefe de departamento sai; o DmzBot pessoal fica intacto | R1h sem `section` |
| R7 | telas: barra, mapa, filtros, diálogos | DOM por item; 1440 e 390 px, dois temas |
| R8 | `section` do bot e da sala, rotas, fio, textos, prompts, catálogo e skill de docs | varredor só com exceções justificadas; goldens com bytes; `i18n:check` |

### F10 — Provas e documentos

- **O que muda:** `server/identity/org.e2e.test.ts`, charters, ADR 0014 e 0011, `DESIGN.md`, registro, ledger e relatório.
- **Prova:** os três exemplos e a jornada da spec, um teste por invariante de “Segurança e operação”, um turno sem pessoa recusado; fixture isolada; telas em Midnight e Daylight, 1440 e 390 px.
- **Depende:** todas. **Aceite:** o da spec. **Não muda:** código de produto.

## Efeitos e segurança

Migração do `identity.db` para a v5 (aditiva); nenhum dado antigo convertido; nenhum serviço, dependência ou provedor real; exclusão só a da F9, de código, com aprovação explícita. Sem subagentes sem autorização.

## Verificação e entrega

Testes focados por fatia, typecheck e lint; conferência na tela; diff revisado; PR por mudança; ledger, relatório e estado `entregue` antes do merge. A saída é o teste do usuário no ambiente funcional.
