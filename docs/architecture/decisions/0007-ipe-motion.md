# ADR 0007 — Ipê Motion e identidade dos avatares de bot

> **Emendada pelo passo 6 da 2026-12-14-26** (2026-12-18, [decisão](../../changes/decisions.md#sem-desktop-e-celular)): o Electron deixa de ser alvo de validação; vale a web, inclusive a móvel. O texto original fica onde é história.

| Campo | Valor |
| --- | --- |
| Estado | accepted |
| Data | 2026-12-12 |
| Escopo | Interface e desktop, Servidor e conversas, Integrações e serviços auxiliares, Distribuição e operação |
| Mudança | [2026-12-12-19](../../contexts/interface-e-desktop/specs/2026-12-12-estacao-ipe.md) |

## Contexto e problema

O contrato atual codifica contorno e olhos. Na amostra da Luma, a definição passou pela validação e a renderização perdeu as cores, o bico e os detalhes das asas. Os 18 desenhos da Estação Ipê precisam conservar o rosto e os acessórios ao reagir aos turnos. O mesmo bot aparece em várias superfícies e a lista pode conter dezenas de avatares.

O [protocolo](../../../packages/phone-protocol/src/wire.ts) circula também fora do renderer. A [regra de compatibilidade](../../../CONTRIBUTING.md#changing-how-data-is-stored) exige leitura por N-1. O perfil salvo em [padrões de novos bots](../../../server/new-bot-defaults.ts) tem esquema estrito. Um ID novo em `mascotBody` nesse perfil invalidaria a configuração para leitores antigos.

## Decisão

### Catálogo e renderização

1. **Arte.** Manter a prancha, referências aprovadas e matrizes PNG em `artwork/avatars/estacao-ipe/`, fora dos artefatos de execução. Distribuir em `src/assets/bot-avatars/estacao-ipe/` os WebP de camadas e prévias independentes, manifestos JSON v1, expressões e movimentos. Separar a produção artística do build. O build lê recursos prontos.
2. **Contrato.** `collection.json` ordena famílias e variantes. Cada `character.json` define dimensões, peças com ID, pai, centro de articulação, posição, ordem de pintura e textura, além de limites de movimento. A variante referencia a base, acrescenta ou substitui peças e indica sua prévia e movimentos. Coordenadas normalizadas na prancha, origem superior esquerda, e ângulos em graus. Cada filho herda a transformação do pai. Validar a árvore, limites, referências, prévias e IDs antes de empacotar. Aceitar somente caminhos relativos internos e ações declarativas conhecidas.
3. **Distribuição.** Gerar um índice TypeScript ordenado de IDs em `packages/phone-protocol/src/` e reexportá-lo em `shared/`. Uma verificação no Vite e no build do servidor compara os manifestos ao índice versionado e falha se divergirem. O servidor e o protocolo dependem apenas dos dados puros. A cópia para o telefone segue o SHA de `SOURCE`. Conferir o build direto do Vite usado pelo CI e Docker.
4. **Motor.** Em `src/lib/ipe-motion/`, calcular poses em TypeScript a partir do estado, hora de início, tempo, semente do bot, olhar, variante e preferência de movimento. Desenhar em Canvas 2D por hierarquia articulada, com sobreposição, perspectiva limitada e correção das regiões ocultas. Evitar deformar a ilustração inteira para simular articulações. O React controla montagem, foco, seleção e textos acessíveis.
5. **Ciclo de vida.** Usar um relógio por documento, cadência por superfície e visibilidade, e cache de texturas por versão e caminho. Compartilhar decodificação em curso, liberar referências ao desmontar e descartar respostas de uma seleção ultrapassada. Apresentar a prévia durante carga, falha de camada ou movimento desligado. Pausar em segundo plano e retomar no estado atual. Preferência de movimento por dispositivo, fora dos dados do bot.

### Dados e fronteiras

- O servidor possui a escolha. `avatarId` é um campo opcional aditivo do registro e de `WireBot`. Formato `colecao.familia.variacao`, segmentos em minúsculas com dígitos e hífens, até 40 caracteres no total. Aceitar gravação explícita somente de IDs cadastrados. Alterações seguem as permissões de aparência, validação anterior à mutação e publicação pelo frame `bot` após persistir. A seleção com `avatarCrop` é uma só alteração. Conservar enquadramento e anexos.
- Leitura usa ID conhecido, depois tabela imutável de correspondência dos IDs antigos para os três originais e por fim Luma Original para valor ausente ou desconhecido. Um ID futuro desconhecido é preservado nos dados durante edições alheias. A tabela independe da ordem de coleções futuras. Novos perfis usam a escolha ou o alocador da spec. Alocar dentro da mesma operação síncrona de criação de bot ou lote. Reexecutar a leitura nunca redistribui um bot.
- A API de padrões admite `newBotDefaults.profile.avatarId`. No disco, o adaptador de configuração separa essa chave em `newBotDefaultAvatarId` na raiz de `config.json` e a recompõe ao ler. Salvar ambas na mesma escrita atômica. Omissão preserva a escolha, limpeza explícita a remove e `useDefaults: false` ignora o padrão. N-1 conhece o formato interno antigo e tolera a chave extra na raiz. Preservar a política de padrões locais na restauração de workspace.
- Incluir o ID opcional nos fluxos de aparência de backup, manifesto, pacote, compartilhamento e bots vinculados. Respeitar o alcance de anexos de cada formato. Servidores antigos podem ignorar ou recusar o campo novo. Oferecer a gravação quando o servidor anunciar suporte no contrato de capacidades, e tratar falha como erro visível, sem confirmar uma escolha que o servidor não guardou.
- A interface consome os frames existentes de bot, atividade e pedidos. Deduplicar por espaço, bot, thread, turno e `eventId`. Em `turn.completed` conferir `ok`, motivo de parada, recusas e turno vigente. Manter o instante da conclusão válida na sessão por até dois segundos e controlar a repetição pelo turno encerrado. Um evento sem turno correlacionável, um terminal antigo, um replay ou o snapshot inicial não inicia uma festa. Limpar estado transitório ao trocar de espaço. O servidor não transmite quadros de animação.

### Detalhes de compatibilidade propostos na revisão

- O servidor anuncia `capabilities.ipeAvatars: 1` em `GET /api/health`. O cliente invalida essa informação ao mudar de conexão. Uma seleção rejeitada restaura o valor anterior no editor.
- Como `avatarCrop` também indica o modo mascote, guardar o último recorte de imagem em `lastImageCrop` opcional do registro e da projeção. O servidor deriva esse valor de `circle`, `rounded` ou `square` na transição para mascote. Uma edição de foto atualiza o valor e a remoção da foto limpa o recorte. Manter zoom e foco ligados à imagem.
- O servidor conhece paradas solicitadas em outros dispositivos e reexecuções de passos salvos. Acrescentar `completionSucceeded?: boolean` à projeção pública de `turn.completed` no frame existente. Calcular o sinal antes de limpar os marcadores de parada, preservando a ordem de emissão e o evento interno. Só o valor verdadeiro permite comemorar. O cliente ainda exige um turno vigente e suprime duplicatas e reenvios após reconexão.
- Um leitor anterior pode descartar o ID novo ao importar e reexportar um pacote portátil. Verificar separadamente a abertura do pacote por N-1 e a preservação do ID nos dados locais durante uma escrita alheia por N-1.

## Alternativas

- O contorno monocromático existente simplifica a troca de cor, mas perdeu detalhes essenciais na prova com a Luma.
- GIFs prontos reproduzem as cores e repetem um ciclo fixo. Interação e expressões independentes exigiriam novas sequências para cada combinação.
- WebGL ou modelos 3D permitem rotações mais amplas e exigem outro processo de produção. Canvas 2D atende à composição das artes disponíveis com as tecnologias atuais. O protótipo validará a qualidade das articulações e o custo com vários bots.

## Consequências

A base por família reduz duplicação. Reconstruir as partes ocultas e alinhar acessórios exige aprovação por família. A memória das imagens decodificadas e o tamanho do pacote precisam ser medidos. A leitura compatível de IDs antigos sobrevive à retirada das artes. O suporte a um novo tipo de movimento exige código. Coleções que usam o vocabulário existente entram por recursos declarativos. Este desenho usa as dependências atuais.

## Migração e verificação

A transição é aditiva e dispensa migração em lote. Provar com dados isolados a abertura N → N-1 → N, inclusive edição alheia no perfil e nos padrões, exportação e restauração. Validar a web móvel, o Electron (retirado no passo 6 da 2026-12-14-26), o protocolo sincronizado e artefatos sem acesso à internet. Inventariar consumidores e licenças antes da retirada do motor. Preservar atribuições aplicáveis, fixtures históricas e os elementos institucionais reservados à mudança 23. Ao aceitar a ADR, atualizar os charters no mesmo conjunto de mudanças, conforme o comportamento entrar em vigor.
