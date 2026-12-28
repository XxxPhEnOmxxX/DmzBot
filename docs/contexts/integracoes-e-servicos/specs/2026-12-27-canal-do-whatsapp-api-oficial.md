# Spec — Canais C6: WhatsApp pela API oficial (2026-12-27-98)

**Aprovada pelo Chefe em 2026-12-28, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md), depois de duas correções. Pendentes do usuário: U1, U2, U3 e U4.** [Plano](../plans/2026-12-27-canal-do-whatsapp-api-oficial.md), aprovado junto.

Mudança [2026-12-27-98](../../../changes/registro/2026-12-27-98.md). ADRs: [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md) (canais e saída única), [0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) e [0022](../../../architecture/decisions/0022-conteudo-de-fora.md), sem mudança: nenhuma é contrariada, e por isso não há ADR nova. Base: as specs da [84](2026-12-27-nucleo-do-modulo-de-canais.md) (contrato), da [94](2026-12-27-canal-do-telegram.md), da [95](2026-12-27-canal-do-whatsapp-por-qr-code.md) e da [97](2026-12-27-bot-que-escreve-primeiro.md) (quem pode iniciar, registro e limites). Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I).

O código foi lido no commit `d8b4c0c271`. A documentação da Meta foi lida em 2026-12-28; as páginas estão em “Fontes”.

**Palavras.**

- *Janela* é o prazo de 24 horas, contado da última mensagem da pessoa, em que a Meta deixa responder com texto livre.
- *Modelo* é a mensagem pré-escrita que a Meta aprova e que pode sair fora da janela. Tem texto fixo e campos.
- *Pendência* é o modelo genérico que avisa a pessoa de que há algo esperando por ela (I9).
- *Identificador da empresa* é o que a Meta chama de BSUID: um código da pessoa que só vale para o portfólio de empresa dono do número.

## Perguntas

### Do usuário

O grilling não respondeu a estas, e nenhuma é escolha técnica.

| Nº | Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- | --- |
| U1 | Os seus bots cabem na regra de IA da Meta? Desde 15/01/2026, “provedores de IA” só podem oferecer assistente de uso geral pelo WhatsApp oficial onde a lei obriga a Meta a aceitar. O Brasil é um desses lugares, e lá a Meta cobra desses provedores cada resposta desde 11/03/2026. A avaliação é sua (Q30). | **Usar este modo nos bots da organização, cada um com uma função definida, e não ligar nele “o bot pessoal de quem escreve”**, que é o que mais parece assistente de uso geral. O produto avisa no momento de ligar, sem impedir. Se houver dúvida, perguntar à Meta antes de conectar um número de trabalho. | O código pode ser feito e provado contra um serviço falso. Nenhum número real é conectado. |
| U2 | A prova final usa um número real na Meta? É serviço real e precisa de conta de desenvolvedor, aplicativo e número seus. | **Sim, no fim, com você presente**, com o número de teste que a Meta oferece ou um número novo. Chaves e PIN digitados por você na web. Precisa de endereço HTTPS público, que a VM de desenvolvimento não deve ter para contato de fora: a prova é só com o seu próprio celular. | A conexão fica pronta e fora do registro de canais. |
| U3 | Uma resposta que perdeu a janela espera guardada até a pessoa escrever. Por quanto tempo, antes de ser apagada da fila? É exclusão de dados. | **7 dias.** Depois sai da fila e aparece como não entregue. O texto continua na conversa da web, para quem pode vê-la. | 24 horas, o prazo que a fila já tem hoje. |

**U4 — No modo oficial, o bot pode iniciar conversa com um telefone que nunca escreveu?** Só por modelo aprovado, com o contato marcado como provisório e sem poder ser vinculado a uma pessoa.

- **Por que é sua.** Muda uma regra da 97 (“não achou: nada sai”) e alcança gente de fora sem saber se alguém tem aquele telefone.
- **O que achei na Cloud API, em 2026-12-28.** Nenhuma consulta por telefone. A resposta ao envio traz só o telefone (F5), e o caderno de contatos só se consulta pelo identificador (F4). Que a consulta não exista em lugar nenhum fica **não conferido** (N2).
- **Recomendação: sim,** só com modelo aprovado, dentro dos limites e do registro da 97, e só a quem a organização já tem como **contato cadastrado por quem administra** o canal. Esse cadastro ainda não existe e entraria junto, um contato por vez, sem importar lista.
- **O que vale até a resposta.** `find` devolve nulo, e o modo oficial **não escreve primeiro a ninguém novo**. Continua podendo escrever, com modelo, a quem já escreveu ao canal. O que a U4 pede fica num passo próprio do plano (P17), que só existe com o sim.

**Não são perguntas novas:** a cifra do disco do servidor que recebe canal de verdade (U3 da 94) vale aqui também; a linha “responda PARAR” na primeira mensagem (U6 da 97) continua valendo, e a seção 6 diz como ela cabe num modelo.

**Para saber antes de conectar, sem nada a decidir agora.** A Meta cobra por mensagem entregue. Cada número tem 1.000 respostas livres grátis por mês. **Sem forma de pagamento cadastrada na Meta, ela deixa de entregar da 1.001ª em diante.** Modelos são cobrados à parte, por categoria e país. A tela de conexão diz isso; o DmzBot não limita nem soma gasto.

### Já respondidas pelo grilling

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Um número pode usar os dois modos? | Não. Um modo por número, escolhido ao conectar. | Q17 |
| O que este modo oferece na tela? | Início com modelo aprovado, botões oficiais e volume. O que ele não faz não aparece. | Q29 |
| Onde ele existe? | Só em instalação com endereço HTTPS público. | Q32 |
| Como se reconhece a pessoa? | Pelo identificador oculto; o telefone é auxiliar. Código de 6 dígitos ou vínculo à mão. | Q31 |
| E fora das 24 horas? | Um modelo genérico de pendência; o conteúdo vem depois que a pessoa responde. | I9 |
| Onde ficam os modelos aprovados? | No nó do canal. | grilling, ajustes; C6 |
| O que se responde por botão? | Sim, não e perguntas simples, uma por vez. | Q12, I8 |
| O que entra e sai? | Recebe texto, imagem, documento e áudio transcrito; envia texto, imagem, documento e voz. | Q13 |
| Quem configura, e onde? | Quem tem permissão, só na web. | N3, Q27 |
| Quem pode iniciar conversa, e com que limites? | As regras da 97. Só a E8 muda, e só para modelo de utilidade (O7). | Q20, 97 |

### De desenho, para o Chefe

| Nº | Pergunta | Recomendação |
| --- | --- | --- |
| O1 | Por onde a Meta chama o servidor? | Por uma porta nova no receptor público que já existe (`/hooks/mg_…`), com a assinatura conferida antes de qualquer outra coisa (seção 4). Outro processo ou outra porta de rede dobraria o que se protege. |
| O2 | A quem responde 200? | Só depois de a mensagem estar gravada. Qualquer outro fim é 503, e a Meta tenta de novo por até 7 dias. |
| O3 | Se o número já manda as mensagens a outro sistema, tomar o lugar dele? | Não. Recusar e explicar, como a T1 da 94. |
| O4 | Quem mantém os modelos? | A Meta é a dona: criam-se no WhatsApp Manager. O DmzBot lista os aprovados, e quem administra o canal escolhe quais os bots podem usar. Nenhum vem ligado. |
| O5 | O que fazer com uma resposta que perdeu a janela? | Guardar, mandar a pendência uma vez e entregar quando a pessoa escrever (seção 6). Sem modelo de pendência escolhido, falha na hora, com o motivo na web. |
| O6 | Quando a Meta diz que a pessoa trocou de número, o vínculo dela vai junto? | Não sozinho. Conversa, bloqueio e “parar” vão junto; o acesso à conta espera um sim dela na web, e **o que estava na fila para ela fica retido até lá**. Restringe, e custa um toque. |
| O7 | A trava de texto igual da 97 (E8: seis contatos novos com o mesmo texto param a ligação) vale para modelo? | **Decidido pelo Chefe em 2026-12-28.** Vale para modelo de marketing. **Só modelo de utilidade fica isento**, o que responde a um pedido da própria pessoa: confirmação, andamento. Sem isso, “seu pedido está pronto” pararia no sexto cliente. **Nesse caso o limite do dia e o ritmo são os únicos freios contra repetição**, e o limite vai até 1.000 por ligação. Emenda a E8 da 97 neste ponto. |
| O8 | Grupos criados pela API entram agora? | Não. Exigem conta comercial oficial, vão até 8 pessoas e só se entra por convite (F22). A conexão declara `none`, e a tela não mostra grupo. A tabela da 84 previa “só os criados por ela”. |
| O9 | “Parar” dito num modo vale no outro? | Sim: para quem recebe, é o mesmo WhatsApp (U3 da 97). Só se acha a pessoa pelo telefone, porque os identificadores dos dois modos são diferentes (limite na seção 7). |
| O10 | Modelos de categoria marketing podem ser ligados? | Sim, por quem administra, com a categoria à vista e **com a trava de texto igual inteira** (O7): o sexto contato novo com o mesmo modelo de marketing para a ligação. Serve ao aviso pontual, não à campanha. |

## Objetivo e experiência

**Problema.** O modo por QR Code contraria os termos do WhatsApp e pode custar o número (U2 da 95). Quem não pode perder o número, ou fala com muita gente, não tem caminho.

**Resultado.** Quem tem permissão conecta na web um número registrado na Meta. As pessoas conversam com os bots por ele, com botões de verdade, e os bots podem escrever primeiro com modelos aprovados.

**Três exemplos, de processos diferentes.**

- *Manutenção predial.* O bot da equipe avisa Lia, que escreveu ao canal no mês passado e concordou em receber: “Olá, Lia. A visita técnica do seu prédio foi marcada para 12/01, às 9h. Para não receber mais mensagens, responda PARAR.” É um modelo com dois campos. Lia responde “pode ser à tarde?”, a janela abre, e a conversa segue em texto livre.
- *Aprovação interna.* Um bot precisa do sim de Rui para fechar o relatório do mês. Rui falou com ele há três dias, então a janela fechou. Ele recebe “Há uma pendência esperando por você. Responda a esta mensagem para ver.” Responde “ok”, e a pergunta chega com três botões.
- *Inscrição em curso.* Uma pessoa nova escreve ao número da escola e manda a foto do documento e uma nota de voz. O servidor estava reiniciando. A Meta tenta de novo, e o bot atende tudo num turno só, na ordem, sem repetir nada.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta contra um serviço falso local, com motor falso.
2. A conexão passa na bateria comum (`server/messengers/testing/contract.ts`), sem exceção para ela.
3. Fora de `server/messengers/drivers/`, `testing/` e do registro, nenhum arquivo do núcleo cita o WhatsApp ou a Meta.
4. Chamada sem assinatura válida não grava nada, não abre turno e recebe a mesma resposta para canal que existe e que não existe.
5. Servidor morto em qualquer ponto entre a chegada e a gravação: nenhuma mensagem perdida, nenhuma dobrada.
6. Fora da janela, nenhum texto livre chega à Meta.
7. Token, chave do aplicativo, PIN e **código de verificação** não aparecem em log, erro, auditoria, endereço, tela, backup em claro nem argumento de processo. A exceção é o código, que a tela mostra só a quem administra o canal, para colar na Meta.

## Escopo

| Entra | Fica fora |
| --- | --- |
| conexão `whatsapp-official`, conversa direta | grupos (O8), enquete, chamadas de voz, catálogo, pagamento, formulários |
| receber por chamada HTTPS assinada | criar, editar ou contestar modelo pelo DmzBot |
| texto, imagem, documento, áudio e voz | modelo com botão, imagem no topo, carrossel ou de autenticação |
| botões e listas oficiais | número que também está no aplicativo WhatsApp Business (“coexistência”) |
| modelos: listar, escolher e usar | cadastro de várias empresas por um parceiro da Meta |
| pendência fora da janela | relatório de custo; limite de gasto não é proposto |
| resultado que chega depois do envio | indicador de “entregue” e “lida” na tela |

**Travas.** Nada liga antes de: 84 fechada; P7 da 97 na `main`, para os inícios; T19 e T20 da [87](../../../changes/registro/2026-12-27-87.md), para a tela; disco conferido (U3 da 94); U1 e U2. A U4 só trava o P17. Nenhum pacote novo: a API é HTTPS com JSON, e o servidor já tem o cliente seguro.

## O que a API oferece

| Assunto | Fato | Fonte |
| --- | --- | --- |
| Entrada | chamada POST com `X-Hub-Signature-256`, HMAC-SHA256 do corpo com a chave do aplicativo. Verificação por GET, que ecoa `hub.challenge` se `hub.verify_token` confere | F1 |
| Lote e tamanho | até 1.000 novidades por chamada e 3 MB | F1, F2 |
| Repetição | sem 200, tenta de novo por até 7 dias, com frequência menor. Pode repetir mesmo depois do 200. Não há como buscar o que se perdeu | F1, F2 |
| Endereço | um por aplicativo; dá para trocar por número, até 200 caracteres. A troca vale para `messages`, e não para avisos de modelo e de conta | F3 |
| Quem é | o identificador da empresa vem em toda mensagem. O telefone pode faltar se a pessoa adotou nome de usuário. Vale por portfólio e **muda quando a pessoa troca de número**, com aviso que traz o anterior, quando há | F4 |
| Enviar | `recipient` com o identificador ou `to` com o telefone; com os dois, vale `to` | F5 |
| Resposta ao envio | só diz que aceitou. Entrega e falha chegam depois, por aviso, com o dado opaco que mandamos | F5, F6 |
| Ordem | não é garantida entre mensagens seguidas. A Meta recomenda esperar `delivered` antes da próxima | F5 |
| Janela | 24 horas da última mensagem ou ligação da pessoa. Fora dela, só modelo; o erro é `131047` | F5, F7 |
| Consentimento | a empresa precisa ter o telefone e a concordância da pessoa, dizendo o nome da empresa. O meio é livre | F8 |
| Botões | até 3, rótulo de 20 caracteres, texto de 1.024. Lista: até 10 linhas, título de 24, descrição de 72, texto de 4.096 | F9 |
| Mídia | **para enviar:** imagem JPEG, PNG e WebP estático até 5 MB; áudio 16 MB; documento 100 MB, com lista de tipos garantidos. **Para receber:** até 100 MB de qualquer tipo; acima disso vem o erro `131052`. Legenda de 1.024. O id recebido vale 7 dias, e o endereço do arquivo, 5 minutos. Voz é Ogg/Opus com `voice: true` | F10 |
| Marcas de origem | `voice` diz se o áudio foi gravado no aplicativo; `context.forwarded` e `frequently_forwarded` dizem se foi encaminhada | F10, F11 |
| Ritmo | 80 mensagens por segundo por número; por pessoa, 1 a cada 6 segundos, com rajada de até 45 | F12 |
| Alcance por dia | 250 pessoas fora da janela em conta nova; sobe para 2.000, 10.000, 100.000 e sem limite. É do portfólio, não do número | F13 |
| Qualidade | modelo mal recebido é pausado por 3 h, depois 6 h, e na terceira vez é desligado. Violação repetida restringe a conta por prazos crescentes | F14 |
| Registro do número | só pela API, com PIN de 6 dígitos; 10 tentativas em 72 horas | F15 |
| Token | de usuário do sistema, com prazo escolhido ao gerar | F16 |
| Preço | por mensagem entregue; 1.000 respostas livres grátis por número por mês desde 01/10/2026 | F17 |
| Regra de IA | ver U1. Outras empresas não mudam de preço nem de janela | F18 |

### Não conferido

Nenhum passo de código depende destes pontos sem dizer o que faz se forem falsos. Todos são conferidos no P15, com o usuário.

| Nº | Ponto | O que o código faz, e o que muda se for falso |
| --- | --- | --- |
| N1 | formato de `wa.me/<número>?text=`: a página de ajuda abriu sem o texto | o link é conveniência. Falso: a conexão devolve `link` nulo, e a pessoa digita o código |
| N2 | não há consulta que diga o identificador, ou a existência, de um telefone. Não achei nenhuma: a resposta ao envio traz só o telefone (F5), e o caderno de contatos só se consulta pelo identificador (F4) | `find` devolve nulo, e nada sai a telefone novo. Se houver consulta, `find` passa a usá-la, e a U4 perde o motivo |
| N3 | se uma reação abre a janela | o código supõe que **não** abre. Falso: só se perde uma chance de texto livre |
| N4 | tamanho máximo do dado opaco | vão 40 caracteres. Recusado: os envios saem sem ele, e resposta perdida vira `unknown` |
| N5 | CSV e Markdown como documento: não estão entre os tipos garantidos | vão como texto simples. Recusado: a pessoa recebe o aviso de arquivo não enviado, que já existe |
| N6 | quanto a Meta espera pela resposta. Uma página de outro recurso cita cerca de 20 segundos | respondemos em até 15. Se for menos, ela repete, e nada dobra |
| N7 | endereço de onde se baixa arquivo: os exemplos usam `lookaside.fbsbx.com` (F10), sem promessa de que seja o único | outro endereço é recusado e a pessoa é avisada. O token nunca vai a destino fora da lista |

A tabela de preços do Brasil é arquivo à parte e não foi conferida. A cláusula de IA foi lida na página de preços que a resume, porque o texto original não abriu por aqui; a U1 pede a leitura dele.

**Conferido em 2026-12-28, com a fonte:** códigos de erro (F7) e `131062` (F5); grupos de até 8, por convite (F22); “digitando” por até 25 s (F19); arquivo guardado por 30 dias (F10); prefixo de números do Brasil e do México, que a API pode mudar (F5, F23); aviso de envio com o identificador da pessoa, também quando se mandou ao telefone, menos no aviso de falha (F6); sem forma de pagamento, nada entregue depois da cota grátis (F17); modelo aprovado que se edita (F20); `v27.0` (F24).

### Fontes

Todas em `https://developers.facebook.com/documentation/business-messaging/whatsapp/`: F1 `webhooks/create-webhook-endpoint` · F2 `webhooks/overview` · F3 `webhooks/override` · F4 `business-scoped-user-ids` · F5 `messages/send-messages` · F6 `webhooks/reference/messages/status` · F7 `support/error-codes` · F8 `getting-opt-in` · F9 `messages/interactive-reply-buttons-messages` e `messages/interactive-list-messages` · F10 `business-phone-numbers/media`, `messages/image-messages`, `messages/audio-messages`, `webhooks/reference/messages/audio` · F11 `webhooks/reference/messages/text` · F12 `about-the-platform` e `throughput` · F13 `messaging-limits` · F14 `templates/template-pausing` e `policy-enforcement` · F15 `business-phone-numbers/registration` · F16 `access-tokens` · F17 `pricing` · F18 `pricing/ai-providers` · F19 `typing-indicators` · F20 `templates/template-management` · F21 `templates/template-categorization` · F22 `groups` · F23 `business-phone-numbers/phone-numbers`. Fora dessa base: F24 `https://developers.facebook.com/docs/graph-api/changelog/versions/`. Todas lidas em 2026-12-28.

## Design

### 1. Peças

| Peça | O que faz |
| --- | --- |
| `server/messengers/calls.ts` (núcleo) | a porta `/hooks/mg_<canal>`: tamanho, prova, entrega à conexão aberta e resposta |
| `server/messengers/reply-window.ts` (núcleo) | se a conversa está na janela, e desde quando não está |
| `server/messengers/templates.ts` (núcleo) | quais modelos o canal usa, o texto final com os campos e se serve ao primeiro contato |
| `drivers/whatsapp-official.ts` | a conexão: declaração, abrir, estados |
| `drivers/whatsapp-official-api.ts` | a camada de chamada: um destino, prazos, erro próprio sem token |
| `drivers/whatsapp-official-news.ts` | do que chega para o contrato |
| `drivers/whatsapp-official-send.ts` | do contrato para a API, e de cada erro para um resultado |
| `testing/fake-whatsapp-official.ts` | o serviço falso, com assinatura, repetição, janela e modelos |

### 2. Capacidade por capacidade

| Declaração | Valor | Observação |
| --- | --- | --- |
| `starts` | `template` | |
| `replyWindowMs` | 24 horas | |
| `groups`, `groupReads` | `none`, `all` | O8. O segundo não tem efeito |
| `choices` | 10, com até 72 caracteres cada | até 3 rótulos curtos e diferentes viram botões; o resto, lista (seção 8) |
| `text` | 4.096, `messenger` | mesma marcação do modo por QR Code |
| `media.in` | imagem, documento, áudio e voz até 100 MB | teto da Meta para receber, maior que o de enviar; o limite do núcleo continua valendo |
| `media.out` | imagem 5 MB, documento 100 MB, áudio e voz 16 MB | |
| `signals` | lida e digitando | vão juntos, e “digitando” dura até 25 s (F19) |
| `extras` | reações | edição chega como tipo não aceito |
| `needsPublicAddress` | sim | passa a ter efeito (seção 9) |
| `sameIdOnRetry` | não | |
| `opensBy` | `text-link` | `wa.me` com o texto pronto. Formato não conferido (N1) |
| `service` (novo) | `whatsapp` | o modo por QR Code passa a declarar o mesmo (O9) |

O perfil `templates` da bateria é ajustado a esta tabela.

### 3. Acréscimos ao contrato

Todos neutros: nenhum cita o serviço, e o canal simulado cumpre cada um.

| Nº | Acréscimo | Por quê |
| --- | --- | --- |
| A1 | `MessengerDriver.calls?`: `mayRead(request)` diz, só pelos cabeçalhos, se vale ler o corpo; `proves(request, keys)` devolve `echo` com um texto, `proven` ou nada. São funções puras | só a conexão conhece a assinatura do serviço dela, e a prova tem de vir antes de haver conexão aberta |
| A2 | `MessengerConnection.called?(body)`: resolve quando tudo o que veio está gravado | liga a resposta 200 à gravação (O2) |
| A3 | `DriverContext.call?`: `{ url, token, ours(url) }` | a conexão registra o próprio endereço na Meta e reconhece os nossos |
| A4 | `DriverContext.notDelivered(id, why)`, pelo `Outgoing.id` | falha que chega depois do aceite |
| A5 | `Incoming` ganha `{ is: "renamed"; to: Sender }` | a mesma pessoa passa a ter outro identificador (seção 5) |
| A6 | `MessengerConnection.templates?()` e `Outgoing.template?` | listar e usar modelos (seção 6) |
| A7 | `RefusedSend` ganha `template`, `held-back` e `payment` | dizer a verdade a quem olha: modelo pausado, a Meta decidiu não entregar, falta pagamento |
| A8 | `limited` ganha `why?: "payment"` | o aviso ao administrador diz o que resolver |
| A9 | `MessengerAbilities` ganha `service?`, `choiceChars?` | alcance de “parar” (O9) e pergunta que não cabe em botão |
| A10 | `Outgoing.openChoices?` | o rótulo do botão que abre a lista, no idioma da pessoa: a conexão não conhece idioma |
| A11, **só com o sim à U4** | `MessengerConnection.byPhone?(phone)`: o endereço de um telefone, `{ id, conversation }`, **sem dizer se alguém o tem**. O contato que nasce dele é provisório até o primeiro `renamed` | a API não oferece a consulta que `find` promete (seção 7) |

### 4. A porta de entrada

**Endereço:** `<endereço público>/hooks/mg_<id do canal>`. O id não é segredo; quem protege é a assinatura. O prefixo novo entra na máscara do log do Caddy, porque a verificação da Meta traz o código no endereço.

Na ordem:

1. Só GET e POST. POST sem assinatura bem formada, sem tamanho declarado ou com mais de 3 MB declarados é recusado **sem ler o corpo**.
2. O corpo é lido em bytes. Assinatura bem formada e falsa só se descobre depois de ler tudo, então o que ainda não foi provado tem teto próprio: **no máximo 8 corpos desta porta ao mesmo tempo**, dentro das 64 vagas do receptor, e 24 MB de memória ao todo. Cada um tem 10 segundos mais o tempo do tamanho (128 KB por segundo). Cheio: 503 com `Retry-After`, sem ler. Assim um ataque aqui não para os webhooks e canais de evento, e o que a Meta não conseguir entregar ela repete. Os números são nossos.
3. A conexão confere a assinatura sobre os bytes, em tempo constante. Canal que não existe passa pelos mesmos passos, contra uma chave sorteada na partida. Falhou: 401, igual nos dois casos, e nada é gravado.
4. **GET de verificação** ecoa o desafio se o código confere, mesmo com o canal ainda conectando, porque a Meta chama no meio da conexão. O código é derivado da chave do módulo e do canal: não é guardado, e muda se a chave mudar. **É segredo:** quem o tem não escreve ao canal, porque isso pede a assinatura, mas pode apontar outro aplicativo para cá.
   - O eco só sai com `hub.mode=subscribe` e desafio de 1 a 128 letras, algarismos, `-` ou `_`, em texto puro com `nosniff`. O exemplo da Meta tem 10 algarismos (F1).
   - **Código errado, desafio fora do formato e canal que não existe recebem o mesmo 401 do POST**, com os mesmos bytes. A resposta não revela se o canal existe. A comparação é em tempo constante.
5. **POST** vai à conexão aberta. Gravou tudo: 200. **Todo outro fim é 503:** sem conexão aberta, falha ao gravar ou mais de 15 segundos. No último caso a gravação continua.

**Repetição.** A chamada pode voltar, da Meta ou de quem a capturou:

| O que se repete | O que impede efeito dobrado |
| --- | --- |
| mensagem, reação, escolha | a trava por id da 84, por 30 dias |
| `renamed` | o identificador antigo já não existe aqui: não acha ninguém e não faz nada |
| falha de envio | só muda linha que está como enviada, uma vez |
| `delivered` | só solta uma espera que está na memória |
| qualquer item com mais de 8 dias, pela hora dele | descartado: a Meta só tenta por 7 |
| item com hora no futuro | vale a hora da chegada, para não esticar a janela |

**Isto não é API externa aos bots.** A porta só aceita o que a Meta assina, para um canal que alguém conectou, e entrega ao mesmo caminho único de entrada.

### 5. Receber

Cada chamada traz um lote. A conexão separa só o que é do número dela (`phone_number_id`), põe em ordem de hora dentro de cada conversa e entrega um por um ao núcleo. Um item malformado vira `unsupported`, ou só o tipo no log, e não segura os outros.

| Chega | Vira |
| --- | --- |
| texto | `message` |
| imagem, documento, áudio | `media`. Áudio só é `voice` com `voice: true` e sem marca de encaminhada |
| vídeo | documento, como nas outras conexões |
| resposta a botão ou lista | `choice`, com a escolha como foi enviada, e `replyTo` |
| reação | `reaction` |
| figurinha, local, contato, pedido, edição e o resto | `unsupported`; a pessoa é avisada de que aquilo não é lido |
| aviso de troca de número ou de identificador | `renamed` |
| situação de envio | falha vai a `notDelivered`; `delivered` libera a próxima mensagem; o resto é descartado |
| mensagem de grupo e outros campos | descartados, com 200 |

**Quem é.** O id é o identificador da empresa. Mensagem sem ele não identifica ninguém: vira só um tipo no log, sem conteúdo. O telefone, quando vem, é dado auxiliar. O espaço de identidade é a conta de mensagens (`accountId`), menor do que o portfólio: na dúvida, separa.

**Renomear (`renamed`).** O contato, a conversa e as marcas de bloqueio e de “parar” passam ao novo identificador. Se ele já existe como outro contato, junta: fica a conversa do novo, valem os bloqueios dos dois, e o bot dono só passa se o novo não tiver um.

**Se a identidade é de uma pessoa vinculada, o vínculo não passa.** Ela é perguntada na web e confirma (O6). Até o sim:

- nem o identificador antigo nem o novo falam por ela. Quem escrever pelo novo é atendido como desconhecido, se a ligação aceitar;
- **o que estava na fila para ela fica retido**, e nada novo dirigido a ela sai por este canal;
- com o sim, o vínculo passa e a fila anda. Com o não, ou em 24 horas, o prazo que essa pergunta já tem, a fila retida falha e o conteúdo é apagado dela. O texto segue na web.

**São dois bancos, e não há transação comum.** A ordem é a que falha fechada:

1. no `identity.db`, registra a troca. Daí em diante nenhum dos dois identificadores fala pela pessoa;
2. no `messengers.db`, numa transação, move ou junta e retém a fila dela;
3. pergunta à pessoa. Só então a chamada da Meta recebe 200.

Cada etapa, repetida, não muda nada. Morte no meio: sem o 200, a Meta repete a chamada; e a partida do servidor também termina as trocas registradas. Entre a 1 e a 2 nada sai, porque a saída confere a pessoa na hora do envio.

**Atraso.** O que ficou esperando chega marcado como recebido fora do ar. A janela conta da hora em que a pessoa escreveu, não da hora em que chegou.

### 6. A janela, os modelos e a pendência

**Quem decide é o núcleo**, na saída única, na hora de cada mensagem. Aberta: texto livre. Fechada, ou faltando menos de 5 minutos: só modelo. Se mesmo assim a Meta responder que a janela fechou, vale como fechada.

**Escolher modelos.** No nó do canal, quem o administra vê os modelos aprovados, com texto, idioma e categoria, e liga os que os bots podem usar. Um deles pode ser marcado como pendência. A lista vem da Meta quando a tela abre e a cada hora; ligar vale para nome, idioma, **texto e categoria vistos**. Modelo aprovado pode ser editado até 10 vezes em 30 dias, e a Meta pode passar um de utilidade para marketing (F20, F21). Mudou texto ou categoria: o modelo desliga até alguém olhar de novo.

| Não pode ser ligado | Motivo na tela |
| --- | --- |
| em análise, recusado, pausado, desligado | o estado que a Meta dá |
| com botão, mídia no topo, carrossel | ainda não suportado |
| de autenticação | não vai a quem só tem identificador (erro `131062`, F5). Código de acesso também não pode ir em modelo de utilidade (F21): fica fora desta entrega |

**Iniciar.** Vale a 97 inteira: caminhos, sim da pessoa, horário, insistência, limite do dia. Muda o conteúdo: fora da janela, o bot escolhe um modelo ligado e preenche os campos. O sim mostra o texto final, exatamente como chega. Cada campo tem uma linha só, até 200 caracteres (número nosso). O texto final é o que fica registrado na conversa.

**Texto igual (O7).** Modelo de **utilidade** não conta para a E8 da 97. Modelo de **marketing** conta, e pelo nome, sejam quais forem os campos: o sexto contato novo em 24 horas para a ligação. Categoria desconhecida conta como marketing.

**Primeira mensagem a alguém.** A linha “responda PARAR” e a apresentação não cabem num modelo, que é fixo. Por isso só serve ao primeiro contato o modelo cujo próprio texto traz a palavra de saída, em português ou inglês. A tela diz isso ao lado de cada um e mostra um texto pronto para copiar ao WhatsApp Manager.

**Contato novo neste canal só existe com a U4.** Até lá, as regras de texto igual e de primeira mensagem ficam prontas no núcleo, provadas no canal simulado, e não têm quando agir aqui.

**Consentimento.** Iniciar conversa por este canal exige que quem manda declare que a pessoa **concordou em receber mensagens da empresa**. “Me deu o contato” não basta à regra da Meta. Na automação, a declaração fica na autorização dada na web. É declaração: o código não confere se é verdade, e ela fica na auditoria.

**Pendência (I9).** Quando algo precisa sair e a janela fechou, e não é início com modelo:

1. o conteúdo fica selado na fila, marcado como retido, sem gastar tentativa;
2. sai o modelo de pendência, uma vez por conversa a cada janela fechada. Não leva nada do conteúdo, nem nome de assunto;
3. a pessoa escreve qualquer coisa. O que esperava sai na frente, na ordem, e depois o bot trata o que ela escreveu;
4. não escreveu no prazo (U3): sai da fila e aparece na web como não entregue.

Vale para a pessoa vinculada e para o contato que esperava resposta. A pendência é um início: respeita “parar”, horário e insistência, e exige na ligação a permissão de escrever àquele tipo de pessoa. Sem a permissão ou sem modelo escolhido, a resposta falha na hora, com o motivo.

### 7. Iniciar com quem só se conhece pelo telefone

**Até a resposta à U4, não inicia.** A Cloud API não conta quem tem um telefone (N2). `find` devolve nulo sem perguntar nada, e vale a 97 como está: não achou, nada sai, e quem pediu fica sabendo. Quem já escreveu ao canal é escolhido pela conversa que tem com ele, e recebe modelo.

**Com o sim (P17):**

1. Quem administra o canal cadastra o contato na web, com nome e telefone, um por vez. Sem importação e sem bot: é configuração (N3).
2. O início só vai a contato cadastrado ou que já escreveu. Telefone dito na conversa e fora do cadastro continua sem sair.
3. O servidor procura primeiro quem já tem aquele telefone no canal. Achou: usa esse contato, com o dono, os limites e os bloqueios dele. Não achou: o contato é **provisório**, marcado no banco, e não pode ser vinculado a uma pessoa. “Parar” é conferido pelo telefone.
4. O modelo vai ao telefone (A11) e conta nos limites e no registro da 97. Se ninguém o tem, a falha chega depois do aceite.
5. O primeiro aviso de envio, ou a resposta da pessoa, traz o identificador (F6). A conexão manda `renamed`, e a marca some.
6. O telefone é comparado pelo número que a Meta devolve na resposta ao envio, porque ela pode mudar o prefixo de números do Brasil e do México (F5, F23).

Só então o passo 2 da seção 3 da 97 é emendado, para esta conexão.

**Limite de “parar” entre os dois modos (O9).** A marca é achada pelo telefone. Quem esconde o telefone por nome de usuário e pediu para parar no modo por QR Code não é reconhecido no oficial. Pede de novo, e vale ali.

### 8. Enviar

**Botões.** Até 3 opções, com rótulos diferentes de até 20 caracteres e texto de até 1.024: botões. Até 10 opções de até 72: lista, com o rótulo inteiro na descrição quando o título não o comporta. Acima disso, o núcleo numera em texto, como hoje. A volta traz o texto da opção, e o núcleo só aceita se for uma das que a pergunta aberta tem.

**Ordem.** A próxima mensagem da mesma conversa espera o `delivered` da anterior por até 5 segundos (número nosso) e então sai de qualquer jeito.

**Ritmo.** Até 80 por segundo por número. Por pessoa, a conexão conta a rajada e espera antes de bater no limite; isso é espera de vez, não falha.

**Sem resposta da Meta.** Cada envio leva o `Outgoing.id` como dado opaco. Se a resposta se perde, a conexão espera até 20 segundos por um aviso com aquele id. Chegou: foi enviada. Não chegou: `unknown`, e o núcleo decide como já decide hoje.

**Arquivo.** Sobe para a Meta e vai por id, nunca por endereço nosso. Imagem de outro tipo vai como documento. Os CSV e Markdown que o servidor cria vão como texto simples, com o nome original, até a prova real dizer se são aceitos.

| Resposta da Meta | Resultado |
| --- | --- |
| `4`, `80007`, `130429`, `131056`, `131016`, `131057`, `133004`, `2` | `later`; em `131056`, com espera crescente |
| `131047` | `window`: vai para a pendência |
| `131026`, `130403` | `gone` |
| `131050` | `blocked-by-them` |
| `131049`, `130472`, `131048`, `131064` | `held-back`; os dois últimos também marcam o canal como limitado |
| `132000`, `132001`, `132005`, `132007`, `132012`, `132015`, `132016`, `132018` | `template`, e a lista de modelos é relida |
| `131042` | `payment`, e o canal fica limitado por pagamento |
| `100`, `131008`, `131009`, `131051`, `131053` | `unsupported` |
| `0`, `3`, `10`, `190`, `200` a `299`, `131005` | canal recusado, `credentials` |
| `368`, `131031` | canal limitado; se vier ao abrir, `banned` |
| `131045`, `133010` | canal recusado, `signed-out`: o número precisa de registro |
| `1`, `131000`, código desconhecido, queda ou resposta ilegível | `unknown` |

O código decide; o texto do erro nunca é lido nem gravado. **O sentido de cada código foi conferido em F7 em 2026-12-28; o resultado ao lado é escolha nossa.** Código que não está na tabela, ou que a Meta mude, cai em `unknown`: não se insiste.

**Falha depois do aceite.** `notDelivered` muda a linha da fila de enviada para falha, com o motivo, e avisa quem já ouve o resultado: a web, o registro de inícios e quem pediu. Não é repetida: o conteúdo já foi apagado da fila. Com `131047` vale igual, e a web oferece mandar de novo.

### 9. Conectar

| Campo | Secreto | Para quê |
| --- | --- | --- |
| identificador do número (`phoneNumberId`) | não | qual número |
| identificador da conta (`accountId`) | não | modelos, e o espaço de identidade |
| token de acesso | sim | chamar a API |
| chave do aplicativo | sim | conferir a assinatura |
| PIN de 6 dígitos, opcional | sim | registrar o número, se ainda não estiver. Usado uma vez e apagado |

Passos na tela, no modal da 87:

1. **Antes:** o que é preciso ter na Meta, o que ela cobra, a regra de IA (U1) e o aviso de usar um número só para o DmzBot.
2. **Endereço:** a tela mostra o endereço e o código de verificação, para colar no painel do aplicativo e marcar o campo `messages`.
3. **Credenciais:** digitadas na web; nunca voltam à tela.
4. **Resultado:** nome verificado, número e estado.

Ao abrir, a conexão: confere o token e se o número é daquela conta; registra o número com o PIN, se preciso e só quando alguém acabou de pedir; inscreve o aplicativo na conta; vê para onde as mensagens daquele número vão. **Sem endereço próprio, ou com um nosso:** aponta o número para o endereço deste canal. **Com endereço de outro sistema, no número, na conta ou no aplicativo, ou de outro canal nosso no próprio número:** recusa com `in-use` e muda nada (O3). Desligar o canal retira só o endereço que ele mesmo pôs.

**De onde vem o endereço público.** É o mesmo dos webhooks: a variável `DMZ_WEBHOOK_PUBLIC_URL`, posta na instalação e lida por `webhookIngressStatus()`. O servidor não o adivinha nem testa de fora. Serve se o receptor está no ar, começa por `https://` e não é endereço local.

**Quem usa `needsPublicAddress`.** Hoje, ninguém: o campo existe e nada o lê. Passam a ler:

- a lista de tipos (`kinds`), que mostra o tipo indisponível, com o motivo;
- o cadastro, que o recusa no servidor (Q32);
- o supervisor, que não abre a conexão se o endereço deixou de existir, avisa o administrador e volta sozinho quando ele volta.

Se o endereço mudar, a conexão reconhece o antigo como nosso pelo caminho `/hooks/mg_<este canal>` com o código certo e aponta o número para o novo.

### 10. Cair e voltar

A conexão não tem linha aberta: “no ar” é ter as credenciais aceitas. A cada hora, e depois de erro de conta, relê a situação do número; é daí que sai o fim de um limite. Rede fora do ar derruba para `down`, com a espera crescente do supervisor; enquanto isso a porta responde 503, e a Meta guarda. Fora do ar por mais de 7 dias, o que chegou se perde, e o administrador já foi avisado aos 10 minutos.

## Interfaces e textos

- `GET /api/messengers/kinds` ganha `available` e o motivo.
- `GET /api/messengers/:id/call-address`: endereço e código, só para quem administra o canal.
- `GET /api/messengers/:id/templates`: modelos, estado e se servem ao primeiro contato. Só para quem administra; quem só vê o canal vê quantos há.
- Operação do Studio `set_channel_templates`: quais ficam ligados e qual é a pendência. Só pela web, com prévia e auditoria. O bot não chega a ela.
- A ferramenta `write_first`, da 97, ganha modelo e campos. O bot recebe os modelos ligados naquele canal, sem telefone nem credencial.
- Textos em português e inglês, em `messengers.kind.whatsapp-official.<parte>`. A frase da spec 95 que recomenda a API oficial passa a valer.

O nó mostra só o que o modo faz (Q29): não há grupo, menção nem enquete. O Studio não mostra modelos, estado nem motivo a quem não vê o canal hoje.

## Segurança e operação

- **Assinatura primeiro.** Nada da chamada é interpretado, contado por canal ou gravado antes da prova.
- **Quem tem a chave do aplicativo forja mensagens de qualquer pessoa.** Ela fica selada, e trocar é digitar outra. O texto da tela diz para não reaproveitar o aplicativo de outro sistema.
- **Chamada verdadeira repetida por terceiro.** Não tem efeito, pela tabela “Repetição” da seção 4.
- **Repetição de texto pelo canal.** Em modelo de utilidade, o limite do dia, que vai até 1.000 por ligação, e o ritmo são os únicos freios (O7).
- **Rede.** Destinos fixos: `graph.facebook.com` e, para baixar, `lookaside.fbsbx.com`. HTTPS, sem seguir redirecionamento; o token só vai a esses dois.
- **Conteúdo de fora.** Encaminhada e arquivo marcam a conversa. O nome do perfil é dito pela pessoa e nunca a identifica.
- **Log.** Tipo de erro, código e id do canal.
- **Dados com a Meta.** O que passa pelo canal passa por ela; a pessoa é avisada ao vincular, como nas outras. A Meta guarda arquivo enviado por 30 dias (F10).

## Verificação

| Prova | O que mostra |
| --- | --- |
| bateria comum contra o serviço falso | cumpre o contrato |
| assinatura errada, ausente, de outro canal, sobre corpo alterado; canal inexistente | mesma resposta, nada gravado |
| morte do servidor em cada ponto entre ler o corpo e responder | nada perdido, nada dobrado |
| lote de 1.000 com um item malformado; corpo de 3 MB e um byte a mais | os outros entram; recusa sem gravar |
| relógio nos limites da janela, mensagem atrasada dois dias, erro `131047` inesperado | nunca sai texto livre fora dela |
| pendência: uma só, conteúdo depois do “ok”, prazo vencido, “parar” no meio | seção 6 |
| modelo com texto trocado, pausado, sem palavra de saída | não sai |
| início para telefone que nunca escreveu | `find` nulo, nada sai, e quem pediu fica sabendo |
| troca de número; junção de dois contatos | uma conversa, bloqueios mantidos, vínculo só com sim |
| “parar” num modo e início no outro, com e sem telefone | O9 e o limite dito |
| cada linha da tabela de erros, na resposta e no aviso posterior | resultado escrito |
| número apontado a outro sistema | `in-use`, nada mudado |
| repetição de `renamed`, falha e `delivered`; item de 8 dias; hora no futuro | tabela “Repetição” |
| 9 corpos com assinatura bem formada e falsa ao mesmo tempo | o nono recebe 503 sem ser lido; os webhooks seguem |
| verificação com código errado, desafio malformado e canal inexistente | mesmos bytes |
| pessoa vinculada troca de número com resposta na fila; morte entre os dois bancos | nada sai antes do sim |
| sexto contato novo com o mesmo modelo, de utilidade e de marketing | o primeiro sai, o segundo para a ligação |
| varredura de token, chave, PIN, código de verificação, telefone e texto em arquivos, bancos em bruto, log, auditoria e backup | ausentes |
| os três exemplos, no servidor de teste | ponta a ponta |

**Prova real (U2), com o usuário presente:** verificação do endereço, texto, foto, documento, CSV, voz nos dois sentidos, nota encaminhada, botões e lista, reação seguida de resposta depois de 24 horas, modelo com campos, pendência, token trocado e servidor parado por uma hora. Entram também N1 a N7 (“Não conferido”). O que divergir corrige primeiro o serviço falso.

**Migração:** só tabelas novas nos dois bancos, sem converter dado: não há instalação em produção. **Desfazer:** tirar a conexão do registro; o cadastro fica, sem conectar. **Documentos:** charter de Integrações, tabela da 84, E8 da 97 e o guia de instalação (endereço público).

## Escolhas técnicas

| Escolha | Motivo |
| --- | --- |
| sem biblioteca | são cerca de dez chamadas HTTPS; evita dependência nova com o token na mão |
| porta no receptor de webhooks | já é o único ponto público, com prazo, vagas e filtro |
| código de verificação derivado | nada a guardar, e igual depois de reiniciar |
| endereço por canal, posto pela própria conexão | dois números no mesmo aplicativo não se misturam, e a pessoa cola um endereço só |
| ler modelos em vez de receber avisos deles | esses avisos vão só ao endereço do aplicativo, que pode ser o de outro canal |
| espaço de identidade pela conta | a API não confirma o portfólio nas chamadas que usamos; separar a mais é seguro |
| `renamed` como regra de junção | provada uma vez, serve à troca de número e, com a U4, ao telefone que ganha identificador |
| versão da API fixa no código (`v27.0`, a mais nova listada em F24) | mudança da Meta não muda o servidor sozinha; trocar é um PR com a bateria |
| esperar `delivered` por 5 s | respostas longas chegam na ordem, com atraso máximo conhecido |

## Riscos

| Risco | Tratamento |
| --- | --- |
| **regra de IA da Meta:** a Meta pode entender que um bot é assistente de uso geral, cobrar de outro jeito ou suspender a conta | avaliação do usuário (U1); aviso ao ligar “o bot pessoal de quem escreve”; o canal pode ser trocado por outro sem perder bots |
| resposta perdida no servidor parado | a Meta guarda por 7 dias; aviso aos 10 minutos |
| sem forma de pagamento, respostas param depois da 1.000ª | aviso na conexão, estado limitado por pagamento e motivo em cada mensagem |
| modelo de pendência reprovado ou reclassificado como marketing | sem pendência, a resposta falha com motivo; texto sugerido é neutro |
| a Meta muda a API | versão fixa; código desconhecido vira `unknown`, sem insistir |
| pessoa sem telefone visível escapa do “parar” do outro modo | limite dito; vale por modo |
| chave do aplicativo vazada | seção de segurança; trocar na Meta e na web |
| modelo de utilidade usado para repetir o mesmo texto a muita gente | limite do dia e ritmo; quem administra escolhe os modelos; a Meta reclassifica e pune o abuso (F21) |
| porta ocupada por corpos falsos atrasa a Meta | teto de 8, prazo curto; ela repete por 7 dias |
| texto da pendência não convence a responder | texto é de quem administra, e a web mostra o que espera |
