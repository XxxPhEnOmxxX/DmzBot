# Ledger — 2026-12-27-98, WhatsApp pela API oficial

Mudança: 2026-12-27-98
Responsável: exec-98; `server/messengers/drivers/whatsapp-official*`, `server/messengers/testing/fake-whatsapp-official.ts` e, no núcleo de canais, só o que cada passo do plano nomeia
Base: 2026-12-29, branch `dev/2026-12-27-98-contrato`, sobre a `origin/main` com o #1099
Autorização: spec e plano aprovados pelo Chefe em 2026-12-28, por [delegação do usuário](../../../docs/changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md); goal de 2026-12-29. P1 a P14 só contra o serviço falso; nenhuma chamada à Meta
Progresso em 2027-01-01: tudo o que não depende da prova está na branch `mudanca/2026-12-27-98` (P1 a P7 e P9 a P12 já na `main`, #1152 e #1191). A automação do P8 (grupo D) está feita no servidor; a caixa na tela é da exec-97d
Evidência: ver a seção de cada passo e o [relatório](report.md)
Bloqueios: P15 espera o usuário presente
Próxima ação: a tela do grupo D (exec-97d) e o P15 com o usuário

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-27-canal-do-whatsapp-api-oficial.md) · [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-api-oficial.md) · [ADR 0035](../../../docs/architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md)

| Passo | Estado |
| --- | --- |
| P1 a P7 | na `main` |
| P8 | início por ordem feito; automação feita no servidor (grupo D); caixa na tela com a exec-97d |
| U3 | feita |
| P9 a P12 | na `main` |
| P13 | feito: rotas, textos e ponta a ponta contra o serviço falso |
| P14 | feito: telas de conectar, resultado, modelos e motivos |
| P15 | com o usuário presente; a linha no registro só entra com ele |
| P16 | feito: charter, registro, relatório e roteiro; falta o que a tela do grupo D trouxer |
| P17 | feito: servidor e tela |

## Decisões do Chefe em 2026-12-29

- **Bancos.** Um número por banco para a mudança inteira: `identity.db` 18 e `messengers.db` 11. Por isso P4, P5 e P6 saem numa entrega só, com uma migração por banco. O plano os separava por tamanho.
- **“84 fechada”, no P13,** lê-se “código da 84 na `main`”. A prova de áudio real, que espera o usuário, não prende P13 nem P14.
- **P1** só acrescenta campos opcionais, porque outras executoras escrevem nos mesmos arquivos.

## P1 — contrato

- Acréscimos A1 a A10 no contrato, no canal simulado e na bateria comum. Nada muda para quem usa: só o simulado declara o que é novo.
- Vermelho lido antes do código: 21 casos.
- Oito proteções retiradas uma a uma, e os testes pegaram as oito: código da verificação, assinatura, cabeçalho sem prova, endereço de outro canal, modelo pausado, janela fechada, conexão chamada sem prova declarada e opção longa demais.
- Ruling: `notDelivered` nasce opcional em `DriverContext`; o plano o escrevia obrigatório. Obrigatório quebraria a checagem de tipos dos testes que outras executoras têm em curso. **Custo se errado:** uma falha tardia passaria em silêncio. O P7, que lhe dá efeito, o torna obrigatório.
- Ruling: `unfit` recusa como `unsupported` um modelo onde a conexão não os usa e uma opção acima de `choiceChars`. O plano só falava da conversão; assim a conexão também se protege.
- Ruling: os três motivos novos de recusa entram em `LineNotOut` (`shared/work-lines.ts`), fora da lista de arquivos do passo, porque o tipo acompanha `RefusedSend`. Os textos são do P7.
- O perfil `templates` da bateria deixa de ter grupos, como a tabela da spec manda. Os casos de grupo continuam provados nos outros perfis.
- `renamed` ainda não tem efeito: a entrada o descarta, como a tudo que não é mensagem, até o P4.
- Sem passo no plano: quem preenche `openChoices` na saída. Fica com o P7, que já mexe em `outbox.ts` e nos textos.
- Vermelho que não é desta mudança: “hands over a file whole, and stops a larger one before its end”, na bateria do WhatsApp por QR Code, falha às vezes também na `main` sem este código, com o mesmo número de bytes. É da 95; avisado ao Chefe.

## P9 — camada de chamada, serviço falso e abrir

- A conexão confere as credenciais e a conta, registra o número com o PIN, aponta as mensagens para este canal e relê a situação a cada hora. **Ainda sem efeito:** fica fora de `registry.ts`, e um teste falha se entrar antes do P15.
- Vermelho lido antes do código: os dois arquivos de teste falharam porque os módulos não existiam. Por isso o vermelho não mostra cada caso; quem mostra é a retirada das proteções.
- Nenhuma chamada à Meta. O formato de cada pedido veio da documentação pública, relida em 2026-12-29 (F3, F7, F15 e F23).
- **Achado na F3:** inscrever o aplicativo na conta sem endereço apaga o endereço que a conta tiver. A conexão só inscreve quando a conta não tem nenhum; com endereço, o aplicativo já está inscrito.
- Ruling: “desligar tira só o endereço que pôs” vira `signOut`, chamado sem conexão aberta, e não algo do `close`. Fechar também acontece quando o servidor reinicia, e aí o endereço tem de ficar. **Decisão do Chefe:** o gancho entra no contrato pela 95 (exec-84a), com `secrets` e `call`, chamado antes de apagar os segredos, ao remover e ao desligar o canal, com o motivo. Quando estiver na `main`, este `signOut` passa a ser o do contrato, antes do P13. **Até o núcleo o chamar, ninguém tira o endereço.** **Custo se errado:** a Meta segue chamando um canal removido e recebe recusa.
- Ruling: o PIN é apagado **antes** da tentativa. Se a resposta se perde, a pessoa digita outro. Tentar de novo sozinho poderia bloquear o número por 72 horas (F15).
- Ruling: se o endereço do número sumir com o canal ligado, a releitura da hora o repõe. Sem isso o canal ficaria mudo, sem sinal nenhum. De outro sistema, vira `in-use`.
- Ruling: situação desconhecida do número conta como no ar. A lista da Meta tem valores que não dizem se ele funciona; os erros de envio o dirão.
- Ruling: a leitura de resposta e a separação entre “não saiu” e “em dúvida” saíram de `telegram-api.ts` para `drivers/network.ts`, sem mudar o que fazem, para não haver duas cópias.
- O prazo de 2 minutos para arquivo existe como opção da chamada; quem o usa é o P10 e o P11. Enviar e receber ainda respondem que não dá.
- **Forma do gancho, acertada com a exec-84a:** `signOut?(context: Pick<DriverContext, "channel" | "session" | "secrets" | "call" | "signal"> & { reason: "removed" | "disabled" }): Promise<boolean>`, com prazo de 10 segundos e a conexão já fechada. Desligar e depois remover chama duas vezes, e o que já saiu conta como `true`. Se o P1 ainda não estiver na `main`, a 95 deixa `call` de fora e esta mudança o acrescenta. **Para o P13:** o aviso de `false` fala em aparelho conectado no celular e precisa de outro texto aqui.

## P10 — receber

- A conexão separa o que é do número dela, põe cada conversa em ordem e entrega um por um ao núcleo. A chamada só termina quando tudo está gravado. Arquivo é baixado por id, com endereço pedido na hora.
- Vermelho lido antes do código: o arquivo novo de leitura falhou por falta do módulo; na conexão, 11 casos falharam pelos motivos certos.
- Treze proteções retiradas uma a uma, e os testes pegaram as treze.
- Ruling: o plano prendia o P10 ao P4 na `main`. Saiu antes, porque `renamed` já está no contrato (P1) e a conexão está fora do registro. Até o P4, a troca de identificador não tem efeito. **Custo se errado:** nenhum para quem usa, porque ninguém pode conectar.
- Ruling: mensagem apagada pela pessoa (`revoke`) vira `delete`, como no modo por QR Code. A tabela da spec a deixava em “o resto”, que responde “não consigo ler isso” a quem só quis apagar.
- Ruling: `renamed` sem o identificador anterior é descartado, com o tipo no log. Não há a quem renomear: a pessoa entra como alguém novo.
- Ruling: situação “lida” conta como entregue, porque o aviso de entrega pode faltar ou chegar depois.
- As situações de envio já são lidas (`settled`), mas só o P11 as usa.
- **A bateria comum não rodou nesta conexão.** O plano pede aqui a parte da entrada, mas ela é uma só e exige enviar. Roda inteira no P11.
- Ainda não provado com o serviço real: o endereço de download (N7) e o formato do identificador da pessoa. Um identificador fora de letras, algarismos, ponto, `_` e `-` é recusado, e a mensagem não entra.

## P11 — enviar

- A conexão manda texto, arquivos, botões e listas, no ritmo que a Meta aceita, e diz o que houve com cada mensagem, na resposta ou no aviso que chega depois. Só contra o serviço falso.
- Vermelho lido antes do código: o arquivo de teste do envio falhou porque o módulo não existia. A bateria comum e os casos da montagem foram escritos com o código já feito; o que os prova é a retirada das proteções.
- 21 trechos retirados ou trocados, um a um; os testes pegaram os 21. Um deles precisou ser refeito, porque a primeira troca mudava também o retorno.
- Ruling: saiu antes do P7, de que o plano o fazia depender. `openChoices` e `notDelivered` já estão no contrato desde o P1. Sem `openChoices`, o botão da lista sai com “…”. **Custo se errado:** uma lista sem rótulo, até o P7; a conexão não é oferecida a ninguém.
- Ruling: a bateria comum roda com a conexão declarada sem modelos, porque os três casos de modelo são do P12, que tira essa troca. Os seis casos de grupo são pulados, porque a conexão não participa de grupos.
- Ruling: a capacidade ganha `soundAlone`. O áudio da Meta não tem legenda; sem isso, a assinatura do bot se perderia junto com o som. A spec não a listava.
- Ruling: ritmo por pessoa de uma mensagem a cada 6 segundos, com até 45 seguidas por conta disso. A 46ª espera a vez e não gasta tentativa. A conta fica na memória: depois de reiniciar, o `131056` da Meta é que segura.
- Ruling: `131056` espera 6, 12, 24 segundos e assim por diante, até 5 minutos. Volta ao começo quando uma mensagem sai.
- Ruling: falha tardia sem código, ou com código que não é recusa, vira `held-back`. Não foi entregue, e nenhum outro motivo a descreve melhor. **Custo se errado:** o motivo mostrado é impreciso.
- Ruling: arquivo que não subiu é `later`, também quando a resposta se perde: ele só chega a alguém dentro de uma mensagem.
- Ruling: WebP estático vai como imagem, como a documentação lida em 2026-12-29 permite. **Não conferido:** o animado seria recusado, e aí a mensagem falha como `unsupported`.
- Ruling: arquivo de tipo que a Meta não lista, como GIF e SVG, vai como documento com o próprio tipo. **A conferir no P15:** se ela o recusar, sai `unsupported`.
- A seção da lista leva o mesmo rótulo do botão, porque a documentação a pede sempre.
- `formOf` e `pause` saíram dos arquivos do Telegram para `drivers/network.ts`, sem mudar o que fazem. Os testes do Telegram passam.
- O plano não previa `whatsapp-official-contract.test.ts`; a bateria comum ficou num arquivo só dela, como na conexão por QR Code.

## P12 — modelos

- A conexão lista os modelos da conta, com todas as páginas, e envia os que são só texto, com campos por nome ou por posição. Só contra o serviço falso.
- Vermelho lido antes do código: o arquivo de teste falhou porque o módulo não existia. A bateria comum perdeu a troca do P11 e roda com modelos.
- 13 trechos retirados ou trocados. Doze foram pegos de primeira. O que faltava era a recusa de um modelo aprovado com botões; ganhou teste, e a retirada passou a ser pega.
- Ruling: saiu antes do P5, pela mesma razão do P11: o contrato dos modelos existe desde o P1.
- Ruling: `find` não existe nesta conexão, em vez de devolver nulo como o plano dizia. O contrato pede que ela fique de fora onde o serviço não conta quem tem um telefone, e a bateria comum confere isso. **Para o P5 e o P8:** tratar “sem `find`” como “não achou”.
- Ruling: `text` traz o cabeçalho de texto, o corpo e o rodapé, separados por linha em branco, porque a pessoa que diz sim vê o texto como ele chega. Campo no cabeçalho deixa o modelo como não suportado.
- Ruling: modelo com parte que não se conhece é não suportado, também quando a Meta criar um tipo novo.
- Ruling: `unsupported` vale sobre o estado: um modelo com botões em análise não passa a servir quando for aprovado.
- Ruling: antes de recusar um modelo, a conexão relê a lista uma vez. Uma recusa da Meta por modelo também descarta a lista guardada. Se a lista não vier, a mensagem espera (`later`): nada saiu.
- O plano não previa `whatsapp-official-templates.ts`; o que lê um modelo ficou separado do que envia.
- A bateria comum e as mutações não provam o formato real da resposta da Meta; isso é do P15.

## P2 — porta de entrada

- O serviço de um canal chama `/hooks/mg_<canal>`, no receptor público que já existe. A prova é conferida sobre os bytes, e o 200 só sai depois de tudo gravado. Um canal que precisa de endereço público não abre sem ele, avisa aos 10 minutos e volta sozinho.
- Vermelho lido antes do código. Vinte e cinco trocas: duas mostraram uma proteção repetida, que saiu, e uma pediu um teste a mais; refeitas, todas são pegas.
- Processo morto de verdade com o corpo aqui, no meio da gravação e antes da resposta: nada se perde e nada chega duas vezes ao bot.
- Ruling: quem não prova recebe sempre os mesmos bytes, e a conexão é fechada, para o resto de um corpo recusado não ser esperado. Exceções, iguais para canal que existe ou não: 411 sem tamanho, 413 acima de 3 MB, 503 com 8 corpos chegando.
- Ruling: chave guardada vazia conta como nenhuma. Com chave vazia, qualquer um assinaria.
- Ruling: o endereço público é lido ao abrir a conexão, não vigiado depois. Ele vem da instalação e só muda com o servidor reiniciado. **Custo se errado:** um endereço que mudasse com o servidor no ar só seria notado na próxima abertura.
- Ruling: um endereço `mg_` deste canal é nosso também sob outro domínio, sem conferir o código, porque a Meta não o devolve e o id do canal é único. **Custo se errado:** uma cópia do servidor com os mesmos dados toma o número da original.
- Ruling: com o módulo de canais fechado por banco ilegível, a porta responde 404, e não 503. A Meta repete do mesmo jeito.
- Caddy: a máscara do log cobre `mg_`, conferido com o Caddy da VM. **Não conferido aqui:** o filtro (coraza) deixar passar 3 MB, porque o Caddy da VM não o tem. Pela configuração, a regra que bloqueia não lê o corpo e a que lê só registra. Fica para o P15.
- A prova dos três canais (`messengers.e2e`) passou a informar um endereço público, porque um deles o declara necessário.

## P3 — alcance de “parar”

- “Parar” passa a valer em todos os tipos de canal que declaram o mesmo serviço. As duas conexões do WhatsApp declaram o mesmo, então quem para numa não recebe pela outra, se o telefone aparece nas duas. Canal pessoal continua à parte.
- Ruling: “voltar” dito num modo libera ali e pelo telefone, mas não a marca feita no outro modo pelo identificador de lá. O plano dizia “voltar também”; a regra de segurança da 97 não deixa o telefone, que pode ser hoje de outra pessoa, desfazer o pedido de quem parou. **Custo se errado:** a pessoa precisa dizer “voltar” também onde parou.
- Marcas de “parar” já gravadas sob o tipo `whatsapp-qr` deixam de valer. Aceito porque essa conexão ainda não é oferecida e não há instalação em produção.

## P5 e P6 — as regras sem banco (adiantadas, decisão do Chefe em 2026-12-29)

- Feito: até quando se responde em texto livre (`reply-window.ts`), e, dos modelos, o texto com os campos, o que pode ser ligado e se o próprio texto diz como parar (`templates.ts`). Ninguém chama ainda. Falta o que depende das versões 18 e 11 dos bancos: o que se liga por canal, a fila retida e a pendência.
- Vermelho lido antes do código. Quatorze trechos retirados; dois só foram pegos depois de um caso a mais.
- Ruling: “diz como parar” pede o verbo (responda, envie, digite, escreva, reply, send, text, type) seguido da palavra que o servidor aceita como “parar”. Só ter a palavra no texto não conta. **Custo se errado:** um modelo com outra redação não serve ao primeiro contato; a tela mostra o texto pronto para copiar.
- Ruling: quem nunca escreveu tem a janela fechada.
- Ruling: valor de campo sem tabulação nem quebra de linha, e nenhum valor além dos campos do modelo. Os 200 caracteres contam como se leem.

## P4 — identidade renomeada e fila retida

- Feito: bancos `identity.db` 18 e `messengers.db` 11, `identity/messenger-people.ts`, `messengers/{rename,held}.ts`, a fila retida na saída, o aviso no recebimento e o término das trocas na partida. Vermelho lido antes do código; proteções retiradas uma a uma, todas pegas.
- Ruling: `messenger_renames` tem também `channel` e `sealed` (o novo identificador): sem eles a partida não termina a troca cortada. **Custo se errado:** duas colunas a mais.
- Ruling: depois do não, ou de um dia, a fila retida é só solta, e a saída a recusa por não haver vínculo. Uma recusa própria ali não mudava nada.
- Ruling: quem escreve pelo identificador novo com a pergunta por fazer a faz sair, e é atendido como desconhecido.
- Ruling: o processo cortado é provado por falha em cada etapa e reabertura dos bancos, em `rename.test.ts`, e não por um processo morto em `rename-crash.test.ts`: cada etapa é uma transação inteira. **Custo se errado:** um teste a mais.
- Ruling: a pergunta na web usa o texto de “confirme de novo”, que já existe.

## P5 — modelos do canal

- Feito: operação `set_channel_templates` (a lista inteira que fica ligada), `GET …/templates`, `messengers/templates.ts` (catálogo, o que vai à tela e o que um bot pode usar), auditoria e desfazer. Vermelho lido antes; proteções retiradas, todas pegas.
- Ruling: a operação leva a marca do texto e a categoria que a pessoa viu, e o servidor confere com a lista lida por último. Sem lista lida (servidor reiniciado, ou desfazer depois disso), recusa como desatualizado e a tela lê de novo. O que já estava ligado fica sem a lista.
- Ruling: “mudou o texto ou a categoria, desliga” é calculado na leitura, sem escrita: voltando ao que foi visto, volta a valer.
- Ruling: a lista não tem relógio de hora em hora: é lida ao abrir a tela e, com mais de uma hora, na hora em que algo vai sair. **Custo se errado:** uma leitura na frente de um envio.
- Ruling: quem só vê o canal recebe o número de ligados, sem consultar o serviço.

## P6 — janela e pendência

- Feito: na saída, fechada a janela (ou quando o serviço diz que fechou), a linha fica retida; sai a mensagem de pendência, uma por janela fechada; a chegada de algo da pessoa solta a fila antes da resposta nova; vencidas 24 h, falha como `window`.
- Ruling: a pendência é uma linha da fila com o motivo `reminder`: o portão pede a permissão de escrever àquele tipo de pessoa, respeita bloqueio e “parar”, e exige que a pessoa ainda use o bot. Não pede um modo de início da 97 (não é ordem nem automação) e não conta no limite do dia.
- Ruling: “horário” vale para quem é de fora (8h às 20h). Para usuário vinculado, sai na hora.
- Ruling: a insistência é a própria regra de uma por janela fechada.
- Ruling: a pendência ainda na fila é apagada quando a pessoa escreve.
- Os textos dos motivos na web ficam para o P14.

## P7 — falha depois do aceite

- A mensagem que o serviço aceitou e depois não entregou passa de enviada para falha, com o motivo, uma vez, e não é enviada de novo. Quem ouve o resultado é avisado. Conta com problema de pagamento gera um aviso próprio a quem administra o canal.
- Vermelho lido antes do código. Seis trechos retirados, um a um; os testes pegaram os seis.
- `notDelivered` é obrigatório no contrato, e `openChoices` vai com as escolhas, no idioma da conversa: as duas condições do Chefe.
- Ruling: a falha tardia só vale para linha de que ao menos uma parte foi aceita (`sent_ref`). Sem isso, a tentativa sem resposta segue o caminho dela e é repetida. **Custo se errado:** uma falha avisada antes da resposta do envio se perde, e a mensagem termina como dúvida.
- Ruling: o que falhou depois do aceite continua contando nos limites de início, pela hora em que saiu e não pela do aviso. A pessoa pode ter visto parte dele.
- Ruling: se uma parte falha enquanto outras ainda saem, a mensagem inteira vira falha e as que faltam não saem.
- O aviso de pagamento usa o mesmo título do aviso de conta limitada, com texto próprio.

## P7 — onde o motivo aparece

- **Lacuna da `main`, não só desta mudança:** em 2026-12-29 nenhuma tela mostra por que uma mensagem não saiu. O dado existe (`LineNotOut`, em `shared/work-lines.ts`), mas nada em `src/` o usa, para nenhum motivo.
- Além disso, `outOf` só devolve o resultado do que uma pessoa escreveu, não o da resposta do bot.
- Ruling: os textos de `template`, `held-back` e `payment` saem do P7 e vão para o P14, com a tela que os mostra, para não haver chave sem uso. O P14 ganhou o critério “a pessoa vê por que a mensagem não saiu, nos dois idiomas”, e cobre todos os motivos. **Decisão do Chefe em 2026-12-29.** O P17 não serve, porque só existe com o sim à U4. **Custo se errado:** até o P14, a falha tardia só se vê no dado e na auditoria dos inícios.
- O aviso de problema de pagamento da conta fica no P7, com texto nos dois idiomas.

## P8 — o bot escreve primeiro com modelo

- Feito: onde o serviço só aceita modelo de quem nunca escreveu, o início por ordem pede um modelo ligado; o cartão mostra o texto final e pede a declaração de que a pessoa concordou em receber; no sim o modelo é relido e o texto conferido; na saída, confere-se que segue ligado. Marketing e categoria desconhecida contam como texto igual pelo nome; utilidade não. Vermelho lido antes do código.
- **Automação fica de fora:** o início de automação a gente de fora é o P12 da 97, que não está na `main`. A declaração na autorização dela entra junto dele. O usuário já aceitou a automação (U2 da 97).
- Ruling: os modelos não vão na definição da ferramenta, que só ganha o campo `template` onde há canal com modelos (até 400 bytes a mais; sem canal assim, o catálogo é idêntico). Quais há é dito quando um falta. **Custo se errado:** uma chamada a mais do bot.
- Ruling: `ask` passou a ser assíncrona, porque ler os modelos consulta o serviço; a rota confere o turno de novo depois.
- Ruling: com texto livre a quem já escreveu e janela fechada, vale a pendência do P6; o modelo é opção, não obrigação.
- Emenda da E8 escrita na spec da 97.

## U3 — o que perdeu a janela espera 7 dias

- O que perdeu a janela falha como `window` aos 7 dias, e não mais às 24 horas, pela resposta do usuário de 2026-12-29. Vermelho lido antes do código.
- Ruling: ao ficar retida pela janela, a mensagem perde a marca de quando começou a esperar a vez. Sem isso, um aviso com horário, solto dias depois, falhava como `paced` na primeira espera. **Custo se errado:** quem já esperou quase um dia pela vez ganha mais um dia depois de a pessoa escrever.

## P13 — rotas

- `kinds` diz `available` e, sem endereço público, `why: "public-address"`; o cadastro recusa (`address`); `GET /api/messengers/:id/call-address` dá endereço e código só a quem administra o canal. Vermelho lido antes do código; a trava de permissão, retirada, derrubou o teste.
- O ponta a ponta ficou na seção seguinte.

## P13 — modelo no lugar do texto, textos e ponta a ponta

- **Defeito achado pelo ponta a ponta:** a fila mandava o modelo junto do texto, contra o contrato, e a conexão oficial o recusa: nenhum lembrete nem início por modelo sairia por ela. Sem efeito em uso, porque a conexão não está no registro. Vermelho lido (4 testes) antes da correção de uma linha em `outbox.ts`.
- Ponta a ponta contra o serviço falso, com motor falso: conectar; assinatura errada; reinício com arquivo e voz num turno só; morte depois de enviar (a resposta sai uma vez a mais, pela regra da fila); morte entre ler e gravar (nada perdido nem dobrado); início por modelo com dois campos; pergunta guardada pela janela e entregue com três botões; transferência entre bots; canal pessoal proibido; varredura em disco, log, auditoria e backup.
- `registry.test.ts` prova a linha pronta fora do registro (retirada a barreira, cai). A guarda do núcleo é a `core.guard.test.ts` existente.
- Os textos do tipo (`messengers.kind.whatsapp-official.*`) ficam no P14, com a tela. **Decisão do Chefe por delegação de 31/12.**
- Textos do endereço (recusa do cadastro e aviso ao remover o canal): **decisão do Chefe por delegação de 31/12** (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”), com o texto dele. O aviso ao remover um canal chamado de fora deixa de falar em celular (decisão 4, “Todas recomendações”, 31/12).
- Dublê: a morte entre ler e gravar entra pelo gancho de teste (`DMZ_TEST_DIE_ON_RECEIVE`), sem nada no produto.
- Anotados da revisão do P13 (31/12): o ponta a ponta remove o canal e confere no serviço falso que o endereço saiu (retirado o `signOut`, cai); um modelo sai uma vez só, qualquer que seja o tamanho do texto que ele representa (vermelho lido: saía 4 vezes). O terceiro anotado, o código de verificação na query do GET, que um proxy pode registrar, vira uma frase na documentação de instalação no P16.

## P17 — contato cadastrado pelo telefone (servidor, sem tela)

- Banco dos canais 15 (dado pelo Chefe): marca de provisório e telefone só por referência com chave, por canal. A conexão pode declarar `byPhone` (endereço de um telefone sem consultar o serviço), nunca ao lado de `find`.
- `add_contact`: só pela tela, só por quem administra o canal, um por chamada, com “sim”. O histórico do Studio guarda só a operação e o canal; a auditoria, quem e o canal. **Decisão do Chefe por delegação de 31/12:** pedir o “sim”; textos dele; telefone nunca em log, erro ou auditoria.
- Modo oficial: a um telefone vai `to`, nunca `recipient`; o primeiro aviso com identificador, ou a resposta, gera um `renamed` antes da mensagem, também com o nono dígito brasileiro trocado. O telefone à espera fica na sessão selada do canal, por 30 dias.
- Barreiras retiradas uma a uma e o teste caiu: quem administra (sem a checagem), bot (caminho aberto). Provisório sem vínculo: vermelho lido antes da linha.
- Início por telefone: a ordem acha, depois do “sim”, só quem escreveu ou foi cadastrado (`messenger-recipient.ts`), sem consultar o serviço nem contar pergunta no limite; `starts.ts` e `host/messenger-order.ts` não mudaram. Vermelho lido (5 testes).
- Linha do histórico do Studio para o cadastro (“Cadastrou um contato no canal {channel}.”): **decisão do Chefe por delegação de 31/12**, texto aprovado.

## P17 — conserto da revisão (31/12)
- Um bloqueio de administrador vale para o número: contato cadastrado pelo telefone conta como quem o serviço não nomeia, também depois de esquecido e recadastrado, e o bloqueio passa para o id que o serviço informar. Vermelho lido nos testes da ordem; retiradas as duas proteções, 4 testes caem.
- “Parar” e bloqueio casam o mesmo número com ou sem o 9 (Brasil) ou o 1 (México): a regra que a conexão já usava passou a `messengers/phone.ts` e vale nas marcas e no cadastro. O 9 só conta em celular (depois dele vem 6 a 9): fixo e celular de mesmos dígitos são dois números (achado da revisão, vermelho lido). Limite que fica: um número “9” seguido de 1 a 5 não casa com a forma sem o 9. Vermelho lido (4 casos). Marcas de telefone gravadas antes com os dígitos crus não casam mais; não há instalação em produção.
- Limite que fica: quem escreve sem telefone (nome de usuário) não se liga ao cadastro.

## P14 — telas (31/12, exec-98a)

- Lista “Modelos” no nó do canal: interruptor abre o texto na própria linha, com o cartão de confirmação do Studio logo abaixo (decisão do Chefe por delegação de 31/12). Rascunho; o código final espera o olhar do Chefe nas capturas.
- Quem só vê o canal passa a pedir `/api/messengers/kinds` para saber se há modelos a contar; o teste dos gatilhos passou a listar essa chamada.
- Ajustes às capturas (decisão do Chefe por delegação de 31/12): idioma pelo nome no idioma da tela; “Usado para: aviso de pendência” (o modelo que o produto envia para dizer que há mensagem esperando); a confirmação diz qual modelo muda e o que os bots passam ou deixam de poder, e se vale para quem ainda não escreveu.
- `/api/messengers/kinds`, para quem só vê o canal: o catálogo fixo dos tipos (o que cada um faz, nomes dos campos sem valores, se é simulado ou de risco) e se o tipo pode ser ligado neste servidor (`available`/`why`). Nada do canal além da contagem, que vem de `/templates`.
- Nome verificado (spec §9, passo “Resultado”): acréscimo neutro ao contrato, `DriverContext.accountName`. Fica só em memória, lido a cada abertura e a cada releitura do número: sem coluna nem versão de banco. Só quem administra o canal o recebe (`MessengerView.accountName`); nunca vai a log nem auditoria; o servidor o corta a uma linha de 100 caracteres. Ordem do Chefe: “só a quem administra, nunca em log nem auditoria”.
- Texto de modelo vindo do serviço é cortado no driver (anotado da exec-rev3): nome e idioma que passem de 512/32 caracteres ou não sejam uma linha não são listados (são a chave de envio, não dá para cortar); texto acima de 4096 é cortado e o modelo não pode ser ligado; categoria e estado em 64.
- Retiradas feitas pela exec-rev3 no P14 parte 1 (orquestracao/revisao-98-p14.md), cada uma derruba teste: ramo `!manages` dos modelos; `operates` na contagem de falhas; `accept` no servidor; `mayManage` na operação; `if (!manages) throw` da rota.

## Faltas de tela F2 e F5 (31/12, exec-98b)

- **F2, cadastrar contato:** protótipo visto e liberado pelo Chefe por delegação de 31/12 (decisão 98.5). Passo dentro da janela “Contatos”, só a quem administra e só em tipo que inicia por modelo (`can.starts === "template"`; o servidor recusa de todo modo). A lista não muda para quem só vê o canal. Um par de botões por vez; sucesso diz “Contato cadastrado.”; número já cadastrado mostra a linha do servidor sem “Aplicar”; número sem código do país marca o campo e devolve o foco.
- **F5, “Mandar de novo” (decisão do Chefe por delegação de 31/12):** aparece na mensagem que falhou pela janela, só a quem assumiu a linha e só onde há texto; põe o texto na caixa, sem enviar. Caixa com texto: o botão espera e diz por quê. Sem rota nova.
- **Falha tardia pela janela (decisão do Chefe por delegação de 31/12):** motivo próprio `window-late` e frase própria; antes a tela dizia que a mensagem tinha esperado 7 dias.

## P16 — documentos (31/12, exec-98a)

- Charter, tabela da 84 (grupos: nenhum), guia de instalação (`docs/self-hosting.md`), roteiro da prova e relatório. A parte da automação fica a completar com o grupo D.
- **Frase da 95 no aviso do QR Code (decisão do Chefe por delegação de 31/12, opção A):** não entra agora, para a tela não apontar para um tipo que não é oferecido; entra no commit que puser o tipo no registro. Um teste em `registry.test.ts` prende as duas coisas nos dois sentidos.
- **Falha imediata pela janela (decisão do Chefe por delegação de 31/12):** nada esperou, então a frase não fala em dias: `window-no-reminder` (sem modelo de aviso de pendência) e `window-closed` (há modelo e falta permissão de mandá-lo). `window` fica para o que esperou os 7 dias.

## Decisão 21: banco ilegível responde 503 (31/12, exec-98a)

- **Decisão do Chefe por delegação de 31/12**, desfazendo o ruling do P2 (“a porta responde 404… A Meta repete do mesmo jeito”, nunca conferido): a porta `/hooks/mg_…` responde 503 com `Retry-After` enquanto o módulo está fechado, como a spec §4 (“todo outro fim é 503”). Vale para todo endereço desse formato, porque sem o banco não se distingue canal; nada se revela. Vermelho lido antes do código.
- Tabela 7.2 do preparo: **decisões 9 a 20 e 22 a 30 confirmadas pelo Chefe por delegação em 31/12**; a 21 desfeita (acima).

## Grupo D: a automação no canal com modelos (P8, 31/12, exec-85a)

Decisão do Chefe por delegação de 31/12 ("Tome as decisões mais eficientes e que atendas os principios de projeto e do produto"), sobre as seis perguntas do preparo:

1. Frase e ajuda da declaração aprovadas em pt e en.
2. Trocar "a quem", "por que" ou a fonte desmarca a caixa (tela).
3. A declaração é exigida sempre que o canal é de modelos, mesmo a quem já escreveu ou é da casa.
4. Sem segunda barreira em `starts.ts`: a de `stands`, antes e depois de perguntar ao serviço.
5. A API aceita salvar sem a declaração e a recusa é no início; a tela não salva sem ela.
6. Motivo próprio no registro da recusa, `no-consent`.

Feito aqui: `writeOutside.agreed` (ampliar só na tela), `able.writeOutsideDeclares`, a recusa, `relation: "agreed"` no início e `writeOutsideAgreed` na auditoria do mandato. Sem coluna nova: o mandato é arquivo. A caixa na tela e as duas chaves dela são da exec-97d, por cima deste commit. Autorização antiga não tem a declaração: no canal de modelos passa a ser recusada.

Desvio do plano: `starts.ts`, `messenger-order.ts`, a ferramenta `write_first` e os goldens não mudaram (a ordem de uma pessoa já declarava, e o campo `template` já existia).

## Grupo D: a caixa na tela (P8, 01/01, exec-97d)

A caixa aparece depois de "Pessoas por dia", só onde o servidor diz `writeOutsideDeclares`; Confirmar fica parado sem ela; trocar a quem, por que, o tipo da fonte, o campo ou a ferramenta desmarca; onde não é pedida, a declaração gravada volta no PUT.

Decisões do Chefe (01/01, por delegação):

- Borda "fonte fora da lista + canal que pede declaração + mandato sem `agreed`": a tela não salva, porque marcar a declaração numa autorização sem fonte válida não serve para nada; mas diz por que ("Não dá para salvar: a fonte do número não está disponível."). A frase vale para todo caso em que a fonte indisponível trava o salvar; campo só por preencher não a mostra. Desligar "escrever primeiro" salva o resto.
- A regra de só estreitar vale para a parte "escrever primeiro", não para o mandato inteiro.
- Quando a declaração é a única coisa que falta, o rodapé diz "Para salvar, marque a declaração."; a fonte indisponível tem prioridade, uma frase por vez, ligada ao Confirmar por `aria-describedby`.

## Nome dito: quem disse (31/12, exec-85a)

Decisão do Chefe: o contato guarda quem deu o nome, `said: "order" | "admin"`, e a lista só mostra "Nome informado por quem pediu a mensagem" para `order`. Some a regra que olhava o `provisional` na rota: a marca saía quando o serviço informava o id sem nome, e o nome digitado pelo administrador passava a dizer que veio de quem pediu. Limite: contato guardado antes disto (`said: true`) não mostra a linha; não há instalação em produção.

Limite do grupo D: mensagem já aceita e agendada sai mesmo que a declaração ou a autorização seja retirada depois.
