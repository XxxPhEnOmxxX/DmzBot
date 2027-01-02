# 2027-01-02-07 — Studio 2: memória em grafo

**Situação:** aprovada pelo usuário em 2027-01-02.

Registro: [mudança](../../../changes/registro/2027-01-02-07.md) · [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md) (Q30 a Q33, Q58, Q69).

## Só o usuário decide

Respondido em 2027-01-02: vale a recomendação de cada linha. **Citação** (2027-01-02): “Q87 isso deve ser configurável”, “Q88 como os membros fariam isso ?” e “restante todas recomendações”.

| Pergunta | Recomendação | Até a resposta |
| --- | --- | --- |
| Gastar com o Claude real para medir os bots ligando notas? (mesma autorização da prova da 04) | Sim: 3 bots de teste por 7 dias, dentro da verba de qualidade. | Chave desligada em todos. |

Resolvido sem pergunta nova: simulação própria, sem `d3-force`; ligar para todos só se as metas da [Medição](#ligar-sozinho-e-medição) passarem (Q32); a memória do setor é lida por quem já pode hoje, `bots.manage` (Q33), e por quem a Q91 ligou a ela: o que a pessoa já consulta pelo bot, também abre no grafo.

## Objetivo e experiência

A memória de um bot ou setor abre numa janela larga: grafo à esquerda, texto da nota clicada à direita, busca e alternância Grafo/Lista. Quem cuida liga com um clique e desfaz.

Hoje: o nó lista arquivos (`src/components/studio/nodes/MemoryNode.tsx`), a janela tem 640 px (`open/NodeModal.tsx`) e `[[nota]]` fica como texto. A memória do bot é `MEMORY.md`, `memory/*.md` e `memory/log/*.md` (`server/memory-store.ts`). A do setor não é markdown: são entradas em `server/team-memory.ts`, com detalhe de até 600 caracteres.

## Escopo

Entra: grafo por bot e por setor, camada da própria pessoa, ligações e citações, ligar com um clique, histórico e desfazer pelas rotas atuais, notas acesas ao vivo, chave para o bot ligar as próprias notas e sugestão de passar skill ao setor.

Fora: grafo único da empresa; posição salva; memória de sala e notas de conversa; alcance por subsetor e o que desce ao prompt (05); nó Memória no mapa e evento do mapa vivo (03); marca Aprendida, Biblioteca e filtro Aprendidas (04). Nada de código, nome, logo ou arte do Obsidian.

## Design

### Nota e ligação

- Nota de bot é um arquivo: índice, tema, diário ou arquivo morto (os dois últimos escondidos de início). Nota de setor é uma entrada aceita ou proposta, com o tipo que já tem (pessoa, lugar, decisão, termo).
- `[[nome]]` resolve pelo nome do arquivo, título ou apelido do cabeçalho (`server/memory-topics.ts`); no setor, por `name` e `aliases`. Ignora caixa e acento.
- Citação sem ligação: o título ou apelido, com 5 letras ou mais, aparece inteiro fora de `[[ ]]`. Vale no máximo 20 por nota.
- A ligação só resolve dentro da mesma camada. A exceção é nota `mine` ligando a nota comum, que só a própria pessoa vê.

### Consulta e autorização

| Rota | Quem | O que volta |
| --- | --- | --- |
| `GET /api/bots/:id/memory/graph` | linha `base`; o handler confere | camada comum se `bots.manage` ou responde pelo bot (como `/memory`), nunca a do bot pessoal de outra pessoa ativa (`BotVisibility.bot`, `server/bot-visibility.ts`); camada `mine` se vê o bot (como `/memory/mine`); nenhuma das duas, 404 |
| `GET /api/team-memory/graph?unit=` | `bots.manage`, como `/api/team-memory`, ou quem tem a memória do setor ligada a si pela [14](2027-01-02-studio-2-no-humano.md#ligação-com-recurso-q91-a-q95) | entradas do setor; só “cuidar” recebe `writable: true` |

Resposta única, `{ notes, links, sources, truncated }`, sem o texto das notas. Contagens e ligações saem só das camadas do pedinte: nota de outra pessoa não entra em número, aresta nem citação. O texto vem das rotas atuais de arquivo.

### Escrita, histórico e volta

Sem rota nova de escrita. "Ligar" aplica uma função pura ao texto e salva por `PUT .../memory/file` com `expectedHash`, ou por `PATCH /api/team-memory/:id` com `expectedRevision`. Conflito (409) recarrega. Histórico e desfazer do bot são o diário (`server/memory-journal.ts`). No setor, voltar é regravar a versão anterior de `history[]`.

Fonte que vem de cima (pela 05) ou sem permissão de escrita volta com `writable: false` e a janela não oferece editar.

### Limites e erros

Até 500 notas por resposta, as mais recentes primeiro, e 8 MB lidos; passando, `truncated: true` e a janela avisa. Arquivo ilegível ou atalho é pulado, como em `listMarkdown`.

### Desenho: simulação própria ou `d3-force`

Medi nesta máquina o laço do protótipo (todos contra todos), sem o desenho:

| Notas | 100 | 200 | 500 | 1.000 | 2.000 |
| --- | --- | --- | --- | --- | --- |
| ms por passo | 0,5 | 0,8 | 4 | 17 | 71 |

A própria serve até cerca de 500 a 60 quadros. `d3-force` usa Barnes-Hut e passa de alguns milhares; já está no lockfile por via indireta, mas como direta é dependência nova. **Recomendo a própria:** um bot ou setor tem dezenas ou poucas centenas de notas, e a Lista cobre o resto.

Canvas 2D; arrasto vale até fechar. Com "reduzir movimento", o arranjo é calculado antes e mostrado parado. No celular abre na Lista, que também é o caminho do teclado.

### Ao vivo (Q58)

Fatos: mudança no diário (`onBotMemoryChange`, que passa a aceitar vários ouvintes) e achado de memória em `session_search`. A 07 acrescenta `{ source, path }` ao evento de recurso da 03. Só chega a quem lê aquela camada. O índice carregado no prompt não anima.

### Ligar sozinho e medição

`memoryAutoLink` no bot, desligado. Ligado, uma frase nas regras de memória (`memoryRulesPrompt`) e na organização noturna (`server/memory-organize.ts`) pede `[[nota]]` quando uma nota nomeia outra. Quem muda: quem configura o bot. Toda escrita cai no diário.

Medição, por relatório lido do diário, antes e depois:

- ligações criadas por bot ou manutenção;
- parte desfeita ou apagada por pessoa em 7 dias (meta até 10%);
- parte quebrada, sem nota de destino (meta até 5%);
- acerto numa amostra de 50 ligações julgada à mão (meta 80%);
- tokens a mais por turno (meta até 2%).

### Passar ao setor (Q69)

"Parecido" se calcula sem modelo: entre skills aprendidas (origem `learn:` ou da revisão automática) de bots do mesmo setor, mesmo nome, ou sobreposição de 50% ou mais dos termos de nome e descrição (`recallTerms`). Roda ao abrir o nó, com cache pelo `sha256`. Erra por falta quando duas skills dizem o mesmo com outras palavras.

`GET /api/org/units/:id/skill-suggestions` e `POST .../share` (`bots.manage` ou responsável do setor). A pessoa lê o texto inteiro, confirma que não há dado de cliente ou de pessoa, e o servidor instala na biblioteca com `installLibrarySkill`, sem "todos os bots", e atribui ao setor (`setSkillGroups`). Nome já usado: 409. Dispensar guarda o par em `skill-suggestions-dismissed.json`.

## Segurança e operação

A rota do grafo não mostra mais que `/memory` e `/memory/mine`. Texto de nota é dado, desenhado como texto, sem HTML. Log registra contagens e duração, nunca conteúdo.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 grafo por bot e setor | A1: 3 temas ligados aparecem como 3 notas e suas ligações; setor mostra as entradas. |
| R2 privacidade | A2: a pessoa B, e um administrador, não recebem nota, contagem nem citação da camada da pessoa A, nem o grafo do bot pessoal dela; sem acesso, 404. |
| R3 ligar e desfazer | A3: um clique transforma a citação em `[[ ]]`; desfazer volta; conflito não sobrescreve. |
| R4 leitura do que vem de cima | A4: fonte sem escrita não oferece editar e a rota recusa. |
| R5 volume | A5: com 600 notas volta 500 e avisa; com 500, o passo fica abaixo de 8 ms. |
| R6 ao vivo | A6: nota lida acende e nota nova nasce ligada só para quem lê a camada. |
| R7 ligar sozinho | A7: desligado, o prompt é igual ao de hoje; ligado, o relatório conta as metas. |
| R8 passar ao setor | A8: duas skills parecidas geram sugestão sem chamada de modelo; membro comum não aprova. |

## Emendas

`DESIGN.md`, seção 18 (janela larga e grafo) e seção 10 (acender nota). Charter de [Servidor e conversas](../context.md) (rotas do grafo, `[[ ]]` e chave). Sem ADR nova. D3.
