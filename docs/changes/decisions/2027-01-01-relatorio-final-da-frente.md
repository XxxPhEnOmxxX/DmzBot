# Relatório final da frente de 27/12 e das correções (goal de 30/12, versão c)

Escrito em 01/01/2027 sobre `integracao/2026-12-30` em `dfa51e91e5` e sobre as branches `mudanca/<id>`. É um resumo: o detalhe está no `report.md`, no `ledger.md` e no registro de cada mudança. Nenhum teste foi rodado para escrevê-lo. Nenhuma mudança é marcada `verificada`, que é só do usuário.

## Gate completo

- **Resultado:** verde em `dfa51e91e5`: as 25 partes e a conferência final passaram (01/01/2027, 15h54 UTC). Depois dele entram só documentos.
- **Run:** 53159736012

O gate roda só Linux e navegador: Windows e macOS não são verificados. Os pesos das partes do gate contam os arquivos da frente, e o e2e dos gatilhos ficou dividido em seis arquivos, para cada parte caber no tempo.

Durante as entregas, cada uma rodou só testes focados, na máquina de desenvolvimento. Antes do gate, `typecheck`, `lint`, `vite build` e os evals inteiros passaram na mesma máquina, em `e7be1c1388`.

Rodadas do gate:

- 1 (run 53154713540): caiu no lint;
- 2 (run 53157493625): caiu em dois testes velhos;
- 3 (run 53159736012): o resultado acima.

A `main` recebe tudo pelo PR #1233, e não tinha nada do goal c antes dele.

## Onde está cada mudança

A branch `integracao/2026-12-30` já recebeu tudo (`dfa51e91e5`): as mudanças da frente, as correções e a nova apresentação do bot ao passar de Acompanha para Atua (96).

| Mudança | O que é | Na integração | Prova do usuário |
| --- | --- | --- | --- |
| 85 | leitura única da estrutura (Studio) | sim | não precisa de serviço real |
| 87 | nós e ficha do bot | sim | pendente |
| 88 | mudanças com consequência e ligações | sim | pendente |
| 89 | bot nasce com o mínimo | sim | pendente |
| 90 | pessoas no Studio | sim | pendente |
| 91 | configurar por linguagem natural | sim | pendente |
| 92 | curador de skills | sim | pendente |
| correções | 29-xx e 31-xx | sim | em parte |
| 94 e 95 | Telegram e WhatsApp por QR Code | sim | pendente |
| 96 | canais em grupo | sim | pendente |
| 97 | bot que escreve primeiro | sim | pendente |
| 98 | WhatsApp pela API oficial | sim | pendente |
| 99 | gatilhos e canais de evento | sim | pendente |

Relatórios: `.superpowers/sdd/2026-12-27-<pasta>/report.md`, com as pastas `85-studio`, `87-nos-e-ficha`, `88-mudancas-e-ligacoes`, `89-bot-com-o-minimo`, `90-pessoas`, `91-linguagem-natural`, `92-curador-de-skills`, `94-telegram`, `95-whatsapp`, `96-grupos`, `97-bot-que-escreve-primeiro`, `98-whatsapp-oficial` e `99-gatilhos-e-canais-de-evento`. Registros: `docs/changes/registro/<id>.md`.

## Por mudança

Em todas, "automático" quer dizer teste focado, com motor falso e serviços falsos. "Navegador" quer dizer roteiro ou capturas tiradas por agente e olhadas pelo Chefe, não pelo usuário.

### 2026-12-27-85: leitura única da estrutura

- **Entrou:** o servidor entrega a estrutura inteira numa leitura, recortada pelo que cada um pode ver; operações com prévia, confirmação e desfazer; atualização ao vivo, também das skills.
- **Verificação:** automático (423 focados e 71 e2e em 31/12); medição em servidor real, com o alvo atingido (98 bots abaixo de 0,3 s, com a máquina carregada); `verify-dmz` com duas pessoas.
- **Sem prova:** tempo com a máquina calma.
- **Limites:** cortes de velocidade 6 e 7 não feitos; 302 bots passam do alvo (informação).
- **Espera o usuário:** testar; os 11 itens de "Para confirmar ou desfazer" do relatório.

### 2026-12-27-87: nós no mapa e ficha do bot

- **Entrou:** a janela de configuração saiu; os nós abrem no mapa; canais, grupos, demandas, operação e resposta pelo canal.
- **Verificação:** automático e roteiros de navegador. É a única com gate completo próprio já verde: run 52764375007, sobre `504b93d911`. O que entrou depois não está coberto por ele.
- **Sem prova:** teclado de celular real; pareamento real; resposta pelo canal a um contato real.
- **Limites:** a ficha inteira não abre em 200 ms (o primeiro quadro abre, e é essa a meta decidida); 48 quadros/s com dez nós espalhados; um roteiro de tela é instável num ponto.
- **Aprovados por você em 31/12 e feitos só no fim:**
  - apagar o código morto da retirada: feito (`b74bfad578`). Da lista só ficou `DefaultBotHideNavRow`, que está em uso.
  - avisar o dono quando a conta conectada troca de id: feito e revisado (`7259bdaabd`). Limites: a falta só é notada quando alguém abre os apps ou o bot tenta usar; se a conta continuar fora, o aviso volta em 30 dias; o aviso não leva com um toque aos apps; depois de escolhida a conta nova, pode levar até a leitura seguinte para sumir.

### 2026-12-27-88: mudanças com consequência e ligações

- **Entrou:** grupo nasce em montagem; prévia de ganhos e perdas; arraste; ligações como operações com histórico; recado entre bots pessoais; ligações da administração; histórico com desfazer.
- **Verificação:** automático; navegador na janela "Ligações" com os três papéis, pt-BR e inglês, larga e estreita.
- **Sem prova:** o arraste de ferramenta sobre bot só foi capturado em tela muito larga; o cartão "Abrir como tarefa" só por teste, porque a linha única está desligada; mensageiro em grupo em montagem sem ponta a ponta próprio; um critério da spec parcial (gesto com menu e teclado nas três larguras).
- **Limites:** seção "Limites declarados" do relatório (destinos lentos com centenas de bots, grupo arquivado, marca só na visão Ligações).
- **Depois:** o "Conectar" da prévia de ligação leva à linha das conexões na ficha do bot (`607e75af63`).
- **Espera o usuário:** testar; rever o que mudou em relação ao protótipo de puxar a linha.

### 2026-12-27-89: bot nasce com o mínimo

- **Entrou:** um bot novo tem só identidade, modelo, conversa e memória; o resto entra por conexão.
- **Verificação:** automático; rodada com modelo real (US$ 6,62): sem regressão; 15 dos 18 modelos de bot passaram.
- **Sem prova:** os modelos `social`, `research` e `writer` falharam com e sem a mudança; Codex real; teclado de celular real.
- **Defeito que já estava na `main`, consertado aqui:** importar um bot furava o padrão do administrador.
- **Defeito achado e consertado:** um bot Codex em ambiente isolado, sem computador, recebia na lista ferramentas de computador que o servidor sempre recusava (`b1af84308e`).
- **Espera o usuário:** duas coisas importantes. (1) Depois de atualizar, **todos os bots ficam com o mínimo** e é preciso conectar em cada um o que ele usa (lista no relatório). (2) Um bot importado de pacote, **sem o seu sim**, usa o computador do grupo ou o geral, com os arquivos e logins que estiverem nele; foi decidido pelo Chefe e pode ser desfeito.

### 2026-12-27-90: pessoas no Studio

- **Entrou:** pessoas como nós, com os canais por onde falam com o bot; convite com pedido; desfazer vínculo.
- **Verificação:** automático e o roteiro `studio-people-ui`.
- **Sem prova:** Telegram e WhatsApp reais; celular real.
- **Limites:** o e-mail de todos os ativos ainda sai pelo diretório (ver "Mudanças próprias a abrir"); a leitura do mapa com 2.000 pessoas passa do alvo de tempo.
- **Espera o usuário:** a prova das pessoas, depois das de Telegram e WhatsApp; as perguntas "Para confirmar" do relatório.

### 2026-12-27-91: configurar por linguagem natural

- **Entrou:** ferramenta `studio` para o DmzBot de cada pessoa, marca no mapa, pedido no mapa, desfazer, montar equipe com a permissão da tela, campos da ficha e "quem usa" (só tira).
- **Verificação:** automático; navegador com três papéis, pt-BR e inglês.
- **Sem prova:** **nenhum modelo real usou a ferramenta**; parte das recusas de "quem usa" só por e2e ou pela resposta do servidor, sem tela.
- **Defeito de permissão que já estava na `main`, consertado:** quem não gerencia conexões conseguia ligar um servidor de ferramentas a um bot pelo "montar equipe" na conversa.
- **Limites:** seção "Limites conhecidos" do relatório; os textos de alguns cartões de campo da ficha saem só em inglês.
- **Espera o usuário:** a prova com modelo real, com você presente (12 pedidos no plano).

### 2026-12-27-92: curador de skills

- **Entrou:** skill aprendida e não usada para aos 14 dias e é arquivada aos 30, nunca apagada. **A passada nasce desligada** (`features.skillCurator`). A maior parte já está na `main` (#1134 e #1150).
- **Verificação:** automático; capturas em pt-BR.
- **Sem prova:** motor real (Claude e Codex); linhas na Atividade, leitor de tela, inglês.
- **Limites:** desfazer a exclusão de uma skill a recria sem a marca de autor; uma regra ditada por pessoa, sem a marca no texto, perde a proteção. Guardar a marca no desfazer é uma correção pequena, opcional.
- **Espera o usuário:** a prova com o Claude no ambiente funcional e, depois dela, ligar a chave.

### 2026-12-27-94 e 95: Telegram e WhatsApp por QR Code

- **Entrou:** os dois canais, completos contra serviços falsos, e a janela de conectar. **Nenhum está no registro de canais**, então ninguém os alcança.
- **Verificação:** automático; capturas da janela com respostas de mentira.
- **Sem prova:** tudo com o serviço real; imagem em arm64; voz.
- **Limites:** quem puser as linhas no registro precisa manter os grupos desligados. No Telegram, a linha escrita no plano abriria os grupos se não passar `groups: false`. No WhatsApp, a chave e o teste que desligam os grupos só estão na branch `prova/2026-12-27-94-95`. Não há teto para afrouxar os limites de envio, só o aviso.
- **Espera o usuário:** bot de teste no Telegram; número descartável no WhatsApp.

### 2026-12-27-96: canais em grupo

- **Entrou:** o bot participa, quando chamado, de um grupo autorizado. Os modos **Acompanha** e **Atua** estão escritos; por sua decisão de 01/01 entram **ligados**, só com o canal simulado. Ao passar de Acompanha para Atua, o bot se apresenta de novo e, até o aceite, não lê nem responde (`3bb389ab0b`); a tela e a prévia dizem isso (`f56d8e9bcc`). Limites: voltar a Acompanha antes do aceite exige nova apresentação, e, se o serviço recusar as falas no grupo, ele fica sem leitura até uma passar; o que foi escrito entre a troca e o aceite não é lido.
- **Verificação:** automático, com os três exemplos de ponta a ponta no canal simulado; **prova com Claude real 10/10** (cerca de US$ 0,70).
- **Sem prova:** a prova real **não exercitou a barreira de execução** (o modelo recusou sem tentar; ela só está provada com o motor falso) nem a gravação de nota no grupo; o roteiro commitado não foi repetido com o real; Telegram e WhatsApp reais.
- **Defeitos achados e consertados:** skill do MCP pessoal do dono visível a gente de fora; o sim pedido num grupo não chegava à conversa direta; o WhatsApp não gravava o que o bot lê em grupo já conhecido.
- **Limites:** palavra de gatilho dita em nota de voz não chama o bot; autorizar enquanto a saída está sendo pedida ainda tira o bot; uma falha de um teste de apagar grupo (1 em 7, não repetida em 20) ficou sem causa; a tela tem cinco ramos por serviço.
- **Espera o usuário:** prova nos grupos reais.

### 2026-12-27-97: bot que escreve primeiro

- **Entrou:** "parar", limites, ordem com cartão, recado de desconhecido, automação que escreve a telefone provado, telas.
- **Verificação:** automático, com os exemplos **só no canal simulado**.
- **Sem prova:** nenhum serviço, canal, motor ou app real, nem o catálogo do Composio; a 21ª resposta de um assunto e alguns casos de contato sem servidor inteiro. **O dado que aceita consultar um número no WhatsApp (gasta um contato do dia, vale 24 h) ainda espera a sua confirmação.**
- **Defeitos achados e consertados:** uma mensagem de contato podia render 7 mensagens do bot para fora; número sem código de país podia virar o número de um estranho; um turno misturava assuntos e o relato de uma pessoa ia a outra; citar uma mensagem levava o assunto de outra pessoa; o "parar" cancelava a promessa do bot calado. Seis testes de permissão apagados por um commit foram repostos.
- **Limites:** seção "Limites declarados" do relatório.
- **Espera o usuário:** o roteiro da prova real.

### 2026-12-27-98: WhatsApp pela API oficial

- **Entrou:** a conexão, os modelos, a janela de 24 h, as telas e o cadastro de contato por telefone. O tipo **não está no registro**: só depois da prova.
- **Verificação:** automático contra um serviço falso; capturas.
- **Sem prova:** **nenhuma chamada à Meta**; o PIN não é procurado no log; teclado e leitor de tela.
- **Dois riscos para você saber:** um modelo de "utilidade" não passa pela trava de mesmo texto (só o limite do dia, até 1.000, e o ritmo); uma cópia do servidor com os mesmos dados, em outro endereço, **toma o número do original**.
- **Limites:** resposta já aceita e agendada sai mesmo que a autorização seja retirada depois; um arquivo recebido que falha por mais de 3 minutos vira só um aviso ao bot.
- **Espera o usuário:** a prova com número real (roteiro `prova-real.md`), e com ela a frase "use a API oficial" no aviso do QR Code.

### 2026-12-27-99: gatilhos e canais de evento

- **Entrou:** gatilhos de palavra, pessoa nova e canal caído; canal de evento como nó.
- **Verificação:** automático, com os três exemplos de ponta a ponta e o servidor morto em pontos do caminho.
- **Telas:** o nó aberto em 1024 px termina acima da pílula de conversa (`994f8dfa9a`). Limite: ele não encolhe abaixo de 160 px, então um nó arrastado até o pé do mapa ainda pode ficar sob a pílula.
- **Sem prova:** serviço e modelo reais; queda no meio de um fim por cancelamento; capturas em 1024 px.
- **Limites:** o gatilho de palavra e o de pessoa nova **ainda não disparam**: `features.singleLine` segue desligada (Acompanha e Atua ligados não bastam); no WhatsApp, a entrada no grupo chega sem nome; voz não dispara; bloqueio de outro dia a quem hoje entra por outro identificador pode não ser reconhecido; sem a linha única ninguém lê a conversa de "canal caiu".
- **Espera o usuário:** o roteiro U4 do relatório.

### Correções de 29/12 a 31/12

| Correção | O que resolve | Situação |
| --- | --- | --- |
| 28-04, 29-01, 29-02, 29-03, 29-14, 29-19, 29-20, 29-29 | configuração de bots, refeita após reinício, apps pessoais, recusa de permissão, comando de frota, lista no telefone, teste instável, idioma | já na `main` antes do goal; o goal só fechou estados |
| 29-13 | avisa o passo de fluxo que o bot não vai rodar | integração |
| 29-22 | apagar conversa não deixa o texto no Codex | integração; revisora aprovou; conferida com Codex 0.177.4 sem rede |
| 29-31 | "Ver tudo" mostra os bots em equipe pequena | integração; o relato "o mapa não se reenquadra" fechou sem código, por não reproduzir |
| 29-36 | destino do arraste e anel de foco nos dois temas | integração |
| 29-39 | o servidor não manda os nomes dos apps pessoais a quem edita o bot | integração |
| 31-01 | exportar a equipe falhava por uma sala que quem exporta não lê (também na `main`) | integração |
| 31-02 | ferramenta que grava com nome de leitura contava como leitura (**permissão, na `main`**) | integração |
| 31-03 | aviso em inglês na tela em português | integração |
| 31-04 | o log gravava os 70 primeiros caracteres do que a pessoa digitava (**na `main`**) | integração; logs antigos continuam com o que têm |

## Achados durante a execução

### Defeitos consertados que já estavam na `main`

Importar bot furando o padrão do administrador (89); ligar servidor de ferramentas sem permissão pelo "montar equipe" (91); ferramenta que grava contando como leitura (31-02); texto de conversa no log (31-04); exportação que falhava (31-01). Até o gate e a junção, a `main` continua com eles.

### Não consertados

- **Isolamento:** a caixa do turno de um bot consegue gravar no diretório pai da pasta do Codex do servidor e trocá-la por um link. Correção própria logo depois desta frente (você aprovou).
- **Instalação rodando como root:** bot em acesso total falha todo turno (`claude` recusa). Visto na prova da 96; reprodução em `orquestracao/achados-fora-da-frente.md`.
- Toda linha da caixa pessoal entra no contexto do modelo do bot pessoal; vale conferir o que mais chega ali com conteúdo de terceiros.
- Rotina, webhook, app e canal de entrada seguem mandando o nome do responsável a quem não pode ver a pessoa. É mudança própria a abrir.

### Mensageiros de ponta a ponta

219 verdes, 10 pulados e nenhum vermelho em `43c4da835b`, com os modos desligados (exec-rev2, `pesos-exec-rev2-43c4da835b.tsv`); os de grupo e gatilho, 71 verdes em `e3f1e7daf0`, com os modos ligados (exec-97e). Nenhum deles com serviço real.

### Limites apontados pela revisão (por leitura)

- Apagar canal ou bot deixa o que o gatilho guardou de um evento ainda não trabalhado até a passada seguinte.
- Um banco com grupo gravado como Acompanha ou Atua que nunca passou pela versão com os modos desligados retoma o modo; só há casos assim em teste ou prova.
- A revisora não rodou suíte, tipos, lint nem navegador.

### Navegador antes do gate

Sobre `da7e535ead`, 46 de 48 arquivos verdes. Os 2 restantes (`saved-login` e `sign-in-code`) caem porque o Chrome roda como root nesta máquina, e caem igual na `main`. A causa está confirmada em um deles; no outro é a provável.

### Testes que falhavam de vez em quando

| Teste | Explicação |
| --- | --- |
| `claude-turns-5` (caso Haiku 5.5) | intermitente também na `main`, 1 em 3 sob carga |
| `claude-turns-3` | não se repetiu em 6 rodadas; estouro de 20 s, aponta carga, sem prova |
| `messenger-outside-skills.e2e` | corrida do próprio teste; a gente de fora foi sempre recusada |
| `messenger-group-turn.e2e` | corrida do teste, trazida pela 31-04; nenhum turno preso no produto |
| `bot-tools-ui.e2e` | instável na `main` e na 96; os consertos da 88, já na integração, deram 7/7 |
| `demands-wake.e2e` (401 `session_unknown`) | só anotado como intermitente sob carga; **sem causa registrada** |
| `update-runner`, `ci-scope` | prazo curto sob carga |
| `messenger-whatsapp-official.e2e` (dois casos de retomada) | corrida do teste: a chamada repetida chegava antes de o servidor antigo parar de atender; consertado em `43c4da835b` (13/13 em 5 rodadas), nenhum arquivo se perde |

Conhecidos que caem também na base: dois casos de caixa em árvores com `node_modules` por atalho, e `chat-direct-mcp` (`harnessMcp`).

Se `claude-turns` cair no gate, rodar de novo o trabalho antes de investigar.

### Roteiros de navegador que tinham ficado para trás

Dois roteiros do mapa falhavam na integração por terem ficado velhos em relação ao que foi aprovado: o do "Ver tudo" (29-31) e o de soltar ferramenta sobre um bot (88). Só os testes mudaram (`0715af4c14` e `051b81a5c8`), com capturas olhadas pelo Chefe.

### Commits com coautoria

Dois commits da 97, já enviados à origem e já presentes na integração, levam a linha `Co-Authored-By`, contra o `AGENTS.md`: `9201f6382b` e `e696c13ad6`. Outros sete, ainda locais, foram reescritos antes do envio. Por sua decisão de 01/01 os dois ficam; a linha some quando o pull request à `main` for condensado num só commit, sem push forçado.

## Decisões suas

- **31/12, "Todas recomendações"**, à lista de 123 decisões em aberto. Inclui, entre outras: quem responde só pelo setor vê os grupos, sem botões; bot importado herda o computador do grupo ou o geral; alvo de 200 ms vale para o primeiro quadro; e-mail do diretório só a quem administra; apagar o código morto da 87; avisar o dono quando a conta conectada troca de id; rever o texto do `AGENTS.md` antes de aplicar (**não aplicado**); alvo da 85 de 0,3 s para 100 bots. O que cada uma diz está no registro da mudança.
- **31/12, "Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"**: o que estava aberto e o que surgisse passou ao Chefe. Exclusão de dados, dependência nova, segredo, gasto real e gravação externa continuaram com você.
- **31/12, "Vamos fazer todas recomendações exceto aumentar a VM, que não tenho como fazer agora"**: sim à prova com Claude real; apagar o ramo velho da 94/95 (feito); trocar a sessão do Chefe; fechar o Chrome órfão (feito); corrigir o isolamento da caixa depois desta frente; o Chefe decide as perguntas antigas; VM fica como está.

- **01/01, "Todas recomendações"**, a três perguntas do Chefe: ligar Acompanha e Atua, só com o canal simulado (`features.singleLine` não foi perguntada e segue desligada); deixar a coautoria nos dois commits da 97, que some ao condensar no pull request; trocar a sessão do Chefe antes do gate.

O pull request único à `main` é condensado (squash), exceção só dele: [decisão](2027-01-01-pr-unico-da-frente.md). A branch `integracao/2026-12-30` fica no remoto.

Estado no registro: a 88 vai como `entregue`; 91, 94, 95, 96, 98 e 99 ficam `em andamento`, com o código pronto e a prova real pendente (o Chefe não estendeu a elas a exceção dada à 97).

## Decisões tomadas por delegação

Todas foram tomadas pelo Chefe, e **você pode rever ou desfazer qualquer uma**. Onde uma decisão foi corrigida depois, aparece só a final. Fonte, com motivo e data: `orquestracao/RESPOSTAS-USUARIO-2026-12-31.md`.

Há ainda as decisões de preparo "a confirmar" (cerca de 160, de antes de 31/12), que você não respondeu e seguem valendo. Estão em "Para confirmar" nos relatórios. Em 30/12 o Chefe também decidiu: bot importado herda o computador; pedido de conexão vindo de fora não substitui o de uma pessoa; três consertos de texto da 89.

### Gerais e correções

- Alvo da 85 e ordem das frentes: 97 e 98 abriram antes, nos grupos sem dependência; o item 13 abriu.
- **Aviso ao salvar fluxo (29-13):** avisa, não recusa; o motivo só a quem configura o bot; quem não vê o bot de origem não recebe nada. Textos: "O passo … não vai rodar com {bot}: falta {o quê}." ou "Peça a quem administra o bot."
- **Codex (29-22):** apagar pela própria ferramenta, em pasta limpa, com repetição; depois de 3 falhas, aviso a quem administra; nenhum link é seguido; o aviso nunca manda apagar o destino de um link, só mostra e manda conferir; manda parar o servidor antes de apagar à mão; só o banco do Codex é compactado. O botão "Já apaguei" fica para correção própria.
- **"Ver tudo" (29-31):** em equipe pequena para no zoom em que os bots aparecem; organização grande continua como hoje. O relato de reenquadramento fechou sem código.
- **Apps pessoais (29-39):** o servidor monta a primeira lista e não manda os nomes. Para você decidir, se quiser: o catálogo de apps "cada um conecta o seu" é visível a todo membro.
- **Exportação (31-01):** sala que quem exporta não lê fica fora, sem entrar na contagem.
- **Ferramenta que grava (31-02):** nome de leitura que junta verbo que altera não é leitura.
- **Log de turnos (31-04):** grava só o tamanho e o id da conversa.
- **Correção de texto:** a tela comum diz "o app", não "o servidor"; a janela de conectar e o aviso do Codex, que são de administração, mantêm "servidor".
- **E-mail no diretório:** vai só a quem administra pessoas e à própria pessoa; como o e-mail é hoje a identidade da pessoa na web, vira mudança própria depois do gate. Até lá, nada muda.

### 85 e 92

- 85: alvo de 0,3 s medido com 98 bots, sob carga, vale como teto; cortes 6 e 7 não feitos.
- 92: textos do curador liberados; restaurar uma arquivada desligada diz que segue desligada; skill citada no mural de sala do bot não é arquivada; se o texto de um setor não puder ser lido, nada daquele setor muda na passada.

### 87

- Aviso da conta conectada: vai ao dono, ou a quem responde pelo bot da organização, na caixa pessoal, uma vez por bot e app, sem nome nem e-mail da conta.

### 88

- O pedido de retirada de uma ligação (`ask_removal`) conta como escrita.
- O "Conectar" da prévia de ligação, quando falta "Trabalho entre bots", leva direto à linha das conexões.
- Desfazer com prazo vencido: frases aprovadas e "Abrir no histórico"; o botão "Desfazer" some. Quando desfazer tiraria acesso, frase própria.
- A tarefa aberta de um recado guarda o texto mesmo depois de apagada a conversa, marcada como de fora; lembrete não dispara com a ligação encerrada ou pausada.
- "Conexão que falta": uma linha por bot, só a quem gerencia o grupo e vê o bot, sem dizer qual.
- Pedir a retirada de uma ligação da administração é ação nova do bot, que só pede. Mudança feita pelo administrador avisa os dois lados e quem responde pelo grupo que pede; sem poder ver a pessoa, lê-se "A administração" e "uma pessoa"; os dois bots saem pelo nome.
- O bot de um administrador pode pausar, reduzir e encerrar (só estreitar) essas ligações; ampliar, assumir e retomar só na janela "Ligações", com confirmação. "Assumir" também aparece quando quem lia deixou de responder. Assumir não desfaz uma pausa; retomar sem ninguém para responder diz isso.
- O leitor anterior continua lendo a conversa dele, sem agir nem avisar o novo.
- Desfazer que daria algo a um grupo arquivado é recusado.

### 91

- Marca "Mudou agora": liberada, com ajustes; usa a linha do Histórico; pedido novo substitui o aviso; onde há pedido no mesmo nó, a marca não se desenha; o aviso perdido na reconexão é reentregue por 10 minutos (reiniciar o servidor perde).
- Pedido no mapa: mesma resposta do cartão da conversa, sem rota nova. A frase "também para quem entrar depois" não entrou; trocá-la em cinco telas é sugestão.
- Desfazer várias: "{done} de {total} desfeitas. O restante não se desfaz por aqui."
- Montar equipe: mesma permissão da tela no pedir e no aprovar; nome não liberado não é gravado; turno sem pessoa não amplia. Desfazer que amplia pede "gerenciar conexões", também de quem desfaz o próprio; desfazer que só reduz segue a regra das outras mudanças. Os nomes deixados de fora só vão ao bot quando todos os leitores podem ver a lista.
- Retirar recurso de "todos": é retirada nó a nó; se um bot que você não vê continua com ele, a resposta diz isso sem nomear. O cartão que pede "sim" quando atinge várias entrou depois.
- Campos da ficha pela conversa: envio em seu nome, pesquisa paga e "sempre permitido" só restringem.
- Quem usa o bot: se o acesso não cair ao nível pedido, a chamada inteira recusa e diz por onde o acesso vem; quem administra o bot continua podendo configurá-lo.
- O registro passa a guardar a conversa e o pedido de origem (banco na versão 21), para o cartão mostrar "Desfeito".

### 94 e 95

- Janela de conectar liberada: aceite do risco, quatro limites num bloco recolhido, aviso junto do campo afrouxado; trocar o modo de pareamento desmarca o aceite.
- Número limitado sem data: "O WhatsApp limitou este número. As respostas continuam; o bot não inicia conversas." O aceite fica na auditoria, sem telefone.
- Sem teto para afrouxar limites (só o aviso).

### 96

- Acompanha e Atua tinham ficado desligados até a sua resposta, e agora entram ligados (ver "Decisões suas"); um grupo que tinha um deles gravado passa a "Chamado" de fato, para nenhum voltar sozinho.
- Frase fixa para parar a iniciativa, de qualquer membro; retomar é na web.
- **Limite aceito:** mensagem apagada no grupo continua nos registros técnicos do servidor até o prazo de 30 dias.
- Filtro de endereço no que o bot escreve no grupo; a linha de um operador sai como escrita.
- Quem só responde pelo setor vê nome, estado, modo, bot e quem responde. Quem só vê o canal vê os grupos, e o nome de quem responde só se puder ver a pessoa.
- Textos e telas: "Sair e não voltar…", cartões de confirmação com o nome do ato, avisos de cópias de segurança e de resposta que pode repetir outra pessoa; saída com o canal desligado fica anotada; autorizar durante a saída cancela a saída ou explica.
- Skill do MCP pessoal do dono não aparece nem é lida quando há gente de fora, nem no trabalho que um canal, grupo, webhook ou app abre sozinho. **Efeito para você rever:** uma automação sua, acordada por canal de entrada, deixa de usar essas skills.

### 97

- Nenhum passo foi cortado: todos os do plano entraram.
- Texto de operador sai sem a apresentação automática; o primeiro início do bot leva apresentação; modelo aprovado não conta como apresentação.
- Recado: o aviso ao dono é só a contagem; o conteúdo só pela ferramenta, cercado; o dono lê na web ou no mensageiro vinculado, só em conversa direta; nota de voz só com permissão de arquivos, áudio apagado na hora.
- Cadeia de respostas a um contato: até 2 por mensagem e por 24 h; o resto é início.
- Turno que o bot acorda sozinho respeita o silêncio, vale como "o próprio bot" e não sai em grupo. A pessoa recebe no canal preferido; sem escolha, por onde escreveu por último; senão na web, sem contar no limite do dia.
- "Parar": fecha assuntos e cancela o marcado; auditado; com e sem o nono dígito; a promessa do bot fica parada no quadro e sobe uma vez ao bot de recursos; só uma pessoa da equipe reabre. Assunto com mensagem marcada não fecha sozinho.
- Bloquear um bot no Telegram vale como "parar" para todos os bots da empresa no Telegram.
- Automação: escreve só a telefone provado; o limite conta pessoas por dia; o país nunca é adivinhado (número sem "+" só com o país declarado); o campo é um caminho de chaves e rodada manual não escreve.
- App conectado como fonte: ferramenta escolhida numa lista, só de consulta; qualquer escrita no mesmo app antes dela deixa a execução sem prova; com o catálogo fora do ar, dá para reduzir a autorização. Indisponível a fonte, só a parte ligada a ela não pode ampliar.
- Assunto citado: só entra o trecho do mesmo assunto, e só o que a pessoa vê no mensageiro.
- Telas e textos: lista de inícios (texto livre ou modelo, motivo de não envio, nome de quem pediu só a quem pode vê-lo), nome "informado por quem pediu" no contato, botão "Começadas por bots" só a quem administra, textos aprovados do "parar", da auditoria e da queda do servidor.

### 98

- Textos do endereço público, dos passos de conexão, do nome verificado e das três falhas por prazo fechado; "Mandar de novo" põe o texto na caixa, sem enviar.
- Cadastro de contato por telefone: pede "sim", só quem administra, só pela tela; auditoria e histórico sem nome nem telefone.
- Automação no oficial exige declarar que as pessoas concordaram em receber; trocar a quem, por que ou a fonte desmarca.
- Lista de modelos usa o cartão do Studio; textos do rodapé quando não dá para salvar.
- Tabela "confirmar ou desfazer" (9 a 30): confirmadas, menos a 21, que voltou a responder 503 com o banco ilegível. Destaques: 14 e 23, nos riscos da 98 acima.
- A frase "use a API oficial" no aviso do QR Code só depois da prova.

### 99

- Telefone na notícia de entrada fica só em memória até a checagem de bloqueio.
- Quem responde lê a conversa de "canal caiu" só com a linha única ligada.
- O que o bot gerou em gatilho de grupo é apagado em 30 dias e junto com o grupo. A anotação técnica de que a conversa viu mais do que o grupo pode ver (sem conteúdo nem nome) sai junto com o grupo ou em 30 dias, sempre depois da conversa.
- Textos de gatilho, do gatilho que deixou de falar, dos botões do nó de evento ("Ligar o canal" fica; o outro vira "Ligar a um bot…").
- Bloqueio de outro dia: fica a regra que as mensagens já seguem.

### 90 (perguntas do preparo)

- Avisar quem convidou quando o convite falha, e tentar de novo; "Nova pessoa" também na lista do celular. As demais ficam como estão, em "Para confirmar" no relatório.

## Espera você

1. **Ligar a linha única (`features.singleLine`).** Segue desligada e, por isso, o gatilho de palavra e o de pessoa nova da 99 ainda não disparam, mesmo com Acompanha e Atua ligados. Sem ela também ninguém lê a conversa de "canal caiu".
2. **Provas reais**, que não seguram o fim:
   - WhatsApp pela API oficial (98, P15);
   - WhatsApp por QR Code (95, número descartável);
   - Telegram (94, bot de teste);
   - grupos reais no Telegram e no WhatsApp (96), pessoas (90), gatilhos (99, roteiro U4) e início de conversa (97);
   - catálogo do Composio real (97);
   - Codex real (89, 92);
   - setup-token real;
   - **91 com modelo real, com você presente**;
   - curador com Claude no ambiente funcional (92);
   - áudio dos canais (84) e teclado de celular real.
3. **Testar no ambiente funcional**, para o estado `verificada`. Antes, conectar nos bots o que cada um usa (89).
4. **Mudanças próprias a abrir depois do gate:** e-mail no diretório e isolamento da caixa do turno (já aprovadas); nome do responsável enviado a quem não pode vê-lo.
5. **Vagas da VM:** a oferta de testar uma ou duas vagas a mais na fila de testes segue sem resposta. Aumentar a VM você disse que não pode agora.
6. **Rever** as decisões por delegação acima.
