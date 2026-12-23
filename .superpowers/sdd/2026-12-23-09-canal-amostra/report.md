# Relatório 2026-12-23-09, amostra, modo de teste e só observar

## Resultado

Fatia F6 do [plano](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md), no commit `30432e97a9`. Sem rota nem tela, e o servidor não a usa ainda.

- **`sample.ts`:** a forma de um corpo, em nomes, tipos e presença, até 300 campos.
- **`simulate.ts`:** passa corpos pelo motor real, em ordem, e mostra o caminho nó a nó; confere o fluxo contra uma amostra coletada. Não recebe banco nem executor.
- **`store.ts`:** o estado “só observar” e a coleta num canal nunca ligado.

**Critério 8:** o modo de teste não tem como gravar, abrir conversa nem chamar motor, porque é uma função sem acesso a nada disso. **Critério 16:** o tipo registrado só no teste passa também por ele.

## Testes e gate

Os comandos e resultados estão no corpo do PR. O CI roda no PR.

## Conferência

Sem interface.

## Desvios

Os aceitos pelo orquestrador estão no [registro](../../../docs/changes/registro/2026-12-23-09.md).

## Pendências

- **F5:** trocar a conta de bytes pelo texto completo do aviso.
- **F7:** rotas, cartão ao passar para ligado e o fluxo mínimo da coleta.
- **Usuário, F5 e F8:** o que fazer com os assuntos marcados ao ligar de novo, como na pausa.
