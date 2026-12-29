# Capacidades opcionais de design

O DmzBot adota as oito capacidades da tabela desde 2026-12-29 ([decisão](../../docs/changes/decisions/2026-12-29-skills-de-design.md), com a origem e a revisão de cada uma). Continuam sob demanda: só em D3, D4, lacuna ou auditoria aprovada, uma de cada vez, e previstas no plano; D0 a D2 com o padrão coberto não carregam nenhuma. Escolha por necessidade no escopo autorizado. O agente usa apenas as ferramentas adotadas pelo projeto e previstas no plano.

| Necessidade | Exemplo de skill | Origem | Saída esperada |
|---|---|---|---|
| Pesquisa de interação | ui-research | `emilkowalski/skills` | Alternativas e limitações |
| Direção artística | Taste Skill (`design-taste-frontend`) | `leonxlnx/taste-skill` | Proposta visual |
| Repertório de padrões | UI UX Pro Max (`ui-ux-pro-max`) | `nextlevelbuilder/ui-ux-pro-max-skill` | Fundamentos compatíveis com o projeto |
| Prototipagem | prototype | `emilkowalski/skills` | Variações comparáveis |
| Acabamento de componentes | emil-design-eng | `emilkowalski/skills` | Estados e comportamento |
| Coordenação de movimentos | choreograph | `emilkowalski/skills` | Sequência, duração e interrupção |
| Revisão de movimento | improve-animations | `emilkowalski/skills` | Correções verificáveis |
| Auditoria de design | Impeccable (`impeccable`) | `pbakaus/impeccable` | Achados priorizados e critérios de correção |

A origem é o repositório do autor no GitHub, conferido em 2026-12-29; as oito têm licença MIT. Há homônimos em outros repositórios: instale pela origem, não só pelo nome. Com o CLI de skills, `npx skills add <origem> --skill <nome>`.

Leia a skill antes de instalar: é instrução que o agente passa a seguir, e algumas trazem scripts. Baixe para uma pasta isolada, leia o `SKILL.md` e os scripts, instale a cópia lida e registre a revisão no projeto (no DmzBot, na [decisão](../../docs/changes/decisions/2026-12-29-skills-de-design.md)). Na leitura de 2026-12-29, as de `emilkowalski/skills` eram só texto; UI UX Pro Max trazia scripts Python que consultam tabelas locais; Taste Skill trazia scripts Node com navegador local e um hook de fim de turno no cabeçalho do `SKILL.md`. Um hook que roda sozinho é decisão do projeto: sem ela, instale sem o bloco `hooks`. Atualizar uma skill pede nova leitura.

Declare a pergunta que cada capacidade deve responder. Carregue uma de cada vez e passe a decisão registrada à seguinte. D4 não obriga ativar a lista inteira. Use o verificador de interface aprovado pelo projeto independentemente dessas skills.

Confira disponibilidade só na atividade que depende da ferramenta. Se faltar uma ferramenta escolhida, pare o trecho dependente, informe o que falta e espere decisão explícita. Não substitua automaticamente. Instalação, conta externa e novos serviços seguem as aprovações do núcleo. Se houver conflito de instruções, pare e reporte. A descoberta automática de skills pelo ambiente depende do agente e não é controlada por este protocolo.
