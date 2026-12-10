# Spec — Trocar a identidade herdada do OpenMausBot

Mudança 2026-12-09-09 (feature, Distribuição e operação). Decisões: [grilling](../../../../.superpowers/sdd/2026-12-09-09-trocar-identidade/grilling.md).

## Objetivo e experiência

O DmzBot ainda se identifica ao sistema operacional, à rede local e ao gerenciador de pacotes como o OpenMausBot. Por isso, um build do DmzBot disputa o registro de app, o protocolo de links e o serviço de descoberta com uma instalação do OpenMausBot na mesma máquina ou rede, e os apps de celular do OpenMausBot pareiam com ele.

Resultado observável: um build do DmzBot instala como app próprio (`com.dmzbot.app`), abre só links `dmzbot://`, anuncia só `_dmzbot._tcp`, instala por npm como `dmzbot` e roda com o comando `dmzbot`. Os serviços, contêineres e partições que ele cria levam o nome `dmzbot`.

## Escopo

Incluído:

| Identificador | Antes | Depois |
| --- | --- | --- |
| appId e derivados | `com.openmausbot.app`, `.desktop`, `.speech-helper`, `.localapp.<id>` | `com.dmzbot.app`, `.desktop`, `.speech-helper`, `.localapp.<id>` |
| Protocolo | `openmausbot://` | `dmzbot://` |
| Bonjour e mDNS | `_openmausbot._tcp`, `openmausbot-<hash>.local` | `_dmzbot._tcp`, `dmzbot-<hash>.local` |
| Pacote npm e comando | `openmausbot` | `dmzbot` |
| Executável e pacotes Linux | `openmausbot` | `dmzbot` |
| Perfil AppArmor do navegador | `openmausbot-browser` | `dmzbot-browser` |
| Companion | `@openmausbot/companion`, bin `openmausbot-companion` | `@dmzbot/companion`, bin `dmzbot-companion` |
| Serviços do sistema | `com.openmausbot.serve`, `.sentinel`, `.server`, `openmausbot-server.service`, `~/.openmausbot-server` | `com.dmzbot.serve`, `.sentinel`, `.server`, `dmzbot-server.service`, `~/.dmzbot-server` |
| Rótulos de contêiner e VM | `com.openmausbot.<rótulo>` | `com.dmzbot.<rótulo>` |
| Partições do Electron | `openmausbot-desktop-viewer`, `openmausbot-desktop-workspace-*` | `dmzbot-desktop-viewer`, `dmzbot-desktop-workspace-*` |
| `serverInfo` dos MCPs e fila da helper de fala | `openmausbot-<nome>`, `com.openmausbot.speech.endpoint` | `dmzbot-<nome>`, `com.dmzbot.speech.endpoint` |

Excluído:

- Vão para a 2026-12-10-04, que remove as menções restantes ao OpenMausBot: `productName`, nome exibido, marca nos textos e catálogos, links de documentação e suporte para o upstream, diretório `~/.openmausbot`, prefixo `OMB_*`, nomes internos de arquivo (`dist-server/openmausbot.js`, `/opt/openmausbot-browser`) e os outros pacotes do workspace.
- Workers da Cloudflare, relay, broker e connector ficam com a 2026-12-09-10. O pacote Kotlin `com.openmausbot.companion.ui` e os apps de celular ficam com a 2026-12-09-11.
- `apps/docs`, `docs/history/` e specs e planos antigos em `docs/superpowers/`.

Restrição: corte limpo, sem alias para o protocolo, o serviço Bonjour ou o comando antigos.

## Design

- **Troca direta.** Cada literal é trocado onde está, sem constante central nova: o desktop empacotado não leva `shared/`, e cada identificador já mora num ponto de definição por camada (`electron-builder.yml`, `electron/app-install/names.mjs`, `packages/phone-protocol/src/pairing-link.ts`, `companion/src/mdns.ts`, `server/service-unit.ts`, `server/container-computer.ts`, `server/vps-computer.ts`, `electron/server-install-plan.mjs`, `scripts/build-npm-package.mjs`). Os demais usos seguem esses pontos.
- **Protocolo.** O desktop registra `dmzbot` em `electron-builder.yml` (`protocols.schemes`) e aceita só esse esquema em `electron/app-link.mjs`, `chat-link.mjs`, `team-join.mjs`, `cloud-entry.mjs`, `organization-entry.mjs`, `server-address.mjs` e `talk-main.mjs`. A interface e o servidor geram e reconhecem links `dmzbot://` (`src/lib/thread-refs.ts`, `shared/settings-link.ts`, `shared/use-my-computer.ts`, `src/pair/PairPage.tsx`). O patch do electron-updater vendorizado (`scripts/patch-organization-updater.mjs`, `electron/vendor/electron-updater.cjs`) filtra `dmzbot://organization`.
- **Pareamento.** `packages/phone-protocol/src/pairing-link.ts` e `pairing-code.ts` montam `dmzbot://pair`. O companion anuncia `_dmzbot._tcp` com host `dmzbot-<hash>.local`, e `src/lib/companion-pairing.ts` e `electron/main.mjs` usam o mesmo nome. O relay `relayN.openmausbot.com` aceito pelo link é da 10 e não muda.
- **Comando.** Todo texto de runtime que manda rodar `openmausbot <subcomando>` passa a dizer `dmzbot <subcomando>`, nos 19 catálogos de idioma e em `source-hashes.json` quando a chave tiver hash. A troca vale só para o comando e o pacote. Ficam como estão `.openmausbot` (diretório), `@openmausbot/*` fora o companion, `openmausbot:<tipo>` (mensagens internas) e os nomes internos de arquivo.
- **Sem dados novos, eventos ou contratos HTTP.** O formato do link de pareamento só muda de esquema.

## Segurança e operação

- Não há migração, porque não há instalações. Um serviço, contêiner ou partição criado por um build anterior fica órfão; isso é aceito.
- Os apps de celular do OpenMausBot deixam de parear com o DmzBot.
- O macOS trata o app como novo e pede de novo as permissões de privacidade.

## Verificação e mudança

Critérios de aceite:

1. Uma busca, sem teste novo (Q17), sobre os arquivos versionados fora de `docs/`, `apps/docs/`, `cloudflare/`, `connector/`, `relay/` e `.superpowers/`, não encontra `com.openmausbot`, `openmausbot://`, `_openmausbot._tcp` nem `openmausbot-<hash>.local`. A única exceção é o pacote Kotlin em `scripts/gen-carved-bodies.ts` e `scripts/gen-mascot-bodies.ts`. A busca também não encontra `"name": "openmausbot"` em `package.json`, `bin: { openmausbot` em `scripts/build-npm-package.mjs`, nem `executableName: openmausbot`.
2. Os testes de cada ponto de definição afirmam o nome novo: o builder do link de pareamento, o mDNS do companion, as unidades de serviço, os rótulos de contêiner, os nomes de instalação de app, o pacote npm e o perfil AppArmor.
3. `pnpm lint`, `pnpm typecheck`, `pnpm i18n:check` e o gate inteiro (`pnpm test`, `pnpm build`, CI agregador) passam, com as falhas anteriores classificadas como na 04.
4. `scripts/testing/upstream-ref-ratchet.test.ts` passa a atribuir as entradas antigas da 09 à 2026-12-10-04 e os dois comentários a citação de issue upstream.

Documentação: `docs/` (fora de `history/` e `superpowers/`) passa a citar os nomes novos onde cita comando, protocolo, appId, Bonjour, serviços ou rótulos. Os charters de Distribuição e operação, Interface e desktop, Integrações e serviços auxiliares e Provedores e ferramentas são atualizados onde citam esses nomes. Nenhuma ADR, porque a decisão vale só para esta troca.
