# Histórico, desfazer e arrumar da memória da pessoa e da sala (2026-12-17-13)

Plano para aprovação. Causas lidas no código; nada testado.

## Hoje no modo local
- A memória do bot é uma só, com o que aprendeu da pessoa e das salas.
- Nas configurações do bot, a pessoa vê o histórico, desfaz uma mudança e manda arrumar (`src/components/bot-settings/MemorySection.tsx:233,284`; `server/routes/bot-memory.ts:204-245`).

## O que falta no servidor
- A memória se divide em camadas: a do bot, a de cada pessoa e a de cada sala (`server/audience.ts:70`).
- `journal`, `revert`, `tidy` e `upkeep` atendem só o bot base; a camada própria tem ler e gravar (`bot-memory.ts:177`); a de sala não tem rota.
- Defeito que já existe nos dois modos: o diário guarda o texto anterior (`server/memory-journal.ts:341-350`) e desfazer o repõe (`:395`). Depois de "esquece X", desfazer traz X de volta.

## Solução
1. Esquecer limpa o diário da camada e o do bot: linha cujo `before` ou diff cita o trecho perde o texto e deixa de ser desfazível. Vale também para a linha gravada no fim do turno.
2. `/api/bots/:id/memory/mine/{journal,journal/:e/revert,tidy,upkeep}`, sempre sobre a camada de quem pede (`ownLayer`).
3. As mesmas quatro para a sala, sob `/api/groups/:id/memory/:botId`, com o bot membro da sala.
4. No painel do bot, onde a pessoa já lê a própria memória (`src/components/bot-panel/use-memory-doc.ts:30`): histórico, desfazer e arrumar, com os componentes do `MemorySection`. Na sala, a mesma lista no painel dela.

A lista única de "esquecidos" do servidor (`server/profile-learned.ts:33,110`) faz o esquecer de uma pessoa bloquear fatos de outras. Vira mudança própria, na exec-memoria; aqui não se usa essa lista.

## Quem vê o quê
- Camada da pessoa: só ela lê, desfaz e arruma. Outra pessoa e administrador recebem 404.
- Camada da sala: quem lê a sala vê o histórico; desfazer e arrumar pedem `bots.manage` (ver pergunta). Quem não lê a sala recebe 404.
- A memória do bot base continua como hoje.

## Arquivos
- `server/memory-journal.ts`, `server/memory-forget.ts` (limpeza do diário; combinar com a exec-memoria).
- `server/routes/bot-memory.ts`, ligação em `server/index.ts`.
- `server/identity/route-permissions.ts` e `server/request-auth.ts` (rotas novas; combinar com a exec-permissoes).
- `src/lib/memory.ts`, `MemorySection.tsx`, `use-memory-doc.ts`, `src/locales/en.json` e `pt-br.json`.

## Testes (arquivos novos, duas pessoas)
- vermelho: depois de esquecer, desfazer qualquer linha não traz o texto, na camada e no bot;
- a segunda pessoa não lê, não desfaz e não arruma a camada da primeira;
- quem está fora da sala recebe 404; membro sem `bots.manage` lê e é recusado ao desfazer;
- arrumar uma camada não toca as outras.

## Dependências
- 16-15 (captura e arrumação automática por camada): vem antes, porque mexe nos mesmos arquivos.
- 13-11: nenhuma. 13-12: nenhuma. 14-28: a sua ligação das rotas toca `route-permissions.ts`.

## Riscos
- O casamento do trecho esquecido é por palavras: variação escrita de outro jeito pode ficar no diário. O mesmo limite vale hoje para as notas.
- Limpar o diário é irreversível, de propósito.
- `tidy` chama modelo: o gasto segue o teto do bot, como na memória base.

## Tamanho
M a G. A correção do desfazer (passo 1) é P e pode sair sozinha, primeiro.

## Perguntas
1. Na sala, quem pode desfazer e arrumar a memória dela? Recomendo só quem tem `bots.manage`, com histórico visível aos membros. Assim um membro não apaga o que o bot aprendeu com os outros; quem quiser corrigir pede a um administrador ou diz ao bot para esquecer.
