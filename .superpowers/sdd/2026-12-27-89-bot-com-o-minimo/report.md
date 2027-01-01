# 2026-12-27-89 — relatório

Studio S5: um bot novo nasce só com identidade, modelo, linha de conversa e memória própria; tudo o mais entra por conexão. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-89.md) · [spec](../../../docs/contexts/provedores-e-ferramentas/specs/2026-12-27-bot-com-o-minimo-e-conexoes.md) · [plano](../../../docs/contexts/provedores-e-ferramentas/plans/2026-12-27-bot-com-o-minimo-e-conexoes.md).

## Resultado

| Parte | O que ficou |
| --- | --- |
| Base (T3 a T6) | campo `connections`, uma função que o lê, cópia, piso, auditoria e recorte; o que se liga ou desliga vale na mensagem seguinte |
| Caminhos (T7 a T9, T11 a T13) | conectar e desconectar; criar com conexões; restaurar; modelos de bot e bot pessoal; pacote que pede e nunca concede; bot que cria bot |
| Pedido (T10) | o bot diz o que falta, registra o pedido e não concede |
| Telas (T15) | conexões na ficha, “+” do setor, avisos no mapa; lista no importar; painel de computador sem conexão |
| Skills embutidas | `dmzbot-docs` e `social-posts` são conexões |
| Virada (T14) | o bot tem só o que alguém conectou; computador pede conexão também para a pessoa |
| Medidas e qualidade | roteiro de medida da mudança de capacidade, casos da T16 |

## Testes e gate

- **Virada (T14, SHA b73b59e629):** ver o ledger, “T14”. Ensaio com o efeito ligado sobre 494 arquivos, depois conjunto fixo e tipos na VM.
- **Gate completo:** aguarda o gate único do goal c.
- **T16, rodada com modelo real (SHA 44ce64207b, claude-sonnet-5-5):** nenhuma regressão. Dos 18 modelos de bot, 15 passaram com tudo e com a lista; `social`, `research` e `writer` falharam nas duas versões (0/3), então para eles a rodada não mostra que o modelo não piora. Casos extras 4/4; bot mínimo 10/12; `cria-bot` 0/3 nas duas. Números por caso no ledger, “T16”.
- **Consertos da T16 (SHA 2b2970642e):** `minimo-webhook`, `minimo-configuracao` e `cria-bot` passaram, 1 vez cada neste SHA (antes do enxugamento do catálogo, 3/3 nos três). Os outros casos não foram repetidos. Total da T16: US$ 6,62.
- **Depois dos consertos:** `server/drivers` com 305 arquivos verdes, 2 pulados e 2 vermelhos (6023 testes passam, 2 caem, 5 pulados); importadores e demais focados 77 arquivos, 878/878. Os dois vermelhos não vêm deste SHA: `chat-direct-mcp` cai também na base, e o caso de `claude-turns-5` passa sozinho (48/48).

## Conferência

Telas conferidas a 390, 1024 e 1440 px, em pt-br e en, com dados de teste: ficha e conexões (app real a 390), importar, painel de computador. O teclado foi conferido na ficha, na prévia, no “Conectar” do pedido e no diálogo de importar. As capturas estão fora do repositório. O bloco de caixas de “Mais opções” não teve protótipo nem captura.

## Desvios

- A fonte `package` do turn-taint não foi criada (decisão 5 do preparo, Chefe, por delegação).
- A web não tem tela para restaurar: o resumo do que volta é da API (Chefe, por delegação).
- `dmzbot-docs` e `social-posts` viraram ids de `connections` sem piso do gerente (Chefe, por delegação).
- A lista de conexões do “Novo bot” curto não tira nada antes de criar; tirar é em “Mais opções”.

## O que não tem prova

- Codex real (T1 e a parte do Codex na T2): prova do usuário. Até lá o Codex não declara o que sabe tirar.
- Teclado virtual de um celular real.
- O ensaio de 494 arquivos não foi repetido sobre o SHA final.
- Modelo real: `social`, `research` e `writer` falharam também com o bot com tudo (a busca do `research` é negada pelo runner da medida).
- A rodada da T16 não mede e-mail, voz, computador, navegador em uso, geração de imagem, apps da empresa nem a skill `social-posts`.

## Um pacote de terceiro pode ganhar uma máquina compartilhada

**Um bot importado de um pacote, sem o sim de quem importa, usa o computador do grupo em que for posto ou, sem grupo, o computador geral, como qualquer bot**, com os arquivos e os logins de navegador que estiverem nessa máquina. É um pacote de terceiro ganhando máquina compartilhada sem ninguém ter dito sim a isso. Vale a spec (o concedido ao grupo ou a todos já é concessão), o padrão do administrador segue por cima, e a decisão é do Chefe, por delegação, revisável.

## Limites declarados

- Bot sem computador ainda mostra “Auto” no seletor de lugar da conversa.
- Bot restaurado ou importado antes da virada tem o navegador desligado e “Off” no lugar gravados: conectar não abre o navegador (é um limite, que se liga na ficha por quem pode) nem tira o Off (a pessoa troca em “Funciona em”).
- O painel de um bot sem computador não oferece dormir nem apagar uma máquina que sobrou (que pode cobrar); isso fica em Configurações › Computadores.
- Um link de desktop da Boat aberto antes do disconnect não é recolhido.
- Para quem não configura o bot, a leitura das conexões é recusada (403), e a tela não diz quem pode conectar.
- O limite do gerente não tem campo de computador.
- O padrão do grupo não é aplicado a bot importado.
- O aviso de 409 ao importar é só em inglês.

## Defeitos achados

- Pacote importado com o sim só para navegador nascia sem navegador.
- Bot importado sem o sim não podia ser conectado depois.
- Junção anterior quebrava a ficha (`CONNECTIONS is not defined`).
- Visor VPS continuava abrindo depois do disconnect.
- Desfazer a linha da virada abria navegador e computador em bot importado sem pedidos; o importador passou a fechar pela leitura em vigor, como a restauração.
- Modelo real (T16): o bot não sabia pedir o que falta de fora nem sobre o app, e o criador não conhecia o id `web`. Consertado nos textos do motor.
- **Segurança, já estava na `main`:** importar um bot furava o padrão do administrador (`toolScope`, `mcpServers` e piso). O conserto entra com esta mudança.

## Anotado, sem conserto aqui

- `server/org-library.test.ts`, linha 700: o limite do padrão no Add da biblioteca não tem teste.
- O 409 do modelo da comunidade na galeria não tem teste.
- `scripts/testing/cloud-preview.tsx` está fora de todo tsconfig.
- `server/room-bot-close.e2e.test.ts`, linha 61: nega uma ferramenta que não existe.
- O seletor de lugar mostra “Auto” para bot sem computador (só o rótulo: o servidor não monta nada e avisa no turno).
- “Capacidade fictícia no catálogo não aparece em bot nenhum” não tem caso de execução; quem garante é o tipo de `HOW_A_BOT_HAS_IT` e `shared/connections.test.ts`.
- `turnProvider` responde `box` para `runOn: "cloud"` de bot sem computador; nada é montado.
- Sem caso de lista inteira do que o motor recebe: aplicar `propose_team_setup`, o “Add” da biblioteca, `create_bot` com `copy_from_bot_id` e o `group_setup` do DmzBot que nomeia o grupo. O caso de grupo chama a rota interna, não a ferramenta.
- `scripts/` fica fora de todo tsconfig.

## Aviso ao usuário: o ambiente de testes

Depois de atualizar, **todos os bots de lá ficam com o mínimo** (memória, conversas, cartões). Nada se apaga: servidores, apps, pastas, rotinas, canais e skills da biblioteca seguem como estão. Antes de cobrar trabalho deles, conecte em cada bot, na ficha, o que ele usa:

- Terminal e arquivos, Web, Subagentes, navegador, computador.
- Dados e extração, Páginas e apps, Rotinas e esperas, Imagens e vídeo, Voz, E-mail, Pesquisa.
- Trabalho entre bots, Configuração e equipe, Credenciais e logins, Criar skills.
- As skills embutidas `dmzbot-docs` e `social-posts`.

Um bot que precisa de algo diz o que falta e registra o pedido em “O que falta”. Rotina ou webhook que roda sozinho termina dizendo o que faltou, sem esperar resposta.

## Rastreabilidade

Cenários são os critérios de sucesso da spec. “Teste” cita o arquivo que o prova.

| Requisito | Aceite | Tarefa | Teste e resultado observado | SHA | Evidência |
| --- | --- | --- | --- | --- | --- |
| 1 | bot sem modelo recebe só o mínimo e o concedido, na lista que foi ao motor | T14 | `server/born-tools.e2e.test.ts`, 13 casos verdes, 12 deles com a lista inteira | 0bda5909e6 | ledger, T14 |
| 2 | capacidade nova não aparece em bot que já existia | T3, T14 | `shared/connections.ts` não compila sem dizer como o bot a tem; a lista gravada não muda | b73b59e629 | ledger, T3 |
| 3 | nenhum caminho conecta mais que a tabela | T7 a T13 | testes de `connect_bot`, `may-connect`, restauração, pacote e bot que cria bot, verdes nas entregas; não há um teste por célula conferido aqui | b73b59e629 | ledger |
| 4 | vale no turno seguinte, sem perder a conversa | T6 | testes da T6; verdes na entrega dela, não rodados de novo no fecho | b73b59e629 | ledger, T6 |
| 5 | trabalho sem pessoa nunca espera por capacidade | T10 | testes da T10; verdes na entrega dela, não rodados de novo no fecho | b73b59e629 | ledger, T10 |
| 6 | testes da 2026-12-28-04 sem mudança de expectativa, salvo onde a P8 diz | T14 | **não atendido como escrito** (ver abaixo) | be39c78ebf | ledger, T14 |
| 7 | modelo declarado faz o mesmo que o bot com tudo, com modelo real | T16 | **atendido em parte:** nenhuma regressão; 15 dos 18 modelos passaram nas duas versões; `social`, `research` e `writer` falharam nas duas, sem prova para eles | 44ce64207b | ledger, T16 |

**Critério 6.** A virada deixou de gravar o fechamento de navegador e computador na restauração e na importação: sem conexão o bot já não tem nenhum dos dois, o que os testes passaram a provar por `hasBrowser`, `hasComputer` e `connections`. Por isso mudaram de expectativa, fora do que a P8 diz:

- `server/identity/team-backup-config.e2e.test.ts`
- `server/team-backup.test.ts`
- `server/identity/template-limits.e2e.test.ts` (`CLOSED`)
- `server/package-import.test.ts`
- `server/team-backup-connections.test.ts` (o que o bot de um pacote nasce com)

Pela P8, mudaram `server/inherited-apps.test.ts` e `server/store.test.ts`.
