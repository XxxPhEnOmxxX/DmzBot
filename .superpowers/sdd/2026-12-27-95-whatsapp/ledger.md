# Ledger — 2026-12-27-95, WhatsApp via QR Code

Plano: `docs/contexts/integracoes-e-servicos/plans/2026-12-27-canal-do-whatsapp-por-qr-code.md`.

| Passo | Estado |
| --- | --- |
| P0a | feito nesta branch: testes vermelhos antes; quatro proteções retiradas uma a uma, e os testes pegaram todas |
| P0b | feito nesta branch: testes vermelhos antes; cinco proteções retiradas uma a uma, e os testes pegaram todas |
| P0c | espera P8 e P10 da 84 na `main` |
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
- P1, rede (feita antes da biblioteca, a pedido do Chefe): `whatsapp-qr-net.ts`, testes vermelhos antes; dez proteções retiradas uma a uma, e os testes pegaram todas.
- Achado (P1): o Baileys recebe o agente em **três** opções: `agent` (WebSocket), `fetchAgent` (arquivos e sincronização) e, desde a 7.3.0, `options.agent` (o resto). A linha própria passa o mesmo agente nas três; faltando uma, há saída sem conferência.
- Ruling (P1, rede): só a porta 443, e consulta de nome desistida em 10 s. O Node só encerra um pedido cancelado quando o agente responde. Custo se errado: rede muito lenta cai e religa.
- Dependências (P1): Baileys 7.3.1 e mais 33 pacotes novos, nenhum trocado nem removido; integridade conferida com o registro do npm. As indiretas saíram com a trava de sete dias do pnpm, só para gerar o lockfile.
