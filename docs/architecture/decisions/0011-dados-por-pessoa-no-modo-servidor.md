# ADR 0011 — Dados por pessoa no modo servidor: chave estável, audiência e acesso aos bots

> **Emendada pela [ADR 0034](0034-linha-por-chave-e-operador-do-bot.md)** (2026-12-27, mudança 2026-12-27-82): os itens 2.2, 2.3, 3.2 e 3.3 ganham o operador, a única exceção de leitura entre chaves, por bot da organização e com registro; o bot pessoal fica de fora. Vale a partir da entrega que a implementa. O texto original não muda.

> **Emendada pela [ADR 0023](0023-ligacoes-entre-agentes.md)** (2026-12-24, mudança 2026-12-13-14): o item 2 ganha a audiência da conversa de uma ligação e a sala dos responsáveis de uma ligação entre grupos. Vale quando a mudança for entregue.

> **Emendada pela [ADR 0020](0020-canal-de-entrada.md)** (2026-12-22, mudança 2026-12-22-15): os itens 2.1 e 2.5 ganham a audiência “quem usa o bot”, só para as conversas do canal de entrada. Vale a partir da entrega que a implementa, a fatia F5a. O texto original não muda.

> **Emendada pela [ADR 0014](0014-modelo-da-organizacao.md)** (2026-12-24, mudança 2026-12-13-11): os itens 2.5 e 3.2 ganham o grupo (sala do grupo e poder do responsável). Vale a partir das entregas que a implementam. O texto original não muda.

> **Emendada pela [ADR 0016](0016-somente-modo-servidor.md)** (2026-12-14, mudança 2026-12-14-26): a frase “O modo local não muda”, na abertura da decisão. O texto original fica onde é história: as demais menções ao modo local, ao servidor embutido e à confiança `service` descrevem o que valia antes dessa ADR.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-13 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-04; base para 2026-12-13-05, 2026-12-13-10, 2026-12-13-11, 2026-12-13-12 e 2026-12-13-14 |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-13-04-dados-por-pessoa/grilling.md), Q78 a Q102 |
| Emenda | 2026-12-14: no modo servidor não há conversa de equipe (itens 2.1 e 2.7), [decisão](../../changes/decisions.md#defeito-1-da-04); a rotina nascida numa conversa privada é da pessoa dessa conversa (item 2.1), [decisão](../../changes/decisions.md#rotinas-da-04); 2026-12-15: a conversa sem pessoa é lida só por quem tem `bots.manage` e lê o bot, e o registro ilegível impede a partida (itens 2.1, 2.7 e 3.3), [plano](../../changes/decisions.md#plano-da-14-16) da 2026-12-14-16; 2026-12-17: a conversa de rotina, webhook e gatilho de app é do autor, não do dono do bot (item 2.7), [decisão](../../changes/decisions.md#automacao-de-quem-criou) da 2026-12-17-39; 2026-12-22: as tabelas de dados de um bot seguem a audiência da conversa (item 2.8), [registro](../../changes/registro/2026-12-14-13.md) da 2026-12-14-13; 2026-12-22: só quem tem `bots.manage` troca o dono de um bot (item 4.2), [decisão Q477](../../changes/decisions/2026-12-22-analise-das-abertas.md), aplicada na [2026-12-17-41](../../changes/registro/2026-12-17-41.md) |
| Complementa | [ADR 0005](0005-identidade-e-acesso-e-cliente-servidor.md) (item 2) e [ADR 0010](0010-portao-de-permissoes-por-rota.md) (item 4.2) |

## Contexto e problema

A ADR 0005 promete um servidor compartilhado pela equipe de cada empresa, com dados separados por pessoa, e a ADR 0010 deixou essa separação para a 2026-12-13-04. Fatos levantados em 2026-12-13, na `main` em `e915d682c3`:

- A separação já existe no código herdado do Cloud: regra de audiência, camadas de memória, recusa de conversa alheia, dono do bot e encaminhamento de perguntas. Tudo depende de `CLOUD_TEAM`, que é sempre `null`, porque o servidor recusa o modo Cloud ao iniciar.
- No modo servidor, quem tem todas as permissões administrativas vê todas as conversas, e um membro vê as conversas de outras pessoas nos bots que enxerga.
- A pessoa tem duas identidades, nenhuma estável: a chave `p_` é um hash do e-mail, e o dono e o acesso do bot guardam o e-mail. Trocar o e-mail, que o `identity.db` permite mantendo o id, desliga a pessoa dos próprios dados.
- Rotinas, webhooks e conexões não registram dono.

A 10, a 11, a 12 e a 14 dependem de como a pessoa é identificada e de quem vê o quê. Sem uma regra comum, cada uma inventaria a sua.

## Decisão

Vale só no modo servidor (`DMZ_MODE=server`). Emenda de 2026-12-14 ([ADR 0016](0016-somente-modo-servidor.md), §1.1): não há modo local, o modo servidor é o único, e `DMZ_MODE` sai com a 2026-12-14-26. (Antes: o modo local não mudava.)

### 1. Chave estável da pessoa

1. A chave da pessoa é `p_` mais os 22 primeiros caracteres do base64url do sha256 de `person:<id do identity.db>`. Ela tem o formato de hoje e não muda com o e-mail.
2. Todo dado gravado por pessoa usa essa chave: dono da conversa, remetente, notificações, camadas de memória, pastas por pessoa, dono do bot (`createdBy`, `reportsTo`, `defaultBot.person`) e pessoas com acesso ao bot.
3. O e-mail é só atributo de exibição e de convite. Nenhum dado novo é chaveado por ele. As entradas de acesso por domínio (`@empresa.com`) continuam valendo como regra de domínio.

### 2. Audiência das conversas

1. Toda conversa tem uma audiência: a pessoa que a iniciou (privada) ou a sala em que acontece. Não há conversa de equipe:
   - a conversa principal de um bot nasce privada de quem o criou;
   - a conversa que um bot abre a partir de uma sala tem a audiência dessa sala, e a aberta a partir de outra conversa segue a audiência da origem; se a sala ou a conversa de origem não existir mais, ninguém a lê, exceto a pessoa que iniciou a conversa privada de um bot apagado (emenda de 2026-12-18, [registro do bot apagado](../../changes/decisions.md#registro-do-bot-apagado-para-quem-criou));
   - a rotina nascida numa conversa privada é só da pessoa dessa conversa: ninguém mais a vê ou altera, a conversa de cada execução nasce privada dessa pessoa, e o relatório só vai a conversas dela, nunca à do dono do bot;
   - a conversa que ninguém iniciou e que não vem de uma sala nem de outra conversa, nasce privada de quem é dono do bot quando ela começa; num bot ainda sem dono, ninguém a lê. Exceção (emenda de 2026-12-17): a conversa de cada execução, resultado ou mensagem de uma rotina, webhook ou gatilho de app nasce privada de quem criou a automação (ou de quem a assumiu), e o destino só é reaproveitado se for dessa pessoa; no DmzBot próprio, é da pessoa dele; sem autor, não é de ninguém. A troca de dono do bot não muda isso;
   - a pessoa fica gravada na conversa e não muda com a troca de dono;
   - com o registro dessas pessoas (`thread-starters.json`) ilegível, o servidor não sobe e diz o motivo, sem tocar no arquivo: restaurar de uma cópia ou removê-lo, aceitando que as conversas fiquem sem pessoa (item 7).
2. A conversa privada só é lida pela pessoa. **Nenhuma permissão dá acesso à conversa privada de outra pessoa**, nem o conjunto das permissões administrativas (Q8.4 da 07). A conversa de sala só é lida por quem está na sala.
3. Um turno lê a parte comum do bot e a própria audiência, e grava só na própria audiência. Uma conversa privada nunca grava na memória comum do bot.
4. A pasta de trabalho do agente e o escopo de git seguem a audiência do turno.
5. A regra é extensível: a 11 acrescenta a unidade da empresa como mais uma audiência, sem mudar as duas de hoje.
6. Fica fora: o loopback e a confiança `service`, que a 2026-12-13-05 trata.
7. Uma conversa sem pessoa gravada, seja de antes desta regra, seja porque a pessoa se perdeu (registro ilegível removido, gravação perdida antes de um reinício, cópia de dados mais antiga), é lida só por quem tem `bots.manage` e lê o bot, sem conversão de dados. O dono sem `bots.manage` não a lê, e num bot sem dono ninguém a lê. Não há instalação em funcionamento no modo servidor (Q79). (Até a emenda de 2026-12-15, ela era lida pelo dono atual do bot.)
8. As tabelas de dados de um bot (banco DuckDB, folha da aba Dados e resultados) seguem a audiência da conversa: uma camada por pessoa e uma por sala, e nenhuma comum a quem usa o bot (emenda de 2026-12-22):
   - a aba Dados, o turno, as páginas, as atualizações ao vivo, a carga e o export resolvem a camada pela conversa, e um pedido de uma pessoa só a abre depois de conferir que ela vê a conversa;
   - as conversas privadas de uma pessoa com o mesmo bot dividem a camada dela;
   - a camada de uma conversa sem pessoa segue o item 2.7;
   - o banco comum anterior não é lido nem migrado.

### 3. Acesso aos bots

1. O acesso a um bot é guardado por pessoa, com os níveis ver, conversar e editar. Um bot novo nasce visível só para quem o criou e para quem gerencia bots.
2. Só quem tem `bots.manage` libera o acesso a um bot. O dono não compartilha o próprio bot, e não há pedido de acesso. A 11 poderá dar ao Lead de uma unidade o mesmo poder sobre os bots da unidade.
3. `bots.manage` vê e edita bots e configuração, nunca conversas nem memória pessoal (Q68 da 08). A exceção é a conversa sem pessoa do item 2.7, que quem tem `bots.manage` lê junto com a leitura do bot.
4. Não há compartilhamento de conversa. A troca de informação entre pessoas passa pela conexão entre bots da 2026-12-13-14.
5. A permissão `content.share` sai do catálogo.

### 4. Dono do bot

1. Todo bot tem um dono, a pessoa que o criou, até uma troca. Cada pessoa tem o próprio DmzBot, privado.
2. Só quem tem `bots.manage` troca o dono, e o novo dono é uma pessoa ativa (emenda de 2026-12-22, [Q477](../../changes/decisions/2026-12-22-analise-das-abertas.md)). O dono atual sem essa permissão não o troca. (Antes: “Troca o dono o dono atual ou quem tem `bots.manage`”.)
3. A pessoa desativada continua dona. Os bots dela ficam visíveis só para `bots.manage`, e as perguntas deles vão para quem tem essa permissão.

### 5. O interruptor

O código passa a perguntar “os dados são separados por pessoa?”, e não “é Cloud Team?”. No servidor e no cliente, esse sinal é verdadeiro no modo servidor. `CLOUD_TEAM` deixa de ligar qualquer regra desta ADR e sai com a 2026-12-13-06.

## Alternativas

- **UUID do `identity.db` como chave, sem hash.** Seria a chave mais legível, mas mudaria pelo menos 21 validadores de `^p_[\w-]{22}$` e nomes de pasta, sem ganho de segurança.
- **Manter o e-mail como chave e reescrever os dados quando o e-mail muda.** A reescrita cruzaria contextos, poderia falhar pela metade, e o e-mail continuaria sendo identidade.
- **Admin vê tudo, por auditoria.** Contradiz a Q8.4 da 07 e a promessa de conversa privada aos clientes.
- **Compartilhar bot pelo dono, com pedido de acesso.** Recusado pelo usuário: o acesso a bots é decisão de quem os gerencia.
- **Religar `config.team` e `CLOUD_TEAM` no modo servidor.** Ligaria de uma vez cerca de 70 componentes e dezenas de rotinas do Cloud, inclusive o que é da 10, da 11 e da 06.

## Consequências

- **Benefícios:** privacidade verificável por teste, chave que sobrevive à troca de e-mail e uma regra só para a 10, a 11, a 12 e a 14.
- **Custos:** um sinal novo no servidor e no cliente, e a reescrita das condições que hoje leem `CLOUD_TEAM` e o escopo `admin` nos pontos tocados.
- **Riscos:**
  - Um ponto esquecido que ainda leia `CLOUD_TEAM` não separa os dados. Mitigação: teste de privacidade ponta a ponta e a catraca do escopo `admin`.
  - O loopback continua vendo tudo até a 2026-12-13-05.
  - Cada camada de dados aberta é uma instância DuckDB, com a própria reserva de memória (item 2.8). O teto conjunto é da 2026-12-22-06.
- **Segurança:** o admin perde a leitura de conversas. Investigar abuso passa pela Auditoria e pela Atividade, não pelo conteúdo.
- **Contextos afetados:** Servidor e conversas (audiência, memória, dono, rotas), Identidade e acesso (chave, catálogo de permissões) e Interface e desktop (o que cada pessoa vê).

## Migração e verificação

- Sem conversão: o que foi gravado no modo servidor com a chave do e-mail fica sem dono, porque não há instalação em funcionamento (Q79). O acesso por `visibility` é convertido para acesso por pessoa ao carregar.
- **Evidências, no relatório da 2026-12-13-04:**
  - o e2e com duas pessoas e um admin: ninguém lê a conversa privada de outro;
  - a troca de e-mail que mantém as conversas;
  - a desativação e a reativação;
  - a catraca do escopo `admin` sem as entradas da 04.
- Os charters de Servidor e conversas, de Identidade e acesso e de Interface e desktop são atualizados na entrega da 2026-12-13-04.
