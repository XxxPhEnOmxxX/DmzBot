# Spec — Autoridade dos agentes e mandato das automações

Mudança [2026-12-14-28](../../../changes/registro/2026-12-14-28.md). Decisões: [grilling](../../../../.superpowers/sdd/2026-12-14-28-resto-da-autoridade-dos-agentes/grilling.md), [ADR 0012](../../../architecture/decisions/0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) e [ADR 0021](../../../architecture/decisions/0021-mandato-das-automacoes.md) (proposta). Continua a [spec de 2026-12-13](2026-12-13-autoridade-dos-agentes.md) no que ela não mudou.

**Para aprovar.** O que está marcado **PENDENTE Q<n>** segue a recomendação e espera a sua resposta.

## Objetivo

Nenhum agente faz mais do que a pessoa responsável por ele pode. O que roda sozinho é autorizado antes, e o que foi recusado aparece para alguém.

## O efeito que mais importa antes de aprovar (PENDENTE Q706 e Q787)

De fábrica, só **Dono** e **Administrador** podem deixar um bot agir sem confirmação (permissão `bots.trust`). O **Membro** não pode. Isso pesa no uso pessoal: cada pessoa tem o próprio agente, e a maioria é Membro.

**Hoje:** se a Ana, Membro, cria no agente pessoal dela uma rotina que envia um e-mail toda manhã, ela roda no nível do bot, que por padrão é acesso total. Sem uma regra de envio no bot, o e-mail sai sem ninguém confirmar.

**Q787 — o que a Ana passa a conseguir nessa rotina:**

| Opção | O que a Ana consegue | Risco |
| --- | --- | --- |
| **(a) Recomendada: no agente pessoal dela, pode autorizar o que ela mesma pode fazer** | Liga a rotina, marca **Enviar e pagar**, e o e-mail sai sozinho, pela conta dela. Comandos, arquivos e navegador continuam fechados. Em bot de grupo ou de outra pessoa, vale `bots.trust`. O administrador pode tirar isso de um perfil | Um conteúdo recebido pode induzir o agente a enviar, pela conta dela, algo que ela não queria. A autorização alcança tudo o que o agente pessoal dela alcança, inclusive um sistema da empresa ligado a ele |
| **(b) Como está** | Escolhe **esperar aprovação**: toda manhã o envio fica pendente e ela mesma aprova na tela de Automações; sem resposta no prazo, não sai | Rotina inútil quando ela está fora; aprovar sem ler |
| **(c) Dar `bots.trust` ao perfil Membro** | Marca qualquer classe e libera comandos e navegador, no agente dela e em qualquer bot que ela possa editar | Muito mais que o e-mail: comandos no servidor, computador dos bots, programas em conexões e acesso total em bot compartilhado, para todos os Membros |

**O que a opção (a) deixa de fora:** mesmo autorizada, a rotina da Ana não roda comando, não mexe em arquivo pelo motor nem usa o navegador sozinha; isso continua pedindo `bots.trust`.

A opção (a) cria uma permissão nova, proposta como `mandate.own` (“autorizar o próprio agente a agir sozinho”): todo perfil a tem de fábrica, e o administrador pode tirar.

Nas três, **Só ler e responder** está sempre disponível, e conversando com o bot nada muda em relação ao item 6 abaixo. Webhook, evento de app e canal de entrada já pedem hoje quem gerencia bots; o Membro não os cria.

## O que muda para quem usa

1. **Recusa clara.** Quando falta permissão, o agente diz o motivo, a conversa mostra um aviso e a Auditoria registra, sem o conteúdo.
2. **Mandato ao ligar.** Toda automação pede, num passo, o que pode fazer sozinha. Modelos: **Só ler e responder**, **Operar** (enviar e gravar) e **Tudo o que eu posso**. Classes: enviar e pagar; gravar e alterar; apagar; dar acesso (PENDENTE Q715 e Q771). Conversando, o agente propõe o mandato pela tarefa e explica cada item.
3. **Fora do mandato** (PENDENTE Q713 e Q719): recusa, registra e avisa o responsável. Cada automação pode trocar por “esperar aprovação”.
4. **Comandos, arquivos e navegador** (PENDENTE Q774): o DmzBot não consegue separar o que um comando faz. Há uma chave só. Um agente operacional que depende de terminal ou navegador precisa dela ligada, e **dentro deles as classes não valem**.
5. **Acompanhamento** (PENDENTE Q768): a tela de Automações mostra responsável, mandato, execuções, recusas, pendências e um filtro “precisa de mim”. O agente responde o mesmo quando perguntado.
6. **Pessoa sem `bots.trust` conversando** com um bot em acesso total passa a confirmar as ações.
7. **Agente de fora** (PENDENTE Q707): tem responsável e mandato; sem responsável, não trabalha.
8. **Automação pausada** (PENDENTE Q777): dá para reativar e assumir pela tela ou pedindo ao agente, com confirmação. Quem assume dá um mandato novo.
9. **Rede de agentes** (2026-12-13-14): o mandato diz a quem a automação **pode pedir** por ligação, e quem atende um pedido por ligação nunca abre cartão. Atenção, PENDENTE Q775: ampliar um mandato pede confirmação em cartão; aceitar uma ligação é pela conversa, sem cartão, como você decidiu em 13/12.
10. **Internet dos agentes:** tela e ferramenta para “Livre” ou “Só destinos permitidos”, a lista de cada bot (PENDENTE Q711) e os destinos alcançados.

## Dois exemplos de ponta a ponta

**Operacional, em segundo plano.** O Marcos, administrador, cria um canal de entrada para um sistema da empresa, liga com **Operar** e escolhe o bot. Chega um evento. O bot lê, grava o registro no sistema ligado e envia a mensagem de confirmação, sem ninguém olhando. No meio, tenta apagar um registro: **Apagar** não está no mandato, a ação é recusada, o bot segue com o resto, e o Marcos vê um aviso e a recusa na tela de Automações.

**Pessoal, com a pessoa presente.** A Ana, Membro, pede ao bot dela: “responda o cliente com este texto”. Como ela está na conversa, não há mandato: aparece o cartão de sempre, ela confirma e o e-mail sai. Depois pede “faça isso toda sexta”: o agente propõe a rotina com **Enviar e pagar**, explica por quê, e ela confirma uma vez (PENDENTE Q787; na opção b, o envio esperaria a aprovação dela).

## Escopo

**Entra:** os itens acima, em tela e em ferramenta do agente; e a base que a 2026-12-13-13 usa (a decisão “esta execução pode esta classe?”).

**Não entra:** ligar as classes nas ações de envio, gravação e exclusão (2026-12-13-13); caixa obrigatória, recusa de login por assinatura e tela de instância (2026-12-14-27, PENDENTE Q709); rede de agentes (2026-12-13-11); filtro de leitura de conversas, que já atende (PENDENTE Q708); conectores de rede, que só têm a rota fechada (PENDENTE Q712). O `git` pela caixa já foi corrigido (2026-12-24-28).

**Ordem com a 13-13:** a tela e a ferramenta do mandato só chegam à `main` com as ações ligadas a ele, para não prometer o que não vale.

## Design

- **Decisão num lugar só** (`server/host/mandate.ts`): o contrato está na ADR 0021, “Contrato para as portas”. Permissões são lidas a cada ação e nunca gravadas.
- **Dados:** campos novos na automação (mandato, o que fazer fora dele, prazo), pendências e um registro de eventos sem conteúdo. O mandato viaja com o trabalho repassado; se não der para saber qual era, vale o vazio.
- **Concorrência e reinício:** pendência sobrevive ao reinício; uma resposta vale uma vez; permissão tirada antes da execução vence a aprovação.
- **Erros:** falha ao decidir é recusa. Um aviso por execução, com contagem.

## Interfaces e UX

Mandato no editor da automação; acompanhamento na tela de Automações; larguras larga e estreita, temas Midnight e Daylight, textos em `en` e `pt-br`. Só a pessoa vê o que já podia ver (2026-12-13-10).

## Segurança e operação

Auditoria no grupo `agents`, sem conteúdo, chave, e-mail nem caminho de URL. O mandato não isola o agente: sem a caixa (2026-12-14-27), o terminal do motor alcança o que o processo alcança.

## Verificação e aceite

Sem migração. Em servidor isolado com motor falso:

1. Ana (Membro) não libera comandos em bot nenhum; marca classe só no agente pessoal dela (PENDENTE Q787, opção a), e em bot de grupo não marca.
2. Cada classe, em cada forma de disparo, permite, recusa ou espera conforme o mandato.
3. Uma automação não amplia mandato; o repasse e o reinício mantêm o mandato.
4. Perder `bots.trust` recusa sem pausar; perder a área pausa; assumir pede mandato novo.
5. Toda recusa e pendência aparece na tela, na resposta do agente e na Auditoria.
6. Tudo o que a tela configura, a ferramenta configura.

Na entrega: `context.md` de Provedores e ferramentas, Servidor e conversas e Identidade e acesso; emenda da ADR 0012 (PENDENTE Q710); `docs/approval-levels.md`; ADR 0021 vira `accepted`.
