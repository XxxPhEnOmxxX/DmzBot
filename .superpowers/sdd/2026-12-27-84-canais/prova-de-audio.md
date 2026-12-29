# Prova de áudio com um serviço real (P16 da 2026-12-27-84)

É a única prova que falta à 84. Confere, num mensageiro de verdade, o que a bateria comum só confere contra serviços falsos: se a nota de voz gravada na hora, a encaminhada e o arquivo de áudio chegam com as marcas certas, e se o áudio vai e volta tocando.

As marcas importam porque a nota gravada na hora vale como fala da pessoa, e tudo mais conta como conteúdo de fora.

## Quando

Na mesma hora da [prova real do Telegram](../2026-12-27-94-telegram/prova-real.md), com o mesmo bot de teste, a mesma conta e a mesma regra de disco. Não pede outro encontro. Os passos 7 a 9 daquele roteiro já cobrem parte; aqui está o que se confere em cada um e o que se acrescenta.

Se o WhatsApp for provado antes, os passos servem do mesmo jeito para ele. Cada serviço faz a sua passagem: as marcas são dele.

## Antes

1. O que a prova do Telegram já pede: a tela de conectar, a linha do canal no servidor da prova e o usuário presente.
2. **Uma chave de transcrição** configurada no servidor da prova. A chave é digitada pelo usuário, na tela. Usar o serviço custa; quem conduz diz antes qual é e quantos áudios serão mandados (seis, de até 20 segundos).
3. **`ffmpeg`** no servidor da prova. Sem ele, o áudio do bot sai como arquivo, e o passo 6 não prova nada.

## Passos

| # | Quem faz o quê | Espera-se |
| --- | --- | --- |
| 1 | O usuário grava uma nota de voz e pede algo simples, como “anote que a reunião é às três” | O bot atende como se fosse texto digitado. Na conversa da web, o texto transcrito aparece como o que a pessoa disse na gravação |
| 2 | Encaminha uma nota que gravou em outra conversa, com o autor à mostra | O bot recebe o áudio e a transcrição como conteúdo encaminhado, e não como pedido dela |
| 3 | Encaminha outra, escondendo o autor | No Telegram, chega sem marca e vale como fala da pessoa; o usuário já aceitou isso (U4 da 94) |
| 4 | Manda o mesmo tipo de pedido como arquivo de áudio (MP3 ou M4A), pelo botão de anexo | Conta como arquivo, e não como fala. A transcrição vem junto |
| 5 | Manda uma nota sem dizer nada, de uns três segundos | O bot diz que não ouviu palavra nenhuma; não inventa um pedido |
| 6 | Pede uma resposta em áudio | Chega como nota de voz, com a onda e o tempo, e toca no celular |

Depois, quem conduz tira a chave de transcrição e o usuário grava mais uma nota. Espera-se que o bot saiba que há um áudio e que ele não foi transcrito, com o motivo.

## O que anotar

- De cada áudio: gravado, encaminhado ou arquivo, e o que o DmzBot entendeu. Sem o texto do que foi dito.
- Qual serviço transcreveu e se recebeu o áudio como veio ou convertido.
- No passo 6, o modelo do celular.

## Se sair diferente

A marca errada é defeito de segurança: a prova desse passo para, e o canal não é ligado para gente de fora até a correção. O resto se anota e segue. Cada diferença vira primeiro um teste que falha contra o serviço falso corrigido, e só depois uma correção na conexão.

## Depois

O resultado entra no [relatório](report.md) e no [registro](../../../docs/changes/registro/2026-12-27-84.md). Com tudo certo e o sim do usuário, a mudança pode passar a `verificada`.
