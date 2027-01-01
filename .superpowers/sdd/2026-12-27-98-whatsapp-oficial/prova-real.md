# Prova real do WhatsApp pela API oficial (P15 da 2026-12-27-98)

Um ensaio com um número de verdade, só para teste. Tudo já foi provado contra um serviço falso; aqui se descobre onde o falso se engana. O plano está no [P15](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-api-oficial.md#p15--registro-e-prova-real--com-o-usuário-presente) e a lista do que ainda não foi conferido, na [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canal-do-whatsapp-api-oficial.md#não-conferido).

## Antes de começar

Estado em 2027-01-01. Cada item se confere de novo na hora.

### O que falta no produto

| Falta | Sem ele |
| --- | --- |
| Linha do canal em `server/messengers/registry.ts`, que só entra na versão da prova | o tipo não aparece, e um teste falha se entrar antes |
| A caixa da declaração de consentimento na autorização da automação (tela do grupo D) | a automação não escreve primeiro neste modo, salvo com a declaração gravada pela API; a ordem de uma pessoa escreve |

Rotas, endereço e código de verificação, telas de conectar e de modelos, resultado da conexão, cadastro de contato e “Mandar de novo” já estão prontos.

Como na [prova do Telegram](../2026-12-27-94-telegram/prova-real.md), a linha no registro vale só na versão da prova e vai à `main` depois dela.

### O que já está decidido

Em 2026-12-29 o usuário mandou seguir a recomendação da spec em cada pergunta pendente.

| Pergunta | O que vale |
| --- | --- |
| U1, regra da Meta para “provedores de IA” | o modo é usado nos bots da organização, cada um com uma função definida; “o bot pessoal de quem escreve” não se liga nele. Na dúvida, pergunta-se à Meta antes de conectar um número de trabalho |
| U2, número real | a prova usa um, no fim, com o usuário presente e só com o celular dele. A hora ainda se combina |
| U3, resposta que perdeu a janela | espera 7 dias |
| U4, telefone que nunca escreveu | pode, por modelo aprovado e a contato cadastrado por quem administra o canal (passo 25) |

### O que o usuário traz

- Uma conta de desenvolvedor na Meta, com um aplicativo **só para o DmzBot**. Quem tem a chave do aplicativo consegue forjar mensagens: não se reaproveita o de outro sistema.
- Um número de teste da Meta ou um número novo, que não esteja no WhatsApp nem em outro sistema. **Um número usa um modo só:** não serve o que está no modo por QR Code.
- O identificador do número, o identificador da conta, o token de acesso, a chave do aplicativo e, se o número não estiver registrado, um PIN de 6 dígitos.
- Uma forma de pagamento cadastrada na Meta, se for passar da cota grátis. Sem ela, a Meta deixa de entregar da 1.001ª mensagem livre do mês em diante. Modelos são cobrados à parte.
- O próprio celular, que é a única pessoa de fora da prova.
- Dois ou mais modelos criados no WhatsApp Manager e aprovados (a aprovação pode demorar): um de utilidade com campos, cujo texto diga como parar (por exemplo, “Para não receber mais, responda PARAR”), e um sem campo, para a pendência.
- A hora, presente do começo ao fim.

### O que o servidor precisa ter

- **Um endereço HTTPS público**, posto na instalação em `DMZ_WEBHOOK_PUBLIC_URL`, com o receptor de webhooks no ar. Endereço local ou sem HTTPS não serve, e o tipo aparece como indisponível.
- A Meta chama `/hooks/mg_<canal>` nesse endereço. O que estiver na frente (proxy, filtro) tem de deixar passar corpos de até 3 MB.

## O que NÃO fazer

- **Nenhum contato de fora nesta máquina.** Esta VM é só de desenvolvimento e o disco não é cifrado por dentro: só o usuário escreve para o número. O link ou o número não se passa a mais ninguém.
- **Não** usar número de trabalho, número pessoal nem número já ligado a outro sistema.
- **Não** colocar token, chave do aplicativo, PIN ou código de verificação em conversa, arquivo, comando ou captura. O usuário os digita na web.
- **Não** ligar neste modo “o bot pessoal de quem escreve” enquanto a U1 não tiver resposta que o permita.
- **Não** corrigir em produção o que divergir: cada diferença vira primeiro um teste que falha contra o falso corrigido.
- **Não** apontar o endereço para a porta 8899 nem para o servidor de testes sem o usuário pedir.

## Roteiro

Cada passo diz quem age e o que se espera. O que sair diferente é anotado, e a prova continua, salvo risco para o token, o número ou uma pessoa de fora.

### Conectar

1. **Tipo sem endereço público** (antes de definir `DMZ_WEBHOOK_PUBLIC_URL`). Espera-se: o tipo aparece como indisponível, com o motivo, e não se cadastra.
2. **Credencial inventada.** O usuário digita um token com a forma certa que não existe. Espera-se: recusa, e nada muda na Meta.
3. **Endereço no aplicativo.** O usuário cola o endereço e o código de verificação no painel do aplicativo e marca o campo `messages`. Espera-se: a Meta aceita a verificação.
4. **Credenciais de verdade.** Espera-se: “Conectado.”, o nome verificado e o número. O PIN, se usado, não volta à tela e é apagado.
5. **Número que aponta para outro sistema** (só se houver um jeito sem risco, como apontar o aplicativo a um endereço inventado antes). Espera-se: recusa com “em uso” e nada mudado.

### Conversar

6. **Convite.** O usuário convida a própria conta, escreve pelo celular e confirma na web. Espera-se: nada do bot antes da confirmação; depois, a conversa funciona. **Ponto N1:** o link `wa.me/<número>?text=` preenche o código. Se não preencher, a pessoa digita.
7. **Texto formatado,** com negrito, lista, código e link.
8. **Foto e documento, nos dois sentidos,** incluindo um **CSV e um Markdown (N5):** se a Meta os recusar como documento, a pessoa recebe o aviso de arquivo não enviado.
9. **Nota de voz, nos dois sentidos,** e **nota encaminhada.** Espera-se: a encaminhada entra como conteúdo de fora.
10. **Botões e lista.** Pergunta com até 3 opções e outra com mais. Espera-se: o toque responde.
11. **Texto longo** (acima de 4.096) e opção com mais de 72 caracteres.
12. **Reação.** O usuário reage a uma mensagem do bot e anota se a janela de 24 horas reabriu (**N3**). O código supõe que não.
13. **Dado opaco (N4).** Os envios levam 40 caracteres. Se a Meta recusar, ela aparece no log como erro de envio.
14. **Arquivo recebido (N7).** Conferir que o download sai de `lookaside.fbsbx.com`. Outro endereço é recusado e a pessoa é avisada.

### Janela e modelos

15. **Modelos na tela.** Espera-se: os aprovados aparecem com texto, idioma, categoria e se servem ao primeiro contato; os com botão ou mídia aparecem como não suportados. O usuário liga os dois e marca o sem campo como pendência.
16. **Depois de 24 horas sem escrever,** algo precisa sair. Espera-se: sai só a mensagem de pendência, uma vez; o conteúdo sai quando a pessoa escrever, na frente.
17. **[I] Modelo com campos** ao usuário, depois de fechada a janela: o cartão mostra o texto final e a pergunta se a pessoa concordou em receber; sai exatamente aquele texto.
18. **Modelo editado na Meta** depois de ligado. Espera-se: desliga até alguém olhar.
19. **Falha depois do aceite** (opcional, se houver como provocar, por exemplo modelo pausado). Espera-se: a mensagem passa a falha, uma vez, sem reenvio.

### Cair e voltar

20. **Token trocado** na Meta. Espera-se: o canal diz que não vale; com o novo, volta, sem perder os vínculos.
21. **Servidor parado por uma hora,** com mensagens enviadas pelo celular nesse tempo (**N6**). Espera-se: ao voltar, chegam, sem repetição. Anotar quanto a Meta demora a repetir.
22. **Desligar o canal.** Espera-se: o endereço que o DmzBot pôs é retirado.

### Encerrar

23. Procurar o token, a chave, o PIN, o código de verificação e o telefone no log, na auditoria e nos arquivos, sem escrever o valor em comando: quem conduz combina com o usuário como, antes de começar.
24. Remover o canal. O usuário decide se revoga o token.

### O que entrou depois do roteiro (fazer antes dos passos 23 e 24)

25. **Contato cadastrado.** Quem administra cadastra o celular do usuário em “Contatos”, com o código do país, e confirma. Espera-se: “Contato cadastrado.”, e a lista não mostra o número inteiro. **[I]** A ordem de escrever a ele sai por modelo, e a resposta cai na mesma conversa.
26. **Resposta depois do prazo.** Se der para provocar (resposta aceita e recusada por prazo fechado, erro 131047). Espera-se: “Não foi entregue: o prazo para responder a esta pessoa já tinha fechado.” e, para quem assumiu a linha, “Mandar de novo”, que só põe o texto na caixa.

### Ao fechar a prova

Ao pôr a linha do canal em `registry.ts`, no mesmo commit:

- acrescentar ao fim de `messengers.kind.whatsapp-qr.risk` a frase aprovada (decisão do Chefe por delegação de 31/12): pt “Para uma conexão autorizada, use a API oficial.” e en “For an authorized connection, use the official API.”. O teste de `registry.test.ts` que prende as duas coisas passa a exigir a frase;
- grupos seguem desligados neste modo (a conexão declara `none`).

## Pontos que só esta prova responde

| Ponto | Passo | Se for falso |
| --- | --- | --- |
| N1, formato do link `wa.me` | 6 | a conexão devolve sem link |
| N2, não há consulta por telefone | fora do roteiro: só leitura da documentação | `find` passaria a usá-la, e a U4 perde o motivo |
| N3, reação não abre a janela | 12 | só se perde uma chance de texto livre |
| N4, tamanho do dado opaco | 13 | os envios saem sem ele, e resposta perdida vira dúvida |
| N5, CSV e Markdown | 8 | vão como texto simples |
| N6, prazo de resposta da Meta | 21 | ela repete, e nada dobra |
| N7, endereço de arquivo | 14 | o outro é recusado e a pessoa é avisada |

Também se anota o formato real da lista de modelos e o do identificador da pessoa: o falso os deduz da documentação.

## Depois

Cada diferença vira primeiro um teste que falha contra o falso corrigido, e só então a correção na conexão. A linha em `registry.ts` entra na `main` com a prova passada. As respostas vão ao ledger da 2026-12-27-98.
