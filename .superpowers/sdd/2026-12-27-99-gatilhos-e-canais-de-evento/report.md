# 2026-12-27-99 — relatório

## Estado em 2026-12-31

Entregue na branch da mudança, sem prova real. Gatilhos de palavra, de pessoa nova e de canal caído, do acontecimento ao trabalho, com mandato; canal de evento como nó no Studio. Os três exemplos da spec rodam de ponta a ponta com motor falso.

**Limites.**

- Palavra e pessoa nova não ligam em servidor nenhum enquanto a linha única (`features.singleLine`) estiver desligada. Os modos em que o bot lê o grupo foram ligados em 01/01 (`WHOLE_READS`, 96), só com o canal simulado no registro.
- No WhatsApp, o bot sabe que alguém entrou no grupo e quantos entraram, mas não o nome. No exemplo da turma, ele não consegue escrever os nomes na planilha por esse canal.
- Nota de voz dita num grupo não dispara gatilho de palavra, diga o que disser (decidido).
- Bloqueio de outro dia a quem hoje entra por outro identificador pode não ser reconhecido (ledger, P13).
- Canal de evento: o histórico é gravado depois da mudança e pode faltar uma linha para desfazer.
- Sem a linha única, ninguém lê a conversa do trabalho de “canal caiu”.

**Três defeitos achados pelos testes de queda forçada, consertados.** Com o servidor morto no meio, um canal recusado podia avisar ou acordar de novo, ou não acordar; a sessão do trabalho do gatilho podia ficar aberta depois de o trabalho acabar; e, morto entre o fim de um trabalho e a gravação da fila, o servidor abria outra conversa, que falhava, e avisava falha de um trabalho que deu certo. O trabalho de grupo é provado com o servidor morto em seis gravações do caminho, no canal simulado.

**Limite do último conserto.** A queda forçada foi provada no fim que chega por um turno; o fim por cancelamento ou por falha antes do turno não foi derrubado no meio.

## Provado depois da junção (2027-01-01)

Com motor falso e serviços falsos; nada de serviço real.

- **WhatsApp por QR Code falso:** palavra num grupo que Acompanha, as quatro pessoas novas num grupo que Atua, o canal caído há mais de dez minutos e o canal desligado pelo serviço (`server/messenger-triggers-whatsapp*.e2e.test.ts`). O prazo de dez minutos foi encurtado para cinco segundos só no processo de teste (`outage-soon-hooks.mjs`). Os grupos do conector seguem desligados no registro; o teste monta o conector à parte.
- **Voz:** a nota de voz com a palavra não acorda ninguém nem é transcrita; a mesma palavra escrita acorda um trabalho.
- **Tela, em português:** os gatilhos de palavra e de pessoa nova feitos e ligados pela tela num grupo que Acompanha, e os dois disparam; o grupo que só responde quando chamado segue com a frase de sempre (`scripts/testing/studio-events-ui.e2e.test.ts`). `WHOLE_READS` ligado só no servidor do teste.

Os exemplos, que estavam num arquivo só de 39 minutos, ficaram em seis (`server/messenger-triggers*.e2e.test.ts`), com o preparo em `server/testing/messenger-triggers-groups.ts`: cada parte de testes no Linux do CI tem teto de 25 minutos e o vitest só divide por arquivo. Os 19 casos são os mesmos.

**Defeito achado e consertado:** pela tela não se criava gatilho de palavra nem de pessoa nova em grupo nenhum. O formulário comparava o código do modo com a palavra que a tela já tinha posto no lugar, e tratava todo grupo como “só responde quando chamado”. Em produção não aparecia, porque os modos que leem o grupo estavam então desligados. Não há outro lugar da web com a mesma troca.

## Decisões e respostas

Do usuário, em 2026-12-29 (“Prossiga com as recomendações das decisões pendentes”): o canal de evento segue configurável pela conversa (U1); só pessoa vinculada dispara por palavra (U2); as cópias seguem os 30 dias e o apagar grupo (U3); as anotações também saem (U5); a prova real é com o usuário presente (U4).

Do usuário, em 2026-12-31 (“Todas recomendações”), sobre as perguntas do preparo:

1. O trabalho de gatilho em grupo é sempre confinado.
2. O aviso de “canal caiu” não vence; só texto de grupo.
3. “Editar filtro” abre o editor no passo do filtro, sem sair do Studio.
4. Com a linha única desligada, palavra e pessoa nova não ligam, com aviso na tela.
5. A linha única pode ser ligada no servidor da prova, só nele.
6. Quem responde pelo gatilho lê a conversa de “canal caiu”, só leitura.
7. Os textos de espera e da confirmação, como nos catálogos.

Do Chefe, por delegação de 2026-12-31 (“Tome as decisões mais eficientes e que atendas os principios de projeto e do produto”), e do preparo (itens 12 a 26, confirmados pelo usuário com as recomendações): quem cria gatilho é quem administra o canal e edita o bot; pessoa nova só em grupo lido; o trabalho só fala em grupo que Atua, até 4 vezes por hora; freio de 3 por pessoa e 20 por grupo a cada 10 minutos; “canal voltou” não é gatilho; webhook simples e evento de aplicativo ficam fora da família “Canais”. As demais decisões de execução estão no ledger.

## Roteiro da prova U4 (para o usuário rodar)

Prova com serviço e modelo reais, rodada pelo usuário. Nada aqui foi executado. Só serve dado inventado e grupo criado para o teste. O token do Telegram e o pareamento do WhatsApp são digitados por você, na tela, e não vão ao chat.

### Antes de começar

A prova só começa quando as quatro condições valem no servidor de prova. Sem alguma, os passos que dependem dela ficam sem prova.

| Condição | Quem a cumpre | Sem ela |
| --- | --- | --- |
| Modos “Acompanha” e “Atua” liberados (mudança 96) | entra com a 96 | a tela diz “Ainda não disponível”; os passos 2 a 5 não rodam |
| Linha única ligada (`features.singleLine`) | você autoriza, só naquele servidor | gatilho de palavra e de pessoa nova não liga |
| WhatsApp por QR code registrado (mudanças 94 e 95) | entra com elas | o passo 6 não roda |
| Um bot com um motor que confina e uma conexão de teste (por exemplo, uma planilha só para isto) | você | o gatilho fica “Esperando” |

Tenha dois telefones ou contas: a sua, vinculada à sua pessoa no DmzBot, e uma sem vínculo.

### 1. Preparar o canal do Telegram

1. No Studio, “Novo canal”, Telegram. Ligue o bot, marque “Participar de grupos” na ligação e conecte com o token.
2. Crie um grupo de teste, acrescente o bot e **torne-o administrador**.
3. No Studio, no grupo, “Autorizar…”: modo **Acompanha**, o seu bot, a conexão de teste como “Só age”.
4. Vincule a sua conta do mensageiro à sua pessoa.

**Esperado:** o grupo aparece “Ativo” e recebe a apresentação do bot.

### 2. Palavra (Acompanha)

1. Na ligação, “Adicionar gatilho”: “alguém escreve uma palavra”, palavra `vazamento`, o grupo, instrução “registre uma ocorrência na conexão de teste com o que foi escrito”.
2. Ligue o gatilho. Autorize as ações que ele precisa para registrar.
3. Leia a confirmação: ela diz que em grupo o bot trabalha sem arquivos, comandos, navegador, busca e repasse.
4. Da sua conta, escreva no grupo `vazamento no 302`.
5. Da conta sem vínculo, escreva `vazamento no 101`.
6. Da sua conta, escreva uma frase sem a palavra.

**Esperado:** uma ocorrência só, a do 302. Nada escrito no grupo pelo bot. Em Automações, o gatilho com um disparo. A conta sem vínculo não dispara.

### 3. Pessoa nova (Atua)

1. No grupo, “Mudar…”: modo **Atua**, conexão “Lê e age”.
2. Gatilho “alguém entra no grupo”, instrução “acrescente os nomes na conexão de teste e dê as boas-vindas no grupo”. Autorize também “Enviar e pagar”.
3. Acrescente duas ou mais pessoas com menos de dois minutos entre elas.

**Esperado:** cerca de dois minutos depois, um trabalho só, com todos os nomes, e uma mensagem de boas-vindas. Acrescente mais uma pessoa depois: sai outro trabalho, e ele também pode falar.

### 4. Bot sem ser administrador

Tire o cargo de administrador do bot e repita a entrada de uma pessoa e a palavra.

**Anote:** o que disparou e o que a tela disse. Em grupo grande, o Telegram pode não avisar entradas a quem não é administrador.

### 5. Silêncio e prazo visíveis

1. Peça silêncio no grupo e repita a entrada: o bot não fala.
2. No Studio, “Apagar grupo…”.

**Esperado:** o grupo sai da lista, o gatilho fica “Esperando” sem grupo, e a conversa do trabalho some.

### 6. WhatsApp

Repita os passos 1 a 3 com o WhatsApp: leia o QR code com o número de teste. Entre no grupo também uma pessoa bloqueada por um administrador.

**Esperado:** o mesmo dos passos 2 e 3, e a pessoa bloqueada não dispara. Limite conhecido: um bloqueio de outro dia, de alguém que então só era conhecido pelo telefone, pode não ser reconhecido.

### 7. Canal que caiu

1. Gatilho “este canal cai”, instrução “abra uma tarefa na conexão de teste”. Ligue.
2. Desligue o telefone do WhatsApp da internet (ou retire o aparelho conectado) e espere dez minutos.

**Esperado:** o aviso de sempre a quem administra o canal e, uma vez só, a tarefa. Ao religar, nada novo dispara.

### O que mandar de volta

Para cada passo: passou ou não, a hora, e a captura da tela quando não passou. Não mande token, número de telefone nem o conteúdo de conversa de pessoa real.
