# Ledger 2026-12-16-03, catálogo de capacidades do bot

[Spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-22-catalogo-de-capacidades.md) · [Plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-22-catalogo-de-capacidades.md) · [grilling](grilling.md) · sem ADR ([motivo](../../../docs/changes/registro/2026-12-16-03.md#sem-adr))

Branch: `dev/2026-12-16-03-f5-tela-b` · PR: a abrir · CI: sem execução

## Estado

Dez fatias, um PR cada. Documentos na `main` pelo [PR #256](https://github.com/XxxPhEnOmxxX/DmzBot/pull/256). F1 na `main` pelo [PR #258](https://github.com/XxxPhEnOmxxX/DmzBot/pull/258). F2 na `main` pelo [PR #264](https://github.com/XxxPhEnOmxxX/DmzBot/pull/264). F3 e F4 na `main` pelo [PR #290](https://github.com/XxxPhEnOmxxX/DmzBot/pull/290). F5 em andamento.

## Tarefas

| Tarefa | Commit | Teste que falhou primeiro |
| --- | --- | --- |
| F1 catálogo, ferramentas e API | `696a60fa6e` | `shared/capabilities.test.ts` (módulo ausente); `agents-tool-groups.test.ts`: 4 vermelhos com o catálogo só de dados (nenhuma ferramenta colocada, nada cortado, recusa ausente); `shared/tool-groups.test.ts` (2), `server/tool-groups.test.ts`, `bot-patch.test.ts` (400 em vez de 200), `share.test.ts` (id descartado), `app-settings/host.test.ts` (`bots.tools` apagava o id novo), `ToolGroupsCard.test.ts` (`toolsOffAfter` ausente) |
| F2 texto, índice de skills e linha de aviso | `5f17b94d26` | 18 vermelhos: `tool-scope-prompt.test.ts` (9: o texto citava a ferramenta desligada em 8 capacidades), `tool-groups.test.ts` (4: linha de 342 B com quatro nomes), `skill-on-demand.test.ts` (2) e `routes/skill-read.test.ts` (índice, corpo e leitura ignoravam o que estava desligado), `agents-tool-groups.test.ts` (texto da recusa), `tool-groups.e2e.test.ts` (texto da linha) |
| F5 tela do bot | `94f821397e`, `490dc0f57a`, `c43e2a5a6e` | rota, pesos e cartão (módulos ausentes); respostas do usuário, 11 vermelhos: `CapabilitiesCard.dom.test.ts` (5), `tool-groups.test.ts` (2), `app-settings/host.test.ts` (2), `bot-capabilities.test.ts` e `agents-tool-groups.test.ts` |
| F7 perfis no servidor | `1ce86b51aa` | `capability-profiles.test.ts` e `routes/capability-profiles.test.ts` (módulos ausentes); 9 vermelhos em `bot-patch`, `bot-access`, `admin-activity`, `bot-capabilities`, `bot-safety-digest`, `conversation-capabilities`, `team-backup` e `app-settings/host`; `capability-profiles.e2e.test.ts` (a conversa nova ainda tinha `trigger`) e `capability-profiles-access.e2e.test.ts` (rota ausente) |
| F4 uso diário por capacidade | `ec18dafb37` | 15 vermelhos com o módulo vazio: `capability-usage.test.ts` (13), `drivers/codex-capability-usage.test.ts` (a ponte contava como `use_tool`) e `capability-usage.e2e.test.ts` |

## Decisões de execução da F1

- **Catálogo no pacote:** `packages/phone-protocol/src/capabilities.ts`; `shared/capabilities.ts` só reexporta, como já faz `shared/tool-groups.ts`.
- **`meetings`:** saiu do cartão Ferramentas do bot, com os textos. O cartão deixa de reenviar o valor salvo, que a API agora recusa. É a única mudança em `src/`.
- **`bots.tools`:** segue com os quatro grupos e preserva o que mais estiver desligado no bot. O plano não previa que a regravação apagaria os ids novos.
- **Recusa:** fica em `server/drivers/agents-mcp.ts`, antes de `agents-call.ts`. Ferramenta que o bot nunca teve continua `Unknown tool`.
- **Linha do prompt:** a de hoje passa a nomear os ids novos. O texto curto e os tetos são da F2.
- **`server/engine-images.ts` e `server/package-import.ts`:** não mudaram. Desligar `images` já tirava as ferramentas nativas de imagem e vídeo do motor; o pacote filtra por `isToolGroup`, que agora conhece os ids novos.

## Decisões de execução da F2

- **Memória:** `memoryEnabled: false` conta como capacidade desligada, no texto e na linha de aviso. `xResearch` não conta: é permissão, desligada por padrão.
- **Linha e recusa sem tela:** até a F5 dizem só que está desligado e que quem gerencia o bot pode religar.
- **`wrap-api` precisa de `setup`:** desvio da tabela da spec, com errata nela. A skill instala o servidor que cria com `mcp_server`; sem `setup`, não se completa.
- **Cinco partes entram no filtro:** `memory-rules`, `memory`, `recent`, `mcp` e `automation-reply`, só no texto do produto. O bot com `toolScope` também deixa de receber esses trechos.
- **`skill_read`:** a leitura saiu de `server/skill-library.ts`, que passaria de 1.000 linhas, para `server/bundled-skill-read.ts`.
- **Medida:** a tabela da spec, no Claude, é cerca de 7 KB menor que o pedido real em todas as linhas. Tudo indica que o levantamento trocou o prompt do Claude Code pelo do DmzBot, em vez de somar os dois, como o produto faz. Medidos do mesmo modo, os perfis ficam a até 2% da spec. A spec tem a errata. O script fica em [bench-first-request.ts](../../../scripts/bench-first-request.ts), para a F9 repetir o método.
- **Limite:** a descrição de uma ferramenta ligada ainda pode citar uma desligada. Não foi mexida, por causa dos goldens.

## Decisões de execução da F4

- **Gravação:** 2 s depois da chamada, assíncrona, um bot por vez, sem `fsync`; só o bot que mudou vira texto de novo. Uma queda perde os últimos segundos. O arquivo é lido uma vez, na partida do servidor.
- **`since`:** um dia por arquivo, para a tela dizer desde quando conta.
- **`mcp:<nome>`:** contado por dia, com o nome da configuração, até 50 servidores por bot. O excedente não conta e gera um aviso no log, uma vez por bot.
- **`refused`:** chamada recusada porque a capacidade está desligada não é uso e fica em número próprio. A recusa é reconhecida pelo texto de `turnedOffText` numa chamada que falhou.
- **Chamada que não rodou:** quando o motor ou o servidor responde que a ferramenta não existe, não conta em nenhum dos dois.
- **Codex:** a contagem passou do início para o fim da chamada, porque a recusa só aparece no fim. A ponte passa a contar a ferramenta que rodou, também no `tool-usage.json`, que antes guardava `use_tool`. Chamada interrompida deixa de contar, como já era nos outros motores.
- **Limites:** ferramentas usadas dentro de um subagente do Claude não geram passo no servidor, então contam só em Subagentes. Motor que não informa o servidor no nome do passo não é contado, como já ocorre no `tool-usage.json`; não foi conferido motor por motor. As nativas são reconhecidas pelo nome exato que o Claude usa.
- **Achado, sem mexer:** `tool-usage.json` não apaga o bot excluído, e grava de forma síncrona com `fsync`.

## Decisões de execução da F3

Em duas etapas: o módulo primeiro, a ligação em `server/index.ts` depois. Escrita primeiro sobre a fatia 5 da 2026-12-22-01, foi separada dela em 23/12 e não usa nada seu. As duas mudam três linhas em comum no index (`beginMemoryTurn` no turno direto e na sala, e `roomMemoryOpts`): quem juntar as duas mantém nelas `asked.memoryEnabled`.

- **Bifurcação:** a spec se contradizia, porque o primeiro turno da bifurcada sempre é um `sessionReset`. Esse envio herda a lista da original e ignora o reinício; a spec foi corrigida.
- **Sala:** o reinício só era decidido no despacho, com as ferramentas já montadas. `resetDue` (`server/room-context.ts`) responde antes, sem consumir.
- **Uma hora:** conta do fim do último pedido, para um turno longo não vencer a lista.
- **Memória desligada em conversa aberta:** `memory_update` é recusada na hora; o texto da memória fica, e o diário segue a lista da conversa, para registrar o que o bot gravar por arquivo. Impedir também essa gravação está em aberto com o usuário; o lugar natural é a fatia 5 da 2026-12-22-01 (pasta de memória só leitura por turno).
- **`server/tool-groups.e2e.test.ts`:** esperava efeito no turno seguinte da mesma conversa; passa a abrir uma conversa por mudança.
- **Pré-arranque:** `engine-prestart.test.ts` já cobria o `shape` diferente, que lá é injetado; a guarda da lista fica ponta a ponta, em `server/conversation-capabilities-prestart.e2e.test.ts`. Sem a lista no `shape`, ele falha: a conversa nova partia com a lista da antiga.
- **Ligação:** `agentsIntegration` e `dataIntegration` recebem o bot com a lista da conversa em vez do id, então montar o turno sem ela não compila. A gravação ocorre no envio ao motor, dentro da chamada que o faz.
- **Fim da bifurcação:** a herança vale até o bot ter um turno próprio na bifurcada (`forkOrigin`). Sem isso, uma bifurcada podada depois de 24 horas voltaria a herdar.
- **`skill_read` num turno longo:** responde pela lista do turno em curso, mesmo passada a hora.
- **Prévia do prompt:** mostra a lista atual do bot, a que uma conversa nova recebe.
- **Custo no turno:** decidir e anotar a lista leva no p97 até 0,06 ms (sala bifurcada com 5.000 mensagens: 0,33 ms), com 50 e com 1.000 conversas no arquivo. Nenhuma escrita síncrona, nem no primeiro envio.
- **Reinícios de motor:** três mudanças de `toolsOff` com a conversa aberta davam três reinícios na F4 e dão zero aqui; a conversa nova parte uma vez, como antes.
- **Bytes:** com nada desligado, o prompt é o mesmo da F4, comparado com `bench-first-request.ts … text` sem ids e hora; guarda em `conversation-capabilities.test.ts`.

## Decisões de execução da F5

Primeiro o servidor e o cartão; depois das respostas do usuário ([Q568 a Q574 e Q593](../../../docs/changes/registro/2026-12-16-03.md#decisões)), o resto da tela, o aviso ao bot e o `bots.tools`.

- **Rota:** `GET /api/bots/:id/capabilities`, para o dono do bot e `bots.manage`, como as vizinhas. Lista o que o bot poderia ter neste servidor e o que está desligado. As nativas do Claude ficam para a F6.
- **Peso:** o prompt é montado uma vez, com tudo ligado, e cortado uma vez por capacidade. As definições contam como o motor as recebe: inteiras; no Claude com busca de ferramentas e na ponte, só os nomes das que ficam sob demanda. Tokens são bytes ÷ 4.
- **Custo da rota:** p50 de 24 ms e p97 de 36 ms na fixture, com HTTP; a prévia do prompt sozinha leva 12 e 22 ms, e uma rota vazia, 5 e 14 ms. Só roda ao abrir a tela.
- **Cartão:** `CapabilitiesCard` entra no lugar de `ToolGroupsCard`, em Acesso, com a aparência dos cartões vizinhos. O aviso do que se perde sai do estado das chaves na tela, sem nova consulta; por isso a rota não manda mais `weakens`. Se o uso não carrega, ficam as chaves que a página conhece: Memória, os grupos do servidor e o que está desligado.
- **Pesquisa, uma linha sobre dois campos:** quem gerencia bots muda `xResearch`; ao religar, limpa também o recorte, para a chave nunca ligar sem efeito. O dono muda `toolsOff`. A linha aparece mesmo sem chave paga, porque leva ao cadastro. `capabilitiesOff` continua sem contar `xResearch`: a permissão vale na hora e não entra na lista que a conversa guarda. O aviso ao bot e a rota contam (`capabilitiesWithout`).
- **Pesquisa pelo `app_settings`:** os dois campos seguem separados, porque só um exige gerenciar bots. Religar um deles diz quem continua sem pesquisa pelo outro.
- **Memória:** a chave trava enquanto o bot trabalha, com o motivo, porque o servidor recusa a mudança. A seção Memória diz que está desligada e onde religar.
- **Uso dos servidores MCP:** no cartão deles, pela mesma rota; os dois cartões abertos juntos fazem uma consulta só.
- **`bots.tools`:** aceita todas as capacidades com chave em `toolsOff`. Memória e a permissão de pesquisa ficam em `bots.settings`.
- **Desfazer da pesquisa:** o defeito achado aqui foi corrigido à parte, na 2026-12-23-26.
- **Conferência na tela:** no app, com a fixture isolada, tema claro. No Avançado, em 1440 e 390 px: Tab passa pelas chaves na ordem da tela, com foco visível, e Espaço e Enter gravam. No Simples, em 1440 px: Enter abre o pop-up, Esc o fecha e o foco volta à linha. O cartão sozinho foi visto nos dois temas, em 900 e 390 px, com pesquisa ligada, travada para o dono e com o uso sem carregar.
- **Aviso ao bot:** nenhum byte com tudo ligado; 170 com uma capacidade desligada, 217 com as quatro medidas e 360 com todas.
- **Pesos fixos:** `TOOL_GROUP_TOKENS` saiu; a tela mostra o peso calculado, com dois algarismos significativos.
- **Seleção avançada:** “restrita” compara cada ferramenta com o `toolScope`. Negar uma ferramenta de várias ações por um só nome a deixa em parte.

## Decisões de execução da F7

- **Onde o perfil entra:** `effective(bot)` soma o perfil ao `toolsOff` antes de tudo; `capabilitiesOff` não mudou. A conversa, a prévia do prompt, o backup e o modelo exportado usam a lista efetiva.
- **O que um perfil aceita:** o mesmo que `toolsOff`, por `parseProfileList`. Quando a F6 liberar as nativas ali, o perfil passa a aceitá-las.
- **Disco:** `capability-profiles.json` é lido uma vez, na partida, e gravado só quando alguém ajusta um perfil. Somar o perfil leva 2 µs.
- **`app_settings`:** `bots.tools` religa o que o perfil desliga gravando a exceção, e o Desfazer a retira. Fora do plano; sem isso, o bot diria que religou e nada mudaria.
- **Backup de equipe:** não levava `toolsOff` nem a memória desligada, e restaurar religava tudo. Passa a levar a lista efetiva.
- **Atividade administrativa:** não registrava `toolsOff`. Passa a registrar os quatro campos do bot e o ajuste do perfil.
- **Pré-arranque:** bot com perfil parte antes. Ajustar o perfil impede partir com a lista antiga (`conversation-capabilities-prestart.e2e.test.ts`).
- **Bytes do primeiro pedido, pelo campo do perfil** (`bench-first-request.ts`, CLI 2.1.357):

  | Perfil | Claude | Sem adiamento, com ponte | Sem adiamento, sem ponte |
  | --- | --- | --- | --- |
  | Atendimento | 73.112 → 61.166 (−16,3%) | 84.682 → 60.672 (−28,4%) | 126.547 → 72.702 (−42,5%) |
  | Analista | 73.112 → 64.357 (−12,0%) | 84.682 → 69.862 (−17,5%) | 126.547 → 86.216 (−31,9%) |
  | Chefe | 78.501 → 71.649 (−8,7%) | 87.834 → 68.049 (−22,5%) | 137.961 → 107.288 (−22,2%) |

- **Latência**, com a VM carregada, sem e com perfil: `GET /capabilities`, p50 de 32,5 e 31,7 ms (180 chamadas de cada); do envio ao arranque do motor falso em conversa nova, p50 de 1.404 e 1.466 ms e p97 de 1.745 e 2.205 ms (18 de cada). Com 18 amostras, a diferença não se distingue do ruído.

## Decisões de execução do cartão com perfil

- **O que a tela precisa saber:** `offBy` diz só “bot” quando o bot e o perfil desligam o mesmo item, e religar mexe nos dois. A rota passou a mandar `profile: {id, off}`: 97 a 121 bytes a mais num bot com perfil, nenhum sem. A lista vem da memória do servidor, sem disco.
- **Religar e desligar:** religar o que o perfil desliga grava a exceção (`toolsOn`); desligar uma exceção devolve o item ao perfil. A permissão da pesquisa manda sobre o perfil.
- **Perfil não medido:** não entra na lista. Num bot já ligado a ele pela API, quem gerencia bots vê o nome, “Não medido” e “Tirar o perfil”.
- **Ajuste:** grava a cada chave, com “Vale para N bots, em conversas novas” e Desfazer na própria linha. O aviso flutuante do app ficaria fora do diálogo, onde o teclado não chega.
- **Leitura que falha num bot com perfil:** só Memória e “Tentar de novo”. Se quem gerencia bots já recebeu a lista dos perfis, as chaves aparecem, porque aí a tela conhece o perfil.
- **Campos apagados:** a tela guardava `capabilityProfile`, `toolsOn` e `toolsOff` que o servidor já tinha tirado do bot. Agora saem com o quadro que não os traz.
- **CI do #303:** dois irmãos com a mesma `key` em `AccessSection.tsx`, desde a F5, e um teste de renderização que respondia `{}` à rota de capacidades e derrubava a tela em silêncio.

## Decisões de execução da F10

- **Aplicar a vários:** um `PATCH /api/bots/:id` por bot, em sequência, sem rota nova. Cada mudança passa pela mesma validação e entra na auditoria com antes e depois. Se um falhar, os outros ficam.
- **Lista de bots:** a que a tela já tem carregada. A seção faz um pedido, o dos perfis, só para quem gerencia bots, e o repete depois de aplicar.
- **O que se perde:** a linha fica no ajuste comum ao cartão e às Configurações: sempre em “Terminal e arquivos”, nas demais só quando desligadas.
- **Busca:** a linha entra no índice só com um perfil medido. O índice também gera a lista de lugares que os bots citam, e sem isso um bot mandaria a pessoa a uma seção que não existe.

## Decisões de execução da F9

- **Julgamento pela letra da spec:** cada critério vale para a lista que vai ao usuário. Quando a Q625 mudou a lista, a comparação já feita como variante valeu, e os casos de capacidade desligada, que só tinham rodado na lista antiga, foram repetidos.
- **Aviso ao bot:** “If asked, one line must say both: it is off and turns back on under…”. O teste fixa o texto e o teto de 127 bytes sem os nomes; o efeito no modelo é da rodada.
- **Conversa vinda de fora:** usa outra frase, que não mudou.
- **Atendimento sem `files`:** a skill própria do bot entra no índice pelo nome e vem por `skill_read` (Q616).
