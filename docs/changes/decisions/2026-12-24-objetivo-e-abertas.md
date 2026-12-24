# 2026-12-24 — Objetivo do produto e ajuste das mudanças abertas

- **Pedido do usuário:** “Analise todas as mudanças abertas e me diga se tem alguma mudança que não irá agregar nada de interessante ou alguma mudança que não faz sentido”.
- **Análise:** só leitura do registro e do código da `main` em 1f3ca08bcc, com `git grep`; sem teste, modelo ou serviço. Das 20 mudanças abertas, 3 saem por falta de ganho nesta fase, 2 se fundem a outras e 3 têm o resumo ou o estado corrigidos.
- **Citação:** “Pronto vamos ajustar a mudança conforme os achados que você encontrou”.

## Objetivo do produto

- **Citação:** “basicamente a ideia do negocio é ser um motor de agentes uma arquitetura multi ou sigle agents que pode plugar em qualquer negocio e em qualquer processo.”
- O objetivo passa a constar do `AGENTS.md`, a pedido do usuário (“Já ajuste no Agents.md”).
- O `ROADMAP.md` ainda descreve o produto como “uso interno em instalação privada e auto-hospedada”. O texto não foi alterado aqui; a revisão dele é decisão a levar ao usuário.

- **Agentes sem pessoa na conversa.** Citação: “vão ter bots e equipes de bots que não vão ter interação direta por um canal, por exemplo, chat, humano, WhatsApp, Telegram, diretamente voltada para a interação com o humano. Muitos agentes vão rodar ali em background, rodando, interagindo com sistemas.” O `AGENTS.md` passa a dizer que nenhum desenho depende de alguém olhando para responder.

- **Duas frentes e a rede de agentes.** Citação: “essa estrutura multiagente que a gente está desenvolvendo para plugar em qualquer negócio vão ter duas frentes. Primeiro, a estrutura de agentes que vão interagir com sistemas, processos, realizar demandas, e a estrutura de agentes que vão ser para uso pessoal dentro da organização. E o que vai englobar tudo isso é a possibilidade de gerir uma rede de agentes, onde eu posso pegar meu agente pessoal e me conectar com qualquer outro agente, desde que tenha as devidas permissões. Tudo isso via interação com o bot, com o agente. O sistema ele tem que entregar o máximo de capacidade, escopo e possibilidade de facilidade, personalização, modularização”.

- **A web mostra e configura; a conexão entre agentes de pessoas é pela conversa.** Citação: “para os usuários que vão interagir diretamente com o agente NO UI eu quero que qualquer tipo de conexão que o agente de outra pessoa seja feita por meio do proprio agente dela, basicamente a interface web irá servir para vizualização de como a estrutura agêntica está funcionando os fluxos os processos etc e para a configuração da estrutura”. Vale na [ADR 0023](../../architecture/decisions/0023-ligacoes-entre-agentes.md) e em toda tela nova.
- **Respostas às perguntas Q690–Q794.** Depois de ler a lista com a opção recomendada de cada uma, o usuário respondeu: “Prossiga com as recomendações”. Cada mudança registra as suas no próprio grilling. Continuam pedindo o sim do usuário na hora: executar remoção de funcionalidade, exclusão de dados, experimento com conta ou provedor real, gate completo e atualização do ambiente funcional.
- **Frase do roadmap.** “Uso interno” sai do `ROADMAP.md`; entra o objetivo do produto.

## Decisões

- **Encerrar sem código:** [2026-12-14-17](../registro/2026-12-14-17.md) (limites de conexões e upload por pessoa), [2026-12-17-22](../registro/2026-12-17-22.md) (consumo de voz fora do teto) e [2026-12-22-09](../registro/2026-12-22-09.md) (tabelas comuns do bot) ficam `descartada`.
- **Fundir:** a [2026-12-15-13](../registro/2026-12-15-13.md) passa a escopo da [2026-12-21-07](../registro/2026-12-21-07.md); a [2026-12-14-25](../registro/2026-12-14-25.md) passa a item da [2026-12-13-12](../registro/2026-12-13-12.md).
- **Corrigir o registro:** a [2026-12-14-28](../registro/2026-12-14-28.md) volta a `aberta` e o plano dela pede revisão; a [2026-12-13-12](../registro/2026-12-13-12.md) e a [2026-12-13-10](../registro/2026-12-13-10.md) têm o resumo reescrito.

## O que fica para depois

- A ordem das abertas diante do objetivo não foi decidida. As que ligam o produto a sistemas e processos de fora (2026-12-13-12, 2026-12-13-13) e a que dá forma à organização (2026-12-13-11) são as candidatas a vir primeiro; a escolha é do usuário.
- A 2026-12-13-11 fala em empresa, filiais e setores. Se esses nomes prendem o produto a um tipo de negócio é pergunta para a revisão do plano dela.
