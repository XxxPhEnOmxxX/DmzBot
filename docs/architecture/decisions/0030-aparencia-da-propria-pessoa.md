# ADR 0030 — A aparência da própria pessoa não pede confirmação

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-25 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-13 |
| Emenda | [ADR 0022](0022-conteudo-de-fora.md), item 4 |

## Contexto e problema

A ADR 0022 segura, em conversa marcada com pessoa, toda ação que não é leitura. Um anexo da própria pessoa marca a conversa, então pedir que uma foto sua vire o fundo do chat passou a exigir confirmação.

**Decisão do usuário (2026-12-25, Q877):** a troca de aparência da própria pessoa deixa de pedir cartão, porque tem Desfazer e nada sai do servidor. O anexo continua contando como conteúdo de fora para todo o resto.

Um tema, porém, pode trazer folha de estilo própria, que alcança a janela inteira, inclusive os pedidos de confirmação seguintes, e cores próprias, que sozinhas podem deixar o texto de um pedido ilegível. A confirmação só vale se a pessoa vê o que está confirmando.

## Decisão

1. Em conversa marcada com pessoa, não pedem confirmação, sempre no tema da pessoa do turno: guardar um arquivo num tema, desfazer, e vestir um tema que **só muda o fundo**: a cor de fundo (`canvas`, da qual o app deriva texto legível) e, como folha de estilo, no máximo **uma única regra de fundo do chat**, só com propriedades de fundo. A regra vale para o tema enviado e para o tema salvo que se veste.
2. O servidor confere a folha por gramática fechada: o que não reconhece pede confirmação.
3. Cor de destaque, cores avulsas, fonte ou qualquer outra folha de estilo continuam pedindo confirmação. O que a ferramenta recusa (arquivo, formato, caminho, endereço de fora) é recusado sem pedir confirmação.
4. Nenhuma outra ação muda de classe, e outra configuração de aparência segue a regra da ADR 0022.

## Alternativas

- **Toda troca de tema sem confirmação:** mais simples e cobre mais pedidos, mas deixa conteúdo de fora mudar a aparência das confirmações. Levada ao usuário como pergunta.
- **Cores sem folha de estilo também sem confirmação:** descartada, pelo texto ilegível.

## Consequências

- Uma foto anexada vira fundo sem nenhuma confirmação.
- Pedido de tema com cores, em conversa marcada, volta a pedir confirmação.

## Migração e verificação

Sem migração. Evidências: `server/themes/tool.test.ts` e `server/themes.tool.e2e.test.ts`.
