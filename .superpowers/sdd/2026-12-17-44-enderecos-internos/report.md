# Relatório — endereços internos liberados e prévia do bot

Commits: emenda ADR `ee25eb7d52`; base das listas `0f998e0de5`; decisão do https `d63fc6f560`; Postiz (17-44) `39c374d76d`;
canal da prévia `d832caa119`; sites do navegador (17-49) e a fiação da prévia no último commit.

Provado: testes unitários de cada módulo; e2e com o servidor real (`server/identity/internal-addresses.e2e.test.ts`:
administrador altera, quem não tem `agents.network` recebe 403, Auditoria, nada que nunca se libera); portão do navegador
com cliente SOCKS real; relay com sockets unix reais e a ponte Node; tela com jsdom e capturas em Midnight e Daylight.

Não provado: Chrome real num site liberado ou na prévia; motor real (Claude, Codex, OpenCode) deixando um servidor de
desenvolvimento ligado dentro da caixa; o `socat` (a VM não tem); um perfil só com `agents.network` na tela real; o proxy
MCP remoto empacotado com a nova importação em `safe-fetch.ts`. `SettingsModal.keys.dom.test.ts` (fishAudio) falha também
sem esta mudança.
