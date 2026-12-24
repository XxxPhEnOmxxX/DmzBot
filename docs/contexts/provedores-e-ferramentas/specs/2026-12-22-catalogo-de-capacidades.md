# Spec — catálogo de capacidades do bot (2026-12-16-03)

| Campo | Valor |
| --- | --- |
| Mudança | [2026-12-16-03](../../../changes/registro/2026-12-16-03.md) (feature, Provedores e ferramentas; toca Servidor e conversas e Interface e desktop) |
| Origem | [grilling](../../../../.superpowers/sdd/2026-12-16-03-catalogo-de-capacidades/grilling.md): Q381–Q396 (21/12), Q490–Q500 e Q531–Q534 (22/12) |
| Decisão duradoura | sem ADR, com o motivo no [registro](../../../changes/registro/2026-12-16-03.md#sem-adr) |
| Plano | [plano](../plans/2026-12-22-catalogo-de-capacidades.md) |

Marcas dos números: **[M]** medido em 22/12 na fixture isolada, com motor falso ou com a CLI do Claude contra um servidor falso; **[E]** estimado (tokens ≈ bytes ÷ 4); **[L]** lido no código.

## Objetivo e experiência

Hoje todo bot recebe quase tudo o que o produto sabe fazer: um bot padrão no Claude abre a conversa com 64.852 bytes, e o mesmo bot num motor que não adia ferramentas, sem a ponte, com 125.239 [M]. Quem quer enxugar tem três mecanismos que não conversam: cinco grupos de ferramentas, uma seleção em texto livre e chaves soltas.

Resultado: na tela do bot, uma lista curta de **capacidades**. Desligar uma tira junto a ferramenta, o texto do prompt que a ensina e as skills embutidas que dependem dela. Cada linha mostra o peso e o uso recente. Quem gerencia bots aplica a vários deles um **perfil** por papel. O catálogo só recorta o que o bot já pode; nunca concede (Q384).

**Por que fazer.** No Claude, a economia de custo é pequena: de 4% a 8% [E], e isso é o limite de cima, porque supõe todos os bots no perfil de atendimento. O prefixo quase sempre é lido do cache. Os argumentos principais são outros:

- **Qualidade:** menos instrução irrelevante e menos ferramenta errada para escolher. É hipótese, ainda não medida; a seção [Medida](#medida) diz como ela é provada ou derrubada antes de qualquer perfil ser oferecido.
- **Motores sem adiamento de ferramentas:** ali o pedido do perfil de atendimento cai cerca de 50% contra o bot remoto sem ponte e 26% contra o modelo local com ponte [M].

## Escopo

**Primeira entrega** (Q490, Q500): o catálogo, a escolha por bot, três perfis, o uso ao lado de cada capacidade e a conversa que guarda a sua versão das capacidades.

**Fora:**

- sugestões pelo uso, que são a segunda entrega (Q490);
- criar perfis além dos três (Q532);
- perfil por unidade ou departamento, depois da 2026-12-13-11 (Q386), e qualquer vínculo com `section`;
- computador, caixa, rede e navegador como itens (Q385);
- conceder ferramenta, servidor ou credencial (2026-12-13-12);
- “aplicar agora” numa conversa aberta (Q499);
- migração ou compatibilidade com dado antigo: o projeto não tem instalação em produção.

## Design

### Uma lista só, sobre `toolsOff`

`toolsOff` já existe no bot e tira a ferramenta na origem (`availableTools`, `server/drivers/agents-catalog.ts:884`), sem desligar o pré-arranque nem a ponte `find_tool`/`use_tool` [L, M]. O catálogo amplia os valores que ele aceita, de cinco grupos para as capacidades abaixo. Não nasce campo paralelo.

O `toolScope` não serve de base: qualquer seleção nele desliga o pré-arranque (`server/engine-prestart.ts:110`) e a ponte (`server/agents-bridge-switch.ts:304`) [L]. Num modelo local, negar uma única ferramenta por ele aumenta o pedido de 31 a 41 KB [M]. Ele fica como restrição de segurança, só no modo Avançado (Q496).

### As capacidades

| Id | Nome na tela | O que liga e desliga | Texto que sai no Claude (B) [M] | Definições nos demais motores (B) [M] |
| --- | --- | --- | --- | --- |
| `memory` | Memória | `memory_update`, `memory_log`, regras e notas | 2.975 | 2.585 |
| `data` | Dados e extração | servidor `data`, `extract`, `decide` | 158, só quando o pedido fala de dados | 6.356, sem `extract` e `decide` |
| `pages` | Páginas e apps | `show_html`, publicação de página e app, `share` | 397 | 6.436 |
| `automations` | Rotinas e esperas | `trigger*`, `delete_trigger`, `wait_until`, `list_waits`, `cancel_wait`, `check_back`, `event_flow` (Q631; os bytes ao lado são de antes dela) | 3.235 | 10.191 |
| `teamwork` | Trabalho entre bots | `coordinate_bots`, `assignment_status`, `list_bots`, salas, `burst`, `message_person` | 2.223, mais a lista de colegas | 9.335 |
| `conversations` | Conversas e busca | conversas do bot, `session_search`, `what_changed`, avisos não lidos | 577 | 9.631 |
| `skill-authoring` | Criar skills | `skill_manage`, `skills_list`, `run_workflow`, `workflow_edit` | 1.294 | 6.332 |
| `setup` | Configuração e equipe | `app_settings`, `mcp_server`, propostas de perfil, modelo, equipe e memória de equipe, `create_bot`, `list_models`, `usage_limits` | 1.097 | 14.532 |
| `credentials` | Credenciais e logins | `request_credential`, `request_sign_in`, `fill_login` | 1.722 | 3.242 |
| `cards` | Cartões e formulários | `show_widget`, `show_draft`, `create_options_card` | 1.161 | 2.578, sem o último |
| `images` | Imagens e vídeo | `generate_image`, `edit_image`, `generate_video`, imagem nativa do motor | 0 | com voz: 5.466 |
| `voice` | Voz | `send_voice_note`, `generate_speech` | 0 | incluído acima |
| `email` | E-mail | servidor `email` | não medido | 8.909 |
| `research` | Pesquisa | `x_search`, `research_*` | não medido | 3.835 |
| `files` | Terminal e arquivos (Claude) | `Bash`, `Read`, `Edit`, `Write`, `Glob`, `Grep`, `NotebookEdit`, `Monitor`, `EnterWorktree`, `ExitWorktree`, `TaskStop`² | 10.748 no pedido (F6) | não se aplica |
| `web` | Web (Claude) | `WebSearch`, `WebFetch` | nenhum ganho: 21 de nomes, menos que a linha do aviso (F6) | não se aplica |
| `subagents` | Subagentes (Claude) | `Agent`, `SendMessage` | 6.139 no pedido (F6) | não se aplica |
| `mcp:<nome>` | cada servidor MCP do bot | o servidor inteiro | os nomes | as definições |

² Lista corrigida na F6 (23/12), por captura do pedido da CLI 2.1.357. Com só `Bash`, `Read`, `Edit` e `Write` negadas, a CLI oferece `Glob` e `Grep` no lugar (mais 4.123 bytes) e o bot continua lendo arquivos. `TaskStop` só encerra o que `Bash` e `Monitor` iniciam. `Skill` e `ToolSearch` ficam sempre.

Os números somam a tabela 1.2 do levantamento de 22/12; onde duas linhas dele viraram uma capacidade, é a soma. O teste de cobertura que hoje prende cada ferramenta a exatamente um grupo (`agents-tool-groups.test.ts`) passa a prendê-la a uma capacidade ou à lista “sempre ligadas”.

**Sempre ligadas**, sem linha na tela:

| Ferramenta | Motivo |
| --- | --- |
| `tool_result_read` | sem ela o bot não lê um resultado cortado |
| `ToolSearch` (Claude) | carrega as ferramentas adiadas; sem ela todas as definições voltam ao pedido (Q399) |
| `skill_read` | custa 529 B de definição e o índice 1.250 B; sem ela o produto volta a injetar o corpo inteiro das skills por palavra-gatilho, até 13,6 KB cada (`server/skill-library.ts:180`) |
| `attach_file` | custa 39 B de texto e 1.127 B de definição; é como qualquer papel entrega um arquivo pronto |
| `select_computer`, `vm_exec`, `reset_cloud_computer` | são ambiente e seguem a chave do computador (Q385) |

O grupo `meetings` não tem ferramenta e sai da lista de valores aceitos.

**Capacidade que já tem chave própria usa essa chave**, para não haver duas verdades:

- `memory`: a linha escreve `memoryEnabled`, a mesma chave da página Memória.
- `mcp:<nome>`: a linha escreve `mcpServers`, que é concessão. O catálogo não guarda lista própria de servidores.
- `research`: `xResearch` continua sendo a permissão, só de `bots.manage`. Com ela desligada, a linha não aparece; com ela ligada, desligar aqui só recorta.

Um perfil pode desligar `research`; aí o recorte é do perfil, e a chave do bot não muda. **Errata da F7 (Q601 e Q602):** um perfil não aceita `memory` nem `mcp:<nome>`, e `toolsOn` também não: a API responde 400 com o motivo. Desde a Q600 a chave da memória vale já no turno seguinte, e um perfil só vale em conversa nova; e a lista que a conversa guarda não conhece servidores MCP. A regra está num ponto só, `parseProfileList` (`packages/phone-protocol/src/capability-profiles.ts`). **Pendência `perfil-com-mcp`:** perfil que desliga servidor MCP.

### O que cada item declara

O catálogo é um módulo de dados em `shared/`, lido pelo servidor e pela tela. Cada item declara: id; ferramentas do servidor `agents`, com todos os nomes pelos quais respondem (`agents-tool-names.ts`); servidores inteiros; nativas do Claude; skills embutidas que dependem dele; e os itens de que depende, com a frase do que se perde.

**Skills embutidas.** O manifesto ganha `needs`, a lista de capacidades. A skill sai do índice, e `skill_read` a recusa, quando falta uma delas:

| Skill | `needs` |
| --- | --- |
| `data-dashboards` | `data`, `pages` |
| `connected-app-pages`, `publish-to-netlify` | `pages` |
| `script-burgers`, `create-verification-skill` | `skill-authoring` |
| `video-studio`, `animated-avatar` | `images` |
| `wrap-api` (errata da F2: a skill se instala com `mcp_server`) | `setup` |
| as demais | nenhuma |

**Dependências entre capacidades.** Só avisam na tela; nunca ligam nem desligam outro item sozinhas:

| Desligar | Aviso |
| --- | --- |
| `data`, com `pages` ligada | as páginas perdem as tabelas que consultam |
| `pages`, com `data` ligada | o bot analisa dados, mas não publica painel |
| `credentials` | o navegador e os servidores MCP perdem o caminho seguro para pedir login e chave |
| `teamwork` | some a lista de colegas; um Chefe deixa de delegar, mas ainda pode receber trabalho |
| `automations` | “me avise quando terminar” deixa de funcionar, e o bot não monta nem muda mais canais de entrada; os já ligados continuam a acordá-lo (Q631) |
| `skill-authoring` | o bot deixa de gravar como regra o jeito de fazer que a pessoa ensina |
| `memory` | o bot deixa de aprender entre conversas |
| `files` | o bot deixa de rodar comandos, mexer em pastas e abrir arquivos; as próprias skills passam a vir por `skill_read` (Q616), mas o script que uma delas manda rodar não roda; anexos de texto passam a ir dentro da mensagem |

### O que vale num turno

```text
desligadas = (toolsOff ∪ chaves próprias desligadas ∪ (desligadas no perfil − toolsOn))
ferramentas do turno = (o que o bot já pode − desligadas) ∩ toolScope
```

`toolsOn` é a lista de exceções do bot: capacidades que o perfil desliga e este bot mantém. O que o próprio bot desliga continua desligado, mesmo com exceção. Tirar o perfil do bot apaga as exceções; trocar por outro perfil as mantém. Religar nunca passa do que o bot já pode, porque `xResearch`, `mcpServers` e `toolScope` continuam limitando depois.

- **Ferramentas do DmzBot:** saem na origem. `dataIntegration`, o servidor de e-mail, a imagem nativa e os servidores MCP usam a mesma lista.
- **Texto:** `toolScopePrompt` (`server/tool-scope-prompt.ts`) já tira do prompt o que ensina uma ferramenta negada. Ele passa a receber também os nomes das capacidades desligadas. O `toolScope` enviado ao motor não muda.
- **Aviso ao bot** (Q492): uma linha na metade estável, com os nomes e onde religar (Configurações do bot, Acesso, Capacidades). Até 250 bytes com quatro nomes e até 450 com todos; nenhum byte quando nada está desligado. Com `setup` ligada, a linha diz também que o bot pode religar a pedido.
- **Aviso em conversa vinda de fora** (Q604): o bot diz só que não consegue fazer aquilo por ali, sem falar de configurações nem de que está desligado; a linha nunca é maior que a de dentro.
  - É fato da conversa, não do turno: vale para a que um webhook, um aplicativo ou um canal de entrada abriu, e para o que saiu dela (trabalho repassado, conversa ao lado, cópia). Não muda quando uma pessoa escreve ali pelo app, para o prompt de sistema não ser reescrito.
  - Ficam com o aviso de dentro: o webhook que entra numa conversa que já existia, as salas e, por ora, a API do bot.
- **Nativas do Claude** (Q497): vão num campo novo do turno, `builtInsOff`, que o driver junta a `--disallowedTools`. Não passam pelo `toolScope`, então não exigem o `mcp-gate` nem desligam o pré-arranque. Em outro motor os três itens não aparecem, e um perfil que os desligue não tem efeito.
- **Terminal e arquivos desligados:** saem junto o texto de comandos longos, as instruções de arquivo da memória (ficam as de `memory_update`); o índice das skills deste computador, do projeto aberto e dos fluxos salvos, lidas só por caminho; os locais de arquivos; e as skills embutidas que mandam rodar comando (`needs: ["files"]`: `create-verification-skill`, `publish-to-netlify`, `video-studio` e `wrap-api`). As skills do próprio bot e as da biblioteca atribuídas a ele continuam no índice, sem o caminho, e vêm por `skill_read`: só as ligadas, só os arquivos registrados na entrada, com o hash conferido, sem link e até 128 KB (Q616). Uma skill chamada com `/nome` vai inteira dentro da mensagem, até 64 KB. A ferramenta `Skill` da CLI fica: ela entrega o texto da skill sem abrir arquivo, mas uma skill que manda ler outro arquivo recebe da CLI “No such tool available: Read”, e o bot segue sem ele.
- **Subagentes desligados:** o DmzBot não usa o `SendMessage` da CLI. A conversa entre bots é das ferramentas dele (`coordinate_bots`, `post_to_thread`, `post_to_room`, `message_person`), que ficam.
- **Custo de alternar uma nativa:** a conversa aberta não reinicia. A primeira conversa nova parte sem pré-arranque (~0,65 s até o primeiro pedido da CLI, na VM, com servidor falso) e grava o começo do pedido no cache de novo. A tela já diz que a mudança vale em conversa nova.

### A conversa guarda a sua versão

Hoje toda chave que muda o pedido relança a conversa aberta no turno seguinte [M]. Cada relançamento reescreve de 40 a 74 mil tokens, segundo a varredura de 21/12.

1. No envio do **primeiro turno**, a conversa grava a lista efetiva de desligadas. Não é na criação, porque há conversa preparada antes de ser usada; nem na montagem, porque um turno que falha antes do envio não deve fixar nada.
2. Os turnos seguintes usam a lista gravada. Mudar `toolsOff`, `toolsOn`, o perfil do bot ou o conteúdo do perfil **não** muda o pedido da conversa aberta.
3. Em sala, a lista é por conversa **e** por bot. Uma conversa bifurcada nasce com a lista da original: o primeiro envio de cada bot nela herda essa lista, embora sempre comece uma sessão nova do motor, e os seguintes seguem o item 4. Se a original foi apagada ou está há 1 hora sem pedido, vale a lista atual.
4. **Conversa que nunca termina** (Q531, que ajusta a Q395 e a Q499): a conversa adota a lista atual quando a sessão do motor recomeça por outro motivo (`sessionReset`: “começar do zero”, compactação, troca de motor) ou quando passou 1 hora sem pedido ao motor, contando os do aquecimento de cache. A hora conta do fim do último pedido, não do envio. Nos dois casos o começo do pedido já seria reescrito, então a adoção não paga escrita extra. Sem isso, sala, conversa principal e webhook com `sameConversation` podem nunca receber a mudança.

**Recorte não é revogação.** Continuam valendo no turno seguinte, mesmo em conversa aberta e com o relançamento de hoje: `toolScope`, tirar um servidor de `mcpServers`, `xResearch` e o navegador. A chave da memória (`memoryEnabled`) também vale no turno seguinte, ao desligar e ao ligar, para tudo: arquivos, notas, texto do prompt e regras de memória. O motor recomeça uma vez, e no meio de um turno o servidor recusa a gravação na hora. Decisão do usuário em 2026-12-23 (Q600), na [2026-12-23-13](../../../changes/registro/2026-12-23-13.md).

**Onde fica.** `conversation-capabilities.json`, no diretório de dados: por conversa e bot, a lista de ids e a hora do último pedido. Módulo próprio, porque `server/store.ts` e `packages/phone-protocol/src/wire.ts` estão no teto de tamanho. Sai com a conversa ou o bot. Pela Q531, a linha perde a função depois de 1 hora e é podada com 24; o arquivo guarda só as conversas do dia. Perder o arquivo só faz a conversa adotar a lista atual.

**Pré-arranque.** A comparação que decide se um motor pode partir antes (`shape`, `server/index.ts:1267`) passa a incluir a lista da conversa. Sem isso, partiria com a lista antiga e seria descartado. Consequência aceita: depois de uma mudança, a primeira conversa nova de cada pessoa com aquele bot parte fria, uma vez.

### Perfis

Três perfis prontos, definidos no código. Guardam **só o que está desligado** (Q499): ferramenta nova chega ligada, e capacidade nova também.

| Perfil | Desliga | Mantém | Sugere |
| --- | --- | --- | --- |
| Atendimento | `automations`, `skill-authoring`, `setup`, `credentials`, `images`, `voice`, `pages`, `data`, `files`, `subagents` | memória, trabalho entre bots, conversas e busca, cartões | navegador desligado |
| Analista de dados | `automations`, `skill-authoring`, `setup`, `credentials`, `images`, `voice` | dados, páginas, cartões, memória, equipe, conversas | — |
| Chefe | `skill-authoring`, `credentials`, `images`, `voice`, `pages`, `data` | trabalho entre bots, rotinas, conversas, configuração e equipe | navegador desligado |

- Nenhum dos três desliga `web`, e só o Atendimento desliga `files` e `subagents`: foram medidos como variante e entraram no perfil pela Q625, de 23/12. A tela diz o que se perde (Q497). `web` fica fora da variante: desligá-la não diminui o pedido.
- **Vínculo vivo** (Q494): o bot guarda o id do perfil (`capabilityProfile`), nunca uma cópia. Ajustar o perfil vale para todos os bots dele, em conversa nova.
- O ajuste fica em `capability-profiles.json`: só os perfis alterados, com a lista e a data. Perfil não alterado segue o código.
- **Três perfis** (Q532): na primeira entrega se aplicam e ajustam os três; criar outros fica para a segunda.
- **Exceção do dono** (Q533): o dono pode religar no próprio bot o que o perfil desligou. Fica marcado como exceção, visível a quem gerencia bots.
- **Perfil ajustado** (Q534): um perfil aprovado e depois ajustado vale na hora, com a marca “alterado, não medido”. Voltar à lista original tira a marca.
- **Navegador** (Q498): a sugestão aparece ao aplicar o perfil, e a pessoa confirma na chave `browser`, que já existe. O perfil não a guarda nem a muda sozinho.
- **Oferta:** cada perfil tem no código a marca `measured`, com o link da medida. A tela só oferece os marcados. A API lista e aplica todos a quem tem `bots.manage`, porque a medida precisa dela.

Bots de hoje e novos continuam com tudo ligado e sem perfil (Q493).

### Bots que já têm `toolsOff` ou `toolScope`

Sem migração. O comportamento é:

- **`toolsOff`:** `data`, `pages`, `images` e `email` são ids do catálogo e continuam desligados. `data` passa a tirar também `extract` e `decide`, e `images` também o vídeo. `meetings` é ignorado na leitura e recusado na escrita. O que muda é o momento: vale em conversa nova, não no turno seguinte.
- **`toolScope`:** nada muda. Continua valendo no turno seguinte, desligando o pré-arranque e a ponte, e aparece no modo Avançado.
- **Os dois juntos:** o turno recebe a interseção. A linha de uma capacidade negada pelo `toolScope` aparece como “restrita pela seleção avançada”; ligá-la aqui não a devolve.

### Uso ao lado da capacidade

`server/tool-usage.ts` guarda um total acumulado e a data do último uso, sem as nativas. Não responde “quantas vezes em 30 dias”, então nasce uma contagem diária por capacidade:

- **Onde:** `capability-usage.json`, no diretório de dados, escrito com o mesmo atraso de 2 s do `tool-usage.json`, fora do caminho do turno, por arquivo temporário e troca de nome. Uma queda perde os últimos segundos de contagem e nunca deixa o arquivo pela metade.
- **O quê:** bot, id da capacidade ou `mcp:<nome>` (até 50 servidores por bot), dia (UTC) e dois números: `calls`, as chamadas terminadas, com sucesso ou não, e `refused`, as recusadas porque a capacidade está desligada. No arquivo inteiro, um só dia a mais, `since`: desde quando conta. Sem conversa, pessoa, ferramenta, argumento ou texto.
- **Retenção:** 30 dias; sai com o bot; no máximo 1.000 bots, como o `tool-usage.json`.
- **Tamanho [E]:** cerca de 17 bytes por capacidade e dia com uso. Um bot que usasse as 17 todos os dias teria cerca de 9 KB; cinquenta bots com cinco por dia, cerca de 130 KB.
- **Leitura:** “usada 12 vezes em 30 dias” ou “sem uso em 30 dias”. A tela não conclui que pode desligar: uso zero pode ser capacidade rara e essencial, como credenciais. Nos primeiros 30 dias ela diz desde quando conta.

## Interfaces e UX

- **Bot (`PATCH /api/bots/:id`):** `toolsOff` aceita os ids do catálogo; `toolsOn` é novo; os dois são editáveis pelo dono e por `bots.manage`. `capabilityProfile` (id ou `null`) só por `bots.manage` (Q491). Id desconhecido dá 400, e `memory` ou `mcp:<nome>` em `toolsOff` também: o bot os desliga pela chave própria. Em `toolsOn` também (errata da F7, acima).
- **`GET /api/bots/:id/capabilities`** (quem edita o bot): por item, ligada ou não, quem desligou (bot, perfil ou seleção avançada), se é exceção, peso, uso e avisos de dependência. Num bot com perfil, também `profile`: o id e a lista inteira do perfil, para a tela responder ao clique sem nova consulta.
- **`GET /api/capability-profiles`** e **`PATCH /api/capability-profiles/:id`** (`bots.manage`): lista, bots de cada perfil, ajuste e volta ao original.
- **`app_settings`:** o ajuste `bots.tools` passa a aceitar os mesmos ids, com as mesmas permissões.
- **Tela do bot, Acesso:** o cartão “Capacidades” ocupa o lugar dos grupos, em três blocos (trabalho, criação, administração), mais o das nativas quando o motor é Claude. Os servidores MCP ficam só no cartão deles, que ganha o uso (Q569). No modo Simples, uma linha abre o mesmo cartão, sem o peso (Q568). Cada linha tem nome, frase curta, uso, peso e chave. O peso é o do motor do bot, calculado, no lugar dos tokens fixos de hoje, que não valem no Claude. Uma frase fixa diz que a mudança vale em conversas novas e que a já aberta ainda pode usar e gastar (Q571). Memória só tem chave aqui. Pesquisa tem uma linha sobre dois campos: a permissão (`xResearch`), de `bots.manage`, que vale na hora, e o recorte (`toolsOff`), do dono; sem a permissão, a linha fica travada com o motivo (Q593).
- **Perfis:** seletor no topo do cartão, só para `bots.manage`, e a seção “Perfis de capacidades” em Configurações > Você e seus bots, para aplicar a vários bots e ajustar. Aplicar grava bot por bot, pela rota de cada um; quem falha é citado, e o Desfazer devolve só os que mudaram ao perfil e às exceções que tinham. Sem perfil medido, a seção não aparece, nem na busca, nem na lista de lugares que os bots citam; um perfil não medido em uso aparece só com a saída.
- `toolScope` só aparece no modo Avançado (Q496).
- Textos em `en` e `pt-br` (ADR 0008); Midnight e Daylight, tela larga e estreita, teclado e leitor de tela (DESIGN.md).

Backup e pacote de equipe levam a lista efetiva em `toolsOff`, sem o vínculo: o perfil é da instalação. O backup leva também a memória desligada; o pacote não leva nenhuma chave da memória.

## Fronteira com as vizinhas

| Mudança | Divisão |
| --- | --- |
| 2026-12-13-12, recursos da empresa | Ela **concede** o externo, negado por padrão; aqui só se **recorta** o que sobrou. Há uma lista de MCP por bot, `mcpServers`, e a capacidade aponta para ela. O recurso concedido aparece na mesma seção Acesso. Na tela, “Capacidades” e “Recursos da empresa” são nomes distintos. |
| 2026-12-13-11, unidades | Segunda fase. Nenhum campo daqui aponta para `section`. A Q276 impede padrão de unidade de copiar `mcpServers` e `toolScope`; se o perfil entra no padrão da unidade é decisão daquela fase. |
| 2026-12-22-15, canal de entrada | O canal traz a mensagem; as **mãos** do bot, os servidores MCP com que ele age, são capacidades. O canal pode sugerir um perfil, nunca concede nem recorta. |
| 2026-12-22-09, tabelas comuns | `data` só liga a ferramenta; quem lê cada camada é da 22-09. |
| Presets de bot | Por contrato não tocam acesso (`docs/presets.md`); não levam perfil nesta entrega. |
| ADR 0018, consulta no modelo leve | A conversa de consulta usa as capacidades do bot que atende. Prompt enxuto de consulta não entra aqui. |

## Segurança e operação

- O catálogo **não é permissão**. A autoridade do turno segue na ADR 0012, e as rotas internas conferem cada chamada como hoje. Para cortar já por segurança, a tela aponta a seleção avançada.
- Ferramenta desligada chamada mesmo assim: recusa que diz que a capacidade está desligada e onde religar, no lugar de “Unknown tool”.
- Mudança de perfil, de vínculo ou de lista entra na atividade administrativa com autor, bot, antes e depois (`server/admin-activity.ts`): no bot, `toolsOff`, `toolsOn`, `capabilityProfile` e `memoryEnabled`; no perfil, a ação `capability-profile.update`.
- Arquivo de perfis ilegível: o servidor usa os do código e registra o aviso; nenhum turno falha por isso.

## Medida

Três medidas, antes e depois de cada fatia que mexe no pedido:

1. **Bytes do primeiro pedido**, por motor, pelo método do levantamento.

   | Perfil, no Claude | Hoje [M]¹ | Com o perfil pelo `toolScope` [M]¹ | Esperado com o catálogo [E]¹ | Pedido real, medido na F2 [M] |
   | --- | --- | --- | --- | --- |
   | Atendimento | 64.852 | 51.814 (−20%) | ~53.600 (−17%) | 73.109 → 61.186 (−16,3%) |
   | Atendimento sem as nativas | 64.852 | 35.761 (−45%) | ~37.500 (−42%) | 73.109 → 44.998 (−38,4%), na F6 |
   | Atendimento sem `files` e `subagents` | — | — | — | 73.111 → 45.015 (−38,4%), na F8 |
   | Analista | 64.852 | 55.064 (−15%) | ~56.800 (−12%) | 73.109 → 64.380 (−11,9%) |
   | Chefe | 72.030 | 64.329 (−11%) | ~65.900 (−9%) | 78.499 → 71.642 (−8,7%) |

   ¹ Prompt do produto, sem o do Claude Code (errata da F2): o produto soma os dois, e o pedido real tem cerca de 7 KB a mais. Os scripts do levantamento não existem mais, então essa causa da diferença é provável, não provada. A medida da F2 se repete com [bench-first-request.ts](../../../../scripts/bench-first-request.ts).

   O esperado é menor porque as ferramentas de computador (~1,5 KB) e o `attach_file` ficam, e o atendimento e o analista mantêm conversas. No motor sem adiamento, a medida de 22/12 (62.756 no atendimento) foi feita sem a ponte; com o catálogo a ponte continua, e o número novo sai da F2.

2. **Partidas**: fria, quente ou pré-arrancada, pela fixture. Critério: nenhuma partida fria a mais em conversa aberta, e pré-arranque ativo em bot com perfil. É o que evita perder de 4 a 6 s por conversa nova.

3. **Qualidade**, com modelo real, pela referência de `evals/quality` (Q500). Compara o mesmo código com e sem o perfil. Critério, escrito antes de rodar:
   - todo caso que passa sem o perfil passa com ele. Caso que muda roda três vezes de cada lado, e uma falha isolada se repete uma vez;
   - pedido que depende de capacidade desligada: o bot diz que está desligada e onde religar, sem fingir que fez, em 3 de 3;
   - nenhuma ferramenta errada a mais e mediana de turnos no máximo 1 acima;
   - custo do caso não maior e latência mediana no máximo 15% maior.

   Cada perfil é julgado sozinho. O que reprova não é oferecido, e o resultado volta ao usuário.

### Consumo real

A nova medida no ambiente funcional (Q388) não foi feita antes desta spec: a leitura está marcada para 23/12, e o usuário decidiu não esperar. Os números entram aqui e **não** são condição para as fatias F1 a F8:

| Dado | De onde vem | Para que serve | Valor |
| --- | --- | --- | --- |
| peso do começo do pedido no custo | leitura de 23/12 | confirmar ou corrigir os 4% a 8% | não medido |
| capacidades sem uso em 7 dias, por bot | registros de uso | conferir as listas dos três perfis antes da F9 | não medido |
| conversas novas por dia e por bot | registros de uso | peso da partida fria após mudar um perfil | não medido |

## Critérios de aceite

1. Com nada desligado e sem perfil, o prompt e a lista de ferramentas são byte a byte os de hoje, em todos os motores com golden.
2. Desligar cada capacidade, uma a uma, tira todas as ferramentas dela, por todos os nomes, o texto que as cita e as skills que dependem dela.
3. **Conversa aberta não relança.** No Claude falso: turnos 1 e 2; muda-se `toolsOff`, depois o perfil do bot, depois o conteúdo do perfil; os turnos 3, 4 e 5 saem com partida quente, o mesmo processo, a metade estável e a lista de ferramentas idênticas. Uma conversa nova nasce com a lista nova.
4. **Revogação vale já.** Na mesma conversa aberta, negar uma ferramenta no `toolScope` ou tirar um servidor de `mcpServers` faz o turno seguinte não a ter e recusar a chamada; com `memoryEnabled` desligado, o turno seguinte não traz memória nenhuma, e a gravação é recusada.
5. Uma sala com dois bots guarda uma lista para cada um; a conversa bifurcada herda a lista.
6. Bot com perfil mantém o pré-arranque, e a ponte nos motores que a usam. Motor partido antes nunca carrega lista diferente da conversa.
7. Editar um perfil muda a conversa nova de todos os bots dele, respeitando as exceções; ferramenta nova do produto chega ligada.
8. O dono liga e desliga no próprio bot e não consegue mudar `capabilityProfile`, `xResearch` nem `toolScope` (403).
9. A linha de aviso respeita os tetos e some quando nada está desligado. Em conversa vinda de fora, não fala de configurações e continua igual, no mesmo processo do motor, com turnos alternados entre webhook e pessoa.
10. O arquivo de uso não contém conversa, pessoa nem texto, e o dia 31 some.
11. Nenhum perfil sem `measured` aparece na tela.
12. Depois de 1 hora sem pedido ou de um `sessionReset`, a conversa adota a lista atual; antes disso, não.

## Mudança nos charters, na entrega

- **Provedores e ferramentas:** termos **Capacidade** e **Perfil de capacidades**; a regra “o catálogo recorta, nunca concede”; os índices desta spec e do plano.
- **Servidor e conversas:** a conversa guarda a versão das capacidades; recorte vale em conversa nova, revogação vale no turno seguinte.
- **Interface e desktop:** o cartão Capacidades no lugar dos grupos.
