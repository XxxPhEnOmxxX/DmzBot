# 2026-12-29 — Skills de design adotadas

## Citação

O usuário, em 2026-12-29, depois de saber que das oito capacidades de [`.harness/design/capabilities.md`](../../../.harness/design/capabilities.md) só o Impeccable estava instalado:

> “Procure as fontes padrão da skill e pode instalar”

## O que foi instalado

Na pasta de skills do usuário na máquina de desenvolvimento, fora do repositório, como o Impeccable. Cada uma foi baixada para uma pasta isolada e lida antes de instalar; instalou-se a cópia lida, da revisão abaixo.

| Capacidade | Skill | Origem | Revisão |
| --- | --- | --- | --- |
| Pesquisa de interação | `ui-research` | `emilkowalski/skills` | `3ee2f065be` |
| Prototipagem | `prototype` | `emilkowalski/skills` | `3ee2f065be` |
| Acabamento de componentes | `emil-design-eng` | `emilkowalski/skills` | `3ee2f065be` |
| Coordenação de movimentos | `choreograph` | `emilkowalski/skills` | `3ee2f065be` |
| Revisão de movimento | `improve-animations` | `emilkowalski/skills` | `3ee2f065be` |
| Direção artística | `design-taste-frontend` (Taste Skill) | `leonxlnx/taste-skill` | `033b4aa632` |
| Repertório de padrões | `ui-ux-pro-max` | `nextlevelbuilder/ui-ux-pro-max-skill` | `336a501baf` |

As três origens têm licença MIT. “Fonte padrão” foi lida como o repositório do autor de cada skill, o primeiro do catálogo público para o nome; `prototype` tem homônimo em outro repositório, e ficou a do mesmo autor das outras quatro de interface.

## O que a leitura achou

- **As cinco de `emilkowalski/skills`** são só texto, sem script.
- **`ui-ux-pro-max`** traz scripts Python que consultam tabelas locais; não acessam a rede.
- **Taste Skill** traz scripts Node que abrem um navegador local e, só a comando, buscam fotos, ícones e fontes em uma lista fixa de endereços. Não lê credencial nem envia telemetria. Trazia um **hook de fim de turno** no cabeçalho, que roda uma conferência de até 9,5 minutos com navegador quando uma construção está armada. **Foi instalada sem esse hook** (as seis linhas `hooks:` do `SKILL.md`): o hook de sessão do projeto é desligado ([ADR 0001](../../architecture/decisions/0001-adocao-do-framework.md)) e a máquina roda várias sessões. A conferência continua disponível, chamada à mão. Decisão do agente que orquestra, revisável pelo usuário.

## Escopo e limites

- Continuam **sob demanda**, pela [classificação](../../../.harness/design/classification.md) e pelo [protocolo](../../../.harness/design/protocol.md): D3, D4, lacuna ou auditoria aprovada, uma de cada vez, prevista no plano. A descoberta automática pelo ambiente não muda isso: skill é instrução inferior ao [AGENTS.md](../../../AGENTS.md) e ao [DESIGN.md](../../../DESIGN.md).
- Nenhuma delas autoriza subagente, instalação, conta externa ou serviço novo.
- O que os scripts gravam (pastas `.taste-skill/`, prévias) é rascunho: não entra em commit.
- Atualizar uma skill é nova leitura da revisão nova, com este registro emendado.

## Validade

Até o usuário dizer outra coisa.
