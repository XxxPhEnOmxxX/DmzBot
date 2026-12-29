// The thread of the WhatsApp connection as one file, for a server that ships no node_modules. The library reads its
// WebAssembly from wasm/ beside the file that carries it, so the thread shares no chunk with the rest of the server.
import { build } from "esbuild";
import { cpSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const server = join(dirname(fileURLToPath(import.meta.url)), "..", "server");
// The library loads these only for what the connection never asks of it, and does without the ones it does not find.
const NEVER_LOADED = ["sharp", "jimp", "audio-decode", "link-preview-js", "better-sqlite3"];

/** @param {{ outdir: string, entry?: string }} options `entry`: only the tests bundle another thread. */
export async function bundleWhatsAppLine({ outdir, entry = "messengers/drivers/whatsapp-qr.worker.ts" }) {
  await build({
    entryPoints: [join(server, entry)],
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    outbase: server,
    outdir,
    minifyWhitespace: true,
    minifySyntax: true,
    lineLimit: 500,
    external: NEVER_LOADED,
    logLevel: "warning",
    banner: { js: 'import { createRequire as __dmzCreateRequire } from "node:module";\nconst require = __dmzCreateRequire(import.meta.url);' },
  });
  const library = createRequire(createRequire(import.meta.url).resolve("baileys"));
  cpSync(join(dirname(library.resolve("baileys-core")), "wasm"), join(outdir, dirname(entry), "wasm"), { recursive: true });
}
