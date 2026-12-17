# Importar do Claude Code e do Codex no modo servidor (2026-12-17-17)

Plano para aprovação. Causas lidas no código; nada testado.

## Hoje no modo local
- O app lê a máquina e traz **skills e servidores MCP** de Claude Code, Codex, Cursor, Gemini e outros (`server/setup-import.ts:102-140,734`; `server/routes/setup-import.ts`).
- Só abre caminhos de uma lista fechada; nomes de segredo e conteúdo com credencial ficam de fora (`setup-import.ts:160-168,353,374`).
- Skills valem para todos os bots; servidores MCP entram desligados.
- Não importa instruções (`CLAUDE.md`, `AGENTS.md`): esse item do inventário não se confirma.
- `env` e `headers` dos servidores MCP são copiados (`setup-import.ts:605,615`).

## O que falta no servidor
- `/api/setup-import/*` está desligado (`server/identity/route-permissions.ts:366`), e os arquivos estão na máquina da pessoa, não no servidor.

## Solução
1. A pessoa envia um `.zip` da pasta da ferramenta (ou das pastas de skills e do arquivo de MCP).
2. O servidor lê com `server/zip-archive.ts`, sem dependência nova, e trata tudo como não confiável:
   - só os caminhos relativos da lista de hoje; o resto é ignorado sem ser aberto;
   - recusa caminho que escapa (`safeArchivePath`), link, e passa dos limites de `SKILL_COPY_LIMITS`, de número de entradas e de tamanho total;
   - nada é extraído para disco além das skills aceitas; o zip é apagado ao fim.
3. Mostra o que achou; a pessoa confirma.
4. Skills vão para os bots que a pessoa escolhe entre os dela (todos, por padrão), pela gravação por bot (`server/skill-folder.ts:97`), não pela lista global.
5. Servidores MCP: só com `connectors.manage`, entram desligados e **sem valores** de `env` e `headers` (ficam os nomes). Comando local pede também `bots.trust`.

## O que a pessoa refaz à mão
- Colar de novo cada token, chave e cabeçalho dos servidores MCP antes de ligá-los.
- Entrar de novo nos servidores com login (OAuth).
- Recriar as skills deixadas de fora por conterem credencial; arquivos de sessão e histórico nunca vêm.

## Quem vê o quê
- As skills ficam nos bots dela; outra pessoa não as vê nem as usa sem acesso ao bot.
- Membro sem `connectors.manage` vê os servidores MCP achados como não importáveis, com o motivo.
- O zip nunca é lido por outra pessoa nem fica guardado.

## Arquivos
- `server/setup-import.ts` (a leitura já é injetável por `SetupFs`: uma implementação sobre o zip), rota nova de envio, ligação em `server/index.ts`.
- `server/identity/route-permissions.ts`, `server/request-auth.ts` (combinar com a exec-permissoes).
- `src/components/ImportSettings.tsx`, `src/lib/setup-import.ts`, `settings-index.ts` (a página volta no servidor), locales.

## Testes (arquivos novos, duas pessoas)
- zip com `../`, link, bomba de tamanho e excesso de entradas é recusado;
- credencial em skill, `.credentials.json`, sessões e histórico nunca são gravados, e nenhum valor de `env` ou `headers` aparece em disco, resposta ou log;
- membro importa skill no próprio bot e é recusado no bot alheio e no MCP;
- a segunda pessoa não vê o que a primeira importou.

## Dependências
- 17-09 (dono instala skill no próprio bot): vem antes.
- 13-12: quando vier, o MCP importado vira recurso do catálogo. 14-28: nível de confiança. 13-11, 16-15: nenhuma.

## Riscos
- Skill enviada é instrução que o bot segue: valem a varredura atual (`server/skill-folder.ts:53`) e a revisão na tela; revisão de segurança no PR.
- O filtro de segredo é por nome e padrão; um segredo fora do padrão dentro de um texto pode passar.
- Zipar a pasta inteira envia segredos pela rede, mesmo ignorados. A tela orienta a enviar só as pastas de skills e o arquivo de MCP.

## Tamanho
M a G.

## Perguntas
Nenhuma. Segredos ficam de fora e skills vão para os bots da própria pessoa.
