# Relatório — o servidor MCP de cada pessoa com o que o da empresa tem (2026-12-17-55)

No modo servidor, um servidor MCP que cada pessoa conecta com a própria conta (2026-12-17-21, PR 2) não abria telas de MCP App, não oferecia as skills do servidor, não tinha "sempre permitir" por pessoa e não entrava na prévia do prompt, porque essas partes só viam os servidores da empresa (`engineMcp`). Agora cada uma usa a conta da pessoa, só na conversa privada dela, e o servidor da empresa não mudou.

## O que mudou

- **"Sempre permitir":** a chave é `own-tool:<pessoa>:<servidor>:<chave da ferramenta>` e fica por pessoa, bot e servidor em `people-connections/tool-grants.json` (0600, só o hash da configuração), nunca em `bot.alwaysAllow`. Some ao desconectar, ao o servidor voltar a ser da empresa, ao removê-lo e ao apagar a pessoa. Só vale quando a pessoa ainda pode usar o servidor naquele bot. Isso também corrigiu um defeito que já estava na main: no Hermes, a chave `{engineOwn, server}` era salva no bot e passava a valer para todas as pessoas.
- **Prévia do prompt:** uma frase diz que o servidor é de cada pessoa, sem conta nem chave.
- **Visão da pessoa** (`server/host/person-mcp-view.ts`): serve telas e skills fora de um turno. Só a dona da conversa privada; reconfere, a cada pedido, dono, escopo, permissão `connections.own`, acesso ao bot, presença do servidor no bot e a credencial no endereço de agora; nunca anexa o login da empresa para o mesmo endereço.
- **Telas de app:** a linha nasce no turno (com a geração), o servidor é sondado em segundo plano com o spec da pessoa, o cache de resource tem a pessoa na chave e o documento espera o acesso (`openDocument`). Outra pessoa recebe "not-yours" e a desconectada "disconnected", que aponta para Minhas conexões e nunca para o login da empresa.
- **Skills:** listar e ler só no turno da dona, na conversa privada dela; importar só em bot que só ela usa, medido pelo acesso real (dono, acesso, setor, sala), nunca pelo nome. A skill importada guarda `owner` e fica escondida dos outros enquanto o bot for compartilhado; não é compartilhada, levada à biblioteca, marcada para todos os bots, enviada à nuvem nem exportada em pacote, e cada recusa tem nome.
- **Sem `connections.own`** (item 4): nenhum turno, tela, skill, rotina ou relé usa conta própria (MCP, apps, GitHub, rascunho e caixa de e-mail). Conferido em `blocked()`; o que a pessoa guardou fica guardado e volta com a permissão.

## Verificação

- Cada correção teve teste vermelho primeiro, com Ada e Ben; onde o teste nasceu verde, uma mutação o deixou vermelho.
- `server/chat-apps-mcp-personal.test.ts` roda as telas com os módulos reais (host de conexões, visão da pessoa, apps MCP) contra um servidor MCP falso que registra o `Authorization` de cada pedido. As mutações de `holds()`, do dono da conversa, da chave do cache e da checagem durante o clique o deixaram vermelho.
- O export de pacote vazava a skill da Ada; `skill-export-owned.test.ts` falhou antes da correção.
- A rotina própria (a autora no #125) também para sem `connections.own` e volta com ela: `own-routine-accounts.e2e.test.ts`, no servidor real, falha sem a conferência (a rotina ainda lia a conta dela) e passa com ela.
- Typecheck, lint, `i18n:check` e as catracas limpos; e2e com identidade real: `personal-always-allow`, `personal-mcp`, `personal-connections*`, `github-per-person`, `email-people`, `chat-apps` e `chat-apps-mcp`.

## Não provado

- Motor Hermes e MCP/Composio reais; só servidores falsos.
- A tela de ponta a ponta por HTTP numa sessão de navegador; o teste de integração chama o serviço das telas direto.
- Login por OAuth da pessoa nas telas e nas skills (só chave).

- Um bot que passa a ser compartilhado depois da importação: a skill já importada fica escondida dos outros (item 3); o que fazer com ela além disso não foi decidido e nada foi implementado.
- O botão "sempre permitir" mostra a chave crua na dica, como as outras chaves; a lista por ferramenta para desfazer fica para depois.
