# Grilling — módulo de canais: WhatsApp, Telegram e canais de evento (2026-12-27)

Pedido do usuário, em seis falas:

> “Precisamos alinhar também o grilling dos canais de comunicação externa, como o Telegram ou o WhatsApp, via WAHA Tem muitas funcionalidades que podem ser exploradas, como grupos, conversas diretas.”

> “É somente o waha que vamos utilizar e o telegram bot api como canais de comunicação externa desconsidere o g7-telegram-gateway e o sgp monitoramento”

> “Um bot, ele pode ser mencionado em um grupo do Telegram ou grupo do WhatsApp para realizar tal ação. Um bot, ele pode acompanhar todas as mensagens de um certo grupo, ele pode, sob demanda, conforme a necessidade de um respectivo usuário, mandar mensagens para outro usuário. […] no WhatsApp devemos ter o suporte à integração, tanto a API oficial quanto o [W]AHA. O [W]AHA ele deve servir como um módulo interno do DMZBot. Devemos aproveitar todas as regras de negócio, todas as funcionalidades do [W]AHA e implementar em um módulo, como se fosse um plugin nativo do DMZBot. Não devemos chamar de [W]AHA, mas sim como a integração do WhatsApp via QR Code”

> “eu preciso que também tenhamos autonomia de gerenciar mais de um número de WhatsApp ou mais de um bot do Telegram, poder conectar um canal desse tipo, as funcionalidades de um determinado canal, as permissões de um determinado canal a um determinado bot.”

> “toda a parte de configuração, integração com os bots deve seguir a mesma premissa de dinamismo, intuitismo e configuração por meio do DMZ Studio.” e “os canais também que geram eventos para os bots também tem que estar incluso no DMZ Studio”

> “Eu quero também que tenha a possibilidade de, por exemplo, um bot pessoal ter o próprio WhatsApp dele ou o próprio Telegram dele para realizar ações conforme a necessidade do usuário do bot pessoal.”

Mudanças: [2026-12-27-84](../../../docs/changes/registro/2026-12-27-84.md) (C1) e [2026-12-27-94](../../../docs/changes/registro/2026-12-27-94.md) a [2026-12-27-99](../../../docs/changes/registro/2026-12-27-99.md) (C2 a C7). Continua o [grilling da linha única](../2026-12-27-81-demandas-e-linha-unica/grilling.md) (R4 Q7) e o [grilling do Studio](../2026-12-27-85-studio/grilling.md) (Q15 e Q16).

O usuário aceitou todas as recomendações, com duas escolhas próprias (Q9 e Q39).

## Fatos levantados

Lidos em 2026-12-27, sem execução.

**DmzBot (`main` em #810)**

- Os canais de evento só recebem; “o canal nunca age no sistema externo” (ADR 0020). O turno é tratado como automação (mandato, ADR 0021) e o que chega é conteúdo de fora (ADR 0022). Código em `server/event-channels/`.
- Não há saída à pessoa fora do sino, do banner e do e-mail.
- A pessoa exige e-mail único e não tem telefone nem identificador de mensageiro (`server/identity/db.ts`). O e-mail já é confirmado por código (`server/identity/challenges.ts`, 6 dígitos, 10 minutos).
- Não há público para grupo de mensageiro (`server/audience.ts`).
- O limite de conversas simultâneas por bot no código ainda é 16; a decisão de 20 (linha única, R6 Q5) não foi aplicada.

**WAHA** (`devlikeapro/waha`, Apache-2.0)

- Várias sessões por instância; três motores: com navegador (padrão), Baileys e um binário em Go, que fala gRPC por socket e depende de biblioteca GPL-3.0.
- QR Code e código de pareamento; identificadores `@c.us`, `@g.us` e `@lid`; mídia apagada em 180 s por padrão.
- A documentação recomenda só responder, marcar como lida e mostrar “digitando” antes de enviar, pausas de 30 a 60 s e no máximo 4 mensagens por contato por hora. Poucas denúncias bastam para banir.

**Baileys** (MIT, 7.3.1 em 2026-12-25)

- Roda no processo Node, sem navegador. Só guarda a sessão; mensagens e contatos são da aplicação. Um único socket por número. A sessão é chave privada.
- Recomenda chavear por `@lid`, de onde não se obtém o telefone.
- Doze avisos de segurança corrigidos em dezembro de 2026: fixar a versão e acompanhar.

**WhatsApp Cloud API (oficial)**

- Grupos: só os criados pela API, até 8 participantes, com conta comercial oficial. Não entra em grupo existente. Sem enquete.
- Fora da janela de 24 horas, só modelo aprovado. Cobrança por mensagem entregue; resposta livre cobrada desde 2026-10-01, com 1.000 grátis por número por mês.
- Entrega por webhook em HTTPS público com certificado válido; reenvio por até 7 dias.
- O telefone pode não vir: a chave estável é o identificador por empresa (BSUID).
- Os termos (cláusula 4.7) proíbem provedores de IA cuja função principal é a IA; o Brasil está liberado desde 2026-03-11, com cobrança. O enquadramento do DmzBot é avaliação jurídica do usuário.
- Não confirmado: tabela de preços do Brasil; menções e reações em grupo.

**Telegram Bot API**

- `getUpdates` dispensa endereço público. O bot não inicia conversa; o vínculo usa o link `?start=`. Em grupo, o modo de privacidade limita o que o bot vê; administrador vê tudo.
- Cerca de 1 mensagem por segundo por conversa e 20 por minuto por grupo; arquivos de 20 MB na entrada e 50 MB na saída.

## Decisões

Perguntas substituídas no caminho (Q3, Q4, Q6, Q8, Q10, Q11, Q14 e Q23) não aparecem: vale a que as substituiu.

### Usos e alcance

| Q | Decisão |
| --- | --- |
| Q1 | Quatro usos: conversa com o bot pessoal, conversa com bot da organização, grupo e aviso do bot para a pessoa. A conversa direta vem primeiro. |
| Q5 | Nada pessoal do dono (memória, ferramentas) aparece em grupo, mesmo a pedido dele ali; o bot oferece continuar no privado. |
| Q7 | Só WAHA e Telegram Bot API como referência; nenhum outro gateway. Escolha do usuário. |
| Q12 | Sim, não e perguntas simples são respondidos no mensageiro; revisão de conteúdo vai por link à web. |
| Q13 | Primeira entrega: recebe texto, imagem, documento e áudio transcrito; envia texto, imagem, documento e voz. |
| Q16 | Tudo o que o WAHA cobre entra no desenho, em duas levas: conversa, grupos, mídia, reações, enquetes e contatos; depois presença, etiquetas, status e canais do WhatsApp. |

### Módulo e modos de conexão

| Q | Decisão |
| --- | --- |
| Q15 | Um módulo de canais dentro do servidor, sem processo nem painel à parte, com interface única e três conexões: WhatsApp via QR Code, WhatsApp API oficial e Telegram. Cada conexão declara o que consegue fazer. O nome WAHA não aparece no produto. |
| Q17 | Cada número de WhatsApp usa um modo só, escolhido ao conectar. |
| Q28 | O modo QR Code nasce sobre o Baileys, com as regras do WAHA reescritas por cima (sessão, pareamento, reconexão, deduplicação, mídia, fila). Versão fixada. Um número descartável do usuário valida o motor. |
| Q29 | Os modos não são equivalentes e o Studio mostra só o que cada um faz: QR Code para grupos existentes, acompanhar grupo, menções, enquetes e presença; API oficial para iniciar conversa com modelo aprovado, botões oficiais e volume. |
| Q30 | O modo oficial entra no desenho; o enquadramento na regra de IA da Meta é avaliação do usuário e fica registrado como risco na especificação. |
| Q32 | O modo oficial só existe em instalação com endereço HTTPS público. QR Code e Telegram (por `getUpdates`) funcionam sem ele. |
| Q33 | Proteção do número no QR Code, com padrões ajustáveis pelo administrador: lida e “digitando” antes de enviar, 30 a 60 s entre mensagens, 4 por contato por hora, limite diário de contatos novos e aquecimento de número novo. |

### Pessoas e identidade

| Q | Decisão |
| --- | --- |
| Q9 | Todo usuário tem e-mail verificado; o mensageiro é um vínculo a mais na conta. Escolha do usuário: “vai ser sempre obrigatório um usuário está vinculado a um e-mail verificado”. |
| Q31 | O vínculo é guardado pelo identificador oculto de cada canal, com o telefone como dado auxiliar. A pessoa confirma por código de 6 dígitos, ou o administrador vincula à mão no Studio. |
| Q21 | Quem não é usuário é contato externo: destino e origem de mensagem, sem conta e sem acesso. Para virar usuário passa pelo convite e pelo e-mail. |

### Grupos

| Q | Decisão |
| --- | --- |
| Q18 | Três modos por grupo: Chamado (só lê e responde quando mencionado; é o padrão), Acompanha (lê tudo como contexto do grupo e só fala quando chamado) e Atua (lê tudo e fala por iniciativa, conforme as instruções). O que o bot lê fica na linha isolada daquele grupo. |
| Q19 | Liga o bot ao grupo e escolhe o modo: o administrador, para bot da organização; o dono, para bot pessoal. Em Acompanha e Atua o bot se apresenta ao entrar e diz que lê as mensagens. |
| Q35 | Grupo novo aparece no Studio como nó pendente; ninguém lê nem responde nele até alguém decidir. |

### Envio a terceiros

| Q | Decisão |
| --- | --- |
| Q20 | Escrever a terceiros é permissão da ligação. No bot da organização vale o mandato, e a mensagem diz em nome de quem o bot fala. |
| Q22 | A resposta do terceiro cai numa linha isolada por contato; o bot avisa quem pediu. O terceiro não alcança memória nem ferramentas do dono. |

### Vários canais e permissões

| Q | Decisão |
| --- | --- |
| Q2 | Número de WhatsApp e bot do Telegram são recursos de canal, da organização ou do dono de um bot pessoal. |
| Q24 | Canal e bot ligam-se muitos para muitos. |
| Q25 | Em canal compartilhado atende, nesta ordem: o bot a que a conversa ou o grupo foi atribuído; o bot mencionado pelo nome; o bot padrão do canal. Todo canal tem bot padrão. |
| Q26 | A ligação bot × canal tem seis permissões: responder em conversa direta, iniciar conversa com usuário, escrever a contato externo, participar de grupos (com o modo de cada um), mídia e administrar grupo. Há perfis prontos como atalho, com ajuste fino por baixo. Só “responder em conversa direta” nasce ligada. |
| Q27 | O administrador cadastra canais e concede permissões; o dono de bot pessoal conecta canal próprio, que não serve a bots de outras pessoas. |
| Q39 | O bot pessoal usa número próprio, não o número pessoal do dono; este fica como possibilidade futura, com grilling próprio. Escolha do usuário sobre a apresentação: “como ele vai se apresentar ou não, quem vai definir é o usuário na interação com o próprio bot”. |
| Q40 | No canal próprio, o bot pessoal nasce com todas as permissões, menos administrar grupo. |
| Q41 | O administrador define se os usuários podem conectar canais pessoais; pode proibir ou restringir ao Telegram. O padrão é permitir. |

### No Studio

| Q | Decisão |
| --- | --- |
| Premissa | Toda configuração de canal acontece no Studio, com os gestos já aprovados. Modal pode abrir quando a configuração pede espaço (ver o [grilling do Studio](../2026-12-27-85-studio/grilling.md), D10). |
| Q34 | Canal da organização fica na empresa ou no setor que o usa; canal pessoal, sob o bot do dono. |
| Q36 | Canal que cai tenta reconectar sozinho; se não consegue, é banido ou entra em trava, o nó muda de estado e o administrador é avisado no Studio e pelo bot dele. |
| Q37 | Mensageiros e canais de evento formam a família “Canais”, com dois tipos (conversa e evento), o mesmo gesto de ligação e a mesma leitura de estado. O canal de evento continua só recebendo (ADR 0020). |
| Q38 | A ligação de mensageiro aceita gatilhos (palavra num grupo acompanhado, pessoa nova no grupo, canal que caiu). O turno de gatilho segue a regra dos eventos, com mandato, não a de conversa. |

## Escolhas técnicas, do agente

- A conversa por mensageiro tem caminho próprio, com ADR nova para a saída; a ADR 0020 fica.
- Deduplicação de entrada e recuperação do que chegou enquanto o servidor estava fora.
- O servidor MCP do WAHA não é usado.
- Para depois: streaming de rascunho e tópicos no Telegram, Telegram Business, chamadas.

## Divisão em mudanças

| Parte | Mudança | Conteúdo |
| --- | --- | --- |
| C1 | [2026-12-27-84](../../../docs/changes/registro/2026-12-27-84.md) | Núcleo: cadastro de canais, ligação e permissões, vínculo, contato externo, roteamento, saída. |
| C2 | [2026-12-27-94](../../../docs/changes/registro/2026-12-27-94.md) | Telegram. |
| C3 | [2026-12-27-95](../../../docs/changes/registro/2026-12-27-95.md) | WhatsApp via QR Code: conversa direta e mídia. |
| C4 | [2026-12-27-96](../../../docs/changes/registro/2026-12-27-96.md) | Grupos nos três modos. |
| C5 | [2026-12-27-97](../../../docs/changes/registro/2026-12-27-97.md) | Envio a terceiros e avisos do bot. |
| C6 | [2026-12-27-98](../../../docs/changes/registro/2026-12-27-98.md) | WhatsApp API oficial. |
| C7 | [2026-12-27-99](../../../docs/changes/registro/2026-12-27-99.md) | Gatilhos e canais de evento na família “Canais”. |
| C8 | a abrir | Segunda leva: presença, etiquetas, status e canais do WhatsApp. |

## Roadmap

Duas trilhas em paralelo, servidor e tela, e uma terceira de correções.

| Fase | Servidor | Tela |
| --- | --- | --- |
| 1 | 82, depois 81 | 85 |
| 2 | C1 (84) | 86 |
| 3 | C2 (94), depois C3 (95) | 87 e 89 |
| 4 | C4 (96) e C5 (97) | 88 e 90 |
| 5 | C6 (98) e C7 (99) | 91 |
| 6 | C8 e 92 | |

- A 82 vem antes de tudo: demandas, canais e grupos dependem da chave de isolamento.
- Telegram antes do WhatsApp: valida o módulo sem risco de banimento.
- Linguagem natural (91) por último: opera sobre todos os nós.
- Terceira trilha, desde a fase 1: as correções 57 a 77, liberadas pelo usuário, e a [2026-12-27-93](../../../docs/changes/registro/2026-12-27-93.md).

Substitui a ordem da Q18 do grilling do Studio e a da R6 Q6 do grilling da linha única.

## Confirmação

2026-12-27. Ao resumo do entendimento, à proposta de roadmap e ao pedido de liberar as mudanças 57 a 77, o usuário respondeu: “Todas as recomendações”. A confirmação é do entendimento e da ordem; cada feature tem especificação e plano próprios, com o sim do usuário.

## Lacunas fechadas depois da confirmação

2026-12-27. O usuário perguntou: “tem alguma funcionalidade, alguma lacuna ou melhoria que você enxerga?”. Às doze abaixo respondeu: “todas as recomendações.”

| Nº | Decisão | Onde entra |
| --- | --- | --- |
| L1 | Em grupo, o bot só executa ações a pedido de usuário vinculado e com permissão; dos demais, só conversa. | C4 (96) |
| L2 | O que vem de grupo ou de contato externo só grava na linha daquele grupo ou contato; nunca vira memória pessoal nem skill aprendida. | 82 e C1 (84) |
| L3 | Lista de bloqueio por canal: quem pede para não receber mais mensagens não recebe de nenhum bot daquele canal. Alimentada pelo pedido da pessoa e pelo administrador. | C1 (84) e C5 (97) |
| L4 | A sessão do QR Code é chave privada: fica no cofre, fora de backup em claro e de log. | C3 (95) |
| L5 | A mesma pessoa pela web e pelo mensageiro fala na mesma linha; o bot responde por onde veio a última mensagem e a web mostra tudo. | 82 e C1 (84) |
| L6 | Cada pessoa define canal preferido e horário de silêncio; fora dele o aviso espera. | 81 e C5 (97) |
| L7 | Grupo acompanhado é lido em lotes, por tempo ou quantidade; o bot responde na hora só quando chamado. | C4 (96) |
| L8 | Em número compartilhado por vários bots, o bot assina com o nome dele. | C1 (84) |
| L9 | Quem tem permissão de operador assume e devolve a linha pelo Studio; enquanto assume, o bot só observa. | 82 e C1 (84) |
| L10 | Canal simulado, usado nos testes e disponível no Studio como conversa de teste. | C1 (84) |
| L11 | Substituir um número perdido: o novo herda ligações e permissões; os vínculos das pessoas são reconfirmados. | C3 (95) |
| L12 | Toda mudança de estrutura fica registrada com autor e pode ser desfeita, uma a uma. | 88 |

Dois ajustes que o agente resolve nas especificações: aplicar o limite de 20 conversas simultâneas por bot já decidido (linha única, R6 Q5; o código tem 16), na 82; e os modelos de mensagem aprovados como item do nó do canal oficial, na C6 (98).

## Premissa “No UI” para o bot pessoal

2026-12-27. O usuário: “qualquer tipo de configuração que o usuário com bot pessoal deve fazer sempre deve ser por meio de interação com o bot, seguindo a premissa No UI.”

| Nº | Decisão |
| --- | --- |
| N1 | As preferências do bot pessoal são definidas pelo dono conversando com o bot, sem tela. O Studio mostra a ele o bot e o que o bot tem. |
| N2 | São preferências, pela conversa: como o bot se apresenta a terceiros (Q39), canal preferido e horário de silêncio (L6), e o que mais for jeito de o bot agir para o dono. |
| N3 | Toda configuração de canal é feita no Studio, pela interface web, por quem tem permissão; nunca pela conversa. Inclui: conectar um WhatsApp ou um Telegram próprio (Q27, Q39, Q41), vincular número (Q31), ligar o bot a grupo e escolher o modo (Q19), e toda concessão de permissão. |
| N4 | Cada mudança que cria uma preferência entrega junto a operação que o bot executa; não espera a S7 ([2026-12-27-91](../../../docs/changes/registro/2026-12-27-91.md)). Interpretação do agente. |

Correção do usuário no mesmo dia, a uma primeira leitura do agente que levava a conexão de canais para a conversa: “Conectar um WhatsApp ou um Telegram próprio sempre vai ser feito por meio de quem tem permissão para fazer isso, que é pela interface web. Mas quando eu digo o usuário com o bot pessoal configurar, eu falo a respeito de preferências sobre bots pessoais. Como o bot se apresenta a terceiros.” E em seguida: “configurações do canal sempre tem que ser feita por quem tem permissão e pela interface web no DMZ Studio.”

Confirma a regra de 2026-12-24 de que a conexão entre agentes de pessoas é feita só pelo agente.

## Perguntas ao dono das correções 70 a 75

2026-12-27. Às seis perguntas dos registros e à auditoria das ferramentas do bot, o usuário respondeu: “Vamos prosseguir com todas as recomendações”. As decisões estão no registro de cada mudança ([70](../../../docs/changes/registro/2026-12-27-70.md) a [75](../../../docs/changes/registro/2026-12-27-75.md)). A auditoria do que o próprio bot muda pelas ferramentas, que ficou fora da [2026-12-27-63](../../../docs/changes/registro/2026-12-27-63.md), é tratada junto da [2026-12-27-82](../../../docs/changes/registro/2026-12-27-82.md).

## Coerência entre as decisões

2026-12-27. O usuário pediu: “analise se tem alguma lacuna, alguma divergência, incoerência com os planos, as decisões ou as specs a respeito que possa prejudicar a experiência do usuário, a qualidade das respostas do modelo, dos agentes, dos bots.” Aos doze pontos abaixo respondeu: “Todas recomendações”.

| Nº | Decisão | Corrige | Onde entra |
| --- | --- | --- | --- |
| I1 | Os limites de proteção do número valem só para mensagem que o bot inicia. Resposta a quem escreveu sai na hora, com “digitando” proporcional ao tamanho. | Q33 | C3 (95) |
| I2 | O que o bot fez pode virar procedimento, com a guarda que barra dados da chave. O que alguém de fora disse nunca vira instrução, memória nem skill. | L2 frente à R4 Q5 da linha única | 82 |
| I3 | O convite da pessoa vai por e-mail, com um link que abre a conversa no mensageiro; quem escreve primeiro é a pessoa. | Q16 do Studio (confirmação respondendo à primeira mensagem do bot) | C1 (84) e 90 |
| I4 | Desconhecido que escreve ao bot pessoal: o bot recebe, anota o recado e avisa o dono, sem agir e sem dar acesso. | R4 Q7 da linha única (recusar) | C5 (97) |
| I5 | Cada turno informa ao bot o canal de destino e o que ele suporta; o que não cabe vira anexo ou link para a web. | lacuna | 82 (gancho) e C1 (84) |
| I6 | Em número compartilhado, uma conversa direta tem um bot dono por vez; passar para outro é transferência explícita, com resumo. | Q25 | C1 (84) |
| I7 | A resposta de conversa não entra na fila das 20 sessões. Quando o trabalho tem de esperar, a pessoa recebe na hora um aviso de recebimento. | R6 Q5 da linha única | 82 |
| I8 | No mensageiro, uma pergunta pendente por vez em cada conversa; a seguinte espera a resposta. | Q12 | C1 (84) |
| I9 | No canal oficial, um modelo genérico de pendência para lembrar a pessoa fora da janela de 24 horas; o conteúdo vem depois que ela responde. | lacuna | C6 (98) |
| I10 | O nó de canal e o modal de conexão entram na fase 3, com o Telegram. A fase 5 fica com gatilhos e a migração dos canais de evento. | roadmap | 87 e C2 (94); C7 (99) |
| I11 | A 82 fica pronta no servidor antes, mas a linha única é entregue ao usuário junto com a 86. | roadmap | 82 e 86 |
| I12 | O quadro de demandas e a linha de operação são visões do Studio, declaradas na 87. | absorção da 83 | 87 |

Resolvidos nas specs, sem decisão: no Studio, “equipe” ou “setor” para o agrupamento de bots e “grupo” só para o de conversa; a frente usa o modelo do bot; o áudio do mensageiro é convertido antes da transcrição.

Aberto, sem recomendação: por quanto tempo guardar o que o bot lê de pessoas de fora num grupo em modo Acompanha. Decidir antes da C4 (96).
