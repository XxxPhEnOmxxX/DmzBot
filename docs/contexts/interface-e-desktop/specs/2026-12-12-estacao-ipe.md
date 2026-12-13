# Estação Ipê — Avatares ilustrados dos bots

**Mudança 2026-12-12-19 · Especificação aprovada em 12/12/2026**

[Decisões Q1–Q68](../../../../.superpowers/sdd/2026-12-12-19-estacao-ipe/grilling.md) · [ADR 0007 aceita](../../../architecture/decisions/0007-ipe-motion.md) · [Plano](../plans/2026-12-12-estacao-ipe.md)

## Objetivo e experiência

Quem cria ou edita um bot identifica o personagem pela silhueta, rosto, cores e adereços da prancha Estação Ipê. O motor atual reduz a Luma a uma silhueta azul com rosto genérico. O Ipê Motion anima as peças da ilustração e mantém a identidade em repouso e durante o trabalho. A referência aprovada é a Luma colorida. A primeira entrega para avaliação será a Luma original em movimento.

| Família | Seis opções na ordem do seletor |
| --- | --- |
| Luma · coruja | Original, Escuta, Mestra, Flor, Lua, Lente |
| Joca · joão-de-barro | Original, Obra, Correio, Chef, Broto, Festa |
| Lupi · lobo-guará | Original, Farol, Trilha, Piloto, Maré, Neve |

## Escopo

A entrega cobre o aplicativo Electron e a interface web em computadores e celulares, inclusive a web instalada na tela inicial. Em 12/12/2026 o usuário esclareceu a Q10 com “Não temos app ainda”. O protocolo compartilhado e o Companion continuam compatíveis. A validação móvel usa a [interface web](../../../phone-web-app.md).

Substituir todo o catálogo nativo dos bots. Preservar envio, geração de imagens, GIFs, anexos, recorte, zoom, foco e cor de identificação. A mudança 20 tratará das ilustrações institucionais. Edição livre de acessórios, sons, pacotes externos, apps nativos móveis e exclusão de dados ficam fora da 19.

## Design

### Arte e movimento

Cada família tem uma base articulada com regiões ocultas reconstruídas. Cada variação herda essa base e pode substituir partes ou anexar acessórios. O headset acompanha a cabeça e os óculos ficam alinhados aos olhos. Modelar os movimentos individuais descritos na Q18. A Luma abre as asas, o Joca salta duas vezes e o Lupi abana a cauda ao comemorar.

O editor interno de desenvolvimento permite inspecionar camadas, articulações, velocidade, tamanhos, temas, estados e carga. Uma pose fixa reprodutível serve à comparação com a arte aprovada. Comparar também os extremos de rotação e o retorno ao repouso. Reprovar lacunas, cortes, articulações soltas, mudança de paleta, adereço perdido ou distorção de rosto. A composição inclui sombras próprias, fundo transparente e traços legíveis a 32 px.

### Escolha, persistência e compatibilidade

O perfil usa o campo opcional `avatarId`, com IDs como `estacao-ipe.luma.escuta`. A seleção explícita de uma variação ativa `avatarCrop: "mascot"` na mesma atualização. O usuário pode voltar à imagem guardada. Nos modos de imagem, valerá o enquadramento salvo. Se a imagem falhar, aplicar o tratamento de erro de imagem já existente. A prévia artística da Q41 cobre falhas do renderizador.

A criação respeita a escolha explícita e depois o padrão salvo, se habilitado. Na distribuição automática, usar a ordem da tabela e escolher a opção menos usada entre bots locais ativos com mascote visível, desempatando pela ordem do catálogo. O primeiro recebe Luma Original. Uma criação em lote considera os membros anteriores do lote. Reabrir o bot ou alterar sua cor mantém a escolha.

Ler perfis e backups antigos de forma determinística. Preservar dados legados e imagens próprias. O comportamento de leitura, os limites de escrita, os padrões de configuração e a compatibilidade com a versão anterior seguem a ADR 0007.

### Atividade

O cliente combina estado do bot, pedidos pendentes, conectividade e eventos existentes do turno. Uma instância controla a atividade de cada bot no espaço conectado. As representações visíveis consomem o mesmo início de comemoração. A prioridade, da maior para a menor, é erro ou bloqueio, autorização, trabalho, pensamento, espera, comemoração, interação e repouso. Um pedido resolvido perde prioridade imediatamente.

- Somente uma conclusão bem-sucedida e atual pode iniciar uma comemoração de 1,5 a 2 s. Interrupção, falha, limite atingido, recusa, reconexão e troca de ocupado para livre por si só ficam sem comemoração.
- Em repouso, alternar respiração, piscadas e olhares em tempos próprios de cada bot. Aproximação move olhos e cabeça, afastamento retorna suavemente à pose, e clique ou toque dá uma reação curta sem consumir a ação do controle.
- Usar as dez expressões automáticas da Q19. Manter os indicadores textuais de erro, autorização e atividade. A desconexão reduz o movimento e dá aparência sonolenta.

## Interfaces e UX

Nos editores de criação, padrões e perfil, oferecer **Coleção**, **Gerar** e **Enviar** conforme as capacidades da superfície. Em Coleção, mostrar uma prévia, as três famílias e as seis variações da família em foco. Navegar entre famílias só muda a prévia. Escolher uma variação segue a regra de gravação do editor. Indicar seleção, foco de teclado e nome acessível, por exemplo “Luma Escuta”. Preservar os nomes oficiais em todos os idiomas e traduzir os controles. Exibir o seletor de coleções quando houver duas ou mais.

Omitir sugestões de função, escolha manual de expressão, materiais, formas e tonalidades do mascote. A cor do bot continua disponível separadamente. Usar grade que se reorganize sem rolagem horizontal, com navegação por teclado e toque. Avatares decorativos ficam fora da leitura assistiva. Conferir Marinho e Marfim em larguras de 390 e 1440 px.

| Superfície | Movimento e meta de atualização |
| --- | --- |
| Perfil, editor e conversa ativa | Até 60 FPS em interação, 30 em atividade e 12–15 em repouso |
| Lista e fixados | Reduzir detalhes, até 30 FPS em atividade e 12–15 em repouso |
| Mapa e miniaturas secundárias | Simplificar efeitos e limitar a 12 FPS |
| Histórico, item fora da tela, janela minimizada | Imagem estática no histórico e zero quadros de animação para itens suspensos |

A preferência global local oferece Completa, Reduzida e Desativada. Usar o nível mais restritivo entre a escolha e a redução de movimento do sistema. Em Reduzida, comunicar o estado com poses e transições curtas, sem perseguição do ponteiro, saltos nem partículas. Em Desativada, exibir a prévia estática. Os limites da tabela são metas de medição para a animação completa.

## Segurança e operação

Distribuir o catálogo com o app e o servidor web. As artes funcionam sem acesso à internet com o host local disponível. O build recusa IDs repetidos, ciclos, caminhos externos, recursos ausentes e valores inválidos. Somente arquivos declarados entram no pacote. O cache compartilha recursos decodificados, suspende itens invisíveis e libera referências na desmontagem. Uma falha de camada mostra a prévia independente da mesma variação. A instrumentação de desempenho é local à página de desenvolvimento e usa dados sintéticos.

## Verificação e mudança

1. Apresentar página interativa, imagens e vídeo da Luma. Demonstrar olhos, asas, respiração, articulações, apontador, expressões, estados e movimento reduzido. A aprovação desta etapa precede as 17 artes seguintes.
2. Obter aprovação de Joca e Lupi originais, depois das cinco variações de cada família. Validar as 18 composições em poses fixas, cada acessório e a prévia de emergência.
3. Demonstrar seleção persistente, composição após recarga, criação concorrente, repetição de eventos, troca de perfil, backup e leitura pela versão anterior. Medir tempo de quadro, memória, processamento e resposta da interface com 1, 10, 18, 50 e 100 avatares. Registrar aparelho, navegador, tamanho da tela e comparação com a cena estática.
4. Inventariar os arquivos a remover, validar consumidores e licenças, substituir a cobertura e retirar o motor antigo após os marcos visuais. Conferir o pacote final e as superfícies novamente. Atualizar os charters afetados ao aceitar a ADR e aplicar a mudança.
5. Entregar guia de criação, evidências e relatório. Manter o PR em rascunho até a autorização visual final do usuário e o gate local verde. Depois executar o CI completo. O agente faz o merge quando cumprir todos os requisitos da [ADR 0006](../../../architecture/decisions/0006-merge-pelo-agente.md).
