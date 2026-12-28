# Ledger — 2026-12-27-95, WhatsApp via QR Code

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-por-qr-code.md`.

| Passo | Estado |
| --- | --- |
| P0a | feito nesta branch: testes vermelhos antes; quatro proteções retiradas uma a uma, e os testes pegaram todas |
| P0b | feito nesta branch: testes vermelhos antes; cinco proteções retiradas uma a uma, e os testes pegaram todas |
| P0c | feito nesta branch: testes vermelhos antes; dez proteções retiradas uma a uma, e os testes pegaram todas |
| P1 em diante | espera U1 |

## Decisões e riscos

- Ruling (P0a, A5): o relógio de queda para só durante o pareamento pedido por uma pessoa, e recomeça do zero ao sair dele. A spec dizia “só corre depois do primeiro `on`”: um canal que caiu e que alguém tentou reconectar sem sucesso nunca avisaria. Spec ajustada. Custo se errado: um aviso a mais.
- Ruling (P0a, A2): `unpaired` apaga o que a tentativa criou e guarda só os campos digitados, no núcleo, como `signed-out`. Assim nenhuma conexão precisa lembrar disso.
- Ruling (P0a, A1): o supervisor apaga o que venceu uma vez por hora, além de a cada gravação. Sem isso, canal parado guardaria a cópia vencida até alguém escrever.
- Sem texto novo em `src/locales`: `unpaired` não gera aviso, e o texto da tela é da 87. O canal simulado também não mudou, porque já recusa por qualquer motivo.
- `accounts` e `reconfirmed` nascem vazias e sem uso; são do P0c. O P0c precisa incluí-las em remover canal e em `keepOnly`.
- Versão 4 do banco reservada para o P8 da 84 (`pauses`), combinado com a exec-84a. Quem entrar em segundo renumera.
- Medido na VM com carga perto de 40, 200 bytes por linha: 1 linha, 4,8 ms (p95 7,1); 10 linhas, 5,4 ms (p95 8,9); 800 linhas, 111 ms (p95 132). Listar 800 nomes, 60 ms.
- Risco: 800 linhas seguram o servidor por cerca de 0,1 s. Só se espera no pareamento e na reposição de chaves. O P1 confere com a biblioteca real.
- Ruling (P0b, A4): só o que o bot inicia cede a vez, e só a uma resposta. Resposta em espera de ritmo segura as de trás, para não trocar a ordem do que a pessoa lê. Custo se errado: uma resposta sai mais tarde.
- Ruling (P0b, A4): um `later` comum no meio da espera zera a contagem das 24 horas. Ele gasta tentativa, então o total segue limitado.
- Ruling (P0b, A3): `limited` dura até a conexão dizer `on` sem ele; o núcleo não o encerra pela data. O P3 e o P4 têm de avisar o fim.
- `operations.ts` e `notices.ts` não mudaram: o aviso é do administrador (`messenger-outage.ts`), e o estado já sai por `stateOf`. A exec-84a mexe nesses dois no P8.
- Falta para a 87: a tela do canal mostrar “limitado” e a data de fim.
- Ruling (P0c, A6): `gate.ts`, `who.ts` e `outbox.ts` mudaram, embora o plano dissesse que `gate.ts` não. A reconfirmação vale por canal, e só ali se sabe de qual canal se fala; `personOf` passou a receber o canal. Combinado com a exec-95. Custo se errado: junção com P3 da 97 e P5 da 96.
- Ruling (P0c): `operations.ts`, `route-permissions.ts` e `my-messengers.ts` não mudaram. O sim e o não usam as rotas do convite (`/api/me/messengers/codes/:id`), com `how: "again"`.
- Ruling (P0c, A6): o canal guarda um caderno por conta que já teve, selado. Ir a outro número e voltar devolve o ritmo antigo. Custo se errado: poucos bytes por conta.
- Ruling (P0c, L11): sair do número A, passar por B e voltar a A são duas trocas, e as pessoas reconfirmam em cada uma. “Voltar ao mesmo número não é troca” vale para parear de novo sem outro no meio. Custo se errado: uma confirmação a mais.
- Ruling (P0c): o pedido vale 24 horas, como o convite aberto. Vencido, a próxima mensagem pede de novo. Vínculo refeito à mão por administrador não confirma pela pessoa.
- Ruling (P0c): enquanto não confirma, a mensagem da pessoa não é guardada; o aviso pede para mandar de novo. “Parar” segue funcionando.
- A primeira conta que o canal diz ter não é troca: canal ligado antes desta mudança não pede nada a ninguém.
- P1/P4: a conexão chama `account` antes de `open` resolver, uma vez por abertura, sempre com o mesmo id; a bateria comum cobra.
- Falta para a 87: a tela de perfil dos mensageiros, que mostra convites e confirmações. Até ela existir, o sim só se dá pela rota.
