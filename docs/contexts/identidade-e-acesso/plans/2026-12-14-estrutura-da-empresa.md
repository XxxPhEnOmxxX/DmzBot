# Plano — Grupos de pessoas e de bots (2026-12-13-11)

> **Para o usuário ler e aprovar** junto com a spec. Revisto em 2026-12-24; substitui o plano de 14/12, que não se executava. Depende das respostas marcadas **PENDENTE Q<n>** na [spec](../specs/2026-12-14-estrutura-da-empresa.md).

**Objetivo:** grupos em árvore que dão acesso aos bots, responsável com poder só no próprio ramo, alcance entre bots, e tudo configurável pela tela e pelo agente.

**Arquitetura:** [ADR 0014](../../../architecture/decisions/0014-modelo-da-organizacao.md) e [spec](../specs/2026-12-14-estrutura-da-empresa.md). **Stack:** a do projeto, sem dependência nova.

## Restrições globais

- TDD: o teste falha antes. Por fatia: testes dos arquivos tocados e dos que os importam, `pnpm typecheck` e `pnpm lint` (fluxo provisório). Gate completo só com o sim do usuário.
- `server/index.ts` não cresce (12.836 linhas): só ligação; regra nova em módulo próprio.
- Código usa `unit`; a tela usa “Grupos”.
- Provas em servidor isolado, motor falso, dados sintéticos.
- Cada commit: `tipo(contexto): resumo (2026-12-13-11)`, sem coautoria.

## Tarefas

Marcas: **IDX** `server/index.ts`; **RP** `server/identity/route-permissions.ts`; **LOC** `src/locales/*`; **AG** catálogo e chamada de ferramentas (`server/drivers/agents-*`, goldens). “Sem pessoa” = rotina, webhook ou canal, sem ninguém na conversa.

| Fatia | Depende | Marcas |
| --- | --- | --- |
| F1 núcleo | aprovação | LOC |
| F2 grupos e pessoas | F1 | IDX RP LOC AG |
| F3 poder do responsável | F1 | IDX RP |
| F4 bot no grupo e acesso | F2, F3 | IDX RP LOC AG |
| F5 alcance, sala, coordenador | F4 e 13-14 L2 | IDX LOC AG |
| F6a contexto, padrões, diretório | F4 | IDX LOC AG |
| F6b o que seguia o departamento | F4 | IDX |
| F6c canal de entrada | F4 | IDX LOC AG |
| F7 atualização na hora | F2, F4 | IDX |
| F8 mapa e barra lateral | F2 (contrato) | LOC |
| F9 retirar departamentos (separável) | F5 a F8, 13-14 L10 e sim do usuário | IDX RP LOC AG |
| F10 provas e documentos | todas | — |

**Em paralelo:** F1 sozinha → F2 e F3 (entregam IDX e RP uma por vez, F2 primeiro) → F4 sozinha → F6a, F6b, F6c, F7 e F8, enquanto a 13-14 faz L1 e L2 → F5 (juntar IDX, LOC e AG uma por vez) → F9 → F10. A 13-14 depende da F1, da F2 e da F4 (para usar o grupo como ponta), não da F5; só a L10 (grupo→grupo e sala dos responsáveis) depende da F5. A F5 espera a porta única de alcance da 13-14 (L2). F3, F4 e F6c tocam pontos que a 2026-12-14-28 e a 2026-12-13-13 também tocam: combinar a ordem antes.

### F1 — Núcleo de identidade

- **Arquivos:** `server/identity/{db,db.test,org,org.test,manages,manages.test,profiles}.ts`, `shared/identity/{permissions,audit-events}.ts`, `src/locales/*` (nome da permissão).
- **Não cria:** tabela de ligação (é da 13-14).
- **Produz:** tabelas na próxima versão do esquema do `identity.db` (hoje v3; quem entrar primeiro, a F1 ou a 13-14 L1, fica com a v4), `org.manage`, `managesBot`, `managesUnit`, leitura com retrato em memória.
- **Teste vermelho:** o banco da versão anterior, com dados, sobe e o admin mantém o escopo; ciclo, profundidade, limites e versão; responsável de cima, de grupo irmão e de grupo arquivado.
- **Tela:** nenhuma. **Ferramenta:** nenhuma. **Sem pessoa:** não se aplica (nada é exposto).

### F2 — Grupos, pessoas e responsável

- **Arquivos:** `shared/org.ts`, `server/routes/org.ts` e teste, `server/identity/route-permissions.ts`, `server/index.ts`, `server/chief-level.ts`, `server/routes/internal-chief-team.ts`, `server/team-setup-requests.ts`, `server/drivers/{agents-catalog,agents-call}.ts` e goldens, `src/components/settings/Groups*`, `src/locales/*`.
- **Teste vermelho:** responsável põe membro no ramo e é recusado fora dele; grupo só de bots exige responsável (**PENDENTE Q769**); único responsável desativado passa a `org.manage` (**PENDENTE Q772**); pela ferramenta, a operação que a pessoa não pode é recusada; turno sem pessoa é recusado e registrado; golden com o teto de bytes.
- **Tela:** página “Grupos” (criar, renomear, mover, arquivar, rótulo, nível padrão, responsáveis) e membros no painel.
- **Ferramenta:** `propose_team_setup` ganha operações de grupo e de pessoa; `list_team_setup` devolve grupos e pessoas do ramo de quem pediu. Descrições e esquema: **até mais 800 bytes** nas duas (hoje 2.690). Confirmação ao dar acesso (**PENDENTE Q773**).
- **Sem pessoa:** nunca abre cartão; recusa, registra e avisa o responsável. Quando a ADR 0021 existir, passa a consultar o mandato; pôr e tirar pessoas e bots é da classe “Dar acesso” (**PENDENTE Q771**).

### F3 — Poder do responsável

- **Arquivos:** `server/host/{bot-owner-gate,member-bots,person-cards,run-owner,team-owners,bot-delete-refusal,person-briefs}.ts`, `server/routes/{bot-access,bot-messages,setup-request,tasks,team-owners,channels}.ts`, `server/skill-burger/routes.ts`, `server/identity/route-permissions.ts`, `server/index.ts`, `scripts/testing/manages-bot-ratchet.test.ts`. Primeiro passo: refazer a lista dos pontos `may(…, "bots.manage")` (28 linhas na `main` em b62961a020; nem todas sobre um bot).
- **Teste vermelho:** o varredor falha com rota de bot que checa `bots.manage` direto; responsável edita bot do ramo, não o de fora, e não dá acesso individual nem troca dono (Q477).
- **Tela:** os botões aparecem só a quem pode (sem tela nova). **Ferramenta:** as recusas valem também pelo agente. **Sem pessoa:** a autoridade do turno usa a mesma função.

### F4 — Bot no grupo e acesso de membro

- **Arquivos:** `server/{store,bot-visibility,admin-activity}.ts`, `server/host/visibility-host.ts`, `server/routes/{bots-create,bot-patch}.ts`, `packages/phone-protocol/src/wire.ts`, `server/drivers/*` e goldens, painel do grupo, diálogo de bot novo, `server/index.ts`, `route-permissions.ts`.
- **Teste vermelho:** entrar e sair do grupo muda o acesso na hora, também com stream aberto; “vale para subgrupos” (**PENDENTE Q700**); bot em um grupo só (**PENDENTE Q701**).
- **Tela:** grupo no bot novo e no painel; aviso de que membros passam a ler os atendimentos.
- **Ferramenta:** mover bot, criar bot no grupo e marcar subgrupos, pela mesma dupla de ferramentas e `create_bot` (mesmo teto). Mover vale na hora com desfazer; marcar subgrupos pede confirmação (dá acesso).
- **Sem pessoa:** mover bot é da classe “Dar acesso” do mandato; sem ela, recusado, registrado e avisado.

### F5 — Alcance, sala do grupo e coordenador

Depois da 13-14 L1 e L2: a regra de grupo entra como fonte na porta única de alcance que a L2 entrega. Nenhuma tabela, tela, ferramenta ou sala de ligação aqui.


- **Arquivos:** `server/{peer-roster,default-groups,department-wall,chief-level,chief-of-staff}.ts`, `server/host/{chief-rooms,personal-reach}.ts`, `server/app-settings/*`, `shared/{bot-owner,department-reach}.ts`, `server/drivers/*`, tela de Grupos, `server/index.ts`, `src/locales/*`.
- **Teste vermelho:** os três valores do ajuste (**PENDENTE Q699**); a regra “vê os dois bots” continua em todos; mesmo grupo e coordenadores respondem pela porta única.
- **Tela:** coordenador no painel; ajuste de alcance nas Configurações. **Ferramenta:** coordenador em `propose_team_setup`; ajuste em `app_settings`.
- **Sem pessoa:** bots se falam pelas mesmas regras; mudar o ajuste exige administrador presente.

### F6a — Contexto, padrões e diretório

- **Arquivos:** `server/{section-context,department-defaults,system-prompt}.ts`, `server/routes/team-context.ts`, painel do grupo, `server/drivers/*`, `server/index.ts`, `src/locales/*`.
- **Teste vermelho:** herança e corte em 24 KB; padrão não copia `mcpServers` nem `toolScope` (Q276); perfil como padrão (**PENDENTE Q704**); diretório resume os outros grupos sem mudar a chave do processo (como a 2026-12-21-11); o agente só grava contexto com confirmação da pessoa ou com mandato (**PENDENTE Q788**).
- **Tela:** contexto e padrões no painel, com medidor do herdado. **Ferramenta:** padrões e contexto, pela mesma dupla de ferramentas; o contexto como proposta que a pessoa confirma (**PENDENTE Q788**). **Sem pessoa:** contexto só com a classe “Gravar e alterar” do mandato; sem ela, recusa, registro e aviso.

### F6b — O que seguia o departamento

- **Arquivos:** `server/{team-memory-requests,department-skills,skill-library,team-computers,usage-attribution}.ts`, `server/host/bot-holds.ts`, `server/routes/{computers,bot-skills}.ts`, `server/index.ts`. Confirmar a lista no primeiro passo.
- **Teste vermelho:** cada um passa a usar o id do grupo com o mesmo comportamento.
- **Tela e ferramenta:** as de hoje, apontando para grupo. **Sem pessoa:** como hoje.

### F6c — Canal de entrada

- **Arquivos:** `server/event-channels/{groups,channels}.ts`, `server/host/event-channel-{host,view}.ts`, `server/routes/{channels,event-channel-tool}.ts`, `shared/event-channel*.ts`, `server/index.ts`, `src/locales/*`.
- **Teste vermelho:** vaga de grupo lê os bots na hora; canal de grupo liga (hoje é recusado) e é visto pelo responsável.
- **Tela:** escolher grupo como vaga e como dono. **Ferramenta:** o mesmo pela ferramenta do canal. **Sem pessoa:** um canal não muda canal (regra da ADR 0020); o grupo lê a lista na hora.

### F7 — Atualização na hora

- **Arquivos:** `server/host/stream-authority.ts`, `src/state/*`, `server/index.ts`.
- **Teste vermelho:** evento com versão; salto faz reler; mudança de pessoa ou perfil reabre o stream.
- **Tela:** atualiza sozinha. **Ferramenta:** nenhuma. **Sem pessoa:** a autoridade é lida a cada chamada.

### F8 — Mapa e barra lateral

- **Arquivos:** `src/components/{TeamMapPage,TeamCanvas*,Sidebar*}`, `src/locales/*`.
- **Teste vermelho:** árvore de grupos, só bots visíveis, teclado.
- **Tela:** mapa e barra lateral. **Ferramenta:** nenhuma (só visualiza). **Sem pessoa:** não se aplica.

### F9 — Retirar os departamentos (separável; só com o sim do usuário, **PENDENTE Q705**)

- **Arquivos:** `server/department-*.ts`, `server/routes/sidebar-sections.ts`, `shared/{departments,department-*}.ts`, diálogos `Department*` e `InterDepartment*`, `src/locales/*`, `server/drivers/*`, `server/index.ts`, `route-permissions.ts`.
- **Tela e ferramenta:** saem as de departamento (inclusive o `section` do `propose_team_setup`). **Sem pessoa:** nada muda.
- **Condição:** a coordenação entre departamentos (`server/routes/sidebar-sections.ts`, `InterDepartmentDialog`, `crossDepartment` em `server/index.ts`) só sai depois da 13-14 L10 (que por sua vez depende da F5), quando a ligação grupo→grupo puder ser criada pela tela e pelo agente, com a sala dos responsáveis.
- **Se o usuário disser não:** F1 a F8 seguem valendo, e o código de departamento fica, mas sem dar acesso, alcance nem contexto (F5 e F6 já trocaram a chave). Se a intenção for que os departamentos continuem **funcionando** lado a lado, F5 e F6 precisam ser replanejadas antes.

### F10 — Provas e documentos

- **Arquivos:** `server/identity/org.e2e.test.ts`, charters, ADR 0014 (aceita) e 0011, `DESIGN.md`, registro, ledger e relatório.
- **Prova:** os três exemplos da spec, o invariante de privacidade, um turno sem pessoa recusado; fixture isolada; telas em Midnight e Daylight, 1440 e 390 px.

## Efeitos e segurança

Migração do `identity.db` para a próxima versão (aditiva); nenhum dado antigo convertido; nenhum serviço, dependência ou provedor real; exclusão só a da F9, de código, com aprovação explícita. Sem subagentes sem autorização.

## Verificação e entrega

Testes focados por fatia, typecheck e lint; conferência na tela; diff revisado; PR por mudança; ledger, relatório e estado `entregue` antes do merge. A saída é o teste do usuário no ambiente funcional.
