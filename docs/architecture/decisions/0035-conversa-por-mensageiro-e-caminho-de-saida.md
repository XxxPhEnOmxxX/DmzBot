# ADR 0035 — Conversa por mensageiro e caminho de saída

> **Nota de 2026-12-31** (mudança 2026-12-27-99): o canal de conversa passou a acordar bot, pelos gatilhos. A decisão 1 continua: o gatilho não usa o fluxo, o banco nem as regras do canal de evento; o que espera fica selado no arquivo do mensageiro. A decisão 8 vale para ele: criar, mudar, ligar, assumir e remover só pela web. O que o trabalho diz a um grupo sai pela saída única (decisão 3). Ver a [spec](../../contexts/integracoes-e-servicos/specs/2026-12-27-gatilhos-e-canais-de-evento.md).

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-27 |
| Escopo | plataforma |
| Mudanças | 2026-12-27-84 |
| Emenda | [ADR 0014](0014-modelo-da-organizacao.md) (item 4.1), só para a configuração de canal |
| Complementa | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md), [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md), [ADR 0021](0021-mandato-das-automacoes.md), [ADR 0022](0022-conteudo-de-fora.md) e [ADR 0034](0034-linha-por-chave-e-operador-do-bot.md) |
| Origem | [grilling dos canais](../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md) · [spec](../../contexts/integracoes-e-servicos/specs/2026-12-27-nucleo-do-modulo-de-canais.md) |

Aceita em 2026-12-27 pelo Chefe, por [delegação do usuário](../../changes/decisions/2026-12-27-delegacao-de-specs-e-planos.md).

A [ADR 0020](0020-canal-de-entrada.md) não muda: o canal de evento continua só recebendo.

## Contexto e problema

O usuário quer conversar com bots pelo WhatsApp e pelo Telegram, com vários números e vários bots. Hoje:

- fora do sino, do aviso do navegador e do e-mail não há saída à pessoa; o canal de evento “nunca age no sistema externo” (ADR 0020, item 1);
- a pessoa só é reconhecida por sessão da web; não há identificador de mensageiro;
- quem escreve de fora não é pessoa da instalação, e nenhuma ADR diz com que autoridade o bot o atende;
- a ADR 0014, item 4.1, diz que tudo o que a tela configura o agente também configura. O usuário decidiu o contrário para canais (N3): “configurações do canal sempre tem que ser feita por quem tem permissão e pela interface web no DMZ Studio.”

## Decisão

1. **Canal de conversa é outro recurso.** Recebe e envia, dentro do servidor, sem processo à parte (Q15). Não usa o fluxo, o banco nem as regras do canal de evento.
2. **Conexão por declaração.** Cada serviço entra por uma conexão que declara o que consegue. O núcleo decide pela declaração, nunca pelo nome do serviço (Q15, Q29).
3. **Uma saída só.** Tudo o que deixa o servidor por um mensageiro passa por uma fila que confere, na hora de enviar, a ligação, a permissão da finalidade, o bloqueio e o bot dono da conversa. Nenhuma ferramenta, rota ou conexão envia por fora dela.
4. **A pessoa é reconhecida pelo vínculo.** Ele prende o identificador oculto do serviço a uma pessoa ativa, com e-mail provado (Q9, Q31). Um identificador pertence a uma pessoa só. Telefone e nome nunca identificam.
5. **Autoridade da pessoa no mensageiro.** Turno de pessoa vinculada é pedido dela, com a autoridade da ADR 0012, menos as permissões administrativas, que na web exigem código por e-mail no login. `bots.trust` fica, porque define o nível de aprovação do bot e não administra o servidor.
6. **Contato externo não é pessoa** (Q21). O turno que o atende não tem pessoa: vale o mandato da ligação (ADR 0021), em nome de quem a ligou, e o que o contato diz é dado (ADR 0022). A ligação nasce recusando desconhecidos. O que ele diz só fica na própria linha (L2, I2).
7. **Um bot dono por conversa direta.** Passar para outro é transferência explícita, com resumo e sem notas (I6).
8. **Configuração de canal só pela web, por quem tem permissão** (N3). É a única exceção ao item 4.1 da ADR 0014. Cadastrar, conectar, ligar a bot, conceder permissão, vincular número e escolher grupo e modo são recusados por qualquer caminho de bot, com ou sem pessoa e com qualquer mandato. Preferências do bot pessoal continuam na conversa (N1, N2), e pedir para não receber mais mensagens não é configuração.
9. **Dados.** O que dá acesso (canais, ligações, vínculos) mora no `identity.db`, com auditoria na mesma transação. A operação e os segredos moram em arquivo próprio, com conteúdo, identificadores e credenciais selados. A credencial de um canal nunca é concedida a bot.

## Alternativas

- **Dar saída ao canal de evento:** juntaria um fluxo que só decide com uma conversa que envia, e quebraria a garantia da ADR 0020.
- **Serviço à parte, como o WAHA ou um gateway:** recusado pelo usuário (Q7, Q15). Traria outro processo, outro painel e outra guarda de credencial.
- **Uma implementação por serviço, sem interface comum:** permissão, bloqueio e dono seriam escritos três vezes e divergiriam.
- **Reconhecer pelo telefone:** o serviço pode não informá-lo, ele muda de dono, e o identificador oculto é a chave que os serviços recomendam.
- **Dar ao contato uma conta de convidado:** abriria acesso sem e-mail, contra a Q9 e a Q21.
- **Autoridade completa no mensageiro:** quem pegasse um celular desbloqueado administraria o servidor sem segundo fator.
- **Configurar canal também pela conversa:** o agente chegou a propor, e o usuário corrigiu (N3).

## Consequências

- **Benefícios:** um serviço novo entra sem mudar o núcleo; uma regra de permissão vale para todos; o que saiu, por onde e se chegou fica visível na web.
- **Privacidade:** o que passa por um mensageiro passa pela empresa dele. A pessoa é avisada antes de vincular.
- **Segurança:** o servidor passa a receber texto e arquivo de qualquer desconhecido nas ligações que os aceitam. Mandato fechado, texto cercado, fila com junção e conversão de mídia limitada respondem a isso.
- **Experiência:** quem administra pelo celular é levado à web nas ações administrativas.
- **Operação:** mais um arquivo e mais uma chave para a cópia de segurança. Sem a chave, reconectam-se canais e refazem-se vínculos.
- **Contextos afetados:** Integrações e serviços auxiliares, dono do módulo; Identidade e acesso; Servidor e conversas; Provedores e ferramentas.

## Migração e verificação

Só acréscimo, sem dado a converter. Provas: a mesma bateria de contrato para toda conexão; nenhum envio sem passar pela saída; operação de canal chamada por bot é recusada; dois contatos, dois bots e dois canais nunca se misturam; pessoa desativada deixa de ser reconhecida na mensagem seguinte. A nota de emenda do item 4.1 entrou na ADR 0014 com esta aceitação e vale a partir da entrega; os charters mudam com o passo que muda o que descrevem.
