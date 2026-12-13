# Plano de implementação — Estação Ipê e Ipê Motion

**2026-12-12-19 · Interface e desktop · Plano aprovado em 12/12/2026 · Em execução**

[Spec aprovada](../specs/2026-12-12-estacao-ipe.md) · [ADR 0007 aceita](../../../architecture/decisions/0007-ipe-motion.md) · [Grilling confirmado](../../../../.superpowers/sdd/2026-12-12-19-estacao-ipe/grilling.md) · [Fluxo de PR](../../../changes/pull-requests.md)

## Objetivo e arquitetura

Entregar 18 avatares em três famílias na galeria de bots do Electron, navegador e web móvel. A interface monta camadas WebP com Canvas 2D, consome atividade e pedidos do turno e conserva a prévia oficial como imagem independente. O servidor decide e grava a identidade. O protocolo compartilha apenas os IDs e tipos necessários. A arte institucional fica na mudança 23.

Usar Node 24+, pnpm 10.33.0, TypeScript, React, Vite, Electron, Canvas 2D, Vitest e Oxlint nas versões fixadas. A maior parte do esforço artístico está na reconstrução das articulações e na aprovação das famílias. Os riscos de engenharia concentram-se na leitura pela versão anterior, na ordem dos eventos, no descarte de imagens e na retirada de consumidores antigos. Validar essas hipóteses antes de produzir as 15 variações.

## Restrições e método de execução

- Usar o worktree da branch `dev/2026-12-12-19-estacao-ipe`, criado em `b2cdb35299`. Conferir a main atual e as reservas de ID antes da primeira publicação. O usuário aceitou a ADR 0007 em 2026-12-12 e autorizou a execução em seguida, conforme o [registro](../../../changes/decisions.md#execucao-ipe).
- Aplicar os [contratos do projeto](../../../../AGENTS.md) e [DESIGN.md](../../../../DESIGN.md). Usar TDD, depuração sistemática, verificação antes de concluir e Impeccable para a interface. Execução local pelo agente principal. Os subagentes da revisão documental usaram GPT-6.2 Sol em esforço médio.
- Em cada tarefa de comportamento, escrever a asserção indicada, executar o comando focado e conferir se falha pelo motivo esperado. Implementar o mínimo, repetir o comando, refatorar com a cobertura verde e registrar evidência no ledger. Na arte, testar a presença, validade e composição antes de incorporar cada lote. Aprovação humana e medições têm evidências próprias.
- Cada etapa concluída gera um commit por escopo com o formato `tipo(interface): resumo (2026-12-12-19)`, autoria de Isaque Gonsalves <isaquegonsalves00@gmail.com>, sem coautoria. Registrar arquivos, primeiro vermelho, resultado, commit, CI e próximo passo em `.superpowers/sdd/2026-12-12-19-estacao-ipe/ledger.md`. A cada tarefa, empurrar o lote de commits uma vez. Os marcos visuais são condições de avanço.

## Tarefas

### 1. Fixar contratos e iniciar a entrega

- [x] Após aprovação do plano e autorização de execução, passar a 19 a `em andamento` em `docs/changes/README.md`, abrir o ledger e apontar o desenho aprovado nos charters. Registrar o estado real de cada contexto à medida que a mudança entrar em vigor.
- [x] Em `shared/ipe-avatar.test.ts`, cobrir ID de até 40 caracteres, segmentos inválidos, repetição, ordem, valores históricos e valor desconhecido. Usar um catálogo sintético para provar a regra de escrita antes de importar as artes. Executar `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts`.
- [x] Criar `packages/phone-protocol/src/ipe-avatar.ts` e `shared/ipe-avatar.ts`. Definir `AvatarId`, validador de ID cadastrado e `resolveAvatarId(avatarId, mascotBody)`. Congelar a correspondência dos IDs anteriores em uma tabela independente do motor, cobrindo formas, festivais, objetos e aliases históricos. Distribuir os IDs reconhecidos entre os três originais de modo estável. Resolver ausente ou desconhecido como Luma Original apenas para exibição. Testar que a inclusão futura de um ID mantém as correspondências.
- [x] Juntar o primeiro commit e a publicação da branch à abertura do PR em rascunho com o [modelo do projeto](../../../../.github/pull_request_template.md). Ligar Auto-fix imediatamente e registrar o link e o resultado de `static`.

### 2. Construir e validar o catálogo

Até a entrada da primeira arte, executar geração e validação em diretório temporário com a fixture sintética. Ativar a conferência do catálogo real no build junto com a primeira coleção válida na etapa 5. A fixture fica fora do catálogo publicado.

- [x] Criar `scripts/ipe-catalog.test.ts` com fixtures mínimas válidas e inválidas. Executar `pnpm exec vitest run scripts/ipe-catalog.test.ts shared/ipe-avatar.test.ts`. Exigir falha para referência ausente, travessia de diretório, URL externa, peça repetida, pai cíclico, posição não finita, ação desconhecida, WebP ilegível, prévia ausente ou índice divergente.
- [x] Implementar em `scripts/ipe-catalog.ts` o leitor e gerador determinístico. Entrada em `src/assets/bot-avatars/estacao-ipe/collection.json`, `<familia>/character.json`, `<familia>/variants/<variacao>/variant.json`, imagens e ações locais. Usar esquema v1 e validar os caminhos reais dentro da coleção. Emitir `packages/phone-protocol/src/ipe-catalog.generated.ts` com IDs ordenados e metadados mínimos. Durante o protótipo usar só os registros completos disponíveis e a galeria antiga em produção. A troca na etapa 9 exige os 18.
- [x] Expor escrita deliberada por `node --experimental-strip-types scripts/ipe-catalog.ts --write` e conferência por `--check`.
- [x] Na etapa 5, verificar o índice em `vite.config.ts` e no fluxo de `scripts/bundle-server.mjs`. O build limpo deve reproduzir os mesmos IDs sem chamar um gerador de arte. Integrar os recursos com `src/lib/ipe-motion/catalog.ts` e o carregamento estático do Vite. Conferir a lista de arquivos no contexto Docker. Documentar o formato no guia da etapa 12.

### 3. Implementar composição e relógio

- [x] Criar em `src/lib/ipe-motion/` os testes `pose.test.ts`, `renderer.test.ts` e `textures.test.ts`. Exercitar pivôs, ordem de pintura, herança de transformações, limites angulares, visibilidade e decodificação concorrente. Executar `pnpm exec vitest run src/lib/ipe-motion src/components/mascot-clock.test.ts`.
- [x] Definir `PoseInput` e `Pose` em `types.ts`. Implementar `poseAt(input: PoseInput): Pose` em `pose.ts` e `paintFrame(context, pose, textures)` em `renderer.ts`. Calcular juntas em coordenadas normalizadas, combinar rotações de pai e filho e variar a amplitude pela família. Renderizar olhos, boca e adereços como peças articuladas. Preservar a mesma pose para tempo, estado e semente iguais.
- [x] Em `textures.ts`, compartilhar promessas por recurso e contar usuários. Testar alternância de variante durante decodificação, erro seguido de remonte e liberação na última desmontagem. Reusar o agendamento de `src/components/mascot-clock.ts` com os limites da spec e relógio falso. Em `src/components/IpeAvatar.tsx` exibir a prévia exata da variante em carga ou falha. Cobrir parar fora da tela e retomar sem saltar ou reproduzir efeitos vencidos em `IpeAvatar.dom.test.ts`.

### 4. Preparar a página de desenvolvimento

- [x] Adaptar `mascot-preview.html`, `src/mascot-preview.tsx` e `src/mascot-preview.css`. Em `src/mascot-preview.dom.test.ts` verificar seleção, inspeção de peças e controle de tempo. Rodar `pnpm exec vitest run src/mascot-preview.dom.test.ts src/components/IpeAvatar.dom.test.ts`.
- [x] Mostrar a referência ao lado da composição. Permitir congelar a pose, ajustar velocidade, controlar expressão, atividade e apontador, alternar temas, larguras e carga. Disponibilizar métricas locais e cenário estático. Confirmar após `pnpm exec vite build` que `dist` exclui essa página e as matrizes de arte.

### 5. Produzir a Luma original

- [x] Usar a prancha Estação Ipê enviada e a Luma colorida aprovada como referências. Conferir que ambas estão disponíveis antes de gerar. Guardar referências e matrizes em `artwork/avatars/estacao-ipe/`. A silhueta monocromática da primeira amostra serve somente como registro do limite anterior.
- [x] Criar `src/lib/ipe-motion/composition.test.ts`. Exigir base, prévia independente e pose de repouso da Luma. Na página de desenvolvimento, capturar sobre fundo transparente a pose de referência em 512 px e comparar com a composição aprovada. Registrar diferenças de alfa e cor e inspecionar também a 32 px. Executar `pnpm exec vitest run src/lib/ipe-motion/composition.test.ts scripts/ipe-catalog.test.ts`.
- [x] Produzir por ImageGen e tratamento gráfico as matrizes transparentes em 1024 px e recursos WebP em 512 px, validando a resolução. Separar rosto, olhos, bico, boca, cabeça, corpo, asas, patas e detalhes das penas. Reconstruir regiões ocultas e ajustar pivôs. Em `src/assets/bot-avatars/estacao-ipe/luma/` gravar `character.json`, camadas, ações e `variants/original/variant.json` com prévia WebP. Gerar e conferir o índice. Conferir recortes nos extremos, material, iluminação, simetria e movimento da asa.

### 6. Obter aceite do protótipo

- [x] Apresentar ao usuário a página interativa local, imagens e vídeo da Luma em Marinho e Marfim. Demonstrar as dez expressões, piscadas, respiração, cabeça, olhar, asas, reação ao clique e toque, estados simulados, comemoração e redução de movimento. Conferir que a arte estática aprovada continua reconhecível.
- [x] Registrar no ledger as medições iniciais de pacote, memória e fluidez, os ajustes necessários e a resposta literal do usuário. Ajustes de composição repetem a verificação da etapa 5. **Aguardar aprovação da Luma animada antes de iniciar as demais artes.**

### 7. Produzir Joca e Lupi originais

- [x] Ampliar `composition.test.ts` e `pose.test.ts` para as duas bases. Rodar `pnpm exec vitest run src/lib/ipe-motion`. Cobrir dois saltos do Joca, orelhas e cauda do Lupi e retorno à pose neutra.
- [x] Repetir o processo da Luma em `joca/` e `lupi/`, com anatomias próprias. Atualizar o índice e comparar com a prancha.
- [x] Registrar o aceite visual de ambas as bases antes de acrescentar acessórios.

### 8. Fechar as 15 variações

- [x] Produzir e verificar Escuta, Mestra, Flor, Lua e Lente. [Evidências da Luma](../../../../.superpowers/sdd/2026-12-12-19-estacao-ipe/ledger.md).
- [x] Registrar o aceite da família Luma.
- [x] Produzir e verificar Obra, Correio, Chef, Broto e Festa. [Evidências do Joca](../../../../.superpowers/sdd/2026-12-12-19-estacao-ipe/ledger.md).
- [x] Registrar o aceite da família Joca.
- [x] Produzir e verificar Farol, Trilha, Piloto, Maré e Neve. [Evidências do Lupi](../../../../.superpowers/sdd/2026-12-12-19-estacao-ipe/ledger.md).
- [x] Registrar o aceite da família Lupi.

- [x] Por família, exigir no teste de composição a lista da Q54 na ordem oficial. Testar a conexão dos acessórios da Q18 à junta correta ao olhar, saltar e trabalhar. Rodar `pnpm exec vitest run scripts/ipe-catalog.test.ts src/lib/ipe-motion`.
- [x] Incluir em `variants/` as pastas `escuta`, `mestra`, `flor`, `lua`, `lente` de Luma, `obra`, `correio`, `chef`, `broto`, `festa` de Joca e `farol`, `trilha`, `piloto`, `mare`, `neve` de Lupi. Preservar a grafia “Maré” no nome visível. Reusar peças comuns e substituir detalhes da variante conforme a prancha.
- [x] Gerar o índice a cada lote e conferir as imagens em repouso e movimento com as evidências da Q61. Testar os 18 IDs únicos, 18 prévias independentes e a exibição de cada uma com uma camada indisponível.

### 9. Integrar dados e interfaces

#### 9.1. Criação, edição e persistência

- [x] Ampliar `server/bot-look.test.ts`, `server/store.test.ts`, `server/routes/bots-create.test.ts`, `server/routes/bot-patch.test.ts` e `server/request-auth.test.ts`. Rodar `pnpm exec vitest run server/bot-look.test.ts server/store.test.ts server/routes/bots-create.test.ts server/routes/bot-patch.test.ts server/request-auth.test.ts`. Provar escolha explícita, cor independente, lote, duas criações concorrentes, primeiro frame correto, 18 escolhas distintas e desempate da 19ª. Rejeitar ID inválido e escrita sem permissão antes de aplicar campos parciais.
- [x] Acrescentar `avatarId?: AvatarId` em `packages/phone-protocol/src/wire.ts`, `shared/new-bot-defaults.ts` e `src/state/store.tsx`. Em `server/bot-look.ts` implementar `pickAvatarId(bots): AvatarId`. Executar a escolha síncrona em `Store.createBot` e `Store.applyTeamSetup` de `server/store.ts` no ponto de inserção, incluindo os membros do lote já escolhidos. Restaurar uma identidade existente sem realocar. Manter a escolha de cor separada.
- [x] Atualizar `server/bot-profile.ts`, `server/routes/bots-create.ts`, `server/routes/bot-patch.ts`, `server/request-auth.ts` e `server/app-settings/registry-bots.ts`. Receber `settings.avatarId` na criação e `avatarId` no PATCH de perfil. O servidor mantém a última forma de foto em `lastImageCrop` opcional no registro quando a escolha troca para mascote. A projeção devolve a forma para restaurar o enquadramento ao retomar a foto. Testar foto quadrada → Ipê → recarga → foto com forma, zoom e foco idênticos. Atualizar a forma ao trocar ou remover uma foto.
- [ ] Anunciar `capabilities.ipeAvatars: 1` em `GET /api/health` de `server/routes/status.ts`. Consultar pelo cliente HTTP existente ao abrir edição, uma vez por conexão. O servidor anterior continua recebendo os fluxos suportados de imagem. Apresentar indisponibilidade da gravação de coleção quando faltar capacidade. Testar falha e reversão de edição otimista em `src/state/bot-patch-queue.test.ts` e `src/state/bot-creation.test.ts`.

#### 9.2. Padrões, cópias e versões

- [x] Em `server/config.test.ts` e `server/new-bot-defaults.test.ts` simular o leitor estrito anterior com a configuração gravada, mudança de modelo, omissão, limpeza explícita e `useDefaults: false`. Executar `pnpm exec vitest run server/config.test.ts server/new-bot-defaults.test.ts server/new-bot-defaults.e2e.test.ts server/data-format.test.ts server/registry-store.test.ts`.
- [x] Em `server/config.ts`, `server/new-bot-defaults.ts` e `server/routes/config.ts` aplicar a adaptação da ADR 0007. Gravar `newBotDefaultAvatarId` na raiz no mesmo ciclo de escrita do template e recompor o perfil da API. Conferir as regravações indiretas de modelo e navegador. Respeitar a política de `server/workspace-backup-policy.ts`.
- [x] Usar perfis sintéticos na sequência N → N-1 → N. Comparar ID de bot e avatar, imagem, padrões, dados de perfil e marcador de formato depois de edição alheia na versão anterior. Usar o leitor real da base anterior em cópia isolada, primeiro com dados gerados por N, depois reabertos por N. Em formato portátil exigir leitura pela versão anterior, admitindo que a reexportação antiga descarte o novo campo.
- [x] Cobrir ida e volta na versão nova em `pnpm exec vitest run server/team-backup.test.ts server/team-manifest.test.ts shared/package-format.test.ts server/package-import.test.ts server/bot-link/link.test.ts server/workspace-backup-policy.test.ts`. Transportar `avatarId` com a aparência em `shared/team-backup.ts`, `server/team-backup.ts`, `server/team-manifest.ts`, `shared/package-format.ts`, `server/package-export.ts`, `server/package-import.ts`, `server/package-parts.ts`, `server/presets.ts`, `server/share.ts`, `server/share-allow-list.ts` e `server/team-library.ts`. Provar o tipo de anexo permitido em cada fluxo, incluindo GIF no workspace. As cópias de equipe seguem o escopo atual de anexos.
- [x] Conferir bots remotos em `server/bot-link/protocol.ts`, `server/bot-link/link.ts`, `server/bot-link/link-peers.ts`, `server/routes/bot-link.ts`, `server/host/bot-link-host.ts` e `server/host/bot-link-rooms.ts`. Testar perfil sem novo campo, ID desconhecido preservado e frame recebido por SSE ou WebSocket. Repetir os testes focados de protocolo e permissão.

#### 9.3. Estados do turno e preferências

- [x] Em `src/state/ipe-activity.test.ts`, cobrir prioridade, duas threads simultâneas, parada seguida de `ok`, falha, pedido pendente, replay, duplicata, evento tardio, remonte no meio da festa e troca de espaço. Rodar `pnpm exec vitest run src/state/ipe-activity.test.ts src/state/turn-status.test.ts src/state/stop-turn-store.test.ts src/state/frame-batching.test.ts src/state/first-snapshot.test.ts`.
- [x] Separar em `src/state/ipe-activity.ts` a projeção de atividade da animação. Integrar `src/state/turn-status.ts`, `src/state/store.tsx` e `src/lib/mascot.ts`. Substituir as comemorações inferidas por `busy` e a seleção de expressão por função. Consumir turnos atuais e confirmar sucesso ao vivo, uma vez por chave da ADR, por 1,8 s. Descartar efeitos vencidos e limpar assinaturas por espaço.
- [x] A projeção de `runtime` em `server/index.ts` antecede a limpeza de `personStops` e o cálculo atual de replay. Em `server/host/turn-completion.ts` extrair a classificação pura para reutilizar os indicadores existentes antes do envio. Expor no terminal público atual um sinal opcional `completionSucceeded` em `packages/phone-protocol/src/runtime-events.ts`. Incluir somente sucesso confirmado do turno atual, sem dados privados. Preservar a ordem dos consumidores e ler os sinais uma vez. A ausência de comprovação suprime a comemoração. Rodar `pnpm exec vitest run server/host/turn-completion.test.ts src/state/ipe-activity.test.ts` com cancelamento de outro dispositivo e replay de passos salvos.
- [x] Criar `src/lib/ipe-motion/preference.ts` e integrar em `src/components/settings/pages/AppPages.tsx`. Testar preferência local, mudança ao vivo do sistema, assinatura limpa e modo estático sem relógio em `pnpm exec vitest run src/lib/ipe-motion src/components/IpeAvatar.dom.test.ts`.

#### 9.4. Galeria e superfícies do bot

- [ ] Em `src/components/IpeGallery.dom.test.ts`, provar seleção por teclado e toque, foco, rótulos, troca de família sem gravar, seleção de variante, edição revertida em falha e controles traduzidos. Executar `pnpm exec vitest run src/components/IpeGallery.dom.test.ts src/components/BotIdentityAvatars.test.ts src/components/BotProfileAvatarCard.test.ts src/components/AvatarImageGenerator.dom.test.ts src/lib/bot-creation-draft.test.ts`.
- [ ] Compartilhar `src/components/IpeGallery.tsx` entre `src/components/bot-panel/AvatarEditorCard.tsx`, `src/components/BotProfileAvatarCard.tsx` e `src/components/DmzBotCustomize.tsx`. Integrar `src/components/avatar-editing.tsx`, `src/components/NewBotDialog.tsx`, `src/components/bot-settings/IdentitySection.tsx` e `src/lib/bot-creation-draft.ts`. Gravar a escolha e o modo de recorte juntos. Preservar upload, gerador e restauração de imagem. Exibir somente família e variante, sem função sugerida ou seletor de expressão.
- [ ] Em `src/components/Avatar.tsx` usar o novo renderer no caminho dos bots. Definir a superfície nos consumidores `Sidebar.tsx`, `SidebarBotActivity.tsx`, `SidebarTiles.tsx`, `PinnedCircleThreads.tsx`, `ChatView.tsx`, `RoomHeader.tsx`, `bot-panel/PanelHero.tsx`, `TeamCanvas.tsx`, `ComputerNode.tsx`, `ReadyBotGallery.tsx` e `room-feed/RoomFeedRow.tsx` em `src/components/`. Inspecionar os demais usos de `BotAvatar` e `MascotAvatar` para distinguir avatares de bot e usos institucionais. Validar `pnpm exec vitest run src/components/Avatar.test.ts src/components/ChatView.live-status.test.ts src/components/Sidebar.pinned-circle-threads.test.ts src/components/TeamMapPage.edges.test.ts shared/avatar-tooltip.test.ts`.
- [ ] Atualizar `src/locales/en.json`, traduções correspondentes e `src/locales/source-hashes.json` pelo procedimento de `docs/localization.md`. Conferir `pnpm i18n:check` e revisar o fluxo completo em ambas as larguras e temas antes da retirada do legado.

### 10. Retirar o catálogo e o motor anteriores

- [ ] Com a validação visual concluída, inventariar com `rg -n 'open-bot-avatar|object-bodies|carved-bodies|mascot-bodies|CursorAvatar|CarvedAvatar|ObjectAvatar|MascotMaterialPicker|gen:bodies'` no código, testes, scripts, manifesto e distribuição. Classificar usos compartilhados, históricos, institucionais e exclusivos. Apresentar a relação nominal das exclusões para aprovação antes de apagar arquivos. Dados, volumes e anexos ficam fora da remoção.
- [ ] Testar que a galeria oferece só os 18 IDs e que a leitura histórica depende apenas do mapa de compatibilidade. Rodar `pnpm exec vitest run shared/ipe-avatar.test.ts shared/bot-body.test.ts src/components/Avatar.test.ts scripts/sync-phone-protocol.test.mjs`. Transferir cobertura válida antes de retirar testes de motores obsoletos.
- [ ] Entre os candidatos estão `packages/phone-protocol/src/open-bot-avatar/`, `object-bodies.ts`, `carved-bodies.ts`, `mascot-bodies.ts` do mesmo pacote e reexportações em `shared/`, `src/components/ObjectAvatar.tsx`, `CarvedAvatar.tsx`, `CursorAvatar.tsx`, seletores antigos, `scripts/gen-mascot-bodies.ts`, `scripts/mascot-bodies/` e `gen:bodies` em `package.json`. Manter ou extrair previamente funções compartilhadas de cor, relógio, tipos de leitura e apresentação institucional. Conferir imports, artefatos, documentação, `README.md` e licenças. Preservar o NOTICE histórico e atribuições de código ou arte que continuarem distribuídos.
- [ ] Atualizar `scripts/sync-phone-protocol.mjs` e `scripts/sync-phone-protocol.test.mjs` para verificar o índice novo, a cópia sem DOM e a origem por SHA. O teste de sincronização lê o commit. Provar o vermelho com a expectativa nova sobre a base e verificar de novo após o commit de substituição. Conferir `node --experimental-strip-types scripts/build-app-host.ts --check`. Se o hash precisar acompanhar os contratos, regenerar `shared/app-frame/app-host.html` pelo gerador do projeto e conferir `pnpm exec vitest run shared/app-frame/host-page.test.ts scripts/sync-phone-protocol.test.mjs companion/test/phone-protocol.test.ts src/state/phone-protocol-types.test.ts`.

### 11. Medir e verificar as plataformas

- [ ] Cobrir ausência de recursos de desenvolvimento no pacote e disponibilidade das 18 prévias em `scripts/testing/ipe-assets.test.ts`. Executar `pnpm exec vite build`, `pnpm build:server`, `pnpm build:companion` e `pnpm exec vitest run scripts/testing/ipe-assets.test.ts server/static-files.test.ts`. Usar diretório de build de teste ou fixture isolada para o teste de artefatos, inclusive no CI limpo. Validar sem internet, com host local acessível. Usar somente recursos empacotados. Conferir que o build direto não requer o diretório de matrizes.
- [ ] Seguir a [fixture isolada](../../../verification/README.md) com `node --experimental-strip-types scripts/control-dmz.ts launch`. Usar a URL temporária impressa em `pnpm control:dmz doctor --url <URL>` e nas verificações. Testar nas duas skins a 390 e 1440 px em navegador e Electron, incluindo teclado, toque, redução do sistema, foto, GIF, troca de avatar, reconexão, seleção concorrente e geração por driver falso. Verificar suspender e retomar com a janela minimizada. Registrar o ambiente usado para a web móvel.
- [ ] Usar a página de desenvolvimento com 1, 10, 18, 50 e 100 avatares. Para cada carga, medir cena estática, repouso, atividade e interação pelo mesmo intervalo de 30 s após carregar. Registrar FPS por superfície, tempo de quadro mediano e p95, CPU, memória antes/depois de desmontar, latência de interação e tamanho de artefatos. Repetir três montagens e confirmar liberação das referências e ausência de relógio ativo sem consumidores. Corrigir ciclos supérfluos com teste de regressão e comparar resultados com as metas da spec.
- [ ] Repetir a validação das 18 poses estáticas e a simulação de camada corrompida. Conferir nas evidências a prévia da própria variante, o descarte da requisição velha e a ausência de duplicação de festas. Levar ao usuário qualquer meta inviável com as medidas antes de alterar o comportamento aprovado.

### 12. Documentar e entregar

- [ ] Criar `docs/contexts/interface-e-desktop/guia-avatares.md` com matrizes, recortes, pivôs, camadas, manifestos, vocabulário das ações, exemplo da Luma, prompt de arte e validação. Atualizar `docs/avatar-storage.md` e os `context.md` de `interface-e-desktop`, `servidor-e-conversas`, `integracoes-e-servicos` e `distribuicao-e-operacao` em `docs/contexts/` conforme o comportamento efetivo. Verificar links e instruções do guia com uma fixture.
- [ ] Rodar `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check`, testes focados das etapas e `git diff --check`. Revisar o diff completo contra a main. Aplicar `full-ci` ao rascunho, conferir o resultado de `static` e executar no Windows os testes focados, inclusive e2e pertinentes e `pnpm test:packaged-server` quando solicitado. Incluir `pnpm test:electron` se houver alterações em `electron/`. Registrar comando, SHA e resultado no PR. A suíte integral local exige pedido específico.
- [ ] Apresentar as 18 artes, demonstração interativa, imagens, vídeos e resultados. **Aguardar a autorização final do usuário para marcar o PR pronto.** Atualizar a branch com a main vigente por merge e repetir os gates impactados. Validar o estado de Auto-fix. Gravar o ledger, `.superpowers/sdd/2026-12-12-19-estacao-ipe/report.md` e a linha da 19 como `entregue` com o link do PR na branch antes de marcar pronto uma única vez.
- [ ] Acompanhar o CI. O agente só faz o merge conforme a [ADR 0006](../../../architecture/decisions/0006-merge-pelo-agente.md) se o PR estiver pronto, a branch contiver a main atual, a última execução de cada workflow do último commit tiver passado, não houver comentários de revisão abertos e a documentação de entrega estiver commitada. Classificar falhas anteriores com evidência. Corrigir regressões com teste e reunir as correções em um push. Após o merge, entregar ao usuário o roteiro funcional de escolha, edição, recarga, atividade, redução de movimento e retorno à foto. O estado `verificada` depende do teste do usuário no ambiente funcional e a publicação dessa linha segue a regra de limpeza do projeto.

## Efeitos e limites da aprovação

A aprovação do plano prevê os commits da 19, publicação da branch, PR em rascunho, Auto-fix e CI do projeto com os marcos acima. A criação artística usa a prancha fornecida e ImageGen conforme Q45. O teste dos provedores do produto usa fakes. O plano usa as versões do lockfile, processamento gráfico local e fixtures temporárias. Abrange mudanças aditivas no perfil, configuração e protocolo, sem migração de banco ou exclusão de dados. A implementação pode alterar o tamanho do pacote e o custo do CI. Uma dependência nova, mudanças de fronteira, arquivos a apagar, uso de outro serviço externo ou desvio relevante exigem decisão explícita.
