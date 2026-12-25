# ADR 0033 — O coordenador herda o Chefe, e importar pode gravar contexto com confirmação

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-25 |
| Escopo | plataforma |
| Mudanças | 2026-12-13-11 |
| Emenda | [ADR 0014](0014-modelo-da-organizacao.md) (itens 3.4 e 3.6) |

Aceita em 2026-12-25: o usuário decidiu D3 e D4 pelas recomendações (“Todas recomendações”), relatado pelo Chefe.

## Contexto e problema

A ADR 0014 retira os departamentos. O item 3.4 dá a cada grupo um coordenador que só supervisiona e alcança, e a decisão Q856 dizia que o Chefe de departamento viraria esse coordenador, sem papel próprio. O inventário da retirada mostrou que o Chefe tem hoje ferramentas, recebe incidentes e passa o nível de aprovação ao trabalho que delega: nada disso o coordenador tem, e a retirada não pode perder funcionalidade. O item 3.6 diz que importar modelo, preset ou pacote nunca grava contexto de grupo, e sem departamento o brief de um modelo ficaria sem destino. ADR aceita não se edita.

## Decisão

1. **O coordenador de um grupo tem os poderes que o Chefe de departamento tinha**, sobre os bots do próprio grupo e dos de baixo: as ferramentas de Chefe, os incidentes e o nível delegado. Vale a autoridade do turno (ADR 0012): o coordenador não faz o que a pessoa do turno não faria, e sem pessoa vale o mandato (ADR 0021). Fora do ramo, nada muda.
2. **Importar pode gravar contexto e definir coordenador só com a confirmação de quem importa.** Para quem tem `org.manage`, um modelo com brief ou líder vira um grupo novo: a pessoa lê o brief inteiro e confirma antes de ele virar contexto, e confirma o líder antes de ele virar coordenador. Sem confirmação, nenhum dos dois é gravado.
3. Sem `org.manage`, ou pela conversa, os bots entram sem grupo, o brief fica de fora, e o resumo diz isso.

## Alternativas

- **Coordenador só com alcance** (leitura literal da Q856): perde as ferramentas e os incidentes, e uma equipe que roda sem ninguém olhando fica sem quem a administre.
- **Só o DmzBot de quem tem permissão administra:** o responsável sem `bots.manage` perderia o que o Chefe dele fazia.
- **Descartar o brief na importação:** perde o que o modelo ensina aos bots.
- **Gravar o brief sem perguntar:** um arquivo de fora passaria a instruir todos os bots do grupo.

## Consequências

- **Segurança:** as ferramentas de Chefe passam a depender da árvore de grupos; cada uma confere o ramo no servidor. O texto de um arquivo só vira contexto depois de lido por uma pessoa, como na proposta de contexto pelo agente (Q788).
- **Custo por turno:** o coordenador passa a receber as definições das ferramentas de Chefe; os bytes são medidos no PR.
- **Contratos:** nenhum dado novo; o coordenador já está no `identity.db`.
- **Verificação:** um teste por poder, a recusa fora do ramo e sem pessoa, e a importação sem confirmação não grava nada.
