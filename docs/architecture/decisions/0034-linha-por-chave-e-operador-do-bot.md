# ADR 0034 — A memória isolada é da chave, e o bot pode ter operadores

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
