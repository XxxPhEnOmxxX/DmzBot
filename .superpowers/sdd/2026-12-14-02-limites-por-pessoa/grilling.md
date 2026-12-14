# Grilling — 2026-12-14-02 Limites por pessoa no modo servidor

Base: inventário só de leitura (scratch, `inventario.md`, aprovado pelo usuário em 14/12), com o código da `bb77514811` e a spec da 2026-12-13-05. A numeração continua a do registro (Q206 em diante).

## Rodada 1 (Q206 a Q220), 2026-12-14

Cada pergunta foi posta com alternativas e recomendação. Resposta: “Q208 C. As decisões pendentes restantes serão todas as recomendações”.

**Quem paga cada gasto**
- **Q206** As linhas novas do registro de uso gravam a chave `p_` (ADR 0011) ao lado do e-mail; as linhas antigas, só com e-mail, não contam para o limite pessoal (não há instalação no modo servidor).
- **Q207** A pessoa de um gasto é o `actor` da 2026-12-13-05: a mensagem da pessoa, a rotina ou webhook que ela criou (`createdBy`), e o repasse conta na origem. O turno sem pessoa (API do bot, runtime externo sem repasse) não conta para ninguém e fica só sob os tetos do bot e do servidor.

**Unidades e efeito**
- **Q208 (C)** Só gasto (USD) e tokens, por dia e por mês UTC, entram nesta mudança. Turnos, upload e conexões simultâneas por pessoa ficam para uma mudança própria, [2026-12-14-17](../../../docs/changes/README.md).
- **Q209** O limite pessoal interrompe tudo o que conta na pessoa: as mensagens dela, as rotinas e webhooks dela e os repasses que começaram nela. A regra `stops` continua só para os tetos de servidor e de bot.
- **Q210** Vale o menor dos três tetos (servidor, bot, pessoa); o repasse conta na pessoa de origem e no teto do bot de destino.

**Onde mora e quem decide**
- **Q211** O padrão por perfil e a exceção por pessoa moram no `config.json`, ao lado dos tetos: `usageCaps.profiles[<perfil>]` e `usageCaps.people[<chave p_>]`, com a exceção valendo sobre o perfil; quem edita é `usage.manage`. Sem migração do `identity.db`.
- **Q212** O dono (`owner`) fica isento de limite pessoal; os demais perfis começam sem limite até alguém definir.
- **Q213** O orçamento mensal do servidor (`budgets`) fica como está; só se corrige o comentário de `server/config.ts:304`.

**O que a pessoa e o servidor veem**
- **Q214** A recusa por limite pessoal usa o código `spend_cap` com `scope: "person"` e frases novas traduzidas, sem “dono” nem “admin”. As mensagens anteriores em inglês ficam para uma correção própria.
- **Q215** A pessoa vê o próprio consumo e o próprio limite numa rota só dela (`GET /api/usage/me`, regra `base`) e recebe os avisos de 80 % e de limite atingido; quem tem `usage.manage` também recebe.
- **Q216** A mudança de limite por pessoa ou por perfil vai para a Atividade (`budget.update`); a recusa não vira linha de auditoria.

**Recursos da máquina**
- **Q217** Teto global de bancos DuckDB abertos, pela memória da máquina (Q134 da 2026-12-14-13): a soma das camadas abertas fica abaixo de uma fração da RAM; no teto, fecha a camada parada há mais tempo; com todas em uso, recusa com mensagem.
- **Q218** e **Q219** (conexões simultâneas e upload por pessoa) foram aceitas como recomendadas, mas, pela Q208 (C), valem para a 2026-12-14-17, não para esta mudança: streams por pessoa com teto e o mais antigo fechado; turnos em paralelo por pessoa com teto e o novo recusado; upload por dia por pessoa, com a cota de disco na 2026-12-12-09.
- **Q220** O custo só é lançado no fim do turno, e turnos em paralelo da mesma pessoa podem passar todos antes de o limite aparecer. Fica aceito e registrado como risco no charter. Sem o teto de turnos em paralelo por pessoa (Q208 C), o excesso nesta mudança só é limitado pelas conversas paralelas por bot (até 16) e pelos tetos de bot e servidor; a 2026-12-14-17 o reduz.

## Fora do escopo

- Turnos, upload e conexões simultâneas por pessoa: 2026-12-14-17 (Q208).
- Cota de disco: 2026-12-12-09.
- Mensagens anteriores em inglês de gasto, limite e upload: correção própria (Q214).
- Gasto do broker por pessoa: o broker não mede gasto (ADR 0012).

## Confirmação

2026-12-14: “Confirmo” (o entendimento: só gasto e tokens, quem paga pelo `actor` da 05, padrão por perfil e exceção por pessoa no `config.json`, dono isento, a pessoa vê o próprio consumo, e o teto de DuckDB pela memória).
