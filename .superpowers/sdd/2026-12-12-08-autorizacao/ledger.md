# Ledger — 2026-12-12-08 Autorização

[Spec](../../../docs/contexts/identidade-e-acesso/specs/2026-12-13-autorizacao.md) · [Plano](../../../docs/contexts/identidade-e-acesso/plans/2026-12-13-autorizacao.md) · [Grilling](grilling.md)

Branch: `dev/2026-12-12-08-autorizacao` · PR: [#29](https://github.com/XxxPhEnOmxxX/DmzBot/pull/29) · CI: [execução 49160637362](https://github.com/XxxPhEnOmxxX/DmzBot/actions/runs/49160637362) verde em `605c614910` (a execução do último commit fica nas checagens do PR)

| Tarefa | Commit | Teste que falhou primeiro / observações |
| --- | --- | --- |
| 0 | merge `origin/main` (conflito só no registro, resolvido mantendo as linhas 02, 03, 04, 05, 06, 07; 04, 05 e 06 seguem livres) | — |
| 1 | catálogo de permissões | `permissions.test.ts` escrito antes; a implementação foi escrita antes de rodá-lo, então o vermelho não foi observado (só as chaves de idioma faltavam). Registrado como desvio de processo. Também: `nav.js` do mockup tinha `no-unused-vars` que quebrava `pnpm lint`; passou a `globalThis.nav`. |

## Decisões

- Correção do lint em `docs/.../mockups/.../nav.js` (anterior à tarefa 1, vinda dos commits de spec da 08): o `pnpm lint` falhava na branch.

| 2 | perfis no identity.db e delegação | Testes de `profiles`, `delegation` e a migração escritos antes dos módulos; a falha inicial foi a de módulo ausente. Desvios do plano: `SCHEMA_V1` é exportado de `db.ts` e a fixture `identityDbV1()` o usa, em vez de copiar o SQL; perfis de fábrica mantêm o nome vazio (editar só vale em perfil da empresa); até a tarefa 3, `createPerson`/`changePerson`/`setPendingOwner` gravam `profile_id = role` como ponte. |
| 3 | pessoas, convites, links e código pelo perfil | `Person` perde `role` e ganha `profileId`; ponte HTTP temporária `legacyRole` até a tarefa 5. Os testes antigos foram migrados e os novos (`authorization.test.ts`) cobrem concessão acima do ator, `above`/`self`/`owner` no desbloqueio, fim de sessões/links ao trocar o perfil (convite pendente sobrevive), convite e reset de quem perdeu `people.manage`, só `audit.view` sem link por e-mail e com código, dono trocado recupera o perfil da empresa, escopo `admin`. O teste de reset de quem perdeu a permissão ficou vermelho de verdade (link ainda valia) e levou a exigir `people.manage` do autor no `recovery.ts`. Auditoria de troca de perfil passou a gravar `profile` em vez de `role`. Chaves de idioma: `lastAdmin` saiu, entraram `lastManager`, `grant`, `above`, `self`. |
| 4 | permissões nos tokens de script | Desvio de processo: a implementação foi escrita antes dos testes novos (o vermelho não foi observado); os testes cobrem o plano e passam. `Principal` em `sessions.ts` (com `effectivePermissions`), devolvido por `session`, `scriptToken` e `ticket`; token guarda `permissions` (palavras desconhecidas ignoradas) e a efetiva é a interseção com o perfil de agora. `CreateTokenRequest` é o tipo de entrada (`z.input`), para o serviço aceitar o padrão vazio. `create` recusa `grant`. |
| 5 | rotas de perfis, filtros e exportação da auditoria | Desvio de processo: o código foi escrito antes dos testes novos (vermelho não observado); os testes cobrem o plano. `AUDIT_EVENTS` por grupo e `appendAudit` só aceita evento da lista (`AuditLine.event` segue `string`, para ler linha de outra versão). Filtros `person` (ator ou alvo), `type` (grupo), `from`, `to`; exportação CSV por `POST` (até 10.000 linhas, `csvCell`, grava `audit.exported`). `identity-admin.ts` pergunta a permissão por área (`people.manage`, `profiles.manage`, `security.manage`, `audit.view`) sobre `authorityOf`; o portão por escopo `admin` segue valendo até a tarefa 7. `legacyRole` e `mfaForMembers` saíram; `PATCH /policy` recusa `mfaForMembers`. Interface: ajuste mínimo (perfil no lugar de papel nas Pessoas, Conta e Segurança; o interruptor "código para membros" saiu e suas duas chaves também); a galeria `identity-preview.tsx` foi atualizada só nos dados. Fora da tabela do plano: `DELETE` do perfil Owner responde 403 `fixed`. Os testes de perfis no e2e rodam antes do teste que desativa o Membro, porque a sessão dele já terminou depois. |
| 6 | tabela de rotas e catraca | `route-permissions.ts` (~270 linhas, `*` ao fim casa também o próprio caminho; a mais específica vence: literal, `:nome`, `*`, caminho exato), `route-gate.ts` (compilada na carga, em baldes pelos dois primeiros segmentos; `route_undeclared` dá 403 à pessoa e 401 ao visitante; `off` dá 404 a todos; `service` só passa a confiança `service`; `HEAD` vale `GET`; barra no fim, barra dupla e `.`/`..` não casam rota nenhuma). As linhas `base` saem de `CLIENT_ALLOW` e a catraca compara as duas, com os ids no formato que cada regex pede. Linhas fora da lista do plano e sem área clara ficaram em `server.manage`: `time-zone`, `window-prefs`, `web-panels`, `starter`, `helpers`, `calendar-calls`, `check-backs`, `browser-sites`, `browser-engine`, `page-files`, `owner-page-files`, `local-app-files`, `github/*` (menos `sign-in`), `vault/*`, `skill-burgers/*` (menos o que `CLIENT_ALLOW` já abria), `bursts`, `inbox`, `routine-runs`, `threads/*`, `groups/*` (menos criar), `team/*`, `tts/*`. `auth/cli-login`, `auth/extension-login` e `browser/extension-link` ficaram `off`, por serem pareamento do modo local (o plano não os nomeia). `cli-candidates` ficou em `bots.trust`, junto de `cli-test`. `/api/v1/*`, `/api/tags`, `/api/show`, `/api/version`, `/api/repo/status` e `/api/x/status` são de outros serviços e estão em `NOT_SERVER_ROUTES`. `clientApiPaths` agora descarta caminhos só de modelo, o sufixo grudado a um segmento e arquivos de galeria. Desvio de processo: a tabela foi escrita antes dos testes vermelhos; os testes cobrem o plano e a catraca deu a lista do que faltava. Nada usa o portão ainda (tarefa 7). |
| 7 | portão no pedido | Desvio de processo: implementação antes dos testes novos. `resolveRequestAuth` chama `judgeRoute` em modo servidor (o `requiredScope` fica só no local); `RequestAuth.principal`, `may()`, `refusal` no resultado (código `permission`/`route_undeclared` no corpo). A lista `serverModePairingRoute` saiu: `/pair/extension` virou linha `off`. `adminAuditPlan` ganhou `serverMode` (`routeIsAdministrative`). `workspaceBackupAccess` pergunta `server.manage`. Fixture: `cookieFor(permissions)` e `answer()` (corpo JSON). Testes: `authorization.e2e.test.ts` (uma permissão por vez; upgrade de WebSocket recusado antes do aperto), `admin-audit-plan.test.ts`, `may` e token em `request-auth*.test.ts`. Não varri `clientApiPaths()` como dono (rotas destrutivas); a catraca de rotas já garante linha para cada caminho. Os e2e de `request-auth`/`sign-in-code`/`cli-service-trust` pulam no Windows: rodam no gate do WSL. |
| 8 | checagens dentro das rotas | `trust-fields.ts` (`botFieldsNeedTrust`, `trustRefusal`, `mayRunCommands`, `permissionRefusal`), só em modo servidor (com `principal`); o modo local não muda. Pacotes e backups não carregam campos de confiança (o formato os descarta), então a recusa por pacote/time cobre só o `cwd` do `teams/import`. Executável de provedor (`PATCH instances/:id` com `cli`) e MCP por comando (criar, importar, trocar) pedem `bots.trust`. `notifications.ts`: o aviso de gasto segue `usage.manage` (não `server.manage` como na tabela), por coerência com a tarefa 10. `app-settings.ts` (janela do dono na área de trabalho) ficou como está. Catraca `admin-scope-ratchet.test.ts`: 72 checagens restantes, cada arquivo com motivo. Falhas locais no Windows (symlink EPERM em handoff-files, setup-import, conversation-folder-cleanup; host-lazy-claim lento) são do ambiente: classificar no WSL. |
| 9 | configurações por campo | `config-permissions.ts` (`CONFIG_PERMISSIONS` exaustivo pelo tipo, `postiz` em `connectors.manage` e `profile`/`language`/`onboarding` em `server.manage`, como o resto da spec manda); a checagem fica logo após `parseConfigPatchForPerson`, só com `principal`, e recusa o pedido inteiro. `configForAccess` aceita booleano (modo local e stream, até a tarefa 10) ou `can(permissão)`; a leitura parcial parte da visão de membro e devolve as seções de cada área (a área de cada chave de `status` é decidida por nome e pela presença de dica de chave, em `areaOfConfigKey`). O servidor de teste espera até 90 s (a máquina de desenvolvimento ficou lenta). |
| 10 | stream de eventos pela permissão e reabertura quando o perfil muda | Trilha do servidor (2026-12-13), retomando o não commitado da sessão anterior. O vermelho dos testes herdados não foi registrado; os testes novos ficaram vermelhos antes da correção (configuração de quem tem as quatro áreas chegava na forma de membro; módulo `stream-authority` ausente). Correções sobre o herdado: `admin` do stream voltou a ser o escopo (com `bots.manage` a pessoa recebia a forma de admin e contava como janela do dono), `bot` inteiro para `bots.manage` em `takesWholeFrame`; a configuração calculada por pessoa não cai mais na forma de membro; chamadas ao vivo em `providers.manage`. A `admin-scope-ratchet` já estava vermelha em f680600bbb (`server/index.ts`: 16 checagens contra 17): baixada para 16. |
| 15 | percurso completo e documentos | e2e do perfil Financeiro (convite, código, área acrescentada na mesma sessão): passa sem mudança de produto. Charters, ASVS V4, `identity.md`, `routes/README.md` e `decisions.md` (trilhas paralelas). O `identity-acceptance.ts` ainda convidava com `role` e falhava em 5 passos: passou a `profileId`, 16/16 PASS. `scripts/testing`: `comment-history` estourou os 40 s com a máquina cheia e passa sozinho. Registro `entregue` e `report.md` ficam com o fechamento; a interface nos charters segue a spec, feita em outras trilhas. |

## Trilha interface

Tarefa 11 concluída (commit `feat(interface): páginas e controles seguem a permissão (2026-12-12-08)`). Desvio de processo: o trabalho veio de uma sessão interrompida sem registro do vermelho; os testes escritos depois para as lacunas falharam antes do código.

Decisões:

- Onde o servidor pede uma permissão além da tabela da Tarefa 11, o controle pede as duas (`useCan(a, b)`): sites e proxy do navegador (`bots.trust` + `server.manage`), habilidades de colegas (`bots.manage` + `server.manage`), modelo de memória e serviço de voz (`providers.manage` + `bots.manage`).
- Recursos segue `server.manage`; a rede do escritório (página e busca) segue `connectors.manage`; o relatório de Armazenamento é lido com `server.manage`.
- "Sem acesso" só aparece quando falta a permissão (`deniedByPermission`); página que o lugar não tem abre a Visão geral sem o aviso.
- Sem `server.manage`, o bot novo sai com os padrões do servidor (não lê `/api/bot-defaults`) e o editor de padrões some; sem `bots.trust`, a cópia não leva computador nem VPS; sem `content.share`, o cartão de modelo não mostra ações.
- Montagem: `profiles` em `settings/pages/ProfilesSettingsPage.tsx` (Tarefa 12) e `audit` em `settings/pages/AuditSettingsPage.tsx` (Tarefa 13), que já desenha `IdentityAudit`. A Tarefa 13 também tira `IdentityAudit` da página Dados (`DataPages.tsx`).
- Sem mudança: `SignInAccessCard` (o componente não é montado; só os ajudantes são usados); checagens de admin fora da tabela ficam.

Pendências:

- Dispositivos: `ServerPairingCard`, `PairCodePanel` e `ShareComputer` ficaram como estavam. As rotas de pareamento estão `off` no modo servidor para todos, então filtrar por permissão não resolve; recomendação: esconder pareamento e compartilhamento nesse modo (decidir o que resta na página).
- Servidor: `browserEngine` (sites locais e proxy) pede só `server.manage`, sem `bots.trust`, que a tabela da interface associa a esses controles. Conferir se é intencional.

## Tarefa 13

Concluída (commit `feat(interface): página Auditoria e permissões no token (2026-12-12-08)`). Testes vermelhos escritos e rodados antes do código (15 falhas em 6 arquivos).

Decisões:

- Atividade do servidor: `ActivitySection` ganhou a propriedade opcional `label`, para se chamar "Atividade do servidor" na Auditoria. No modo servidor, sai de Dados, e o link antigo `activity` e a linha do índice levam à Auditoria; no modo local, nada muda.
- Período: o padrão é "Últimos 12 meses" e não envia filtro; "Intervalo" usa dias locais inteiros.
- Token: sem `tokens.create`, some só o formulário de criar; a lista e "Revogar" ficam. Cada token mostra suas permissões ou "só conversa".
- Minha conta usa a chave nova `identity.account.profile`; `identity.account.role` ficou como estava porque Pessoas ainda a usa.
- Detalhes dos eventos têm rótulo traduzido; chave desconhecida aparece como veio.

Pendências:

- Servidor: a auditoria só resolve `targetName` a partir das pessoas, então `profile.created` e `profile.changed` saem como "um perfil" (só `profile.deleted` traz o nome). Recomendação: `administration.audit()` e a exportação resolverem o nome também pelos perfis.
- Galeria (Tarefa 14): `identity-preview.tsx` dá `permissions: []` e não simula `audit/people` nem `admin-activity`; sem isso, o formulário de token some e a vista `audit` não mostra a Atividade.

### Tarefa 12: Perfis e Pessoas

Commit `feat(interface): páginas Perfis e Pessoas (2026-12-12-08)`.

Decididos pela sessão de orquestração:

- Navegador (sites e proxy): a tela mantém `bots.trust` + `server.manage`; o servidor não muda, porque rota sem área clara fica em `server.manage`, pela spec. Encerra a pendência "Servidor: `browserEngine`" acima.
- Dispositivos no modo servidor: nada muda; a escolha vai para o usuário.

Rulings:

- Ruling: perfil e pessoa abrem por um botão "Abrir" na linha do `DataList`, sem a linha inteira clicável nem as iniciais do mockup — o plano nomeia o `DataList`, que não tem essas peças — custo se errado: diferença visual do mockup.
- Ruling: o editor decide o que quem edita pode conceder pelas permissões do próprio perfil na lista (`GET /profiles`), não por `/me` — `/me` desconta permissões sem efeito (`effectivePermissions`) e o servidor delega pelo que o perfil guarda — custo se errado: um interruptor habilitado que o servidor recusa.
- Ruling: o rascunho vive em um armazém de módulo, limpo quando a janela de Configurações fecha; "Cancelar" e "Recarregar" descartam — spec: sair sem salvar mantém o rascunho, sem confirmação.
- Ruling: a exceção de código continua salvando na hora; só a troca de perfil espera "Salvar perfil" — a spec pede o botão para o perfil.
- `SettingRow` ganhou `titleId` para o interruptor apontar o nome e a ajuda.

Não verificado: aparência no navegador (fica para a Tarefa 14, com a galeria).

## Tarefa 14: galeria e conferência visual

- Galeria em `src/identity-preview.tsx` (só desenvolvimento, tudo simulado): `?view=people|person|profiles|profile|profile-new|audit` e `state=`, `many=1`, `long=1`.
- `DataList` ganhou peças opcionais (`leading`, `columns`, `onOpen`, `flush`); os outros usos não mudam.
- A auditoria prefere `details.name` ao nome atual do alvo.
- Corrigido na conferência: recusa, conflito e "Salvo." saíam no fim do editor, fora da tela (agora na barra fixa); erro de leitura em Pessoas sem "Tentar de novo"; "bloqueada" no diálogo da pessoa; "Desligar" em tom de perigo; busca estreita cortada.
- Diferenças que ficam: convite pendente mantém os botões na linha e não abre; rótulos de seção seguem as chaves existentes; seletores não ocupam a largura toda.
- Fora do escopo: em Marinho, tela estreita, a trilha do interruptor desligado (`bg-control`) tem a mesma cor do painel e some; vale para todo Ajustes (`SettingsPrimitives.tsx`).
- Capturas em `capturas/` (locais: o `.gitignore` de `sdd/` não versiona).

## Integração da Tarefa 11 e verificação antecipada

Integrados `bb9df1c736` (Tarefa 11) e a `origin/main` `702f2fac80` (2026-12-13-09). `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` verdes.

Focados no Windows (`server/identity`, `server/request-auth`, `scripts/testing`, `src/components/settings`): 1094 passaram, 171 pulados, 2 testes e 2 hooks falharam. Classificação:

- Instável: `authorization.e2e`, `key-readback.e2e` (hook estourou o tempo) e `server-mode.e2e` "exits for an unknown mode" (40 s): passam sozinhos.
- Instável: `SettingsModal.keys.dom` "lands on its row (Advanced: false)": falhou duas vezes, depois passou 3 de 3 sozinho, na branch e na base.
- Anterior: `server/themes/tool.test.ts` (EPERM ao criar symlink) e `server/themes.tool.e2e` (barra invertida escapada no caminho): as duas falham igual na `origin/main` no Windows e passam no Linux.
- Da 08: nenhuma.

WSL (`~/dmzbot-08`, script `~/gate-tools/gate-autorizacao.sh prepare|full|run`): `cli-service-trust`, `sign-in-code`, `sign-in-request`, `sign-in-resume-antigravity`, `admin-activity`, `identity/db` e os dois de temas: 8 arquivos, 39 testes, todos verdes.

Migração real, com dados sintéticos em pasta temporária: o `identity.db` criado pela build da 07 (schema 1; owner, admin, membro e um token de script) abre na nova como schema 2; as três sessões continuam valendo, cada pessoa ganha o perfil do seu papel, o token fica sem permissões e a cadeia de auditoria confere (7 linhas). A build da 07 recusa o arquivo depois (`written by a newer version`, saída 1) sem alterar pessoas nem perfis.

## Item novo: Dispositivos sem pareamento no modo servidor

Commit `feat(interface): Dispositivos sem pareamento no modo servidor (2026-12-12-08)`, com TDD (vermelho antes). Aprovação em `docs/changes/decisions.md`. `lint`, `typecheck`, `i18n:check`, `src/components/{devices,settings}`, `src/lib/{devices,use-devices}` e `scripts/testing` verdes (766 passaram, 155 pulados). Sem chave nova de idioma. Não conferido no app em execução.

Decisões:

- A lista de sessões segue `server.manage`, não o escopo admin.
- "Parear de novo" e "configurar de novo" saem das linhas, porque o segundo abre o mesmo painel de adicionar.
- Um grupo vazio some; o que acabou de perder o último dispositivo fica, para mostrar o aviso.

Pendências:

- Sem `server.manage` nem `connectors.manage`, a página mostra só a linha do próprio servidor. Recomendação: esconder Dispositivos para esse perfil no modo servidor.
- O menu "Conectar seu celular" deve continuar aparecendo para admins no modo servidor (`pairingCodes` vem verdadeiro e a entrada não olha o modo); hoje ele leva a Dispositivos sem abrir nada. Não conferido no app. Recomendação: escondê-lo no modo servidor.

## Retirada do CSV dos eventos de acesso (2026-12-13)

- Decisão do usuário em `docs/changes/decisions.md`. Saíram a rota, o evento `audit.exported`, o botão, `audit-export.ts` e `readAuditLines`.
- A tabela de rotas tinha `/api/identity/audit/*`; virou duas linhas `GET` (`/audit` e `/audit/people`), para a rota retirada cair em `route_undeclared` até para o owner.
- Os testes de filtro que moravam em `audit-export.test.ts` foram para `audit.test.ts`. O nome do perfil em `details` segue coberto em `profiles.test.ts`.

## Ajustes depois da integração (trilha do servidor)

- `4f5c992491`: no modo servidor, Dispositivos só existe para quem tem `server.manage`. `connectors.manage` sozinho não mostra nada ali (a rede do escritório depende de `ctx.team`, que o DmzBot nunca liga). Encerra a primeira pendência do item Dispositivos.
- `6b0e0efb19`: `profile.created` e `profile.changed` gravam `name` (e `previousName` na renomeação). Encerra a pendência de servidor da Tarefa 13.
- `6e0022226a`: `sent-keys.test.ts` exclui os ids de `PERMISSIONS`.
- `f8dad1686e`: `PluginsPanel.navigation.test.ts` falhava desde a 08 (localiza estados pela posição e passou a contar o da identidade); o teste finge a identidade local.
- `4092df9f09`: nenhum atalho de pareamento no modo servidor (menu do perfil, barra lateral, widget, sugestões, Visão geral, outros lugares). O menu nativo do Electron não tem pareamento de celular; os itens de conectar a outro servidor ficam. Encerra a segunda pendência do item Dispositivos.
- Um `vitest related` sobre esses arquivos ficou mais de 30 minutos sem terminar e foi encerrado; os testes diretos passaram (20 arquivos, 362 testes).

`SettingsModal.keys.dom.test.ts`, sozinho, 5 vezes por lugar (5 testes por execução):

| Lugar | branch (`4092df9f09`) | `origin/main` (`702f2fac80`) |
|---|---|---|
| Windows | 5 de 5 verdes | 5 de 5 verdes |
| WSL | 5 de 5 verdes | 5 de 5 verdes |

Classificação: instável, só sob carga (falhou antes em execução com outros arquivos e máquina ocupada; o primeiro caso usa o `vi.waitFor` padrão de 1 s). Não é da 08 e nada foi corrigido aqui.

## Gate inteiro no Actions (2026-12-13)

- Decisão do usuário em `docs/changes/decisions.md`: “o gate inteiro sempre tem que rodar no GitHub Actions.”. O passo do WSL saiu do plano.
- Os dois gates iniciados no WSL (sobre `ca35caeaa7` e `9ff2969983`) foram encerrados no meio e não valem como gate. Antes de parar, o segundo tinha passado lint, typecheck, `i18n:check`, `check:contrast`, build e `test:packaged-server`; `test:electron` teve 2702 de 2716, 1 falha ("Electron relaunch waits for deferred cleanup"), a conferir na execução do Actions.

## Fechamento (2026-12-13)

As trilhas (servidor, telas, auditoria e interface) estão juntas em `82f1631eb6`, que contém a `origin/main`. Rascunhos não commitados que ficaram nos worktrees `2026-12-12-08-autorizacao` e `-interface` são versões antigas do que está nos commits e não entram.

- `pnpm lint`, `pnpm typecheck` e `pnpm i18n:check` verdes.
- Focados no Windows (`src/identity`, `src/components/settings`, `pairing-shortcuts.server.dom`, `server/identity/{routes,server-mode,authorization}.e2e`, `scripts/testing/browser-identity.e2e`): 51 arquivos, 713 testes verdes, 2 pulados.
- `server/testing/identity-acceptance.ts`: todos os passos `PASS`.
- Revisão das linhas `base` e `service` da tabela: sem achados.
- Relatório em [report.md](report.md). Gate inteiro: no PR #29, com `full-ci`.
- CI 49157777367 em `8158fe7b82`: `preflight` vermelho, da 08. `scripts/ci-scope.test.ts` pedia `shared/identity/permissions.test.ts` (lê `pt-br.json`) nos testes de idioma e `server/identity/authorization.e2e.test.ts` (carrega arquivo do renderer) em `RENDERER_TESTS_ELSEWHERE`. Os dois entraram nas listas; `ci-scope.test.ts` verde (225).
- CI 49158317910 em `610c0a8906`, classificação:
  - Da 08: `check-work-restart`, `team-lifecycle`, `room-recovery` e `full-access-workflows` (e2e). Um `broadcast` de config no início do servidor chamava `configForAccess` antes da declaração de `CONFIG_AREAS` em `index.ts` (`ReferenceError ... before initialization`, que o log do servidor acusa). `CONFIG_AREAS` foi para `server/config-permissions.ts`. Reproduzido no Windows antes (3 falhas) e verde depois (7 arquivos, 11 testes).
  - Instável: `server/cloud-browser/cloud-browser.test.ts` ("expected the sandbox, got slow", prazo num runner ocupado): 74 de 74 sozinho no Windows; a 08 não toca `server/cloud-browser`.
  - Instável: `viewers.e2e` "a phone's v1 live view" no S4 ("no jpeg picture came"): o teste usa o módulo do navegador e o Chrome real, sem o servidor nem nada que a 08 mude; o S4 passou nas execuções recentes de outras branches.
- CI 49160637362 em `605c614910`: verde (18 jobs, 2 pulados).

## Revisão do diff no lugar do Codex (2026-12-13)

Decisão em `docs/changes/decisions.md`. Revisão de código em nível alto sobre o diff do PR #29: portão (`route-gate`, `request-auth`), delegação, perfis, convites, recuperação, `/api/config`, campos de bot, stream e o cliente.

- Corrigido: `PATCH /api/bots/:id` com `alwaysAllow` deixava quem tem `bots.manage` sem `bots.trust` liberar qualquer ferramenta sem pergunta (antes da 08 isso exigia o escopo admin). `trustRefusal` recebe o bot como está e recusa uma ferramenta nova na lista; tirar uma continua livre, e a rota do cartão de aprovação não muda. Teste em `trust-fields.test.ts`, vermelho antes.
- Pendência (menor): a leitura parcial de `/api/config` decide a área de cada seção pelo nome e pela dica `last4`; `savedKeys` e `xResearch` caem em `providers.manage` e mostram dicas de chaves de conectores. Recomendação: um mapa tipado por seção, como `CONFIG_PERMISSIONS`, na 2026-12-13-04.
- Pendência (menor): `permissionsChangedAt` é um só para o servidor; mudar um perfil tira a retomada do stream de todos, não só das pessoas dele.
- Pendência (menor): `services.may` (rotas de identidade) lê o perfil guardado, sem `effectivePermissions`; hoje só pergunta permissões administrativas, então concorda com o portão.
