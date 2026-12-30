// What each person sees and changes of a bot's configuration, one row per line of the matrix in the spec of 2026-12-27-87,
// and where the Studio shows it. Data alone: the parity test asks the real routes, and the Studio's tests ask the screen.
import type { Permission } from "../../shared/identity/permissions.ts";

/** Who a person is to the bot. `connectors` sees it and holds `connectors.manage`; `operator` sees it and operates it;
 * `personal-owner` is asked about their own DmzBot, everyone else about one shared bot. */
export const PROFILES = ["owner", "manager", "responsible", "editor", "chatter", "viewer", "connectors", "operator", "personal-owner"] as const;
export type Profile = (typeof PROFILES)[number];

/** `{name}` in a path or a body is filled in by who runs the call. */
export interface Call {
  method: string;
  path: string;
  body?: unknown;
  /** The bot's fields in the list of bots, instead of the answer's status. */
  fields?: readonly string[];
  /** The list in the answer that has to hold `id`. */
  list?: { key: string; id: string };
  /** Statuses that say the person was let in and only the example was not good enough. */
  passes?: readonly number[];
  /** Statuses that say this bot has nothing of the kind, besides 401, 403 and 404. */
  refuses?: readonly number[];
  /** What the call uses up: a new one is made for each person it lets in. */
  fresh?: string;
}

export interface ConfigRow {
  id: string;
  section: string;
  /** The row as the spec names it. */
  title: string;
  /** null while nobody has asked the route: no screen of the row starts before. */
  sees: readonly Profile[] | null;
  changes: readonly Profile[] | null;
  /** The permission `changes` asks for besides, and the one `sees` does. */
  needs?: Permission;
  readNeeds?: Permission;
  read?: Call;
  write?: readonly Call[];
  /** Why no call here proves the row. */
  unproved?: string;
  place: { node?: string; block?: string; modal?: string };
  mode?: "advanced" | "simple";
}

const EVERYONE = PROFILES;
const MANAGES = ["manager", "responsible"] as const;
/** The owner and who manages the bot. */
const SETS_UP = ["owner", ...MANAGES, "personal-owner"] as const;
const EDITS = [...SETS_UP, "editor"] as const;
/** Who may use the bot or change its look. */
const WORKS_WITH = [...EDITS, "chatter"] as const;
/** Who has a conversation with it: managing a bot opens none. */
const CHATTING = ["owner", "responsible", "editor", "chatter", "personal-owner"] as const;
/** What a person's own DmzBot never has. */
const SHARED = PROFILES.filter((profile) => profile !== "personal-owner");
/** Who is sent what the bot is set up with, where a person's own DmzBot has none of it. */
const SHARED_EDITS = EDITS.filter((profile) => profile !== "personal-owner");
const BOT_OWNERS = ["owner", ...MANAGES] as const;

const call = (method: string, path: string, body: unknown = {}, more: Pick<Call, "passes" | "refuses" | "fresh"> = {}): Call => ({ method, path, body, ...more });
const get = (path: string, refuses?: readonly number[]): Call => ({ method: "GET", path, ...(refuses ? { refuses } : {}) });
const field = (...fields: string[]): Call => ({ method: "GET", path: "/api/bots", fields });
const lists = (path: string, key: string, id: string): Call => ({ method: "GET", path, list: { key, id } });
const patch = (body: Record<string, unknown>): Call => call("PATCH", "/api/bots/{bot}", body);

export const CONFIG_MATRIX: readonly ConfigRow[] = [
  // 1. Resumo (`overview`, avançado)
  { id: "overview.missing", section: "Resumo", title: "Ideias e passos pendentes, com atalho à seção", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/overview"), place: { block: "missing" } },
  { id: "overview.setup", section: "Resumo", title: "“Configurar com o bot” (`/setup`), se coordena e está livre", sees: EVERYONE, changes: CHATTING, write: [call("POST", "/api/bots/{bot}/setup-request", { threadId: "{thread}" }, { passes: [400, 409, 422] })], unproved: "o comando aparece a quem vê o bot; a rota só diz quem o usa", place: { block: "missing" } },
  { id: "overview.facts", section: "Resumo", title: "Quem é, o que faz, o que alcança, o que não fará", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/overview"), place: { block: "who" } },
  { id: "overview.prompt", section: "Resumo", title: "Prévia do prompt por partes, com tamanho", mode: "advanced", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/system-prompt"), place: { block: "who", modal: "prompt" } },
  { id: "overview.recent", section: "Resumo", title: "Mudanças recentes", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/history?limit=100"), place: { block: "done" } },
  // 2. Identidade (`identity`)
  { id: "identity.avatar", section: "Identidade", title: "Avatar: coleção, cor, imagem, enquadramento", sees: EVERYONE, changes: WORKS_WITH, read: field("color"), write: [patch({ color: "blue" })], place: { block: "top", modal: "avatar" } },
  { id: "identity.picture", section: "Identidade", title: "Gerar imagem", sees: SETS_UP, changes: SETS_UP, write: [call("POST", "/api/bots/{bot}/avatar/generate", { prompt: "a crate" }, { passes: [400, 409, 422, 502, 503] })], unproved: "o botão aparece a quem a rota deixa gerar", place: { block: "top", modal: "avatar" } },
  { id: "identity.name", section: "Identidade", title: "Nome, cargo", sees: EVERYONE, changes: EDITS, read: field("name", "title"), write: [patch({ title: "Compras" })], place: { block: "top" } },
  { id: "identity.description", section: "Identidade", title: "Descrição, com contador", sees: EVERYONE, changes: EDITS, read: field("description"), write: [patch({ description: "Cota precos" })], place: { block: "who" } },
  { id: "identity.package", section: "Identidade", title: "Origem do pacote e aviso de retirado", sees: EVERYONE, changes: [], unproved: "o pacote vem no bot, com os campos que a lista já manda", place: { block: "who" } },
  { id: "identity.hide-own", section: "Identidade", title: "Esconder o DmzBot", sees: ["personal-owner"], changes: ["personal-owner"], read: field("sidebarHidden"), write: [call("PATCH", "/api/bots/{bot}", { sidebarHidden: true }, { refuses: [400] })], place: { block: "menu" } },
  { id: "identity.random-names", section: "Identidade", title: "Nomes aleatórios, no rascunho de bot novo", sees: [], changes: [], unproved: "fica na criação de bot (89)", place: {} },
  // 3. Instruções (`soul`)
  { id: "soul.text", section: "Instruções", title: "Texto das instruções", sees: EDITS, changes: EDITS, read: field("soul"), write: [patch({ soul: "Compare tres fornecedores." })], place: { block: "who", modal: "instructions" } },
  { id: "soul.file", section: "Instruções", title: "Aviso de arquivo mudado fora, aplicar ou descartar", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/soul"), write: [call("POST", "/api/bots/{bot}/soul/discard-file", { fileText: "x" }, { passes: [409] })], place: { block: "who", modal: "instructions" } },
  { id: "soul.changes", section: "Instruções", title: "Mudanças com desfazer (simples)", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/history?view=changes&limit=20"), write: [call("POST", "/api/bots/{bot}/history/rollback", { id: "none", expectedRevision: "none" }, { passes: [400, 409] })], place: { block: "who", modal: "instructions" } },
  { id: "soul.reply-style", section: "Instruções", title: "Estilo de resposta", sees: EVERYONE, changes: EDITS, read: field("replyStyle"), write: [patch({ replyStyle: "conversational" })], place: { block: "who" } },
  // 4. Skills (`skills`)
  { id: "skills.list", section: "Skills", title: "Lista com origem e quando é usada", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/skills"), place: { node: "skills" } },
  { id: "skills.switch", section: "Skills", title: "Ligar e desligar", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), write: [call("PATCH", "/api/bots/{bot}/skills/{skill}", { enabled: true })], place: { node: "skills" } },
  { id: "skills.restore", section: "Skills", title: "Trazer de volta uma arquivada por falta de uso", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), write: [call("POST", "/api/bots/{bot}/skills/{skill}/restore", {})], place: { node: "skills" } },
  { id: "skills.library-switch", section: "Skills", title: "Da biblioteca, em que a chave muda todos os bots", sees: SETS_UP, changes: EVERYONE, needs: "server.manage", read: get("/api/bots/{bot}/skills"), write: [call("PATCH", "/api/skills-library/{librarySkill}", { enabled: true })], place: { node: "skills" } },
  { id: "skills.group-out", section: "Skills", title: "Tirar deste bot a que veio do setor", sees: SETS_UP, changes: BOT_OWNERS, read: get("/api/bots/{bot}/skills"), write: [call("DELETE", "/api/bots/{bot}/skills-library/{groupSkill}", {}, { fresh: "groupSkill" })], place: { node: "skills" } },
  { id: "skills.review", section: "Skills", title: "Rever o texto antes de ligar", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills/{skill}"), write: [call("PATCH", "/api/bots/{bot}/skills/{skill}", { enabled: true })], place: { node: "skills" } },
  { id: "skills.text", section: "Skills", title: "Ver texto; avisos da varredura; fonte sumida; aguardando revisão", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/skills/{skill}"), place: { node: "skills" } },
  { id: "skills.every-bot", section: "Skills", title: "Pôr em todos os bots", sees: SETS_UP, changes: ["owner", "personal-owner"], read: get("/api/bots/{bot}/skills"), write: [call("POST", "/api/bots/{bot}/skills/{skill}/all-bots")], place: { node: "skills" } },
  { id: "skills.remove", section: "Skills", title: "Remover deste", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), write: [call("DELETE", "/api/bots/{bot}/skills/{looseSkill}", {}, { fresh: "looseSkill" })], place: { node: "skills" } },
  { id: "skills.remove-every-bot", section: "Skills", title: "Remover de todos os bots", sees: SETS_UP, changes: ["manager"], read: get("/api/bots/{bot}/skills"), write: [call("DELETE", "/api/bots/{bot}/skills/{looseSkill}?scope=all-bots", {}, { fresh: "looseSkill", passes: [409] })], place: { node: "skills" } },
  { id: "skills.add", section: "Skills", title: "Adicionar da biblioteca; importar por endereço", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), write: [call("PUT", "/api/bots/{bot}/skills-library", { skills: ["{librarySkill}"] }), call("POST", "/api/bots/{bot}/skills", { source: "" }, { passes: [400] })], place: { node: "skills", modal: "add-skill" } },
  { id: "skills.command", section: "Skills", title: "Escrever comando", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), write: [call("POST", "/api/bots/{bot}/skill-template", { name: "{command}", description: "Confere.", source: "written", text: "---\nname: {command}\ndescription: Confere.\n---\nConfira.\n", enabled: true }, { fresh: "command" })], place: { node: "skills", modal: "add-skill" } },
  { id: "skills.organization", section: "Skills", title: "Skills da organização", sees: EVERYONE, changes: EVERYONE, needs: "server.manage", readNeeds: "server.manage", read: get("/api/skills-library"), write: [call("PATCH", "/api/skills-library/{librarySkill}", { enabled: true })], place: { node: "skills", modal: "add-skill" } },
  { id: "skills.workflows", section: "Skills", title: "Fluxos salvos (`skillBurger`) e “procurar skills” (simples)", sees: EVERYONE, changes: ["manager"], read: get("/api/skill-burgers"), write: [call("DELETE", "/api/skill-burgers/{workflow}?sha256={workflowSha}", {}, { fresh: "workflow" })], place: { node: "skills" } },
  { id: "skills.native", section: "Skills", title: "Nativas e do projeto", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/skills"), unproved: "a chave é a mesma rota de \"Ligar e desligar\"; o motor falso não traz skill nativa", place: { node: "skills" } },
  // 5. Memória (`memory`)
  { id: "memory.files", section: "Memória", title: "Arquivos: principal, tópicos, diário", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/memory"), place: { node: "memory" } },
  { id: "memory.read", section: "Memória", title: "Ler", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/memory/file?path=MEMORY.md"), place: { node: "memory" } },
  { id: "memory.edit", section: "Memória", title: "Editar, com conflito, descartar e rascunho", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/memory"), write: [call("PUT", "/api/bots/{bot}/memory/file", { path: "MEMORY.md", text: "Prazo: cinco dias." })], place: { node: "memory", modal: "memory" } },
  { id: "memory.topics", section: "Memória", title: "Criar e apagar tópico; apagar diário", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/memory"), write: [call("PUT", "/api/bots/{bot}/memory/file", { path: "memory/prazos.md", text: "Cinco dias." }), call("DELETE", "/api/bots/{bot}/memory/file?path={topic}", {}, { fresh: "topic" })], place: { node: "memory" } },
  { id: "memory.journal", section: "Memória", title: "Histórico, diferença e desfazer", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/memory/journal?limit=20"), write: [call("POST", "/api/bots/{bot}/memory/journal/{entry}/revert", {}, { fresh: "entry" })], place: { node: "memory", modal: "memory" } },
  { id: "memory.thread-notes", section: "Memória", title: "Notas desta conversa", sees: CHATTING, changes: CHATTING, read: get("/api/bots/{bot}/memory/thread/{thread}"), write: [call("PUT", "/api/bots/{bot}/memory/thread/{thread}", { text: "Falta o orcamento." })], place: { node: "memory" } },
  { id: "memory.mine", section: "Memória", title: "Suas notas sobre este bot, com histórico", sees: EVERYONE, changes: [...CHATTING, "manager"], read: get("/api/bots/{bot}/memory/mine"), write: [call("PUT", "/api/bots/{bot}/memory/mine/file", { path: "MEMORY.md", text: "Prefiro respostas curtas." }), call("POST", "/api/bots/{bot}/memory/mine/journal/{ownEntry}/revert", {}, { fresh: "ownEntry" }), call("POST", "/api/bots/{bot}/memory/mine/tidy")], place: { node: "memory" } },
  { id: "memory.capacity", section: "Memória", title: "Capacidade; aviso de bot pesado", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/memory/capacity"), place: { node: "memory" } },
  { id: "memory.on", section: "Memória", title: "Ligar memória", sees: EVERYONE, changes: SETS_UP, read: field("memoryEnabled"), write: [patch({ memoryEnabled: true })], place: { node: "memory" } },
  { id: "memory.upkeep", section: "Memória", title: "Manutenção, “arrumar agora”, última vez", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/memory/upkeep"), write: [patch({ memoryUpkeep: true }), call("POST", "/api/bots/{bot}/memory/tidy")], place: { node: "memory" } },
  { id: "memory.learn-me", section: "Memória", title: "Aprender sobre mim", mode: "advanced", sees: EVERYONE, changes: SETS_UP, read: field("memoryLearnAboutMe"), write: [patch({ memoryLearnAboutMe: true })], place: { node: "memory" } },
  { id: "memory.learn-rooms", section: "Memória", title: "Aprender com salas (vale para o servidor todo)", sees: EVERYONE, changes: EVERYONE, needs: "server.manage", read: get("/api/config"), write: [call("PATCH", "/api/config", { features: { roomMemoryCapture: false } })], place: { node: "memory" } },
  { id: "memory.model", section: "Memória", title: "Modelo da memória", mode: "advanced", sees: SETS_UP, changes: MANAGES, read: get("/api/bots/{bot}/memory/upkeep"), write: [patch({ memoryModel: null })], place: { node: "memory" } },
  { id: "memory.lending", section: "Memória", title: "Rever memória emprestada", sees: [], changes: [], unproved: "só existe onde um serviço de fora hospeda o servidor; aqui a rota não está montada e a faixa não aparece", place: { node: "memory" } },
  { id: "memory.location", section: "Memória", title: "Caminho, com copiar", sees: SETS_UP, changes: [], read: get("/api/bots/{bot}/memory"), place: { node: "memory" } },
  // 6. Biblioteca (`library`)
  { id: "library.items", section: "Biblioteca", title: "Páginas, apps e arquivos, 20 por grupo e “mostrar tudo”", sees: EVERYONE, changes: [], read: get("/api/bots/{bot}/library"), place: { block: "done", modal: "library" } },
  { id: "library.message", section: "Biblioteca", title: "Ir à mensagem; não compartilhados", sees: EVERYONE, changes: [], read: get("/api/bots/{bot}/library"), place: { block: "done", modal: "library" } },
  { id: "library.every-bot", section: "Biblioteca", title: "De todos os bots (simples)", sees: EVERYONE, changes: [], read: get("/api/bots"), place: { block: "done", modal: "library" } },
  // 7. Rotinas (`routines`)
  { id: "routines.list", section: "Rotinas", title: "Lista, estado, contagem, erro, retidas", sees: ["manager", "responsible", "chatter", "personal-owner"], changes: [], read: lists("/api/routines", "routines", "{routine}"), place: { node: "routines" } },
  { id: "routines.switch", section: "Rotinas", title: "Ligar (com mandato) e desligar", sees: ["manager", "responsible", "chatter", "personal-owner"], changes: ["manager", "responsible", "chatter", "personal-owner"], needs: "routines.create", read: lists("/api/routines", "routines", "{routine}"), write: [call("PATCH", "/api/routines/{routine}", { enabled: false }), call("PATCH", "/api/routines/{routine}", { enabled: true })], place: { node: "routines" } },
  { id: "routines.edit", section: "Rotinas", title: "Criar e editar", sees: ["manager", "responsible", "chatter", "personal-owner"], changes: ["manager", "responsible", "chatter", "personal-owner"], needs: "routines.create", read: lists("/api/routines", "routines", "{routine}"), write: [call("PATCH", "/api/routines/{routine}", { prompt: "Confira os prazos." })], place: { node: "routines", modal: "routine" } },
  { id: "routines.runs", section: "Rotinas", title: "Registros de execução", sees: ["chatter", "personal-owner"], changes: [], read: lists("/api/routines", "runs", "{run}"), place: { node: "routines" } },
  { id: "routines.calendar", section: "Rotinas", title: "Abrir calendário", sees: ["manager", "responsible", "chatter", "personal-owner"], changes: [], read: lists("/api/routines", "routines", "{routine}"), place: { node: "routines" } },
  // 8. Acesso (`access`)
  { id: "access.where", section: "Acesso", title: "Onde trabalha: automático, navegador, nuvem, desligado", sees: EVERYONE, changes: MANAGES, needs: "bots.trust", write: [patch({ computer: null })], unproved: "quem vê o bot recebe onde ele trabalha; automático é a falta do campo", place: { block: "where" } },
  { id: "access.cloud", section: "Acesso", title: "Tipo de nuvem, servidor VPS, ligar sozinho", sees: SHARED, changes: MANAGES, needs: "bots.trust", read: field("autoStartVps"), write: [patch({ autoStartVps: false })], place: { block: "where", modal: "server" } },
  { id: "access.open-computer", section: "Acesso", title: "Abrir o computador; usando agora; última tela", sees: CHATTING, changes: WORKS_WITH, needs: "bots.trust", write: [call("POST", "/api/bots/{bot}/computer/control", { action: "take" }, { passes: [400, 409, 503] })], unproved: "a última tela vem das mensagens da conversa, e usando agora, da tarefa: o motor falso não abre computador", place: { block: "where" } },
  { id: "access.folder", section: "Acesso", title: "Pasta de trabalho; “fixada em outra”", sees: SHARED_EDITS, changes: MANAGES, needs: "bots.trust", read: field("cwd"), write: [patch({ cwd: "{folder}" })], place: { node: "folders" } },
  { id: "access.apps", section: "Acesso", title: "Apps: chave geral", sees: EVERYONE, changes: EDITS, read: field("composio"), write: [patch({ composio: true })], place: { node: "tools" } },
  { id: "access.app-level", section: "Acesso", title: "App: desligado, ler, ler e escrever; por conta", sees: EDITS, changes: EDITS, read: field("connectorScopes"), write: [patch({ connectorScopes: { apps: { gmail: "read" } } })], place: { node: "tools", modal: "app" } },
  { id: "access.app-tools", section: "Acesso", title: "Ferramentas de um app, com busca", sees: EDITS, changes: EDITS, read: field("connectorTools"), write: [patch({ connectorTools: { gmail: { tools: "*" } } })], place: { node: "tools", modal: "app" } },
  { id: "access.app-release", section: "Acesso", title: "Apps retidos e conectar outro", sees: EVERYONE, changes: EVERYONE, needs: "connectors.manage", readNeeds: "connectors.manage", read: get("/api/resource-grants"), write: [call("PUT", "/api/resource-grants/mcp/{mcp}", { scope: "all" })], place: { node: "tools" } },
  { id: "access.mcp", section: "Acesso", title: "MCP: chave por servidor, usar todos, desativado, uso", sees: EDITS, changes: EDITS, read: field("mcpServers"), write: [patch({ mcpServers: ["estoque"] })], place: { node: "tools" } },
  { id: "access.tool-budget", section: "Acesso", title: "Orçamento de ferramentas", sees: MANAGES, changes: [], read: get("/api/bots/{bot}/tool-budget"), place: { node: "tools" } },
  { id: "access.mcp-add", section: "Acesso", title: "Adicionar servidor MCP", sees: EVERYONE, changes: EVERYONE, needs: "connectors.manage", readNeeds: "connectors.manage", read: get("/api/mcp/servers"), write: [call("POST", "/api/mcp/servers", { name: "", command: "" }, { passes: [400, 422] })], place: { node: "tools" } },
  { id: "access.capabilities", section: "Acesso", title: "Capacidades, com uso e o que se perde", sees: SETS_UP, changes: EDITS, read: get("/api/bots/{bot}/capabilities"), write: [patch({ toolsOff: ["images"] })], place: { block: "alone", modal: "capabilities" } },
  { id: "access.capability-profile", section: "Acesso", title: "Perfil de capacidades e ajuste do perfil", sees: ["manager"], changes: ["manager"], read: get("/api/capability-profiles"), write: [call("PATCH", "/api/capability-profiles/{profile}", { off: null })], place: { block: "alone", modal: "capabilities" } },
  { id: "access.web-research", section: "Acesso", title: "Pesquisa na web paga pela empresa", sees: SHARED, changes: MANAGES, read: field("xResearch"), write: [patch({ xResearch: false })], place: { block: "alone", modal: "capabilities" } },
  { id: "access.tool-scope", section: "Acesso", title: "Seleção de ferramentas por texto", mode: "advanced", sees: SHARED_EDITS, changes: MANAGES, read: field("toolScope"), write: [patch({ toolScope: { deny: ["mcp:mail:send"] } })], place: { block: "alone", modal: "capabilities" } },
  { id: "access.browser", section: "Acesso", title: "Navegador e gravar passos", sees: EVERYONE, changes: SETS_UP, read: field("browser"), write: [patch({ browser: true }), patch({ recordBrowserSteps: false })], place: { block: "where" } },
  { id: "access.browser-logins", section: "Acesso", title: "Logins do navegador (simples)", mode: "simple", sees: ["connectors"], changes: ["connectors"], read: get("/api/logins"), write: [call("POST", "/api/logins", {}, { passes: [400] })], place: { block: "where", modal: "browser-logins" } },
  { id: "access.team-files", section: "Acesso", title: "Arquivos da equipe", sees: SHARED, changes: ["manager"], read: field("teamFilesEdit"), write: [patch({ teamFilesEdit: false })], place: { block: "alone" } },
  { id: "access.always", section: "Acesso", title: "Sempre permitido: ver e remover", sees: SHARED_EDITS, changes: MANAGES, read: field("alwaysAllow"), write: [patch({ alwaysAllow: [] })], place: { block: "alone", modal: "always" } },
  { id: "access.bot-api", section: "Acesso", title: "API do bot: chave, comando, chamadas, agir como dono, assumir", sees: EVERYONE, changes: EDITS, needs: "webhooks.create", read: get("/api/bots/{bot}/bot-api"), write: [call("POST", "/api/bots/{bot}/bot-api", { enabled: true }), call("POST", "/api/bots/{bot}/bot-api/new-key")], place: { block: "outside", modal: "bot-api" } },
  { id: "access.webhooks", section: "Acesso", title: "Webhooks: lista e entregas", sees: ["manager", "responsible", "editor", "personal-owner"], changes: ["manager", "responsible", "editor", "personal-owner"], needs: "webhooks.create", read: lists("/api/webhooks", "webhooks", "{webhook}"), write: [call("PATCH", "/api/webhooks/{webhook}", { enabled: true })], place: { block: "outside" } },
  { id: "access.network", section: "Acesso", title: "Rede do bot", sees: SETS_UP, changes: MANAGES, read: get("/api/bots/{bot}/network"), write: [patch({ networkAllow: ["example.com"] })], place: { block: "alone", modal: "network" } },
  // 9 a 11. Ligações, cofre e modelo
  { id: "links.list", section: "Ligações, cofre e modelo", title: "Ligações, estado e ações", sees: BOT_OWNERS, changes: BOT_OWNERS, read: lists("/api/agent-links", "links", "{link}"), write: [call("POST", "/api/agent-links/{link}/pause"), call("POST", "/api/agent-links/{link}/resume")], place: { node: "links" } },
  { id: "links.terms", section: "Ligações, cofre e modelo", title: "Limites, arquivos, trocas, histórico da ligação", sees: BOT_OWNERS, changes: MANAGES, read: get("/api/agent-links/{link}/requests"), write: [call("POST", "/api/agent-links/{groupLink}/limit", { rounds: 3 })], place: { node: "links", modal: "link" } },
  { id: "links.askers", section: "Ligações, cofre e modelo", title: "Quem pode pedir a este bot", sees: BOT_OWNERS, changes: BOT_OWNERS, read: get("/api/agent-links/askers/{bot}"), write: [call("POST", "/api/agent-links", { toBot: "{bot}", from: { kind: "bot", id: "{spare}" } }, { fresh: "spare" })], place: { node: "links", modal: "askers" } },
  { id: "links.outside", section: "Ligações, cofre e modelo", title: "O que entra de fora", sees: SETS_UP, changes: [], read: lists("/api/agent-links", "outside", "{bot}"), place: { node: "links" } },
  { id: "vault.items", section: "Ligações, cofre e modelo", title: "Cofre do bot: logins e segredos que ele usa", sees: EVERYONE, changes: ["connectors"], needs: "server.manage", read: get("/api/vault"), write: [call("POST", "/api/vault/secrets", { name: "" }, { passes: [400] })], unproved: "apagar o próprio item pede um item criado por cartão na conversa: lido na rota, coberto por vault.test.ts", place: { block: "alone", modal: "vault" } },
  { id: "model.default", section: "Ligações, cofre e modelo", title: "Modelo padrão; de conversas novas; das conversas", sees: EVERYONE, changes: EDITS, read: field("modelSelection"), write: [patch({ modelSelection: { instanceId: "claude", model: "claude-sonnet-5-5" }, defaultModelOnly: true })], place: { block: "how" } },
  { id: "model.fallback", section: "Ligações, cofre e modelo", title: "Raciocínio; reservas, até cinco", sees: EVERYONE, changes: EDITS, read: field("fallback"), write: [patch({ fallback: [{ instanceId: "claude", model: "claude-sonnet-5-5" }] })], place: { block: "how", modal: "fallback" } },
  { id: "model.check-work", section: "Ligações, cofre e modelo", title: "Modelo de imagem; conferir trabalho e quem confere", sees: SHARED, changes: MANAGES, read: field("checkWork"), write: [patch({ checkWork: null })], place: { block: "how" } },
  { id: "model.light-turns", section: "Ligações, cofre e modelo", title: "Turnos leves de colegas", sees: EVERYONE, changes: EDITS, read: field("lightPeerTurns"), write: [patch({ lightPeerTurns: false })], place: { block: "how" } },
  { id: "model.cache", section: "Ligações, cofre e modelo", title: "Manter cache aquecido", mode: "advanced", sees: EVERYONE, changes: SETS_UP, read: field("cacheKeepWarm"), write: [patch({ cacheKeepWarm: null })], place: { block: "how" } },
  // 12 a 17. Permissões, voz, pessoas e registros
  { id: "permissions.mode", section: "Permissões, voz, pessoas e registros", title: "Modo de aprovação: perguntar, automático", sees: EVERYONE, changes: MANAGES, read: field("approvalMode"), write: [patch({ approvalMode: "ask" })], place: { block: "alone" } },
  { id: "permissions.free", section: "Permissões, voz, pessoas e registros", title: "Personalizado e total; total em todas as conversas", sees: EVERYONE, changes: MANAGES, needs: "bots.trust", read: field("approvalMode"), write: [patch({ approvalMode: "full" }), patch({ approvalMode: "full", applyToAllThreads: true })], place: { block: "alone" } },
  { id: "permissions.conversation", section: "Permissões, voz, pessoas e registros", title: "Aprovação desta conversa (simples)", mode: "simple", sees: CHATTING, changes: CHATTING, read: get("/api/threads/{thread}/messages"), write: [call("PATCH", "/api/bots/{bot}/tasks/{thread}", { approvalMode: "ask" })], place: {} },
  { id: "permissions.commands", section: "Permissões, voz, pessoas e registros", title: "Lista de comandos", sees: EVERYONE, changes: EDITS, needs: "bots.trust", readNeeds: "bots.trust", read: get("/api/bots/{bot}/command-allowlist"), write: [call("POST", "/api/bots/{bot}/command-allowlist", {}, { passes: [400] })], place: { block: "alone", modal: "commands" } },
  { id: "permissions.sends", section: "Permissões, voz, pessoas e registros", title: "Envio em seu nome (`outbound`)", sees: EVERYONE, changes: MANAGES, write: [patch({ outbound: { policy: "allow" } }), patch({ outbound: { policy: "ask" } })], unproved: "quem vê o bot recebe a regra; a falta do campo segue o modo de aprovação, e no bot pessoal ninguém a grava", place: { block: "alone" } },
  { id: "voice.voice", section: "Permissões, voz, pessoas e registros", title: "Voz, velocidade, falar respostas", sees: EVERYONE, changes: EDITS, read: field("speakReplies"), write: [patch({ speakReplies: false })], place: { block: "voice", modal: "voice" } },
  { id: "voice.live", section: "Permissões, voz, pessoas e registros", title: "Voz ao vivo", sees: SHARED, changes: MANAGES, read: field("liveVoice"), write: [patch({ liveVoice: null })], place: { block: "voice" } },
  { id: "voice.service", section: "Permissões, voz, pessoas e registros", title: "Serviço de chamada e agente Fish", sees: SHARED, changes: MANAGES, needs: "providers.manage", read: field("liveOverride"), write: [patch({ liveOverride: { provider: "openai" } })], place: { block: "voice" } },
  { id: "voice.notifications", section: "Permissões, voz, pessoas e registros", title: "Notificações", sees: EVERYONE, changes: EDITS, read: field("notifications"), write: [patch({ notifications: true })], place: { block: "voice" } },
  { id: "people.access", section: "Permissões, voz, pessoas e registros", title: "Quem usa: todos e cada pessoa, com busca", sees: EDITS, changes: ["manager"], read: field("access"), write: [call("PUT", "/api/bots/{bot}/access", "{accessNow}")], place: { block: "who-uses", modal: "people" } },
  { id: "people.unit", section: "Permissões, voz, pessoas e registros", title: "Setor do bot e valer nos subsetores (simples)", sees: SHARED, changes: MANAGES, read: field("unitId"), write: [call("PUT", "/api/bots/{bot}/unit", { unitId: "{unit}" })], place: { block: "who-uses" } },
  { id: "people.operators", section: "Permissões, voz, pessoas e registros", title: "Operadores", sees: SHARED, changes: MANAGES, read: get("/api/bots/{bot}/operators", [409]), write: [call("PUT", "/api/bots/{bot}/operators", { operators: ["{operatorKey}"] })], place: { block: "who-uses" } },
  { id: "records.history", section: "Permissões, voz, pessoas e registros", title: "Histórico; desfazer instruções", sees: SETS_UP, changes: SETS_UP, read: get("/api/bots/{bot}/history?limit=100"), write: [call("POST", "/api/bots/{bot}/history/rollback", { id: "none", expectedRevision: "none" }, { passes: [400, 409] })], place: { block: "done", modal: "history" } },
  { id: "records.usage", section: "Permissões, voz, pessoas e registros", title: "Uso: turnos, tokens, custo; uso de todos", mode: "advanced", sees: EVERYONE, changes: [], read: field("tasks"), place: { block: "done" } },
  // What only the simple panel had. The conversation itself, and what is done in it, stay in the chat.
  { id: "panel.threads", section: "Só no painel simples", title: "Conversas: lista, busca, grupos, pastas, nova", sees: CHATTING, changes: CHATTING, read: get("/api/threads/{thread}/messages?limit=1"), write: [call("POST", "/api/bots/{bot}/tasks", { title: "Outra conversa" })], place: { block: "done", modal: "threads" } },
  { id: "panel.try-asking", section: "Só no painel simples", title: "“Experimente pedir”, do DmzBot", mode: "simple", sees: ["personal-owner"], changes: ["personal-owner"], unproved: "são frases da tela; pedir uma é mandar uma mensagem", place: { block: "top" } },
  { id: "panel.menu", section: "Só no painel simples", title: "Fixar, duplicar, copiar id, marcar tudo lido", sees: EVERYONE, changes: WORKS_WITH, unproved: "cada ação do menu tem a sua rota e a sua regra; o teste da ficha as confere", place: { block: "menu" } },
  { id: "panel.in-chat", section: "Só no painel simples", title: "Buscar na conversa, começar de novo, tornar principal, compartilhar, copiar, baixar, atividade, inspetor", sees: CHATTING, changes: CHATTING, unproved: "fica no “⋯” do chat", place: {} },
  { id: "panel.remove", section: "Só no painel simples", title: "Arquivar (não o último), apagar", sees: ["owner", "manager", "responsible"], changes: ["owner", "manager", "responsible"], unproved: "gasta o bot; o teste da ficha confere quem recebe a ação", place: { block: "menu" } },
  { id: "panel.advanced", section: "Só no painel simples", title: "Linha para o avançado", sees: [], changes: [], unproved: "sai: a ficha é a mesma nos dois modos", place: {} },
];
