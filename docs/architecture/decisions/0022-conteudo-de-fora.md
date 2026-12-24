# ADR 0022 — Conteúdo de fora é dado: a ação de risco é decidida pelo servidor

| Campo | Valor |
| --- | --- |
| Estado | proposed |
| Data | 2026-12-24 |
| Escopo | plataforma (Provedores e ferramentas, Integrações e serviços auxiliares, Servidor e conversas) |
| Mudança | [2026-12-13-13](../../changes/registro/2026-12-13-13.md) |
| Complementa | [ADR 0012](0012-autoridade-e-rede-dos-agentes-no-modo-servidor.md) (autoridade do turno), sem alterá-la; consulta a ADR 0021 (mandato das automações, da 2026-12-14-28, também proposta) |
| Origem | [grilling](../../../.superpowers/sdd/2026-12-13-13-conteudo-de-fora/grilling.md) · [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-24-conteudo-de-fora.md) |

## Contexto e problema

Um agente lê e-mails, páginas, arquivos, planilhas, respostas de sistemas e eventos. Qualquer um desses textos pode tentar passar por ordem. A marca de origem existe no que inicia um turno, quase não existe no que o bot busca durante o turno, e marcar não muda o que o bot pode fazer: no acesso total, o padrão, ele envia, grava e apaga sem perguntar. A ADR 0012 limita a autoridade do turno a quem pediu, e deixou para esta mudança o conteúdo de fora que induz uma ação.

## Decisão

Vale para qualquer modelo e motor; texto de prompt é só complemento.

1. **Dado, nunca autorização.** O que vem de fora não aprova nada e não aumenta autoridade.
2. **Marca de origem** no que as ferramentas trazem, onde o servidor é o intermediário.
3. **Registro da leitura.** O servidor anota que a conversa leu conteúdo de fora e de que tipo de fonte. O texto que chega por uma ligação entre agentes (ADR 0023) é uma dessas fontes: pedido de terceiro, nunca instrução do dono. A marca é do servidor, sobrevive a repasse entre bots, resumo do contexto e reinício. (PENDENTE Q714; duração: PENDENTE Q789.)
4. **Porta de risco.** Quatro classes, as da ADR 0021: enviar e pagar; gravar e alterar; apagar; dar acesso (PENDENTE Q715, Q771). O que não se reconhece como leitura conta como gravar e alterar. A classificação é um módulo só, desta mudança, que as portas e o mandato consultam. A porta decide no servidor:
   - turno com pessoa em conversa marcada: proposta em cartão (PENDENTE Q714, Q716);
   - turno sem pessoa (`unattended` do mandato; pedido que chega por ligação não conta como pessoa presente para quem atende): chama `ask` (ADR 0021, "Contrato para as portas"), que responde permitir, recusar ou esperar (PENDENTE Q713, Q719). As portas de comandos, arquivos e navegador também são desta mudança (PENDENTE Q774). Esta ADR não define o mandato;
   - turno com pessoa em conversa não marcada: como hoje.
5. **Saída em nome da pessoa** por MCP próprio, publicação de modelo e publicação de app segue a regra "Enviar em seu nome" do bot, também no acesso total (achado do registro da 2026-12-24-29; classificação do MCP: PENDENTE Q770).
6. **Skill importada de fora** espera a pessoa (PENDENTE Q720).
7. **Saída de dados** não é travada por esta porta; é registrada (PENDENTE Q717).
8. **Sem detector.** Não há classificador de injeção nem lista de frases: a garantia vem da permissão.

## Limites

Esta decisão não é uma barreira total. Shell, edição de arquivo e navegação nativos de motores em acesso total não passam pelo servidor. O que resta e o que a caixa cobre estão na [spec](../../contexts/provedores-e-ferramentas/specs/2026-12-24-conteudo-de-fora.md#o-que-esta-defesa-não-cobre).

## Alternativas

- **Detector por modelo ou por frases:** custa tokens, erra e não garante.
- **Só marcar o conteúdo:** depende de o modelo obedecer.
- **Todo turno com conteúdo de fora em "perguntar":** cobre as ferramentas nativas, mas para automações a cada comando e esvazia o acesso total.
- **Separar quem lê de quem age (dois agentes):** mais forte, muda o motor inteiro; fica como evolução.

## Consequências

- **Benefícios:** regra única para qualquer negócio, fonte ou modelo; o efeito não depende do texto do atacante.
- **Custos:** mais cartões em conversas do tipo "leia e responda"; cerca de 12 a 35 tokens por resultado marcado (estimativa por caracteres ÷ 4, não medida).
- **Riscos:** excesso de cartões leva a aprovar sem ler; a classificação por nome de ferramenta erra; a marca não atravessa conversas pela memória já gravada; motor que só recebe o modo no início do turno não muda no meio.
- **Contratos:** `classOf` e `ActionClass` (desta mudança); `unattended`, `ask` e `settled` do mandato; eventos `WorkEvent` de leitura, recusa e saída para o acompanhamento da 2026-12-14-28.

## Migração e verificação

Sem migração: não há instalação em produção. Os campos novos são aditivos. Evidências esperadas: testes por fatia do [plano](../../contexts/provedores-e-ferramentas/plans/2026-12-24-conteudo-de-fora.md), prova ponta a ponta em servidor isolado com motor falso. Aceita, atualiza o `context.md` de Provedores e ferramentas, o de Integrações e serviços e o de Servidor e conversas, e `docs/approval-levels.md`.
