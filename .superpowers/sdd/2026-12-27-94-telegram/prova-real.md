# Prova real do Telegram (P9 da 2026-12-27-94)

Um ensaio com um bot de verdade, criado só para teste. Tudo já foi provado contra um Telegram falso; aqui se descobre onde o falso se engana.

## Antes de começar

**Decisão do usuário sobre o disco (U3), em 2026-12-28:** esta VM é só de desenvolvimento, e canal real com contato de fora não roda nela. O disco dela não é cifrado por dentro.

- **Aqui:** a prova usa um bot de teste, e só o usuário escreve para ele.
- **No servidor que receber canais de verdade:** disco cifrado, com a chave guardada à parte, é requisito. Confere-se antes de o primeiro canal aceitar contato de fora.

A tela de conectar (T20 da 87) já entrou: no nó **Canais**, “Novo canal”, tipo Telegram, nome, “Criar canal”; a mesma janela pede o token. Ela ainda não diz tudo o que a spec pede (ver abaixo).

Faltam duas coisas. Sem qualquer uma delas, a prova não começa.

1. **Ligar o Telegram no código.** Hoje ele fica fora da lista de canais, e um teste falha se entrar. Quem executa o P9 muda `server/messengers/registry.ts` e `registry.test.ts` numa entrega só dela, e o Chefe atualiza o servidor da prova. Na `main`, essa linha mostra o Telegram a quem administra canais em toda instalação atualizada. Por isso a linha vale só na versão da prova, e vai à `main` depois dela, no [P9b do plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-telegram.md#p9b--telegram-no-registro-de-canais) (decisão do Chefe, 2026-12-29).
2. **A hora combinada com o usuário,** presente do começo ao fim.

**O usuário traz:** um celular com Telegram e um bot criado no @BotFather só para a prova. O link do bot não é passado a mais ninguém.

**O token** é digitado pelo usuário, na tela. Não vai a conversa, arquivo, comando nem captura.

## O que a tela de hoje mostra

Lido no código em 2026-12-30, sem rodar a tela. Os textos próprios do Telegram estão nos catálogos e nenhuma tela os lê. O “espera-se” do roteiro continua o da spec; a diferença abaixo se anota na prova, se ainda existir nesse dia.

| Passo | A spec pede | A tela mostra hoje |
| --- | --- | --- |
| antes do 1 | como criar o bot no @BotFather | só o campo “Token” |
| 1 | “O Telegram não aceitou este token.” | “O serviço recusou a credencial. Digite de novo.” |
| 2 | “Conectado como @nome.” | “Conectado.” |
| 3 | o bot já está ligado a outro sistema | “Outro sistema está usando esta mesma conexão.” |

## Roteiro

Cada passo diz quem age e o que se espera. O que sair diferente é anotado, e a prova continua, salvo se houver risco para o token ou para o bot.

### Conectar

1. **Token inventado.** O usuário cola um token com a forma certa, mas que não existe, dado por quem conduz. Espera-se: “O Telegram não aceitou este token.”
2. **Token de verdade.** Espera-se: “Conectado como @nome.”
3. **O mesmo bot num segundo canal.** Espera-se: o segundo diz que o bot já está ligado a outro sistema, e o primeiro continua.

### Conversar

4. **Convite por link.** O usuário convida a própria conta, abre o link, toca em Iniciar e confirma na web. Espera-se: antes da confirmação, um aviso só e nenhuma resposta do bot; depois, a conversa funciona. O canal fica sem aceitar desconhecidos.
5. **Texto formatado.** Pede uma resposta com negrito, lista, código e link. Espera-se: formatação certa, sem símbolos soltos e sem prévia do link.
6. **Foto e documento, nos dois sentidos.** Manda um álbum de três fotos e um PDF; pede uma imagem e um arquivo de volta. Espera-se: o álbum vira um turno só.
7. **Nota de voz, nos dois sentidos.** Espera-se: a gravada na hora conta como fala da pessoa; a do bot toca como nota de voz.
8. **Nota de voz encaminhada, com autor.** O usuário encaminha uma nota que ele mesmo gravou em “Mensagens salvas”. Espera-se: entra como conteúdo de fora.
9. **Nota de voz encaminhada, escondendo o autor.** Espera-se: chega sem marca e conta como fala da pessoa. O usuário já aceitou isso (U4).
10. **Pergunta com botões.** O bot pergunta sim ou não. Espera-se: o toque responde e os botões somem.
11. **Botão com texto longo.** O bot oferece uma opção de cerca de 200 caracteres.
12. **Edição.** A pessoa edita uma mensagem já respondida e outra ainda não lida. Espera-se: na primeira, só um registro na conversa; na segunda, o bot lê o texto novo.
13. **Figurinha.** Espera-se: o aviso de que o bot não lê esse tipo de mensagem.

### Recusas

14. **O usuário bloqueia o bot** logo depois de pedir algo demorado. Espera-se: a falha aparece como bloqueio, sem insistência. Depois, ele desbloqueia.
15. **Duas leituras ao mesmo tempo.** Outro programa lê o mesmo bot. Exige que o usuário cole o token nele; se preferir não fazer, o passo é pulado e anotado. Espera-se: durante o primeiro minuto o canal insiste; depois, diz que o bot está em uso.
16. **Trocar o token.** O usuário gera outro no @BotFather. Espera-se: o canal diz que o token não vale; com o novo, volta a funcionar sem perder os vínculos.

### Encerrar

17. Procurar o token no log, na auditoria e nos arquivos do servidor. A busca é feita sem escrever o token em comando: quem conduz combina com o usuário como, antes de começar.
18. Remover o canal. O usuário revoga o token no @BotFather, se quiser.

## Três dúvidas que só esta prova responde

- **Token que não existe (passo 1).** O programa trata a resposta 404 como token recusado. Se o Telegram responder outra coisa, a pessoa veria “fora do ar” em vez de “token errado”.
- **Tamanho do texto de um botão (passo 11).** A documentação não diz o limite. Se o Telegram recusar, hoje a pergunta não chega. A saída prevista é mandar as opções numeradas no texto.
- **Nota encaminhada sem autor (passo 9).** A documentação não descreve o que chega. Se vier com alguma marca, o programa deve tratá-la como encaminhada.

## O que esta prova não cobre

Alguém de fora escrevendo ao bot: atender desconhecido, bloquear e apagar um contato. Isso está provado contra o Telegram falso. Com gente de verdade, só no servidor que cumprir o requisito do disco.

## Depois

Na mesma hora se faz a [prova de áudio da 84](../2026-12-27-84-canais/prova-de-audio.md), que acrescenta aos passos 7 a 9 a transcrição, o arquivo de áudio e o áudio de volta.

Cada diferença vira primeiro um teste que falha contra o Telegram falso corrigido, e só então uma correção na conexão. Depois vêm a linha na `main` (P9b), quando o disco do servidor que receber canais estiver conferido, e o relatório com o fechamento (P10).
