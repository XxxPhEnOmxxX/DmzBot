# Grilling — Trocar a identidade herdada do OpenMausBot (2026-12-10)

Pedido do usuário: “Prossiga com a próxima mudança”, depois da entrega da 2026-12-09-08.

Mudança: 2026-12-09-09. Relacionadas: 2026-12-09-10 (nuvem, contas, relay e workers) e 2026-12-09-11 (arquitetura multi-tenant e apps de celular próprios). O usuário aceitou todas as recomendações nas três rodadas. Na terceira, informou que o projeto não tem usuários nem instalações em produção, e as perguntas de compatibilidade foram refeitas (Q3′, Q10′, Q12).

## Fatos levantados

- **appId.** `com.openmausbot.app` aparece em 38 arquivos de código fora de `docs/`: `electron-builder.yml`, notificações, CUA, instalação de apps e o helper de fala do macOS. No Windows, o NSIS deriva do appId o GUID do instalador, então um appId novo instala outro app ao lado do antigo.
- **Protocolo.** `openmausbot://` (deep links do desktop, links de pareamento, companion, control-plane da Cloudflare) aparece em 187 arquivos de código. O link de pareamento é montado em `packages/phone-protocol/src/pairing-link.ts` e lido pelos apps Android e iOS do OpenMausBot.
- **Bonjour.** `_openmausbot._tcp` e o hostname mDNS `openmausbot-<hash>.local` estão em `companion/src/mdns.ts`, no `pairing-link` e em `NSBonjourServices` do macOS (11 arquivos).
- **Pacote.** `package.json` tem nome e CLI `openmausbot`; o Linux usa `executableName: openmausbot`; o companion é `@openmausbot/companion`, com bin `openmausbot-companion`.
- **productName.** `OpenMausBot` define a pasta `userData` do Electron, onde ficam `credentials.bin`, a conta da nuvem, o estado das janelas e o túnel do companion, e a pasta `/opt/OpenMausBot` no Linux. O diretório de dados do servidor é outro: `~/.openmausbot`, com as variáveis `OMB_*`.
- **macOS.** O bundle id é a chave das permissões de privacidade (microfone, acessibilidade, gravação de tela, lembretes).
- **Namespace de instalação.** `com.openmausbot.*` e `openmausbot-*` também nomeiam serviços do sistema (`com.openmausbot.serve`, `.sentinel`, `.server`, `openmausbot-server.service`, `~/.openmausbot-server`), rótulos de contêiner e VM (`com.openmausbot.vps`, `.local-vm`, `.workspace`…), partições do Electron, nomes `serverInfo` de MCPs, a fila da helper de fala e o pacote Kotlin `com.openmausbot.companion.ui`, gerado para o app Android: 99 arquivos, 224 ocorrências.
- **Tamanho do que ficou fora.** `~/.openmausbot`: 449 arquivos; `OMB_*`: 1.355; `OpenMausBot`: 982; `MausBot`: 1.625.
- **Comando.** `openmausbot` como comando aparece em cerca de 120 arquivos de runtime e em 6 textos por catálogo de idioma; o bundle interno é `dist-server/openmausbot.js`.
- **Catraca do upstream.** `scripts/testing/upstream-ref-ratchet.test.ts` atribui à 09 links de documentação e de suporte para `milind-soni/OpenMausBot` na interface, `APP_REPOSITORY`, o mantenedor do pacote Linux, dois links do instalador Podman, 4 textos por catálogo e dois comentários que citam issues upstream.
- **Produção.** O projeto não tem usuários nem instalações em produção (informado pelo usuário).
- **Varredura total.** `openmausbot` em qualquer caixa aparece em 2.145 arquivos, `MausBot` sem “Open” em 1.122 e `OMB_` em 1.696, inclusive em `apps/docs`, `docs/superpowers`, `connector`, `cloudflare`, `.github`, `third_party` e `relay`. O `NOTICE` atribui o código ao OpenMausBot, e a Apache 2.0 exige manter avisos de atribuição. Os domínios `*.openmausbot.com` (cerca de 370 ocorrências) servem nuvem, contas e relay.

## Decisões

| Q | Decisão |
| --- | --- |
| Q1 | Identificadores novos: appId `com.dmzbot.app`, protocolo `dmzbot://`, serviço Bonjour `_dmzbot._tcp` com hostname `dmzbot-<hash>.local`, pacote e CLI `dmzbot`, companion `@dmzbot/companion`. |
| Q2 | A 09 troca os quatro identificadores e os nomes técnicos derivados deles (`executableName`, pacotes deb/rpm/pacman, bin do CLI). `productName` e marca visível, o diretório `~/.openmausbot` e o prefixo `OMB_*` ficam fora e viram mudanças registradas como `aberta`. A pasta `userData` não muda. |
| Q3 | Sem migração automática. Substituída pela Q3′. |
| Q4 | Corte limpo: o app registra e aceita só `dmzbot://` e anuncia só `_dmzbot._tcp`, sem alias do protocolo antigo. Os apps de celular do OpenMausBot deixam de parear; os próprios ficam com a 11. |
| Q5 | Entram `packages/phone-protocol` e `companion/`. Ficam fora os workers da Cloudflare (`cloudflare/`, relay, broker) e o connector, que são da 10, e `apps/docs`. Uma catraca impede `openmausbot://`, `com.openmausbot` e `_openmausbot._tcp` no código de runtime. |
| Q6 | Substituída pela Q3′. |
| Q7 | O pacote expõe só o comando `dmzbot`, sem comando `openmausbot` de compatibilidade, inclusive nas mensagens de runtime como a de `server/browser/chrome/host-setup.ts`. |
| Q8 | `docs/` e os charters são atualizados onde citam comando, protocolo, appId ou Bonjour. `docs/history/`, as specs e planos antigos em `docs/superpowers/` e `apps/docs` ficam como estão. |
| Q9 | O perfil AppArmor acompanha o executável e vira `dmzbot-*`. `/opt/OpenMausBot` vem do `productName` e fica. |
| Q3′ | Não há instalações a preservar: sem migração, sem documentação de convivência com o app antigo nem de desinstalação, e sem nota sobre as permissões do macOS. A spec só registra que não há migração. |
| Q10′ | A 09 troca também serviços do sistema (`com.dmzbot.serve`, `.sentinel`, `.server`, `dmzbot-server.service`, `~/.dmzbot-server`), rótulos de contêiner e VM (`com.dmzbot.*`), partições do Electron, `serverInfo` dos MCPs e a fila da helper de fala, sem migração. O pacote Kotlin fica com a 11. A catraca barra `com.openmausbot` e `openmausbot://` em todo o runtime, fora o pacote Kotlin. |
| Q11 | Mudam o pacote npm, o comando `dmzbot` e os textos que mandam rodá-lo, nos 19 catálogos. Nomes internos de arquivo, como `dist-server/openmausbot.js`, ficam. |
| Q12 | Marca visível com `productName`, diretório `~/.openmausbot` e prefixo `OMB_*` viram três mudanças `aberta` separadas, pelo tamanho; todas sem migração. Substituída pela Q18. |
| Q14 | Pedido do usuário na rodada 4: “Eu quero tirar totalmente menções a OpenMouseBot desse repositório. Se necessário, não precisa ter testes para validar isso”. Contam `OpenMausBot`, `openmausbot` em qualquer forma (diretório, pacotes `@openmausbot/*`, mensagens internas, nomes de arquivo) e `MausBot`, trocados por `DmzBot` e `dmzbot`; `OMB_` vira `DMZ_`. |
| Q15 | Exceção: os avisos exigidos pela licença (`NOTICE`, textos de licença em `third_party/`, `enterprise/LICENSE`) continuam atribuindo o código ao OpenMausBot, e o `NOTICE` ganha a linha de obra derivada. `CLA.md`, acordo de contribuição do upstream, é removido. |
| Q16 | Os domínios `*.openmausbot.com` saem na 2026-12-09-10, que define o destino; a remoção total se completa com ela. |
| Q17 | Nenhum teste novo valida a remoção: a `identity-ratchet` sai do plano da 09. Testes existentes que afirmam nomes antigos são atualizados, e o gate continua obrigatório. |
| Q18 | A 09 roda como aprovada, sem a catraca. Depois, uma mudança única (2026-12-10-04) remove todas as menções restantes, no lugar das três da Q12, em fases: marca, diretório, `OMB_` → `DMZ_`, pacotes e nomes de arquivo, docs. O histórico do Git não é reescrito. |
| Q13 | Links de documentação e de suporte para o upstream, `APP_REPOSITORY`, o mantenedor do pacote Linux e os dois links do instalador Podman vão para a mudança de marca visível. Os dois comentários que citam issues upstream ficam, permitidos pelo `AGENTS.md`, e a catraca os atribui a citação de issue upstream. |

## Fora do escopo

- `productName`, nome exibido, marca nos textos e catálogos, links de documentação e suporte para o upstream, diretório `~/.openmausbot`, prefixo `OMB_*`, nomes internos de arquivo e pacotes do workspace fora o companion: todos na 2026-12-10-04.
- Pacote Kotlin `com.openmausbot.companion.ui` (2026-12-09-11).
- Workers da Cloudflare, relay, broker Composio e connector (2026-12-09-10).
- Apps de celular próprios e o pareamento com eles (2026-12-09-11).
- Site `apps/docs`, `docs/history/` e specs e planos antigos em `docs/superpowers/`.

## Confirmação

2026-12-10: “Confirmo” (rodadas 1 e 2); “Aceito todas” (rodada 3: Q3′, Q10′, Q11, Q12) “Sim” (Q13) e “Aceito todas” (rodada 4: Q14 a Q18).
