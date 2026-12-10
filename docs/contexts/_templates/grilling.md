# Guia para registro de grilling

Grave o registro em `.superpowers/sdd/<id-da-mudança>-<slug>/grilling.md` (feature ou remoção) ou em `docs/bootstrap/grilling.md` (bootstrap). Ele é a fonte das decisões até a spec ou a ADR as absorver.

## Cabeçalho

Título `Grilling — <assunto> (AAAA-MM-DD)`, o pedido do usuário citado literalmente, as mudanças relacionadas e uma frase sobre as recomendações aceitas ou recusadas.

## Fatos levantados

O que o agente descobriu sozinho (código, documentação, ambiente) e que serviu de base às perguntas. Fatos não são decisões.

## Decisões

Tabela `| Q | Decisão |`, uma linha por pergunta, na ordem das rodadas. Onde o usuário divergiu da recomendação, marque **Escolha do usuário** e registre a opção escolhida.

## Fora do escopo

O que foi explicitamente deixado de fora, para não ser reaberto sem decisão nova.

## Confirmação

Data e citação literal do usuário confirmando o entendimento. Sem confirmação, o registro não autoriza spec, ADR nem código.
