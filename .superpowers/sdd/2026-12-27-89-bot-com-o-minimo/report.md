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
- **Gate completo:** @@GATE@@ (run @@RUN@@).
- **T16, rodada com modelo real:** @@T16@@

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
- A lista inteira recebida pelo motor falso para restauração, cópia, bot pessoal, criação em grupo e “Novo bot” com modelo, e a lista inteira no pacote com o sim e no bot com tudo, hoje conferidos só em parte (revisão da T14, item 2): @@BORN@@
- Modelo real: pendente da T16.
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
- **Segurança, já estava na `main`:** importar um bot furava o padrão do administrador (`toolScope`, `mcpServers` e piso). O conserto entra com esta mudança.

## Anotado, sem conserto aqui

- `server/org-library.test.ts`, linha 700: o limite do padrão no Add da biblioteca não tem teste.
- O 409 do modelo da comunidade na galeria não tem teste.
- `scripts/testing/cloud-preview.tsx` está fora de todo tsconfig.
- `server/room-bot-close.e2e.test.ts`, linha 61: nega uma ferramenta que não existe.
- O seletor de lugar mostra “Auto” para bot sem computador (só o rótulo: o servidor não monta nada e avisa no turno).
- “Capacidade fictícia no catálogo não aparece em bot nenhum” não tem caso de execução; quem garante é o tipo de `HOW_A_BOT_HAS_IT` e `shared/connections.test.ts`.
- `turnProvider` responde `box` para `runOn: "cloud"` de bot sem computador; nada é montado.
- Os dois casos “com conexões” de `born-tools.e2e` aceitam uma ferramenta a mais.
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
| 1 | bot sem modelo recebe só o mínimo e o concedido, na lista que foi ao motor | T14 | `server/born-tools.e2e.test.ts`, verde | b73b59e629 | ledger, T14 |
| 2 | capacidade nova não aparece em bot que já existia | T3, T14 | `shared/connections.ts` não compila sem dizer como o bot a tem; a lista gravada não muda | b73b59e629 | ledger, T3 |
| 3 | nenhum caminho conecta mais que a tabela | T7 a T13 | testes de `connect_bot`, `may-connect`, restauração, pacote e bot que cria bot, verdes nas entregas; não há um teste por célula conferido aqui | b73b59e629 | ledger |
| 4 | vale no turno seguinte, sem perder a conversa | T6 | testes da T6; verdes na entrega dela, não rodados de novo no fecho | b73b59e629 | ledger, T6 |
| 5 | trabalho sem pessoa nunca espera por capacidade | T10 | testes da T10; verdes na entrega dela, não rodados de novo no fecho | b73b59e629 | ledger, T10 |
| 6 | testes da 2026-12-28-04 sem mudança de expectativa, salvo onde a P8 diz | T14 | **não atendido como escrito** (ver abaixo) | be39c78ebf | ledger, T14 |
| 7 | modelo declarado faz o mesmo que o bot com tudo, com modelo real | T16 | @@T16@@ | — | — |

**Critério 6.** A virada deixou de gravar o fechamento de navegador e computador na restauração e na importação: sem conexão o bot já não tem nenhum dos dois, o que os testes passaram a provar por `hasBrowser`, `hasComputer` e `connections`. Por isso mudaram de expectativa, fora do que a P8 diz:

- `server/identity/team-backup-config.e2e.test.ts`
- `server/team-backup.test.ts`
- `server/identity/template-limits.e2e.test.ts` (`CLOSED`)
- `server/package-import.test.ts`
- `server/team-backup-connections.test.ts` (o que o bot de um pacote nasce com)

Pela P8, mudaram `server/inherited-apps.test.ts` e `server/store.test.ts`.
