# Spec — Ligações entre agentes (2026-12-13-14)

> Aprovada pelo usuário em 2026-12-24 (“Prossiga com as recomendações”). Fontes: [grilling](../../../../.superpowers/sdd/2026-12-13-14-ligacoes-entre-agentes/grilling.md) e [ADR 0023](../../../architecture/decisions/0023-ligacoes-entre-agentes.md) (`accepted`).

## Objetivo e experiência

**Problema.** Hoje um agente só pede algo a outro quando as mesmas pessoas leem os dois. O meu agente não fala com o do meu colega, e um time de agentes em segundo plano só se ajuda se tiver os mesmos leitores.

**Resultado.** Uma **ligação** diz quem pode pedir a quem, para quê, usando o quê e até quando. Ela é combinada antes e qualquer lado a desfaz. Entre agentes de pessoas, tudo se faz **só conversando com o próprio agente** (decisão do usuário de 2026-12-24); a web mostra como a rede está funcionando e configura a estrutura.

### Três histórias

**a) Meu agente pede algo ao agente de um colega.**
Ana diz ao agente dela: “liga com o agente do Bruno para marcar horários”. O agente dele avisa Bruno, que responde na própria conversa: “aceito, só a agenda, por um mês”. Depois Ana pede: “vê um horário com o Bruno na quinta”.
- *Quem autorizou e quando:* Bruno, no dia do convite (Q779, Q780).
- *O que cada um lê:* Ana lê só a resposta. Bruno lê o pedido e a resposta que o agente dele deu, numa conversa da ligação que só ele vê (Q782).
- *Onde volta:* na conversa em que Ana pediu.
- *Acompanhamento:* na visualização das ligações do agente dela, cada um vê a ligação, o último uso e recusas; só Bruno vê o conteúdo, na conversa dele.

**b) Meu agente pede algo a um agente de segundo plano de um grupo.**
O grupo Financeiro tem o agente “Cobranças”, que roda sozinho. A responsável, Gina, liga “os agentes das pessoas de Vendas” a ele, para perguntar e para emitir segunda via. Ana pede ao agente dela a segunda via de um cliente.
- *Quem autorizou:* Gina, quando criou a ligação (Q783).
- *O que cada um lê:* Ana lê a resposta e o arquivo. Gina vê que houve o pedido, de quem, e o resultado; a conversa privada de Ana, nunca.
- *Onde volta:* na conversa de Ana.
- *Acompanhamento:* na ligação, na tela de Ligações: as recusas e o Histórico (pedido, de quem, como terminou), sem o texto. Se o agente precisar de algo que a ligação não libera, recusa, e Gina é avisada. (Emenda de 2026-12-26, [Q912](../../../changes/decisions/2026-12-26-ligacoes-q910-q912.md): antes dizia a tela de Automações.)

**c) Dois agentes operacionais se pedem trabalho sem ninguém olhando.**
Um agente de Compras, acordado por um sistema, pede a um agente de Estoque a reserva de itens. Antes de ligar, a responsável de Compras pôs no mandato “pode pedir a: Estoque”, e o responsável do Estoque criou a ligação para reservar.
- *Quem autorizou:* os dois responsáveis, na configuração.
- *O que cada um lê:* cada responsável vê as execuções do próprio agente; Compras recebe o resultado.
- *Onde volta:* na execução de Compras, que continua.
- *Acompanhamento:* na linha de Automações de quem tem a automação; o agente que só atende não tem linha lá, e quem responde por ele acompanha na ligação. (Emenda de 2026-12-26, [Q914](../../../changes/registro/2026-12-13-14.md): antes dizia “nas duas linhas de Automações”.) Sem ligação ou fora do mandato: não acontece, fica registrado e o responsável é avisado. Ninguém espera um cartão.

## Escopo

**Incluído:** ligações entre agentes pessoais, de grupo, de segundo plano e de fora; convite, aceite, limite, pausa e desfazer pela conversa; visualização na web das ligações e dos pedidos; ajuste da instalação sobre ligações entre pessoas; aviso, registro e acompanhamento; a coordenação entre grupos como um tipo de ligação.

**Fora:** protocolo novo para agentes de outros produtos; achar agentes fora da instalação; repasse em cadeia; limites de gasto ou de tokens; aplicativo de desktop ou celular.

**Entrega em duas etapas.** Primeiro, sem esperar os grupos: agente pessoal com agente pessoal, agente pessoal com um bot específico e agentes de fora, respondendo com o conhecimento comum do bot (recusa da 2026-12-14-28; marca de conteúdo de fora da 2026-12-13-13 para o aceite). Depois: liberar apps e ações (portas da 2026-12-13-13), automações sem pessoa (mandato da 2026-12-14-28) e grupo como ponta (2026-12-13-11). A história (a) com a agenda e a (b) com o grupo ficam completas na segunda etapa.

## Design

- **Quem concede** é o dono de quem atende: a pessoa, para os agentes dela; quem gerencia o bot, para os de grupo e organização. Quem já pode conversar com um bot de grupo não precisa de ligação, como hoje: o bot atende numa conversa privada dessa pessoa e, se precisar de aprovação, pergunta a ela.
- **Pedido por ligação combinada** nunca abre cartão para ninguém: o que não foi liberado é recusado e registrado. Automação nunca cria, aceita nem amplia ligação.
- **Quem pede** pode ser o agente de uma pessoa, um bot, os agentes das pessoas de um grupo ou um agente de fora. Uma direção; “um pelo outro” cria duas.
- **Grupo como ponta** tem dois sentidos: os agentes das pessoas do grupo, ou os bots do grupo (para filas que se passam trabalho). Nos bots, entra só o coordenador por padrão, ou todos, se quem cria escolher (Q791). Sem coordenador, no padrão a ligação fica parada e a tela diz por quê.
- **Entre grupos:** a ligação grupo→grupo é criada pela tela ou pela conversa, tem um sentido e não tem sala: os responsáveis dos dois grupos, e dos de cima, leem cada pedido e a resposta final na tela da ligação ([ADR 0032](../../../architecture/decisions/0032-ligacao-entre-grupos-um-sentido-e-leitura-na-tela.md)).
- **O que se libera** (Q780, Q781): por padrão, o agente atende só com o que quem pede já pode e com o conhecimento comum do bot. O dono pode liberar mais: agenda ou outro app dele, memória, arquivos e classes de ação (enviar e pagar, gravar e alterar, apagar), nunca além do que ele próprio pode.
- **Bot compartilhado** (emenda de 2026-12-26, [Q910](../../../changes/decisions/2026-12-26-ligacoes-q910-q912.md)): libera só arquivos que quem o gerencia apontar; apps e classes de ação, não.
- **Ajuste da instalação** (Q779): “só os donos combinam” (nos grupos, os responsáveis), “precisa do admin” ou “ninguém”. Vale entre agentes de pessoas diferentes e entre grupos.
- **Ligação e grupos:** o ajuste entre grupos “nunca” vale só para o alcance padrão; uma ligação explícita passa, e quem desliga ligações, inclusive entre grupos, é o ajuste da instalação acima (Q699, dos grupos).
- **Validade** (Q785): opcional. Idas e voltas por pedido têm limite; o pedido é a raiz do trabalho, e os turnos que o retomam contam juntos (mudança 2026-12-27-03).
- **Desfazer:** vale na hora, inclusive para pedido em andamento, que não devolve resposta. O outro lado é avisado, sem motivo.
- **Ligação pausa** quando quem concedeu é desativado, perde o bot ou perde o que liberou.
- **De fora** (Q784): o admin cadastra; quem gerencia escolhe quais bots enxergam cada um. Até essa escolha existir, os agentes de outro servidor seguem como hoje (Q792).

## Interfaces e UX

- **Ferramenta do agente** `agent_link` (ver, convidar, aceitar, recusar, limitar, pausar, desfazer), carregada só quando usada. `list_bots` mostra quais colegas vêm por ligação.
- **Entre agentes de pessoas não há tela de ação.** A linha que confirma o aceite diz o que foi liberado e que basta pedir ao agente para desfazer. Se o admin precisar aprovar, ele também responde ao agente dele. Desfazer também é só pela conversa (Q793). Risco aceito, a rever se aparecer em uso: se o agente não entender o pedido, a pessoa não tem um corte por botão.
- **Visualização (somente leitura):** a pessoa vê as ligações do agente dela (com quem, o que pode, até quando) e os pedidos feitos e recebidos; quem administra vê a rede no mapa da equipe (quem alcança quem, pedidos em andamento, recusas). Quem concedeu continua vendo pedido e resposta (Q782), só para ler.
- **Configuração da estrutura na web (Q794):** o ajuste da instalação, ligação grupo→grupo, quais bots enxergam cada agente de fora e “quem pode pedir a este agente” num bot de grupo ou de organização; tudo também pelo agente.
- Telas em `en` e `pt-br`, teclado completo, 1440 e 390 px.
- Recusa em palavras do dia a dia, sem revelar o que há do outro lado.

## Segurança e operação

Cada item com teste: só o dono aceita, e só na própria conversa privada; turno sem pessoa não cria nem amplia ligação; ligação não abre conversa de ninguém; não há repasse; nada é executado fora do liberado; desfazer corta o que está em andamento. Auditoria registra criar, aceitar, mudar, desfazer e recusar, sem conteúdo. Risco aceito com o “sem botões”: quem entende o “aceito” é o modelo; por isso o que se libera por padrão é o mínimo e desfazer é só pela conversa (Q793).

## Verificação e mudança

e2e em servidor isolado com motor falso nas três histórias, mais as recusas; teste de que o alcance passa por uma função só; golden do catálogo. Atualiza os `context.md` de Servidor e conversas, Identidade e acesso, Provedores e ferramentas e Interface e desktop, e aceita a ADR 0023. Sem migração.

## Emenda de 2026-12-25

Por decisão do usuário ([ADR 0029](../../../architecture/decisions/0029-uma-instalacao-nao-fala-com-outra.md)), uma instalação não fala diretamente com outra: sai o que esta spec diz sobre agentes de outro servidor (Q784 e Q792) e sobre escolher quais bots enxergam cada agente de fora (Q794). “Agente de fora” passa a ser só um programa que entra pela API do bot ou pelo runtime externo, mostrado na visualização. Respostas a Q859 a Q864, Q866 a Q868: [emenda do plano](../plans/2026-12-24-ligacoes-entre-agentes.md#emenda-de-2026-12-25--o-que-falta).
