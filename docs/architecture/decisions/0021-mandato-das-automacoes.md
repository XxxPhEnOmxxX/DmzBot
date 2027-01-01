# ADR 0021 — Mandato das automações: o que roda sozinho é autorizado antes

> **Emendada pela [ADR 0036](0036-demanda-retomada-pelo-servidor.md)** (2026-12-27, mudança 2026-12-27-81), item 7.2: a espera e o retorno marcados por uma pessoa levam a autoridade dela, conferida na hora, e nunca abrem cartão; o que pediria aprovação deixa a demanda aguardando autorização. Os marcados por um turno de automação continuam com o mandato dela. Vale a partir da entrega que a implementa. O texto original não muda.

> **Emendada em 2026-12-27** (mudança 2026-12-27-84): o mandato vale para o texto que o autor viu na web. Ver [a emenda](#emenda-de-2026-12-27-texto-que-o-autor-ainda-não-confirmou).

> **Emendada em 2026-12-28** (mudança 2026-12-27-97): automação pode escrever primeiro a gente de fora, com autorização própria, dada antes na web. Ver [a emenda](#emenda-de-2026-12-28-automação-que-escreve-primeiro-a-gente-de-fora).

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Aprovação | 2026-12-24, usuário: “Prossiga com as recomendações” (repassada pelo orquestrador; [grilling](../../../.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/grilling.md#confirmação)) |
| Emenda | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), item 1.6, no agente pessoal (item 3.7) |
| Data | 2026-12-24 |
| Escopo | plataforma |
| Mudanças | 2026-12-14-28 (autor, mandato no registro, perguntas de autoridade); 2026-12-13-13 (aplicação do mandato nas portas de ação); 2026-12-13-11 (ponto de encaixe da rede de agentes) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/grilling.md) |
| Spec e plano | [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-24-autoridade-dos-agentes-e-mandato.md) · [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-autoridade-dos-agentes-e-mandato.md) |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (itens 1 e 6; emenda em separado, Q710) e [ADR 0020](0020-canal-de-entrada.md) (itens 6 e 10) |

## Contexto e problema

O DmzBot é um motor de agentes, e boa parte do trabalho roda sozinha: rotina, webhook, evento de app, canal de entrada e agente de fora falam com sistemas sem ninguém numa conversa. Um cartão de aprovação, nesses casos, espera por quem não está olhando.

Fatos no código de hoje:

- Cada automação tem um autor e age com o que ele pode agora; ela pausa sem autor, com o autor desativado, sem a permissão da área ou sem acesso ao bot (`server/host/automation-authority.ts`).
- O que o turno de uma automação pode fazer é o nível de aprovação do bot, por padrão Full access, igual ao de um pedido de pessoa (`docs/approval-levels.md`, "A turn a webhook, a routine, or another bot started runs in the bot's level").
- Existe um recorte prévio, de um formato só: a rotina `read-and-draft`, em que o servidor responde todo pedido do motor com recusa, nunca com cartão (`server/read-and-draft.ts`). O script de rotina também recusa o envio que pediria cartão (`server/outbound-hold.ts`, `SCRIPT_CANNOT_ASK`).

Falta dizer, antes de ligar, o que aquele trabalho pode fazer sozinho, e onde se vê o que ele fez e o que foi recusado.

## Decisão

### 1. O que é o mandato

1. **Mandato** é a lista, por automação, do que ela pode fazer sozinha, escrita em **classes de ação**, mais o que fazer quando uma ação está fora dele.
2. O mandato **só recorta, nunca concede**. A cada ação, o que vale é: permissões de hoje do responsável ∩ dono do bot ∩ configuração do bot (ADR 0012, item 1.2) ∩ mandato. O servidor grava a intenção de quem deu o mandato e nunca grava permissões.
3. Não há mandato dentro de um pedido de pessoa presente: ali valem a autoridade dela, os cartões de hoje e a porta de risco da 2026-12-13-13 em conversa marcada.

### 2. Classes de ação

| Classe | Inclui |
| --- | --- |
| **Enviar e pagar** | mensagem, e-mail, publicação, convite, compartilhamento, cobrança, pagamento, ligação |
| **Gravar e alterar** | memória, instruções, skill, rotina, gatilho, conexão e registro num sistema ligado |
| **Apagar** | qualquer exclusão, dentro do DmzBot ou num sistema ligado |
| **Dar acesso** | pôr e tirar pessoas e bots de grupos, conceder recurso; criar, aceitar e ampliar ligação entre agentes (ADR 0023). |

1. Ler, procurar, pensar, organizar e responder no lugar da própria automação não pedem classe: valem sempre, dentro da autoridade.
2. "Registro num sistema ligado" em **Gravar e alterar** é leitura desta ADR da Q715 (b), para o motor que opera processos.
3. A classificação fica num módulo só, que toda porta consulta (`server/action-class.ts`, da 2026-12-13-13, [ADR 0022](0022-conteudo-de-fora.md) quando aceita). O que não se reconhece como leitura conta como **Gravar e alterar**. O responsável pode reclassificar uma ferramenta na própria automação; a reclassificação vence a classe salva no servidor MCP, que vence a declaração. Rebaixar para leitura **amplia** o mandato e pede a confirmação do item 3.5. Skill importada dentro de uma automação não é aplicada, mesmo com "Gravar e alterar" no mandato (regra da 2026-12-13-13).
4. **Limite declarado:** o servidor aplica o mandato onde ele é o intermediário. Comando de terminal, arquivo e clique no navegador não se classificam. Para eles, o mandato tem uma chave só, **Comandos, arquivos e navegador**: livres (vale o nível do bot) ou recusados (o turno roda em "perguntar" e o servidor recusa o pedido, como na `read-and-draft`). Não há padrão silencioso: a escolha é feita ao ligar, pelos modelos do item 3, e "recusados" é só o valor da falha segura.
5. **Efeito para um agente operacional que vive de terminal e navegador:** com a chave em "recusados", ele não faz o trabalho dele, só lê e responde pelas ferramentas do DmzBot. Com "livres", trabalha, mas dentro do terminal e do navegador as quatro classes **não seguram nada**: um comando pode enviar, gravar ou apagar. Quem liga precisa de `bots.trust`, e a tela e o agente dizem isso na hora. O mandato não é isolamento.

### 3. Quem dá e quando

1. Quem dá é o **responsável**: a pessoa que liga a automação (o `createdBy` da ADR 0012). Todo trabalho em segundo plano tem um.
2. **Ligar sempre pede o mandato, num passo só**, na tela e pela conversa, com três modelos prontos e o ajuste classe por classe:

   | Modelo | Classes | Comandos, arquivos e navegador |
   | --- | --- | --- |
   | **Só ler e responder** | nenhuma | recusados |
   | **Operar** | Enviar e pagar; Gravar e alterar | recusados |
   | **Tudo o que eu posso** | todas as que o responsável pode | livres, se ele pode |

3. Pela conversa, o agente **propõe** o mandato a partir da tarefa descrita: o que ela precisa, classe por classe, com o porquê de cada uma. A pessoa confirma uma vez.
4. **Falha segura, nunca caminho normal:** automação criada por outra automação, ou cujo mandato se perdeu, fica sem classe nenhuma e com comandos recusados.
5. A tela e a ferramenta do agente configuram o mesmo mandato, com a autoridade de quem pediu (ADR 0012). Pela conversa, **ampliar** o mandato pede a confirmação da pessoa num cartão, também em Full access, como as cinco aprovações do canal; reduzir vale na hora.
6. Nenhum turno de automação, nem repasse que nasceu de um, amplia mandato: nem o dele, nem o de outra. Também não cria, aceita nem amplia ligação entre agentes, mesmo com **Dar acesso** no mandato (ADR 0023, item 2.4): a classe vale para grupos e recursos.
7. O mandato é limitado ao que o responsável pode no momento de ligar: a tela mostra a classe indisponível e o motivo.. Consequência direta da ADR 0012, item 1.6: quem não tem `bots.trust` não marca classes nem libera comandos; pode escolher "esperar aprovação". De fábrica têm `bots.trust` o Dono e o Administrador; o Membro não tem (`server/identity/db.ts:157-167`, `server/identity/profiles.ts:71`). A organização pode dar a permissão ao perfil Membro ou a um perfil próprio. Há uma exceção (Q787) no agente pessoal da própria pessoa: nele, ela marca classes dentro do que ela mesma pode fazer, sem `bots.trust`; comandos, arquivos e navegador continuam pedindo `bots.trust`; um perfil pode perder a exceção, pela permissão nova `mandate.own`, que todo perfil tem de fábrica. Agente pessoal é regra do servidor: o `defaultBot.person` do bot é a própria pessoa (gravado só na criação, `server/default-bot.ts:30`) e só ela o usa (`botUsedOnlyBy`, `server/host/server-connections.ts:61-67`). Esta exceção emenda o item 1.6 da ADR 0012 para o que roda sozinho.
8. Se o bot tem a regra "Perguntar sempre" para envios, ela continua valendo: o mandato não a passa por cima, e a tela avisa ao ligar que o envio será recusado ou esperará.
9. Reativar ou assumir uma automação pausada pode ser pedido pela conversa, pela própria pessoa, com a confirmação dela num cartão. Hoje é só pela tela (`server/host/automation-authority.ts`, `PAUSED_FOR_AUTHORITY`).
10. **Duas regras de confirmação, lado a lado. (Q775)** **Ampliar um mandato** pela conversa pede confirmação num cartão (item 3.5). **Aceitar ou ampliar uma ligação** entre agentes é pela própria conversa, sem cartão nem botão (decisão do usuário de 2026-12-13 para a 2026-12-13-14): o servidor só aceita em turno da própria pessoa que concede, em conversa privada dela, sem conteúdo de fora no turno, e a linha diz o que foi liberado e que basta pedir ao agente para desfazer, sem botão (ADR 0023, item 2.3). A segunda é exceção à primeira.

**Nota de implementação (2026-12-24, fatia F2): onde o mandato mora.** O servidor guarda o mandato de cada automação num arquivo próprio (`mandates.json`), pelo id dela, e não dentro da rotina, do webhook, do gatilho ou do canal. Ele só vale enquanto quem o deu continua sendo o responsável, é apagado quando a automação é apagada ou troca de responsável, e não vai em exportação nem importação. A coluna “Onde o mandato mora” do item 7 diz a quem o mandato pertence; o que se guarda é isto.

### 4. Fora do mandato

1. **Padrão: recusar.** A ação não acontece, a ferramenta devolve o motivo ao modelo, o turno segue com o que dá, a recusa entra no registro da execução e na Auditoria (sem o conteúdo), e o responsável recebe um aviso na caixa de entrada, um por execução, não um por tentativa..
2. **Opção por automação: esperar aprovação.** A ação fica pendente, o responsável é avisado e responde no acompanhamento (item 6) ou pelo aviso. O prazo é da automação; sem resposta, vale como recusa. A espera sobrevive a reinício.
3. O aviso e a recusa não dependem de o modelo cooperar: quem decide é o servidor.

### 5. Quando o responsável perde permissão

1. Continua como hoje: sem autor, autor desativado, sem a permissão da área ou sem acesso ao bot, **a automação pausa** e volta sozinha quando ele volta a poder.
2. Perder só o que uma classe exige (por exemplo, `bots.trust`) **não pausa**: a automação segue, a classe passa a ser recusada a cada ação, com registro e aviso. Ao recuperar, o mandato gravado volta a valer.
3. Trocou o responsável (assumir), o mandato **não é herdado**: quem assume dá o seu. Mudança de conteúdo feita pelo próprio responsável mantém o mandato.

### 6. Como se acompanha

1. O lugar é a tela de **Automações**, não uma conversa. Por automação: responsável, mandato, estado e motivo da pausa, execuções, ações recusadas pelo mandato e pendências esperando resposta. Há um filtro "precisa de mim".
2. O agente responde o mesmo, por ferramenta, para quem pergunta, dentro do que essa pessoa pode ver (2026-12-13-10).
3. A Auditoria ganha os eventos de recusa e de mudança de mandato no grupo `agents`, sem conteúdo.
4. É também o lugar onde as mudanças vizinhas mostram os eventos delas (conteúdo de fora lido e recusa pela porta, da 2026-12-13-13; grupo sem responsável, da 2026-12-13-11), num formato só (ver "Contrato para as portas").
5. O painel de Atividade de hoje é **por bot**, lista chamadas de ferramenta e decisões (`server/activity.ts`, `src/components/ActivityPanel.tsx`) e não tem automação, responsável, mandato nem pendências: não serve como este lugar. Ele continua como está e pode apontar para a execução.

### 7. Por forma de trabalho (Q707)

| Forma | Responsável | Onde o mandato mora | Particularidade |
| --- | --- | --- | --- |
| Rotina | quem a ligou | na rotina | `read-and-draft` passa a ser um mandato pronto; meta de sala leva o mandato a cada membro |
| Webhook | quem o criou | no webhook | quem tem o endereço só dispara, nunca amplia |
| Evento de app | quem o criou | no gatilho | o mesmo |
| Canal de entrada | o autor do canal | no canal, um para todos os destinos | as cinco aprovações de configuração da ADR 0020 continuam e não são o mandato; ampliar o mandato se soma a elas |
| Agente externo | a pessoa registrada junto com ele | no registro do agente | pode iniciar trabalho em nome dela; sem ela, pausa como rotina e canal. |
| Gatilho de canal de conversa (2026-12-27-99) | quem responde por ele | no gatilho | só se liga na web, nunca por bot; assumir não herda o mandato. O de grupo (palavra, pessoa nova) roda confinado: não repassa, “comandos” não tem efeito e a marca da conexão no grupo vale junto com o mandato. O de canal que caiu repassa e leva a origem |

1. Trabalho repassado entre bots carrega o mandato da origem e nunca cresce (ADR 0012, item 1.4; a exceção do modo de ligação está no item 7.7). O trabalho repassado carrega a identidade da automação de origem, e vale o mandato dela como está agora (reduzir vale na ação seguinte; só o responsável amplia, com confirmação); se a origem não for conhecida, vale o vazio.
2. Espera e retorno marcados por um turno de automação levam o mandato dela. Os marcados por uma pessoa ficam como hoje.
3. **Rede de agentes: campo `mayAsk` ("pode pedir a").** O mandato da origem lista os agentes (bot, grupo ou agente de fora) a quem a automação pode pedir **por ligação**; colegas alcançados pela regra base seguem como hoje. Vazio por padrão, inclusive no modelo "Só ler e responder". Sem pessoa, o pedido exige os dois: estar em `mayAsk` e haver a ligação. A ligação é da 2026-12-13-14 (ADR 0023); esta ADR não a desenha.
4. A Bot API continua cercada como hoje; não ganha mandato.
5. Forma nova de disparo entra no mesmo contrato: responsável, mandato, registro de execução.
6. **Pedido que chega por ligação cadastrada não é pedido de pessoa presente** para quem atende: nunca há cartão. O que o atendente pode fazer é o que a ligação libera (classes e fontes, ADR 0023), e, se a origem é uma automação, também o mandato dela. Fora da ligação, recusa; fora só do mandato de origem, vale a opção da automação (recusar ou esperar). O caminho calculado do DmzBot de uma pessoa para os bots que ela já usa, respondido na conversa privada dela, continua como hoje: lido no código, sem rodar, o bot atende numa conversa privada da pessoa (`carries`, `server/host/personal-reach.ts`) e o que pede aprovação é dela (`askedPerson`, `server/ask-routing.ts:38-47`). Não conferido: se o cartão aparece espelhado na conversa de origem.
7. **Teto de quem atende** (ADR 0023, item 3, Q780, confirmada na ADR 0023): no modo padrão, o do item 7.1. No modo "com o que foi liberado na ligação", o teto é o dono do destino ∩ a configuração do destino ∩ o liberado: pode passar do que quem pede poderia sozinho, nunca do que o dono do destino pode. O mandato da automação de origem limita os dois modos.

## Alternativas

- **Cartão no meio da execução (Q706 A original):** um processo de segundo plano fica parado esperando quem não vai olhar. Fica só como opção por automação.
- **Herdar o nível do bot (hoje):** não trava nada, mas um texto de fora que induz o bot alcança envio e exclusão sem ninguém ter autorizado.
- **Turno inteiro em "perguntar":** cobre comandos e navegador, mas a automação para a cada passo.
- **Mandato por bot:** um bot com dez automações teria um só recorte; o trabalho é que precisa da autorização, não o bot.
- **Lista por ferramenta ou por sistema como base:** prende o motor aos sistemas de um negócio. A lista por ferramenta fica como ajuste fino.
- **Detector por modelo do que é arriscado:** custa tokens, erra e não é garantia.

## Consequências

- **Benefícios:** o que roda sozinho fica autorizado antes e visível; recusa e pendência têm dono; uma injeção de conteúdo de fora esbarra no mandato; uma entrada nova se pluga pelo mesmo contrato.
- **Custos:** um campo novo nas automações, um módulo de decisão consultado por cada porta de ação, a tela de acompanhamento e descrições a mais nas ferramentas do agente (manter curtas; estender `event_flow` e a ferramenta de rotinas, sem criar outra).
- **Riscos:** automação criada sem marcar nada recusa mais do que o usuário espera (o aviso de recusa e o "marcar e refazer" reduzem); classificação por nome de ferramenta é contornável por servidor MCP com nome inócuo, por isso o que não é leitura reconhecida conta como gravação; com comandos e navegador livres, o mandato não os cobre.
- **Contextos afetados:** Provedores e ferramentas (decisão e portas de ação), Servidor e conversas (mandato na automação e no trabalho repassado, registro da execução), Integrações e serviços (canal), Identidade e acesso (eventos `agents.*`), Interface e desktop (tela).

## Migração e verificação

- Sem instalação em produção: nenhuma migração. Automação sem mandato nasce com o vazio.
- Evidências: cada uma das quatro classes × cada forma de disparo × recusar e esperar; repasse e reinício mantêm o mandato; automação não amplia; perda de `bots.trust` recusa sem pausar; troca de responsável zera; nenhum caminho de automação abre cartão sem a opção de esperar; e2e em servidor isolado com motor falso.
- Na entrega, atualiza o `context.md` de Provedores e ferramentas e de Servidor e conversas e o `docs/approval-levels.md`.

## Contrato para as portas

Esta seção é para quem escreve a 2026-12-13-13 e a 2026-12-13-11. A 14-28 entrega a decisão (`server/host/mandate.ts`, tipos em `shared/mandate.ts`) e o registro (`server/host/automation-log.ts`). A 13-13 entrega a classificação (`server/action-class.ts`, com o tipo `ActionClass` em `shared/action-class.ts`, primeira fatia dela) e liga as portas, inclusive a de comandos, arquivos e navegador. A tela do mandato só entra na `main` com as portas ligadas.

```ts
// shared/action-class.ts (13-13)
export type ActionClass = "send-pay" | "write" | "delete" | "grant-access";

// server/action-class.ts (13-13); null é leitura, livre
classOf(call: { tool: string; server?: string; args: unknown; threadId: string; override?: ActionClass | "read" }): ActionClass | null;

// shared/mandate.ts (14-28)
export interface TurnRef { botId: string; threadId: string; generation: string }  // o módulo descobre por ele a origem

export interface ActionAsk extends TurnRef {
  cls: ActionClass | "native";      // "native": comando, arquivo ou navegador do motor
  tool: string;
  server?: string;                  // servidor MCP ou app ligado, quando houver
  target?: string;                  // nome curto do alvo, nunca o conteúdo
  pendingId?: string;               // reconferência depois de uma espera: a resposta nunca é "wait"
}

export type MandateAnswer =
  | { kind: "not-unattended" }      // há uma pessoa pedindo: o mandato não decide
  | { kind: "allow" }
  | { kind: "refuse"; reason: MandateRefusal; message: string }  // message: o que a porta devolve ao modelo
  | { kind: "wait"; pendingId: string };

export type MandateRefusal =
  | "outside-mandate" | "outside-link" | "responsible-lacks" | "bot-rule" | "no-answer" | "unknown-mandate";

export interface UnattendedTurn {
  subject: WorkEvent["subject"];
  responsible?: string;
  runId?: string;
  override(tool: string, server?: string): ActionClass | "read" | undefined;  // a reclassificação da automação
}

// server/host/mandate.ts (14-28)
unattended(turn: TurnRef): UnattendedTurn | null;   // null: há uma pessoa pedindo
ask(action: ActionAsk): MandateAnswer;
askPeer(turn: TurnRef, to: { kind: "bot" | "group" | "external"; id: string }): MandateAnswer;  // o campo mayAsk; chamado pela função de alcance da 13-14
settled(pendingId: string): Promise<{ kind: "allow" } | { kind: "refuse"; reason: MandateRefusal; message: string }>;
```

Regras da porta:

1. Chama `unattended`; classifica com `classOf`, passando como `override` a reclassificação da automação ou, sem ela, a classe salva no servidor MCP. O que volta `null` segue sem perguntar.
2. Sem pessoa, pergunta com `ask` **antes** de executar. `settled` relê a permissão antes de responder; se a porta demorar entre a resposta e o envio real, repete `ask` com o `pendingId`.
3. Em `refuse`, não executa e devolve `message`. Em `wait`, aguarda `settled`. Qualquer erro do módulo vale como recusa.
4. A porta **não** grava recusa por mandato, pendência nem aviso: o módulo faz isso (registro da execução, Auditoria, um aviso por execução). Os eventos próprios dela (`gate-refused`, `outside-content-read`, `data-egress`) ela grava com `record`, com `subject`, `responsible` e `runId` vindos de `unattended`.
5. Turno que atende uma ligação cadastrada é, para o módulo, sem pessoa: `unattended` devolve `subject.kind: "link"`, e `ask` decide pelo liberado na ligação, que o módulo lê de uma fonte registrada pela 13-14.
6. Turno com pessoa não grava `WorkEvent`: não há `subject`. Fica no registro de decisões e na Auditoria.

### Evento de acompanhamento

As mudanças vizinhas gravam o que querem mostrar na tela de Automações por uma função só (`server/host/automation-log.ts`):

```ts
export interface WorkEvent {
  at: number;
  type: "mandate-refused" | "mandate-waiting" | "mandate-answered"
      | "gate-refused" | "outside-content-read" | "data-egress" | "group-without-responsible";
  subject: { kind: "routine" | "webhook" | "app" | "channel" | "external-agent" | "group" | "link"; id: string };
  responsible?: string;             // chave p_ da pessoa
  runId?: string;
  threadId?: string;
  cls?: ActionClass | "native";
  tool?: string;
  source?: string;                  // de onde veio o conteúdo (nome curto)
  reason?: string;                  // código, traduzido na tela
  needsAttention: boolean;          // entra no filtro "precisa de mim"
}
record(event: WorkEvent): void;
```

Nenhum campo leva conteúdo de conversa, chave ou endereço completo. Quem grava chama `record` a cada ocorrência; o registro junta as iguais da mesma execução numa linha com contagem. `type` novo é uma entrada a mais na lista, com a frase dele.

## Emenda de 2026-12-27: texto que o autor ainda não confirmou

**Problema.** O mandato fica preso à automação e ao autor, não ao texto. Pelo mensageiro, a pessoa age sem as permissões administrativas (spec 2026-12-27-84, D4), mas podia trocar por lá as instruções de uma automação com mandato e executá-la: a automação rodava com a autoridade inteira. Uma linha de trabalho aberta por um evento de fora também podia escrever automação em nome do autor do canal.

**Decisão do usuário.** Pergunta apresentada pelo Chefe: “A. A automação alterada pelo mensageiro roda com o corte de permissões até a pessoa confirmar na web (recomendo). B. Recusar essa mudança pelo mensageiro. C. Deixar como está.” Resposta em 2026-12-27, a esta e a outras duas perguntas apresentadas juntas: “Prossiga com as recomendações.” Vale a opção A.

1. **Marca.** A automação guarda `unconfirmed` quando o texto, ou a criação, veio de um turno com palavras de um mensageiro, de um evento de fora ou de uma linha de trabalho aberta de fora, inclusive no trabalho que ela repassa. Linha cujo tipo não se sabe conta como de fora. Vale para rotina, webhook, evento de app e canal de entrada. O canal de entrada já recusa qualquer mudança em turno de evento de fora, e isso não muda.
2. **Efeito.** Enquanto a marca existe, todo turno da automação perde as permissões administrativas do autor, menos `bots.trust`: no horário marcado, em `run_now`, por evento, no trabalho que ela repassa e quando outro motor assume a execução. As leituras administrativas também ficam fora. O mandato não muda: as classes liberadas continuam valendo para o que não é administrativo.
3. **Execução na fila.** A execução copia a marca junto com o texto. Confirmar depois não libera uma execução que já levava o texto antigo.
4. **Quem tira.** Só o autor, na web: confirmando a versão que leu, salvando uma mudança no que ela faz, ou aprovando o cartão que liga o canal de entrada, que mostra tudo. Se a automação mudou depois de lida, a confirmação é recusada.
5. **O que não tira.** Ligar e desligar, mudança feita por um bot (mesmo pedida na web), desfazer, assumir a automação e restaurar um backup.
6. **Continuação.** A continuação que o servidor marca para depois do limite de uso leva a marca quando o turno que parou tinha palavras de um mensageiro.

## Emenda de 2026-12-28: automação que escreve primeiro a gente de fora

**Motivo.** Uma automação roda sem ninguém olhando. Sem uma autorização dada antes, ela só avisaria usuários, e um processo sozinho não conseguiria avisar um cliente ou um paciente.

**Decisão do usuário.** Em 2026-12-28, “Todas recomendações”, relatado pelo Chefe: U2 da [spec](../../contexts/integracoes-e-servicos/specs/2026-12-27-bot-que-escreve-primeiro.md). Ver o [registro](../../changes/decisions/2026-12-28-respostas-dos-canais.md).

1. **Campo novo no mandato, opcional:** a quem, de onde vem o contato, por que ele espera a mensagem e quantas por dia. Ausente, a automação não escreve a gente de fora.
2. **Quem autoriza** é o responsável pela automação, só na web. Conversa, bot e outra automação não autorizam nem ampliam.
3. **A fonte.** O servidor só aceita número que apareceu, naquele turno, no resultado da ferramenta ou no campo do evento autorizado. Número escrito pelo modelo, ou lido em outro lugar, é recusado.
4. **Só recorta.** Continuam valendo a permissão da ligação, a regra de início dela, os limites, o horário e o pedido de parar. Vale sempre o menor.
5. **Texto não confirmado não inicia.** Com a marca da emenda anterior, a automação não escreve primeiro a gente de fora.
6. **Repasse a outro bot** não amplia a autorização.

Vale a partir da entrega que a implementa: P12 da 97.

## Emenda de 2026-12-28: demanda sem pessoa

**Motivo.** Um bot acordado para uma demanda sem pessoa e sem automação rodava comandos em acesso total, ou com o comando em “sempre permitir”, sem ninguém ter autorizado.

**Decisão do usuário.** Em 2026-12-28, “Todas recomendações”, relatado pelo Chefe. Ver o [registro](../../changes/registro/2026-12-27-81.md).

1. **Só o mandato autoriza.** Sem pessoa e sem automação não há mandato, então a ação é recusada. O nível do bot e o que ele sempre pode não contam. Vale também quando a pessoa da demanda não alcança mais o bot.
2. **Herança.** A demanda que um bot abre no turno de uma automação guarda qual é, e responde ao mandato dela, conferido a cada ação. Só o servidor grava isso, na criação. Se turnos de automações diferentes, ou de nenhuma, correm na mesma conversa, não há herança. O agente de fora não passa a autoridade dele adiante.
3. **Aviso.** Quem responde pelo grupo, ou o dono do bot sem grupo, recebe um aviso na caixa de entrada, uma vez por demanda, sem o texto dela.
4. **Sem mandato novo.** Grupo e bot não ganham mandato próprio.

## Decisões do usuário

Em 2026-12-24, depois de ler a lista de perguntas: “Prossiga com as recomendações” (repassado pelo orquestrador). Valem na opção recomendada a Q706, a Q707, a Q713, a Q715, a Q719, a Q768, a Q771, a Q774 a Q777 e a Q787 (opção a, com `mandate.own`). Do mesmo dia: a web serve para visualizar como a estrutura de agentes funciona e para configurá-la; a conexão com o agente de outra pessoa é só pelo agente (2026-12-13-14).
