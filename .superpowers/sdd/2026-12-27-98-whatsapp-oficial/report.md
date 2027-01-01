# 2026-12-27-98 — relatório

WhatsApp pela API oficial da Meta. O detalhe de cada passo, com o que ficou vermelho antes e o que foi provado retirando, está no [ledger](ledger.md). Estado em 2027-01-01: **em andamento**. Tudo foi provado contra um serviço falso; nenhuma chamada foi feita à Meta, e a conexão **não é oferecida a ninguém** até a [prova real](prova-real.md) (P15), com o usuário.

## O que foi entregue

| Passo | O que ficou |
| --- | --- |
| P1 a P7 | contrato das conexões; porta `/hooks/mg_<canal>`; “parar” nos dois modos do WhatsApp; troca de identificador; modelos por canal; janela de 24 horas e pendência; falha depois do aceite |
| P8 | início por modelo: por ordem de uma pessoa, com a declaração no cartão do sim; por automação, só com a declaração na autorização (grupo D), marcada numa caixa da própria autorização |
| U3 | o que perdeu a janela espera 7 dias |
| P9 a P12 | a conexão: abrir, receber, enviar, listar e usar modelos |
| P13 | rotas, textos e ponta a ponta |
| P14 | telas: passos da conexão, endereço e código, resultado (nome verificado e número), lista “Modelos”, motivo de cada mensagem que não saiu, “Mandar de novo” |
| P17 | cadastrar contato pelo telefone, no servidor e na tela |

## O que falta

- **P15, do usuário:** a prova com número real e a linha em `registry.ts`. Os pontos N1 a N7 da spec só se respondem ali.
- **Frase no aviso do QR Code** (spec da 95), guardada para o commit que puser o tipo no registro: chave `messengers.kind.whatsapp-qr.risk`, ao fim do texto, pt “Para uma conexão autorizada, use a API oficial.” e en “For an authorized connection, use the official API.”. Decisão do Chefe por delegação de 31/12.

## Critérios da spec, um a um

“Automático” é teste com motor falso e serviço falso local. “Navegador” é captura tirada por agente e olhada pelo Chefe, não teste repetível nem uso pelo usuário. “Prova real” é o P15, **não rodado**.

| Critério | Automático | Navegador | Só a prova real |
| --- | --- | --- | --- |
| 1. os três exemplos de ponta a ponta | `server/messenger-whatsapp-official.e2e.test.ts`: modelo com dois campos e conversa livre depois da resposta; pergunta guardada pela janela e entregue com três botões; o que chegou durante o reinício num turno só | não se aplica | os mesmos fluxos com a Meta |
| 2. bateria comum sem exceção | `drivers/whatsapp-official-contract.test.ts` (os casos de grupo são pulados: a conexão declara que não tem grupo) | não se aplica | — |
| 3. núcleo não cita WhatsApp nem Meta | `messengers/core.guard.test.ts` | não se aplica | — |
| 4. chamada sem assinatura não grava nem abre turno, e a resposta não revela o canal | `messengers/calls.test.ts`; `drivers/whatsapp-official.test.ts`; ponta a ponta, “takes nothing that is not signed” | não se aplica | a assinatura que a Meta de fato manda, e a verificação do endereço |
| 5. morte do servidor: nada perdido nem dobrado | `messengers/calls-crash.test.ts`; ponta a ponta, morte entre ler e gravar. **Exceção aceita:** morrendo entre enviar e saber, a resposta sai uma vez a mais | não se aplica | quanto a Meta espera e repete (N6) |
| 6. fora da janela, nenhum texto livre chega à Meta | `messengers/outbox-window.test.ts`, `reply-window.test.ts`; ponta a ponta, resposta guardada pela janela | não se aplica | o erro 131047 real, e se reação abre a janela (N3) |
| 7. segredos fora de log, disco, auditoria e backup | ponta a ponta: token, chave, PIN, código e telefone não ficam em claro no disco; token, chave, código e telefone não aparecem em log, auditoria nem backup. **O PIN não é procurado no log, e argumento de processo não tem teste** | o código de verificação aparece só a quem administra (capturas) | o que um proxy na frente registra do código na query do GET |

Outras provas da spec:

| O quê | Automático | Navegador | Só a prova real |
| --- | --- | --- | --- |
| modelos: listar, ligar, recusar o que mudou, está pausado ou não serve | `messengers/templates.test.ts`, `operations.test.ts`, `drivers/whatsapp-official-templates.test.ts`, `src/components/studio/channels/ChannelTemplates.dom.test.ts` | capturas do P14 (lista, ligar) | formato real da lista de modelos |
| início por modelo, por ordem e por automação; sem declaração, nada sai | `server/messenger-template.e2e.test.ts` (canal simulado), `host/messenger-automation-start.test.ts`, `host/mandate.test.ts`; a caixa: `src/components/mandate/MandateDialog.test.ts`, `WriteOutside.test.ts` | capturas da exec-97d (desmarcada, marcada, fonte indisponível, falha; dois temas, larga e estreita), de uma prévia isolada da janela, e não do produto com servidor | — |
| conectar: passos, endereço, código, nome verificado e número | `src/components/studio/channels/ConnectSteps.dom.test.ts`, `routes/messengers.test.ts`, `messengers/supervisor.test.ts` | capturas do P14 (conexão, resultado), duas larguras e dois temas | o que a Meta devolve de verdade; número de outro sistema |
| número sem consulta, cadastro pelo telefone, bloqueio e “parar” pelo número | `messengers/operations.test.ts`, `who.test.ts`, `blocks.test.ts`, `rename.test.ts`, `host/messenger-recipient.test.ts` | capturas do cadastro de contato | a Meta não ter consulta por telefone (N2); prefixos do Brasil e do México |
| tabela de erros, repetição, troca de identificador | `drivers/whatsapp-official-send.test.ts`, `whatsapp-official-news.test.ts`, `messengers/rename.test.ts` | não se aplica | os códigos reais, o formato do identificador, arquivo e voz (N4, N5, N7), o link `wa.me` (N1) |
| porta do Caddy cobre `mg_` | `scripts/testing/deploy-caddyfile.test.ts` | não se aplica | o filtro na frente deixar passar 3 MB |

Rodado em 2027-01-01, sobre o código de `dd011f6c5a`: os arquivos acima de `server/`, `src/` e `scripts/` (lote de unitários e e2e da entrega e o de `server/messengers/drivers/`). A caixa na tela entrou depois, pela exec-97d (527dc8f7d9), com os testes dela e a revisão da exec-rev2; não os repeti aqui. **Não rodados:** a suíte inteira, typecheck e lint inteiros, Actions, gate, teclado e leitor de tela das telas novas, a prova real.

## Decisões

### Do usuário

- **29/12**, “Prossiga com as recomendações das decisões pendentes”: U1 (modo para bots da organização, com aviso ao ligar o bot pessoal), U2 (número real no fim, só com o celular dele), U3 (7 dias), U4 (pode escrever a telefone que nunca escreveu, por modelo e a contato cadastrado).
- **31/12**, “Todas recomendações”, sobre as decisões em aberto do preparo: começar antes da 97 no que não dependia dela; lista “Modelos” revista sobre a tela atual; textos vistos antes de gravar; texto próprio quando o endereço não pôde ser retirado; protótipo da tela de contato antes do código; consentimento numa caixa na autorização da automação; aceita a resposta em dobro se o servidor morrer entre enviar e saber; a branch antiga `…-98-p7-em-espera` sai na limpeza final.

### Do Chefe, pela delegação de 31/12

Citação: “Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”. O usuário pode rever ou desfazer.

- Textos do endereço (recusa do cadastro e aviso ao remover o canal) e dos passos da conexão.
- Cadastrar contato: pede confirmação, só quem administra o canal e só pela tela; auditoria e histórico sem nome nem telefone.
- Lista “Modelos”: ligar um modelo usa o cartão do Studio, uma confirmação só; ajustes às capturas.
- “Mandar de novo” põe o texto na caixa de resposta, sem enviar, só a quem assumiu a linha.
- Falha por prazo fechado: três motivos e três frases (depois do aceite; na hora, sem modelo de pendência; na hora, sem permissão de mandá-lo). A frase dos 7 dias fica só para o que esperou.
- Nome verificado: campo novo no contrato, só em memória, só a quem administra o canal, nunca em log nem auditoria.
- Resultado da conexão: “Nome verificado” e “Número”, só neste tipo e só quando o valor existe.
- Frase da 95 guardada para o P15 (acima).

### Por delegação anterior, revistas em 31/12

As decisões 9 a 30 do preparo não tinham resposta do usuário. O Chefe as decidiu pela delegação de 31/12, e o usuário pode rever ou desfazer.

| Nº | O que ficou | Situação |
| --- | --- | --- |
| 9 | spec e plano aprovados (O1 a O10) | confirmada pelo Chefe por delegação em 31/12 |
| 10 | número que já manda mensagens a outro sistema é recusado, não tomado | confirmada pelo Chefe por delegação em 31/12 |
| 11 | nenhum modelo nasce ligado; propaganda pode ser ligada, com a categoria à vista | confirmada pelo Chefe por delegação em 31/12 |
| 12 | fora do prazo, a resposta espera e sai um lembrete; sem modelo de lembrete, falha na hora | confirmada pelo Chefe por delegação em 31/12 |
| 13 | troca de número mantém conversa e bloqueios; o acesso à conta espera um sim na web | confirmada pelo Chefe por delegação em 31/12 |
| 14 | modelo de utilidade fora da trava de mesmo texto | confirmada pelo Chefe por delegação em 31/12 |
| 15 | este modo sem grupo nenhum | confirmada pelo Chefe por delegação em 31/12 |
| 16 | “parar” vale nos dois modos; “voltar” num não libera o outro | confirmada pelo Chefe por delegação em 31/12 |
| 17 | o lembrete não conta no limite do dia; 8h às 20h para quem é de fora; exige a permissão de escrever | confirmada pelo Chefe por delegação em 31/12 |
| 18 | aceita e não entregue conta nos limites; uma parte que falha derruba a mensagem | confirmada pelo Chefe por delegação em 31/12 |
| 19 | os textos do motivo ficaram para as telas (já cumprido) | confirmada pelo Chefe por delegação em 31/12 |
| 20 | a automação entra depois, sem descarte (grupo D) | confirmada pelo Chefe por delegação em 31/12 |
| 21 | banco ilegível respondia 404 | **desfeita** pelo Chefe por delegação em 31/12: responde 503, **aplicada** |
| 22 | o endereço público é relido só ao abrir o canal | confirmada pelo Chefe por delegação em 31/12 |
| 23 | endereço deste canal é nosso também sob outro domínio | confirmada pelo Chefe por delegação em 31/12 |
| 24 | o PIN é apagado antes da tentativa; endereço que some na Meta é reposto | confirmada pelo Chefe por delegação em 31/12 |
| 25 | mensagem apagada pela pessoa é tratada como apagada | confirmada pelo Chefe por delegação em 31/12 |
| 26 | identificador trocado sem o anterior, ou com caracteres fora do esperado, é descartado | confirmada pelo Chefe por delegação em 31/12 |
| 27 | assinatura separada do áudio; CSV e Markdown como texto; modelo com botão, mídia ou autenticação não serve; sem busca por telefone | confirmada pelo Chefe por delegação em 31/12 |
| 28 | os modelos são relidos ao abrir a tela e, com mais de uma hora, ao enviar, sem relógio | confirmada pelo Chefe por delegação em 31/12 |
| 29 | o que ficou retido pelo prazo recomeça a contar a espera da vez | confirmada pelo Chefe por delegação em 31/12 |
| 30 | a frase de 29/12 liberou o código das telas pelo protótipo (as telas depois foram revistas por capturas) | confirmada pelo Chefe por delegação em 31/12 |

## O que o usuário deve saber

- **Aviso repetido a muita gente (decisão 14).** Em geral o DmzBot impede o bot de mandar o mesmo texto a muitos contatos novos. Um modelo que a Meta classifica como “utilidade” (confirmação de pedido, andamento de entrega) **não passa por essa trava**: se passasse, o sexto “seu pedido está pronto” pararia. O que segura o envio é o limite do dia do canal, que pode chegar a 1.000 pessoas novas, e o ritmo de envio. O risco: um modelo de utilidade mal usado chega a muita gente antes de alguém notar, e a Meta pode restringir o número. Quem escolhe quais modelos ficam ligados é quem administra o canal.
- **Cópia do servidor (decisão 23).** O DmzBot reconhece o próprio canal mesmo que o endereço mude de domínio, para permitir a troca. Em consequência, **uma cópia do servidor com os mesmos dados, ligada em outro endereço, toma o número do original**, e as mensagens passam a chegar à cópia. Ao copiar o servidor para teste, não se liga o canal na cópia.

## Limites

- Onde a caixa é pedida, quem só quer baixar o limite de uma autorização sem declaração também tem de marcá-la, ou desligar “escrever primeiro”.
- Trocar o país dos números sem código não desmarca a caixa (desmarcam: a quem, por que, tipo de fonte, campo e ferramenta).
- Mensagem já aceita e agendada sai mesmo que a declaração ou a autorização seja retirada depois: a conferência é no início.
- Autorização gravada antes desta entrega não tem a declaração e passa a ser recusada no canal de modelos.
- O nome digitado por quem administra nunca aparece como “informado por quem pediu a mensagem”. Contato guardado antes disso (marca antiga, `said: true`) não mostra a linha; não há instalação em produção.
- Fonte por evento compara os algarismos do número como vieram: com e sem o nono dígito é recusado (fecha, não abre).
- Quem escreve sem telefone (nome de usuário) não se liga ao contato cadastrado.
- Um número “9” seguido de 1 a 5 não casa com a forma sem o 9.
- O número aparece sem formatação (não há formatador de telefone no produto).
- Os nomes dos campos de um modelo não são cortados no servidor.
- `/api/messengers/kinds` diz a qualquer sessão se o servidor tem endereço público.
- Teclado e leitor de tela das telas novas não têm teste próprio; há capturas em tela larga e estreita.
- O filtro na frente do servidor deixar passar 3 MB não foi conferido (P15).
