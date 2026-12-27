# ADR 0020 — Canal de entrada: eventos de qualquer sistema como fluxo de dados

> **Emendada pela [ADR 0034](0034-linha-por-chave-e-operador-do-bot.md)** (2026-12-27, mudança 2026-12-27-82): no item 7, a audiência do assunto passa a ser nomeada pela chave, não pela conversa, e o operador do bot também a lê; contato e grupo externos, só o operador. Vale a partir da entrega que a implementa. O texto original não muda.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-22 |
| Escopo | plataforma (Integrações e serviços auxiliares, Servidor e conversas, Provedores e ferramentas, Interface e desktop) |
| Mudança | 2026-12-22-15; itens 11 e 13 emendados pela [2026-12-24-15](../../changes/registro/2026-12-24-15.md) |
| Emenda | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md), itens 2.1 e 2.5 |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (autoridade do turno e autor), sem alterá-la |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-22-15-canal-de-entrada/grilling.md), Q501 a Q547 · [spec](../../contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) |

## Contexto e problema

O DmzBot precisa reagir a sistemas que ele não conhece. Fatos do código em `482e8e4227`:

- um webhook leva a um bot só e não sabe continuar a conversa de um assunto;
- o primeiro caso real é resolvido por um serviço à parte, a ponte, que conhece os campos de um único sistema;
- a verificação periódica sem modelo existe só na rotina com script, com um envio por rodada;
- o corpo do evento fica em `webhooks.json` e em `routines.json`, com o dado pessoal que trouxer.

Pôr as regras de cada sistema no código do servidor prenderia o produto ao primeiro deles.

## Decisão

1. **Canal de entrada.** Um recurso novo recebe eventos de um sistema externo e decide se, quando e qual bot acorda. O que fazer é do bot, com as ferramentas dele. O canal nunca age no sistema externo.
2. **Fluxo só com dados.** O canal é um documento único e versionado, com sete tipos de nó: fonte, separar, assunto, decidir, estado, esperar e acordar. Não há código, laço, expressão livre nem segredo nele. A fonte dá nome a cada dado, com um caminho por tipo de evento, e os outros nós usam só o nome. A tela, a ferramenta do bot e a importação editam o mesmo documento pela mesma validação.
3. **Vocabulário neutro.** O núcleo e a interface falam de fonte, evento, assunto, destino, regra e estado. O nome dos campos de um sistema só aparece no fluxo dele.
4. **Uma fonte, dois modos.** Webhook e sondagem produzem o mesmo evento. A sondagem compara sem modelo e só gera evento quando algo mudou.
5. **Fronteira.** Integrações e serviços auxiliares possui o fluxo, a recepção, a sondagem, a decisão, o estado do assunto e o registro, em `server/event-channels/`. Servidor e conversas possui a conversa do assunto, a fila e a execução. Provedores e ferramentas possui a chamada de ferramenta que a sondagem usa. O contrato entre os dois primeiros é um lote com canal, assunto, bot de destino e referência aos campos; quem executa não lê o fluxo.
6. **Dono e autor.** O canal é da organização ou de uma unidade e tem um autor responsável, com a autoridade da ADR 0012: os turnos agem por ele, e o canal pausa se ele perde a permissão.
7. **Quem lê: emenda aos itens 2.1 e 2.5 da ADR 0011.** A conversa de um assunto não tem pessoa dona. Sua audiência é nova, a de **quem usa o bot**: lê quem lê o bot e tem nele o nível “conversar” ou “editar”. `bots.manage` sozinho não a abre. Só o canal cria conversa com essa audiência; a conversa privada de uma pessoa e a de sala não mudam. Turnos de outras audiências não a leem, e ela não grava na parte comum do bot.
8. **O conteúdo do evento não manda.** Um valor do evento só escolhe entre os destinos que o fluxo lista. Ele nunca nomeia bot, conversa, ferramenta ou modelo. Um bot só muda um canal numa conversa com uma pessoa, nunca num turno aberto por evento externo (Q527).
9. **Destino em grupo.** Um destino pode ser um bot, uma lista de bots ou um departamento. No grupo, cada assunto novo vai a um só bot e fica com ele até encerrar. O canal escolhe o bot antes de criar a execução.
10. **Autonomia com cinco aprovações.** Um bot configura o canal por completo. O servidor, e não o modelo, compara as revisões e pede a aprovação de uma pessoa nos cinco casos da Q514, também em acesso total.
11. **Dado pessoal só na conversa.** Enquanto o evento espera, só os campos escolhidos ficam guardados, cifrados, e são apagados quando o turno começa. O registro do canal não tem valores. *Emenda de 2026-12-24 (Q670):* enquanto o assunto está aberto, o canal guarda também, cifrado, o último valor de cada campo que não é pessoal nem texto livre, para um evento de dentro ter o que as regras leem. Some quando o assunto encerra.
12. **Emenda à decisão Q269 da 2026-12-13-12.** O recurso “gatilho por webhook” do catálogo é o canal, com vários destinos. A concessão será ao canal, pela chave `tipo:id`; o canal não cria tabela de permissão própria.
13. **Crescimento por registros (Q547).** Nó, operador, modo de fonte e opção são entradas de registros do servidor. Cada entrada declara esquema, execução, classificação nos cinco casos, texto de guia, formulário e exemplos; motor, validador, tela e ferramenta percorrem os registros. Testes recusam entrada incompleta. Tipo novo entra por mudança própria no DmzBot: não há plugin de terceiros nem nó de código. *Emenda de 2026-12-24 (Q650):* as origens de **evento de dentro** (devolvido pelo bot, turno que falhou, pergunta sem resposta) são mais um registro. Todas entram por uma porta só, sobre um assunto que já existe; o servidor tira canal e assunto do turno em andamento, e o item 8 continua valendo: o bot manda um valor, e a regra escolhe o destino.
14. **Formato compatível.** `format` só sobe quando um documento antigo deixaria de valer. Acrescentar tipo ou opção não sobe, o significado de um nome publicado não muda, e o arquivo exportado diz a versão mínima do DmzBot.

## Alternativas

- **Estender `server/webhooks.ts`:** está no teto de tamanho, pressupõe um bot por endereço e regrava um JSON inteiro a cada evento.
- **Manter um serviço por sistema, como a ponte:** cada sistema novo pede código, instalação e operação próprios, e o serviço não sabe quando o turno terminou.
- **Fluxo com ações, código e laços, no estilo do n8n:** exigiria isolamento, credencial por nó e recuperação de passos. Repetiria o que o bot e o Skill Burger já fazem.
- **Descritor em campos, com o quadro só como desenho:** criaria duas formas da mesma verdade.
- **Plugins carregados em execução:** abririam a terceiros código com acesso a eventos e credenciais, contra a Q509.
- **Um `switch` por tipo em cada camada:** é menor no começo, mas cada tipo novo mexeria em cinco lugares, e esquecer a classificação de segurança não falharia em teste.
- **Aprovação decidida pelo modelo:** recusada pelo usuário na Q514.
- **Uma sala por canal, com leitores próprios:** não pede audiência nova, mas cria uma segunda lista de acesso para manter ao lado da do bot.
- **Tratar a conversa como comum do bot (`team`):** daria a leitura, mas o turno gravaria na memória comum, e todo turno do bot leria os eventos.
- **Confiar ao modelo a comparação da sondagem:** gastaria um turno por rodada sem mudança.

## Consequências

- **Benefícios:** um sistema novo entra por configuração; o aviso na conversa do assunto manda cerca de 3,2 KB novos, contra 36 KB em conversa nova; rajadas viram um turno; sondagem sem mudança não gasta modelo.
- **Custos:** os registros e os textos em dois idiomas aumentam a primeira fatia, que se divide em duas; um formato para manter compatível, um banco novo e uma ferramenta a mais no catálogo dos agentes.
- **Riscos:**
  - um endereço passa a alcançar vários bots; os itens 8 e 10 e os tetos o limitam;
  - a sondagem pode chamar qualquer ferramenta que o bot alcança, inclusive de escrita (Q519); o limite é a autoridade da ADR 0012;
  - chamar os MCPs do bot fora de um turno ainda não está provado;
  - todos que usam o bot leem o conteúdo dos eventos que ele recebe; num bot aberto a todos, a empresa inteira;
  - o firewall pode barrar texto legítimo antes do receptor.
- **Dados:** banco novo, `event-channels.db`, e chave própria, sem migração de banco existente.
- **Contextos afetados:** os quatro do escopo.

## Migração e verificação

- Nada migra. O webhook por bot continua (Q530). A ponte roda até a paridade na fila de teste.
- Evidência: as medidas e os critérios da [spec](../../contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md#medidas-e-aceite).
- Aceita pelo usuário em 2026-12-22, antes do código. Os charters não mudam agora, porque descrevem o estado atual. Quem os atualiza é a fatia que muda o que eles descrevem: a F5a, a audiência; a F5, que liga o canal, os contextos afetados e a linha de unidades de Integrações com `server/event-channels/`.
