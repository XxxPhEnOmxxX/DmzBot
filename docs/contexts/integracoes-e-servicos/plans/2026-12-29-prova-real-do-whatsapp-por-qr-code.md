# Prova real do WhatsApp por QR Code (P10 da 2026-12-27-95)

Um número descartável, lido pelo usuário no próprio celular. Tudo já foi provado contra o WhatsApp falso; aqui se descobre onde o falso se engana. O passo está no [plano](2026-12-27-canal-do-whatsapp-por-qr-code.md) e a lista, na [spec](../specs/2026-12-27-canal-do-whatsapp-por-qr-code.md).

## Antes de começar

Estado em 2026-12-31, conferido no código e nos testes. **Não provado** com o WhatsApp real: a prova é do usuário.

| Falta | Sem ele |
| --- | --- |
| Uma versão com o WhatsApp na lista de canais e com a janela de 31/12. O ramo `prova/2026-12-27-94-95` (`9465860a6d`) tem a linha, mas não a janela: precisa ser juntado de novo antes | nada começa |

Na janela: o passo 1 mostra o aviso de conexão não oficial e só libera “Conectar” com o aceite marcado, pedido a cada pareamento; no passo 2, se ninguém pareia a tempo, ela diz “Ninguém leu o código a tempo.” e, abaixo, que o pedido de chave de acesso ainda não é aceito; no passo 8 não há texto de tela; no 18, “Este número foi desconectado pelo celular. Conecte de novo.”

Nesta VM só entram o usuário e quem ele chamar para o teste, pela regra de disco da [prova do Telegram](../../../../.superpowers/sdd/2026-12-27-94-telegram/prova-real.md).

**O usuário traz:** um número descartável, que não faça falta se for bloqueado; o celular dele; um segundo celular, com outro número, para conversar com o bot; e a hora. Um terceiro número, se houver, serve ao passo 19.

**Risco aceito na hora:** a conexão não é oficial, e o WhatsApp pode bloquear o número sem aviso. Não se testa trava nem banimento de propósito.

**Segredos:** o QR Code, o código de pareamento e o telefone são lidos ou digitados pelo usuário, na tela. Não vão a conversa, arquivo, comando nem captura. O log se confere por contagem e por nome.

## Roteiro

O que sair diferente é anotado, e a prova continua, salvo risco para o número ou para pessoa de fora do teste. **[D]** marca as respostas que podem mudar o desenho: voltam ao Chefe antes de qualquer correção.

### Conectar

1. Criar o canal. Espera-se: o aviso de conexão não oficial aparece e, sem o aceite, nenhum código é mostrado.
2. Parear por QR Code. Espera-se: o canal fica no ar, e o aparelho aparece em “Aparelhos conectados” do celular. **[D]** Se o WhatsApp pedir chave de acesso, a tela diz, e a prova para.
3. Remover o aparelho, e parear de novo pelo código, com o telefone preenchido. Espera-se: o código funciona; o telefone não volta à tela nem fica guardado.
4. Convite por link: abrir o link no segundo celular. Espera-se: o WhatsApp abre a mensagem pronta; enviada, o pedido aparece na web.
5. Confirmar o vínculo na web. Espera-se: a pessoa passa a falar com o bot como ela.

### Conversar

6. Texto, nos dois sentidos, com negrito, itálico e lista na resposta. Espera-se: os riscos azuis, se a conta permite, e “digitando” enquanto o turno roda. **[D]** Se “digitando” só aparece com a conta online, anotar.
7. Imagem, nos dois sentidos.
8. Documento, nos dois sentidos.
9. Nota de voz, nos dois sentidos. Espera-se: a resposta em voz toca no próprio WhatsApp.
10. Encaminhar uma nota de voz de outra conversa. Espera-se: entra como conteúdo de fora; o bot mostra o que ouviu e pergunta.
11. Mandar várias fotos num álbum com um PDF. Espera-se: um turno só, na ordem.
12. Editar uma mensagem enviada, e apagar outra para todos. Espera-se: o bot trata a edição e a exclusão.

### Limites

13. Uma resposta perto de 65.536 caracteres e uma acima. Espera-se: a primeira chega inteira; a segunda não se perde em silêncio. Anotar como chega e o limite de fato.
14. Arquivo perto de 16 MB e documento perto de 100 MB, nos dois sentidos, e um acima de cada. Espera-se: os de dentro passam; os de fora são recusados com o motivo.

### Quedas

15. Mandar uma rajada e reiniciar o servidor no meio. Espera-se: nenhuma mensagem perdida nem repetida, e o canal religa sem novo pareamento.
16. Desligar o servidor, mandar mensagens, religar após alguns minutos. Espera-se: chegam. Anotar até quanto tempo.
17. Repetição com o mesmo id: derrubar a rede do servidor logo depois de ele enviar uma resposta, antes da confirmação, e devolver. Espera-se: a pessoa vê uma resposta só. **[D]** Se aparecer duas vezes, `sameIdOnRetry` vira falso.
18. Encerrar a sessão pelo celular. Espera-se: a tela diz que o número foi desconectado e pede para conectar de novo; reconectar o mesmo número preserva o canal e os vínculos.

### Extra

19. Se houver um terceiro número: parear outro canal e falar com os dois a partir do mesmo celular. Anotar se o identificador da pessoa (LID) é o mesmo; nada muda por isso nesta prova.

### Encerrar

20. Procurar no log, na auditoria e nos arquivos da pasta de dados o telefone de teste, o código de pareamento e uma frase marcada. Espera-se: nada em claro.
21. Remover o canal. Espera-se: o aparelho sai da lista do celular, e não sobra parte de sessão do canal no cofre.

## Depois

Cada diferença vira primeiro um teste que falha contra o falso corrigido, e só então uma correção na conexão. As três respostas marcadas **[D]** vão ao ledger da [2026-12-27-95](../../../changes/registro/2026-12-27-95.md), e o que mudar texto ou decisão volta ao Chefe.
