# Spec — Catálogo de recursos da empresa (2026-12-13-12)

> **Aprovada em 2026-12-24** (usuário, 2026-12-24: “Aprovo as cinco”, em resposta aos PRs #343 a #347 (transmitida pelo Chefe)). As perguntas Q721 a Q727 já estão respondidas ([grilling](../../../../.superpowers/sdd/2026-12-13-12-catalogo-de-recursos/grilling.md)). Arquitetura: [ADR 0025](../../../architecture/decisions/0025-catalogo-de-recursos-e-enderecos-internos.md).

## Detalhes aprovados com a spec

Cinco detalhes que não tinham pergunta própria, deduzidos das respostas e do [mandato](../../../architecture/decisions/0021-mandato-das-automacoes.md).

1. **Liberar pela conversa pede confirmação num cartão**; retirar vale na hora. É o mesmo critério de dar acesso a uma pessoa (Q773) e de ampliar um mandato (Q775).
2. **Uma automação só libera recurso** se tiver “Dar acesso” no mandato e um responsável que administra conexões.
3. **Liberar um endereço interno nunca é feito por automação**: abre a rede da empresa, então pede uma pessoa.
4. **Um servidor MCP criado para um bot só** já nasce liberado para ele, sem segunda pergunta.
5. **Retirar um recurso avisa** o responsável de cada automação dos bots atingidos.

E uma coisa que fica de fora, apesar de o resumo antigo prometer: **credenciais próprias de um grupo** (uma conta do setor). Entra só a liberação.

## Objetivo e experiência

**Problema.** Hoje, o que a empresa conecta (um sistema por MCP, um app, o Postiz) vale para todos os bots, inclusive os que um membro cria. O dono de um bot liga o que quiser. Num motor que opera processos, isso põe cobrança, ERP ou e-mail ao alcance de um bot que atende gente de fora.

**Resultado.** Recurso da empresa **não vale para ninguém até ser liberado**. A escolha sai no mesmo passo da conexão: **Quem pode usar: todos os bots · estes bots · ninguém ainda**. Time pequeno: um clique. Recurso sensível: escolhe os bots.

### Exemplo com pessoa presente

Marta administra uma clínica. Pede ao DmzBot dela: “conecta o nosso sistema de agenda”. O bot pede a chave no cartão de segredo e pergunta quem pode usar. Marta responde “só o Recepção”. O bot mostra o cartão “Liberar *agenda* para *Recepção*”, ela confirma, e o Recepção passa a consultar a agenda. O Marketing não vê a ferramenta. O dono do Marketing abre o bot e vê “agenda: peça ao administrador”.

O sistema de agenda roda numa máquina da rede da clínica (`10.x`). Marta libera aquele endereço exato em Configurações → Segurança, e só então a conexão funciona.

### Exemplo sem ninguém olhando

Uma rotina do bot “Cobrança” lê o sistema financeiro toda manhã. Meses depois, o administrador retira do bot esse sistema. Na próxima execução a ferramenta não existe para o bot: nenhum cartão, nenhuma espera. O responsável pela rotina vê em Automações o aviso “recurso retirado: financeiro”, no filtro “precisa de mim”.

**Critérios de sucesso:** um recurso novo não aparece em nenhum bot sem concessão; tirar a concessão vale no próximo uso, sem reiniciar o servidor; tela e agente fazem o mesmo; nenhum turno sem pessoa abre cartão.

## Escopo

**Incluído:**

- Concessão de servidor MCP da empresa, app conectado da empresa e Postiz a “todos os bots” ou a bots escolhidos.
- Fim do desconto de `webhooks.create` (quem tem a permissão cria gatilho; o Membro semeado continua sem).
- Liberação de endereço interno exato para servidor MCP e para sondagem de canal.

**Não muda:** e-mail, GitHub, apps e servidores MCP de cada pessoa; o cofre (já concede por bot); o catálogo de capacidades; o canal de entrada.

**Fora:** concessão a perfil; credenciais próprias de um grupo; concessão pelo responsável de grupo; conectores de rede (ver abaixo); permissão por tipo de gatilho.

**Depois (segunda fase):** liberar a um grupo, valendo para os grupos de baixo, quando a 2026-12-13-11 estiver na `main`.

**Conectores de rede:** saem do catálogo. A rota deles é fechada pela 2026-12-14-28 (Q712). Apagar o código parado é remoção separada, com aprovação própria.

## Design

### O que o bot recebe

**Liberado pelo administrador ∩ ligado no bot ∩ recorte do perfil de capacidades.** A lista do bot e o perfil só recortam, nunca concedem. A ligação entre agentes (ADR 0023) também não libera recurso: ela cabe dentro do que o bot de destino já tem.

Regras:

- Um servidor MCP preso a um bot já nasce liberado só para ele.
- Remover um recurso apaga as concessões dele: recriar com o mesmo nome não herda nada.
- Apagar um bot apaga as concessões dele.
- Concessão não viaja em pacote exportado; bot criado por bot recebe só o que é de “todos os bots”.
- “Todos os bots” vale também para os bots futuros.
- Uma função única responde “este bot pode usar este recurso?”. Todos os caminhos passam por ela: turno, telas de app, skills do servidor, sondagem de canal, chamadas fora de turno, apps.
- Retirar vale no próximo uso: o broker revoga o acesso e o motor adiantado é reiniciado.

### Quem concede

Quem tem `connectors.manage`. O dono do bot e o responsável de grupo não concedem.

### Pela conversa

A ferramenta `mcp_server` ganha as ações de liberar e retirar (vale para servidor MCP e app da empresa) e devolve, por recurso, quem pode usar. Liberar é da classe **Dar acesso** (ADR 0021): com pessoa presente, o servidor pede confirmação num cartão; retirar vale na hora. (Detalhes aprovados, 1.) Teto de texto novo no catálogo de ferramentas: **500 bytes**, medidos no golden.

### Sem pessoa olhando

- Recurso não liberado não é montado; nada pergunta nada.
- Uma automação só libera recurso com “Dar acesso” no mandato e responsável com `connectors.manage`; fora disso, recusa, registro e aviso.
- Retirar um recurso gera, em Automações, um aviso para cada automação dos bots atingidos.
- O canal mostra “falta liberar o recurso” no quadro de pendências dele.
- Liberar endereço interno **nunca** é feito por automação.

### Endereço interno

Há uma lista e uma tela só, **Endereços internos liberados** (Configurações → Segurança), com a finalidade de cada linha. As finalidades de hoje são apps (`apps`) e navegador (`browser`). Esta mudança cria **servidor MCP** (`mcp`) e **sondagem de canal** (`poll`). A [2026-12-23-06](../../../changes/registro/2026-12-23-06.md) cria **dados** (`data`), com o formato dela (aceita endereço de banco, sem usuário nem senha). São comuns às duas: a regra de porta por finalidade e a tela montada a partir da lista de finalidades; quem entregar primeiro cria, a outra só acrescenta o valor e os textos. Vale o endereço exato (esquema, host e porta), conferido ao salvar e a cada conexão. Portas de banco de dados só se liberam na finalidade de dados. A API do Docker, a do Caddy, as portas do próprio DmzBot e os endereços de metadados continuam fechados em todas. Quem libera: `agents.network`. Pela conversa, com cartão. A lista de destinos por bot (2026-12-14-28) continua valendo por cima.

## Interfaces e UX

- Na conexão (MCP, Postiz, app da empresa): seletor “Quem pode usar”, com “Todos os bots” primeiro.
- Em cada recurso: “Usado por: todos os bots / N bots / ninguém”, editável.
- No bot, seção de acesso: o liberado tem a chave de ligar; o resto aparece apagado com “peça ao administrador”.
- Estados de vazio, carregando e erro; teclado; Midnight e Daylight, 1440 e 390 px; catálogos `en` e `pt-br`.

## Segurança e operação

- Auditoria: liberar, retirar e liberar endereço, com quem fez, sem chave nem conteúdo.
- Falha ao ler a concessão conta como não liberado.
- A concessão controla quem recebe o recurso; **não** protege a chave do bot que a recebe: num servidor MCP por comando, as variáveis vão para o processo do motor.
- Motores que não suportam MCP próprio ou apps continuam sem eles, e a tela diz isso.
- Sem migração: ao atualizar o ambiente de teste, os recursos já conectados ficam sem concessão até o administrador escolher.

## Verificação e mudança

- Testes da regra; um teste que falha quando um caminho novo monta recurso sem passar pela função única; e2e em servidor isolado com motor falso (um caso com pessoa, um sem); golden do catálogo; testes de tela.
- Charters: Identidade e acesso (inclusive a linha do desconto), Provedores e ferramentas, Integrações e serviços auxiliares; ADR 0025.

**Aceite:** os dois exemplos funcionam de ponta a ponta e os critérios de sucesso têm teste.
