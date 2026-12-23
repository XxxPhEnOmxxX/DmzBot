# Relatório 2026-12-23-03, recepção por webhook do canal

## Resultado

Fatia F4 do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md), no commit `814550adaa`. O servidor não a usa ainda: nenhum endereço de canal abre antes da F5.

- **`ingress.ts`:** autentica, responde à verificação do endereço e entrega o evento.
- **`intake.ts`:** decide e grava numa transação.
- **`connector.ts`:** o contrato que a sondagem também vai cumprir.

## Medida

Receptor do produto em loopback, na VM com outras tarefas rodando, com 10.000 assuntos no banco. Critério da spec: p95 de até 100 ms.

| Requisições | p50 | p95 | Máximo |
| --- | --- | --- | --- |
| 2.000 eventos, um por vez | 3,5 ms | 5,3 ms | 25 ms |
| 2.000 eventos, dez ao mesmo tempo | 38 ms | 62 ms | 135 ms |
| 1.000 com segredo errado | 1,9 ms | 2,8 ms | 24 ms |

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

Sem interface.

## Riscos

- **Já existia no receptor de webhooks, e vale para o canal:** não há limite de requisições simultâneas nem por minuto, e o tempo para enviar o corpo é o padrão do Node, de cinco minutos. O prazo de `server/body-deadline.ts` não está nesse receptor. O tamanho do corpo é limitado a 256 KB nos dois.
- **Tempo do 401:** os passos são os mesmos com e sem canal, mas o custo da conferência varia com o tipo de autenticação escolhido no fluxo, e o tempo não foi comparado. O id do canal tem 96 bits aleatórios.

## Pendências

- **F5:** ligar o endereço em `server/index.ts` e usar `stored` para a espera e os cancelamentos.
- **F6:** o evento com segredo certo num canal nunca ligado, hoje 409, vira amostra.
- **F8:** mostrar as recusas.
