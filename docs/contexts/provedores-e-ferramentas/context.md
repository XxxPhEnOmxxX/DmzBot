# Provedores e ferramentas

## Metadados

| Campo | Valor |
| --- | --- |
| Slug | `provedores-e-ferramentas` |
| Estado | complete |
| Revisão | 2026-12-28 |
| Índices | [Roadmap](../../../ROADMAP.md) · [Contextos](../README.md) |

## Propósito e fronteira

Fala com os motores de IA e dá ferramentas aos agentes. Instancia e supervisiona os drivers de provedor (CLIs do Claude e do Codex, engines ACP, Grok, provedores por API), mantém o registro de instâncias e os homes isolados dos engines, e normaliza tudo em eventos de runtime canônicos, que o barramento leva ao servidor. Expõe ferramentas por MCP: o catálogo de ferramentas de agentes, browser, computer-use, dados, mídia e skills, com portão de permissão e OAuth de MCP. Também hospeda os modelos auxiliares que o servidor chama para decidir e extrair.

**Um modo só (em curso).** Pela [ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), os drivers, as ferramentas e o broker servem só ao modo servidor. Saem pela mudança [2026-12-14-26](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md), no passo 4a: a ferramenta `local-computer` e a injeção dela nos drivers, o computer-use do desktop (CUA), a voz e o ditado locais, o empréstimo de computador e o MCP emprestado. Ficam `server/computer-*` (tela virtual, observação e controle), os computadores VPS e `server/browser/desktop/`, e os drivers que o broker ainda não cobre, recusados pela declaração de credencial até a 2026-12-14-27. **O código que sai ainda existe** até o passo 4a. O CUA do desktop e a ponte `window.ogb` saem junto com o desktop inteiro no passo 6 da 2026-12-14-26.

Fica fora: conversa, thread, turno, persistência e a ordem dos consumidores do barramento ([Servidor e conversas](../servidor-e-conversas/context.md)); conectores, relay e o transporte dos computadores remotos ([Integrações e serviços auxiliares](../integracoes-e-servicos/context.md)); a UI e o processo que hospeda o computer-use local ([Interface e desktop](../interface-e-desktop/context.md)); medição de uso e limites ([Distribuição e operação](../distribuicao-e-operacao/context.md)).

## Linguagem e invariantes

- **Driver** (`ProviderDriver`): fábrica de um provedor, registrada em `server/drivers/builtIn.ts`.
- **Instância** (`ProviderInstance`): uma conexão configurada de um driver, guardada em `config.json` na chave `instances`.
- **Adapter** (`ProviderAdapter`): envia, interrompe e conduz turnos e responde a pedidos; os eventos voltam por `onEvent`.
- **Shadow:** instância indisponível, por driver desconhecido, aposentado ou que falhou ao criar; mantém a configuração e mostra o motivo (`server/harness/registry.ts`).
- **Modelo leve** (`lightModel`): modelo do catálogo da própria instância, escolhido por quem tem `providers.manage`, em que rodam a consulta e o aviso que um bot recebe de outro, se o bot o liga (`lightPeerTurns`, desligado por padrão). Quem pede só diz `model_tier: light` ou `default`. Recusado ou no limite de escopo `model`, o turno roda no modelo do bot, com aviso (`server/host/light-peer-turns.ts`, `server/quick-model-fallback.ts`; recusas em `refused-light-models.json`; [ADR 0018](../../architecture/decisions/0018-modelo-leve-por-instancia.md)).
- **Engine:** o CLI ou processo que roda o modelo (`server/engine-*`). **Engine home:** HOME isolado por audiência, com só os sign-ins compartilhados, que são sempre os da instalação (`server/engine-homes/`).
- **Capabilities:** o que um driver monta (MCP de agentes, browser, computer, imagem nativa, fila); não se fala de uma ferramenta que o driver não monta.
- **Skill:** pasta com `SKILL.md`. **Skill Burger:** skill executável por workflow (`server/skill-burger/`). As skills embutidas no app (`skills/`) e as da pasta `skills/` do diretório de dados entram no prompt como índice (uma linha por skill) e o bot carrega o corpo com `skill_read` (a embutida que exige uma capacidade do turno é listada à parte, na metade volátil do prompt, e o índice estável não muda com a permissão do turno; `dmzbot-docs` e `social-posts` não conectadas ficam fora do índice, do texto injetado e da prévia, e `skill_read` as recusa, embora a autoajuda siga lendo o guia do `dmzbot-docs`); onde ele não tem essa ferramenta, o corpo ainda entra por palavra-gatilho (2026-12-21-08).
- **Escopo de ferramentas e modo de aprovação:** seleção de ferramentas (`shared/tool-scope.ts`) e nível de aprovação reafirmado a cada turno.
- **Capacidade:** item do catálogo (`shared/capabilities.ts`) que liga ou desliga junto a ferramenta, o texto do prompt que a ensina e as skills embutidas que dependem dela. O catálogo só recorta, nunca concede. O que se liga ou desliga no bot vale na próxima mensagem, em todas as conversas (2026-12-27-89).
- **Conexão:** o bot tem o mínimo e o que alguém conectou a ele, em `connections` ([spec](specs/2026-12-27-bot-com-o-minimo-e-conexoes.md), [ADR 0037](../../architecture/decisions/0037-bot-nasce-com-o-minimo-e-ganha-por-conexao.md)). O mínimo é memória, conversas e cartões, mais o trabalho da própria linha e o pedido de conexão; capacidades, `browser`, `computer` e as skills `dmzbot-docs` e `social-posts` são conexões (`shared/connections.ts`). Campo ausente é lista vazia. Limite, piso e padrão do administrador vencem a conexão. Só `server/connections.ts` lê a lista para decidir o que o turno recebe; as ferramentas `select_computer`, `vm_exec` e `reset_cloud_computer` seguem o computador próprio ou do grupo. Servidores MCP e apps não são conexões: seguem a concessão.
- **Pedido de conexão:** o bot que não tem algo o diz e registra o pedido com `request_connection`, que nunca conecta; quem pode conectar o faz por um sim conferido no servidor. Sem serviço de voz no servidor, o pedido de voz não é registrado: o bot diz que ele falta e quem o configura.
- **Perfil de capacidades:** lista pronta do que um papel não usa (`shared/capability-profiles.ts`), ligada ao bot pelo id. Ajustar o perfil vale para todos os bots dele; o que um bot mantém apesar do perfil é exceção (`toolsOn`). A tela só oferece os medidos com modelo real (`measured`).
- **Passos salvos:** tarefa de computer-use gravada e repetida sem IA (`server/saved-steps/`).

Invariantes:

- `decodeConfig` lança e `create` rejeita, sem lançar de forma síncrona; o registro rebaixa a falha a shadow ([CONTRIBUTING.md](../../../CONTRIBUTING.md), seção Adding a provider driver).
- O barramento descarta eventos cujo provedor difere do driver da instância (`server/harness/bus.ts`).
- `respondToRequest` nunca lança, e indisponível vale como negação (`server/contracts.ts`).
- Subprocessos de engine não herdam credenciais do workspace (`server/credential-env.ts`); logs nativos guardam só o formato dos segredos (`server/redact.ts`).
- Um servidor MCP da empresa só é de um bot quando liberado a ele, a todos os bots ou ao grupo dele ou a um acima (`server/unit-grants.ts`; mover o bot ou o grupo muda o que ele recebe) ([ADR 0025](../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md)): quem o monta, sonda ou anuncia passa por `server/host/mcp-servers-host.ts`, o único que lê os servidores do `config.json` como montáveis. Retirar corta na hora só a URL que passa pelo broker; o resto, no turno seguinte.
- Tokens OAuth de MCP ficam fora do `config.json` (`server/mcp-oauth-store.ts`); a permissão de uma ferramenta fica presa à instância, ao servidor MCP e à configuração dele (`server/provider-tool-allow.ts`).
- Schemas de entrada de ferramentas MCP não usam `oneOf`, `anyOf`, `allOf`, `const` nem `format`; o `tools/list` dos agentes é fixado byte a byte por `server/drivers/agents-catalog-wire.test.ts`.
- O servidor guarda por conversa que ela leu conteúdo de fora e de que tipo (`server/turn-taint.ts`, ADR 0022). Nenhum argumento de ferramenta grava ou apaga a marca, o que não dá para ler conta como marcado, o repasse a leva e só "Começar do zero" a tira.
- Em turno com pessoa de conversa marcada, o que muda algo (enviar, gravar, apagar, dar acesso) espera o sim num cartão, em qualquer nível de aprovação; a regra "enviar sem perguntar" do bot continua valendo para envio. Ação sem cartão próprio é recusada na hora, e o sim libera a mesma chamada uma vez (`server/risk-gate.ts`, `server/host/held-actions.ts`). Turno sem pessoa é do mandato, não de cartão. Publicar e mandar mensagem seguem "Enviar em seu nome"; mudar só o fundo da própria pessoa não pede cartão ([ADR 0030](../../architecture/decisions/0030-aparencia-da-propria-pessoa.md)).
- A chamada a um servidor MCP próprio passa por essa porta, pela classe que o dono salvou, no runtime de API e nos motores de CLI: por um hook no Claude Code, por um gate ou proxy do DmzBot nas famílias ACP, no Muse e no Pi, e pela aprovação no Codex (`server/mcp-door.ts`, `server/hooks/mcp-door-hook.ts`, `server/mcp-door-wrap.ts`, `server/drivers/codex-door.ts`; 2026-12-13-13, F4c2). A conversa é marcada na porta, não ao montar o servidor.
- **Turno sem pessoa e mandato** ([ADR 0021](../../architecture/decisions/0021-mandato-das-automacoes.md), 2026-12-14-28): o que roda sozinho (rotina, webhook, evento de app, canal de entrada, agente de fora e o que eles repassam) só envia, grava, apaga ou dá acesso dentro do mandato dado antes pelo responsável; sem mandato, só lê e responde. O mandato só recorta: valem também as permissões de hoje do responsável, o dono e as regras do bot (`server/host/mandate.ts`, guardado em `mandates.json`). Num canal de entrada, nem o mandato de gravar deixa `propose_profile` ou `propose_team_setup` mudar instruções permanentes (`soul`) de um bot que existe, também no trabalho repassado a outro bot ou a uma sala (`server/host/turn-line.ts`); os outros campos do perfil e as skills seguem o mandato, menos em linha de contato ou grupo, onde também são recusados (`server/host/line-writes.ts`, 2026-12-27-82). O mural de uma sala nunca é escrito a partir dali. Nenhum cartão: fora do mandato a ação é recusada ou fica esperando, e o responsável é avisado. O que não dá para decidir é recusado (`server/mandate-gate.ts`). Quando o mandato manda esperar, a execução fica em espera sem cartão, um sim vale uma vez para aquela execução e aquela chamada, e o turno sem execução retomável é recusado (`server/host/mandate-wait.ts`). Se o motor parou de esperar antes da resposta (o prazo dele é de 15 minutos), o turno em curso segue e a resposta chega num turno novo da mesma execução, com o sim ainda por usar (2026-12-27-74). O que a execução leu de fora, o que o navegador e o `data_load` alcançaram e o que a porta recusou por conta própria ficam no acompanhamento, sem conteúdo (`server/host/work-events.ts`). A recusa de comando e de arquivo pelo motor depende de o motor pedir permissão (`server/mandate-requests.ts`); o Antigravity não pede, e o que um motor roda dentro da própria sandbox sem pedir ([níveis de aprovação](../../approval-levels.md)) não chega à porta. O Pi não pede por si: em turno sem pessoa sem as ações nativas liberadas, a extensão do DmzBot pergunta ao servidor antes de cada ferramenta nativa que age, e só `read`, `grep`, `find` e `ls` passam direto (`server/drivers/pi-mcp-extension.ts`, 2026-12-27-01). O computador montado direto no Pi (VPS com a caixa do bot desligada, sem rota do servidor no caminho) pergunta do mesmo jeito, menos para capturar a tela e ler o tamanho dela; a pergunta do Pi sobre um servidor MCP próprio é julgada pela classe da ferramenta, não como comando (2026-12-27-49). Essa pergunta leva os argumentos da chamada, então o sim do mandato a uma não vale para outra da mesma ferramenta (2026-12-27-61). Em turno com pessoa, abaixo de Full access, o Pi pergunta antes de cada ação no computador, montado direto ou servido pelo DmzBot, também menos as duas que só olham.
- **Turno que o servidor começa por uma demanda** ([ADR 0036](../../architecture/decisions/0036-demanda-retomada-pelo-servidor.md), 2026-12-27-81): não tem ninguém olhando e nunca abre cartão, em nenhum motor. Com pessoa, vale a autoridade dela na hora; com automação, o mandato; sem as duas, é recusado o que dependa de autorização, também em acesso total. A sessão do líder de grupo abre sem as ferramentas do motor.
- **Turno que veio de um mensageiro** (2026-12-27-84, [ADR 0035](../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md)): o do contato segue o mandato da ligação do bot com o canal, sem cartão (`server/host/messenger-mandate.ts`); o da pessoa vinculada segue as permissões dela, sem as administrativas (`messenger-authority.ts`). A automação criada ou mudada por ali roda com esse mesmo corte até o autor confirmá-la na web. Nenhuma ferramenta lê ou muda configuração de canal.
- **Pergunta sem pessoa na conversa** (2026-12-27-34): o mandato não responde pergunta. Numa execução de rotina, webhook ou canal de eventos, o cartão vale uma hora (`QUESTION_WAIT_MS`, `server/routine-waits.ts`), em qualquer motor; depois a execução termina como falha, o turno é parado e o responsável é avisado, ou quem gerencia bots quando não há responsável ativo. O canal que retira o que ninguém responde usa o próprio prazo. Com pessoa na conversa não há prazo.
- O SQL de dados do bot não abre arquivo nem endereço: a instância DuckDB dele só alcança a pasta de passagem, não carrega extensão e tem as configurações travadas (`server/data/stage.ts`). Arquivo local, URL e banco externo entram só por `data_load`, que aceita os mesmos lugares do `attach_file` (`server/data/files.ts`); o que pede extensão ou rede roda num carregador à parte, só com SQL do servidor. A carga só alcança endereço público (os bloqueios do `safeFetch`): o arquivo por `http`/`https` é baixado pelo próprio servidor, e o banco vem em forma de URL com o host conferido; endereço interno só carrega se um administrador o liberou na finalidade “Dados”, e nunca em conversa cercada; o Postgres recebe o IP conferido em `hostaddr` e o MySQL o recebe no lugar do nome, sem `ssl-mode=verify_identity` (2026-12-23-06). Todo destino de carga obedece ao “Acesso à internet dos agentes” e à lista do bot, a cada redirecionamento, e no modo Livre entra em “Destinos alcançados”; o armazenamento de objetos, cujo host o DuckDB escolhe, é recusado com o acesso restrito (`server/host/load-network.ts`). O agente mostra a lista “Dados” na conversa de quem tem `agents.network`, com o endereço sugerido guardado fora da linha (`server/address-suggestions.ts`).
- Um endereço interno só abre pela lista do administrador (`shared/internal-addresses.ts`), na finalidade dele e conferido a cada conexão. O servidor MCP da empresa por endereço usa `mcp` (o `postiz` do cartão usa `apps`), preso ao endereço configurado, com a credencial da empresa ou a de cada pessoa (`server/postiz/release.ts`). Sem caixa, o proxy MCP remoto recebe só a entrada do servidor dele. O provedor de IA declarado como interno usa `provider`: sem a liberação a declaração e o turno são recusados, e o broker recusa o pedido seguinte à retirada.
- A ferramenta `agent_link` (`server/drivers/agents-link-tool.ts`) só repassa os argumentos: quem pede e o que pode, o servidor lê do turno (`server/agent-links/tool.ts`).
- Atende um pedido por ligação só o motor que honra turno confinado (`guestTurns: "confined"`), sem shell; nos demais o envio é recusado antes (`server/agent-links/turn.ts`). Esse turno nunca abre cartão: o que a ligação não liberou é recusado e registrado, e dos apps de quem concedeu passam só as leituras listadas (`server/agent-links/apps.ts`).
- **Credencial de IA só no servidor** (2026-12-14-27, [ADR 0024](../../architecture/decisions/0024-provedores-por-declaracao-e-caixa-obrigatoria.md)): o token do `claude setup-token`, o login do plano ChatGPT e a chave de um provedor declarado ficam no cofre, e o processo do bot recebe só o token do broker (`server/bot-box/broker.ts`). A caixa é obrigatória; o que não passa pelo broker é recusado e aparece na lista com o motivo (`server/host/provider-refusals.ts`), inclusive a IA barrada por um login em arquivo no HOME do servidor. Saiu o modelo local injetado nos motores. O motor e a conta dele são da instalação, e só quem tem `providers.manage` os vê e configura: não há login de motor por pessoa (2027-01-02-19; guardas em `server/identity/engine-accounts.guard.test.ts` e `src/engine-accounts.guard.test.ts`).
- O proxy stdio do harness recebe só um token por turno; comandos do engine e credenciais do provedor ficam no servidor (`server/harness-mcp-proxy.ts`).
- Modo servidor, servidor MCP "de cada pessoa" (`server/host/person-mcp-view.ts`): suas telas de app e suas skills usam a conta da pessoa só na conversa privada dela, e `holds()` reconfere dono da conversa, escopo, permissão `connections.own`, acesso ao bot, presença do servidor no bot e a credencial a cada pedido; nunca se anexa o login da empresa para o mesmo endereço; o cache de resource tem a pessoa na chave. O "sempre permitir" dele fica por pessoa, bot e servidor (`people-connections/tool-grants.json`, só o hash da configuração) e não entra em `bot.alwaysAllow`.
- Skill importada do servidor de uma pessoa guarda `owner` (`server/skills.ts`): fica escondida dos outros enquanto o bot for compartilhado e não é compartilhada, levada à biblioteca, marcada para todos os bots nem enviada à nuvem, cada recusa com nome. Importar só em bot que só ela usa, medido pelo acesso real do bot (`botUsedOnlyBy`, `server/host/server-connections.ts`).
- **Curador de skills** (2026-12-27-92, `server/skill-curator/`), só com `features.skillCurator`, que nasce desligada: uma vez por dia UTC, por regra e sem modelo, olha só o que o próprio bot aprendeu. Skill sem uso em 14 dias de trabalho do bot fica parada; em 30, arquivada: sai do prompt e das pastas do motor, mas arquivo e chave ficam como estão. Ler a skill ou pedi-la pelo nome a traz de volta. Não arquiva nada do bot que não pode listar o que foi arquivado (sem a conexão de escrever skills ou sem `skills_list`), e a contagem dele recomeça a cada passada. Também não arquiva nada do bot cujo texto de setor (ou o geral) não pôde ser lido na passada. Não arquiva a que tem regra de pessoa, proposta em espera ou citação no que o bot lê todo turno (instruções, regras de todos os bots, instruções do setor, mural das salas dele), em automação ativa, em canal ligado ou em gatilho de canal ligado, nem depois de turno em motor fora de `PROVEN_ENGINES`. Um motor só entra nessa lista com evento de leitura gravado do motor real (`server/drivers/skill-read-formats/`); hoje são Claude e Codex.

## Dados e segurança

Possuídos, no diretório de dados:

- O formato das entradas `instances` e `mcpServers` de `config.json`; a escrita do arquivo é de [Servidor e conversas](../servidor-e-conversas/context.md).
- Homes de engine (`server/engine-homes/layout.ts`) e engines instalados pelo app (`server/engine-roots.ts`).
- Os bancos que o Codex mantém na home dele guardam o texto das conversas. Ao apagar uma conversa, o servidor pede `thread/delete` a um `app-server` numa home própria, sem `config.toml` nem login, e compacta os bancos do Codex (só pelos nomes conhecidos; link nenhum é seguido e o que fica atrás de um continua pendente) (`VACUUM` e checkpoint); o que não saiu fica em `codex-pending-delete.json` (só id da sessão, conversa e pasta) e é tentado de novo até sair (`server/host/codex-thread-delete.ts`). Depois de três falhas, Configurações diz a quem administra. Não há limpeza do que foi apagado antes da correção, e o Codex segue fora de grupos.
- Manifesto de modelos (`server/model-manifest/manifest.ts`), uso de ferramentas (`server/tool-usage.ts`) e catálogo de apps MCP (`server/mcp-app-catalog.ts`). O build não tem fonte para o manifesto (`MODEL_MANIFEST_URL = null`): o servidor não baixa listas novas e usa só a cópia empacotada.
- Motor de navegador `agent-browser` fixado por plataforma em `server/browser-engine-release.ts`, todas as plataformas na release oficial da vercel-labs, inclusive o Windows.
- Ajustes dos perfis de capacidades em `capability-profiles.json`, só os alterados (`server/capability-profiles.ts`), e o uso diário por capacidade em `capability-usage.json`.
- OAuth de MCP em arquivo próprio (`server/mcp-oauth-store.ts`).
- Skills por bot e para todos os bots, com revisões (`server/skills.ts`, `server/skill-storage.ts`), e o estado de execuções de workflow e de passos salvos.

Conexões próprias no modo servidor (2026-12-17-21): e-mail, agenda, apps, MCP e GitHub de cada pessoa ficam em `people-connections/` e só servem em turno que age por ela, na conversa privada dela. A rotina que ela criou, rodando pelo horário marcado ou por ela, também age por ela (`server/host/own-routine.ts`, `connectionPerson` em `server/host/acting-person.ts`); webhook, sala, bot compartilhado e o "Executar agora" de outra pessoa não usam as de ninguém, e nada do e-mail e da agenda no servidor sai da conta da empresa. A cerca de leitura e rascunho mantém só as conexões da pessoa (`server/read-and-draft.ts`). Decisões: [conexões próprias](../../changes/decisions.md#conexoes-proprias) e [rotinas com a conta da pessoa](../../changes/decisions.md#rotinas-com-a-conta-da-pessoa).

Segredos: chaves de API entram por variável de ambiente ou `config.json` e são retiradas do ambiente dos subprocessos; o cofre lê o gerenciador de senhas no momento do uso, sem guardar o valor (`server/vault/`).

## Contratos e relações

- **SPI de drivers:** `server/contracts.ts`, com `ProviderDriver`, `ProviderInstance`, `ProviderAdapter`, `ProviderSnapshot` e `SendTurnInput`, além dos erros de turno.
- **Como adicionar um provedor:**
  1. Criar um arquivo em `server/drivers/`.
  2. Registrá-lo com uma linha em `server/drivers/builtIn.ts`.
  3. Emitir só eventos canônicos com o próprio tipo de driver.
  4. Tratar CLI ausente como snapshot indisponível.
  5. Escrever um teste de contrato com CLI falsa.
- **Eventos produzidos** (`packages/phone-protocol/src/runtime-events.ts`):
  - sessão: `session.*`;
  - turno: `turn.started`, `turn.retrying`, `turn.completed`, `cap.exhausted`;
  - itens: `item.*` e `content.delta`;
  - subagentes: `subagent.*`;
  - pedidos: `request.opened`, `request.resolved`;
  - uso e erros: `thread.token-usage.updated`, `runtime.error`, `runtime.notice`;
  - contexto: `context.compacted`.

  O barramento `server/harness/bus.ts` junta esses eventos, grava o log por thread e os entrega ao servidor. A união também inclui `turn.progress` (`packages/phone-protocol/src/turn-progress.ts`), que só vai ao vivo.
- **MCP e ferramentas:**
  - Catálogo de agentes: `server/drivers/agents-catalog.ts`. A `channel_event` só existe na conversa de um canal de entrada que declara evento devolvido pelo bot; quem confere o turno é `server/routes/channel-event.ts` (2026-12-24-15). `lines` e `line_act` só existem com `features.singleLine` ligada; quem alcança cada linha é conferido a cada chamada em `server/routes/internal-lines.ts` (ADR 0034, 2026-12-27-82).
  - `lines` lista e lê; `line_act` orienta, pausa, retoma e cancela (`server/drivers/agents-lines-tool.ts`). Assumir e devolver uma linha é só na web. Quem pede vem do turno, nunca do argumento, e uma linha fora do alcance recebe a mesma resposta de uma que não existe. O que se lê de outra linha chega como dado e marca a conversa. `line_act` é da classe `write`: num turno sem pessoa, só com mandato de gravar. A sessão que responde ao lado de uma que trabalha é ensinada a orientá-la só quando esse mandato existe.
  - `demands` (2026-12-27-81) existe com a mesma chave: lista, lê, abre, muda, fecha e liga o que o bot deve (`server/drivers/agents-demands-tool.ts`, `server/routes/internal-demands.ts`). Não autoriza, não responde pela pessoa e não cancela o pedido dela: fechar o passo da pessoa exige a frase que ela escreveu. `check_back` e `wait_until` não mudam para o bot; por baixo, gravam na demanda.
  - `studio` (2026-12-27-91, `server/drivers/agents-studio-tool.ts`, rota `server/routes/internal-studio.ts`): o bot principal de cada pessoa acha qualquer nó, muda o que o Studio muda e ainda não tinha ferramenta (pausar; bloquear app, servidor ou skill num bot) e, com `look: "changes"` e `op: "undo"`, lista e desfaz uma mudança anterior. Só em modo servidor, e fechada em conversa de grupo de mensageiro. A autoridade é a da pessoa do turno e não passa da do dono do bot; o que tira vale na hora, com recibo que se desfaz; o que devolve ou pede sim abre cartão que só quem pediu responde. Trabalho repassado só lê e só restringe; turno sem pessoa é recusado. Qual ferramenta faz cada operação do Studio está em `server/studio/bot-tools.ts`; liberar e retirar recurso seguem em `mcp_server`, pelo mesmo executor.
  - Ponte, portão e OAuth: `server/mcp-bridge.ts`, `server/mcp-gate.ts`, `server/mcp-oauth.ts`.
  - Proxy do harness para browser, computer e dados: `server/harness-mcp-proxy.ts`.
  - O MCP de controle para agentes externos fica em `scripts/mcp-server.ts` ([docs/mcp-server.md](../../mcp-server.md)).
- **Consome:** pedidos de turno, interrupção, resposta e steer vindos de [Servidor e conversas](../servidor-e-conversas/context.md).

## Operação e implementação

Pontos de entrada: `server/drivers/builtIn.ts`, `server/harness/registry.ts`, `server/harness/bus.ts`, `server/harness-mcp-proxy.ts` e `server/mcp-bridge.ts`.

Código por grupo:

- **Drivers e engines:** `server/drivers/`, `server/harness/`, `server/harness-*`, `server/engine-*`, `server/engine-homes/`, `server/claude-*`, `server/grok-*`, `server/provider-*`, `server/model-*`, `server/model-catalog/`, `server/model-manifest/` e `server/fixtures/`.
- **Ferramentas:** `server/mcp-*`, `server/tool-*` e `server/agents-*`.
  - Browser: `server/browser/` e `server/browser-*`.
  - Computer-use: `server/computer-*`, `server/desktop-*`, `server/local-*`, `server/box-*`, `server/bot-box/` e `server/saved-steps/`. A ferramenta `local-computer` e o que só a servia saem pela 2026-12-14-26 (passo 4a); `server/computer-*` fica.
  - Dados: `server/data/`.
  - Mídia e voz: `server/image-*`, `server/video-*`, `server/tts/` e `server/live-*`.
  - Cofre de logins: `server/vault/`.
- **Skills:** `server/skill-*`, `server/skills-*`, `server/skill-burger/`, `server/skill-ownership/` e as skills empacotadas em `skills/`.
- **Modelos auxiliares:** `server/decider/`, `server/extractor/` e `server/suggested-reply/`. A política de roteamento de sala continua em `server/room-*`. Cada decisão ou extração respondida entra no registro de uso como linha do modelo auxiliar (`server/helper-usage.ts`), no bot e na conversa a que pertence.
- **Revisão do que uma linha ensina** (2026-12-27-82), com `features.singleLine` ligada ou não: a revisão de skills de uma sessão de item, contato ou grupo recebe as instruções do bot e os passos que ele deu, só por nomes conhecidos, e nunca mensagem, argumento ou resultado (`server/host/line-review.ts`, `server/work-lines/procedure.ts`). Uma guarda recusa a mudança que traga um valor visto na sessão (`server/work-lines/key-guard.ts`). A mudança vale na hora.
- **Hook do Claude Code:** `server/hooks/`.

Testes:

- `server/testing/` reúne o driver em memória, as CLIs falsas (Claude, Codex, ACP, Pi, Antigravity), servidores MCP falsos e `recordEvents`.
- Os fakes de integrações que também moram ali (GitHub, Composio, relay, SMTP) servem a [Integrações e serviços auxiliares](../integracoes-e-servicos/context.md).

Dívida conhecida:

- **Arquivos acima de 1.000 linhas:**

  | Arquivo | Linhas |
  | --- | --- |
  | `server/drivers/claude.ts` | 1.793 |
  | `server/drivers/codex.ts` | 1.570 |
  | `server/drivers/acp/core.ts` | 1.514 |
  | `server/skills.ts` | 1.336 |
  | `scripts/mcp-server.ts` | 1.295 |

- **Arquivos de teste grandes:** `server/testing/fake-claude-cli.ts` tem 1.800 linhas.
- **Prefixos que misturam produto e engine:** `server/cli-*` (de Distribuição e operação) contém as sondas de CLI dos engines: `cli-probe*`, `cli-program`, `cli-version-probe`, `cli-updates`, `cli-invocation`, `cli-reach`.
- **Contrato de eventos em lugar inesperado:** ele mora no pacote do telefone (`packages/phone-protocol`), não em `server/contracts.ts`.

## Trabalho vigente e índices

Mudança 2026-12-13-13, conteúdo de fora (portas ligadas; faltam a marca no texto do resultado de MCP próprio em parte dos motores e o que as respostas de 25/12 pedem, no [registro](../../changes/registro/2026-12-13-13.md)): [ADR 0022](../../architecture/decisions/0022-conteudo-de-fora.md), [spec](specs/2026-12-24-conteudo-de-fora.md) e [plano](plans/2026-12-24-conteudo-de-fora.md).

Mudança 2026-12-21-14, modelo leve para consulta e aviso entre bots: [ADR 0018](../../architecture/decisions/0018-modelo-leve-por-instancia.md), [spec](specs/2026-12-21-modelo-leve-entre-bots.md), [plano](plans/2026-12-21-modelo-leve-entre-bots.md), [ledger](../../../.superpowers/sdd/2026-12-21-14-modelo-por-tipo-de-turno/ledger.md) e [verificação](../../verification/light-peer-turns.md). As telas são a 2026-12-21-22.

A mudança 2026-12-14-26 ([ADR 0016](../../architecture/decisions/0016-somente-modo-servidor.md), [spec](../servidor-e-conversas/specs/2026-12-14-retirar-modo-local.md) e [plano](../servidor-e-conversas/plans/2026-12-14-retirar-modo-local.md)) retira o modo local e toca daqui só o que o parágrafo “Um modo só (em curso)” lista. Referências: [docs/custom-mcp-servers.md](../../custom-mcp-servers.md), [docs/mcp-server.md](../../mcp-server.md), [docs/verification/README.md](../../verification/README.md).

<!-- unidades: skills/ server/drivers/ server/harness/ server/engine-homes/ server/model-manifest/ server/fixtures/ server/browser/ server/bot-box/ server/saved-steps/ server/data/ server/tts/ server/vault/ server/skill-burger/ server/skill-ownership/ server/decider/ server/extractor/ server/suggested-reply/ server/hooks/ server/testing/ server/harness-* server/engine-* server/claude-* server/grok-* server/provider-* server/model-* server/mcp-* server/tool-* server/agents-* server/browser-* server/computer-* server/desktop-* server/local-* server/box-* server/image-* server/video-* server/live-* server/skill-* server/skills-* -->
