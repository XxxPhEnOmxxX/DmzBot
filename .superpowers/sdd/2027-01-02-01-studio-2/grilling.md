# Grilling — DmzBot Studio, segunda versão (2027-01-02)

Pedido do usuário (2027-01-01):

> “basicamente eu preciso aprimorar a experiência de uso do DmzBot Studio de forma que possa permitir construir uma estrutura de bots mais intuitiva e mais dinamica facilitando a vizualização da estrutura de hierarquia da estrutura. […] Tudas minhas sugestões são somente propostas que devemos de forma imparcial analisalas e consolidar as decisões.”

Mudanças relacionadas: [2027-01-02-01](../../../docs/changes/registro/2027-01-02-01.md) a [2027-01-02-14](../../../docs/changes/registro/2027-01-02-14.md). Revê decisões do [grilling de 27/12](../2026-12-27-85-studio/grilling.md): a Q3 (barra em ícones, lista de bots), a Q8 (detalhe pelo zoom), a Q9 e a D10 (nó que abre no lugar), a D2 (dois modos) e a D8 (visões). Continuam valendo o arranjo único da organização, a prévia de ganhos e perdas, a visibilidade por pessoa e as regras de ligação entre bots pessoais.

O usuário aceitou as recomendações, com as escolhas próprias marcadas abaixo.

## Fatos levantados

Dez varreduras de leitura sobre `1f5b4ff1b5`, sem execução. Os marcados com (c) foram conferidos no código pelo agente principal.

- O mapa é horizontal, com a empresa no centro e ramos para os dois lados (`src/lib/studio/layout.ts`). O servidor guarda só ordem e lado. Desenha até 200 nós e conta com a queda de detalhe pelo zoom para não passar disso (`src/lib/studio/detail.ts`, (c)).
- Configurar abre em cinco tipos de lugar, e o clique muda de sentido conforme o nó: seleciona, abre a conversa, abre no lugar ou não faz nada.
- Setor novo só se cria em Ajustes → Grupos, embora o servidor tenha a operação; “Novo bot aqui” só existe em setor; ferramenta retida aparece no bot sem botão de liberar; “Adicionar servidor MCP” sai do mapa (c).
- Concessão de ferramenta é só positiva (todos, bot ou grupo) e sempre desce; o bloqueio é bot por bot. Skill e memória valem só no grupo direto (c). Não há pasta por grupo nem base de documentos.
- Das 22 páginas de Configurações, 14 são da instalação; as da pessoa e do navegador não pertencem à empresa.
- Sem equivalente no Studio: caixa de entrada, conversas e o menu delas, pastas pessoais, fixados, arquivados, salas internas, conta. 83 arquivos de teste citam a barra lateral.
- Cerca de 80 arquivos de `src/` consultam o modo simples/avançado, e 150 de teste o citam (c).
- Não aparecem no mapa: custo, saúde de canal e de conexão, falha de automação.
- A memória do bot é markdown em pasta, aceita `[[ligação]]` e o app a deixa como texto; o índice de temas que o bot recebe para em 40 temas ou 2.000 caracteres (c).
- No registro de canais da `main` só há o canal simulado; Telegram e WhatsApp por QR Code estão ligados só na versão de prova (c).
- O Obsidian é de código fechado; os termos dele proíbem engenharia reversa e usar o programa para criar um concorrente, e nome e logo são marca. A referência é a documentação pública do comportamento. Não é parecer jurídico.
- Usuários do n8n criticam o modal de configuração por quebrar o ritmo; a WCAG 2.2 (2.5.7) pede alternativa de clique a todo arrasto.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Reabertas as decisões de 27/12 sobre barra em ícones, lista de bots, nó que abre no lugar e arrumação do mapa. |
| Q2 | O Studio é otimizado para quem monta e administra. Quem só conversa entra na conversa. |
| Q3 | Linha é permissão ou pertencimento, nunca ordem de execução. |
| Q4 | Informações de um grupo ou bot: instruções e memória, pastas e arquivos, dados de sistemas e base de documentos. A base é mudança própria. |
| Q5 | Sucesso: montar um setor com três bots, uma ferramenta, uma informação e um canal sem sair do Studio; achar em segundos quem tem acesso a algo e o que está parado; alguém novo conseguir sem ajuda. |
| Q6 | Painel direito único, com Conversa e Configurar. Janela grande só para tarefa longa. Um clique seleciona e abre o painel em qualquer nó. |
| Q7, Q8 | **Escolha do usuário**, que substitui a resposta anterior dele (posição livre): “eu não vou querer mais posição livre vou querer layout automático com diferentes tipos de layout para escolher e reordenar automáticamente”. Layouts: esquerda para a direita (padrão), organograma, mapa mental e blocos. |
| Q9, Q18 a Q20 | **Escolha do usuário:** herança personalizável por subsetor. Cada item ligado a um setor tem alcance: só ele, ele e todos abaixo, ou subsetores escolhidos. O padrão é “todos abaixo”, menos na memória, que começa só no setor e desce apenas para leitura. O subsetor pode herdar, não usar ou ter o próprio; vale a escolha mais próxima do bot; quem cuida só do subsetor reduz acesso, nunca amplia; item obrigatório não se desliga abaixo. Instruções se somam, a mais próxima prevalece, com opção de substituir; o painel mostra o texto final e a origem de cada parte. |
| Q11 | Arrastar sobre outro setor troca de setor, com a prévia; entre vizinhos muda a ordem; no vazio, o nó volta. |
| Q12 | Conversas, caixa de entrada, busca e foto da pessoa vão para o topo; Automações, Apps, arquivos e publicados, para o nó da empresa ou do bot. **Escolha do usuário:** as configurações da instalação ficam numa engrenagem. A barra só sai quando tudo tiver lugar novo. |
| Q13, Q14 | Quem só conversa começa na última conversa. No celular começa pela lista; cria e conecta pelo “+”, sem arrastar. |
| Q15 | **Escolha do usuário:** “+” perto de cada nó, que abre no painel lateral o catálogo do que cabe ali, para criar, conectar ou ligar a algo já na tela. Sem botão geral. |
| Q16, Q21, Q22 | **Escolha do usuário:** a observabilidade da instalação fica na engrenagem, no canto superior direito, só para quem tem permissão. O nó com problema mostra uma marca pequena. |
| Q17, Q23 | **Escolha do usuário:** acabam os modos simples e avançado. Uma interface, com a aparência do simples; o técnico fica em “Detalhes”, recolhido, e o limite passa a ser a permissão. |
| Q24 | O item do catálogo nasce no mapa, ligado e marcado como incompleto; só funciona pronto; o que dá acesso mostra prévia; tudo se desfaz. |
| Q26 | **Escolha do usuário:** o zoom só aproxima. Visões: Estrutura, Só setores, Só bots, Conexões entre bots e Recursos; expandir e retrair tudo; chave por tipo de nó; Atividade vira chave. |
| Q28, Q29 | **Escolha do usuário:** bot → nó Skills → cada skill, e o mesmo nas ferramentas. Seis nós: Ferramentas, Skills, Memória, Informações, Canais (WhatsApp, Telegram e canal de evento) e Automações. Aparecem só com conteúdo, retraídos e com a contagem. O herdado aparece mais claro, com a origem. |
| Q30 a Q33 | **Escolha do usuário:** a memória abre num modal com grafo no estilo do Obsidian; o clique num ponto mostra o texto, à direita, no mesmo modal. Busca e alternância Grafo/Lista. Bots ligam as próprias notas, com histórico e desfazer, medido antes de valer para todos. Um grafo por bot e por setor; o que se sabe de uma pessoa só ela vê. |
| Q34 | O layout escolhido é de cada pessoa. |
| Q35 | Ordem dentro do setor: manual (padrão, a mesma para todos), por nome ou o que pede ação primeiro; as duas últimas só para quem escolheu. |
| Análise corporativa | Entram neste escopo: testar antes de ativar, “Por que ele tem isto?”, suplente, resultados por equipe e fila do que pede ação. A observabilidade vem antes da memória. |

## Ordem

1. Protótipo navegável com dados fictícios e teste de desempenho do mapa todo expandido (01).
2. Fim dos modos simples e avançado (02).
3. Painel único, visões, nós de conexão e layouts (03).
4. “+”, catálogo e teste antes de ativar (04).
5. Herança personalizável e “Por que ele tem isto?” (05).
6. Engrenagem, observabilidade, sinais, fila, resultados e suplente (06).
7. Memória em grafo (07).
8. Topo e retirada da barra lateral (08).
9. Pastas por setor e base de documentos (09).

As falhas do QA (2027-01-01-16 e 18 a 23) entram antes da 02. Depois, cada um com grilling próprio: processos (10), publicação em conjunto (11), login corporativo (12) e retenção de dados (13).

## Fora do escopo

- Posição livre dos nós.
- Linha como fluxo de execução.
- Grafo único de memória da empresa.
- Montar estrutura grande pelo celular.
- Código, nome, logo ou arte do Obsidian.
- Limite de gasto (decisão de 2026-12-24).

## Pendências para as especificações

- `d3-force` não entra: a 07 usa simulação própria.
- Exceção por subsetor emenda as ADRs 0014 e 0025; o fim dos modos e as regras do mapa emendam o `DESIGN.md`, seções 2, 13 e 18.
- Telegram e WhatsApp no catálogo dependem da prova real e da conferência do disco (U3 da [2026-12-27-94](../../../docs/changes/registro/2026-12-27-94.md)).
- Os exemplos do que mais atrapalha hoje (Q5) não vieram.

## Nó Humano

Aberto depois da confirmação do resto, a pedido do usuário: “Vamos analisar também via grilling a implementação de um nó chamado humano om oque podemos explorar com esse tipo de nó”.

Fatos, lidos no código e nas ADRs, sem execução:

- Toda pessoa ativa ganha o bot pessoal na primeira requisição autenticada (`server/host/own-dmzbot.ts`). O mapa desenha hoje dois nós: a pessoa e o bot sob ela.
- O trabalho travado sobe um nível, ao bot de recurso do setor, que pergunta a uma pessoa (`server/demands/escalate.ts`).
- Só autoriza quem pediu ou quem responde pela automação; o sim vale para uma ação, uma vez ([ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md)).
- A ligação tem um sentido e três capacidades: perguntar, pedir trabalho e avisar. Mão dupla são duas ligações criadas juntas ([ADR 0023](../../../docs/architecture/decisions/0023-ligacoes-entre-agentes.md), `shared/agent-link.ts`). Entre dois bots pessoais só há avisar e perguntar ([ADR 0038](../../../docs/architecture/decisions/0038-ligacao-da-administracao-e-entre-bots-pessoais.md)).
- Por busca de texto, não há plantão, suplente nem fila entre pessoas.

| Q | Decisão |
| --- | --- |
| Q36, Q43 | **Escolha do usuário:** “Uma pessoa na verdade sempre seria o bot pessoal […] isso vale para qualquer usuário”. Pessoa e bot pessoal são um nó só. Quem não tem conta não vira nó: segue como contato de um canal. |
| Q37 | A linha diz “pode recorrer a” e, no outro sentido, “pode mandar em”. Não dá acesso às conversas do bot. Ligada a um setor, desce como as ferramentas. |
| Q38, Q44 | **Escolha do usuário:** “esse nó de humano na verdade seria a conexão a um bot pessoal para a partir dele poder interagir com a pessoa isso iria permitir aprovações, interação bi direcional como dúvidas dos bot que são tiradas com os humanos ou ordem e tarefas que os humanos delegam ao bot conectado isso deve ser configurável”. Cada ligação configura, por sentido, o que vale: do bot para a pessoa, tirar dúvida, pedir aprovação, entregar tarefa e passar a conversa; da pessoa para o bot, dar ordem e delegar tarefa. Alçada, prazo e ordem de chamada também ficam nela. |
| Q39 | A pessoa pode autorizar o que outra pediu, dentro da alçada e do que ela já pode fazer, com registro. Emenda a ADR 0036. |
| Q40 | O bot pessoal chama pela caixa de entrada e pelo canal preferido. **Substituído pelas Q87 e Q95:** autorizar pela web ou pelo canal é configurável por ligação. |
| Q41 | Vencido o prazo, chama a próxima pessoa e, por fim, quem responde pelo setor. Silêncio nunca autoriza. |
| Q42 | A tarefa leva o que fazer, motivo, prazo e campos simples de resposta; o bot continua de onde parou. |
| Q45 | O bot pessoal não responde pela pessoa, salvo nos assuntos que ela liberar. Autorizar é sempre dela. |
| Q46 | O bot de recurso passa a ser opcional. |
| Q47 | Os outros veem nome, papel e disponibilidade. O resto do bot pessoal segue privado, também para administradores. Convidado aparece como “aguardando primeiro acesso”. Antes de desativar alguém, mostra o que fica sem responsável. |

| Q48 | **Escolha do usuário:** “essas conexões devem ser possiveis visualizar por meio dos filtros de vizualização do studio”. A visão Conexões tem três filtros que se combinam: entre bots, entre bots e pessoas, e entre pessoas. Vê cada ligação quem já a vê hoje (`server/agent-links/view.ts`): quem participa e a administração; nunca o conteúdo. |
| Q49 | **Escolha do usuário:** “como o pedido chega isso não deve ficar engessado más deve ser possível modar com instruções”. O padrão inicial traz o que houve, o que o bot tentou, o que recomenda e o efeito de cada resposta; as instruções do setor, do bot ou da pessoa mudam o que vem, a ordem e o detalhe. Parte fixa, recomendada pelo agente e dita ao usuário: a aprovação sempre mostra a ação exata, escrita pelo servidor. |
| Q50 | A pessoa pode dizer “não é comigo”, repassar a outra da mesma ligação ou adiar; o prazo continua. |
| Q51 | Ordens contrárias: o bot para aquela tarefa e pergunta a quem responde pelo setor. |
| Q52 | Depois de respostas iguais, o bot propõe uma regra, que vale com o sim de quem cuida dele. Aprovação nunca vira regra sozinha. |
| Q53 | Urgente chega na hora; o resto, agrupado nos horários da pessoa. Aproveita o horário de silêncio e o canal preferido, que já existem. |

Depois: duas aprovações para valores altos. Recusado: ranking de tempo de resposta por pessoa.

**Citação** (2027-01-02): às Q48 a Q53, “Todas recomendações”. Ao conjunto Q37 a Q42 e Q44 a Q47, a escolha da Q44 acima e “Restante as recomendações”.

## Mapa vivo

Pedido do usuário (2027-01-02): “eu quero que seja uma vizualização viva onde cada interação do agente com qualquer tipo de recurso tenha animações de ui/ux”.

Fatos, lidos no código: o mapa já tem balões (escrevendo, respondeu, passou adiante, precisa de você, falhou, terminou) e acende a linha entre dois bots que trabalham (`src/components/studio/Balloon.tsx`, `StudioLines.tsx`). O servidor emite o começo e o fim de cada ação (`packages/phone-protocol/src/runtime-events.ts`), sem dizer a qual nó ela pertence. O `DESIGN.md`, seção 10, limita a duração a 300 ms e a repetição ao que está vivo.

| Q | Decisão |
| --- | --- |
| Q54 | Todo movimento vem de um fato do servidor. Mapa parado quer dizer que nada acontece. |
| Q55 | Uma linguagem: a luz vai do bot ao recurso pela linha, o recurso fica aceso enquanto trabalha, e a luz volta verde ou vermelha. |
| Q56 | O movimento é o mesmo; muda um detalhe por tipo: nome curto da ação na ferramenta; nó que abre na skill; luz que sai ou entra na memória; folha nas informações; balão no canal; pulso na automação; pedido que viaja entre bots; espera com destaque na pessoa. |
| Q57 | Com o nó retraído, anima o visível mais próximo acima. Ações repetidas se juntam com contagem. Só anima o que está na tela. |
| Q58 | O grafo da memória também: a nota lida acende, a nova nasce ligada. |
| Q59 | Vê quem já pode ver aquele bot e aquele recurso; nunca o conteúdo. No bot pessoal de outra pessoa, nada aparece. |
| Q60 | Atividade: completa (padrão), discreta ou desligada. Com “reduzir movimento”, cores e textos no lugar do movimento. |
| Q61 | Clicar abre no painel o que o bot está fazendo. Rever o que passou fica para a visão de processos. |

**Citação** (2027-01-02): às Q54 a Q61, “Todas recomendações”. Pede emenda à seção 10 do `DESIGN.md`. Entra no protótipo (01); a base na 03, com o servidor dizendo o nó de cada ação; cada tipo com o nó dele, da 04 à 07 e na 14.

## Biblioteca

Pergunta do usuário (2027-01-02): “Gerência de skills e MCPs e componentes que fazem parte do catalogo onde vai ficar essa gestão ?”. Hoje ela se divide entre o painel de apps e MCPs (`src/components/PluginsPanel.tsx`), a biblioteca de skills (`SkillsSection.tsx`, `TeamLibraryPanel.tsx`) e os cartões de cada bot (`src/components/bot-settings/`).

| Q | Decisão |
| --- | --- |
| Q62 | Uma Biblioteca da empresa, em janela grande, aberta pelo nó da empresa, pelo “+” (“Gerenciar na Biblioteca”) e pela busca. O “+” usa o item, o nó ajusta aquela ligação, a Biblioteca cuida do item, e a engrenagem só configura e acompanha a instalação. |
| Q63 | Abas: ferramentas (MCPs e apps), skills, informações, canais, automações e modelos. Cada item mostra quem usa, estado, origem e versões, com volta. A memória fica fora: é de cada bot ou setor. |
| Q64 | Quem administra a empresa cuida de tudo; o responsável, dos itens do próprio setor, e pode propor que um vire da empresa. Os demais veem o que já podem usar. Segredo não volta a aparecer. |
| Q65 | Mudar ou tirar mostra antes quem é afetado. Mudança importante numa skill roda de novo os testes dos bots que a usam. O padrão é arquivar, com desfazer; apagar de vez é separado e pede confirmação. |

**Citação** (2027-01-02): às Q62 a Q65, “Todas recomendações”. Entra na 04 e no protótipo (01).

## Aprendizagem

Pergunta do usuário (2027-01-02): “Como a aprendizagem do bot vai interagir com o studio […] a memoria na vizualização vai ser atualizada automáticamente, más e as skills ?”.

Fatos, lidos no código: gravar memória (`server/memory-store.ts`) ou skill (`server/skills.ts`) já avisa o Studio. O bot cria e melhora skills próprias ao revisar conversas (`server/skill-review.ts`), e o que vem de automação ou de conteúdo de fora só vira proposta (`server/routine-review-gate.ts`). O curador para a skill aprendida em 14 dias de trabalho sem uso e a arquiva em 30 ([2026-12-27-92](../../../docs/changes/registro/2026-12-27-92.md)). **Corrigido em 2027-01-02, depois da resposta do usuário:** só o curador nasce desligado. A revisão nasce ligada e aplica sozinha o que o bot aprendeu, com desfazer (`server/config.ts`, `skillReviewEnabled`; `docs/feature-flags.md`). O agente tinha dito a ele que as duas vinham desligadas, e a Q70 foi aceita com esse dado errado: voltou a ele, que respondeu na Q82.

| Q | Decisão |
| --- | --- |
| Q67 | A skill aprendida nasce ligada ao nó Skills, com a marca Aprendida, e acende quando melhora. O painel mostra texto, mudança, trabalho de origem, usos e a volta à versão anterior. Parada fica apagada; arquivada só aparece na lista. |
| Q68 | O bot muda sozinho só o que ele aprendeu, com histórico e desfazer. Propõe, para uma pessoa aprovar, na skill do setor, da empresa ou obrigatória, e no que veio de automação ou de fora. Se os testes do bot falham depois da mudança, a versão anterior volta. |
| Q69 | “Passar para o setor”, com revisão e sim do responsável e sem dados de clientes ou de pessoas. O Studio sugere quando bots do setor aprendem coisas parecidas. Filtro Aprendidas na Biblioteca. |
| Q70 | Liga-se no nó Skills do bot ou do setor, com a herança das ferramentas: desligada, só propor ou automática. **Padrão substituído pela Q82:** automática no que o próprio bot aprendeu. A limpeza liga depois da prova com o Claude real. O painel mostra os tokens gastos. |

**Citação** (2027-01-02): às Q67 a Q70, “Todas recomendações”. Marca, histórico e controles entram na 04; a sugestão de passar ao setor, na 07.

## Chaves que viram nós

Pergunta do usuário (2027-01-02): “Oque mais que é comfigurado com toogles ou selecionaveis que poderiam virar nós ou conexões ?”. Navegador, computador e capacidades já são conexões do bot desde a [2026-12-27-89](../../../docs/changes/registro/2026-12-27-89.md) (`packages/phone-protocol/src/connections.ts`); faltava o lugar no mapa.

| Q | Decisão |
| --- | --- |
| Q79 | Itens do nó Ferramentas, com os MCPs e apps: navegador, busca na web, pesquisa, terminal e arquivos, dados, páginas e apps, e-mail, voz, imagens e vídeo, subagentes, credenciais e logins. Entram pelo “+” e saem desconectando, no lugar das chaves. O que o motor não deixa tirar aparece como “vem com a IA”. |
| Q80 | Rotinas e esperas no nó Automações; escrever e aprender skills no nó Skills; a chave da memória no nó Memória; a pasta de trabalho no nó Informações; trabalho entre bots nas linhas entre eles. |
| Q81 | Ficam no painel Configurar: modelo e reserva, nível de aprovação, acesso à rede, trabalhos simultâneos, estilo de resposta, avisos e a permissão de configurar a equipe. **Escolha do usuário:** o computador remoto entra como item do nó Ferramentas. Conectá-lo segue pedindo a confiança que pede hoje. |

**Citação** (2027-01-02): “Todas recomendações” e “Q81 computador remoto pode entrar como item de ferramenta então”. Recusados no mesmo dia, como nó ou linha: sala, computador como nó próprio, conta de IA e suplente (“Não gostei dessas ideias”); o suplente da 06 continua, sem linha no mapa. Os nós entram na 03, e conectar e desconectar pelo “+”, na 04.

## Aprovação das especificações (Q82 a Q90)

| Pergunta | Decisão |
| --- | --- |
| Q82 | A aprendizagem segue automática no que o próprio bot aprendeu; o resto ele propõe. Substitui o padrão “só propor” da Q70. |
| Q83 | Bot novo só ativa depois de passar num teste, que não mexe em sistema; quem administra a instalação dispensa, com registro. |
| Q84 | O responsável de setor cadastra MCP só por endereço remoto. |
| Q85 | As demandas ligam primeiro só no site de testes; para todos, só com novo sim. |
| Q86 | Quem cuida do bot liga uma pessoa a ele sem aceite; ela é avisada e pode pedir para sair. |
| Q87 | **Escolha do usuário:** “isso deve ser configurável”. Por ligação e por tipo de ação; nasce só na web. Vale também para pagamento, exclusão e acesso, pela resposta dele à Q95: “isso deve ser configurável se irá permitir a aprovação via web ou via algum canal de inetração”. Substitui a Q40. |
| Q88 | Substituída pelas Q91 a Q95. |
| Q89 | Saem fixados em círculos, fixados universais e ferramentas em ícones. |
| Q90 | Duas provas com o Claude real, dentro da verba de US$ 50 por dia. |

**Citação** (2027-01-02): “Q87 isso deve ser configurável”, “Q88 como os membros fariam isso ?” e “restante todas recomendações”.

## Recursos pelo bot pessoal (Q91 a Q95)

| Pergunta | Decisão |
| --- | --- |
| Q91 | **Ideia do usuário:** a pessoa se liga a recursos e os usa conversando com o próprio bot, “ao máximo No UI”. Informações, ferramentas, skills, memória do setor, automações e canais, em três níveis: consultar, contribuir, cuidar. |
| Q92 | Quem entra num setor já consulta e contribui nas Informações. O resto se liga ao setor inteiro ou a uma pessoa. |
| Q93 | A autoridade é da pessoa, só a pedido dela, na conversa dela. Conteúdo lido nunca vale como pedido. Os outros bots do setor só leem a pasta. |
| Q94 | Confirma quando afeta outras pessoas; consultar e enviar arquivo novo vão direto, com desfazer. |
| Q95 | **Escolha do usuário:** aprovar pela web ou pelo canal é configurável. Senha, chave e conexão de conta seguem só em tela, dito a ele pelo agente. |

**Citação** (2027-01-02): “seria interessante se por exemplo podessemos conectar um humano(bot pessoal) a esses recursos para que a experiência de so de uma pessoa que não administra a estrutura ser ao máximo "No UI" realizando essas operações via seu bot pessoal”, “Q95 isso deve ser configurável se irá permitir a aprovação via web ou via algum canal de inetração” e “Restante as recomendações”.

## Roadmap e formato dos nós (Q96 a Q101)

| Pergunta | Decisão |
| --- | --- |
| Q96 | Seis fases, 3 a 8, na ordem do [roadmap de execução](../../../docs/changes/decisions/2027-01-02-roadmap-de-execucao.md). Aprovar não inicia a execução. |
| Q97 | Ao fim de uma fase, a seguinte começa sem esperar o teste dele; o que ele apontar entra na frente. |
| Q98 | Especificação da 2027-01-01-02 escrita agora, para ele aprovar. |
| Q99 | Documentação na `main` por um pull request só de documentos. |
| Q100 | **Escolha do usuário:** nós em bola ou quadrado de cantos arredondados, configurável. Cada pessoa escolhe; a administração define o padrão da empresa. |
| Q101 | De fábrica, misto: empresa e setores em quadrado; bots, pessoas e recursos em bola. |

**Citação** (2027-01-02): “Todas recomendações más antes eu quero ver uma coisa sobre o design dos nós e conexões no studio eu quero que seja no formato bola ou quadrado com cantos arredondados e isso deve ser configurável” e, depois do protótipo, “Todas recomendações em seguida eu quero que liste aqui quais serão as mudanças do roadmap”.

## Ajustes depois da releitura (Q102 a Q105)

| Pergunta | Decisão |
| --- | --- |
| Q102 | O e-mail das pessoas sai de todas as saídas, não só da lista. |
| Q103 | O bot deixa de receber o e-mail dos membros quando a pessoa por quem age não administra pessoas. |
| Q104 | Ligação de pessoa com recurso aparece num quarto filtro de Conexões, “Pessoas e recursos”; o que todo membro tem fica no painel do setor. |
| Q105 | Quem decide o que interrompe o silêncio é a ligação, desligada de fábrica, e a pessoa a desliga; nunca o bot. Completa a Q53. |

**Citação** (2027-01-02): “Todas recomendações, tem mais alguma coisa pra ser ajustar nas mudanças ?” (Q102 e Q103) e “Todas recomendações” (Q104 e Q105).

## Confirmação

2027-01-02. À lista com o resumo final, os cinco itens, os temas futuros e as Q34 e Q35, o usuário respondeu: “Todas recomendações”. A confirmação é do entendimento: cada etapa de código tem especificação e plano próprios, com a aprovação dele.

Depois disso o usuário reabriu o grilling para o nó Humano e mandou não executar as correções: “deixe para fazer tudo de uma só vez em um roadmap programado após finalizar o grilling e consolidar as decisões”. O [roadmap](../../../docs/changes/decisions/2027-01-02-roadmap-studio-2.md) substitui a ordem acima. Foi aprovado em 2027-01-02: “Todas recomendações”.
