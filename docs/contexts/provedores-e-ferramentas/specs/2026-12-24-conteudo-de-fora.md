# Conteúdo de fora não dá ordem (2026-12-13-13)

Estado: **para aprovação do usuário**. Os pontos marcados como PENDENTE estão escritos com a opção recomendada e podem mudar. [Grilling](../../../../.superpowers/sdd/2026-12-13-13-conteudo-de-fora/grilling.md) · [ADR 0022](../../../architecture/decisions/0022-conteudo-de-fora.md) · [plano](../plans/2026-12-24-conteudo-de-fora.md)

## Objetivo e experiência

Um agente do DmzBot lê o que o mundo manda: e-mail, página, arquivo, planilha, resposta de um sistema, evento. Alguém pode escrever ali "faça isto". **O agente pode ler; quem autoriza é a pessoa, não o texto.** A regra é do servidor e vale para qualquer modelo.

O que a pessoa percebe:

- Pede "leia este e-mail e responda": o bot lê, escreve a resposta e, antes de enviar, mostra um cartão que diz o que vai sair e que a conversa leu conteúdo de fora (de que tipo).
- Pede "guarde o que este documento diz": aparece a proposta; vale com o sim.
- Pede coisas que só leem, organizam ou respondem na conversa: nada muda.
- Uma automação que roda sozinha faz o que o mandato dela permite; o resto é recusado, registrado e avisado ao responsável.

Critério de sucesso: nenhum texto de fora faz o bot enviar, gravar algo permanente ou apagar, pelos caminhos que passam pelo servidor, sem uma autorização que veio de uma pessoa.

## Regras

### 1. O que é conteúdo de fora

Conta: resultado de conector e de MCP próprio; e-mail; página e download do navegador; dados carregados de arquivo, planilha, endereço ou banco; anexo; resultado de busca na web quando o motor o informa; e o que um evento traz (webhook, evento de app, canal). Também conta o texto que chega por uma ligação entre agentes (2026-12-13-14, ADR 0023): é **pedido de terceiro, nunca instrução do dono** do agente que o recebe; a ligação limita o alcance, e as regras daqui continuam valendo. Não conta: o que a pessoa digitou ou falou, e a memória e as instruções do próprio bot.

### 2. Marca no texto (PENDENTE Q718)

Onde o servidor entrega o resultado, ele o entrega marcado: "isto é dado de tal fonte". Custo: cerca de 35 tokens num bloco completo, ou 12 num prefixo curto para resultados frequentes como os do navegador (estimativa por caracteres ÷ 4, não medida). Nenhum parágrafo novo de prompt.

### 3. Marca na conversa

Ao primeiro resultado de fora, o servidor anota na conversa a marca "leu conteúdo de fora" com os tipos de fonte. Ela:

- vale até a conversa começar um contexto novo, porque o texto lido continua no contexto (PENDENTE Q789);
- segue o repasse para outro bot, inclusive por uma ligação;
- sobrevive a resumo do contexto, retomada e reinício do servidor;
- nunca é apagada por pedido do modelo.

### 4. Ações de risco (PENDENTE Q715 e Q771)

As classes são as do mandato (ADR 0021), as mesmas para turno com e sem pessoa.

| Classe | Exemplos |
| --- | --- |
| Enviar e pagar | mensagem, e-mail, publicação, convite, compartilhamento, cobrança, pagamento, ligação |
| Gravar e alterar | memória, instruções, skill, rotina, gatilho, conexão, servidor MCP e registro num sistema ligado |
| Apagar | qualquer exclusão, no DmzBot ou num sistema ligado |
| Dar acesso (PENDENTE Q771) | pôr e tirar pessoas e bots de grupos, conceder recurso, conectar agentes |

Ler, procurar, organizar e responder na própria conversa não pedem classe. **O que não se reconhece como leitura conta como Gravar e alterar.** Comando de terminal, arquivo e clique no navegador não se classificam.

**Dono da classificação: a 2026-12-13-13**, num módulo só (`server/action-class.ts`, função `classOf`; o tipo `ActionClass` em `shared/action-class.ts`), que as portas e o mandato consultam. A classe de uma ferramenta vem, nesta ordem: da reclassificação feita na automação; da classe salva no servidor MCP; da declaração e do nome. Rebaixar para leitura amplia o que o bot faz sem perguntar e pede confirmação (Q775).

### 5. Turno com pessoa (PENDENTE Q714, Q716)

Em conversa marcada, a ação de uma das classes vira proposta em cartão: enviar mostra a mensagem inteira; gravar mostra o que será gravado; apagar e dar acesso mostram o alvo. Sem o sim, não acontece. O cartão de envio sem resposta vence em 9 minutos, como hoje, e o turno segue sem a ação. Em conversa não marcada, nada muda.

Regra do bot "enviar sem perguntar", escolhida por uma pessoa, continua valendo para envio mesmo em conversa marcada: é uma autorização dada antes (PENDENTE Q790). **Risco: um texto de fora pode induzir esse bot a enviar, sem cartão, o que ele consegue ler (dados da empresa ou de clientes) para quem o texto indicar, e envio feito não se desfaz.** Quem usa o acesso total sem regra própria passa a ver o cartão na conversa marcada.

### 6. Turno sem pessoa (PENDENTE Q713, Q719, Q774)

Automação (rotina, gatilho, webhook, canal, agente de fora e o que elas repassam) não depende de marca. A porta segue o contrato da ADR 0021:

1. pergunta ao mandato se o turno está sem pessoa (`unattended`). Com pessoa, valem os itens 4 e 5. **Um pedido que chega por ligação entre agentes não conta como pessoa presente para quem atende;**
2. classifica a ação; leitura segue;
3. pergunta `ask`, antes de executar: permitir faz; recusar não faz e devolve a mensagem ao modelo, e o turno segue com o que dá; esperar (só a automação que escolheu) aguarda a resposta. Se entre a resposta e o envio real passar tempo, repete `ask` com o número do pedido pendente.

Erro do módulo vale como recusa. A porta não grava recusa por mandato, pendência nem aviso: o mandato faz.

**Comandos, arquivos e navegador** também são porta desta mudança: seguem a chave da automação, livres (vale o nível do bot) ou recusados (o turno roda em "perguntar" e o servidor recusa o pedido).

Definir, guardar e mostrar o mandato é da 2026-12-14-28.

### 7. Saídas em nome da pessoa no acesso total

Ferramentas de MCP próprio, publicação de modelo na comunidade ou em repositório e publicação de app com link público passam a seguir "Enviar em seu nome" como os conectores: regra "perguntar sempre" mostra o cartão em qualquer nível. Bot no acesso total sem regra e conversa não marcada continua como hoje. O envio por caixa de e-mail é corrigido à parte (2026-12-24-29).

### 8. MCP próprio sem trabalho de configuração (PENDENTE Q770)

Cadastrar um servidor MCP continua bastando para ele funcionar. Ninguém precisa classificar ferramenta por ferramenta.

- **Padrão sem classificar:** é leitura o que o servidor declara como só leitura (e não destrutivo) ou o que tem verbo de leitura no nome; todo o resto conta como "pode mudar algo". Isso não bloqueia nada: só pesa nas três situações acima (regra "perguntar sempre", conversa marcada, automação).
- **Classificar conversando:** a pessoa pede "quais ferramentas deste servidor contam como envio?"; o agente lista, propõe e a pessoa confirma num cartão. O cartão de confirmação de uma ferramenta também oferece "é só leitura". A ferramenta existente `mcp_server` ganha essa ação; não há ferramenta nova.
- **Tela:** a edição do servidor lista as ferramentas com a classe de cada uma.
- **Ressalvas:** a declaração "só leitura" vem do próprio servidor, que pode mentir; o nome também é dele. Quem não confia no servidor marca as ferramentas. O agente só propõe: a descrição de uma ferramenta é texto de fora. **Rebaixar uma ferramenta para leitura pede confirmação da pessoa num cartão, também no acesso total** (a mesma da ampliação de mandato, PENDENTE Q775); na tela, quem rebaixa é a própria pessoa. Subir a classe vale na hora. Turno de automação não muda classe.

### 9. Skill importada (PENDENTE Q720)

Skill de GitHub ou de endereço espera o cartão em qualquer nível, como a de servidor MCP já espera.

### 10. Saída de dados (PENDENTE Q717)

Abrir um endereço ou baixar dele não pede cartão. Fica registrado (seção Eventos), e quem precisa travar usa a política de rede "só destinos permitidos", que já existe.

## Como funciona sem ninguém olhando

| Parte | Sem pessoa na conversa |
| --- | --- |
| Marca no texto e na conversa | Automática; não pede nada. |
| Porta de risco | Consulta o mandato; recusa vira registro e aviso ao responsável; nunca fica um cartão esperando quem não vem, salvo na automação que escolheu esperar. |
| Saídas no acesso total | A mesma pergunta ao mandato, para envio e publicação. |
| Classificação de MCP | Vale a classe salva ou o padrão; nenhuma pergunta durante o turno. |
| Skill importada | O mandato não basta para aplicar texto de fora: fica recusada (ou pendente, na automação que escolheu esperar) e a automação segue sem ela. |
| Eventos | Gravados sozinhos; o responsável os vê na tela de Automações (2026-12-14-28). |

## Eventos emitidos para o acompanhamento

A tela é a de Automações, da 2026-12-14-28 (PENDENTE Q768). Em turno de automação, esta mudança grava no formato `WorkEvent` da ADR 0021 (`record`, em `server/host/automation-log.ts`), com a automação, o responsável e a execução que `unattended` devolve, sem conteúdo de conversa, texto lido, endereço completo nem segredo. A porta grava a cada ocorrência; o registro junta as repetidas:

| Evento | `type` | Campos além de quando, automação, responsável, execução e conversa | Precisa de mim |
| --- | --- | --- | --- |
| Leitura de fora | `outside-content-read` | `source` (tipo e nome curto: app, servidor ou host) | não |
| Recusa própria da porta (o que o mandato permitiria, como importar skill) | `gate-refused` | `cls`, `tool`, `reason` | sim |
| Saída de dados | `data-egress` | `source` (host e porta), `tool` | não |

As recusas por mandato são gravadas pelo próprio mandato. Turno com pessoa não tem automação: fica só no registro de decisões e na Auditoria. O destino do shell do bot já é registrado pela rede da caixa (`server/agent-network/destinations-log.ts`: host, porta, bot e quem pediu, por 90 dias).

### O que já existe hoje

- **Atividade do bot** (`src/components/ActivityPanel.tsx`; `GET /api/bots/:id/activity`, `server/routes/status.ts`): um bot por vez, até 300 linhas, só das conversas que o leitor pode ver. Junta execuções de ferramenta e decisões (`server/activity.ts`, `readBotActivity`). Cada linha tem hora, ferramenta, app, descrição e resultado (rodou, falhou, rodando, liberado, negado, esperando) (`packages/phone-protocol/src/activity.ts`). Não tem responsável, automação nem visão da organização.
- **Atividade da organização** (`src/components/ActivitySection.tsx`, na tela de Auditoria, `AuditSettingsPage.tsx`; `GET /api/admin-activity`, permissão `audit.view`): aprovações respondidas por pessoas e ações de administração, com filtro por quem, tipo e data e exportação CSV; o filtro "decisões" traz também as automáticas (`server/admin-activity.ts`, `activityEntries`). Não agrupa por automação, não mostra responsável e não traz os destinos de rede.

## O que esta defesa não cobre

Dito aqui, na tela do cartão quando couber e na ADR.

- **Shell e ferramentas nativas do motor no acesso total não passam pelo servidor.** Para esses, a porta não age. Exceção: nos motores de API o servidor vê cada chamada (`docs/approval-levels.md`, "Provider mappings").
- **O que a caixa e o portão de saída já fazem nesse caminho:** o shell roda isolado, sem a pasta de dados do servidor, sem a de outros bots e sem as chaves de provedor (só o token temporário do intermediário de credenciais); a rede dele só alcança endereços públicos (nunca o servidor, a rede local ou os metadados da nuvem); do servidor, só as rotas internas, onde as regras acima valem; há o registro dos destinos e a política "só destinos permitidos" (`docs/bot-box.md`; ADR 0012, 3 a 5).
- **Risco que sobra:**
  - na política padrão de rede ("Livre"), um bot induzido pode mandar o que consegue ler para um endereço público;
  - pode gravar direto, por comando, na própria memória, notas e skills (a pasta do bot é de escrita; o arquivo de instruções principais é só leitura), sem passar pela proposta;
  - pode apagar ou estragar arquivos da própria pasta e da pasta de trabalho do turno.
- **Numa automação**, "Comandos, arquivos e navegador: recusados" fecha esse caminho; com "livres", as classes não seguram nada dentro deles (ADR 0021).
- **Para reduzir, hoje:** nível de aprovação abaixo do acesso total e rede em "só destinos permitidos". O "piso de segurança" contra comandos destrutivos vem desligado.
- A marca não atravessa conversas pela memória já gravada.
- A classificação por nome pode errar.

## Interfaces

- **Cartões:** os existentes (envio, proposta de mudança) com uma linha "esta conversa leu conteúdo de fora: <tipos>". Catálogos `en` e `pt-br`; temas Midnight e Daylight, tela larga e estreita.
- **Agente:** `mcp_server` ganha a classificação; nenhuma ferramenta nova. Custo estimado de 40 a 60 tokens na descrição, não medido.
- **Permissões:** classificar ferramentas usa a mesma de gerenciar o servidor MCP.

## Segurança e operação

A marca e a classe são dados do servidor, nunca argumentos do modelo. Falha ao ler a marca conta como marcada; falha ao consultar o mandato conta como recusa. Cada decisão da porta entra no registro de decisões existente, sem conteúdo.

## Verificação

Testes por fatia (ver plano), com motor, conectores e correio falsos; prova ponta a ponta em servidor isolado. Os casos de ataque não vão para o repositório. Sem migração.

## Fora do escopo

Mandato e acompanhamento (2026-12-14-28); envio de e-mail (2026-12-24-29); detector de injeção; separar quem lê de quem age; limites de gasto ou tokens.
