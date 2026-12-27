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
