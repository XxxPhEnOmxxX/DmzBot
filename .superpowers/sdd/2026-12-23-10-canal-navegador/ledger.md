# Ledger 2026-12-23-10, navegador por assunto

[Spec](../../../docs/contexts/integracoes-e-servicos/specs/2026-12-22-canal-de-entrada.md) · [Plano, F5c](../../../docs/contexts/integracoes-e-servicos/plans/2026-12-22-canal-de-entrada.md) · [registro](../../../docs/changes/registro/2026-12-23-10.md)

Branch: `dev/2026-12-23-10-canal-navegador`, sobre a `dev/2026-12-23-01-canal-audiencia`.

## Estado

Entregue na `main` pelo [PR #276](https://github.com/XxxPhEnOmxxX/DmzBot/pull/276), em 2026-12-23. [Relatório](report.md). Executora `exec-fila`, orquestrada pelo CHEFE.

## Tarefas

| Tarefa | Teste que falhou primeiro |
| --- | --- |
| Dono de aba, popup e download; fim do turno; início em branco | `server/browser/subject-tabs.test.ts` |
| Aviso de fim de turno | `server/turn-resources.test.ts` |
| Turno de assunto com navegador, também o temporário | `server/host/browser.test.ts` |
| Painel ao vivo fechado | `server/routes/browser-viewers.test.ts` |
| Servidor e Chrome reais, um caso por fim de turno | `server/browser/subject-tabs.linux.test.ts`, escrito com o código |

## Decisões de execução

- **Só o perfil `--entry-`** tem donos. O navegador comum segue o caminho de antes: um roteiro de 13 chamadas em quatro tipos de perfil deu respostas e comandos ao Chrome idênticos aos da base.
- **A pasta de downloads** desse perfil termina em `--entry`, para a partida do servidor apagar o que uma parada deixou.
- **O perfil temporário** leva o sufixo na chave, porque o nome da sessão dele é sorteado.
- **Mutação:** com um dono só para todos os turnos, 26 testes falham.

## Custo

Chrome 153, página local, medianas na VM com carga 8: 63 ms por aba nova e 22 ms para fechar, depois da resposta. O turno que não usa o navegador não abre aba nem Chrome.
