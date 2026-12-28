# Guia para charter de contexto

Use este guia ao instanciar um contexto. O documento final se chama `context.md`, descreve apenas o estado atual e remove instruções ou seções que não se aplicam.

## Metadados

Registre nome, slug, estado idêntico ao da tabela do roadmap, data da última revisão e links para o roadmap e o índice de contextos.

## Propósito e fronteira

Explique o resultado de negócio, as responsabilidades possuídas e o que fica explicitamente fora. A fronteira deve permitir decidir onde uma regra pertence.

## Linguagem e invariantes

Defina os termos da linguagem do domínio, agregados relevantes, políticas e condições que nunca podem ser violadas. Não copie tipos de transporte nem tabelas.

## Dados e segurança

Liste os dados possuídos, classificação, retenção e regras de acesso. Registre os dados que o contexto consome sem possuir.

## Contratos e relações

Indexe interfaces públicas, eventos publicados e consumidos, dependências e consumidores. Declare explicitamente quando ainda não existir contrato aceito.

## Operação e implementação

Descreva observabilidade, riscos operacionais, estrutura atual no código e dívida conhecida. Não prometa estrutura que ainda não existe.

## Trabalho vigente e índices

Ligue ADRs vigentes, specs, planos e relatórios de entrega; as mudanças em andamento ficam no registro de mudanças, não aqui. Registre ausência de artefato como estado factual, nunca como marcador incompleto.

## Mapa de implementação

Por regra estável, indique onde começar a leitura. Use caminhos relativos e nomes de símbolos que possam ser procurados. Mantenha o mapa na mesma mudança que mover um ponto de entrada, contrato ou teste. Exemplo de referência de origem — ID da mudança e R1 na spec aprovada.

| Regra | Entrada e símbolo | Implementação | Dados e consumidores | Teste de regressão | ADR ou origem |
| --- | --- | --- | --- | --- | --- |

Vincule diagnósticos recorrentes conforme [o guia](diagnostico.md). Registre cada dívida com impacto, condição para priorizar, responsável e ID no registro quando aberta. Revise ao tocar a regra. Ao resolver, atualize o estado atual e preserve a evidência na entrega.
