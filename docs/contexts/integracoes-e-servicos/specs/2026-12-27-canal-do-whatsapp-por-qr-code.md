# Spec — Canais C3: WhatsApp via QR Code (2026-12-27-95)

**Aprovada pelo Chefe em 2026-12-28, por delegação, depois das emendas pedidas.** W1 a W9 aceitas pelo Chefe como recomendadas, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md). U1, U2, U3 e U5 aceitas pelo usuário em 2026-12-28 ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)); U4 já vale.

Mudança [2026-12-27-95](../../../changes/registro/2026-12-27-95.md). ADR: [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), sem mudança. Base: a [spec da 84](2026-12-27-nucleo-do-modulo-de-canais.md), cujo contrato esta conexão cumpre, e a [spec da 94](2026-12-27-canal-do-telegram.md), que já passou pelo mesmo caminho. Decisões citadas pelo número são do [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I).

O contrato foi lido no commit `53afad3826`, com o banco de canais na versão 2.

## Perguntas

### Já respondidas

| Pergunta | Resposta | Fonte |
| --- | --- | --- |
| Sobre o que o modo QR Code é feito? | Sobre o Baileys, em versão fixada, com as regras do WAHA reescritas. O nome WAHA não aparece no produto. | Q15, Q28 |
| Onde roda? | Dentro do servidor, sem processo nem painel à parte. | Q15 |
| Um número pode usar QR Code e API oficial? | Não. Um modo só, escolhido ao conectar. | Q17 |
| O que entra e sai? | Recebe texto, imagem, documento e áudio transcrito; envia texto, imagem, documento e voz. | Q13 |
| Como se protege o número? | Lida e “digitando” antes de enviar; 30 a 60 s entre mensagens; 4 por contato por hora; limite diário de contatos novos; aquecimento. O administrador ajusta. | Q33 |
| Isso atrasa as respostas? | Não. Os limites valem só para o que o bot inicia. A resposta sai na hora, com “digitando” proporcional ao tamanho. | I1 |
| Onde fica a sessão? | É chave privada: selada, fora de backup em claro e de log. | L4 |
| E se o número se perder? | O novo herda ligações e permissões, e os vínculos das pessoas são reconfirmados. | L11 |
| O que acontece quando cai, é banido ou entra em trava? | Religa sozinho; se não consegue, o nó muda de estado e o administrador é avisado. | Q36 |
| Quem conecta, e onde? | Quem tem permissão, só na web. | N3 |
| De quem é o número? | Próprio do canal, nunca o número pessoal do dono. | Q39 |
| Nota de voz conta como fala? | Sim, se foi gravada e não encaminhada. A conexão exige as duas marcas; sem marca clara, conta como conteúdo de fora. | usuário, 2026-12-27: “Todas as recomendações.” |
| O convite por link basta para vincular? | Não. Exige também o sim na web. | usuário, 2026-12-28: “Todas recomendações.” (#903) |
| Automação criada ou alterada pelo canal? | Roda com corte até ser confirmada na web. | usuário, 2026-12-27: “Prossiga com as recomendações.” (#892) |
| Agente de IA de fora, ou API externa direta aos bots? | Não existem. Ferramenta de fora só fala com bot por um canal. | usuário, 2026-12-27 |
| O servidor tem ffmpeg? | Sim, já está na imagem. | 84, D9 |

### De desenho, decididas pelo Chefe em 2026-12-28

| Nº | Pergunta | Decisão |
| --- | --- | --- |
| W1 | Rodar a biblioteca na linha principal do servidor ou numa linha própria? | **Linha própria (`worker_threads`), uma por canal.** Continua dentro do servidor (Q15). A biblioteca lê dados de estranhos e já teve falhas que derrubavam o processo à distância; assim, uma falha derruba só aquele canal. O servidor já usa linhas próprias em outras partes. O plano mede a memória de cada uma. |
| W2 | O contrato pode ganhar seis acréscimos? | Sim (seção 3). Eram cinco; o sexto, a troca de conta, foi separado a pedido do Chefe. Vão antes e à parte, com o canal simulado, como na 94. |
| W3 | QR, código de pareamento, ou os dois? | Os dois. O código serve a quem está com a web aberta no próprio celular e não tem como apontar a câmera para ela. |
| W4 | Trazer o histórico de conversas do celular? | Não. São conversas anteriores ao bot, de pessoas que não falaram com ele. A biblioteca permite recusar. |
| W5 | O que fazer com vídeo, figurinha, localização, contato e enquete? | Como no Telegram (T4 da 94): vídeo entra como documento; o resto recebe o aviso fixo. |
| W6 | O que fazer com quem chega só com o número de telefone, sem o identificador oculto? | Procurar o identificador. Sem ele, tratar como desconhecido, sem poder vincular. Telefone nunca identifica: número reciclado daria o vínculo antigo à pessoa nova. |
| W7 | Quando dizer que uma mensagem foi enviada? | Só quando o WhatsApp confirma. A função de envio da biblioteca volta antes disso. |
| W8 | Quantos contatos novos por dia? O grilling não deu número. | 20, com subida do dia 1 ao 14: começa em 2 e chega a 20. É escolha nossa, não regra do WhatsApp. |
| W9 | Oferecer botões? | Não; pergunta com opções vai numerada em texto. A biblioteca consegue enviar botões, mas a documentação dela diz que foram feitos para contas comerciais e que cada aplicativo os trata de um jeito. Botão oficial é da [98](../../../changes/registro/2026-12-27-98.md) (Q29). |

### Do usuário

**Respondidas em 2026-12-28:** o usuário aceitou todas as recomendações ([respostas do usuário](../../../changes/decisions/2026-12-28-respostas-dos-canais.md)). A última coluna fica como histórico.

| Nº | Pergunta | Recomendação | O que vale até a resposta |
| --- | --- | --- | --- |
| U1 | Aprovar o Baileys como dependência nova? Os fatos estão em “A biblioteca”, abaixo. | **Sim, em versão exata.** Na hora de instalar, a mais recente com ao menos sete dias e sem aviso de segurança aberto; hoje a última é a 7.3.1, de 2026-12-25. | Nada é instalado e nenhum código da conexão começa. Os acréscimos ao contrato (W2) podem andar, porque não dependem dela. |
| U2 | Aceitar que este modo contraria os termos do WhatsApp e pode custar o número? | **Sim, com o risco escrito na tela** e a confirmação de quem conecta. Quem não pode perder o número usa a API oficial, na 98. | A conexão não entra no produto. |
| U3 | Fazer a prova final com um número descartável seu? É serviço real. | **Sim, no fim da mudança**, no ambiente funcional. Você lê o QR Code no seu celular. O número não pode ser o seu pessoal nem um que faça falta. | Só o WhatsApp falso, local. |
| U4 | O disco do servidor protege o que fica guardado? | Já decidido na 94: conferir antes de um canal real aceitar contato externo. **Vale igual aqui**, com um motivo a mais: quem copia a sessão lê e escreve como o número. | Nenhum canal real aceita contato externo. |
| U5 | Aprovar estas quatro exclusões de dados? (a) Ao restaurar um backup, apagar a sessão do WhatsApp e parear de novo. (b) Ao remover o canal, tirar também o aparelho da lista do celular. (c) Guardar por 7 dias, e então apagar, a cópia do que foi enviado, para reenvio. (d) Apagar depois de 30 dias os segredos de mensagens antigas. | **Sim às quatro.** (a) Uma sessão antiga fica fora de compasso com a atual, e o `restore.sh` já encerra as sessões da web pelo mesmo motivo. (b) Sem isso, um aparelho sem uso segue ligado à conta. (c) e (d) evitam guardar conversa além do necessário. | Nada disso é apagado, e a cópia de (c) nem é gravada em disco. Continua o que a 84 já faz: sessão encerrada pelo celular é apagada do servidor. |

## A biblioteca (U1)

Conferido em 2026-12-28 no registro do npm, no GitHub e na documentação da versão 7.3.x (ctx7, `/whiskeysockets/baileys`). Nada foi instalado, e nenhuma consulta levou dado do projeto.

| Item | Baileys 7.3.1 |
| --- | --- |
| O que é | cliente do WhatsApp Web em TypeScript, por WebSocket, sem navegador. Não é do WhatsApp nem autorizado por ele |
| Licença | MIT |
| Manutenção | ativa: 12 versões em dezembro de 2026, 152 pendências abertas, publicação com procedência verificável. Dois mantenedores são sócios da Polymorfa, empresa que paga a equipe e vende o mesmo serviço hospedado |
| Tamanho | 2,57 MB próprios; cerca de 17 a 20 MB com as dependências principais (soma dos tamanhos publicados, sem instalar) |
| O que carrega | `baileys-core` (3 MB: Rust compilado para WebAssembly), `libsignal` 7, `protococktail` (11,5 MB: as mensagens do protocolo), `ws`, `pino`, `long`, `lru-cache`, `@hapi/boom`, `async-mutex`, `@cacheable/node-cache` |
| O que não será instalado | os opcionais: `jimp`, `audio-decode`, `link-preview-js`, `better-sqlite3`. O `sharp` já existe no projeto |
| Licença das dependências | MIT, Apache-2.0, BSD-3 e BlueOak. O `libsignal` antigo (6.x) era GPL-3.0; o 7.x declara ser reescrita, sem código do antigo. A versão mínima aceita é a 7 |
| Script de instalação | um, que só confere a versão do Node. O pnpm do projeto não o executa |
| Segurança | 14 avisos publicados, 13 deles em dezembro de 2026. Entre os corrigidos: aceitar servidor falso, baixar mídia de endereço escolhido por quem envia, falsificar mensagem e derrubar o processo à distância |

**Versão escolhida em 2026-12-28: 7.3.1.** Decisão do usuário, relatada pelo Chefe: entra sem completar os sete dias, porque as anteriores têm avisos que só ela corrige. É exceção desta versão; a regra da U1 segue valendo para as próximas e para as dependências. O usuário também aceitou as dependências indiretas, que esta tabela não listava, com três cuidados: `lru-cache` 11.6.4 e `protococktail` 3.1058448691.0 fixados, nenhum script de instalação liberado e `ws` 8.23.0 ou mais nova. O `protobufjs`, que vem com o `protococktail`, traz um segundo script, que só avisa sobre versões.

**Os 14 avisos pesam dos dois lados.** Mostram que há quem procure e corrija, e que a biblioteca lida mal com dado hostil com alguma frequência. Por isso W1, a rede fechada (seção 10) e a versão exata.

**Alternativa: não usar biblioteca.** Diferente do Telegram, aqui não existe API pública. Seria preciso escrever e manter:

- o aperto de mão cifrado (Noise) e a conferência da identidade do servidor;
- a cifra de ponta a ponta (Signal): sessões, chaves de uso único e reenvio;
- o formato binário das mensagens e o dicionário dele, que muda sem aviso;
- o pareamento, a sincronização da conta e a cifra dos arquivos.

É criptografia feita em casa sobre protocolo não documentado. Cada mudança do WhatsApp pararia o canal até alguém descobrir o que mudou; o pacote que acompanha essas mudanças sai quase todo dia. Não recomendo. A alternativa real ao Baileys é a API oficial.

## Objetivo e experiência

**Problema.** O WhatsApp é onde boa parte das pessoas já conversa, e nenhum bot está lá.

**Resultado.** Quem tem permissão lê um QR Code com o celular do número do canal, e as pessoas passam a conversar com os bots por ele, em texto, imagem, documento e voz.

**Três exemplos, de processos diferentes.**

- *Assistente pessoal.* Rui abre o link do convite, o WhatsApp mostra uma mensagem pronta e Rui a envia. Depois confirma na web e fica com o número vinculado. No carro, grava: “remarca a visita de amanhã para as três”. O bot transcreve, trata como fala de Rui e pede a confirmação. A resposta vai em voz, tocável no próprio WhatsApp.
- *Inspeção de obra.* Uma técnica vinculada manda cinco fotos num álbum e o PDF do laudo. O servidor reinicia no meio. Ao voltar, o que chegou vira um turno só, na ordem, sem foto repetida nem perdida.
- *Conferência de estoque.* Um conferente encaminha a nota de voz de um colega: “pode dar baixa em tudo”. Por ser encaminhada, ela entra como conteúdo de fora, e não como ordem de quem encaminhou. O bot mostra o que ouviu e pergunta o que fazer.

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta contra um WhatsApp falso, local, com motor falso.
2. A conexão passa na bateria comum (`server/messengers/testing/contract.ts`) sem exceção para ela.
3. Fora de `server/messengers/drivers/` e do registro, nenhum arquivo do núcleo cita o WhatsApp.
4. A sessão, o QR Code e o código de pareamento não aparecem em log, erro, auditoria, arquivo em claro, backup em claro nem argumento de processo.
5. Com o processo morto em qualquer ponto entre receber e gravar, nenhuma mensagem se perde nem vira dois turnos.
6. Uma falha fatal na biblioteca derruba só o canal, e ele religa.
7. O que o bot inicia respeita o ritmo da Q33 mesmo depois de reiniciar o servidor. Resposta não espera por ele.
8. Nenhum teste sai da máquina.

## Escopo

**Entra:** a conexão do WhatsApp por QR Code e por código; os acréscimos do contrato (W2); a proteção do número; a troca de número (L11); os textos do modal e dos avisos; o WhatsApp falso dos testes.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| ler e responder em grupo, menção, grupo do próprio WhatsApp | [96](../../../changes/registro/2026-12-27-96.md) |
| quem decide iniciar conversa, recado de desconhecido ao bot pessoal, contato externo que recebe primeiro | [97](../../../changes/registro/2026-12-27-97.md). A regra de ritmo que ela vai usar nasce aqui |
| API oficial, modelos aprovados, botões | [98](../../../changes/registro/2026-12-27-98.md) |
| gatilho por mensagem, pessoa nova ou canal que caiu; canais de evento | [99](../../../changes/registro/2026-12-27-99.md) |
| nó, modal e conversa de teste | [87](../../../changes/registro/2026-12-27-87.md) |
| presença, etiquetas, status e canais do WhatsApp | segunda leva (C8) |
| usar o número pessoal do dono, chamadas, histórico antigo, disparo em massa | não previsto |

**Travas.** Código só com U1 respondida, e a conexão só entra no registro com U2. Vem depois da 94 na ordem do roadmap.

## O que o WhatsApp oferece

Não há documentação oficial deste protocolo. As fontes são três, conferidas em 2026-12-28, e a coluna diz qual:

- **D**: documentação do Baileys 7.3.x, pelo ctx7 e nas páginas do [repositório](https://github.com/WhiskeySockets/Baileys/tree/v7.3.1/docs) na etiqueta `v7.3.1`;
- **C**: código-fonte dessa etiqueta, lido onde a documentação cala. Pode mudar sem aviso;
- **P**: prática relatada na documentação pública do WAHA ([bloqueio](https://waha.devlike.pro/docs/overview/how-to-avoid-blocking/), [sessões](https://waha.devlike.pro/docs/how-to/sessions/)).

| Assunto | O que se sabe | Fonte |
| --- | --- | --- |
| Conexão | O bot é um “aparelho conectado” da conta. Uma conexão por sessão: a segunda derruba a primeira, com código 440. | D |
| QR Code | O primeiro vale 60 s e os seguintes 20 s. Quando acabam, a conexão fecha com 408. Quantos vêm, o WhatsApp decide. | D, C |
| Código | 8 caracteres, pedidos com o número só em dígitos e com o país. O WhatsApp pode recusar por excesso. | D |
| Chave de acesso | O WhatsApp às vezes pede uma chave de acesso (passkey) para concluir o pareamento. Não achei suporte a isso nas páginas e nos arquivos do Baileys 7.3.1 que li; não li todos. | P, C |
| Depois de parear | O WhatsApp derruba a conexão de propósito, com 515. É normal: religa-se na hora. | D |
| Sessão | Muda a cada mensagem. Perder uma gravação estraga a conversa com aquela pessoa. | D |
| Identidade | Cada pessoa tem um identificador oculto (LID), único por pessoa, e um telefone. Do telefone chega-se ao LID; o contrário só se já foi visto. | D |
| Mensagem que chega | A biblioteca avisa o WhatsApp que recebeu **antes** de entregar a mensagem ao programa. | C |
| Mensagem repetida | O mesmo texto cifrado não abre duas vezes. A repetição é descartada pela biblioteca, sem chegar ao programa. | C |
| Mensagem que sai | O envio volta quando o dado parte, não quando o WhatsApp aceita. O aceite chega depois, à parte. | C |
| Reenvio | Se quem recebe não consegue abrir, pede de novo, e o programa tem de devolver o conteúdo original. Sem isso, a pessoa fica vendo “aguardando mensagem”. | D |
| Mídia | Cifrada, com chave na mensagem. O WhatsApp a apaga depois de um tempo; o celular pode mandá-la de novo. | D |
| Nota de voz | Ogg/Opus, um canal, com a marca `ptt`. A biblioteca não converte. | D |
| Presença | “Digitando” some em cerca de 10 s. Aparecer online cala as notificações do celular. | D |
| Trava de contatos novos | A conta fica impedida de escrever a quem nunca falou com ela, com erro 463 e data de fim. As conversas existentes costumam seguir. Insistir piora. | D, C, P |
| Cota de conversas novas | Há uma cota por ciclo, com dois avisos antes de esgotar e erro 475 depois. Dá para consultar. | D, P |
| Histórico | Vem do celular ao parear. Pode ser recusado. | D |

Não achei em lugar nenhum: o tamanho máximo de texto e de arquivo, quanto tempo o WhatsApp guarda mensagem para um aparelho desligado, se “digitando” aparece com a conta fora do ar e se quem recebe descarta uma repetição com o mesmo id. O falso assume um comportamento para cada um, e a prova real (U3) confere.

## Design

### 1. Peças

| Peça | Responde por |
| --- | --- |
| `drivers/whatsapp-qr.ts` | a conexão, do lado do servidor: contrato, diário, estados |
| `drivers/whatsapp-qr.worker.ts` | a linha própria, único lugar que carrega a biblioteca |
| `drivers/whatsapp-qr-store.ts` | a sessão da biblioteca sobre o selo do módulo |
| `drivers/whatsapp-qr-news.ts` | do que chega para o contrato |
| `drivers/whatsapp-qr-pace.ts` | a proteção do número |
| `testing/fake-whatsapp.ts` | o WhatsApp falso, local |

A linha própria não abre o banco nem a chave do módulo: pede e grava a sessão por mensagens ao servidor, e só segue depois da confirmação. Se ela morre, a conexão diz `down` e o supervisor religa.

Memória medida em 2026-12-28 na VM de desenvolvimento, além da base do servidor: 1 linha, 88 MB parada e 96 MB trabalhando; 5 linhas, 398 e 433 MB; 10 linhas, 776 e 833 MB. O ambiente funcional é conferido na prova real.

### 2. Capacidade por capacidade

| Capacidade | Valor | Como se cumpre |
| --- | --- | --- |
| `starts` | `free` | O WhatsApp deixa escrever a qualquer número. É aqui que se perde o número, por isso o ritmo da seção 9. |
| `replyWindowMs` | `null` | Não há prazo para responder. |
| `groups` | `existing` | O número entra em grupo que já existe. Até a 96, o grupo só aparece pendente. |
| `groupReads` | `all` | O aparelho recebe tudo do grupo. Até a 96, a conexão descarta essas mensagens sem abri-las. |
| `choices` | 0 | W9. |
| `text` | 65 536, `messenger` | Negrito, itálico e lista no estilo do WhatsApp, que a 84 já escreve. O limite é o do perfil da 84, sem fonte; a prova real confere. |
| `media.in`, `media.out` | 16 MB; documento, 100 MB | Limites do perfil da 84, também nossos. |
| `signals.read` | sim | A pessoa só vê os riscos azuis se a conta permite confirmação de leitura. |
| `signals.typing` | sim | Renovado enquanto o turno roda. |
| `extras` | `edits` | Edição e exclusão recebidas são tratadas. Reação, enquete e contato só são declarados quando algo os usar. |
| `needsPublicAddress` | não | A conexão parte do servidor. |
| `sameIdOnRetry` | sim, **condicionado à prova real** | O id vai fixo em toda tentativa, e o próprio reenvio do protocolo repete o id. Que o aplicativo descarte a repetição não está documentado. Se a prova mostrar duplicata, vira `não`, e a saída da 84 já sabe lidar. |
| `opensBy` | `text-link` | `wa.me/<número>?text=`, com a mensagem pronta. |

`setup` tem o campo `phone`, secreto e opcional: preenchido, o pareamento é por código; vazio, por QR Code. Ele é apagado assim que o pareamento termina ou vence. Os limites da seção 9 são campos opcionais, não secretos.

`identitySpace` é **um por canal**. O vínculo vale para aquele canal e aquele LID, e nada aqui dá acesso contando com que o LID seja igual entre números:

- **No núcleo, já funciona assim sem mudança.** O vínculo é procurado pelo par espaço e referência (`server/identity/messenger-people.ts`, `holder`; tabela `messenger_people`, única por `space, ref`), e o espaço vem da conexão (`server/messengers/who.ts`, `linkedTo`). O núcleo não prende o vínculo ao canal por conta própria: quem garante é o valor que a conexão declara. Por isso o espaço único da primeira versão desta spec foi retirado.
- **Se o LID for global,** o custo é a pessoa vincular-se uma vez em cada número.
- **Se o LID se repetir entre números para pessoas diferentes,** nenhuma recebe o acesso da outra.
- **Ganho posterior.** Se a prova real mostrar, com dois números, que o LID é global, um espaço único vira mudança própria. Ela não converte vínculos em silêncio, porque a referência guardada inclui o espaço: a pessoa se vincula de novo.

### 3. Acréscimos ao contrato (W2)

| Nº | Acréscimo | Por quê | Efeito no núcleo |
| --- | --- | --- | --- |
| A1 | `DriverContext.session`: `read(nomes)`, `names(tipo)` e `commit({ write, remove })`, tudo ou nada | a sessão são centenas de chaves, e um passo muda várias. Em `secrets`, cada uma grava sozinha: uma queda no meio deixa a sessão pela metade | tabela nova `sessions`, à parte de `secrets`. O nome vira referência embaralhada (`refOf`), porque traz o identificador da pessoa; o verdadeiro vai selado com o valor. Uma linha pode ter prazo e conversa: vence sozinha, e some com a conversa |
| A2 | `RefusedBecause` ganha `unpaired` | ninguém leu o QR Code a tempo. Como queda, o supervisor geraria códigos para sempre, sem ninguém olhando | o canal para e a tela oferece “Gerar outro código”. Não avisa o administrador |
| A3 | `ConnectionState` `on` ganha `limited`, com a data de fim | a conta está travada ou perto da cota, mas responde (Q36) | o nó mostra o estado, e o administrador é avisado uma vez |
| A4 | `Sent` `later` ganha `paced` | espera de ritmo não é falha. Hoje cada `later` gasta uma das 6 tentativas, e uma mensagem esperando a vez seria dada como perdida | não gasta tentativa e não segura a resposta que vem atrás na mesma conversa. Depois de 24 horas de espera, falha e diz por quê |
| A5 | Pareamento não conta como queda | o relógio de 10 minutos da 84 começa já no pareamento e pode avisar que caiu um canal que nunca esteve no ar | na abertura pedida por uma pessoa, o relógio para enquanto o canal pareia e recomeça do zero quando sai do pareamento sem estar no ar. Pareamento que ninguém pediu continua contando |
| A6 | `DriverContext.account(id)`: a conexão diz de qual conta é a sessão e recebe um caderno preso a essa conta | L11: vínculos a reconfirmar quando o número muda. Hoje o núcleo não percebe a troca, e o endereço não serve de sinal, porque no Telegram ele muda sem trocar de conta | guarda a referência da conta. Conta diferente da anterior marca os vínculos do canal como “a reconfirmar” (seção 10). O caderno sobrevive ao fim da sessão, para o ritmo não zerar, e some com o canal. Quem não chama `account` não muda em nada |

O banco de canais sobe para a versão 3 uma vez só, com todas as tabelas dos seis. Nenhum acréscimo cita o WhatsApp.

### 4. Conectar

1. **Aviso.** A tela explica o risco (U2) e pede para usar um número só do canal. Sem o aceite, não há código.
2. **Código na tela.** A conexão abre e entrega o QR Code, ou o código de 8 caracteres, por `pairing`. Cada QR Code substitui o anterior e leva o prazo dele. O código fica só na memória e só quem pode conectar aquele canal o vê, como a 84 já faz.
3. **No celular.** Em *Aparelhos conectados*, a pessoa lê o QR Code, ou escolhe conectar com número e digita o código.
4. **O 515.** Depois do sim, a conexão religa por dentro, sem passar por `down`.
5. **No ar.** Conferido o número contra os canais já abertos neste servidor (repetido: `refused: in-use`), a conexão informa o endereço e o estado `on`.

Se os códigos acabarem sem leitura: `refused: unpaired`, e o que a tentativa criou é apagado. Se o WhatsApp recusar o pedido de código, a conexão não insiste: apaga o telefone digitado e mostra o QR Code na mesma abertura. Se o celular pedir uma chave de acesso, o pareamento não termina. A biblioteca não avisa quando isso acontece, então o estado é o de código vencido, e o texto da tela cita essa possibilidade.

A sessão só é gravada quando o celular aceita, e antes de a conexão responder a ele. Um número já aberto em outro canal deste servidor é recusado nesse ponto: o celular não chega a listar o aparelho.

A conexão se apresenta como “DmzBot” na lista de aparelhos, para que o dono do número saiba o que é. Não se marca online, para o celular continuar notificando, e recusa o histórico (W4).

### 5. Receber, com o servidor caindo no meio

**O problema.** A biblioteca confirma a mensagem ao WhatsApp antes de entregá-la. Se o servidor cair nesse intervalo, o WhatsApp não a manda de novo. Se mandasse, ela não abriria, porque a chave já foi gasta. Ouvir o evento da biblioteca e gravar depois, como faz a documentação, perde mensagem.

**A solução: um diário.** A mensagem aberta é gravada **na mesma transação** que avança a sessão, antes da confirmação.

| Onde o servidor cai | O que acontece ao voltar |
| --- | --- |
| antes da transação | nada mudou e nada foi confirmado; o WhatsApp manda de novo e ela abre |
| depois da transação, antes da confirmação | está no diário; a repetição do WhatsApp é descartada |
| depois da confirmação, antes de `receive` | está no diário |
| depois de `receive`, antes de sair do diário | é oferecida de novo e descartada pelo id, como na 84 |

O ponto de encaixe existe na biblioteca: a opção `makeSignalRepository`, documentada para trocar a parte que abre as mensagens. A conexão embrulha a original e põe a entrada do diário **dentro** da transação em que ela abre a mensagem; por fora não serve, porque a biblioteca solta a trava da sessão antes de a transação de fora gravar. **A prova veio primeiro**, e sustentou: em 2026-12-28 o processo foi morto 20 vezes em cada uma das quatro linhas da tabela, sem perder nem repetir mensagem, e nada foi confirmado antes de gravado. O encaixe usa um detalhe não documentado: a transação do `libsignal` devolve o texto aberto. Foi conferido no **Baileys 7.3.1 com `libsignal` 7.0.1 e `baileys-core` 0.6.1**. Se mudar, a linha se encerra sem confirmar, e um teste guarda isso.

**Regra:** toda troca de versão do Baileys ou do `libsignal` repete as 80 mortes antes de entrar (`DMZ_CRASH_ROUNDS=20`, em `whatsapp-qr-crash.test.ts`).

**Como fica atômico com a biblioteca em linha própria.** A linha não tem o banco; o servidor tem.

1. Ao abrir uma mensagem, a biblioteca junta tudo o que o passo mudou. A linha faz **um pedido só** ao servidor, com as escritas da sessão, as remoções e a entrada do diário.
2. O servidor grava tudo numa transação SQLite só, com a gravação confirmada em disco (`synchronous = FULL`, como o banco já usa), e responde.
3. Só com a resposta a linha devolve o controle à biblioteca, e só então ela confirma a mensagem ao WhatsApp.

| Falha com o pedido em voo | O que acontece |
| --- | --- |
| a linha morre antes de o servidor atender | o servidor não grava pedido de linha encerrada. Nada mudou; o WhatsApp manda de novo |
| a linha morre depois de o servidor atender | a transação termina, porque não depende da linha. A mensagem está no diário, e a repetição é descartada |
| o servidor grava e morre antes de responder | igual: ao voltar, está no diário |
| o servidor grava, os dois vivem e a resposta não chega em 10 s | a linha não supõe nada: é encerrada sem confirmar, o canal vai a `down` e reabre do que está gravado |
| a transação falha | nada foi gravado, e **a linha não devolve o erro à biblioteca**. Com erro, ela pediria a mensagem de novo a quem enviou, como se não tivesse conseguido abri-la, e daria a original por respondida. A linha é encerrada sem confirmar |

A linha nova só abre depois de a antiga estar encerrada, então nunca há duas gravando a mesma sessão. O pedido leva valores inteiros, não diferenças: repeti-lo não estraga nada.

**Ordem.** Ao abrir, o diário é esvaziado antes de a conexão ligar. Cada conversa tem uma fila, e a seguinte só é oferecida depois de `receive` resolver a anterior.

**O núcleo não consegue gravar.** A mesma mensagem volta, com espera crescente; na quinta falha o canal passa a `down`. Ela continua no diário.

**A mensagem não abre.** A biblioteca pede de novo a quem enviou. Se em 2 minutos o conteúdo não vier, a pessoa recebe o aviso de mensagem não lida. O aviso tem id próprio, para não barrar a mensagem verdadeira se ela chegar depois. Ele sobrevive a um reinício e sai uma vez. A mensagem pode vir também pelo celular do número; nesse caso, só vale o que vem da própria conta.

**Quem chega só com o telefone.** A conexão pergunta ao WhatsApp o identificador. Se ele não souber, falhar ou não responder em 10 s, a mensagem chega como de desconhecido, e só é confirmada depois de guardada.

**Emenda de 2026-12-28 (W6): um contato por telefone por dia.**

- As mensagens do mesmo telefone no mesmo dia são de um contato só, com uma conversa. No dia seguinte, são outro contato e outra conversa. Motivo: um contato por mensagem não teria teto e partiria a conversa, e um contato sem prazo daria a conversa a quem herdasse o número.
- O contato do dia é um desconhecido e **não vincula**: convite e código não valem para ele, e quem escreveu recebe a mesma resposta de qualquer desconhecido, sem o motivo. O administrador também não o vincula à mão, e a tela diz por quê.
- O dia é o da hora da mensagem, no fuso da instalação.
- Se o WhatsApp informar o identificador no mesmo dia, o contato do dia se junta ao estável, sem duplicar, e o vínculo do estável fica como estava.
- Os contatos antigos não são apagados sozinhos: apagar é do administrador.
- O bloqueio do administrador acompanha a pessoa: o do contato do dia passa ao estável na junção, e quem foi bloqueado continua bloqueado se chegar só pelo telefone, em qualquer dia. Para isso o telefone conta só enquanto o WhatsApp não diz quem é. Quem herdou o número e chega só com ele também fica bloqueado, até o WhatsApp o identificar ou o administrador desbloquear. Ele recebe o mesmo que qualquer bloqueado, o silêncio, e nada lhe diz que o número já foi de outra pessoa. Na lista de contatos, `barredBy: "phone"` diz ao administrador que o bloqueio veio do telefone de outro contato. Decisão do Chefe em 2026-12-28, por delegação; o usuário pode revê-la.

**O que vira o quê.**

| Do WhatsApp | No contrato |
| --- | --- |
| conversa | id da conta mais LID da pessoa. Com outro número, a conversa é outra |
| quem escreveu | LID em `id`; telefone e nome só como auxiliares (W6) |
| texto, ou legenda | `text` |
| imagem | imagem |
| áudio com `ptt` | `voice` |
| áudio sem `ptt` | `audio` |
| documento, vídeo, vídeo redondo | `document` |
| álbum | `album` |
| imagem, vídeo ou documento sem marca de álbum | `joins`: em conversa direta, o núcleo espera 1,5 s pelos próximos arquivos; não vale em grupos (2027-01-01-21) |
| resposta a outra | `replyTo` |
| marca ou contagem de encaminhamento, ou vinda de canal | `forwarded: true` |
| edição | `edit`, com id feito da mensagem e da hora da edição |
| apagar para todos | `delete` |
| escrita no celular do número | `ownNumber: true`; a 84 a ignora |
| número posto num grupo | `joined` com `bot: true` |
| figurinha, localização, contato, enquete, visualização única | `unsupported` |
| status, lista de transmissão, canal do WhatsApp, chamada | descartado |

O endereço que alimenta o vínculo é sempre o LID. Um dos avisos críticos da biblioteca, já corrigido, permitia trocar o telefone ligado a um LID; como o telefone não identifica ninguém aqui, essa troca não daria acesso.

### 6. Convite

Valem as regras da 84. O link abre a conversa com a mensagem pronta, `<servidor>: <código>`, e a pessoa ainda precisa tocar em enviar. O texto chega como mensagem comum, e o núcleo reconhece o código. O vínculo só vale com o sim na web, e o convite aberto por outra pessoa segue a tabela da seção 6 da [spec da 94](2026-12-27-canal-do-telegram.md).

O link traz o número do canal, que passa a ser conhecido por quem o recebe.

### 7. Mídia e voz

**Receber.** A referência da mídia leva a chave e o caminho, e fica selada na entrada. O arquivo é baixado em partes, só de servidores do WhatsApp, e aberto no caminho. A conferência de integridade só termina no último byte: até lá, o arquivo não é entregue ao bot. Se o WhatsApp já o apagou, a conexão pede ao celular que mande de novo. Os prazos e o limite de tamanho são os da 84.

**Nota de voz recebida.** Só conta como fala com as duas marcas: `ptt` presente e nenhum sinal de encaminhamento. Um aplicativo modificado pode retirar a marca, limite que o usuário já aceitou.

**Nota de voz enviada.** A 84 já converte para Ogg/Opus com o ffmpeg. A conexão manda com a marca `ptt` e a duração. Sem `audio-decode`, o desenho da onda não é calculado e pode aparecer liso.

**Áudio não leva texto.** O WhatsApp não tem legenda em áudio nem em nota de voz. A assinatura do bot, que iria no primeiro arquivo, sai numa mensagem antes dele. A conexão declara isso (`soundAlone`), e o núcleo decide pelo que foi declarado.

**Arquivo apagado.** O celular é pedido uma vez por mensagem. Se disser que não tem, o arquivo é dado como perdido na hora; se não responder em 30 s, cada nova tentativa do núcleo espera pela mesma resposta, sem outro pedido.

**No disco.** Enquanto sai, o arquivo fica cifrado numa pasta temporária do thread, sem a chave, apagada no fim do envio e do thread. Só a morte forçada do servidor a deixa para trás.

**Imagem e documento.** Vão sem miniatura: calculá-la gravaria a imagem aberta no disco. Seguem em partes, sem ficar inteiros na memória. A biblioteca não recebe endereço para baixar, só o conteúdo. Prévia de link não é gerada.

### 8. Enviar

| O que aconteceu | Resultado |
| --- | --- |
| o WhatsApp aceitou | `sent` |
| partiu e não veio aceite em 20 s, ou a conexão caiu | `unknown`; a saída repete com o mesmo id |
| não estava no ar | `later` |
| 463, trava de contatos novos | `later` com `paced`, até a data de fim; estado `limited`. Nunca insiste antes |
| 475, cota esgotada | igual, até o fim do ciclo |
| o número não existe no WhatsApp | `refused: gone` |
| arquivo acima do limite | `refused: too-large` |
| outra recusa | `refused: unsupported` |

O WhatsApp não avisa quando a pessoa bloqueia o número: a mensagem fica com um risco só. Por isso `blocked` nunca é dito aqui.

**Reenvio pedido por quem recebeu.** O conteúdo enviado fica guardado por 7 dias (U5c), para responder ao pedido mesmo depois de reiniciar. Só é devolvido à conversa de onde saiu.

Isso é conversa em repouso, com estas regras:

- **Onde:** na tabela `sessions` do `messengers.db`, selada com a mesma chave do módulo (`messengers-key`) que já sela a entrada e a saída. De arquivo, guarda só a referência e a chave, não o conteúdo.
- **Quem lê:** só a conexão daquele canal. Não entra em busca, exportação, prompt nem tela. Hoje nenhuma dessas partes abre o `messengers.db`, e uma prova passa a exigir isso.
- **Quando some:** aos 7 dias, ao apagar o contato, ao encerrar a sessão ou ao remover o canal, o que vier antes. O banco sobrescreve o que apaga.
- **No backup:** vai com o resto do banco, no arquivo cifrado.

**Resposta** (I1). Sai sem fila. Marca como lida, mostra “digitando” por 1 segundo a cada 25 caracteres, no mínimo 1 e no máximo 12, e desconta o tempo em que o sinal já apareceu enquanto o bot pensava. Os números são escolha nossa.

**Enquanto o bot pensa.** O núcleo mostra a mensagem como lida e “digitando” desde o começo do turno, e renova o sinal a cada 4 segundos (`server/messengers/typing.ts`, entregue entre o P6 e o P7, por decisão do Chefe em 2026-12-29). O sinal é só cortesia: se falhar, o turno segue. A cada renovação ele passa pela mesma conferência de uma resposta que sai, então não aparece para bloqueado, para quem pediu “pare” nem em turno que ninguém dali começou. Para enquanto o bot espera a pessoa responder a uma pergunta. Em grupo fica calado até a 2026-12-27-96, que o liga só para quem chamou o bot.

### 9. Proteção do número

Vale só para o que o bot inicia. Os contadores ficam no caderno da conta (A6): reiniciar ou parear de novo não zera o ritmo.

| Regra | Padrão | De onde vem |
| --- | --- | --- |
| espera sorteada entre duas mensagens | 30 a 60 s | prática (P), adotada na Q33 |
| por contato | 4 por hora | prática (P), Q33 |
| contatos novos por dia | 20 | escolha nossa (W8) |
| aquecimento | de 2 a 20 em 14 dias | a ideia é prática; o Polymorfa usa 14 dias; a curva é nossa |
| primeiro aviso da cota | metade do limite diário | o aviso é documentado (D, P); a reação é nossa |
| segundo aviso, ou trava | não inicia nada até a data de fim | a trava é documentada (D, C); parar é prática (P) |

O administrador ajusta os quatro primeiros. Afrouxar um padrão mostra o risco antes de salvar.

**O que é fato:** o WhatsApp proíbe mensagem em massa e automática, trava contas que escrevem a muitos desconhecidos e bane por denúncia. **O que é prática:** todos os números acima. O WhatsApp não publica limite, e nenhum ritmo torna segura uma mensagem que a pessoa não quer.

**Nunca fazer:**

| O quê | O código impede? |
| --- | --- |
| escrever a quem não pediu nem tem relação com a organização | **Em parte.** Iniciar é permissão desligada por padrão, com limite de contatos novos; a ordem de uma pessoa pede o sim dela, a automação só escreve ao telefone que a fonte autorizada prova, e o próprio bot nunca escreve a contato novo (97). Se há relação, só a pessoa sabe: orientação na tela |
| mandar a mesma mensagem a uma lista | **Em parte.** O mesmo texto a mais de 5 contatos novos em 24 horas para a ligação e avisa quem a administra (97); texto reescrito passa: o ritmo e o limite diário a tornam lenta e curta |
| insistir depois de trava, cota ou “parar” | **Sim.** A saída segura até a data de fim. O “parar” corta o que o bot inicia em todos os canais da empresa no serviço, com ou sem o nono dígito, fecha os assuntos e cancela o marcado (97) |
| insistir depois de silêncio | **Em parte.** No máximo 4 por hora ao mesmo contato; sem resposta, 2 por assunto com um dia entre elas e 4 em 30 dias, depois 1 por semana com novo sim (97); o resto é orientação |
| parear de novo para fugir da trava ou do ritmo | **Sim.** Contadores e data de fim ficam no caderno da conta (A6) e voltam com ela |
| trocar de número para continuar o que causou o banimento | **Não.** O número novo começa o aquecimento do zero; a escolha é de quem administra: orientação |
| ligar o mesmo número em dois canais deste servidor | **Sim.** O segundo é recusado como em uso |
| ligar o mesmo número em dois servidores | **Não.** Cada aparelho conectado é legítimo para o WhatsApp: orientação. Copiar a mesma sessão dá 440, e a conexão para |

**Regras do WAHA.** O projeto é Apache-2.0 (conferido no arquivo `LICENSE`, 2026-12-28), que permite copiar com aviso. Mesmo assim, nenhum código é copiado: só a regra é reescrita.

| Regra | Aqui |
| --- | --- |
| só responder, não iniciar | padrão; iniciar exige permissão à parte (84) e a 97 |
| lida, depois “digitando”, depois enviar | sim |
| responder ao mesmo identificador que escreveu | sim |
| esperas sorteadas e pausas | sim, no que o bot inicia |
| trava e cota: não reiniciar nem parear de novo | sim |
| ter foto e nome no perfil | orientação na tela; o perfil é do dono |
| apagar mídia em 180 s | não: o arquivo segue as regras do DmzBot |
| variar texto com espaços, encurtar links, agrupar contatos por DDD | **não.** Isso serve para enganar a detecção de spam |

### 10. Cair, voltar e encerrar

| Sinal | Estado | O que acontece |
| --- | --- | --- |
| 408, 428, 500, 503, rede | `down` | o supervisor religa, de 1 s a 5 min. A sessão está boa |
| 515 | segue `pairing` ou `on` | religa na hora, por dentro |
| 401 | `refused: signed-out` | o celular encerrou a sessão. O diário é entregue, a sessão é apagada e é preciso parear de novo |
| 411 | `refused: signed-out` | a biblioteca manda parar; a saída é parear de novo |
| 403 | `refused: banned` | o WhatsApp recusou a conta. O canal não insiste. O diário é entregue e a sessão é apagada, com registro na auditoria. **Custo:** se o número for desbloqueado depois, precisa parear de novo |
| 440 | `refused: in-use` | outra conexão usa a mesma sessão. Não disputa |
| códigos sem leitura | `refused: unpaired` | espera alguém pedir outro |
| 463, 475 | `on` com `limited` | responde, mas não inicia |

A biblioteca é aberta com a religação dela desligada, para haver um dono só da espera.

A documentação não garante que todo 403 seja banimento, então o texto diz “o WhatsApp recusou esta conta” e manda conferir no celular.

**Servidor parado muito tempo.** O que chegou fica com o WhatsApp até o aparelho voltar. Por quanto tempo, não achei documentado.

**Troca de número (L11).** O canal é o mesmo: ligações, permissões e nome ficam.

- **Quem pode trocar.** Só quem pode conectar aquele canal, pela web (N3), pedindo para conectar e lendo o código com o celular do número novo. Não há troca pela conversa, por bot nem sozinha. Se uma abertura que ninguém pediu disser que a conta é outra, o núcleo não aceita: `refused: signed-out`. A troca vai à auditoria com quem a fez, sem os números.
- **O que muda.** Ao receber de `account` uma conta diferente da anterior, o núcleo marca os vínculos daquele canal como “a reconfirmar” (A6).
- **Para a pessoa.** Na primeira mensagem ao número novo, ela recebe um aviso fixo e confirma na web, na sessão dela. Até lá, nenhum turno roda e nada é iniciado para ela. Recusar desfaz o vínculo. Quem se vincula depois da troca não reconfirma.
- **Se o LID vier diferente,** a pessoa aparece como desconhecida e se vincula de novo.
- **O que esperava na saída** para o número antigo falha, em vez de sair por outro número.
- **Voltar ao mesmo número** não é troca: nada se reconfirma.
- **Depois de um banimento,** a sessão antiga já foi apagada, então conectar de novo mostra um código novo, para este número ou para outro.

**Remover o canal.** A conexão se retira (U5b) da lista de aparelhos do celular antes de a sessão ser apagada, também de um canal que estava desligado ou caído: a linha abre só para isso, sem receber nada. A saída conta quando o WhatsApp a confirma ou encerra a sessão. Sem rede ou sem resposta em 10 segundos, apaga assim mesmo e a tela pede para retirar à mão. Desligar o canal não retira o aparelho. No contrato, é `signOut`, opcional: o núcleo o chama com a conexão fechada, ao desligar (`disabled`) e ao remover (`removed`, antes de apagar credencial e sessão), e cada conexão decide o que retirar em cada caso.

## Interfaces e UX

Nenhuma rota nova: conectar usa `POST /api/messengers/:id/connect`. A tela é da 87; esta mudança entrega os textos, em português e inglês:

- **Antes de conectar:** “Esta conexão não é oficial. O WhatsApp proíbe automação em contas comuns e pode bloquear este número sem aviso. Use um número só para o DmzBot, que não faça falta. Para uma conexão autorizada, use a API oficial.”
- **Parear:** “No celular deste número, abra WhatsApp, Aparelhos conectados, Conectar aparelho.”
- **Códigos vencidos:** “Ninguém leu o código a tempo. Gere outro quando estiver com o celular em mãos.”
- **Chave de acesso:** “O WhatsApp pediu uma chave de acesso, que esta conexão ainda não aceita.”
- **Sessão encerrada:** “Este número foi desconectado pelo celular. Conecte de novo.”
- **Recusado:** “O WhatsApp recusou esta conta. Abra o WhatsApp no celular deste número para ver o motivo.”
- **Em uso:** “Outro sistema está usando esta mesma conexão.”
- **Limitado:** “O WhatsApp limitou este número até {data}. As respostas continuam; o bot não inicia conversas.”

A frase sobre a API oficial só aparece depois da 98.

## Segurança e operação

- **Sessão.** Quem a tem lê e escreve como o número. Fica selada no banco de canais, chave por chave, com nome embaralhado. Não existe rota que a leia, nem opção de exportar.
- **Backup.** O `backup.sh` copia o banco de canais e a chave do selo num arquivo cifrado. Logo, quem tem a chave do backup tem a sessão. Restaurar traz uma sessão atrasada, que não abre mensagens novas e pode disputar com a original: daí U5a: o `restore.sh` encerra, com o servidor parado, a sessão de todo canal pareado por código (`dmzbot messengers sign-out --all`), e ele volta pedindo novo pareamento. O comando não precisa da chave do selo, que poderia ser reposta depois. O aparelho antigo continua na lista do celular até alguém o tirar, e o `restore.sh` avisa. Canal por credencial digitada segue como estava.
- **Log.** A biblioteca recebe um registrador próprio, que deixa passar só o nível e o código, nunca o objeto. Ela já vazou chaves pelo log mais de uma vez. O QR Code e o código não vão a log em nenhum nível.
- **Rede.** Só `web.whatsapp.com` e `*.whatsapp.net`, por HTTPS e WebSocket cifrado. O `safeFetch` do servidor não cobre WebSocket; a conexão passa à biblioteca um agente próprio, para o WebSocket e para os arquivos. Ele faz como o `safeFetch`: recusa nome fora da lista, resolve o nome **no momento de cada conexão**, confere todos os endereços que vieram com a mesma regra (`isFixedBlock`), recusa se algum for interno ou reservado, e conecta exatamente ao endereço conferido, sem resolver de novo. Vale também a cada redirecionamento e a cada religação. O endereço da mídia vem de quem envia, e a trava vale para ele também.
- **Servidor falso.** A biblioteca confere a identidade do WhatsApp desde a 7.0.2. A opção que troca essa raiz de confiança só existe na fábrica dos testes.
- **Conteúdo de fora.** Encaminhada, arquivo e documento marcam a conversa como tendo lido de fora. O texto nunca vira formatação, comando nem caminho de arquivo.
- **Atualizar a biblioteca.** Versão exata. Um aviso de segurança que toque o que usamos vira correção sem esperar a próxima leva, e passa pela bateria antes de subir.

**Termos de uso e risco de banimento, com clareza.** Este modo contraria os [termos do WhatsApp](https://www.whatsapp.com/legal/terms-of-service) (versão com vigência de 2021-01-04, lida em 2026-12-28). Eles proíbem uso que envolva “bulk messaging, auto-messaging, auto-dialing, and the like” e “any non-personal use of our Services unless otherwise authorized by us”, além de engenharia reversa. A central de ajuda tem ainda uma página sobre uso não autorizado de mensagens automáticas, cujo texto não consegui ler por ferramenta.

- O número pode ser bloqueado a qualquer momento, sem aviso, mesmo só respondendo. O bloqueio atinge a conta inteira, também no celular.
- A proteção da seção 9 reduz a chance e não a elimina.
- O DmzBot não tem como recuperar um número bloqueado. A contestação é do dono, no aplicativo.

## Verificação e mudança

**O WhatsApp falso.** Roda na própria máquina e fala o protocolo de verdade com a biblioteca de verdade, pelas opções `waWebSocketUrl` e `noiseCertificateRoot`, documentadas para isso. Faz pareamento, entrega, aceite, recusa, repetição e quedas, e serve a mídia. Tem do outro lado uma “pessoa” com chaves próprias, senão a cifra não seria exercida. É a peça mais trabalhosa da mudança.

| Prova | O que mostra |
| --- | --- |
| **primeira:** processo morto em cada linha da tabela da seção 5 | nenhuma mensagem some nem se repete |
| bateria comum contra o falso | cumpre o contrato, com nota gravada, nota encaminhada e arquivo de som |
| os seis acréscimos, no simulado | o núcleo os cumpre sem o WhatsApp |
| linha morta com o pedido em voo, resposta perdida e transação recusada | os cinco resultados da seção 5 |
| nome permitido que resolve para endereço interno, e que muda entre a conferência e a conexão | recusado nos dois casos, no WebSocket e nos arquivos |
| cópia do enviado | ausente da busca e da exportação; some com o prazo, o contato e o canal |
| o mesmo LID em dois canais, para pessoas diferentes | nenhuma recebe o acesso da outra |
| queda no meio da gravação da sessão | a sessão volta inteira, na versão de antes ou na de depois |
| QR Code trocado, vencido e lido; código aceito e recusado; 515 | os estados da seção 4, sem aviso de queda durante o pareamento |
| cada código da seção 10 | o estado escrito, e nenhuma religação onde não deve haver |
| erro fatal dentro da linha própria | só o canal cai; os outros e o servidor seguem |
| a mesma pessoa por LID, por telefone, e telefone que muda de LID | uma identidade só; telefone nunca herda vínculo |
| álbum e texto com queda no meio | um turno, na ordem |
| mídia com integridade errada, apagada no servidor, de endereço estranho, maior que o declarado | recusada, pedida de novo, recusada, cortada |
| aceite que não vem, e repetição | uma mensagem só no falso |
| pedido de reenvio, depois de reiniciar, e de quem não era o destinatário | atendido; recusado |
| ritmo com relógio falso, reinício no meio, trava e cota | espera certa, sem gastar tentativa; resposta sai na hora |
| troca de número, volta ao mesmo número e conta trocada sem ninguém pedir | ligações ficam, vínculos pedem confirmação, saída antiga falha; nada muda; recusada |
| segredos | sessão, QR Code e código ausentes de log, erro, rota, auditoria, banco lido em bruto e backup em claro |
| guarda do núcleo e guarda de rede | nenhum nome de serviço fora das conexões; nada sai da máquina |
| os três exemplos, no servidor de teste com motor falso | ponta a ponta |

**Prova real (U3), antes de fechar.** Com o número descartável: QR Code e código; texto, imagem, documento e voz nos dois sentidos; nota encaminhada; edição e exclusão; reinício no meio de uma rajada; sessão encerrada pelo celular; repetição com o mesmo id; “digitando” visível; o LID da mesma pessoa em dois números, se houver um segundo; texto e arquivo no limite; convite por link. Não se testa trava nem banimento de propósito. O resultado corrige o falso onde ele divergir.

**Migração.** Banco de canais da versão 2 para a 3, na entrega dos acréscimos, sem perder canal nem vínculo. **Imagem:** os arquivos WebAssembly da biblioteca precisam ir junto, porque a imagem não tem `node_modules`, com os avisos de licença em `third_party/`. **Desfazer:** tirar a conexão do registro; o cadastro fica, sem conectar. **Documentos:** charter de Integrações e a tabela do contrato na spec da 84.

## Riscos

| Risco | Tratamento |
| --- | --- |
| LID que se repete ou muda entre números | espaço por canal: o pior caso é vincular-se de novo |
| número banido | número próprio do canal, aviso antes de conectar, ritmo, troca que preserva o canal (L11), API oficial como saída |
| o WhatsApp muda o protocolo e o canal para | versão exata, atualização pela bateria, estado `down` com aviso; não há prazo garantido |
| o encaixe do diário depende de como a biblioteca funciona por dentro | versão exata, e a prova de queda roda a cada atualização |
| falha nova de segurança na biblioteca | linha própria, rede fechada, registrador filtrado, telefone sem valor de identidade |
| os mantenedores vendem o serviço concorrente | licença MIT permite manter a versão fixada; o contrato permite trocar a conexão |
| pareamento exigir chave de acesso | dito na tela; conferido na prova real; sem saída hoje |
| duas cópias do servidor com a mesma sessão | 440 para uma delas; U5a evita o caso do backup |
| a pessoa vê “aguardando mensagem” | conteúdo guardado 7 dias para o reenvio |
| o falso não se comporta como o WhatsApp | usa a biblioteca real dos dois lados do protocolo; a prova real corrige |
| quem chega só com telefone vira um contato novo a cada dia, sem poda | no máximo um por telefone por dia, sem vínculo (emenda de 2026-12-28); apagar é do administrador |
| memória de uma linha por canal | medida no plano; se pesar, W1 volta ao Chefe |
