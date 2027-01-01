# ADR 0040 — O limite do bot fica sempre gravado, e o que faltar vale como fechado

| Campo | Valor |
| --- | --- |
| Estado | rejected |
| Data | 2026-12-29 |
| Escopo | plataforma |
| Mudanças | 2026-12-29-10 |
| Emenda | [ADR 0037](0037-bot-so-tem-o-que-alguem-conectou.md): o contexto e a frase do item 2 que dizem que limite ausente é liberado |

Proposta com a [spec](../../contexts/servidor-e-conversas/specs/2026-12-29-limites-sempre-gravados.md), aprovada pelo Chefe em 2026-12-29 por delegação do usuário. Nasce do [grilling](../../../.superpowers/sdd/2026-12-29-10-limites-gravados/grilling.md), respondido pelo usuário em 2026-12-29 (L1 a L11). **Citação** (relatada pelo Chefe): “Todas recomendações”. Rejeitada em 2027-01-01, quando o usuário descartou a mudança ([decisão](../../changes/registro/2026-12-29-10.md#decisões)): a ADR 0037 continua sem emenda.

## Contexto e problema

Num bot, limite que não está gravado quer dizer liberado, e nível de aprovação que não está gravado quer dizer acesso total. Um caminho do código que esqueça um campo abre o bot sem que ninguém saiba. Foi a raiz de quase tudo o que a mudança 2026-12-28-04 corrigiu. “Alguém deixou aberto” e “ninguém disse” são o mesmo dado.

A ADR 0037 já inverteu isso para capacidades, navegador e computador, pelo lado da conexão, e manteve o limite ausente como liberado.

## Decisão

1. **Todo limite cuja ausência abriria algo fica gravado em todo bot,** aberto ou fechado.
2. **Se faltar, vale o mais fechado,** e a Atividade diz o bot e o limite. A falta é conferida na carga e em toda gravação.
3. **“Todos” é um valor escrito,** que inclui o que for liberado depois. Nunca é a lista do dia. O mesmo vale para “automático” e “segue o nível do bot”.
4. **Limite novo diz com que valor entra nos bots que já existem,** e não compila sem isso.
5. **Um arquivo não abre por omissão.** Limite que falta em backup, modelo ou pacote volta fechado, e quem importa vê. Acesso total vindo de arquivo volta como perguntar.
6. **Ficam de fora** os campos que dão algo, cuja falta já fecha, o nível próprio de uma conversa, que herda, e o piso de quem administra, em que ausente é “sem piso”.
7. **O padrão de quem nasce não muda:** bot novo segue com acesso total, agora escrito.

Da ADR 0037, continua tudo o mais: conexão e limite são conceitos separados, o alcance é a interseção dos dois, e o limite sempre vence.

## Alternativas

- **Só o nível de aprovação:** protege o limite de maior efeito e deixa os outros abrindo pelo esquecimento.
- **Manter como está:** protege só os caminhos já conhecidos. O valor danificado fecha, o esquecido não.
- **Gravar a lista do dia no lugar de “todos”:** o servidor MCP ou app liberado depois deixaria de chegar ao bot, sem ninguém ter decidido isso.
- **Número de versão nos dados:** diz que o bot é antigo, não qual campo foi esquecido.

## Consequências

- **Benefícios:** o esquecimento fecha e aparece; dá para saber se alguém escolheu deixar aberto.
- **Custos:** cada bot guarda mais campos; todo leitor passa por um lugar só; todo teste que monta um bot diz os limites dele.
- **Mudança para quem usa:** nenhuma no uso normal. Modelos e backups feitos antes chegam mais fechados.
- **Riscos:** bot que trabalha sozinho e perde um limite passa a parar e pedir aprovação. Voltar o código à versão anterior fecha bots, porque ela não conhece os valores escritos.
- **Contextos afetados:** Servidor e conversas, Provedores e ferramentas, Interface e desktop, Identidade e acesso.

## Migração e verificação

- Sem número de versão nem passo próprio. Na primeira carga, cada bot recebe escrito o valor que a falta tinha.
- Evidências: dados da versão anterior carregam com o mesmo alcance; cada limite esquecido, em cada caminho de gravação, fecha e avisa; uma catraca reprova leitura nova pela ausência.
