# Prova real dos grupos (P14 da 2026-12-27-96)

Um ensaio em dois grupos de teste, um no Telegram e um no WhatsApp, com pessoas que sabem do teste (U3 da [spec](../specs/2026-12-27-canais-em-grupo.md)). Tudo já foi provado contra os serviços falsos; aqui se descobre onde os falsos se enganam. O resto do P14 (prova local, documentos, relatório) está no [plano](2026-12-27-canais-em-grupo.md#p14--ponta-a-ponta-prova-real-e-fechamento-u3).

## Antes de começar

Estado da `main` em 2026-12-29, quando este roteiro foi escrito. Cada item se confere de novo na hora.

| Falta | Sem ele |
| --- | --- |
| Telegram e WhatsApp na lista de canais (`server/messengers/registry.ts`): hoje só há o simulado | nada começa |
| Tela de conectar canal, com o código QR (87) | nada começa |
| Tela do nó do grupo, com autorizar e “procurar grupos” (87) | nada começa |
| Acompanha liberado (o produto ainda o recusa) | os passos marcados **[A]** são pulados |
| Atua (P11) | os passos marcados **[T]** são pulados |
| “Apagar grupo” (P10) | o passo 24 é pulado |

A linha no registro de canais vale só na versão da prova, como na [prova do Telegram](../../../../.superpowers/sdd/2026-12-27-94-telegram/prova-real.md), que também fixa o que se sabe do disco: nesta VM só entram o usuário e quem ele chamar para o teste. A conexão de cada serviço é provada antes pelo roteiro dela.

**O usuário traz:** o bot de teste do Telegram, um número descartável de WhatsApp, um grupo de teste em cada serviço, uma segunda pessoa (vinculada) e uma terceira (não vinculada), e a hora. O motor do bot de teste é o Claude: o Codex fica fora de grupos.

**Segredos:** token e código QR são digitados ou lidos pelo usuário, na tela. Não vão a conversa, arquivo, comando nem captura. O log e o cofre se conferem por contagem e por nome, nunca pelo conteúdo.

**Para conferir o cofre:** no servidor, `node --experimental-strip-types scripts/messenger-group-keys.ts --data <pasta de dados>`. Só lê, pode rodar com o servidor no ar, e mostra por canal quantas partes `sender-key` e `message-secret` há de cada grupo e se ele está autorizado, sem valor, endereço nem nome. O grupo aparece por uma marca que não muda entre uma rodada e outra: anote a de cada grupo de teste na primeira vez. A última linha conta os grupos não autorizados com chave no disco; o esperado é zero.

## Roteiro

Cada passo se faz no Telegram (**Tg**) e no WhatsApp (**Wa**), salvo quando marcado. O que sair diferente é anotado, e a prova continua, salvo risco para token, número ou pessoa de fora do teste.

### Entrar e autorizar

1. Pôr o bot no grupo. Espera-se: o grupo aparece como pendente; o bot não fala.
2. Alguém escreve e menciona o bot, antes de autorizar. Espera-se: silêncio, e nada do texto guardado. **Wa:** nenhuma `sender-key` nem `message-secret` do grupo no cofre.
3. **Wa, “procurar grupos” de ponta a ponta.** Pôr o número num segundo grupo de teste com o canal desligado; religar; abrir “procurar grupos”. Espera-se: a lista traz os grupos em que o número está, com o nome; escolher o segundo o põe como pendente; autorizá-lo e chamar o bot ali funciona. Nada da lista fica guardado. **Tg:** o botão não aparece.
4. Autorizar em Chamado. Espera-se: sem apresentação; o bot responde só quando chamado.

### Chamado

5. Menção. Espera-se: uma resposta, citando a mensagem.
6. Resposta a uma mensagem do bot, sem menção.
7. **Tg:** menção, resposta e comando `/x@bot` com o modo de privacidade ligado, e de novo com o bot administrador. A menção solta pode não chegar: se não chegar, os textos da tela mudam e voltam ao Chefe.
8. Citar a mensagem de outra pessoa e chamar o bot. Espera-se: ele lê a citada.
9. Nota de voz citada numa chamada.
10. A pessoa não vinculada chama o bot com um pedido que usaria uma conexão. Espera-se: nada é feito.
11. A pessoa vinculada faz o mesmo. Espera-se: a confirmação vai à conversa direta com o bot, não ao grupo; o sim lá executa, e o grupo recebe o resultado.

### Reinício

Reiniciar o servidor entre um passo e o outro, com o grupo quieto.

12. **A primeira mensagem depois do reinício**, num grupo autorizado, de quem já tinha escrito. Espera-se: chega e é respondida, sem pedido de reenvio.
13. O mesmo, de quem nunca tinha escrito no grupo.
14. **Wa, grupo ainda não autorizado.** Uma pessoa escreve; reiniciar; autorizar; a mesma pessoa chama o bot. Espera-se: o WhatsApp atende o pedido de reenvio e a mensagem chega, com atraso. **O falso não faz o reenvio: só esta prova responde.** Se não chegar, anotar se a seguinte chega.
15. **Wa.** Quem só escreveu num grupo não autorizado manda uma direta ao número depois do reinício. Espera-se: abre normalmente.

### Mudanças no grupo

16. **Wa:** tornar o grupo “só administradores escrevem” e desfazer. Espera-se: a tela diz; nada sai enquanto vale.
17. **Tg:** converter o grupo em supergrupo. Espera-se: segue o mesmo grupo, com a mesma decisão.
18. Tirar o bot e pôr de volta. Espera-se: aviso a quem responde; volta como pendente e lembra o modo.
19. **Wa:** parar o grupo pela tela. Espera-se: as chaves dele saem do cofre na hora; as mensagens seguintes não são guardadas.
20. **Wa:** tirar de quem autorizou a permissão no canal e esperar um minuto. Espera-se: grupo parado e chaves fora do cofre.
21. **Wa:** um administrador apaga a mensagem de outra pessoa, e depois o grupo é apagado. Limites conhecidos: o primeiro não é reconhecido; o segundo só se percebe quando o número sai.

### Acompanha e Atua

22. **[A]** Subir o grupo para Acompanha. Espera-se: o bot se apresenta antes de ler; depois lê em lotes, sem responder; chamado, responde com o que leu. Com o modo de privacidade ligado no Telegram, a tela diz que ele não lê tudo.
23. **[T]** Subir para Atua. Espera-se: fala por iniciativa dentro do ritmo; um pedido de silêncio pausa só a iniciativa.

### Encerrar

24. **Apagar grupo.** Espera-se: o bot sai; conversa, anotações e identificação somem; posto de novo, é um grupo novo. **Wa:** nenhuma parte do grupo no cofre.
25. Procurar no log e na auditoria o nome dos grupos, os telefones de teste e uma frase marcada dita num grupo não autorizado. Espera-se: nada.
26. Remover os dois canais. Espera-se: nenhuma parte de sessão do canal no cofre. Desligar, sem remover, não apaga: conferir também.

## Depois

Cada diferença vira primeiro um teste que falha contra o falso corrigido, e só então uma correção. As respostas dos passos 7 e 14 vão ao ledger da [2026-12-27-96](../../../changes/registro/2026-12-27-96.md), e o que mudar texto ou decisão volta ao Chefe.
