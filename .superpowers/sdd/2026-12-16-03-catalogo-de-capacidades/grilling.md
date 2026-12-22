# Grilling — consumo de tokens e catálogo de capacidades dos bots (2026-12-21)

**Pedido do usuário (21/12):** "Precisamos analisar como que o DmzBot utiliza os tokens quais são as estratégias do projeto para economia de tokens, precisamos identificar quais são as lacunas e os fluxos que mais consomem tokens, além disso preciso da autonomia para que tenhamos a possibilidade de disponibilizar para os bots somente as ferramentas necessarias por meio de um catalogo onde será possivel definir por bot, equipe ou departamento quais ferramentas, skills ou até mesmo ambiente que aqueles bots vão ter acesso, analise de forma crítica e imparcial a minha solução proposta para a eficiência de uso dos bots e qualidade de respostas e analisas dos loops de agentes. além disso analise as mudanças abertas para ver se não possuem nenhum tipo de solução parecida proposta para não haver conflito documental no planejamento."

**Mudanças relacionadas:** 2026-12-16-03 (casa do catálogo), 2026-12-16-04, 2026-12-13-11, 2026-12-13-12, 2026-12-14-02, 2026-12-16-01, 2026-12-16-02 (descartada), 2026-12-17-18; abertas por este grilling: 2026-12-21-08 a 2026-12-21-15.

**Recomendações:** todas aceitas (Q381–Q391: "Todas opções recomendadas"; Q392–Q396: "Todas recomendações").

## Fatos levantados

Cinco varreduras só de leitura em sessões separadas (Sonnet 5.5, esforço médio), sobre a `main` em `afeef9f2f3`, e leitura autorizada dos registros de uso do ambiente funcional ("Pode ler sim", 21/12). Os dados reais (15 a 21/12) são todos de antes da 2026-12-16-01, que o ambiente só recebeu em 21/12. Marcas: medido, estimado (bytes/4 ≈ tokens), lido no código.

**Consumo real (funcional, 15–21/12, Claude Sonnet quase todo):**
- 143,8M tokens de entrada, 89% lidos do cache; turnos disparados por bot 57,5%, pessoa 29,2%, rotina 12,9%, tarefas internas 0,4%.
- Custo ponderado: escrita de cache 70%, saída 17% (raciocínio ~28% da saída), leitura 13%.
- 49% dos turnos abrem sessão nova, quase todos conversa nova de delegação ou rotina (desenho atual); a causa evitável é o relançamento por "spawn contract changed" (prompt estável mudou no meio da conversa): 30 turnos, 1,8M tokens escritos, de 40 a 74 mil por vez.
- As 10 maiores cadeias entre bots somam 32% da entrada; a maior teve 55 turnos e 13,6M tokens (dois chefes indo e voltando). Pedido de pessoa sem cadeia: resposta em 9 s (mediana); com cadeia: 100 s (mediana), 716 s (p90), 4.169 s (máx.).
- Uma rotina de 15 em 15 minutos responde sozinha por ~10% da entrada.
- Parte fixa ~27 mil tokens por chamada (52% das leituras); prompt estável do DmzBot ~26,6 KB; diretório de departamentos ~13,5 KB numa amostra de 2 bots.
- Ferramentas MCP disponíveis × usadas: 115 a 172 por bot, 0 a 35 usadas; os nomes adiados custam ~1% da entrada. ToolSearch: 169 chamadas só de busca (7M relidos), 1,3% do tempo.
- Turnos de bot sem nenhuma ferramenta: 18% do custo de bot, todos no Sonnet.
- Partida fria: 4 a 6 s antes da 1ª chamada ao modelo; o tempo até o 1º token é igual ao do processo quente. Cache de 1 h na assinatura.
- Lacunas de observabilidade: DeepSeek grava 0 tokens; definições de ferramenta, skills injetadas e bytes por seção não são registrados; 31% da entrada do Claude sem log nativo; nenhuma medida de qualidade.

**Código (`afeef9f2f3`):**
- Claude: `ENABLE_TOOL_SEARCH` adia as ferramentas MCP e poupa ~82 KB por chamada (capturado da CLI contra servidor falso); o peso que sobra é texto do prompt e nativas (~15 KB). Motores sem adiamento recebem o catálogo `agents` inteiro (52 a 80 KB).
- `toolScope.deny` tira a ferramenta, mas o prompt continua mandando usá-la (provado com `trigger` e `memory_update`). Desligar navegador, grupos e memória reduz o prompt estável em até 34%.
- Qualquer `toolScope` desliga o pré-arranque (`server/engine-prestart.ts:107-111`) e a ponte `find_tool`/`use_tool` (`server/agents-bridge-switch.ts`); `deny native:` quebra o turno de bot Claude ou Codex (`shared/tool-scope-support.ts`), o que a 2026-12-16-04 resolve no Claude.
- Skills embutidas valem para todos os bots, disparam por substring (`server/skill-library.ts`), em sala pela janela inteira, e são reinjetadas inteiras (até 13,6 KB) a cada reaparição.
- Sala: as últimas 30 mensagens sem teto de bytes; no Claude o mesmo bot em turnos seguidos recebe a janela por cima da sessão quente (provado em `server/room-sessions.e2e.test.ts`).
- Delegação pedida por pessoa não tem teto total de turnos: `renew()` zera os orçamentos (`server/runtime/runtime.ts`); o teto de 300 vale só sem pessoa. Teto de uso: nenhum por padrão.
- Turno disparado por bot monta o mesmo prompt de um turno de pessoa (~40 seções).
- Modelo rápido e decisor de esforço só valem para turno de pessoa; modelo e esforço entram na chave do processo, então trocar a cada turno relança a CLI e perde o cache.
- O diretório de departamentos (`server/section-context.ts:419-480`) fica na parte estável e na chave do processo, sem teto: qualquer bot criado, renomeado ou movido relança e reescreve o prompt de quem o vê.
- Por bot já existem `toolScope`, `toolsOff`, `mcpServers`, skills, navegador, computador, rede e motor; não há catálogo, perfil, unidade nem herança de ferramentas (`section` herda só skills ao vivo).

**Documentos:**
- O descarte da 2026-12-16-02 e o plano aprovado da 2026-12-16-04 (16/12) existiam só na `main` local; vêm para a `main` publicada nesta mudança de registro.
- A 2026-12-16-03 é a casa do catálogo de ferramentas e perfis; a 2026-12-13-12 trata da concessão de recursos externos, negada por padrão (Q262 a separou); a 2026-12-13-11 traz as unidades, sem código.
- Nenhuma mudança aberta tratava de teto de cadeia pedida por pessoa, janela de sala, gatilho e reinjeção de skills, prompt coerente com a seleção, observabilidade por ferramenta, skill e seção, estabilidade do cache ou modelo por tipo de turno.

## Decisões

| Q | Decisão |
| --- | --- |
| Q381 | Ordem dos objetivos: (a) não estourar o limite da assinatura e baixar o custo; (b) qualidade das respostas; (c) governança, que vem pela 2026-12-13-11 e pela 2026-12-13-12. |
| Q382 | Claude por assinatura é o motor principal; o catálogo vale em todos os motores e o ganho se mede por motor. |
| Q383 | O catálogo é de **capacidades**: cada item liga ou desliga junto a ferramenta, o texto do prompt que a ensina, as skills relacionadas e os servidores MCP. |
| Q384 | O catálogo e os perfis só recortam o que o bot já pode; nunca concedem. A concessão de recursos externos fica na 2026-12-13-12 e a autoridade do turno na ADR 0012. |
| Q385 | "Ambiente" (computador, caixa, rede, navegador) fica fora do catálogo, com as permissões e os documentos atuais. |
| Q386 | A proposta entra estendendo a 2026-12-16-03, sem a dependência da 2026-12-16-02; a 2026-12-13-12 fica intacta; a herança por equipe ou departamento é segunda fase, depois da 2026-12-13-11. |
| Q387 | Abrir como mudanças próprias: (a) loops, feature (2026-12-21-13); (b) skills, ajuste (2026-12-21-08); (c) prompt coerente com a seleção, correção (2026-12-21-09); (d) medição, ajuste (2026-12-21-10). |
| Q388 | Depois da (d), medir de novo no ambiente funcional, já com a 2026-12-16-01, antes da spec do catálogo; (b) e (c) não esperam a medição. |
| Q389 | Primeiro, um PR só de documentos traz o descarte da 2026-12-16-02 e o plano da 2026-12-16-04 e tira da 2026-12-16-03 a dependência da 16-02. |
| Q390 | A 2026-12-16-04 executa logo depois desse PR, numa executora própria. |
| Q391 | A rotina de 15 em 15 minutos é intencional e fica; a (a) avalia uma checagem sem modelo antes de abrir turno. |
| Q392 | Frente (e) em duas mudanças: (e1) diretório de departamentos só com o próprio e uma linha por departamento, fora da chave do processo, ajuste rápido (2026-12-21-11); (e2) reaproveitar conversa nas delegações e reduzir a escrita de cache em sessão nova (2026-12-21-12), trilha confirmada no plano curto. |
| Q393 | Frente (f), feature (2026-12-21-14): modelo e esforço por tipo de turno **fixos por conversa**, nunca trocados turno a turno; consulta entre bots e rotina podem nascer com modelo ou esforço menor; `coordinate_bots` ganha como pedir; consulta entre bots com prompt enxuto. |
| Q394 | Referência de qualidade (2026-12-21-15): conjunto pequeno de tarefas por tipo de bot, rodado com modelo real antes e depois de cada corte de (a), (f) e do catálogo; autorização explícita do usuário a cada rodada. |
| Q395 | A spec da 2026-12-16-03 exige: o catálogo não desliga o pré-arranque nem a ponte (muda o comportamento atual do `toolScope`); é estável por bot; mudar um perfil vale em conversa nova, sem relançar as conversas em andamento; pré-carrega o que o bot usa. |
| Q396 | Ordem: 1) PR de documentos; 2) em paralelo, (c) 2026-12-21-09, (b) 2026-12-21-08, (e1) 2026-12-21-11 e 2026-12-16-04; 3) (d) 2026-12-21-10 e um dia de uso real no funcional; 4) referência de qualidade 2026-12-21-15; 5) (a) 2026-12-21-13 e (f) 2026-12-21-14, cada uma com grilling próprio; 6) (e2) 2026-12-21-12; 7) 2026-12-16-03, com unidade depois da 2026-12-13-11. |

## Fora do escopo

- "Ambiente" no catálogo (Q385).
- Concessão de recursos externos e "negado por padrão" para ferramentas próprias: segue a 2026-12-13-12 (Q262, Q263).
- Um bot configurar as ferramentas de outro (2026-12-16-02, descartada).
- Trocar modelo ou esforço a cada turno (Q393).
- Mudar a rotina de 15 minutos do ambiente funcional (Q391).
- As perguntas de desenho do catálogo (teto ou padrão por unidade, se "equipe" é a unidade da 13-11, se o bot sabe da capacidade escondida, quem edita perfis, sugestões pelo uso) ficam para o grilling da 2026-12-16-03 na vez dela; as de loops e de modelo por turno, para o grilling da 2026-12-21-13 e da 2026-12-21-14.

## Confirmação

2026-12-21: "Todas opções recomendadas" (Q381–Q391) e "Todas recomendações" (Q392–Q396, com a ordem e os próximos passos: registrar no `decisions.md`, abrir as linhas no índice neste PR, arquivar as varreduras e trazer o plano curto de cada mudança rápida).

# Rodada de 22/12 — desenho do catálogo (Q490–Q500)

**Pedido do usuário (22/12):** "2026-12-16-03 quero colocar essa como necessidade".

**Recomendações:** todas aceitas ("Restante todas recomendações", em resposta à lista de pendentes com a recomendação de cada uma).

## Fatos levantados em 22/12

Levantamento só de leitura sobre a `main` em `2815f3e924`, na fixture isolada, com motor falso e a CLI do Claude contra um servidor falso. Nenhum modelo real; nada lido do ambiente funcional.

- **Primeiro pedido de um bot padrão:** 64.852 bytes no Claude; 85.146 num modelo local com a ponte; 125.239 num motor sem adiamento e sem a ponte (medido).
- **Perfis no Claude:** atendimento −20% sem tocar nas nativas e −45% sem elas; analista −15%; Chefe −11% (medido).
- **Custo no Claude:** economia de 4% a 8%, limite de cima (estimado). O argumento principal é qualidade, não medida, e os motores sem adiamento, onde o atendimento cai cerca de 50% contra a base remota.
- **Toda chave que muda o pedido relança a conversa aberta** no turno seguinte (medido), o contrário da Q395.
- **O `toolScope` não serve de base:** desliga o pré-arranque e a ponte (lido); num modelo local, negar um item aumenta o pedido de 31 a 41 KB (medido).
- **O índice de skills não acompanha** o que se desliga (medido).
- **O uso por bot** é guardado sem tela, sem nativas e sem contagem por período (lido).

## Decisões de 22/12

| Q | Decisão |
| --- | --- |
| Q490 | Primeira entrega: catálogo, escolha por bot e perfis por papel. Sugestões pelo uso ficam para a segunda; a primeira já mostra o uso ao lado de cada capacidade. |
| Q491 | Perfis são criados e aplicados por quem gerencia bots (`bots.manage`). O dono liga e desliga capacidades do próprio bot, como já faz com os grupos, nunca além do que o bot já pode. |
| Q492 | O bot recebe uma linha curta com os nomes das capacidades desligadas e onde religar (~250 bytes). |
| Q493 | Bots de hoje e novos continuam com tudo ligado; perfil é escolha de quem administra, sem corte automático nesta entrega. |
| Q494 | Perfil é vínculo vivo: editá-lo vale para todos os bots dele em conversa nova, com exceções por bot. |
| Q495 | Poucos itens grandes (memória, dados, automações, coordenação entre bots, páginas e apps, voz, cada servidor MCP como um item), não uma chave por ferramenta; a lista exata sai do levantamento. |
| Q496 | O catálogo substitui os grupos de ferramentas da tela do bot; a seleção em texto livre fica só no modo Avançado. |
| Q497 | As nativas do Claude entram como três capacidades (terminal e arquivos, web, subagentes). Nenhum perfil corta terminal e arquivos sem dizer o que se perde, e só depois de medir a qualidade. |
| Q498 | O perfil pode sugerir desligar o navegador, com a pessoa confirmando na chave que já existe; o navegador não vira item do catálogo (Q385 mantida). |
| Q499 | O perfil guarda só o que está desligado: ferramenta nova chega ligada. Não existe “aplicar agora” em conversa aberta. |
| Q500 | Entrega enxuta: capacidades, três perfis, uso visível e conversa que guarda a sua versão. Os perfis só são oferecidos depois de passar pela referência de qualidade com modelo real, dentro da verba de qualidade (US$ 50 por dia). |

A Q388 pedia nova medida no ambiente funcional antes da spec. Ela não foi feita: a leitura está marcada para 23/12, e o usuário decidiu não esperar. A spec reserva o lugar dos números.

## Perguntas que a spec abriu

Respondidas pelo usuário em 22/12: "Todas recomendações", em resposta à lista com a recomendação de cada uma.

| Q | Pergunta | Recomendação | Resposta |
| --- | --- | --- | --- |
| Q531 | Quando uma conversa que nunca termina (sala, principal, webhook) recebe a mudança? | Quando a sessão do motor recomeça por outro motivo ou após 1 hora parada, com o cache vencido | Aceita; ajusta a Q395 e a Q499 |
| Q532 | A primeira entrega permite criar perfis livres? | Não: aplicar e ajustar os três; criar fica para a segunda | Aceita |
| Q533 | O dono pode religar no próprio bot o que o perfil desligou? | Sim, como exceção visível a quem gerencia bots | Aceita |
| Q534 | Perfil aprovado e depois ajustado exige nova rodada? | Não: vale com a marca “alterado, não medido” | Aceita |

## Fora do escopo da primeira entrega

- Sugestões pelo uso (Q490) e corte automático (Q493).
- Navegador, computador, caixa e rede como itens (Q385, Q498).
- Perfil por unidade ou departamento, depois da 2026-12-13-11 (Q386).

## Confirmação de 22/12

2026-12-22: "Restante todas recomendações" (Q490–Q500) e "Todas recomendações" (Q531–Q534).

2026-12-22, spec e plano: "Aprovo", em resposta a "Aprovar a spec e o plano do catálogo de capacidades (PR #256) e começar a fatia 1".
