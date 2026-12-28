# ADR 0023 — Ligações entre agentes

> **Emendada pela [ADR 0032](0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md)** (2026-12-25, mudança 2026-12-13-14): o item 1.2, na ligação grupo→grupo, que tem um sentido e se lê na tela da ligação, sem sala dos responsáveis. O texto original não muda.
>
> **Emendada pela [ADR 0038](0038-ligacao-da-administracao-e-entre-bots-pessoais.md)** (2026-12-28, mudança 2026-12-27-88): os itens 2.1, 2.3 e 2.4, na ligação feita pela administração, e os itens 3 e 4, entre dois bots pessoais. O texto original não muda.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-24 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-14 (absorve a 2026-12-17-40); 2026-12-13-11 (grupos); 2026-12-14-28 (recusa e mandato) |
| Complementa | ADR 0021 (mandato das automações) e [ADR 0014](0014-modelo-da-organizacao.md) (grupos) |
| Emenda | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md), item 2; [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), item 1 |

Aceita pelo usuário em 2026-12-24 (“Prossiga com as recomendações”, relatado pelo Chefe), sobre as Q778 a Q786 e Q791 a Q794 do [grilling](../../../.superpowers/sdd/2026-12-13-14-ligacoes-entre-agentes/grilling.md). A implementação está em andamento; o que já entrou está no registro da [2026-12-13-14](../../changes/registro/2026-12-13-14.md).

## Contexto e problema

Um agente só pede algo a quem tem os mesmos leitores (`server/peer-roster.ts`), com dois caminhos à parte: o DmzBot da pessoa para os bots que ela pode usar e a coordenação entre departamentos. O agente pessoal de alguém não alcança o de outra pessoa, e cada caso novo pediria mais uma exceção. O produto é um motor de agentes para qualquer processo, e a rede entre agentes pessoais, de grupo, de segundo plano e de fora precisa de uma regra só.

## Decisão

### 1. A ligação

1. **Ligação** é a permissão, dada antes, para um agente aceitar pedidos de outro: `de`, `para`, o que pode (perguntar, pedir trabalho, avisar), o que o destino pode usar (fontes e classes de ação), arquivos, rodadas, validade, quem pediu, quem concedeu e estado (pendente, ativa, pausada, desfeita).
2. As pontas são um bot, os agentes de uma pessoa, um grupo (ADR 0014) ou um agente de fora. Um grupo como ponta diz quem entra: **os agentes das pessoas do grupo** ou **os bots do grupo**; neste caso (Q791): só o coordenador (padrão; sem coordenador, a ligação fica inativa) ou todos os bots, como opção da ligação. É o único objeto (Q778); a ligação entre grupos (ADR 0014) é uma ligação grupo→grupo desta ADR, nos dois sentidos, com a sala dos responsáveis. A tabela de ligações, genérica nas duas pontas, mora no `identity.db`.
3. Tem um sentido; mão dupla são duas ligações criadas juntas.
4. Uma **função única** de alcance responde: a regra base (os mesmos leitores e, com grupos, a regra de grupo da ADR 0014, item 3.2: mesmo grupo se fala e o ajuste entre grupos, Q699) ou uma ligação ativa. Os caminhos à parte de hoje viram ligações: o do DmzBot da pessoa, calculada a partir do acesso “conversar”, sem cadastro; o da coordenação entre departamentos, do mesmo modo até os departamentos saírem. A regra de grupo (ADR 0014) se soma dentro da mesma função.
5. Ligação não dá acesso a conversa, a memória pessoal nem a configuração, e não se repassa: quem atende não usa a ligação de quem pediu para alcançar um terceiro.

### 2. Quem concede e quem aceita

1. Quem concede é o dono do destino: a própria pessoa, para os agentes dela; quem gerencia o bot, para bot de grupo ou de organização (Q783).
2. Um ajuste da instalação decide sobre as ligações entre agentes de pessoas diferentes e entre grupos (grupo→grupo): só os donos (nos grupos, os responsáveis), também o admin, ou ninguém (Q779). É ele que desliga as ligações entre grupos quando o ajuste da Q699 está em “nunca”.
3. Convite e aceite acontecem na conversa com o agente, sem botões (decisão de 2026-12-13). O servidor só aceita o ato quando o turno é da própria pessoa que concede, numa conversa privada dela, sem conteúdo de fora no turno; a resposta diz o que foi liberado e que basta pedir ao agente para desfazer.

   **Decisão do usuário (2026-12-24, relatada pelo Chefe, em resumo):** para quem interage direto com o agente, qualquer conexão com o agente de outra pessoa é feita só pelo próprio agente dela, sem UI. A interface web serve para visualizar como a estrutura agêntica está funcionando (fluxos, processos, ligações, pedidos) e para configurar a estrutura. Reforça a Q100. Convidar, aceitar, aprovar, limitar, pausar e desfazer ligação entre agentes de pessoas existem só na conversa (`agent_link`): a web não tem botão para isso. Desfazer também é só pela conversa (Q793). Risco aceito, a rever se aparecer em uso: o corte depende de o modelo entender o pedido; a alternativa é um botão na visualização que só pausa ou desfaz. O que é estrutura (Q794): (o ajuste do item 2.2, grupo→grupo, agentes de fora e quem pode pedir a um bot de grupo ou de organização) continua configurável na web e pelo agente.
4. Criar, aceitar ou ampliar ligação é da classe **Dar acesso** (ADR 0021) e só uma pessoa presente o faz. Automação nunca cria, aceita nem amplia ligação, mesmo com essa classe no mandato dela. Reduzir, pausar e desfazer valem na hora, para os dois lados.
5. A ligação pausa quando quem a concedeu fica desativado, perde o bot ou perde o que ela libera, e volta quando volta a poder, como as rotinas (ADR 0012, item 6).
6. O ajuste entre grupos da ADR 0014 (“livre”, “coordenadores e ligações”, “nunca”) vale só para o alcance padrão: a ligação explícita passa, e quem desliga ligações é o ajuste do item 2.2. (Q699, da 2026-12-13-11.)

### 3. Autoridade de quem atende (emenda ao item 1 da ADR 0012)

Cada ligação tem um modo (Q780):

1. **Com o que quem pede já pode** (padrão): vale o item 1.4 da ADR 0012, origem ∩ dono do destino ∩ configuração do destino.
2. **Com o que foi liberado na ligação:** o conjunto é dono do destino ∩ configuração do destino ∩ liberado na ligação. A autoridade de quem pede decide só se ele pode pedir. O item 1.4 deixa de se aplicar a esse passo; nada excede o dono do destino.

Nos dois modos, num pedido por **ligação cadastrada**: o turno de quem atende não é de pessoa presente e nunca abre cartão, e o que a ligação não libera é recusado e registrado; quando a origem é uma automação, o destino também não passa do mandato dela, e o que está dentro da ligação e fora só desse mandato segue a opção da automação (recusar ou esperar). O **caminho calculado** do DmzBot de uma pessoa para os bots que ela já usa continua como hoje: o bot atende numa conversa privada dela, no nível de aprovação dele, e o que ele pergunta ou pede para aprovar é dela (`server/ask-routing.ts`, `askedPerson`); quando quem está por trás é uma rotina dela, vale o mandato da rotina. Nos dois modos, o texto recebido é pedido de outra pessoa, nunca instrução do dono, e o conteúdo de fora segue a ADR 0022.

Sem nada dito, o destino usa só o conhecimento comum do bot (Q781).

### 4. Quem lê (emenda ao item 2 da ADR 0011)

O pedido atendido roda numa conversa do bot de destino cuja audiência é a de quem concedeu (a pessoa; ou, em bot de grupo e de organização, quem já lê a parte comum dele, conforme a conversa de origem permitir). Quem pediu recebe só a resposta e os arquivos anexados a ela, na conversa de origem, com a audiência dela (Q782). A ligação grupo→grupo tem a sala dos responsáveis: a conversa dela é lida só pelos responsáveis dos dois grupos, exceção à regra de quem lê ver os dois bots. A web mostra essa conversa e as ligações só para leitura. Essa conversa não grava na memória privada de ninguém nem na comum do bot. No caminho calculado do DmzBot (item 3) continua valendo a conversa privada de quem pediu, como hoje.

### 5. Sem pessoa olhando

Automação só alcança por ligação cadastrada o que o mandato dela lista em `mayAsk` e o que já está ligado; a função de alcance pergunta por `askPeer`. Faltando um dos dois, o servidor recusa, registra na execução e na Auditoria, sem conteúdo, e avisa o responsável. Nada espera um cartão, salvo a automação que escolheu esperar (ADR 0021).

### 6. Agentes de fora

Runtime externo, API do bot e bot de outro DmzBot são pontas “de fora”: quem gerencia escolhe quais bots enxergam cada um. O que chega deles é dado de fora (Q784). Até essa escolha existir, os agentes de outro servidor seguem como hoje (Q792).

## Alternativas

- **Mais uma exceção por caso** (pessoa com pessoa, pessoa com grupo): quatro regras para conferir quem fala com quem.
- **Mesmos leitores para sempre:** impede a rede que o produto quer.
- **Uma conversa compartilhada entre os dois lados:** mostraria a quem pede o raciocínio e as ferramentas do destino.
- **Grupo comum como único jeito de ligar:** obriga a criar estrutura para uma conversa pontual e dá acesso demais.

## Consequências

- **Benefícios:** um lugar para saber quem pede a quem; o agente pessoal alcança qualquer outro com permissão; automação autorizada antes; a 17-40 sem regra própria.
- **Custos:** uma tabela de ligações, uma audiência nova, uma ferramenta do agente e telas de visualização.
- **Riscos:** quem lê o “sim” da pessoa é o modelo (o servidor confere autor e conversa, não o sentido); uma ligação ampla leva informação de um dono a outro agente; o não repasse precisa de teste.
- **Contextos afetados:** Servidor e conversas (alcance, conversa da ligação), Identidade e acesso (tabela, permissões, auditoria), Provedores e ferramentas (autoridade, ferramenta, portas), Interface e desktop (telas).

## Migração e verificação

Sem instalação em produção: nenhuma migração. Evidências: e2e com duas pessoas, um grupo e duas automações (aceite só pelo dono; leitura de cada lado; recusa sem pessoa; não repasse; desfazer no meio de um pedido); teste que prova que a função de alcance é o único caminho. Aceita, atualiza os `context.md` afetados.
