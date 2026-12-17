# Um Chief por departamento para a mesma pessoa (2026-12-17-14)

Plano para aprovação. Causas lidas no código; nada testado.

## Hoje no modo local
- Bots não têm dono, e o escopo do Chief é o departamento (`shared/bot-owner.ts:25-28`): há um Chief em cada departamento.
- A sala do departamento aponta o Chief ausente e passa as salas ao Chief novo (`server/host/chief-rooms.ts:23-60`).

## O que falta no servidor
- Todo bot tem dono, e `chiefScope` devolve só `owner:<pessoa>`: um Chief por pessoa, no total. Nomear o segundo tira o primeiro (`server/store.ts:1630`), e a subida desfaz o excedente (`store.ts:398`).
- Defeito de hoje: `chief-rooms.ts:25` procura o escopo do departamento sem dono, que nenhum bot com dono tem. A sala nunca acha o Chief.

## Solução
1. **Sala primeiro.** O Chief da sala é o do departamento dela cujo dono é dono de bots membros. Com um só dono entre os membros, é o Chief dele; com mais de um, nenhum é sugerido, para não mostrar bot privado de outra pessoa.
2. `chiefScope` passa a `owner:<pessoa>|section:<departamento>`. Sem dono, fica como está.
3. Conferir os leitores do escopo: caixa da pessoa (`server/host/person-inbox.ts`), que escolhe o Chief sem departamento e, sem ele, o primeiro; `chiefFor` (`src/lib/default-bot.ts:61`); conflito ao mover bot (`server/routes/sidebar-sections.ts:221`); montagem de time (`server/team-setup-requests.ts:235`).
4. Fica como está: Chief com dono não cuida de outros departamentos (`server/peer-roster.ts:46`).

Nada muda no modo local, onde não há dono.

## Quem vê o quê
- Cada pessoa nomeia e vê os Chiefs dos próprios bots. Duas pessoas podem ter cada uma o seu no mesmo departamento, como hoje.
- A sala não revela Chief de quem não tem bot nela.
- Nenhuma permissão muda: nomear Chief segue com `/api/bots/*` (`bots.manage`; o que a 17-09 liberar ao dono vale aqui).

## Arquivos
`server/host/chief-rooms.ts`, `shared/bot-owner.ts`, `server/store.ts` (só o que usar o escopo), `server/host/person-inbox.ts`, `src/lib/default-bot.ts`. O texto de `serverError.department.oneChief` continua correto.

## Testes (arquivos novos)
- vermelho: sala de departamento com bot com dono acha o Chief;
- a mesma pessoa tem um Chief em Vendas e outro em Suporte, e os dois sobrevivem à subida;
- o segundo Chief no mesmo departamento tira o primeiro;
- com duas pessoas, nomear o Chief de uma não toca o da outra, e a sala de uma não mostra o bot privado da outra;
- mover um Chief para departamento que já tem o Chief da mesma pessoa é recusado;
- sem dono, o comportamento é o de hoje.

## Dependências
- 13-11: troca departamento por unidade (Q309). Esta mudança sai antes; a 13-11 troca `section` por unidade no mesmo ponto.
- 17-09 e 17-10 (exec-permissoes): podem tocar salas e configuração do bot; combinar antes.
- 13-12, 14-28, 16-15: nenhuma.

## Riscos
- Pessoa com um Chief geral e outro de departamento: a caixa dela precisa de regra estável (a do passo 3).
- Instalação de desenvolvimento que já perdeu coroas não as recupera; é só nomear de novo.
- `store.ts` tem catraca de tamanho: trocar linhas, sem crescer.

## Tamanho
M. O passo 1 é P e pode sair sozinho.

## Perguntas
Nenhuma: a regra é a do modo local, aplicada por dono.
