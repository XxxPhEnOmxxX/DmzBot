# ADR 0034 — A memória isolada é da chave, e o bot pode ter operadores

> **Emendada em 2026-12-28** (mudanças 2026-12-27-96 e 2026-12-27-97): o dono lê o que o bot pessoal dele conversa com gente de fora, e quem mandou escrever recebe a resposta. Ver [a emenda](#emenda-de-2026-12-28-o-dono-lê-o-que-o-bot-pessoal-conversa-com-gente-de-fora). O texto original não muda.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-27 |
| Escopo | plataforma |
| Mudanças | 2026-12-27-82 |
| Emenda | [ADR 0011](0011-dados-por-pessoa-no-modo-servidor.md) (itens 2.2, 2.3, 3.2 e 3.3) e [ADR 0020](0020-canal-de-entrada.md) (item 7) |

Aceita em 2026-12-27: o usuário aprovou a [spec](../../contexts/servidor-e-conversas/specs/2026-12-27-chave-de-isolamento-e-operador.md), o plano e as decisões D1 a D5 pelas recomendações (“Todas recomendações”), relatado pelo Chefe.

## Contexto e problema

A ADR 0011 diz que nenhuma permissão dá acesso à conversa privada de outra pessoa. A ADR 0020 dá a cada assunto de canal um público próprio, nomeado pela conversa. Duas consequências atrapalham bots que trabalham sozinhos em muitos processos: um assunto que volta em outra conversa começa do zero, e ninguém consegue olhar ou corrigir uma sessão alheia.

No [grilling](../../../.superpowers/sdd/2026-12-27-81-demandas-e-linha-unica/grilling.md) o usuário decidiu que a memória pertence à chave (R1 Q3) e que haverá uma permissão explícita de operador por bot (R2 Q3), que muda a regra absoluta.

## Decisão

1. **A linha é bot × chave.** A chave vem do processo acoplado, declarada na configuração. O público `subject:` passa a ser nomeado pela linha. Os públicos de pessoa e de sala já são chaves e não mudam.
2. **A regra do turno continua.** Um turno lê o comum e o próprio público, e escreve só no próprio. O servidor impõe isso, não o prompt.
3. **Operador é a única exceção de leitura entre chaves.** É concessão por bot, separada dos níveis de acesso, a uma pessoa ou a um bot conectado. Alcança as linhas daquele bot, inclusive as de pessoas (D1 da spec).
4. **Quem concede** é quem tem `bots.manage` ou responde pelo grupo do bot (ADR 0014, item 2.5), sempre pela web. `bots.manage` sozinho continua sem ler conversa.
5. **O bot pessoal nunca tem operador.** A conversa de uma pessoa com o próprio bot segue privada de forma absoluta.
6. **Toda leitura e toda ação através de chaves ficam registradas** antes de acontecer. A permissão é conferida a cada uso.
7. **O lido não se espalha.** Entra só na conversa privada do operador ou na da ligação do bot conectado, e não vira memória nem skill.
8. **De uma chave só sobe procedimento**, extraído do que o bot fez e sem os dados dela, qualquer que seja a origem. O que alguém de fora disse nunca vira instrução, memória nem skill (I2 do [grilling dos canais](../../../.superpowers/sdd/2026-12-27-84-canais/grilling.md)).

## Alternativas

- **Manter a regra absoluta e dar só o quadro sem conteúdo:** ninguém corrige uma sessão travada, e o bot sem pessoa na conversa fica sem socorro.
- **Dar a leitura a `bots.manage`:** toda administração passaria a ler conversas, sem escolha por bot nem intenção registrada.
- **Um quarto nível, acima de editar:** os níveis se contêm, então operar exigiria editar o bot, e quem edita não precisa ler conversas.
- **Memória comum com filtro por instrução:** o isolamento dependeria de o modelo obedecer.
- **Manter o público pela conversa e copiar as notas ao reabrir:** cópias divergem quando há duas sessões da mesma chave.

## Consequências

- **Privacidade:** a conversa de uma pessoa com um bot da organização deixa de ser legível só por ela. A lista de operadores fica visível a quem usa o bot.
- **Segurança:** erro no cálculo da linha mistura chaves; por isso há uma função só, que nega na dúvida. A frente do operador lê texto de terceiros e recebe a marca de conteúdo de fora (ADR 0022).
- **Bot conectado:** quem lê a conversa do bot operador vê o que ele trouxe. Quem concede escolhe isso.
- **Assuntos:** quem tem o nível conversar ou editar segue lendo itens de processo; contato e grupo externos, só o operador (D4 da spec).
- **Charters:** descrevem o estado atual e não mudam agora. Quem os atualiza é o passo que muda o que eles descrevem.

## Migração e verificação

Só acréscimo: arquivo de linhas e tabela de operadores. Conversas existentes não são migradas; a de canal sem linha gravada continua nomeada por ela mesma. Provas: duas chaves do mesmo bot nunca se leem; a mesma chave em duas sessões se lembra; cada concessão, retirada, leitura e ação tem registro; administrador sem concessão recebe 404; o bot pessoal recusa operador.

## Emenda de 2026-12-28: o dono lê o que o bot pessoal conversa com gente de fora

**Motivo.** O item 3 faz do operador a única exceção de leitura entre chaves, e o item 5 diz que o bot pessoal nunca tem operador. Com os canais, o bot pessoal passa a ter linhas de grupo e de contato externo, e ninguém poderia conferir o que ele disse e guardou nelas. E quem manda o bot escrever a alguém não poderia ler a resposta.

**Decisão do usuário.** Em 2026-12-28, “Todas recomendações”, relatado pelo Chefe: U4 da [spec dos grupos](../../contexts/integracoes-e-servicos/specs/2026-12-27-canais-em-grupo.md) e U1 da [spec do bot que escreve primeiro](../../contexts/integracoes-e-servicos/specs/2026-12-27-bot-que-escreve-primeiro.md). Ver o [registro](../../changes/decisions/2026-12-28-respostas-dos-canais.md).

1. **O dono lê** as linhas de grupo e de contato externo do bot pessoal dele, só na web. Só lê: não assume a linha nem escreve por ela.
2. **Não é operador.** O item 5 continua: o bot pessoal não tem operador, ninguém concede esta leitura e ela não passa a outra pessoa nem a outro bot.
3. **Não alcança** a conversa de outro usuário do DmzBot, que segue privada. Vale só para gente de fora e para grupo.
4. **Quem mandou escrever recebe a resposta** àquele assunto, e só a ele, enquanto está aberto. O bot a traz para a conversa de quem pediu, em até 1.200 bytes, cercada como dado e com a marca de conteúdo de fora (ADR 0022). A linha do contato continua fechada para quem pediu.
5. **Os itens 6 a 8 valem aqui:** registro antes de cada leitura, permissão conferida a cada uso, e o que foi lido não vira memória, skill nem instrução.

Vale a partir da entrega que implementa cada parte: P7 da 96 e P8 da 97.
