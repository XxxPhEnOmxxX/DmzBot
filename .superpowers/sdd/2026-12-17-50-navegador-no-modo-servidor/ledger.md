# Ledger — navegador no modo servidor (2026-12-17-50)

Correção aprovada pelo usuário em 17/12, com o desenho de a a g, inclusive a identidade de quem tem o controle no visor.

## Causa

O portão de saída do motor `chrome` abria pela chave do perfil (`bot:`, `shared:`, `temp:`) e o dono do turno é
guardado pela sessão (`browser:<sessão>`). No modo servidor o motor é sempre `chrome`, então toda conexão era recusada
como sem identidade, desde 3968a03ec1; 2649763d4e ligou o `who` por sessão e só destravou o `agent-browser`.

## Decisões

- O portão abre, libera e anota pela sessão. `ChromeEngine.sessionOf` traduz a chave e recusa se não houver exatamente
  uma sessão. O 1:1 tem teste.
- Ordem da identidade: turno que detém a sessão; senão quem tem o controle no visor, com o bot da visão; senão o último
  bot de um turno, sem pessoa; senão recusa.
- Quem tem o controle precisa estar ativo e com acesso `chat` ou `edit` ao bot, conferido a cada conexão. Sem isso a
  conexão é recusada, sem cair no último bot. `view` não conta: não pode mandar mensagem, não gera tráfego do bot.
- A dependência `mayDrive` ausente recusa.
- O teste `server/testing/public-site.ts` veio da branch do passo 3d da 2026-12-14-26 (mesmo conteúdo).

## Limites

- Conexão já aberta segue depois de perder o controle ou a permissão: a política vale para cada conexão nova.
- Aba restaurada antes de qualquer turno ou controle continua bloqueada, inclusive o tráfego de fundo do Chrome.
- Durante um turno, o que a pessoa fizer no visor é registrado como do turno.
- Não exercitado com um Chrome de verdade: a VM não tem um. O processo do Chrome é o único falso nos testes.
