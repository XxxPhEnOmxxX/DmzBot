# ADR 0024 — Provedores por declaração e caixa obrigatória

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-24 (proposta e aceita pelo usuário) |
| Escopo | plataforma |
| Mudança | 2026-12-14-27 |
| Emenda | [ADR 0017](0017-assinaturas-pelo-broker.md) (§1, §6 e §8) e [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (itens 3.1 e 3.2) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-14-27-assinaturas-no-broker/grilling.md), rodada de 2026-12-24 (Q709, Q710, Q748 a Q752) |
| Spec e plano | [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-24-provedores-pelo-broker.md) · [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-provedores-pelo-broker.md) |

> **Emendada pela [ADR 0025](0025-catalogo-de-recursos-e-enderecos-internos.md)** (2026-12-25, Q802, mudança 2026-12-14-27): declarar um provedor como interno não basta; o endereço também precisa estar liberado na finalidade `provider` por quem tem `agents.network`. A liberação é conferida na declaração, antes do turno e a cada pedido do broker.

## Contexto e problema

O DmzBot é um motor de agentes e precisa aceitar o modelo que o cliente tiver. A ADR 0017 tratou isso provedor a provedor, com um modelo reserva por instância. Desde então:

- cada bot ganhou a própria lista de reservas (`server/automatic-recovery.ts`), além da reserva geral da instalação;
- um motor com programa próprio e chave com endereço difere de outro em quatro dados (variável da chave, cabeçalho, variável do endereço e endereço), e o ACP personalizado já seria declarado assim;
- a ADR 0012 manda o servidor não subir onde a caixa não funciona (item 3.1). Isso tira do administrador a tela onde ele entenderia o problema e para também os provedores que não precisam de caixa;
- a caixa só liga sozinha na imagem do servidor (`server/bot-box/detect.ts`). Fora dela, os bots rodam ao lado do servidor, e só o log diz.

## Decisão

### 1. Motor por declaração (emenda a ADR 0017 §1)

1. Um motor com chave e endereço entra por uma **declaração** na instância: nome da variável da chave, cabeçalho, nome da variável do endereço e endereço. Motor que ainda não existe se pluga sem código novo.
2. Codex (endereço próprio e organização), Qwen, Hermes e Kimi são **predefinições** dessa declaração. Onde o programa lê o endereço de um arquivo de configuração, e não de uma variável, a predefinição traz o escritor desse arquivo.
3. A ADR 0017 §1.2 perde, nesta mudança, o **Grok Build** e o **Bedrock por chave**. Os dois ficam recusados até mudança própria.

### 2. Sem modelo reserva por instância (revoga a ADR 0017 §6)

A instância não ganha modelo nem reserva. Vale a reserva que já existe no bot e, se ele não tiver, a da instalação.

### 3. Experimentos (emenda a ADR 0017 §8)

1. O plano é escrito antes dos experimentos. A ordem é Claude e depois ChatGPT; o do Grok Build sai.
2. Cada experimento com conta real pede o sim do usuário na hora.
3. Se o do Claude falhar, a assinatura do Claude fica recusada no servidor e a decisão volta ao usuário.

### 4. Caixa obrigatória, servidor no ar (emenda a ADR 0012, itens 3.1 e 3.2)

1. A caixa é **obrigatória por padrão** em todo servidor, rode ele pela imagem, pelo instalador ou pela fonte.
2. Onde a caixa não funciona, o servidor **liga assim mesmo**, não roda agente com programa próprio e avisa o administrador, na tela e no log, dizendo o motivo. Os provedores por API, que rodam no processo do servidor, continuam.
3. O operador pode desligar a caixa de forma explícita (`DMZ_BOT_BOX=0`). O administrador vê um aviso permanente de que os bots leem as configurações e as chaves do servidor. Não há outro desligamento.
4. O invariante da ADR 0012 §4.1 (nenhum processo de bot recebe credencial que não seja o token do broker) vale sempre que a caixa está ligada.
5. A caixa obrigatória e a recusa visível de login por assinatura ligam junto com a volta das assinaturas cobertas, para o servidor não ficar sem o motor principal.

## Alternativas

- **Servidor que não sobe sem caixa** (ADR 0012 hoje): esconde o diagnóstico e derruba o que funcionaria. Recusada pela Q710.
- **Deixar a caixa opcional fora da imagem:** só o instalador protege. Recusada pela Q710.
- **Um adaptador de código por motor:** cada motor novo vira uma mudança. Recusada pela Q749.
- **Modelo reserva também na instância:** dois lugares para a mesma escolha. Recusada pela Q750.

## Consequências

- **Benefícios:** motor novo com chave sem código; uma escolha de reserva só; o administrador entende por que um bot não roda.
- **Custos:** quem hoje sobe o servidor pela fonte sem caixa passa a ter de preparar a máquina ou declarar que desligou.
- **Riscos:** a declaração errada dá recusa do provedor, não vazamento; o endereço declarado recebe a chave, por isso só `providers.manage` declara; com a caixa desligada pelo operador, as chaves não são protegidas dos bots.
- **Contextos afetados:** Provedores e ferramentas, Identidade e acesso, Interface e desktop e Distribuição e operação (imagem, instalador e partida).

## Migração e verificação

- Sem instalação em produção: nenhuma migração.
- Evidências: motor declarado roda só com `dmz_t0_`; máquina sem caixa liga, recusa o agente com programa próprio e responde por um provedor de API; `DMZ_BOT_BOX=0` mostra o aviso.
- Na entrega, atualiza os `context.md` dos contextos afetados e `docs/bot-box.md`.
