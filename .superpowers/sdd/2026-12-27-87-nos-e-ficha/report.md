# 2026-12-27-87 — relatório

Studio S3: os nós abrem no próprio mapa e a ficha do bot substitui a janela de configuração. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no `ledger.md`.

## O que foi entregue

| Entrega | O que ficou | Pull request |
| --- | --- | --- |
| Matriz e servidor (T1 a T3) | a configuração do bot conferida nas rotas por nove perfis; quem não edita deixa de receber instruções, pasta, comandos e ferramentas; bloquear e desbloquear app e skill pelo Studio | #898, #901, #906, #908, #920 |
| Peças dos nós e da ficha (T4 a T12, T19) | moldura, nós Ferramentas, Pastas, Skills, Memória, Rotinas, Ligações e Canais; a ficha inteira; destinos, busca e “Conversas” | #965, #985, #991, #996, #1022, #1058, #1081, #1090, #1107, #1186 |
| Correções achadas no caminho | limites de conta de apps, cópia de bot, `team apply`, religar app, app sem lembrança, desfazer do Studio, restringir sim e ampliar não, “Novo bot com limites…” | #924, #930, #946, #947, #948, #958, #968, #973, #1003, #1115, #1169 |
| Troca de tela (T13 a T15) | “Configurar” abre no mapa; celular em página inteira; nós de setor e empresa; notas da própria pessoa no nó Memória | #1225 |
| Canais, conexão e grupos (T19b, T20, T20b) | conectar, parear, contatos, conversa de teste, vincular a própria conta, grupos do mensageiro e criar canal pelo setor, pela empresa e pelo bot | #1226, #1230 |
| Desempenho (PR 1b) | a ficha chega em duas etapas | #1228 |
| Demandas e Operação (T17, T18) | as duas visões no seletor do topo, com a linha única ligada | #1229 |
| Quem conectou | o nó de canal diz “Conectado por” a quem o administra | #1231 |
| Retirada (T16) | saem a janela e o painel antigos do bot; o que só os testes deles provavam passou aos testes dos nós | branch da mudança |
| Responder pelo canal (T21) | quem assumiu a linha escreve e a mensagem sai pelo canal | branch da mudança |

## Alvos de desempenho do plano: cumpridos em parte

Medido na `main` com o #1231, produção, 300 nós, VM de 16 núcleos sem placa de vídeo, carga de 5 a 26 (`orquestracao/medicoes-87-t15.md`, “Final na main #1231”). Abrir, do clique em “Configurar” ao quadro pintado, mediana / pior em ms:

| | topo da ficha (primeiro quadro) | ficha inteira |
| --- | --- | --- |
| fria | 194 / 309 | 410 / 565 |
| reaberta | 126 / 240 | 236 / 563 |
| terceira | 118 / 300 | 212 / 496 |
| segundo bot | 164 / 459 | 262 / 516 |

- **Abrir em até 200 ms:** o primeiro quadro cumpre na mediana. A ficha inteira não cumpre em nenhum caso. A janela substituída abria em 60 a 138 ms na mesma máquina.
- **50 quadros/s com dez abertos:** no mesmo setor, 52 a 58 a 1440×900 e 52 a 55 a 3840×2160; espalhados, 48, abaixo do alvo.
- O `studio-frames.measure.ts` do repositório não separa as duas etapas na abertura (dá um número entre o topo e a ficha inteira) e não mede reaberta nem segundo bot. A navegação dele concorda com a outra medição.
- Não medido: máquina livre depois do PR 1b, placa de vídeo, tela real e toque.

## Pendências com o usuário

### O alvo de 200 ms

Vale para o primeiro quadro ou para a ficha inteira? Recomendação: para o primeiro quadro, que é o que a pessoa vê e já cumpre. Levar a ficha inteira a 200 ms pede montar só ao rolar o que fica abaixo da dobra, o que é decisão de desenho.

### Código morto, fora da lista aprovada (U1): apagado

O usuário aprovou em 31/12 (`G25`). Cada nome da lista foi conferido sem uso na integração `d9fc284ab8` e saiu, com os testes e os textos que só ele usava (62 chaves em `en.json` e `pt-br.json`) e os hashes de chaves que não existem mais (142 entradas em `source-hashes.json`).

- **Ficou um:** `DefaultBotHideNavRow` segue em uso por `DefaultBotHideRow`, na identidade do bot novo. Só deixou de ser exportado.
- **Foi junto:** `docs/verification/bot-settings.md` e o link para ele, que descreviam só a superfície apagada.
- **Teste que usava peça apagada e prova outra coisa:** a busca de configurações (`find-setting`, `targets`) lê a lista antiga de seções de `src/testing/old-bot-sections.ts`; o cartão do modelo leve e o `useBotApps` foram adaptados; `Conversations.dom.test.ts` passou a montar a página e o botão de nova conversa, e perdeu os nove testes que eram só do cartão.

### Provas do usuário

- Teclado virtual de um celular real não cobre o campo em edição; girar o aparelho.
- Pareamento real do WhatsApp e Telegram com bot real, pelo modal.
- Resposta pelo canal chegando a um contato real.
- Capturas das telas novas, em Midnight e Daylight.

### Decisões tomadas por delegação, a confirmar

- Quem não vê os recursos do bot ganha na ficha o chip “Memória”, só com as próprias notas sobre ele.
- Quem edita o bot sem ser dono, sem gerir e sem `bots.manage` vê na ficha a pasta só para ler, e não os apps e servidores (spec emendada).
- Cada linha do nó Ferramentas oferece “Conceder a…” e pode ser arrastada, sem protótipo.
- “Padrões gerais” da empresa é o “Padrões para novos bots” de sempre.
- A demanda e a linha abrem dentro da página do Studio; a leitura da linha diz o que a pessoa pode fazer nela.
- A leitura da linha entrega a mensagem do contato sem o invólucro que o bot lê e, do trabalho repassado, só o que saiu dele, marcado como resultado de um bot.

### Perguntas abertas

- **Feito (`G13`, aprovado em 31/12):** o dono, ou quem responde pelo bot da organização, é avisado na caixa pessoal quando nenhuma conta a que o bot está limitado segue conectada (`account-gone-notices.ts`). Uma vez por bot e app; encerra quando ele volta a ter uma conta. Só leitura completa das contas da empresa conta. A linha não leva toque até os apps: a caixa não tem esse gesto. A linha da caixa expira em 30 dias: se a conta continuar fora, o aviso sai de novo então (aceito pelo Chefe). Quem deixa de poder mudar os apps perde a linha, e quem responde hoje é avisado na leitura seguinte. Limites: depois de escolhida a conta nova, o aviso pode levar até a próxima leitura para sumir; e a falta só é notada quando alguém abre os apps ou o bot tenta usar.
- A spec da 2026-12-27-96 diz que o responsável do setor vê os grupos do canal; o servidor só os manda a quem administra o canal, e vale o que mostra menos.

## Limites conhecidos

- A lista do celular só oferece “Configurar” na linha do bot.
- A paridade por teste prova que cada linha da matriz existe na tela; o que cada perfil pode nas linhas sem caso de tela é provado nas rotas.
- Os diálogos da empresa perdem o texto se o nó for desmontado.
- O nó de canal não desconecta. A tela não sabe se o serviço lista grupos e mostra a recusa do servidor. Acompanha e Atua aparecem desligados.
- Quem conectou se perde se o servidor reinicia no meio do pareamento.
- Responder pelo canal: o que não saiu só muda na tela quando a linha é relida, e o reenvio de uma resposta não enviada não tem botão. Se o servidor cair entre gravar e mandar, a tela não reenvia depois que a mensagem aparece.
- A conversa de uma linha aberta pelo chat (`/api/threads/:id/messages`) segue mostrando o invólucro.
- O app não mostra “carregando” enquanto o código de uma tela ainda não chegou.

## Sobras, fora desta mudança

- `set_bot_app` e `set_bot_skill` pedidos ao bot em conversa (fatia própria).
- A tela de Skills mostra a chave da biblioteca a quem a rota recusa.
- O responsável do setor troca o perfil de capacidades sem receber a lista.
- “Rever memória emprestada” não tem rota; `botAccess.cardRefusal` não tem chamador.
- Abrir o computador e a última tela, conectar um app e a chamada ao vivo com provedor real não foram exercitados.

## Verificação

O que cada entrega rodou e não rodou está no `ledger.md` e no corpo do pull request dela. A T16 e a T21 entraram na branch da mudança sem execução no Actions; o gate abaixo é a delas. Roteiros de navegador da mudança: `studio-config-ui` e `studio-channels-ui`. O `studio-config-ui` é instável num ponto (linha 163, interruptor de uma habilidade ainda não desenhado depois do Escape) e passou na repetição.

**Gate completo, sobre a ponta da branch (504b93d911):** run 52764375007, 26 trabalhos verdes. O primeiro gate, sobre 749cf38e16 (run 52757873995), caiu num roteiro de tela que ainda abria a janela antiga (`tool-selection-ui`), consertado em 5dd7dc8224.
