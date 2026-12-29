# Ledger — 2026-12-27-86

[Spec](../../../docs/contexts/interface-e-desktop/specs/2026-12-27-studio-como-pagina-inicial.md) · [Plano](../../../docs/contexts/interface-e-desktop/plans/2026-12-27-studio-como-pagina-inicial.md) · aprovados em 2026-12-27 pelo Chefe, por [delegação do usuário](../../../docs/changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).

## S1 — árvore e disposição

- Vermelho: os três testes de `src/lib/studio/` falham por módulo inexistente. Depois, 46 testes verdes, com `pnpm typecheck` e `pnpm lint`.
- **Todo nó da leitura aparece.** Sem lugar, com pai que não veio ou preso num ciclo, ele vai para baixo da empresa; do ciclo sobe um só nó, que leva o resto. Lugar repetido sob o mesmo pai é um, com o papel que houver.
- **Recursos na árvore:** cada família vira um nó `family` e cada item um nó `item`, antes dos ramos próprios do nó. O nome da família é o código, que a tela traduz. Item de uma ligação não entra na árvore.
- **Lado mais curto** é o que tem menos coisas da estrutura, sem contar recursos, e não o de menor altura na tela: assim abrir um ramo, aproximar ou dar um recurso a um bot não troca nada de lado.
- **Abertura inicial:** um setor que não cabe nos 60 fica fechado, e o seguinte ainda pode abrir. A empresa abre sempre, mesmo que os filhos dela passem de 60: fechada, a página inicial mostraria um nó só.
- **A mais que o plano escreve:** `role` em `TreeNode`; `places` em `StudioTree` (id para os lugares, para acender em todos); `openedWith`, que junta o padrão com a escolha da pessoa; `around`, a caixa que envolve outras. Barra dentro de um id sai escapada na chave.
- **Vãos proporcionais** à altura dos nós, porque o nível 1 usa nós bem maiores para o texto ter 12 px na tela.

## S2 — câmera e gestos

- Vermelho: os três arquivos de teste falham por `./camera`, `./visible` e `./StudioCanvas` inexistentes. Depois, 37 testes verdes.
- A câmera tem quatro funções além do plano. `size()` e `resize(size)`: `fit(box)` precisa do tamanho da tela, e quem mede é o canvas; mudar de tamanho mantém o meio, e um canvas escondido (tamanho zero) não muda nada, o que devolve a mesma vista quando o chat fecha. `pivot()` e `shift(by)`: a S3 precisa saber que ponto manter parado ao trocar de nível, e deslocar sem cortar a animação.
- `zoomAt` e `fit` aceitam o mesmo `{ animate }` de `set`, para os botões. A animação dura 240 ms (teto da spec: 260).
- `fit` não passa de 1: uma árvore pequena não abre ampliada. Uma árvore que não cabe nem no menor zoom fica centrada.
- "Margem de uma tela pequena" foi lida como 390 px da tela, para cada lado. Acima do teto de 200, ficam primeiro os nós na tela e depois os mais próximos; descer o nível de detalhe quando isso acontece é da S3.
- O arrasto pode começar sobre um nó, senão no celular não haveria onde arrastar. O clique que termina o arrasto é engolido; o do teclado, não. Um nó com arrasto próprio (S12) para o `pointerdown`.
- A pinça do trackpad no Safari chega por `gesturechange`, não por roda com Ctrl; é tratada à parte, por teste com evento simulado, sem prova em Safari real.
- O canvas usa `overflow: clip`: com `hidden`, focar um nó fora da tela rolaria a caixa e soltaria o mapa da câmera.
- Conferido também em Chrome real (página avulsa, fora do repositório): clique, arrasto pelo fundo e por um nó, roda, Ctrl com roda sem zoom da página, um dedo, pinça, soltar um dedo e foco fora da tela. Com 300 e 1.200 nós, 49 e 47 quadros por segundo numa máquina com carga 45 em 16 núcleos: indício, não a medição da S16.

## S3 — nós e níveis de detalhe

- Vermelho: `StudioTreeView.dom.test.ts` falhou por componente inexistente, lido antes de escrever os componentes. `detail.ts` foi escrito junto com o teste dele, antes de ver a falha; em troca, 12 erros plantados em `detail.ts`, `tree.ts` e nos componentes. Um passava (a âncora do nó clicado); o teste foi reforçado e os 12 são pegos.
- **Texto de 12 px em todo nível:** o nó é escrito no tamanho do `DESIGN.md` e ampliado por `1 / menor zoom do nível`; `sizeAt` devolve o tamanho já ampliado. Perto do limite de cima do nível, o texto aparece até uns 1,9 vez maior.
- **O que cada nível mostra:** 1, empresa e setores; 2, bots e pessoas por nome; 3, bot com avatar, estado e última linha; 4, os recursos do bot. Recursos soltos num setor só aparecem no nível 4 ou na visão Recursos. Família nunca abre sozinha.
- **Abertura não depende do zoom entre setores;** o zoom só abre bots. "Seguir o zoom" é a escolha vazia. "Expandir tudo" abre setores, pessoas e bots, não as famílias; "retrair tudo" deixa só a empresa.
- **Visões Ligações e Atividade não mostram recursos,** nem no avançado: a spec não diz, e ali eles competiriam com as linhas. Tipo desconhecido aparece só no avançado, com nome e ramo.
- **Contagem no ramo recolhido:** em setor, sempre; em bot, do nível 3 em diante. No nível 2 o botão do bot só aparece com ele aberto.
- **Teto de 200:** quando é alcançado, o nível desce um e só volta depois de aproximar 15% ou de o zoom pedir esse mesmo nível.
- **Âncora:** ao trocar de nível, o ponto sob o cursor fica no mesmo lugar do nó mais próximo, ou do ancestral dele que ainda aparece. Ao abrir ou fechar, fica parado o nó clicado.
- **A mais que o plano escreve:** nó `withheld` e `missing` em `tree.ts`. Família que não carregou aparece nos bots e, para ferramentas e apps, no setor ou na empresa só para quem pode liberar recursos ali. `StudioNodeFrame` e `BranchNote`, comuns aos nós.
- `BotShow` recebe estado e palavra prontos. Os estados usam os nomes da S6; ligar `mascotOf`, `BotStateMark` e `Balloon` fica para quando ela estiver na `main`.
- Conferido em Chrome real pela prévia `studio-preview.html`: 30, 300 e 1.200 nós, Marinho e Marfim, simples e avançado, 1440, 1024 e 390 px, português e inglês, nome de 80 letras, recurso oculto, família que não carregou e direção da direita para a esquerda.
- **Para as próximas fatias:** (S5) "ver tudo" precisa da disposição do nível em que vai cair, pois o tamanho muda com o nível. (S4) as linhas da árvore e as áreas dos setores estão em `Ground`, dentro de `StudioTreeView`.
- **Abertura do nó da própria pessoa,** ajuste aprovado pelo Chefe em 2026-12-27, com emenda na spec: o bot pessoal fica sob o nó da pessoa, que nascia recolhido, e o dono não via o próprio bot. Abre só o lugar mais próximo da empresa, e o caminho até ele tem preferência dentro dos 60; sem bot sob a pessoa, nada muda. `StudioTreeView` recebe `person`, o id do nó de quem olha (`person:<chave>`), que a S8 passa.
- O Chefe também aceitou, na mesma data, as visões Ligações e Atividade sem recursos.

## S6 — estado, balões e gestos do mascote

- Vermelho: os quatro arquivos novos falham por módulo inexistente; em `IpeAvatar`, sete casos mostram que o mascote do mapa pede quadros sem parar em repouso; em `pose`, um caso mostra que ele pisca por conta própria. Depois, verdes.
- **Fora da lista de arquivos do plano:** `Avatar.tsx`, `IpeAvatar.tsx` e `ipe-motion/{pose,types}.ts` ganham `rest` e `gesture`, opcionais. Sem eles o mascote respira, olha em volta e pisca o tempo todo, o que a spec proíbe em repouso (D1). Quem não passa `rest` não muda. Em repouso o tempo do mascote para, e ele retoma de onde estava.
- **Estado igual ao da lista:** `botState` parte de `sidebarBotStatus`. Ordem: precisa da pessoa, o que está em curso, erro, espera por outro bot, concluiu, pausado, pronto. Trabalho em curso vence um erro de outra conversa, como na lista; nesse caso o rosto ainda mostra preocupação, também como na lista.
- Pergunta ao vivo que não é permissão conta como "Precisa de você", salvo espera por outro bot. Conversa que espera um computador livre não é erro.
- "Escrevendo" exige as duas coisas: o turno diz que responde e há palavras para mostrar.
- **A mais que o plano escreve:** `createHappenings`, que guarda o estado anterior e a duração de cada balão; `newestReply` e `handedTo`, que dão o texto; `BotWatch`, que segue um bot sem desenhar nada, esteja ele na tela ou não; `mascotOf`, que põe no rosto os estados que os sinais do mascote não dizem.
- **Leitura inicial e reconexão:** a primeira leitura de cada bot só é aprendida. Depois de conectar há 5 s de silêncio, porque a leitura que repõe o perdido chega aos poucos. O que mudou nesse tempo aparece na marca, sem balão.
- Balão de "Preciso de você" e de erro não aparece se a conversa já está aberta, e some também quando o estado passa. Um acontecimento menor não o cobre.
- Resposta interrompida pela pessoa não vira balão. O texto é limpo de segredos inteiro, antes de se tirar a primeira linha.
- O balão fica fora da leitura de tela: o nome do nó já diz o estado, e quem anuncia é o nó em foco (S5).
- `src/styles.css` não mudou: as animações que já existem bastam.
- Conferido em Chrome real, com página temporária não versionada, em Marinho e Marfim, em pt-br, nos níveis 2 e 3: marcas, balões e rostos. Em repouso, zero quadros nos seis estados parados; um gesto desenha de 4 a 19 quadros e para.
- **Para quem liga (S3 e S8):** `<BotAvatar {...mascotOf(bot, state)} surface="map" rest gesture={turno.id === bot.id ? turno.gesture : undefined} />`; um `BotWatch` por bot da leitura; `happenings.connected(state.connected)`; `useIdleGesture` recebe só os bots prontos e à vista, do nível 3 em diante.

## Ligação da S6 no nó do bot (entrega à parte, depois da S3 e da S6)

- Vermelho: seis casos (marca, mascote, balão, três na tela, um só redesenho, 12 px do balão). O teste do repouso e do gesto (`StudioLife.dom.test.ts`) veio depois do código; erros plantados mostram que ele os pega. De oito erros, dois passam sem efeito visível: calcular os balões abaixo do nível 3, onde o próprio `Balloon` some, e qual dos dois lugares de um bot repetido leva o balão.
- `BotShow` passa a ser `{ bot?, state, line? }`: `bot` é o do cliente, `state` vem de `BotWatch`, e a palavra sai de `stateWord`. Bot da leitura que o cliente não conhece fica sem `bot`, com o mascote padrão.
- `StudioTreeView` recebe `happenings` (`get` e `subscribe`). Os três balões e a vez do gesto são só de bots na tela; os desenhados na margem não gastam lugar. A conta fica em `Life`, que só redesenha quando um bot entra ou sai da tela.
- `Balloon` passa a escrever em 12 px: dentro do nó a ampliação do nível já vale, e os 16 px de antes virariam 21.
- O nó com balão fica acima dos vizinhos (`raised`).
- Conferido em Chrome real pela prévia, nos níveis 2, 3 e 4, em Marinho e Marfim, com os nove estados e o botão "balloons".
- **Para a S8:** `bots` tem como chave o id do nó (`bot:<id>`); `happenings` é o objeto de `createHappenings()`.

## S5 — teclado, busca e minimapa

- Vermelho: `keys`, `search`, `travel` e os três testes de tela falham por módulo inexistente; `visible` falha porque não guardava o nó do teclado. O foco perdido no minimapa e o nó fora do lugar em RTL, achados no navegador, ganharam teste visto falhar antes da correção.
- **Setas seguem o desenho**, e não o sentido da leitura: a disposição não espelha em RTL, então a seta para a direita vai sempre para a direita da tela. Um teste compara cada passo com as posições de `layoutTree` e confere que todo nó é alcançável.
- Para cima e para baixo andam só entre irmãos, como diz a spec. Os filhos da empresa andam dentro do próprio lado; passa-se ao outro pela empresa.
- **Ramo fechado:** a seta para fora o abre (aceito pelo Chefe em 2026-12-27). Shift+Enter abre e fecha o ramo de qualquer nó, porque no bot o Enter abre o chat e a seta para dentro só volta ao pai. É a única tecla que a spec não prevê, e vai em `aria-keyshortcuts`.
- **Nó que saiu do desenho** (sumiu da leitura ou o ramo fechou): a tecla leva ao lugar desenhado mais próximo acima dele (`shownKey`).
- **Busca:** devolve lugares, então quem está em dois setores aparece duas vezes. Ignora acento e caixa dos dois lados e pede todas as palavras. Ordem: nome inteiro, começo do nome, começo de palavra, resto; no empate, a estrutura antes dos recursos. O nome de família não entra, porque é código.
- **A mais que o plano escreve:** `shownKey`, `placeInTree` (nível, posição e total pela árvore) e `branchTo` (o que abrir para o nó aparecer).
- **Uma parada de Tab:** cada nó é `treeitem`, e os botões dentro dele saem da ordem de Tab. O nó do teclado é sempre desenhado, mesmo fora da vista e dentro do teto de 200, para o foco não se perder ao mover o mapa.
- **Foco:** a seta move o mapa só o necessário e sem animação, para o nó estar na tela antes de receber o foco. Clicar num botão do nó deixa o foco no nó. Se o nó some, o foco vai ao mais próximo acima; se a pessoa já saiu da árvore, nada rouba o foco.
- **`+` e `-`** seguram parado o nó em foco. **`0`** e "ver tudo" escolhem o nível mais próximo em que tudo cabe (`wholeView`), já com a disposição dele. Árvore que não cabe nem no menor zoom fica centralizada.
- **Mudança de estado** só é dita do bot em foco, por uma região `aria-live` única. O nome do nó vem do que está escrito nele, com estado e pendência.
- **Achado na S3, corrigido aqui:** em RTL o conteúdo do nó ficava fora do lugar, longe da área do setor. Ele agora parte sempre do canto esquerdo.
- **Pendente em RTL, com a S4:** as linhas da árvore ainda saem do lugar, porque o `svg` em `Ground` usa `start-0` e precisa de `left: 0`. Não corrigido aqui, porque `Ground` muda de arquivo na S4.
- **Para quem liga (S4, S8 e S10):** `onOpen(node)` é obrigatório em `StudioTreeView`; `goTo` recebe um objeto novo por pedido, `{ key }` ou `{ all: true }`; `StudioSearch` recebe `treeAt(árvore, { detail: 4, look, advanced })`; `useEscapeLayers({ bar, preview, selection })` recebe a função de fechar de cada um enquanto está aberto. A S4 e a S10 ainda precisam passar as delas.
- Conferido em Chrome real pela prévia, com teclas e mouse: 30, 300 e 1.200 nós, Marinho e Marfim, simples e avançado, 1440, 1024 e 390 px, e direção da direita para a esquerda. Sem leitor de tela real.

## S7 — leitura ao vivo

- Vermelho: os dois testes falham por `./use-studio` e `./use-map-activity` inexistentes. Depois, 32 testes verdes.
- **Uma leitura por vez.** Quadros a até 50 ms viram uma leitura; os que chegam com outra a caminho viram uma só, logo depois dela. Assim uma rajada não empilha pedidos nem adia para sempre o que aparece. Só `reload()` passa na frente: cancela a anterior, cuja resposta ou falha tardia é descartada.
- **`failed` só sem nada para mostrar.** Depois de uma leitura boa, qualquer falha, inclusive resposta fora do esquema, é `stale` e a última fica. `reload()` em `failed` volta a `loading`; em `stale`, continua `stale` até a resposta.
- **Sem repetição automática depois de falha.** Relê no próximo quadro, na reconexão que perdeu quadros ou por `reload()`. A S8 precisa oferecer "tentar de novo" nos dois estados.
- **`hold`** conta quem segura, e soltar duas vezes vale uma. Segura só a estrutura: o estado (`stale`) aparece na hora, e a primeira leitura entra mesmo com alguém segurando. O `If-None-Match` leva a versão mais nova recebida, não a que está na tela.
- **Mesmo objeto** com 304, com um 200 de mesma versão e quando a mudança voltou atrás durante o `hold`; sem redesenho.
- Com a página escondida, nem a releitura nem a atividade pedem nada; as duas pedem quando ela volta. A primeira leitura não espera.
- `useMapActivity` guarda a última resposta quando uma falha ou o mapa se esconde, e devolve o mesmo objeto quando nada mudou. Não informa falha: o contrato do plano é só o `TeamMapSnapshot`.
- A leitura some com a tela que a pediu. Para o mapa voltar sem carregar de novo, a S8 deve manter `useStudio` montado com o chat por cima.
- Conferido em Chrome 153, com servidor avulso: um pedido com `If-None-Match` entrega o 304 ao código, sem o cache do navegador trocá-lo por 200.

## S8 — página inicial e chat ao lado

- Vermelho visto antes do código: `home`, `panes` e `studio-home.dom` (módulos ausentes), o enquadramento inicial e o balão. **`StudioShell` e `StudioPage` foram escritos antes dos testes deles.** Para compensar, dez erros plantados: todos pegos, dois só depois de ganhar teste (bot mantido à vista quando o mapa estreita; posição guardada ao sair logo depois de mover). O teste do cabeçalho estreito também veio depois do código.
- **`panesFor(width, { chat, expanded, sidePanel })`**, sem `rail` nem `list` do plano: a largura medida já é a da região que sobra da lista.
- **O que a aba tinha** fica em `src/lib/studio/place.ts`, separado de `home.ts`, porque a leitura antecipada da abertura (`first-snapshot`) também o usa e não pode trazer o resto do app. Sem isso, duas abas faziam a abertura ler tudo duas vezes.
- **`behind`** no estado: o que a página cobre (mapa ou conversa). `leavePage` volta a ele; os botões "Voltar" das páginas passaram a usá-lo.
- **Lido e presença:** no mapa, com o chat fechado, `openChat` é indefinido e nada é marcado como lido, ainda que haja bot selecionado.
- **Boas-vindas:** a primeira vez da pessoa continua terminando na conversa com um bot (`WelcomeGate`), agora com o mapa atrás.
- **Achado na S5, corrigido aqui:** pedir "ver tudo" na montagem perdia o destino, porque `land()` rodava ainda no nível antigo. O mapa abria com metade da organização fora da tela.
- **Cabeçalho em 440 px:** no avançado o nome do bot sumia. Ao lado do mapa, "Chat activity" desce para uma linha própria e o cargo não aparece.
- **Limites até as próximas fatias:** Espaço sobre um bot também abre o chat e a seleção não tem marca no mapa (S4); o rótulo da lista segue "Team map" (S9); no celular não há expandir nem fechar no cabeçalho (S11); as funções do mapa antigo ficam sem entrada até a S13; `TeamMapPage` fica até a S15. Voltar de uma página lê a estrutura de novo, porque o mapa é desmontado; a posição é mantida.
- **Quebram até a S15:** os e2e que abrem "Team map" e esperam o mapa antigo: `team-canvas-ui`, `team-map-computers-ui`, `team-map-everyone-ui`, `team-computers-ui`, `trust-controls-ui`.
- Conferido em Chrome 153 com servidor isolado e motor falso: abertura, clique, Enter, expandir, painel do computador, 1440, 1024 e 390 px, Marinho e Marfim, simples e avançado, recarga com e sem chat, falha da leitura com nova tentativa, anexo colado, resposta com o chat fechado (fica não lida) e aberto (é lida). A ligação da S6 (balões) entrou depois e só tem teste em happy-dom.

## S10 — barra de mensagem e resumo do envio

- **Primeira parte, só funções puras** (`send-target.ts` e `send-summary.ts`), adiantada por ordem do Chefe enquanto a S8 não chega à branch de integração. Vermelho: os dois testes falham por módulo inexistente. Depois, verdes. Faltam a barra, o resumo na tela, o rascunho e os textos.
- **Destino:** só entra bot com quem a pessoa conversa, por menção, seleção ou `@everyone`. Menção a outro bot volta em `unknown`, para a barra avisar, e não conta como menção. Selecionar só um bot que a pessoa apenas vê manda ao principal, com o nome dele em `about`.
- Com bots e outros nós selecionados juntos, vai aos bots, e os outros nós não entram no texto: a spec só pede os nomes quando a seleção não tem bot.
- `@everyone` e "parar" seguem `mapDelivery`, sem mudança. Quem diz se é uma parada continua sendo o servidor, por `/api/stop-line`, com `words`.
- **Resumo:** a linha segue a mensagem pelo `sendId`, que o servidor mantém também quando ela sai da fila. O que o bot diz no meio do turno não é resposta; vale a primeira linha da última fala, quando o turno acaba.
- **`failed` tem duas causas:** o servidor não aceitou o envio, ou o turno acabou em erro. Só a primeira pode ir de novo (`againTo` devolve `null` na outra), e vai com o mesmo `sendId`, como a barra do chat já faz, para não duplicar o que chegou. Na segunda, a pessoa abre a conversa.
- O app só guarda as mensagens de uma conversa por bot. Se o bot passou a outra, a linha fica em "enviado".
- **A mais que o plano escreve:** `lead`, `text`, `words` e `unknown` no destino, e equipes e parada como opção de `sendTarget`; `sendsOf`, `settled` e `againTo`. `replyLine` saiu de `newestReply`, em `happenings.ts`, sem mudar o que ela faz.

**Segunda parte: a barra, o resumo e a ligação na página.**

- Vermelho: `StudioComposer.dom.test.ts` por módulo inexistente; depois, quatro casos vistos falhar antes do código (Esc com a conversa ao lado, destino mantido ao clicar no fundo, e os dois da página).
- **`useStudioTalk`** (em `StudioComposer.tsx`) dá à página o botão, a barra e o resumo (`element`), os bots com as marcas (`bots`) e a função `close` para `useEscapeLayers`. `use-studio-send.ts`, a mais que o plano, guarda os envios.
- **Botão:** "Falar com um bot"; com seleção vira "Conversar com {bot}" ou "Conversar sobre {nome}". É o "Conversar" da spec, sempre no mesmo lugar. A seleção do mapa é de um nó por vez; `sendTarget` já aceita vários.
- **Destino:** clicar no fundo do mapa desfaz a seleção, mas a barra aberta mantém o que estava escolhido, porque clicar fora não pode perder nada. O "×" tira o nome.
- **"Parar" com nomes:** a frase "Sobre X:" na frente faria o servidor não reconhecer a parada. Com nomes, a barra pergunta `/api/stop-line` antes; se for parada, ou se o servidor não responder, vai só o que a pessoa escreveu.
- **Grupo marcado com @:** todos os bots abaixo dele, incluindo os dos grupos de dentro. É o que o nó conta no mapa. `botsUnder` passou de `StudioTreeView.tsx` para `tree.ts`, sem mudança.
- **Um bot só:** abre a conversa na hora. Se o servidor recusar, o resumo aparece com a linha e "Tentar novamente", para o texto não se perder.
- **Os envios ficam fora do React**, por pessoa: uma falha que chega com outra página aberta ainda está lá na volta. O que falhou fica até ser enviado ou o resumo ser fechado, mesmo com mensagem nova. Recarregar a página perde o resumo, não o que foi enviado.
- **Rascunho** pelo mesmo mecanismo do chat (`useDraft`), por pessoa; sobrevive a fechar, a trocar de página e a recarregar.
- **Esc:** com a conversa ao lado, é dela; a barra só fecha com o foco dentro dela.
- **No mapa:** o bot que vai receber ganha contorno enquanto se escreve, e a borda acende quando o servidor aceita (`animate-sent-border`, já com movimento reduzido).
- `mapComposer.willSendViaLead` e `mapComposer.andMore` seguem em uso: a S15 não pode apagá-los com o `MapComposer`.
- Conferido em Chrome com a página inteira e envios simulados: 1440, 1024, 920 e 390 px, Marinho e Marfim, RTL, sem bot principal, falha e novo envio, conversa ao lado. Sem servidor real nem leitor de tela.

**S10b: vários nós selecionados** (correção do Chefe: a spec pede, no exemplo de Lia com três bots).

- **Como se seleciona:** clique com Shift, Ctrl ou ⌘ e Espaço somam e tiram; no celular, toque longo de 500 ms. O clique simples continua escolhendo só aquele nó, e num bot abre a conversa. Esc e clicar no fundo soltam todos.
- **`use-pick-many.ts`** (novo) fica em volta do mapa e escuta na captura: ignora o clique que encerra um arraste (mais de 5 px) e segura o menu de contexto que o sistema abre no toque longo. O do mouse e o do teclado passam.
- **`useStudioFocus`** ganhou `chosen` e `toggle`; `selected` é a última escolhida. Combinado com a exec-86a.
- **`StudioTreeView`** recebe `chosen` no lugar de `selected`. O contorno é o da S4. Selecionado nunca esmaece. Com mais de um, o cartão de recursos não abre sobre eles: cobria os vizinhos a escolher.
- **Na barra:** uma etiqueta por nó que vai na mensagem; o "×" tira também da seleção do mapa. Com bots e outros nós, vai aos bots e só eles aparecem. Substitui o que a S10 fazia para manter o destino: com a barra aberta, clicar no fundo não solta a seleção.
- **Botão:** "Conversar com 3 bots" ou "Conversar sobre 2 itens".
- Vermelho visto no gesto, na barra e no cartão. Os três testes da página falharam por motivo mais largo (propriedade antiga); compensado com quatro erros plantados, todos pegos.
- **Com a S12 junta** (7a27d7971f): arrastar com vários selecionados leva só o nó arrastado e não muda a seleção; durante o arraste, vale o que a S12 acende, também para os selecionados. No toque longo, o menu fica no botão "⋯".
- Conferido em Chrome com mouse, teclado e toque emulado, nos dois temas. Em aparelho Android ou iPhone real, não.

## S4 — foco, visões e linhas

- Vermelho: `focus.test.ts` por módulo inexistente e `notes.test.ts` por módulo inexistente. **Não visto:** `StudioFocus.dom.test.ts` foi escrito antes dos componentes, mas só rodou pela primeira vez com eles prontos. Compensado com onze erros plantados sobre a suíte verde: nove pegos de saída; dois sobreviveram (foco fora de Atividade e a espera do ponteiro), os testes foram reforçados e agora os pegam. Os três testes mudados depois da primeira captura foram vistos falhar.
- **O que acende:** o caminho até a empresa, o ramo inteiro abaixo (não só os filhos diretos) e as outras pontas das ligações. Ponta escondida num ramo fechado acende no nó que a representa. O esmaecido é só opacidade: o nó continua na leitura, no teclado e no clique.
- **Prévia e seleção:** o foco é o apontado ou, sem ele, o selecionado. O ponteiro precisa parar 120 ms; arrastar e o dedo não contam. Chegar pelo teclado também mostra a prévia. Esc fecha a prévia e depois a seleção.
- **Resumo de recursos (P4):** bot em foco com o ramo fechado mostra o que tem, por tipo e quantidade, nos dois modos. É o único lugar do simples que o conta.
- **Linhas:** entre os mesmos dois nós desenhados há uma só, sem sentido no agrupamento; duas pontas de seta quando há os dois sentidos. Estados diferentes juntos viram "Situações diferentes". Encerrada não é desenhada. `drawnLinks` recebe o que está desenhado, e não o que está aberto, porque o nível 1 também esconde nós.
- **Estado em palavra:** na visão Ligações, a legenda diz o que é cada traço e a linha só leva a contagem; escrever a palavra em todas cobria o mapa com 300 nós. As linhas do nó em foco levam a palavra. A lista só para leitor de tela tem uma frase por ligação.
- **Em uso:** só ligação ativa por onde passa trabalho. Trabalho sem ligação não desenha linha, porque linha é sempre permissão. A S8 passa `work={handedNow(atividade)}`.
- **Etiqueta da linha** (`notes.ts`, a mais que o plano): procura na linha um lugar livre de nós e de outras etiquetas; sem ele, fica logo acima ou abaixo do que a cobre.
- **Atividade:** aceso é pensando, escrevendo, trabalhando, esperando outro bot ou precisando da pessoa. Sem nada em andamento nada esmaece, e o topo o diz.
- **Achados no navegador, corrigidos:** `vector-effect` não vê a escala feita por CSS, e os traços afinavam de longe; agora são escritos maiores por nível. O rótulo do setor passou a ser opaco, na cor exata da área, para a linha passar por trás do nome.
- **`link-flow`** (`styles.css`) aceita `--link-flow-scale`, com padrão 1; o mapa atual não muda.
- **Linhas em RTL:** o `svg` parte de `left: 0`. Pendência da S5 fechada.
- **Emenda da spec:** Shift+Enter abre e fecha o ramo de qualquer nó, aprovada pelo Chefe em 2026-12-27.
- **Para quem liga (S8, S10):** `useStudioFocus(árvore)` dá `focus`, `selected`, `point`, `select`, `preview` e `selection`; os dois últimos vão a `useEscapeLayers`, com a `bar` da S10. `StudioTopBar` já contém a busca.

## Ligação da S4 na página inicial (branch de integração)

- `StudioMap` liga `StudioTopBar`, `useStudioFocus`, `useEscapeLayers` e `work`. Três testes vistos falhar antes.
- **Clique e Enter** num bot selecionam e abrem o chat; **Espaço** só seleciona. Para isso `StudioTreeView` ganhou `onSelect`, opcional.
- **Com o chat aberto** a seleção acompanha o bot da conversa e fica quando ele fecha. Esc, aí, é da conversa. Também não vale quando vem de uma janela ou de um menu sobre o mapa.
- A visão escolhida não é lembrada entre visitas: a spec guarda só nós abertos, zoom e área.
- Fecha o limite da S8 sobre Espaço e a marca da seleção.

## S9 — coluna de ícones e lista sob demanda (branch de integração)

- Vermelho: `bot-list-open` e `StudioRail` por módulo inexistente. O teste de ⌘1 a ⌘9 na `App` falhou depois do código por causa do dublê (numa equipe, abrir um bot espera a resposta do servidor); corrigido no teste. **Não vistos falhar por comportamento:** os casos da coluna, escritos antes dela.
- **A lista fechada continua montada**, com o conteúdo escondido. Por isso ⌘1 a ⌘9 seguem a ordem dela mesmo antes da primeira abertura, e `sidebar-shortcut-order.ts` não precisou mudar, ao contrário do que o plano previa. Os avisos com Desfazer e as janelas da lista também seguem aparecendo.
- **Foi da lista para a coluna:** conta, aviso de disco (só o ícone, com a frase no nome) e chamada em curso. Na lista fechada eles sumiriam, e o de disco se daria por visto.
- **Menu da conta:** as ferramentas aparecem nos dois modos; no avançado elas também seguem na lista. Bots arquivados abre pela coluna (`askArchivedBots`).
- **Ponto do botão da lista:** vermelho quando algo espera a pessoa, na cor de destaque quando só há não lido; conta bots, grupos e a Caixa de entrada. O das Automações fica no botão delas, e não mais no avatar.
- **⌘\\** abre e fecha a lista; antes a reduzia a avatares. Os avatares seguem pela borda arrastada e quando um painel aperta a janela.
- **Larguras:** os limites que contavam a lista aberta ganharam os 56 px (1040→1096, 970→1026, 924→980). O de 1280 já tinha folga.
- `--rail-beside` voltou a ser escrita: avisos e menus começam ao lado da coluna.
- **Ficou:** o botão "Conectar apps" do simples no pé da lista, ao lado de Apps na coluna, porque a spec manda abrir a lista atual.
- **No calendário** a coluna some junto com a lista, como a barra já fazia.
- Conferido em Chrome: 1440 simples, 1024 avançado e 390. Foco volta ao botão quando a lista fecha com o foco dentro. Sem equipe na fixture: Arquivos da equipe só tem teste.
- **Para a S15:** com a lista fechada por padrão, conferir os e2e que clicam nela: `automations-journey`, `new-group-chat-ui`, `published-apps-ui`, `room-feed-ui`, `thinking-timer-ui` e `scripts/verify-live-reply.ts`.

## S12 — arrumar e mover

- Vermelho visto por módulo inexistente em `drag`, `change-api`, `StudioMove.dom` e `StudioDrag.dom`. Dezessete erros plantados, todos pegos; três sobreviveram na primeira rodada e os testes foram reforçados.
- **Destino permitido:** a leitura só dizia se o bot pode sair de onde está. O Chefe decidiu acrescentar `receive_bot` a cada setor e à empresa; a exec-85b o fez (#863). Sem a ação na leitura, o destino conta como permitido e a recusa aparece na prévia.
- **Quem começa o gesto:** quem arruma o ramo ou move o bot. Nos outros nós, e com o dedo, arrastar continua movendo o mapa; o dedo tem o menu.
- **Soltar:** vale o setor mais interno sob o ponteiro. Na empresa, tira o bot do setor. No vazio, onde já estava ou com Esc, nada acontece. Setor só muda de ordem e de lado; pô-lo dentro de outro é da 88.
- **Ordem:** pessoas não se arrumam. Nos filhos da empresa a ordem é contada em cada lado, e o menu tem "Passar para o outro lado", para o gesto ter equivalente no teclado.
- **Uma escrita por vez** em `use-studio-changes`: segundo clique não envia. "Cancelar" não vale enquanto se aplica, porque o pedido já saiu. Resposta de uma pergunta abandonada é descartada.
- **A prévia** fica embaixo do mapa, sem bloqueá-lo; o fantasma no destino é trazido para a parte livre da tela.
- **"Desfazer"** fica no alto do mapa, para não cobrir a barra de mensagem, por 10 s e espera enquanto o ponteiro ou o foco estão nele. Recusado, mostra as palavras do servidor.
- **`hold`** vai do começo do arraste ao fim, e da pergunta à resposta.
- **Menu:** botão direito, tecla de menu, Shift+F10 ou o botão "⋯", que aparece no nó selecionado, em foco ou sob o ponteiro, e sempre em tela de toque, como pede a guarda de toque. Destino proibido fica alcançável pelo teclado, com o motivo.
- **Fica de fora:** o mapa não anda sozinho quando o arraste chega à borda; a roda funciona durante o gesto e o menu alcança qualquer setor.
- **Instável, sem investigar por decisão do Chefe:** `TeamCanvas.gestures.dom.test.ts` (ArrowLeft) falhou uma vez num lote de 48 arquivos, na S4, e passou três vezes sozinho.

## S11 — celular e lista por equipe (branch de integração)

- Vermelho visto antes do código: 8 falhas em `StudioPage`, `phone-back`, `use-bot-list-drawer` e `App.studio`, e `StudioList` por módulo inexistente. O teste do rascunho ao girar na `StudioPage` já passava antes: é guarda.
- **A lista usa a mesma árvore, os mesmos estados e as mesmas escolhas de aberto e fechado do mapa.** Mostra setores, pessoas e bots; o que cada bot tem fica no mapa. São listas dentro de listas, com `aria-expanded`, e não `role="tree"`: o mapa já é a árvore, e a lista se lê em ordem.
- **Lista ou mapa:** no celular começa na lista, no resto no mapa. Depois de "Ver mapa" ou "Ver lista", vale a escolha até fechar a aba. Sem escolha, girar um celular além de 768 px mostra o mapa. A área do mapa é a mesma na volta.
- **Voltar no celular:** chat → lista de bots, se foi aberto por ela → Studio → sai do app. Página → o que ela cobria. Quem tem um bot só abre no chat e sai por ele, até ter ido ao Studio.
- **O botão do canto** faz o mesmo que o voltar do aparelho e, na inicial, abre a lista de bots. Antes abria sempre a lista, com seta de voltar.
- **Defeito antigo corrigido:** tocar num bot da gaveta a fechava junto com a troca do chat, e o voltar não retornava a ela. Achado no Chrome; o teste antigo só cobria trocar de conversa.
- **Consertado depois (achado da exec-86a):** no celular, voltar de Automações aberta por um painel web retorna ao painel, pelo canto e pelo voltar do aparelho; antes ia ao Studio ou ao chat.
- **No menu da barra do celular** "Mapa da equipe" virou "Studio".
- **Alvos:** 40 px no topo do Studio e no canto. Os botões dos nós têm 24 px à vista e 40 px de área de toque no zoom 1; afastado, a área encolhe com o mapa.
- Conferido em Chrome: 390 com toque, girar para 844 e voltar com rascunho, 1440 com o chat ao lado, busca na lista. Não conferido: aparelho real e leitor de tela.
- **Para a S15:** no celular, com um chat aberto, o botão do canto se chama "Back", não "Open bot list": conferir `automations-journey` e `room-feed-ui`.

## Consertos da S12 (achados da exec-86c no Chrome)

- **Foco:** depois de aplicar e de desfazer, o teclado fica no bot, também quando ele muda de setor na leitura seguinte. Causa achada no caminho: o menu do nó registrava de onde veio só depois de tomar o foco, e por isso nunca o devolvia.
- **Prévia do mover** acima da barra de mensagem, na mesma coluna; a barra continua à vista.
- **"⋯" no nível 2** fica no canto de fora da pílula. Medido no Chrome com 19 bots: nenhum cobre a marca de estado.
- O commit desses consertos foi feito com um teste ainda vermelho (o foco depois de "Desfazer"); o acerto está no commit de junção seguinte.

## S13 — paridade do mapa atual

- Vermelho: 12 dos 18 casos de `parity.dom.test.ts` falharam por comportamento. Os outros seis cobrem o que fatias anteriores já entregavam. Treze erros plantados (S13 e consertos), todos pegos.
- **Matriz:** um caso por linha, com quem tem e quem não tem a função onde há permissão. "Ver lista" e o destaque do envio têm teste próprio na S9 e na S10; aqui só se confere que a barra está lá.
- **Telas:** `BotScreen` usa `ComputerScreen`, a parte da tela tirada de `ComputerNode`, e não o nó inteiro: ele repetia avatar e nome do bot e tinha texto de 10 px. **Para a S15:** sem o mapa antigo, sobra em `ComputerNode.tsx` só `ComputerScreen` e `computerLabel`.
- **Computador compartilhado** aparece no cartão de cada bot que o usa; no mapa antigo era um só, com linhas.
- **Pedidos de tela** só com a visão Atividade, o nível 4, a chave ligada e o mapa à vista. Com a chave ligada e o mapa afastado, a barra diz para aproximar.
- **Modelo:** o menu abre a página do modelo nas configurações do bot, como o cartão de hoje.
- **Teclado:** a tela e o navegador do bot também estão no menu do nó, porque botões dentro do nó não são parada de Tab.
- **Painel de computadores** continua montado depois de aberto uma vez: desmontar devolveria o computador que a pessoa está controlando. Arrastar um computador para a empresa faz o que o cartão "Sem grupo" fazia; o texto do painel foi ajustado.
- **"Gerenciar ligações" nos dois modos** (pedido do Chefe na revisão): entrada no menu do bot e no da empresa, para quem está identificado, como hoje; no avançado, também na visão Ligações. A matriz da spec registra isto e para onde foram os atalhos "Computador" e "Adicionar".
- **No navegador, em Marfim, pt-BR e RTL, 1440 e 390 px:** servidor real e motor falso. Os repasses e o site do bot só existem com um motor que delega ou navega; por isso só a resposta dessas duas leituras foi trocada, dentro da página. Consertado: o endereço do site não cabia (agora vai só ele, com ícone); em RTL, o endereço, a atividade e o motivo eram cortados pelo começo; o motivo do repasse vai em até duas linhas e inteiro ao passar o mouse; textos de 10 e 11 px do painel de desktops a 12 px; no celular, os controles da visão ficam numa linha que rola de lado.
- **Clique no site** abre a conversa e o navegador do bot, como hoje; os dois juntos cobrem o mapa a 1440 px.
- **Saem do mapa:** o botão de computador do cartão selecionado (está em "Configurar") e o atalho "Adicionar" (está dentro do painel).
- **E2e:** `team-map-computers-ui` adaptado e verde com servidor real. Rodou com o navegador de outra worktree, só executado.

## S14 — conversa principal, "⋯" e "Em andamento"

- **Decisão do usuário em 2026-12-27 sobre a chave**, repassada pelo Chefe. Pergunta: “A. O Studio vai à main com a chave ainda desligada; ligar e retirar a chave vira o último passo, depois da 82 e da 81 (recomendo). B. Separar em duas chaves e ligar a 82 sem a 81. C. Segurar o Studio até a 81 terminar.” Resposta, a esta e a outras duas perguntas apresentadas juntas: “Prossiga com as recomendações.” Vale a opção A: ligar e retirar `features.singleLine` sai desta fatia e vira o último passo do roadmap, depois do P15 da 82 e do P15 da 81.
- **Decisão do Chefe em consequência:** só "Em andamento" e as chamadas a `/lines` obedecem à chave. Abrir na principal e as conversas no "⋯" entram com o Studio, ligada ou não: são da tela, não dependem da 82 nem da 81, e dois comportamentos até o fim do roadmap multiplicariam o que provar. A P5 passou a dizer "Com o Studio".
- **Desligada**, `LineSessions` não desenha nada nem consulta o servidor. "Operadores" já obedecia à chave (P14 da 82).
- **Entrada na `main`:** S8 a S14 e paridade verdes com a chave desligada e ligada, nos dois servidores da exec-86c.
- Vermelho: 11 testes de navegação, menu e cabeçalho; depois `LineSessions.dom.test.ts`, por módulo inexistente.
- **Conferência que a fatia manda fazer primeiro:** a rota do P7 devolve a linha da pessoa junto com itens, salas e, a quem opera o bot, as linhas de outras pessoas. Pedido e aceito: `mine` em `LineView`, calculado no servidor. A web só abre a linha com `mine`, porque abrir a de outro fica na auditoria.
- **"Em andamento"** é sessão aberta em `queued` ou `working`, ou com bloqueio, menos a principal e a da tela. Toda conversa da pessoa é sessão e fica `waiting` entre turnos; sem a regra a faixa nunca sumiria. O quadro do P9 usa a mesma (aceito pelo Chefe e pela exec-82a).
- **Leitura:** ao abrir, quando uma conversa começa ou para, e a cada 10 s só enquanto há trabalho. Um 404 encerra as leituras até abrir o bot de novo; outra falha mantém o que estava na tela.
- **`botOpensTo(bot)`** abre a principal nos dois modos, também ao recarregar a página e em link só do bot. A troca vai sozinha, sem `select` antes: senão a conversa que ficou para trás seria marcada como lida sem ninguém ver. 
- **Menu ⋯:** "Nova conversa" e "Outras conversas" nos dois modos, inclusive no do painel do bot, o único do modo Simples no computador, que não tinha nenhum. "Outras conversas" não lista a que está na tela.
- **O seletor de conversas na pílula do modo Simples continua:** a spec só tira o "+".
- **`NewThreadHeaderButton.tsx` ficou sem uso, mas não foi apagado:** o plano só autoriza excluir os arquivos da S15. Sai na S15, não antes. Autorização do usuário em 2026-12-27, repassada pelo Chefe. Pergunta: “Posso apagar o arquivo do botão ‘+’ do cabeçalho, que ficou sem uso? É o NewThreadHeaderButton.tsx, mais o que só ele usa. […] Com o seu sim, ele entra na mesma fatia de retirada. Recomendo sim.” Resposta, a esta e a outra pergunta apresentadas juntas: “todas as recomendações aí.”
- `store.tsx`: uma troca de argumento, combinada com a exec-86c.
- Chrome real, com o `ChatView` inteiro e respostas simuladas: 1440 e 390 px, dois modos, duas aparências, direita para esquerda, 15 sessões com rolagem e nenhuma sessão.
- **Correção depois da primeira entrega (achado da exec-86c com servidor real):** o bot abria na conversa mais recente. `openOwnTeamChat` decide antes de `botOpensTo`, e no app ela está sempre ligada; meus testes não a ligavam. Agora `ownChatOf` prefere a principal, se for da própria pessoa; depois a caixa de entrada; depois a mais nova. O servidor já manda a cada pessoa a principal dela. Antes a caixa de entrada vinha primeiro: a spec manda abrir sempre a principal, e o que chega na caixa continua a abrir pelo aviso.
- **Limite que já existia:** com servidor, clicar na linha do bot não segue a marca dela (`openBotRow` ignora a marca quando `teamChats()` está ligado). O aviso e o link seguem.

### Retirada de `features.singleLine`, preparada e não aplicada

Fica para o último passo do roadmap. Roteiro guardado com o Chefe: `orquestracao/s14-retirar-singleline.py`. Ensaio sobre a `main` em `ac00f7a17d`, sem commit: 26 arquivos; depois ganhou `LineSessions` e o teste dela.

- **Leitores no código:** `server/config.ts` (campo e `singleLineEnabled`); `server/index.ts` em cinco pontos (importação, `createOrgSetupHost`, `createDemandsHost`, `createLineStates` e `GET /api/config`), e mais dois que só acompanham a assinatura (`demands` e `preferenceSettings`); `registry-preferences.ts`, `demands-host.ts`, `line-states-host.ts` e `org-setup-host.ts`; na web, `feature-flags.ts`, `config-status.ts` e `OperatorsSection.tsx`.
- **Configuração antiga:** `features` não é estrito, então a chave salva é ignorada ao carregar, sem código novo. Há teste para isso.
- **`GET /api/config`:** `singleLine` sai das três listas exatas de `index-10.test.ts`.
- **Goldens:** nenhum muda hoje. Com o P9 mudam os do catálogo (`full`, `bridged`, `profiles`, `bridged.profiles`, `antigravity-cli`), se `lines` e `line_act` estiverem atrás da chave.
- **A chave também liga a 81:** demandas, bot de recurso do setor com o aviso `no-resource`, horário de silêncio e canal preferido. O plano da S14 só aceita as diferenças que a 82 aprovou, então a 81 precisa estar pronta e aceita antes.
- **Custo:** o estado curto passa a chamar o modelo auxiliar em turnos de pessoa e de sala, não só de canal. No motor falso, essa chamada sobrescrevia o registro do turno que os e2e leem; a retirada a exclui, como já é feito com as de memória.

## S15 — retirada do mapa antigo, preparada e não aplicada

- **Como aplicar:** `python3 /root/.claude/projects/-root-DmzBot/orquestracao/s15-retirar-mapa-antigo.py` confere sem gravar; com `--aplicar`, grava. Exige árvore limpa e para, sem gravar nada, se uma âncora mudou, se alguém passou a ler um arquivo que sai, se um texto ainda fala do mapa antigo ou se `s15-e2e.patch` (ao lado) não couber. Só se aplica com S8–S14 na integração, a paridade verde e o aviso do Chefe.
- **Apaga 18 arquivos,** nenhum lido fora da própria lista: `TeamMapPage`, `TeamCanvas`, `MapComposer` e `NewThreadHeaderButton` em `src/components/`; `team-canvas`, `team-canvas-handoffs`, `group-map`, `cross-unit-handoff` e `team-canvas-computers` em `src/lib/`; e nove testes. Os 15 primeiros foram autorizados pelo usuário conforme o plano e a S14.
- **Os três últimos** (`cross-unit-handoff.ts`, o teste dele e `team-canvas-computers.ts`) foram autorizados depois, em 2026-12-27, por repasse do Chefe. Pergunta: “Ao preparar a retirada, a executora viu que três arquivos ficam sem nenhum uso depois dela e não estavam na lista que você confirmou: cross-unit-handoff.ts e o teste dele; team-canvas-computers.ts. Posso incluí-los na retirada? Recomendo sim […]. Sem o seu sim eles ficam.” Resposta: “Prossiga com as recomendações”.
- **`team-canvas-computers.test.ts` passa a `map-computers.test.ts`:** sobram nele só casos de `map-computers.ts` (renomear autorizado pelo Chefe).
- **Ajusta 40 arquivos.** `ComputerNode.tsx` fica só com `ComputerScreen` e `computerLabel`. Saem as exportações sem uso de `map-computers.ts` e `team-map.ts`. `ProviderMark` fica: o próprio arquivo e dois testes o usam.
- **Textos:** saem 53 chaves órfãs. O que mandava ao "Team map" manda ao Studio: catálogos, servidor, `shared/`, protocolo do celular e guias. O nome da ação `open-team-map` não muda, por ser do protocolo, nem o histórico de novidades e os comentários do código. No guia do site saem três menções a menus do mapa que já não existem.
- **As três menções não são furo de paridade** (pergunta do Chefe): o mapa de hoje também não tem essas funções; seu menu de grupo só tem instruções e memória, que o Studio tem.
  - Renomear e excluir departamento: os textos e o diálogo saíram em 2026-12-26, na 13-11 (`12848c6d81`, `618a8c1afe`, `679221f164`). Hoje se renomeia e se arquiva o grupo na página Grupos.
  - "Who reports to whom": o texto não aparece em `src/` em nenhum commit do repositório. Hoje o dono do bot se troca pelo menu do bot na lista de bots (`SidebarBotMenu`).
- **Goldens:** nenhum cita o mapa antigo.
- **Ensaio na ponta `662a38f9c4`:** typecheck, lint e i18n:check verdes; 88 arquivos e 965 testes (os tocados e o primeiro lote de `src/`).
- **Suíte de `src/` com a retirada:** 1.348 arquivos em 20 lotes, sobre `cacbe35e34`, antes dos três últimos arquivos e do `c9a12a6bd0`. Duas reprovações. O teste da seta única conferia o foco cedo demais: corrigido e verde. `pdf-viewer.dom` falha igual sem a retirada, porque o `node_modules` desta worktree é um atalho e o Vite recusa o arquivo.
- **E2e com a retirada, servidor real e motor falso, também sobre `cacbe35e34`:** verdes `team-canvas`, `team-map-everyone`, `team-computers`, `trust-controls`, `team-template`, `thinking-timer`, `room-feed`, `team-map-computers` e `new-group-chat`. `automations-journey` (com os e2e adaptados) e `published-apps` (em `c2da4f7402`) passam, mas rodaram sem a retirada.

### Defeitos da integração achados no preparo, corrigidos

1. **Largura mínima da conversa ao lado de um painel** (`3120633df7`). `computer-panel-resize.ts` só achava o `main` direto na linha, e desde a S12 ele está dentro do `StudioShell`. Vermelho antes: 700 px em vez de 540.
2. **Duas setas "Voltar" no celular** (`cacbe35e34`), combinado com a exec-86c. A seta da página some só onde o botão do canto aparece e volta: `PHONE_LAYOUT` e abaixo de 48rem ao mesmo tempo, porque o segundo segue o tamanho de letra do navegador. O foco ao abrir vai para o botão do canto, menos com a lista de bots aberta. Editor de fluxo, app aberto e calendário mantêm a seta, que ali volta um nível. A volta ao painel web foi corrigida pela exec-86c em `c9a12a6bd0`.

### Sobra para outra mudança

- `apps/docs/content/docs/features/chat-and-teams.mdx` ainda descreve departamentos na barra lateral, que saíram na 13-11: renomear, excluir, "Add bots" e trocar o dono pelo menu do departamento. A S15 só tira as três menções ao mapa (decisão do Chefe).

## Paridade com o mapa antigo, em servidor real (2026-12-28, código em `6582699e28`)

Dois servidores isolados com motor falso, Chrome a 2560 px, chave da linha única desligada e ligada, os dois mapas no mesmo servidor (o antigo por um desvio local, não commitado). "Igual" quer dizer visto nos dois mapas e nos dois servidores, salvo nota.

| # | Linha da matriz | Visto |
| --- | --- | --- |
| 1 | cartão por grupo, sem grupo | igual: cada bot no mesmo setor; Pepper e Fixture Starter sob a empresa; DmzBot aparece sob a pessoa responsável |
| 2 | visão Grupos | "See list" traz os setores e os bots, com estado |
| 3 | abrir chat e configurações | igual: chat ao lado; "Configure" abre o mesmo painel |
| 4 | trocar modelo | igual: o mesmo diálogo |
| 5 | mover | prévia com ganhos e perdas (o antigo só diz o que se ganha); aplica e volta de lugar. **Defeito no desfazer, abaixo** |
| 6 | ordem | "Move up" e desfazer gravam no servidor; o antigo grava no navegador |
| 7 | posição livre | sai de propósito (Q6) |
| 8 | repasses | a lista traz os mesmos pares e abre a mesma conversa. **A linha no mapa não aparece, abaixo** |
| 9 | ligações | igual: o mesmo diálogo, pelo menu da empresa (o do bot tem o item); sem nenhuma ligação criada |
| 10 | telas e a chave | nível 4: computador próprio e "Mesa comum" com imagem, Agenda adormecida; a chave tira todas. Clicar na tela abre o computador do bot, e a compartilhada abre o painel de desktops, nas duas |
| 11 | computadores da equipe | igual: criar, atribuir e soltar pelo painel, com a pergunta e a recusa do servidor. Arrastar até o mapa e confirmar foi provado no Studio; no antigo, só até a pergunta |
| 12 | computador do bot | dentro de "Configure" |
| 13 | site do navegador | igual, e abre o navegador do bot; **só a resposta de `/api/computers/browsing` foi trocada na página**: o motor falso navega em conversa pessoal, que o servidor esconde |
| 14 | contexto e memória | igual: os quatro diálogos, no menu do setor e no da empresa |
| 15 | barra de mensagem | igual: a mensagem chega à Agenda e o cartão dela acende |
| 16 | contagem | igual: 8 bots |

O repasse na fila foi visto depois, na conferência da linha 8, abaixo.

**Aberto, linha 8.** O mapa antigo desenha todo repasse em andamento (Versoes → Revisora, no mesmo setor; Conciliador → Contratos, entre coordenadores). O Studio só desenha o que passa por uma ligação, pela regra "linha é sempre permissão" da spec; estes dois não têm ligação e ficam só na lista. A matriz promete as linhas na visão Atividade. Levado ao Chefe.

**Aberto, linha 5.** Mover um coordenador e desfazer devolve o lugar, diz "Undone" e não devolve a coordenação: reproduzido nos dois servidores com Contratos, coordenador do Jurídico. Em `server/studio/operations.ts`, o desfazer de `move_bot` só guarda `move_bot`, e `org.moveBot` apaga a coordenação. É código da 85, já na `main`. Levado ao Chefe.

### Linha 8, resolvida: o repasse é desenhado na Atividade

Decisão do Chefe (28/12), com emenda na spec. Linha de contas, distinta dos traços das ligações; fila com espaçamento, palavra e legenda próprios. `drawnWork` em `lines.ts`; a rota não mudou.

- **Decidido aqui:** o que corre por uma ligação em uso, entre os mesmos dois nós, não ganha segunda linha (confirmado pelo Chefe); a nota da ligação diz "Trabalho em andamento" no lugar de "Em uso". O que está na fila tem a linha de contas também aí. A lista mostra o estado nos dois casos. Vários repasses do mesmo par viram um, com a contagem; se algum corre, a linha corre.
- **Defeito achado pelo teste, corrigido:** linha entre dois nós da coluna mais externa corre por fora de todos e era cortada como fora da vista. Valia também para as ligações. A nota dessas linhas não achava lugar entre cartões empilhados; agora vai para o lado de fora.
- **Visto no Chrome, pela prévia com dados fictícios:** as duas aparências, RTL, 390 px no simples, de longe e de perto; com movimento reduzido a animação fica desligada. **Não visto em servidor real:** a repetir na paridade da exec-86c.

### Conferência da linha 8 em servidor real (2026-12-28, código em `f88fbf36f6`)

Igual nos dois servidores, com Versoes → Revisora (mesmo setor) e Conciliador → Contratos (entre coordenadores) em andamento:

- **Sem ligação ativa:** duas linhas de contas correndo na Atividade, com a legenda; setores fechados, uma; na Estrutura, nenhuma.
- **Ligação entre os dois bots:** só a linha dela, correndo, com "Trabalho em andamento"; na Estrutura, "Em uso". A lista mostra os dois pares como trabalhando.
- **Ligação entre os setores:** com eles fechados, uma linha só, "Trabalho em andamento". Com eles abertos, duas para o mesmo trabalho: a do setor, "Em uso", e a de contas entre os bots.
- **Na fila:** com o limite de uma conversa simultânea por bot, Conciliador pede à Revisora, ocupada com Versoes. Contas espaçadas e paradas, "Waiting in line" escrito na linha e na legenda, "Queued" na lista; na Estrutura, nada. Com uma ligação ativa entre os dois, continua só a linha da fila.
- **Motivo do repasse:** nunca aparece com servidor real, nem no mapa antigo: `liveEdges` (`server/runtime-coordinator.ts`) não o envia. Não é perda do Studio.
- **Visual:** com o mapa inteiro à vista, a linha entre dois cartões vizinhos fica quase toda atrás do botão "⋯"; no nível 3 lê-se bem.

A linha 5 (coordenação no desfazer) fechou depois, com a correção da `main`: ver o fim deste ledger.

### Curva fora do "⋯" e legenda das duas linhas (28/12)

- **Causa:** no nível 2 o cartão é baixo e o "⋯" dele, e o do vizinho de baixo, passam da borda onde a linha chegava; o afastamento da curva era em unidades do mapa e encolhia de longe. Geometria em `src/lib/studio/curves.ts`, afastamento em pixels da tela, chegada na faixa livre da borda; vale para ligação e repasse.
- **Prova:** `curves.test.ts` mede a distância a cada botão nos níveis 2 a 4, dos dois lados, LTR e RTL, com e sem botão de abrir (13 falhas antes). Visto no Chrome pela prévia, com os botões forçados à vista, nos zooms 0,56, 0,6, 0,7 e 0,95. Linha de lado a lado do mapa ainda pode cruzar o botão de um nó no caminho.
- **Legenda da Atividade:** entra "Ligação em uso", com o traço dela.

### Sobra: o motivo do repasse não chega à tela

`liveEdges` (`server/runtime-coordinator.ts`) não manda o motivo em `/api/team-map`; o Studio e o mapa antigo preveem mostrá-lo. Mandar ao mapa texto escrito pelo bot é decisão à parte (Chefe). Sem motivo, a lista não deixa espaço nem rótulo vazio (`parity.dom`).

### Desfazer que deixa algo por fazer (2026-12-28)

- `POST /api/studio/changes/:id/undo` passa a responder `{ notice? }` (correção da 85, ainda fora da main). Com `notice`, o texto do servidor toma o lugar de "Desfeito", em `role="alert"`, com o ícone de atenção e as quebras de linha, e fica até a pessoa fechar ou fazer outra mudança. Sem `notice`, nada muda.
- Vermelho visto antes, no componente. Com as permissões de hoje o aviso não se produz em servidor real (diz o Chefe); fica o teste de componente.

### Linha 5 fechada: mover e desfazer de um coordenador (2026-12-28, main até #906 em `0c5d59f109`)

Nos dois servidores, com Revisora, coordenadora da Engenharia, movida ao Jurídico pelo menu e pela prévia (que avisa a perda):

- **Desfazer:** ela volta à Engenharia e volta a coordenar, também depois de recarregar; "Undone".
- **Outro bot já coordena (Versoes):** o desfazer é recusado (409, `stale`), a tela diz que os grupos mudaram desde então, Versoes continua e Revisora fica no Jurídico.

Com isso, as 16 linhas da matriz estão cobertas pelo Studio, com a linha 13 vista por resposta trocada na página.

### S15 aplicada: o mapa antigo saiu (2026-12-28, `f6164a2ebc`, main até #912 em `fb4aa4c759`)

- **Saiu:** só os 18 arquivos da lista do plano; `team-canvas-computers.test.ts` virou `map-computers.test.ts`; 53 textos e as exportações sem uso. Nenhuma importação deles sobra. "Team map" fica no id de ação `open-team-map`, em `releases.json`, em comentários e em nomes de teste.
- **Com a retirada, sobre a main até #907:** typecheck, lint, i18n e contraste limpos; `src/` inteira, 1.354 arquivos em 20 lotes; 45 arquivos de `server/`, `shared/`, `scripts/` e `evals/` (textos trocados, goldens, Studio); 11 e2e de interface, com `automations-journey` e `published-apps`.
- **Depois do #912:** typecheck, lint, i18n e 145 arquivos focados. Os e2e e a suíte inteira não se repetiram.
- **Falhas que não são da retirada**, iguais na `origin/main` (`53afad3826`) sem a branch: `BotSettingsDialog.simple` (9), `ApprovalCard` (1, falta a palavra de `line_act`), `routes/studio` (1, espera `{}` e o desfazer devolve `undefined`), `server-word-contracts` (1, texto em inglês de `serverError.messengers.code`) e `pdf-viewer.dom` (só com `node_modules` em atalho). Levado ao Chefe; não corrigido aqui.

## S16 — medição, DESIGN.md e fechamento

### Linhas desenhadas só perto da tela (2026-12-28, aprovado pelo Chefe)

- **Achado da medição:** arrastar com 1.200 nós custava três vezes o de 30, com menos cartões à vista. A causa principal é a ligação em uso, também o repasse e, em Ligações, todas: curvas tracejadas de dezenas de milhares de pixels, refeitas inteiras a cada quadro. A segunda são os ramos da árvore: o nó da tecla Tab, sempre desenhado, esticava a área "à vista" até quase todo o mapa. A animação do traço não pesa.
- **Conserto:** `strokeNear` (`curves.ts`) corta a curva na região em volta da tela, e o tracejado guarda a fase; `aroundScreen` (`visible.ts`) dá a região, de 390 a 1.560 px além de cada borda, e só a troca quando a folga acaba. A região sai da tela, não dos nós: linha entre dois nós distantes que cruza a tela continua. Vale para árvore, ligações e repasses. Os SVG já eram `aria-hidden`; teclado, leitor de tela e movimento reduzido não mudam.
- **CPU de todo o Chrome por quadro, ms, mesmo trajeto de 200 quadros, build de produção, carga de 38 a 48 em 16 núcleos (antes → depois, arrastar / zoom):** 30 nós, 47 → 49 / 45 → 44; 300, 63 → 45 / 58 → 53; 1.200, 133 → 48 / 99 → 58; Atividade com 1.200, 75 → 35 / 66 → 47; Ligações com 300, 164 → 48 / 98 → 58.
- **Quadros por segundo na mesma carga, arrastar:** 300, 39 → 46; 1.200, 20 → 41. Os alvos (50 e 45) são de máquina livre: **não confirmados aqui**. Abrir ramo com 300, antes do conserto: mediana de 60 a 109 ms, dentro dos 200.
- **Aparência:** 32 vistas comparadas pixel a pixel, antes e depois (três visões, duas aparências, RTL, chegando por arrasto). Traços no mesmo lugar, com até uns 2 px nas curvas longas, que o Chrome aproximava, e a fase do tracejado igual. Uma mudança para melhor: a área de um setor maior que a tela não some mais quando os cartões dele estão longe.
- **Erro meu no caminho:** a primeira explicação (só os ramos da árvore) estava errada, e a primeira medição também: o trajeto dependia da velocidade. Refeita com trajeto fixo.

### Documentos, teste de escala e e2e (2026-12-28)

- **DESIGN.md:** só o texto da P3; a §18 cobre os cinco assuntos que a tabela lista (três pesos, três sinais, foco, linha é permissão, balões). `context.md`: entra "Studio" e mudam "Sidebar", "Grupos na interface" e "Ligações entre agentes". `docs/verification/studio.md` traz as provas, a medição e a pendência dela.
- **`scale.test.ts`:** no máximo 200 nós na página, com 30, 300 e 1.200, tudo aberto, nas quatro visões, em três telas, até 3840 × 2160. Com o teto trocado por 900, reprova 4 dos 15 casos (433 e 436 nós).
- **`studio-ui.e2e.test.ts`:** app real no motor falso, com mouse e teclas do navegador. Passou em 148 s com a VM cheia; duas tentativas antes caíram no prazo de 60 s da primeira abertura (Vite frio), agora de 300 s. Entrou em `ci.yml`, `ci-scope.mjs` e nos dois arquivos de pesos; o peso (60) é estimado. Nenhum workflow disparado.
- **Celular no e2e:** é o mesmo navegador estreitado, então o mapa volta ao ponto deixado no computador. A primeira abertura num celular sem histórico não está nele.
- **Falhas da `main` até o #923, de outras mudanças:** 2 em `ci-scope.test.ts` (`messenger-group-discard.e2e` da 96 e `telegram.test` da 94 fora das listas). Levadas ao Chefe.

### Rodada final no Chrome (2026-12-28, código em `fbd63f7a04`, main até #923)

Chrome 153 contra dois servidores isolados com motor falso, chave da linha única desligada e ligada. Sem erro na página.

- **Nos dois servidores:** roteiro da paridade; ordem e desfazer; repasse no mesmo setor e entre setores, com e sem ligação ativa, setores abertos e fechados; fila ("Waiting in line", "Queued"); criar, atribuir, soltar e arrastar computador; clique na tela; mover e desfazer de coordenador, com a recusa quando outro já coordena; celular (lista, mapa, chat, girar, gaveta, uma seta só) e a volta de Automações à gaveta, pela seta e pelo voltar do aparelho.
- **Chave:** "In progress" só aparece ligada; desligada, nenhum pedido da web a `/lines` ou `/operators`, e a rota responde 404.
- **Só no servidor desligado:** menu "Manage links", arrastar bot com prévia e desfazer, caixa do DmzBot.
- **Linhas cortadas perto da tela:** num setor de 26 bots, com o repasse do segundo ao último, 204 leituras durante arrasto e zoom, 31 com troca do trecho desenhado: maior salto da fase, 0,57 unidade do mapa (cerca de 1 px); a animação nunca recomeça. A linha continua com os dois nós fora da tela. Zoom todo para fora, para dentro e "See everything" devolvem o desenho.
- **Limites:** o site em que o bot navega (linha 13) segue visto só com resposta trocada, na rodada anterior; o aviso `notice` do desfazer, só em teste de componente. Sem aparelho real nem leitor de tela.

### Verificação da ponta de entrega (2026-12-28)

- **Em `d20853ca5e`, main até #929:** `src/` inteira, 1.355 arquivos em 20 lotes; 103 arquivos de `server/`, `shared/`, `scripts/` e `evals/`, com `ci-scope`; os e2e de interface, menos `automations-journey`, cortado duas vezes pelo prazo do meu roteiro (menor que os 900 s do teste). Falhou `pdf-viewer.dom`, só pelo `node_modules` em atalho. `SettingsModal.keys.dom` falhou uma vez com a VM cheia, o foco ainda não tinha chegado ao campo; depois passou 3 vezes sozinho e com o lote dele inteiro.
- **Em `a275a055e7`, main até #942:** typecheck, lint, i18n e contraste; 276 arquivos: Studio, estado, textos, identidade, barra e os testes que a junção trouxe. O #930 ao #942 não mexem no Studio; em `src/`, mudam `store.tsx`, a cópia de bot e textos.
- **E2e em `a275a055e7`:** `studio-ui`, `automations-journey` (com prazo que cabe nele), `team-canvas`, `team-map-everyone` e `team-map-computers`. Com isso, os 11 de interface passaram, 7 deles só na main até o #929.
- **Em `75fc8ce6f7`, main até #945:** typecheck, lint, i18n, pre-push sem enviar, os 4 arquivos que o Chefe roda em toda junção e os focados (80 arquivos); de novo `studio-ui` e `new-group-chat`. Na main #944, `request-context.test.ts` falhava por `demands` fora de `AREAS`; o #945 consertou.

## Roteiros de tela vermelhos no gate da #1020 (2026-12-28, exec-86b)

- **16 arquivos vermelhos no “renderer smoke”; nenhum por defeito de produto.** Cada vermelho foi seguido até o fim do roteiro, porque vencido o primeiro obstáculo aparecia outro.
- **Causa comum (11):** o app abre no Studio, sem conversa montada. Corrigido na página de prévia: `?chat=<bot>` é o lugar que a aba lembra (`preview-place.ts`, `onChat`). `ui launch` abre assim.
- **Lista de bots recolhida:** “New or share”, a busca e a medida da dobra pedem a lista aberta (`OPEN_BOT_LIST`, em `ui-nav.ts`).
- **Ao lado do mapa:** há outro botão “Activity”, e o do modelo leva o nome completo. O limite do painel do bot é 1026 px, não 970: a coluna de ícones entrou na conta, e `sidebar-fold.test.ts` já o prende.
- **De outras mudanças:** a cópia de bot é um pedido só (87); criar bot também (2026-12-28-04); o texto do computador próprio foi reescrito (2026-12-27-24).
- **Primeira abertura:** o Vite frio levava mais que os 25 s que o agent-browser espera. A prévia agora só abre com a página compilada.
- **Por que ninguém viu:** 15 dos 16 não aparecem neste ledger; `trust-controls` foi editado na S15 sem registro de rodada. Sem o navegador na worktree o arquivo pula e sai verde, e `model-switch`, `cline` e `mobile-code-blocks` pulam até com ele, sem `DMZ_UI_E2E=1`.
- **Os outros roteiros que usam a mesma prévia:** 21 rodados, porque o ajudante mudou. Três quebraram com a mudança e foram corrigidos: `team-canvas` e `team-map-everyone` abrem no Studio (`ui launch --studio`), e a gaveta do `team-lifecycle` compila a tela de verdade antes de abrir (`compiles`).
- **Só nesta VM:** como root, o Chrome não sobe sem `--no-sandbox`: `studio-ui` e `new-group-chat` falham e `app-frame-shell` pula 23 testes. Rodados com `DMZ_CDP_CHROME` num atalho que passa a opção e `DMZ_BROWSER_SANDBOX=0`.

### O roteiro que não pula (2026-12-28)

- **`DMZ_UI_REQUIRED=1`** (`server/testing/required-browser.ts`): a rodada falha antes do primeiro teste se um dos dois caminhos do navegador falta ou está errado, ou se roda como root sem `DMZ_BROWSER_SANDBOX=0`. Não baixa nada e liga os roteiros que pedem `DMZ_UI_E2E=1`. Vermelho antes: com caminho errado, `model-switch-ui` pulava e o comando saía 0.
- **`headless-chrome.ts`** passa `--no-sandbox` quando `DMZ_BROWSER_SANDBOX=0`, como o `app-frame-shell` já fazia. Sem isso `studio-ui` e `new-group-chat` não subiam na VM.
- **O mínimo por entrega de tela** está em `docs/verification/README.md`, seção “Screen tests”.
- **Fora:** sem a variável, o pulo continua como antes.
- **Segundo gate, sobre a #1056: dois vermelhos, nenhum de produto.** `control-dmz-ui` clicava na busca enquanto a lista ainda abria: medido, o botão anda 131 px em cerca de 150 ms, e no CI, mais rápido que a VM, o clique se perdia. `OPEN_BOT_LIST` agora só responde com a lista parada. `web-app-ui` esperava a conversa, e no celular o app abre na lista por equipe: o roteiro toca no bot.
- **`web-app-ui` provado sem o build da web:** uma cópia temporária do teste, com o app servido pelo Vite, passou inteira, áreas seguras incluídas. Com o `dist` de verdade, só no gate.
