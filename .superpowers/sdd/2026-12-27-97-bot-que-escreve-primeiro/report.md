# 2026-12-27-97 — relatório

Canais C5: o bot passa a escrever primeiro, a usuários para avisar e a gente de fora a pedido, por automação ou pelo que ele próprio deve. O detalhe de cada passo, com o vermelho e as retiradas, está no [ledger](ledger.md). [Registro](../../../docs/changes/registro/2026-12-27-97.md) · [spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-bot-que-escreve-primeiro.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-bot-que-escreve-primeiro.md).

**Nada disto alcança uma pessoa real ainda:** o registro de canais só tem o canal simulado.

## Resultado

| Parte | O que ficou |
| --- | --- |
| “Parar” (P1, P3, P13, P14b) | vale para a empresa no serviço, fecha assuntos, cancela o marcado, é auditado; o operador só responde por 24 h a quem voltou a escrever; bloquear no Telegram vale como “parar” |
| Regra e limites (P4, P5) | três caminhos por ligação, pessoas de fora por dia, horário, insistência, texto igual, liberação depois de restaurar |
| Usuários (P6, F8) | aviso pelo canal preferido, também da resposta do contato |
| Ordem (P7, P8, P8b) | cartão com destino e texto, assunto isolado, retorno a quem pediu, fechamento |
| Próprio bot (P9) | só escreve a quem já tem relação, por demanda que ele deve; até 2 falas por mensagem, 24 h |
| Apresentação (P10) | quem escreve e como parar, na primeira mensagem e de novo depois de 30 dias |
| Recado (P11) | desconhecido deixa recado no canal pessoal; o dono lê, responde, ignora ou bloqueia; nota de voz vira texto |
| Automação (P12) | autorização na web; telefone provado por campo do evento ou por consulta a um app conectado |
| Serviços (P14, P15) | Telegram só a quem já escreveu; WhatsApp por QR Code acha quem tem o número |
| Telas | lista “Conversas que os bots começaram”, autorização no mandato, nome “informado por quem pediu”, cartão parado no quadro |

## Decisões

### Do usuário

Em 2026-12-28, [todas as recomendações](../../../docs/changes/decisions/2026-12-28-respostas-dos-canais.md) (U1 a U6). Em 2026-12-31, “Todas recomendações” ao preparo (D1 a D18): turno acordado vira início; o “cumpre o que prometeu” só com a linha única ligada (D2); cada turno do contato só com o seu assunto (D3); modelo sem a palavra de saída não vai a quem nunca recebeu como parar (D4); no canal pessoal, a apresentação é a do dono (D5); rotina com servidor MCP próprio não escreve a contato novo (D9); webhook, evento de app e app conectado como fontes (D10, D11); número com e sem o nono dígito (D14); encerrar cancela o marcado (D15); queda entre o sim e o envio avisa (D16); resposta pelo canal preferido (D17); “entregue” antes da prova real (D18).

### Do Chefe, por delegação de 31/12 e 01/01

Citação da delegação: “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”.

- **Apresentação e operador:** o operador escreve sem apresentação, com “PARAR” quando devido; modelo aprovado não é apresentação; só conta o que saiu.
- **Recado:** o aviso ao dono é só a contagem; `messenger` listada no turno do dono do canal pessoal; texto fixo em inglês ao desconhecido; o dono lê também por mensageiro vinculado, só em conversa direta, e depois de ler ignorar, bloquear e ajustar pedem o sim; a nota de voz só é baixada com a permissão de arquivos, o áudio é apagado, e a transcrição só vai a bot com essa permissão; responder é pelo nome.
- **Próprio bot:** o turno acordado é “o próprio bot” (J22), respeita o silêncio (J17 desfeita) e não sai em grupo; até 2 falas-resposta por mensagem de contato e por 24 h; o usuário recebe no canal preferido, sem escolha onde escreveu por último, senão na web.
- **Listas e telas:** a lista de inícios diz se saiu por texto livre ou modelo; “A pedido de <pessoa>” só a quem pode vê-la; botão “Começadas por bots” só para quem administra; o nome dito por quem pediu aparece no contato, e não no que o administrador cadastrou; motivo de não envio em palavras (“o assunto foi encerrado”).
- **Automação:** escreve só a telefone provado, mesmo a contato conhecido; o limite conta pessoas por dia; o país nunca é adivinhado; o campo do webhook e do evento de app é um caminho de chaves, e rodada manual não escreve.
- **App conectado como fonte:** a ferramenta é escolhida numa lista; só ferramenta de consulta (marca no catálogo do Composio ou nome de leitura sem verbo de escrita; na dúvida não é); chamar antes outra coisa no mesmo app deixa o run sem prova; com a lista fora do ar a janela salva só o que estreita, e o resto do mandato segue editável.
- **“Parar”:** o assunto de automação ou do próprio bot fecha sem aviso, só na auditoria; assunto com mensagem marcada não fecha por inatividade; a promessa do bot fica parada no quadro, com o motivo, e não é cancelada calada; com bot de recursos no grupo, sobe a ele uma vez, dizendo que ninguém escreva à pessoa, e nunca volta a ser do bot: o que vier concluído a encerra, e sem isso segue parada.
- **Assuntos:** citar uma mensagem leva o turno ao assunto dela; num turno preso a um assunto, o trecho de outro assunto, de assunto encerrado ou de origem desconhecida não entra, e o bot é avisado de que houve citação, também quando o citado não é linha da conversa (a mensagem que abriu o assunto); o que se cita de gente de fora é só o que ela vê. A resposta do bot é guardada no assunto do turno que a escreveu, e não no da última coisa que a pessoa disse; linha que não diz a que responde não é de assunto nenhum.
- **Consulta do WhatsApp por QR (J28):** consultar um número gasta um contato novo do dia; o crédito vale 24 h. **Espera a confirmação do usuário**, como J1 a J28 do preparo.

## Limites declarados

**Do que o bot sabe e não sabe**

- O bot não fica sabendo de mensagem que o contato editou ou apagou depois: o aviso é uma linha na conversa, que não vai ao motor.
- O motor que não roda um turno sem shell nem nada seu não atende o contato, que continua recusado.
- Passada a conversa a outro bot, a nota de abertura não é filtrada por assunto (não verificado).
- Resposta que saiu antes do conserto da citação não tem assunto guardado: citá-la dá só o aviso.
- A pessoa de fora é respondida só sobre o assunto; um segundo turno sem mensagem nova, para quem pediu para parar e voltou, fica na web.

**Do envio**

- O início do próprio bot não tem assunto: a insistência conta junto os inícios sem assunto do contato.
- Depois de reiniciar, o aviso de turno acordado que não tinha saído não é refeito (fica na web); nota de voz de turno acordado não sai.
- Se a última mensagem da pessoa veio pelo mensageiro, o turno acordado pode sair sem esperar o silêncio (P6).
- Envio de resultado incerto não conta como apresentação: ela pode se repetir. Duas mensagens na fila também.
- Queda depois de a mensagem entrar na fila e antes de o registro sair avisa “não consigo confirmar” para uma mensagem que sai.
- Contato cujo serviço esconde o telefone recebe a apresentação de novo.

**Da automação e da fonte**

- Sistema que entrega o número completo sem `+` não escreve; a declaração própria para isso fica fora desta frente.
- Evento chegado antes de a automação ser autorizada não prova nada.
- Gravar por outro app que alcança o mesmo dado (Drive sobre a planilha) não suja a fonte; gravar numa execução e ler na seguinte não é barrado; bot a quem o run delega grava sem ser visto; fonte de texto livre prova qualquer telefone que esteja lá.
- Ferramenta de leitura sem a marca do fornecedor e sem nome de leitura não pode ser fonte. Reiniciar o servidor esquece o que o run leu.
- Sem chave de projeto do Composio não há catálogo e a tela não salva fonte de app; app recém-conectado leva até 1 min para aparecer.
- A spec diz “naquele turno”; vale o run inteiro.

**Do “parar” e do recado**

- Pedido de parar gravado antes do nono dígito com 12 algarismos só é achado pelo identificador (não há dado de produção).
- Quem é conhecido por identificadores diferentes em dois canais pode ter de escrever “voltar” em cada um.
- Pela ferramenta de parar, uma falha ao gravar o que ficou por dever deixa a sessão aberta e, no fim do turno, não há nova tentativa. A demanda que ficou ativa é marcada na primeira vez em que o bot tentar escrever: o portão recusa com “asked” e a marca é feita aí, sem nada sair.
- Bot nenhum retoma, por ato próprio, demanda parada por esse pedido (nem outra execução segue com ela), nem depois de encerrada, cancelada ou passada a outro bot: ela guarda o motivo, e o cartão encerrado mostra só o fato. O bot pode encerrá-la com o resultado. Só uma pessoa da equipe, na tela, retoma, e daí valem as regras comuns. Trabalho novo para a mesma pessoa de fora (demanda nova) é possível e segue barrado no portão quanto a envio.
- No quadro, o motivo e o nome de quem pediu só aparecem com o cartão aberto.
- Responder a quem deixou recado é pelo nome: sem nome, ou dois iguais num serviço sem telefone, não se responde por ali. Onde o serviço troca o id todo dia, “ignorar” vale até ele dizer o estável.

## Provas

- Os três exemplos da spec, o “parar”, a queda do servidor no envio e a varredura em bruto: `server/messenger-starts.e2e.test.ts`, **só no canal simulado** (os serviços falsos de Telegram e de WhatsApp são provados em testes próprios, e não nos três exemplos).
- A varredura deixa de fora uma linha do log que não é desta mudança: o registro de turnos gravava o começo do que a pessoa digitava. É a correção 2026-12-31-04.
- Barreiras de permissão, isolamento e telefone provadas por retirada, passo a passo, no ledger.
- O que gente de fora escreve não vira skill nem memória: a revisão de skill recebe só o procedimento do turno, e nada do que foi dito; a memória tem duas barreiras independentes (`threadScoped` e `mayCapture`), e o teste só cai com as duas retiradas. Com controle (a mesma frase na conversa de quem pediu é capturada): `server/messenger-order.e2e.test.ts`.
- **Gate completo:** verde em `dfa51e91e5`: as 25 partes e a conferência final passaram (01/01/2027, 15h54 UTC). Depois dele entram só documentos (run 53159736012). Ele inclui typecheck e lint inteiros, suíte e roteiros de navegador.

## Não provado

- Nenhum serviço, canal, motor ou app real: Telegram, WhatsApp por QR Code, API oficial do WhatsApp e o catálogo do Composio.
- A 21ª resposta de um assunto, o contato fechado que volta a ser desconhecido e quem se vincula no meio não têm prova num servidor inteiro.
- O canal de conversa real não está no registro (`server/messengers/registry.ts`): entra depois de conferido o disco cifrado (U3 da 94).

## Roteiro da prova real (do usuário)

Antes: disco do servidor cifrado e conferido; o canal no registro; o bot de teste e o número descartável; no máximo cinco contatos, todos avisados.

**WhatsApp por QR Code e Telegram**

1. Numa conversa com o bot, mandar escrever a um contato; conferir o cartão, dar o sim e ver a apresentação e a linha “PARAR” no aparelho.
2. Responder pelo aparelho; ver o retorno na conversa e no canal preferido.
3. Escrever “parar”; mandar escrever de novo e ver a recusa; no quadro, ver o que ficou parado. Escrever “voltar” e mandar de novo.
4. No Telegram, bloquear o bot e conferir que vale como “parar”; tentar escrever a quem nunca escreveu e ver a recusa.
5. No QR Code, consultar um número que existe e um que não existe.

**API oficial do WhatsApp** (junto com a prova da 95)

6. A quem nunca escreveu, ver que só sai modelo aprovado com a palavra de saída.
7. Passadas 24 horas, ver a recusa do texto livre e o aviso na lista de inícios.

**Catálogo do Composio**

8. Conectar um app (por exemplo, uma planilha) com a chave própria; na janela de autorização, ver na lista só as ferramentas de consulta e conferir que nenhuma que grava aparece.
9. Rodar a automação e ver a mensagem sair ao telefone da consulta; pedir que ela escreva no mesmo app antes de consultar e ver a recusa “O bot alterou o aplicativo antes de consultar o número.”.

O que divergir corrige primeiro o serviço falso.
