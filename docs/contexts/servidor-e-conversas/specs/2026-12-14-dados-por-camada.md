# Spec — Tabelas de dados por pessoa e por sala (2026-12-14-13)

Reescrita e aprovada em 2026-12-22 (Q485). Decisões: [grilling](../../../../.superpowers/sdd/2026-12-14-13-dados-por-camada/grilling.md) (Q126 a Q139, revistas por Q476 e Q479 a Q485) e [registro da mudança](../../../changes/registro/2026-12-14-13.md). Regra de base: [ADR 0011](../../../architecture/decisions/0011-dados-por-pessoa-no-modo-servidor.md).

## Objetivo e experiência

**Problema.** Um bot tem um só banco DuckDB (`bots/<bot>/data.duckdb`) e uma só folha da aba Dados (`sheet.json`). Uma planilha carregada na conversa privada de uma pessoa é lida por quem mais usa o bot, na aba e no turno, e a folha vai pelo stream a todos eles. Provado em 22/12.

**Resultado observável**
- A pessoa A carrega uma planilha na conversa privada. Ela a vê na aba Dados e o bot a consulta em qualquer conversa privada de A com ele.
- A pessoa B, no mesmo bot, não vê tabela, cartão, linha, SQL nem atualização disso.
- O que se carrega numa sala é da sala: o bot o consulta nos turnos dela, e quem a vê enxerga os resultados ali. Não aparece em conversa privada nenhuma.
- A aba Dados mostra o mesmo que o bot vê na conversa aberta.

**Mudança que o usuário vai notar.** Tabelas que hoje servem a todos os usuários do bot deixam de servir: cada pessoa ou sala carrega as suas, até a 2026-12-22-09 (Q480).

## Escopo

**Incluído**
- Um banco e uma folha por camada: por pessoa e por sala (Q126).
- A conversa em todas as rotas da aba Dados; a camada na folha e na atualização (Q127).
- Turno, prompt e páginas pela conversa (Q131).
- Rotas da aba liberadas a quem vê a conversa (Q139).
- Export e carga nas pastas da conversa (Q138, revista pela Q485).
- Botão “Abrir em Dados” oculto nos resultados de sala (Q482).

**Fora**
- Teto de memória (2026-12-22-06), aba Dados na sala e download (2026-12-22-07), limpeza das camadas (2026-12-22-08) e tabelas comuns (2026-12-22-09).
- Migração e compatibilidade: o banco antigo não é lido nem apagado (Q128), e não há cliente antigo a atender.
- Mudança visual além do botão oculto.

**Pré-requisito.** A 2026-12-22-03 na `main`: a instância do bot fica travada, sem acesso externo nem extensões; `data_load` copia o arquivo para uma área própria; planilha, SQLite, URL e banco externo passam por um carregador separado. Sem ela, o SQL de uma camada abre o arquivo da outra.

## Design

**Camada.** `layerId(botId, audienceOf(threadId))`, com o `audienceOf` do `server/host/cloud-team-host.ts`, o mesmo da memória. A audiência nunca é a da equipe, então o resultado nunca é o id puro do bot.

| Audiência da conversa | Camada | `scope` | Quem vê |
| --- | --- | --- | --- |
| pessoa | `<bot>--member-<chave>` | `member` | só a pessoa |
| sala | `<bot>--room-<sala>` | `room:<sala>` | quem vê a sala |
| pessoa perdida (`BOT_MANAGERS_KEY`) | `<bot>--member-<marcador>` | `managers` | quem tem `bots.manage` e lê o bot |
| ninguém | `<bot>--member-<ninguém>` | `none` | ninguém |

O `scope` próprio dos dois últimos casos evita que, no cliente, a folha de uma conversa sem pessoa se misture com a pessoal de quem gerencia bots. O `scope` não leva a chave da pessoa.

**Banco e folha.** Ficam em `bots/<camada>/`, fora das pastas em que o bot escreve. Cada camada tem a sua instância, com o fechamento depois de 10 minutos parada. Conversas privadas da mesma pessoa com o bot dividem banco e folha. A folha guarda o id do bot, não o da camada.

**Turno.** A rota interna de dados resolve a camada pela conversa da capacidade, para o banco, a folha e o `dropResult`.

**Prompt.** `server/data-prompt.ts` hoje manda o guia de dados a toda conversa de um bot que já usou dados. Passa a olhar a camada da conversa. As descrições das ferramentas e as instruções dizem a quem as tabelas pertencem e deixam de oferecer a pasta Downloads.

**Páginas.** `dmzbot.data.query` lê a camada da conversa da página. Em sala as páginas não consultam dados, como hoje.

**Rotas.** Nesta ordem:
1. bot inexistente: 404;
2. sem `thread`: 400;
3. conversa que não é do bot, sala de que o bot não participa ou conversa que a pessoa não vê: 404, com a mesma resposta nos três casos;
4. só então a camada é aberta.

**Atualizações.** `broadcast` ganha a opção `audience`, ao lado de `person` e `permission`, guardada também na repetição do stream. Cada stream recebe a folha só se a pessoa lê o bot e está na audiência, pela regra que `VisibleSet` (`server/bot-visibility.ts`) já aplica às conversas. A audiência não sai no quadro.

**Pastas** (Q485, no lugar da Q138). A conversa trabalha na pasta própria dela, não na da camada, como o plano de 14/12 supunha.
- **Carga:** a pasta em que a conversa trabalha, a caixa de entrada dela e os anexos dela, pelo caminho exato. Sai a pasta comum do bot. Quando a conversa trabalha numa pasta configurada pelo administrador, essa pasta vale para a carga: o bot já a lê naquela conversa.
- **Export:** a pasta da conversa; se ela trabalha numa pasta configurada, comum a várias conversas, a da camada. Saem `~/Downloads`, a pasta configurada e a pasta comum do bot.

**Desligar.** `toolsOff: data` vale para todas as camadas (Q133).

**Falha e concorrência.** Como hoje, por camada: uma instância por arquivo, e a reabertura espera o fechamento em curso.

## Interfaces e UX

- `DATA_ROUTES.*(botId, threadId, …)` acrescenta `thread=` à query.
- `DataSheet` e `DataBroadcast` ganham `scope`; `GET …/data` devolve `{ sheet, tables }`, com o `scope` na folha.
- O cliente guarda folhas e tabelas por bot e `scope`, e sabe o `scope` de cada conversa pela resposta do `GET`. Um quadro de `scope` que não é o da conversa aberta não muda o que está na tela.
- O gráfico na mensagem (`InlineDataChart`) e o chip do resultado usam a conversa da mensagem, inclusive em sala.
- **Autorização:** `run`, `cancel`, `cards/:id`, `stats`, `histogram` e `export` passam a `base` em `server/identity/route-permissions.ts`. Hoje pedem `bots.manage`, e quem só conversa com o bot não usa a aba inteira.

## Segurança e operação

- Nenhum caminho abre uma camada sem resolver a conversa e, vindo de uma pessoa, sem conferir que ela a vê.
- Nenhuma permissão alcança a camada pessoal de outra pessoa (Q132).
- O log de falha nomeia a camada, nunca o conteúdo.
- **Tokens:** o guia tem 910 bytes e a linha curta 158. Numa conversa sem dados na camada e sem pedido de dados, são 752 bytes a menos por turno, perto de 190 tokens (estimativa de 4 bytes por token). Quem tem dados ou fala de dados recebe o guia, como hoje: a qualidade da resposta não depende da economia.
- **Latência:** a primeira consulta de cada camada, e a primeira depois de 10 minutos, abre um banco. Numa medição na VM, fora do servidor e sem a trava da 2026-12-22-03, reabrir um banco de 1 milhão de linhas e contar levou de 114 a 176 ms (4 rodadas). O plano mede no motor real.
- **Memória:** cada camada aberta reserva até 192 MiB numa máquina pequena e até 2 GiB numa grande. O risco vai para o charter até a 2026-12-22-06.
- **Disco:** até a 2026-12-22-08, a camada de sala ou de bot apagado fica no disco, sem acesso por nenhuma rota.

## Verificação e mudança

**Critérios de aceite**
1. A pessoa B não alcança a camada da pessoa A por aba, linhas, imagem, export, turno, página, stream ao vivo ou stream repetido.
2. A tabela da sala aparece a quem vê a sala e em nenhuma conversa privada, inclusive a de quem a carregou.
3. O dono do bot e quem tem `bots.manage` ou `server.manage` não alcançam a camada pessoal de outra pessoa.
4. Duas conversas privadas da mesma pessoa com o bot veem as mesmas tabelas.
5. Uma pessoa sem permissão administrativa usa a aba inteira na própria conversa.
6. O anexo da própria conversa carrega; o de outra conversa, a pasta comum do bot e o banco de outra camada, não.
7. A conversa sem pessoa é lida por quem tem `bots.manage` e lê o bot, e não se mistura com a pessoal dele.
8. Conversa sem dados e sem pedido de dados recebe só a linha curta, mesmo que outra camada do bot tenha dados.

**Documentos:** emenda da ADR 0011; charter de Servidor e conversas; `docs/verification/identity.md` e `docs/verification/data.md`.

**Rollout:** servidor e web no mesmo PR, porque o contrato muda nos dois. Sem migração.
