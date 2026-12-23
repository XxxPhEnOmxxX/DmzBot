# Relatório 2026-12-23-18, núcleo da ferramenta do canal

## Resultado

Primeira parte da F7 do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md). Nada a usa ainda.

- **`edits.ts`:** alterações por nó, ligação, vaga e canal. Uma errada, e nada é gravado; a resposta traz todos os problemas.
- **`requests.ts`:** criar, mudar, ligar, pausar, apagar e responder. `needsCard` é o único lugar que decide se pede cartão. Um turno aberto por evento externo não muda nada.
- **`request-rows.ts`:** os pedidos à espera, por 7 dias.
- **`guide.ts`:** montado do catálogo de tipos.
- **`card.ts`:** as frases do cartão, em chaves de tradução, para a tela dizer o mesmo.
- **`store.ts`, `db.ts` e `channels.ts`:** a tabela de pedidos e a marca de que o canal pausado estava ligado.

## Medida

- **Definição da ferramenta:** 693 bytes na proposta, contra 990 na primeira versão. Ela entra no catálogo na segunda parte.
- **Antigravity, só medida:** com 55.000 bytes, nenhuma ferramenta sai da lista em três perfis. No comum com skills, o texto de cada parâmetro passa de até 139 para até 108 caracteres. Foi medido só o servidor de agentes, com o orçamento inteiro; com outros servidores na sessão, a parte dele é menor.
- **`guide` sem argumento:** 3.409 bytes, só quando pedido.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

Sem interface.

## Desvios

Os aceitos pelo orquestrador estão no [registro](../../../docs/changes/registro/2026-12-23-18.md).

## Pendências

- **Segunda parte:** ferramenta no catálogo, rota interna, rotas de amostra e teste, quem pode responder, e o cartão na tela.
- **F5:** o autor passa a ser quem ligou o canal; cancelar as execuções que cada mudança devolve.
- **Decisão do usuário:** editar sem cartão enquanto só coleta amostra.
