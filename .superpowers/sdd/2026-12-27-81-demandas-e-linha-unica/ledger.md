# Ledger 2026-12-27-81, demanda com ciclo de vida

[Registro](../../../docs/changes/registro/2026-12-27-81.md) · [Spec](../../../docs/contexts/servidor-e-conversas/specs/2026-12-27-demandas-e-despertar.md) · [Plano](../../../docs/contexts/servidor-e-conversas/plans/2026-12-27-demandas-e-despertar.md) · [ADR 0036](../../../docs/architecture/decisions/0036-demanda-retomada-pelo-servidor.md) (aceita)

## Passos

| Passo | Estado | Branch |
| --- | --- | --- |
| P1 Registro e invariantes | feito | `dev/2026-12-27-81-registro` |
| P2 Regras de estado, vínculo e tempo | feito | a mesma |
| P4 Preferências da pessoa e silêncio | feito | a mesma |
| P3, P5, P7 | esperam contratos da 82 e da 85 | |
| P6, P8, P10 a P15 | liberados em 2026-12-27, com a U1 decidida; esperam os passos de que dependem | |
| P9 | ainda não liberado | |

## Decisões de execução

### P1

- `Origin` saiu de `server/runtime/types.ts` para `shared/work-origin.ts`, reexportado de onde estava: `shared/` não importa `server/`, e o tipo continua um só. `Assignment` e o esquema dele não mudaram.
- A gravação recusa, na criação e em toda mudança: demanda acompanhada sem data de verificação; parada ou fechada com data; quem deve sem a pessoa nomeada; dona sem linha; sem dono e sem grupo; texto acima do limite. A mesma função alimenta `checkDemands`.
- A demanda parada conta como aberta nos quadros e na poda, mas não tem data: ninguém a cobra mais (seção 2 da spec).
- Versão, datas e o fechamento são carimbados pelo registro a partir da hora do evento; quem chama não os informa.
- O vínculo entra no histórico de quem o faz e não muda a versão da demanda: ligar duas não disputa com quem edita uma delas.
- O histórico aceita só tipo, hora e autor por identificador; versão, estado e quem deve são copiados da demanda. Título ou texto é recusado.
- Apagar um bot leva as demandas de que ele é dono, não as que ele pediu a outro.

### P2

- **Quem já esperava não fecha porque o bot respondeu.** O turno que termina com resposta só fecha a demanda em andamento. A que espera a pessoa, uma parte ou uma autorização continua esperando, com nova verificação: fechar é de quem deve o passo.
- **Falha não muda quem deve.** A primeira guarda o motivo `failure` e marca nova verificação; a segunda seguida para. Um turno bom devolve o motivo da espera.
- **Quem responde** é a pessoa gravada na demanda e, sem ela, a pessoa que pediu. Sem nenhuma, a pergunta espera alguém de fora, e a ação recusada para a demanda, porque ninguém poderia autorizar.
- **Fechamento silencioso** fica `done`, sem evidência: o servidor viu a resposta sair. Toda outra forma de fechar sem evidência dá `unconfirmed`, também pelo servidor.
- **`isQuiet`** é a que fechou na versão 2. Todo turno que deixa uma demanda aberta grava uma versão, então só a que fechou no próprio turno chega fechada à segunda. Quem ligar a execução (P3) não pode gravar versão vazia. Demanda que o bot atualizou pela ferramenta e fechou no mesmo turno aparece no histórico do quadro.
- **`canLink`** recusa também o ciclo misto: a parte que dependeria do próprio todo.
- **`onClosed`** recebe um terceiro argumento, `isOpen`, que o plano não trazia: os vínculos sozinhos não dizem se outra parte continua aberta. Quem depende de duas acorda quando a última fecha.
- **Pendente para o P3 e o P6:** o motivo `accept` do contrato não tem uso em P1 nem em P2, e a spec não diz quando se aplica. Quem fizer esses passos decide se o usa ou o retira (Chefe, 2026-12-27).

### Chave `features.singleLine`

Criada aqui, desligada, em commit próprio, a pedido do Chefe (2026-12-27): nem a `main` nem as branches da 82 a tinham, e o P4 já precisa dela. A 82 a reaproveita.

### P4

- **Tudo só com a chave ligada.** `profile.quietHours`, `profile.preferredChannel` e o campo `followUps` de `bots.settings` nem aparecem na ferramenta com `features.singleLine` desligada. A lista é montada na partida: ligar a chave pede reinício do servidor. A rota do bot aceita `followUps` com a chave desligada, sem efeito, porque nada o lê ainda.
- **Marca IDX no P4**, que o plano não previa: uma chamada em `server/index.ts`, sem aumentar linhas, autorizada pelo Chefe (2026-12-27).
- **Três valores para o silêncio:** intervalo, `off` e `usual`, que retira a escolha e volta ao padrão de 22:00 às 07:00. Sem o terceiro, quem escolheu uma vez não voltaria ao padrão.
- **Só a própria pessoa**, na conversa privada dela. Sala, rotina e bot que executa por outro são recusados com 403, e a leitura ali não mostra o valor. A conversa que leu conteúdo de fora também é recusada. O registro de decisões do servidor guarda o nome da configuração, nunca o valor.
- **Sem tela.** A resposta da ferramenta diz que isso se muda pedindo, em vez de apontar uma tela que não existe (`byAsking` na entrada).
- **`followUps` no contrato do cliente** (`WireBot`), como `checkWork`: é configuração do bot, e a tela poderá mostrá-la. O dono do bot muda, e a mudança entra na Atividade.
- **`days`** tem no máximo um número por pergunta, de 1 a 30, e o último se repete. `max: 0` nunca pergunta.
- **`src/locales`** ganha só a recusa da rota do bot. Os nomes das configurações da ferramenta não são traduzidos hoje, e o P4 não tem tela.
