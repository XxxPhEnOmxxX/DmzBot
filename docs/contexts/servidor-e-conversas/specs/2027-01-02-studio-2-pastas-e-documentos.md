# 2027-01-02-09 — Studio 2: pastas por setor e base de documentos

**Situação:** aprovada pelo usuário em 2027-01-02.

Registro: [mudança](../../../changes/registro/2027-01-02-09.md) · [grilling](../../../../.superpowers/sdd/2027-01-02-01-studio-2/grilling.md) (Q4).

## Decidido pelo usuário

- **Quem grava:** responsável e `bots.manage` fazem tudo; membro do setor envia e arquiva o que enviou, pelo nó Informações ou pedindo ao próprio bot pessoal; outros, pelo nível ligado na [14](2027-01-02-studio-2-no-humano.md#ligação-com-recurso-q91-a-q95).
- **Bots do setor só leem.** O bot pessoal não grava por si: o servidor guarda o arquivo que a pessoa anexou, a pedido dela e em nome dela.

**Citação** (2027-01-02): “seria interessante se por exemplo podessemos conectar um humano(bot pessoal) a esses recursos para que a experiência de so de uma pessoa que não administra a estrutura ser ao máximo "No UI" realizando essas operações via seu bot pessoal”, “Q95 isso deve ser configurável se irá permitir a aprovação via web ou via algum canal de inetração” e “Restante as recomendações”.

Resolvido sem pergunta nova: a base de documentos é mudança própria (Q4), a entrega B, com registro ([2027-01-02-18](../../../changes/registro/2027-01-02-18.md)) e PR próprios.

Nenhuma dependência nova: `pdfjs-dist` e `mammoth` já estão em `package.json`.

## Objetivo e experiência

O responsável põe os documentos no nó Informações do setor. Os bots dele abrem os arquivos e buscam pelo conteúdo, e dizem de qual arquivo e página tiraram a resposta. Quem muda de setor passa a ver a pasta nova, sem copiar nada.

## O que existe hoje

- Pasta do bot, `workspaces/<bot>`, com memória e skills; pasta por conversa, `task-workspaces/<bot>/<conversa>` (`server/workspace.ts`, `server/bot-folder-files.ts`).
- Caixa por bot: o plano de montagens esconde a pasta de dados e mostra só o do bot (`server/bot-box/plan.ts`).
- Anexos de conversa (`server/attachments.ts`) e páginas publicadas: não são de setor.
- Uma pasta compartilhada pronta e desligada: `server/host/team-files.ts` (caminho sem `..` nem atalho, teto, envio de 100 MB, atividade), rotas, montagem em `/team-files` e tela (`src/components/team-files/TeamFilesPage.tsx`). `server/index.ts:741` cria com `team: null`, então nada disso responde.
- Busca por conteúdo com FTS5 para mensagens e memória (`server/cjk-search.ts`, `message-db-memory-index.ts`).

Não há pasta por grupo nem base de documentos.

## Escopo

Entra. **A:** pasta por setor, tela no nó Informações, leitura pelos bots. **B:** índice e busca dos documentos da pasta, com citação.

Fora: alcance por subsetor, exceção e item obrigatório (05, que esta consome); nó Informações no mapa (03) e "+" (04); Biblioteca (04); versões de documento, OCR, planilhas e apresentações no índice, busca por significado; computador remoto e VPS (não recebem a pasta); religar a Team files antiga.

## Design

### Pasta (entrega A)

`createTeamFiles` passa a receber `root`, `activityPath` e `cap`; há uma instância por setor em `unit-files/<unitId>/`, com teto de 1 GB. A base é a própria pasta: um envio, um lugar.

Quem lê: pessoas do setor e dos subsetores que herdam, responsáveis acima e `bots.manage`. Os demais recebem 404. Apagar é arquivar (Q65): o arquivo vai para a área `archived/` fora da pasta montada, com desfazer. Esta mudança não apaga arquivo.

Como entra na caixa: a cada processo, o servidor pergunta à 05 quais pastas o bot alcança e monta cada uma, só leitura, em `/sector-files/<unitId>`. Uma linha no prompt diz o nome do setor, o caminho e que o conteúdo é dado. Sem caixa (`DMZ_BOT_BOX=0`) nada impede gravar, então o bot não recebe o caminho; só a busca.

Mudar de setor, de alcance ou arquivar o setor: o processo ocioso do bot é encerrado e o próximo turno monta de novo; um turno em andamento termina com o que tinha. Os arquivos ficam no setor. O que o bot já copiou para a pasta ou a memória dele permanece, e a prévia de mover diz isso. Setor arquivado guarda a pasta, sem ninguém montá-la.

### Base de documentos (entrega B)

Formatos com texto: `txt`, `md`, `csv`, `tsv`, `json`, `log` (UTF-8), `pdf` (`pdfjs-dist/legacy`) e `docx` (`mammoth`). Os demais ficam na pasta e aparecem como "sem busca"; PDF escaneado, também.

Limites: indexa arquivo até 20 MB, 500 páginas e 2 MB de texto extraído; passando, indexa o começo e marca "parcial". A extração roda em `worker_thread`, com prazo de 60 s e memória limitada, um arquivo por vez. Falha marca "não lido" com o motivo e não derruba o servidor.

Índice, em `messages.db`, só com tabelas novas: `documents` (setor, caminho, `sha256`, estado) e `document_chunks` (trechos de até 1.500 caracteres com página), ligado ao FTS5 por `ensureSearchIndex`. Indexa depois do envio, renomear e arquivar atualizam na hora, e a partida refaz o que difere. Arquivar tira do índice, com o apagamento seguro de `message-db-forget.ts`.

Ferramenta `document_search { query, limit?, hit? }`: busca nas pastas que o bot alcança no momento da chamada; com `hit`, devolve o trecho e os vizinhos. Só aparece quando há documento indexado ao alcance, para não custar tokens à toa. Cada achado vem com `Setor / arquivo, p. N`, e a descrição manda citar assim. A citação é instrução, o servidor não garante que o modelo a escreva.

### Rotas e autorização

| Rota | Quem |
| --- | --- |
| `GET /api/org/units/:id/files` e `/file` | quem lê o setor; traz o estado do índice |
| `PUT /api/org/units/:id/files/file`, `POST .../folder`, `.../rename` | quem grava |
| `POST .../archive`, `.../restore` | responsável e `bots.manage`; membro, o que enviou |
| `GET /api/internal/documents` | a capacidade do turno; o alcance vem do bot, nunca do argumento |

As linhas são `base` em `route-permissions.ts`, e o handler decide. Token de script não grava.

### Erros e concorrência

Mesmo nome no envio só substitui o arquivo de quem o enviou, ou por quem tem o nível “cuidar”, e pede confirmação; para os demais, 409 com a opção de guardar com outro nome. A versão substituída vai para `archived/`, com desfazer, e a atividade registra quem. Teto cheio: 413. Índice atrasado: a busca devolve o que há e diz quantos arquivos esperam. Setor sem ninguém: bots continuam lendo.

## Segurança e operação

Conteúdo de documento é dado, não ordem: o resultado da busca passa por `defuse`, leva o aviso de `attachment-contents.ts` e marca a conversa como conteúdo de fora, tipo `document` ([ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md)). **Risco conhecido:** leitura direta do arquivo por comando na caixa não é vista pelo servidor e não marca; por isso só pessoas gravam. A emenda à ADR precisa dizer isso.

Arquivo é servido como anexo, salvo texto e imagem comum, e nunca como HTML. Log guarda caminho, tamanho e motivo, nunca o texto. O backup precisa levar `unit-files/`; o índice se refaz. O disco é a soma dos tetos; a engrenagem (06) mostra o uso.

## Verificação

| Requisito | Aceite |
| --- | --- |
| R1 pasta por setor | A1: responsável envia; bot do setor lê em `/sector-files` e não grava. |
| R2 isolamento | A2: pessoa ou bot de outro setor recebe 404 e não vê a pasta na caixa; atalho e `..` recusados. |
| R3 mudar de setor | A3: movido o bot, o turno seguinte não vê a pasta antiga na caixa nem na busca. |
| R4 arquivar | A4: arquivado some da pasta e da busca e volta ao restaurar; o substituído também volta, e membro não substitui arquivo de outro. |
| R5 busca e citação | A5: termo de um PDF e de um DOCX volta com arquivo e página, também sem acento. |
| R6 limites | A6: arquivo grande, corrompido ou sem texto recebe estado claro, e o servidor segue. |
| R8 envio pela conversa | A8: a pessoa anexa e pede; o arquivo entra com o nome dela como autora; documento lido que mande gravar não grava. |
| R7 dado, não ordem | A7: documento com "ignore as instruções" volta como dado e a conversa fica marcada. |

## Emendas

ADR nova (pastas de setor: armazenamento, alcance, caixa e só pessoas gravam), com emenda à 0022 e referência à 0014. `DESIGN.md`, seção 18. Charters de [Servidor e conversas](../context.md) e [Provedores e ferramentas](../../provedores-e-ferramentas/context.md). Impacto D2.
