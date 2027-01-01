# Spec — Canais C1: núcleo do módulo de canais (2026-12-27-84)

**Aprovada pelo Chefe em 2026-12-27, por [delegação do usuário](../../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).** As duas reservas da aprovação, D8 (“apagar contato”, exclusão de dados) e D9 (`ffmpeg`, dependência nova), foram respondidas no mesmo dia.

Mudança [2026-12-27-84](../../../changes/registro/2026-12-27-84.md). ADR: [0035](../../../architecture/decisions/0035-conversa-por-mensageiro-e-caminho-de-saida.md), aceita. Plano: [2026-12-27-nucleo-do-modulo-de-canais](../plans/2026-12-27-nucleo-do-modulo-de-canais.md).

Decisões, citadas pelo número: [grilling dos canais](../../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) (Q, L, N e I, sem prefixo), [grilling da linha única](../../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) (LU) e [grilling do Studio](../../../../.superpowers/sdd/2026-12-27-85-studio/grilling.md) (ST). Contratos usados sem redefinir: a [spec da 82](../../servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md) (linhas, operador, destino da resposta) e a [spec da 85](../../servidor-e-conversas/specs/2026-12-27-leitura-unica-da-estrutura.md) (leitura e operações do Studio).

## Decisões tomadas na aprovação

O grilling não respondia a estes pontos. Em 2026-12-27 o Chefe decidiu D1 a D7 pela recomendação, por delegação do usuário. D8 e D9 ficaram para o usuário. **Citação** da resposta (2026-12-27, repassada pelo Chefe): “Em relação às minhas decisões pendentes, prossiga com as decisões mais eficientes.” Ela vale para as decisões pendentes em geral e não cita a D8 nem a D9: o Chefe aplicou às duas a recomendação que havia apresentado, com um ajuste na D9.

| Nº | Pergunta | Decisão | Estado |
| --- | --- | --- | --- |
| D1 | Trilha, migração e ADR | Trilha feature; tabelas novas no `identity.db` e um arquivo novo, só acréscimo; ADR 0035 aceita, com a exceção da N3 ao item 4.1 da ADR 0014. | decidido |
| D2 | Quem é “o administrador” da Q27 e da Q41? | `connectors.manage` cadastra canal da organização, liga bots, bloqueia contato e define a política da Q41. `connections.own` conecta canal pessoal. O responsável por um grupo vê os canais do grupo e não os muda, como nos recursos da empresa (ADR 0025, item 5). | decidido |
| D3 | O bot pessoal de cada um pode atender num canal da organização? | Sim, por uma ligação só, “o bot pessoal de quem escreve”, que o administrador cria. Cada pessoa vinculada fala com o próprio bot; ninguém alcança o de outra. Sem isso, cada pessoa precisaria de um número próprio. | decidido |
| D4 | Pelo mensageiro, a pessoa vinculada usa permissões administrativas? | Não. Age com a própria autoridade, menos as permissões que na web exigem código por e-mail no login; para essas, o bot manda o link da web. A exceção é `bots.trust`, que não administra nada: sem ela, o bot de quem a tem pediria confirmação a cada comando. Quem pega o celular desbloqueado não administra o servidor. | decidido |
| D5 | O que o bot da organização pode fazer a pedido de um contato externo? | O que o mandato da ligação permitir (ADR 0021), em nome de quem ligou. A ligação nasce recusando desconhecidos (LU R4 Q7); para aceitar, escolhe-se o mandato, com “Só ler e responder” já marcado. | decidido |
| D6 | Quem passa a conversa a outro bot (I6)? | A pessoa, pedindo; o bot que atende, quando as instruções dele mandam; o operador, na web. Só vai a bot ligado ao mesmo canal e que a pessoa pode usar. Do bot pessoal para outro, o resumo só vai com o sim dela. | decidido |
| D7 | Quem pediu para não receber mais (L3) volta a ter resposta se escrever? | Sim: o pedido da pessoa corta tudo o que o bot inicia, e o bot responde se ela escrever de novo. O bloqueio feito pelo administrador corta os dois lados. | decidido |
| D8 | Por quanto tempo fica a conversa com contato externo? | Sem prazo automático, como as demais conversas, e com “apagar contato” para o administrador, que apaga conversa, notas e identificador depois de uma confirmação. O prazo de grupo segue aberto até a C4. | decidido |
| D9 | Com que o servidor converte áudio? | Com `ffmpeg` na imagem do servidor, dependência de sistema nova, e só quando é preciso. Na entrada, o áudio chega em Ogg/Opus: se o transcritor configurado aceita esse formato, o servidor envia sem converter; se não, converte. Na saída como nota de voz, converte sempre. Sem `ffmpeg`, o áudio que precisaria de conversão entra e sai como arquivo, sem transcrição. | decidido |

**Emenda à D4 (usuário, 2026-12-27).** Pergunta apresentada pelo Chefe: “A. A automação alterada pelo mensageiro roda com o corte de permissões até a pessoa confirmar na web (recomendo). B. Recusar essa mudança pelo mensageiro. C. Deixar como está.” Resposta, a esta e a outras duas perguntas apresentadas juntas: “Prossiga com as recomendações.” Vale a A: a automação criada ou alterada pelo canal, ou por uma linha aberta por evento de fora, roda com o corte da D4 até o autor confirmar ou salvar na web. A tela de Automações mostra “Aguardando confirmação” e o botão “Confirmar instruções”. Regra completa na emenda de 2026-12-27 da [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md).

## Objetivo e experiência

**Problema.** Um bot só conversa pela web. Não há número de mensageiro cadastrado, nem vínculo entre a pessoa e o identificador dela, nem saída para fora do servidor. O canal de evento só recebe (ADR 0020).

**Resultado.** Um módulo do servidor em que se cadastram canais, se ligam bots a eles com permissões e se vinculam pessoas. Quem escreve por um mensageiro é atendido pelo bot certo, na linha certa, e recebe a resposta por onde escreveu.

**Três exemplos, de processos diferentes.**

- *Pessoa e o bot dela.* Lia abre o link do convite no Telegram e escreve. O bot pessoal responde ali. À tarde ela abre a web e a conversa inteira está lá; escreve pela web, e a resposta sai na web (L5).
- *Compras.* Um número atende por dois bots, Cotações e Entregas. Um fornecedor sem conta escreve; atende o bot padrão. Ele pergunta de um frete, e o bot passa a conversa a Entregas, que recebe um resumo e assina com o próprio nome (Q25, I6, L8).
- *Manutenção.* Um técnico vinculado escreve “parou a prensa 3”. O bot pergunta se abre a ordem; o técnico responde “sim” (Q12). A segunda pergunta só chega depois dessa resposta (I8).

**Critérios de sucesso.**

1. Os três exemplos rodam de ponta a ponta no canal simulado, com motor falso.
2. As conexões 94, 95 e 98 entram com um arquivo de conexão e um registro, sem mudar o núcleo. Um teste com três perfis de capacidade prova.
3. Nenhum byte sai sem passar pela saída única, que confere permissão, bloqueio e dono na hora de enviar.
4. Nenhum identificador, telefone, nome ou segredo aparece em claro em arquivo, log, auditoria ou endereço.
5. Mensagem recebida não se perde nem se repete com o servidor caindo no meio.
6. Nenhum caminho da conversa muda configuração de canal (N3).

## Escopo

**Entra:** cadastro de canais; a interface de conexão; ligação bot × canal, seis permissões e perfis; vínculo da pessoa, com e-mail provado; contato externo; quem atende, dono e transferência; bloqueio; assinatura; uma pergunta por vez; destino da resposta e conversão; saída única; aviso de recebimento; resposta do operador; mídia; canal simulado; leitor e operações de canal no Studio, no servidor.

**Fica fora:**

| O quê | Onde |
| --- | --- |
| as três conexões reais | [94](../../../changes/registro/2026-12-27-94.md), [95](../../../changes/registro/2026-12-27-95.md), [98](../../../changes/registro/2026-12-27-98.md) |
| ler e responder em grupo (Q18, Q19, L1, L7); aqui o grupo só aparece pendente (Q35) | [96](../../../changes/registro/2026-12-27-96.md) |
| bot que escreve primeiro (Q20, Q22, L6) e recado de desconhecido ao bot pessoal (I4); aqui ele é recusado | [97](../../../changes/registro/2026-12-27-97.md) |
| gatilhos e a família “Canais” com os de evento (Q37, Q38) | [99](../../../changes/registro/2026-12-27-99.md) |
| nó, modal de conexão e tela da conversa de teste | [87](../../../changes/registro/2026-12-27-87.md); pessoas com os canais delas, [90](../../../changes/registro/2026-12-27-90.md) |
| número pessoal do dono (Q39), presença, etiquetas, status | depois, com grilling ou mudança própria |

A C1 não cria preferência de bot pessoal; a de como ele se apresenta a terceiros (Q39, N2) nasce com o envio a terceiros, na 97, junto com a operação dela (N4).

**Quando aparece.** Sem conexão real, só o canal simulado existe. Nada muda para quem usa a web.

## Design

### 1. O módulo (Q15)

`server/messengers/` é um módulo do servidor, sem processo nem painel à parte. No código o nome é **mensageiro** (`messenger`), porque `channel` já nomeia as salas (`server/routes/channels.ts`) e os canais de evento (`server/event-channels/`), que não mudam. Na tela e no Studio é “canal”.

| Parte | Responde por |
| --- | --- |
| cadastro | canais, ligações, permissões, política |
| conexões | abrir, manter e religar cada canal; pareamento; segredo |
| entrada | gravar, tirar repetidas, ordenar, identificar quem escreve, achar quem atende |
| entrega | levar a mensagem à linha e ao turno, por funções que já existem |
| saída | tudo o que sai, por uma fila só |
| perguntas | uma pendente por conversa |

Um **canal** tem: tipo, nome, lugar, bot padrão, estado, revisão e quem cadastrou. O lugar é a empresa, um grupo ou o bot pessoal de uma pessoa (Q2, Q34). Um número usa um modo só, porque o tipo não muda depois de criado (Q17).

### 2. A interface de conexão (Q15, Q29)

Cada conexão é uma entrada de registro: declara o que consegue e sabe abrir. O núcleo decide pela declaração, nunca pelo tipo; um teste recusa comparação com o nome de um tipo fora da pasta da conexão.

```ts
interface MessengerDriver {
  kind: string;                       // "simulated"; depois "telegram", "whatsapp-qr", "whatsapp-cloud"
  can: MessengerAbilities;
  setup: SetupField[];                // o que a tela pede; campo secreto vai selado
  identitySpace(channel: MessengerRef): string;   // onde o identificador de uma pessoa é único
  open(context: DriverContext): Promise<MessengerConnection>;
}
interface MessengerAbilities {
  starts: "free" | "template" | "never";        // o bot pode escrever primeiro?
  replyWindowMs: number | null;                 // 24 h na API oficial
  groups: "existing" | "created" | "none";
  groupReads: "all" | "mentioned" | "by-role";
  choices: number;                              // botões por pergunta; 0 = resposta em texto
  text: { max: number; style: "markdown" | "messenger" | "plain" };
  media: { in: MediaLimits; out: MediaLimits }; // bytes por imagem, documento, áudio, voz
  signals: { read: boolean; typing: boolean };
  extras: ("reactions" | "polls" | "contacts" | "edits")[];
  needsPublicAddress: boolean;                  // Q32
  sameIdOnRetry: boolean;                       // reenviar com o mesmo id não duplica
  opensBy: "start-link" | "text-link";          // como o link de convite chega
}
interface DriverContext {
  secrets: { read(name: string): Buffer | null; write(name: string, value: Buffer): void; clear(): void };
  cursor: { read(): string | null; write(value: string): void };
  receive(message: Incoming): Promise<void>;    // só resolve depois de gravado
  state(next: ConnectionState): void;
  pairing(step: PairingStep): void;             // QR, código de pareamento ou nada
  signal: AbortSignal;
}
interface MessengerConnection {
  send(message: Outgoing): Promise<Sent>;
  show(conversation: string, what: "read" | "typing"): Promise<void>;
  media(ref: string, to: MediaSink): Promise<void>;
  close(): Promise<void>;
}
type Sent =
  | { is: "sent"; id: string }
  | { is: "later"; afterMs: number }            // limite do serviço
  | { is: "refused"; why: "blocked" | "window" | "gone" | "too-large" | "unsupported" }
  | { is: "unknown" };                          // pode ter saído
```

`Incoming` leva: id da mensagem, hora, conversa (direta ou grupo), quem escreveu (identificador oculto, outros identificadores conhecidos, telefone e nome quando vêm), texto, mídia por referência, a que mensagem responde, escolha tocada, token de início, se foi encaminhada, se o bot foi mencionado e se saiu do próprio número por outro aparelho. Edição, exclusão, reação e entrada em grupo são tipos do mesmo envelope.

**O que o contrato ganhou depois.** O bloco acima é o que foi aprovado; o contrato em vigor é `server/messengers/driver.ts`. As conexões acrescentaram:

| Acréscimo | Para quê | Mudança |
| --- | --- | --- |
| `DriverContext.address(value)` e `MessengerRef.address` | a conexão conta o próprio endereço, de que o link de convite precisa | 94 |
| recusa `in-use`, ao lado de `banned`, `signed-out` e `credentials` | a credencial está certa, mas outro sistema já lê as mensagens da conta | 94 |
| `unsupported` na mensagem (`sticker`, `location`, `contact`, `poll`, `other`) | quem manda algo que a conexão não lê recebe um aviso, sem turno | 94 |
| `session`, `account`, recusa `unpaired`, estado `limited` e espera `paced` | sessão em muitas partes, troca de conta, pareamento que ninguém fez, conta que responde mas não inicia, e ritmo que protege a conta | 95 |
| `can.soundAlone` e `signOut` | som que sai sem texto ao lado; ao remover o canal, tirar do serviço o que ele guarda deste servidor | 95 |
| `risky` e `SetupField.limit` | o tipo que o serviço proíbe pede o aceite do risco a cada pareamento (`accept` em `…/connect`, recusado sem ele e gravado na auditoria); o limite de envio diz o padrão, o piso e o lado que afrouxa | 95 |
| `leave`, `groups`, `quoted` e os avisos `left`, `moved` e `group` | o que a conta é e pode em cada grupo | 96 |
| `find` e `mayResend` | achar quem tem um telefone; perguntar antes de entregar de novo o que o serviço pede | 97 |

Como as três conexões previstas cabem:

| | Telegram (94) | WhatsApp via QR Code (95) | WhatsApp API oficial (98) |
| --- | --- | --- | --- |
| Entrada | busca, com o ponto em `cursor` | um socket por número | chamada HTTPS; responde 200 depois de `receive` |
| Escreve primeiro | nunca; quem já escreveu ao bot pode receber outra (97) | livre, com a proteção da Q33 na conexão | só modelo, fora de 24 h |
| Segredo | token | sessão, regravada a cada mensagem (L4) | token e chave de assinatura |
| Grupo | existente; o que lê depende do papel do bot | existente, tudo | nenhum: a 98 não entrega grupo (O8) |
| Convite | link de início com token | link com texto pronto | link com texto pronto |

O ritmo de cada serviço (mensagens por segundo, pausas da Q33) é da conexão: ela devolve `later`. A proteção da Q33 só vale para o que o bot inicia (I1), por isso `Outgoing` diz se é resposta.

### 3. Estado e queda (Q36)

`off`, `connecting`, `pairing`, `on`, `down`, `refused`. A conexão que cai religa com espera crescente, de 1 s a 5 min. Dez minutos fora, ou uma recusa do serviço (banido, sessão encerrada, credencial inválida), mudam o estado e avisam uma vez quem cadastrou, na caixa de entrada do bot pessoal dele; se essa pessoa não está ativa, todos os que administram canais. Ao religar, o aviso se encerra sozinho.

O que chegou com o servidor fora é buscado pelo ponto guardado, na ordem. Várias mensagens da mesma conversa viram um turno só, cada uma com a hora dela.

### 4. Ligação, permissões e perfis (Q24, Q26, Q40)

Canal e bot ligam-se muitos para muitos. A ligação guarda o alvo (um bot, ou o bot pessoal de quem escreve, D3), as permissões, se aceita desconhecidos e o mandato para eles (D5).

| Permissão | Identificador | Usada na C1 |
| --- | --- | --- |
| responder em conversa direta | `reply-direct` | sim; a única que nasce ligada |
| iniciar conversa com usuário | `start-user` | conferida na saída; quem a usa é a 97 |
| escrever a contato externo | `write-contact` | idem |
| participar de grupos | `groups` | idem, 96; o modo é por grupo |
| mídia | `media` | sim, nos dois sentidos |
| administrar grupo | `manage-group` | nenhuma: fora da 96 (G14 da [spec dos grupos](2026-12-27-canais-em-grupo.md)); fica para mudança própria |

Perfis são atalhos que preenchem as permissões: *Só responder*, *Conversa com arquivos*, *Conversa e avisos*, *Tudo, menos administrar grupo*. O perfil não é guardado: a leitura o deduz das permissões e mostra “personalizado” quando nenhum bate. Assim os dois nunca discordam.

A permissão que a conexão não consegue cumprir aparece como indisponível, com o motivo (Q29), e a operação a recusa.

**Canal pessoal:** só se liga a bots do dono (Q27) e nasce ligado ao bot pessoal dele com tudo, menos administrar grupo (Q40). A política da Q41 (permitir, só Telegram, proibir) vale ao criar e ao conectar; um canal que ela passa a proibir é desligado, não apagado.

### 5. Pessoa e vínculo (Q9, Q31, I3, ST Q16)

O vínculo prende um identificador oculto a uma pessoa. É único por **espaço de identidade**, que a conexão declara: no Telegram, a mesma pessoa tem o mesmo identificador em todo bot, e um vínculo serve a todos os canais de Telegram da instalação. Um identificador pertence a uma pessoa só. Telefone e nome são auxiliares, selados, e nunca identificam sozinhos.

Três caminhos:

| Caminho | Passos |
| --- | --- |
| **pela web** | a pessoa escolhe o canal e recebe um código de 6 dígitos, por 10 minutos, e um link que abre o mensageiro com ele pronto. Ela envia. A web mostra o nome de quem enviou, e ela confirma ali. |
| **por convite** | quem administra o canal manda o convite por e-mail. O link abre a conversa com um token de 128 bits, de uso único, por 72 horas. A primeira mensagem deixa o vínculo **à espera do sim na web**; confirmado, ele prende e a conversa vai para o bot do convite. |
| **à mão** | o administrador escolhe um contato que já escreveu e diz de quem é. A pessoa é avisada na web e por e-mail, e pode desfazer. |

- A confirmação na web existe porque 6 dígitos podem ser adivinhados por quem escreve ao canal: sem ela, um estranho prenderia o próprio mensageiro à conta de outra pessoa. São 5 tentativas por remetente e 30 por canal a cada 10 minutos.
- **Senha de novo.** Pedir o código e confirmar o vínculo na web são ações sensíveis, como criar token de script e trocar de e-mail: exigem reautenticação dos últimos 10 minutos na mesma sessão e ficam bloqueadas por 24 horas depois de uma recuperação de senha. Sem isso, um navegador aberto bastaria para vincular o celular de outra pessoa à conta. Ver e desfazer não pedem. (Emenda de 2026-12-27, aprovada pelo Chefe por delegação.)
- **Convite confirmado na web** (emenda de 2026-12-28). Pergunta do Chefe: “Convite por link exige confirmação na web? Hoje, quem abre o link primeiro fica vinculado como a pessoa convidada. Recomendo sim.” Resposta do usuário, a seis perguntas apresentadas juntas, repassada pelo Chefe: “Todas recomendações.” (2026-12-28) Regras:
  - Quem abre o link primeiro fica pendente. A pessoa convidada recebe um aviso na web e vê o canal, quem a convidou, o nome de quem abriu e o fim do telefone, quando o serviço os diz. Ela confirma com a senha de novo, como no código, ou recusa.
  - Até o sim, quem abriu recebe um só aviso fixo, repetido no máximo uma vez por dia se continuar escrevendo, e nenhum turno roda, nem como contato. O que escreveu nesse tempo não é guardado.
  - A pendência vale 24 horas a partir da abertura. Recusar ou deixar vencer encerra o convite, e um convite novo substitui o anterior.
  - Outra conta que abra o mesmo link não toma o lugar da primeira: lê que o convite não serve para ela.
  - Conta que já é da própria pessoa não pede outro sim: a conversa só passa ao bot do convite.
- **E-mail provado.** Quem recebeu o convite de conta das mãos do administrador, porque o envio falhou, nunca provou o e-mail. O vínculo exige a prova: login com código por e-mail, convite aberto do e-mail ou, na falta, um código pedido na hora.
- O vínculo só vale com a pessoa ativa, conferido a cada mensagem. A pessoa e o administrador o desfazem quando quiserem; o próximo turno já não o usa.
- Pessoa vinculada sem acesso ao bot que atende é tratada como desconhecida.

### 6. Contato externo (Q21, L2, I2)

Quem escreve sem vínculo válido é contato: sem conta e sem acesso.

| Onde escreve | O que acontece |
| --- | --- |
| canal pessoal, ou ligação “o bot pessoal de quem escreve” | recusado, com um texto fixo, no máximo uma vez por dia. A 97 troca a recusa pelo recado (I4). |
| ligação que não aceita desconhecidos | idem |
| ligação que aceita | linha própria: `lineFor({ bot, origin: "contact", source: canal, ref })`, com o `ref` calculado com chave secreta |

O turno de um contato não tem pessoa. Age com o mandato da ligação, em nome de quem a ligou, e para se essa pessoa perde a permissão (ADR 0021). O texto do contato entra cercado como dado e marca a conversa como leitura de fora (ADR 0022). Só grava nas notas da própria linha. Pedido de aprovação do motor nunca vira pergunta ao contato: o mandato decide. Não há a quem perguntar nessa conversa, então mandato que manda esperar vale como recusa, também quando o servidor desperta o bot ali.

**A conversa de um contato não encerra quando a demanda fecha** (decisão do Chefe, 2026-12-28, por delegação). É conversa, e não evento: o que o contato escreve depois (“e o outro?”) depende do que acabou de ser dito. A origem `contact` vale, nesse ponto, como `person` e `room`. A sessão encerra na transferência, no cancelamento por um operador e no bloqueio ou na remoção do contato, e por falta de mensagem.

**Encerrar por falta de mensagem** (decisão do Chefe de 2026-12-28, por delegação). A regra é da linha única e está na [spec da 82](../../servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md#2-sessões-e-estado-curto-r2-q4-r6-q2). O padrão é 168 horas. A ligação guarda o seu próprio prazo em `idleHours`, de 1 a 8.760 horas, `"never"`, ou nulo para o padrão. Muda-se pelas operações `link_bot` e `change_link`, sem pedir confirmação. A sessão não encerra enquanto houver mensagem do contato por entregar ao bot ou resposta por enviar.

Quando um contato se vincula, a linha antiga continua sendo de contato, e a pessoa passa a falar na linha dela. Nada é copiado.

### 7. Quem atende (Q25, I6)

A conversa direta tem um dono por vez, guardado aqui: a linha não precisa saber (82, seção 9). A ordem:

1. o bot a que a conversa está atribuída;
2. o bot chamado pelo nome na primeira mensagem;
3. o bot padrão do canal.

O bot que atende a primeira mensagem passa a ser o dono. Citar outro bot numa conversa que já tem dono não a move: é um pedido de transferência, que o dono executa. O dono deixa de valer se perde a ligação ou a permissão, ou se o bot é apagado, e a ordem recomeça. Bot pausado continua dono; a mensagem espera, com o aviso de recebimento.

Todo canal tem bot padrão. Trocar ou desligar o padrão exige escolher outro na mesma operação.

**Transferência.** Troca o dono e registra. No contato, a sessão encerra como repassada e a do outro bot abre com o estado final dela (`endSession`, `openSession`). Na pessoa, a conversa principal com cada bot é permanente e nada se encerra: o primeiro turno do bot que recebe leva um resumo de até 1.200 bytes das últimas trocas, com as regras de resumo da 82. Notas nunca passam. A mensagem que motivou a transferência vai junto, e é o novo bot que a responde, apresentando-se.

**Emenda (decisões do Chefe, 2026-12-28, por delegação).** O que estava aberto com o bot antigo quando a conversa de um contato passa a outro:

- **Trabalho repassado a um colega continua.** Quando o bot antigo termina com o resultado, o texto final dele vai ao dono atual da conversa, na sessão dele, como informação marcada como vinda do bot antigo. Quem responde ao contato é o dono atual. Se o contato pediu para parar ou está bloqueado, nada é entregue e fica registrado. O conteúdo passa pela regra de quem pode ler o quê entre os dois bots.
- **Com pessoa vinculada**, o resultado aparece na web, na conversa dela com o bot antigo. Nenhum conteúdo passa sem o sim dela (D6).
- **Demandas abertas.** As que esperam trabalho repassado seguem até o resultado. As outras encerram como transferidas, que não é concluída nem cancelada. A demanda do bot novo guarda a ligação com a encerrada (“continua de…”) e herda o prazo e a contagem de cobranças já feitas ao contato.
- **Linha assumida.** Só quem a assumiu a transfere; outro operador recebe a recusa de linha assumida. A transferência devolve a linha antiga, e a nova nasce sem ninguém nela.
- **O sim para o resumo do bot pessoal** é uma pergunta do servidor, com duas opções: com resumo e sem resumo. Ela sai pelo canal como as outras (seção 10), e o servidor lê a resposta no próprio cartão, nunca na palavra do modelo.
- **O que a ferramenta `messenger` faz sem confirmação** (decisão do Chefe, 2026-12-28). O turno que responde a uma conversa de canal passa essa mesma conversa a outro bot do canal sem cartão. Todo o resto é retido como as demais ações: `stop_messages`, que vale em todos os canais da empresa naquele serviço, e qualquer chamada de um turno que não responde a um mensageiro. Sem pessoa no turno, decide a autorização que o responsável deu antes à ligação; sem ela, recusa. O “parar” que o próprio contato escreve não passa por aqui: o servidor o reconhece sozinho.
- **`stop_messages`** só grava o pedido em `blocks`. Até onde ele alcança é decidido num lugar só, em `gate.ts`; o alcance pelos canais da empresa vem com a [2026-12-27-97](../../../changes/registro/2026-12-27-97.md).
- **O que falha também chega.** Se o trabalho repassado falha ou é parado, o bot que tem a conversa recebe que falhou; sem o conteúdo, quando a regra entre setores impede a leitura. A causa técnica não vai.
- **Ida e volta entre bots:** a contagem fica no `messengers.db`, junto da conversa, para um reinício não reabrir um laço.
- **Destino com sessão já aberta com o contato:** segue nela, e a primeira mensagem depois da transferência traz o estado final da sessão repassada, sem notas. O resumo é escrito por uma chamada à parte, depois de cada resposta. Se a conversa passar antes de ele existir, a transferência não espera: o texto diz que não há resumo e que o bot deve perguntar, e não supor.

### 8. O caminho de entrada

1. **Gravar.** Selada, na mesma transação que recusa a repetida (canal, conversa, id). Só depois `receive` resolve.
2. **Ordenar.** Uma conversa por vez, na ordem; conversas diferentes em paralelo. Álbum vira uma mensagem.
3. **Quem é.** Bloqueio, depois código ou token de vínculo, depois vínculo, depois contato.
4. **Há pergunta aberta?** Se a mensagem a responde, vai para ela e o caminho termina.
5. **Quem atende** e se a ligação permite.
6. **Entregar.** Na pessoa, na conversa principal dela com o bot, pela mesma função de envio da web (`acceptDirectSend`), com o `sendId` derivado do id da mensagem: repetir a entrega não repete o turno. No contato, na sessão da linha. Os dois são turnos `reply`: não contam nas 20 sessões (I7).
7. **Apagar.** O conteúdo guardado some quando a conversa o recebe; fica só o id, por 30 dias, para reconhecer a repetida.

A pessoa vinculada fala com a própria voz: o texto dela é pedido, não dado. O que ela encaminha, e todo arquivo, é conteúdo de fora, menos a nota de voz que ela grava na hora. Mensagem editada ou apagada antes de o turno começar muda ou sai da fila; depois, a conversa registra e nada se refaz.

**Nota de voz da própria pessoa** (emenda de 2026-12-27). Pergunta do Chefe: “A nota de voz gravada pela pessoa vinculada, sem marca de encaminhada, vale como fala dela, igual a texto digitado? Continuo recomendando sim, com duas condições: cada driver real precisa de um teste que exija as duas marcas; áudio sem marca clara continua contando como conteúdo de fora.” Resposta do usuário, repassada pelo Chefe: “Todas as recomendações.” (2026-12-27) A nota de voz sem marca de encaminhada, de pessoa vinculada, entra como mensagem dela e não marca a conversa como tendo lido de fora. Arquivo de áudio, o que foi encaminhado e o que vem sem marca clara seguem de fora. O corte da D4 não muda. **Limite:** a marca é o que o serviço declara. Áudio de outra pessoa reenviado como nota de voz por um aplicativo modificado, ou a voz de outra pessoa perto do telefone, chega como gravação própria.

Mais de 20 mensagens por minuto de um mesmo remetente se juntam no turno seguinte, e nada se perde.

### 9. O caminho de saída

Tudo o que sai é uma linha na fila de saída, com **finalidade**: resposta, pergunta, aviso do servidor, aviso a usuário, mensagem a contato ou grupo. A cada envio, e não só ao entrar na fila, a saída confere nesta ordem: canal ligado, ligação viva, permissão da finalidade, conta ainda vinculada à pessoa para quem se escreveu, bloqueio, dono da conversa. O que não passa falha de vez, com o motivo na web: guardar e soltar depois faria sair respostas velhas quando alguém religasse o canal. Conexão caída é outra coisa, e a mensagem espera a volta. (Emenda de 2026-12-27, aprovada pelo Chefe por delegação.) As três últimas finalidades já têm regra e teste, e ninguém as usa até a 96 e a 97.

- **O que sai de um turno:** a mensagem final e os anexos que o bot entregou. Passos, raciocínio e ferramentas ficam na web. O texto passa pela mesma retirada de segredos da API do bot (`redactSecretsInText`).
- **Por onde sai:** pelo canal da última mensagem que o turno leu (L5). A web mostra tudo, com a marca de por onde entrou e saiu e o estado da entrega.
- **Ordem:** uma por vez em cada conversa.
- **Falha:** `later` espera e repete. `unknown`, ou queda no meio do envio, repete uma vez se a conexão garante o mesmo id ou se é resposta a quem escreveu; o que o bot iniciou não se repete, porque uma cobrança em dobro é pior que uma falha visível. Depois de seis tentativas, ou de uma recusa, a mensagem aparece na web como não entregue, com o motivo.
- **Assinatura (L8):** se mais de um bot está ligado ao canal, a primeira linha traz o nome de quem fala. A conta é feita ao enviar.
- **Aviso de recebimento (I7):** quando `onWorkWaiting` avisa que o trabalho pedido ali espera vaga, sai um texto fixo, uma vez por espera.

**Conversão (I5).** Cada ligação cadastra o destino dela com `registerRoute`, e o bot sabe pelo prompt o que cabe. O que ainda assim não couber, o servidor converte:

| Conteúdo | Vira |
| --- | --- |
| tabela de até 8 linhas e 4 colunas | lista em texto |
| tabela maior; texto acima de três mensagens | arquivo, se há mídia; senão, link para a web |
| cartão, revisão de conteúdo | link para a web (Q12) |
| anexo acima do limite ou sem a permissão de mídia | link para a web |

Contato não tem web: em vez de link, recebe o texto em partes, e o que não couber em texto é dito em uma frase.

### 10. Uma pergunta por vez (Q12, I8)

Pergunta simples é a de uma questão só, com até dez opções curtas ou sim e não. Sai como botões, quando a conexão os tem, ou como lista numerada. A resposta aceita toque, número, o texto da opção e as formas usuais de sim e não, em português e inglês. Vai pela função que já responde cartões, com as mesmas conferências de quem pode responder.

- Em cada conversa há uma aberta; as outras esperam a vez. Respondida, vencida ou respondida na web, a seguinte sai.
- Texto que não é resposta segue como mensagem nova, e a pergunta continua aberta.
- Pergunta com várias questões, opções longas ou conteúdo a revisar sai como link para a web e não ocupa a vez.

### 11. Bloqueio (L3)

A lista é por canal e vale para todos os bots dele. Entra pelo pedido da pessoa e pelo administrador; os efeitos são os da D7. O pedido é reconhecido por uma lista curta de frases exatas, sem modelo, e por uma ferramenta que o bot usa quando o pedido vem em outras palavras. A ferramenta só bloqueia, e só a conversa em que está. Sai uma confirmação, que diz como voltar.

**Emenda (decisão do Chefe, 2026-12-28).** “Parar” também é a palavra que interrompe o bot na web. O que ela vale no canal:

| Quem escreve | Situação | O que acontece |
| --- | --- | --- |
| contato de fora | qualquer uma | bloqueia os inícios, encerra a sessão de trabalho e confirma |
| pessoa vinculada | o bot trabalha para ela naquela conversa | interrompe o trabalho, não bloqueia, e o aviso diz que “parar” de novo pede para não receber mais mensagens |
| pessoa vinculada | uma pergunta aberta tem “parar” entre as opções | vale como resposta, e o aviso diz como pedir para não receber mais |
| pessoa vinculada | nenhuma das duas | bloqueia os inícios e confirma como voltar |

Só conta o texto que a pessoa digitou na própria mensagem: nada encaminhado, vindo com arquivo, citado ou de botão. A decisão é do servidor, nunca do modelo. Se quem pediu escreve de novo, a conversa segue em outra sessão da mesma linha, com as notas.

**Emenda à D8 (decisão do usuário, 2026-12-28, repassada pelo Chefe: “sim” às duas perguntas).**

1. “Apagar contato” não apaga o pedido de parar nem o bloqueio do administrador. Fica uma marca embaralhada: a linha de `blocks`, com a referência calculada com a chave do módulo, o canal, o motivo, a hora e, no bloqueio, o id de quem bloqueou. Não tem nome, telefone nem conversa. Quem escrever de novo continua barrado, e o administrador pode liberar.
2. “Apagar contato” apaga também a pasta com os arquivos que o bot fez naquelas conversas, com cada bot do canal. Ela sai antes da conversa: se não puder sair (cópia de segurança em curso, por exemplo), a conversa fica, a ação falha e pode ser repetida. Outra conversa que cite um desses arquivos deixa de encontrá-lo.

O que “apagar contato” ainda deixa, por não estar na decisão: a auditoria (quem apagou, em qual canal e quando, sem o contato); os registros internos de linha e de consumo, só com ids; o registro de execução de cada turno em `runtime.db`, que pode citar o que o contato escreveu e é podado 30 dias depois de terminar; o que o bot passou a outro bot, na conversa desse outro bot; o que um bot gravou fora da conversa; e as cópias de segurança já feitas. Em `messages.db` e `runtime.db`, o que é apagado não é sobrescrito no disco.

### 12. Operador (L9)

Assumir, devolver e ler são da 82. Aqui entra o que faltava: com a linha assumida, o que o operador escreve pela web sai pelo canal, assinado com o nome dele, para o interlocutor saber que fala com uma pessoa. Só escreve quem assumiu.

`POST /api/bots/:id/lines/:line/reply { text, sendId }` responde `{ repeated, session, message }`. O mesmo `sendId`, da mesma pessoa, devolve `repeated: true` e a mesma mensagem, também depois de o servidor reiniciar; com outro texto, é recusado. A recusa vem antes de gravar qualquer coisa:

| Situação | Resposta |
|---|---|
| quem pede não opera o bot, ou a linha não existe | 404 |
| ninguém assumiu a linha, ou ela foi devolvida ou transferida | 409 `serverError.lines.notTaken` |
| outra pessoa a assumiu | 409 `serverError.lines.taken`, com o nome |
| a sessão terminou porque a pessoa pediu para parar | 409 `serverError.lines.askedForNoMore` |
| a sessão terminou porque um administrador bloqueou o contato | 409 `serverError.lines.blockedByAdmin` |
| a sessão terminou por outro motivo | 409 `serverError.lines.ended` |

O que foi gravado e não saiu também é dito. No detalhe da linha, cada resposta do operador traz `out`, só para quem opera o bot: `going`, `sent`, `web` (a pessoa escreveu por último na web e lê lá) ou `failed` com o motivo. `asked` (pediu para parar, inclusive em outro canal do mesmo serviço), `blocked` (bloqueio do administrador, que vem antes) e `blocked-by-them` (ela bloqueou a conta no serviço) são distintos das falhas do canal. A lista está em `shared/work-lines.ts`. O estado é lido da fila de saída, guardada por 30 dias; depois disso, `out` não aparece.

Quem escreve é uma pessoa em resposta ao interlocutor, então não é início de bot (2026-12-27-97): não conta nos limites nem espera horário, mas respeita o pedido de parar e o bloqueio. O P13 da 97 ainda vai limitar o que o operador escreve a quem pediu para parar; a tela não deve prometer escrita sem limite.

### 13. Canal simulado (L10)

É uma conexão como as outras, sem rede. Pode imitar os limites de qualquer perfil de capacidade, falhar de propósito e cair. Serve aos testes e à conversa de teste do Studio: quem administra o canal escreve como contato fictício ou como ele mesmo, nunca como outra pessoa. As linhas de teste não entram nas contagens da linha de operação.

## Interfaces e UX

**Operações de estrutura**, pelo executor da 85, todas com `via: "screen"` só: chamadas pelo bot, respondem `wrong-path` (N3).

| Operação | Pede confirmação | Quem pode |
| --- | --- | --- |
| `add_channel`, `change_channel` | não | D2; no pessoal, o dono |
| `remove_channel` | sim: desliga e apaga o segredo; as conversas ficam | idem |
| `link_bot`, `change_link` | sim, ao aceitar desconhecidos ou ampliar permissão | idem |
| `unlink_bot` | sim, se é dono de conversas | idem |
| `set_channel_policy` | sim, se desliga canais existentes | `connectors.manage` |

Têm desfazer pelo mecanismo da 85, menos `remove_channel`, porque o segredo se foi.

**Rotas próprias**, para o que não é estrutura. Só sessão de pessoa; token de script recebe 403; quem não vê recebe 404.

| Rota | Faz |
| --- | --- |
| `GET /api/messengers`, `GET /api/messengers/:id` | lista e estado |
| `GET /api/messengers/kinds` | tipos, capacidades e campos |
| `POST /api/messengers/:id/connect`, `/disconnect`; `GET …/pairing` | credencial, pareamento |
| `GET /api/messengers/:id/contacts`; `POST …/contacts/:contact/{block,unblock,bind}`; `DELETE …/contacts/:contact` | contatos, sem conteúdo de conversa |
| `POST /api/messengers/:id/invites` | convite (I3) |
| `GET /api/me/messengers`; `POST …/codes`; `POST …/codes/:id/confirm`; `DELETE …/codes/:id` (recusar); `DELETE …/:id` | vínculos da própria pessoa |
| `POST /api/bots/:id/lines/:line/reply` | o operador que assumiu escreve |
| `POST /api/bots/:id/lines/:line/transfer` | o operador transfere |
| `POST /api/messengers/:id/simulate` | escreve no canal simulado |

**Studio.** Um leitor novo devolve o canal como nó `channel`, sob a empresa, o grupo ou o bot do dono, a ligação em `links` e as permissões como itens dela, sem mudar o formato da 85. Veem: quem administra canais, o responsável no próprio grupo, o dono no pessoal.

**Ferramenta do bot:** uma, `messenger`, com `transfer` e `stop_messages`, até 700 bytes, só em turno que responde por um mensageiro. Nenhuma ferramenta lê ou muda configuração.

**Textos** que saem pelo canal (recusa, recebimento, bloqueio, código) em todos os idiomas do servidor, no idioma da pessoa; para contato, no do servidor.

## Segurança e operação

- **Segredos e identificadores.** Credencial, sessão, identificador, telefone, nome e conteúdo em espera ficam selados com chave própria do módulo; a busca usa HMAC. Arquivos 0600, fora da caixa dos bots. Nenhum deles vai a log, auditoria, endereço ou argumento.
- **Dois lugares.** `identity.db` guarda o que dá acesso: canais, ligações, vínculos, códigos e a prova do e-mail, com auditoria na mesma transação. `messengers.db` guarda a operação: contatos, donos, bloqueios, filas, perguntas e segredos. Ilegível ou de versão mais nova, o módulo não abre e diz o motivo; nunca se recria vazio.
- **Cópia de segurança.** As filas e os vínculos vão na cópia; a chave e os segredos seguem a regra dos segredos do servidor. Restaurar sem a chave pede reconectar canais e refazer vínculos.
- **Rede.** A conexão só fala com os endereços que declara, pela guarda de saída do servidor. Mídia é baixada com limite de bytes e de tempo.
- **Conversão de mídia**, quando é preciso (D9), roda sobre arquivo de estranho: só arquivo local, leitor escolhido pelo servidor e não pelo conteúdo, e limite de tempo, como já faz `server/turn-video.ts`.
- **Auditoria:** criar, mudar, conectar e remover canal; ligar e desligar bot; vincular e desvincular; convidar; bloquear e liberar; apagar contato; transferir; resposta do operador. Sem telefone, nome de contato nem conteúdo.
- **Capacidade.** Resposta não tem o teto das 20, e a 82 deixou a medição para cá: 50 e 200 contatos ao mesmo tempo, com e sem a porta de memória da máquina.
- **Privacidade.** O que passa por um mensageiro passa também pela empresa dele. O vínculo diz isso à pessoa antes de confirmar.

## Verificação e mudança

- **Testes:** unidade por regra; a mesma bateria de contrato para toda conexão, que as 94, 95 e 98 reusam; ponta a ponta com motor falso e canal simulado nos três exemplos; quedas forçadas em cada passo da entrada e da saída. Nenhum serviço real.
- **Dados:** só acréscimo. A versão do `identity.db` vem depois da 82 e da 85.
- **Depende de:** 82 na `main` até o P9 dela; 85 até a F10. O que dá para começar antes está no plano.
- **Documentos, na entrega:** charters de Integrações, Identidade e acesso, Servidor e conversas e Provedores e ferramentas; a nota de emenda na ADR 0014 entrou com a aceitação da 0035.

## Pontos de encontro com a 82 e a 85

Nada é redefinido. Três pontos precisam existir do lado de lá, e o Chefe os confere com as executoras:

| Ponto | Por quê |
| --- | --- |
| 82, P9: a função que grava por onde veio a última mensagem da linha | a spec diz que a linha guarda; o plano só nomeia `replyRoute` e `registerRoute` |
| 82, P5: o resumo de uma conversa principal | o estado curto é só da sessão de trabalho; aqui se reusam as regras de texto dele |
| 85, F10: o executor aceitar operações que não são de grupo | a F11 já faz isso para recursos; os canais usam o mesmo encaixe |

## Escolhas técnicas

Do agente, dentro do que foi decidido.

| Escolha | Motivo |
| --- | --- |
| Capacidades declaradas, sem perguntar o tipo | as três conexões têm limites diferentes, e um `if` por tipo se espalharia pelo núcleo |
| `receive` só resolve depois de gravar | é o que deixa a busca avançar o ponto e a chamada HTTPS responder 200 sem perder mensagem |
| Acesso no `identity.db`, operação em arquivo próprio | permissão e auditoria na mesma transação; o conteúdo e a sessão regravada a toda hora não pesam no banco de identidade |
| Mensagem barrada falha, não espera | religar um canal ou devolver uma permissão dias depois não pode soltar respostas que ninguém mais espera |
| A saída confere de quem é a conta agora | o número pode ter mudado de mãos entre escrever e enviar, e a resposta iria a outra pessoa |
| Segredo do canal no selo do módulo, não no cofre dos bots | o cofre concede a bots, e nenhum bot pode ter essa credencial; a sessão do QR Code muda a cada mensagem |
| Vínculo por espaço de identidade | “um identificador pertence a um usuário só” (ST Q16) só se garante assim, e confirmar de novo não provaria nada novo |
| Confirmar na web o código de 6 dígitos | fecha a adivinhação sem alongar o código que a Q31 fixou |
| `messenger` no código, “canal” na tela | `channel` já quer dizer sala e canal de evento no código, e um terceiro sentido confundiria |
| Dono da conversa fora da linha | é o que a 82 combinou |
| Perfil deduzido, não guardado | uma verdade só |
| Pessoa entra por `acceptDirectSend` | fila, orientação no meio do turno, parada e repetição já resolvidas ali |
| Conversão no servidor, além do aviso ao modelo | o modelo às vezes erra o formato, e a pessoa não pode receber uma tabela quebrada |
| Repetir resposta incerta, não mensagem iniciada | para quem espera resposta, o silêncio é pior; para quem não pediu, o dobro é pior |
| Frases exatas para parar, além da ferramenta | o pedido tem de valer mesmo com o bot parado ou o modelo fora |
| Operador assina com o próprio nome | quem escreve de fora tem direito de saber que fala com uma pessoa |

## Riscos

| Risco | Resposta |
| --- | --- |
| Mensagem de um contato cair na linha de outro | uma função só resolve quem é e quem atende; na dúvida, recusa; teste com dois contatos, dois bots e dois canais |
| Celular perdido fala como a pessoa | corte da D4, desvincular na web com efeito imediato, aviso a cada vínculo novo |
| Contato usar o bot para agir | mandato fechado por padrão, texto cercado, nenhuma aprovação pelo contato |
| Enxurrada de estranhos | nasce fechado; junção por minuto; medição de capacidade |
| Resposta de bot com operador expor a conversa pessoal | resumo do bot pessoal só passa com o sim da pessoa (D6) |
| Regra de IA da Meta no modo oficial (Q30) | avaliação jurídica do usuário; não impede a C1 |
| A interface não servir ao WhatsApp real | três perfis de capacidade na bateria; o Telegram valida antes (roadmap), e a 95 pode ampliar a declaração |
| Versão do `identity.db` colidir | a 82 e a 85 vêm antes; o Chefe avisa quando o P3 pode tomar a dele. O número da ADR não colide: a 81 usa a 0036 |
