# Prova real das pessoas e seus canais (T12 da 2026-12-27-90)

Uma pessoa criada no Studio, que chega por e-mail e conversa na mesma linha pela web, pelo Telegram e pelo WhatsApp. Tudo já foi provado com mensageiro e e-mail simulados; aqui se descobre onde os simulados se enganam. O passo está no [plano](2026-12-27-pessoas-como-nos-e-seus-canais.md) e a tabela de quem vê o quê, na [spec](../specs/2026-12-27-pessoas-como-nos-e-seus-canais.md).

## Antes de começar

Cada item se confere na hora.

| Falta | Sem ele |
| --- | --- |
| Nó da pessoa ligado ao mapa e à lista (T10 e T11) | a própria pessoa não tem “Meus canais” no nó dela, e os passos 6, 9 e 11 ficam sem tela |
| Provas reais do [Telegram](../../../../.superpowers/sdd/2026-12-27-94-telegram/prova-real.md) e do [WhatsApp por QR Code](../../integracoes-e-servicos/plans/2026-12-29-prova-real-do-whatsapp-por-qr-code.md) feitas | uma falha aqui não se distingue de uma falha do canal |
| Ambiente funcional atualizado, com envio de e-mail configurado e endereço que o e-mail da pessoa alcança | nada começa |
| Um canal de Telegram e um de WhatsApp da organização, ligados, em um grupo com um bot que atende | os convites saem como falha de chegada |

**O usuário traz:** o bot de teste do Telegram, o número descartável do WhatsApp, uma segunda caixa de e-mail para a pessoa de teste, uma conta de Telegram e um número de WhatsApp dele para serem os da pessoa, e a hora. Só entram o usuário e quem ele chamar.

**Segredos:** senha, token, QR Code e telefone são digitados ou lidos pelo usuário, na tela. Não vão a conversa, arquivo, comando nem captura. O relatório registra o que falhou, sem segredo e sem telefone.

## Roteiro

O que sair diferente é anotado, e a prova continua, salvo risco para o número ou para pessoa de fora do teste.

### Criar

1. No Studio, no computador, abrir o menu do grupo de teste e escolher **Nova pessoa**. Preencher a segunda caixa de e-mail, o perfil de membro, o grupo já preenchido, o papel de membro e os dois canais. Espera-se: o aviso de que a pessoa passa a usar os bots do grupo e a ler as conversas de evento; a senha é pedida uma vez.
2. Antes do aceite, abrir **Outras pessoas**. Espera-se: a pessoa aparece pelo e-mail, como convidada, e o grupo não a mostra.

### Chegar

3. Aceitar o convite pelo link do e-mail, numa janela privada, e criar a senha. Espera-se: a entrada acontece sem esperar os canais.
4. Esperar os dois e-mails de convite de canal. Espera-se: os dois chegam à segunda caixa, sem outro clique de quem convidou.
5. No Studio de quem convidou, procurar a pessoa. Espera-se: ela está no grupo, com o papel, e sem aviso de falha na caixa de entrada.

### Vincular

6. Abrir o link do Telegram no celular e mandar a primeira mensagem. Na web da pessoa, abrir o nó dela. Espera-se: o pedido aparece em **Meus canais**, com o nome de quem enviou e o aviso de que a mensagem passa pela empresa do mensageiro; **Confirmar** pede a senha.
7. Repetir com o link do WhatsApp.

### Conversar

8. Escrever ao bot pela web, continuar pelo Telegram e depois pelo WhatsApp, cada mensagem citando a anterior. Espera-se: as três caem na mesma conversa, e cada resposta volta por onde a pergunta veio.

### Desfazer

9. No Studio de quem administra, no modo Avançado, abrir a pessoa e desfazer o vínculo do Telegram. Espera-se: a confirmação diz que vale para todos os canais de Telegram; a pessoa recebe um aviso; a mensagem seguinte daquela conta é de desconhecido; o WhatsApp continua.
10. Ainda no nó, **Convidar para um canal** com o Telegram. Espera-se: um e-mail novo, e o vínculo volta depois do sim.
11. Pelo celular da pessoa, pedir no WhatsApp para parar; depois, no nó dela, **Voltar a receber**. Espera-se: o bot deixa de escrever e volta a escrever.
12. Procurar no log, na auditoria e nos arquivos da pasta de dados o telefone de teste e uma frase marcada. Espera-se: nada em claro. Conferir por contagem, sem imprimir o que se procura.

### Ao fim

13. Se o usuário quiser: desativar a pessoa de teste, remover o aparelho do WhatsApp e revogar o token no @BotFather.
