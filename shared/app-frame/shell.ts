// The shell a bot's page is framed in. The app frames this document of the server's own, and it frames the page's srcdoc:
// the shell's `frame-src 'none'` then stops the page's frame from navigating, by script or by link, before a request
// leaves (about:srcdoc is not subject to frame-src). Between the app and the page it only passes messages on, so the
// bridge speaks to the shell's window as it would to the page's.
//
//   shell → app  { dmzShell: "ready" | "loaded" | "blocked" }
//   app → shell  { dmzShell: "load", srcdoc, theme? }   once per shell document
//                { dmzShell: "theme", theme }           the frames' color-scheme, which keeps them see-through

export const APP_FRAME_SHELL_PATH = "/app-frame-shell";

/** Security: the page's srcdoc inherits this policy, so it may name nothing the page loads: a script, style, image or
 * connect source here would cut off a bot page's CDNs and an MCP app's declared domains. */
export const APP_FRAME_SHELL_CSP = "frame-src 'none'; frame-ancestors 'self'; sandbox allow-scripts allow-forms";

/** Plain ES2017, run as written. Security: it obeys only its parent on its own origin, takes the page's document only
 * in a message (never from the URL), and never passes on a shell message the page sends. */
export const APP_FRAME_SHELL_SCRIPT = `(function () {
  "use strict";
  if (parent === window) return;
  var app = location.origin, inner = null;
  var scheme = function (theme) {
    if (theme !== "light" && theme !== "dark") return;
    document.documentElement.style.colorScheme = theme;
    if (inner) inner.style.colorScheme = theme;
  };
  var report = function (what) { parent.postMessage({ dmzShell: what }, app); };
  document.addEventListener("securitypolicyviolation", function (event) {
    if (event.effectiveDirective === "frame-src") report("blocked");
  });
  addEventListener("message", function (event) {
    var data = event.data, shell = data && typeof data === "object" ? data.dmzShell : undefined;
    if (event.source === parent) {
      if (event.origin !== app) return;
      if (shell === "theme") return scheme(data.theme);
      if (shell === "load") {
        if (inner || typeof data.srcdoc !== "string") return;
        inner = document.createElement("iframe");
        inner.setAttribute("sandbox", "allow-scripts allow-forms");
        inner.setAttribute("referrerpolicy", "no-referrer");
        inner.setAttribute("title", document.title);
        scheme(data.theme);
        inner.addEventListener("load", function () { report("loaded"); });
        inner.srcdoc = data.srcdoc;
        document.body.appendChild(inner);
        return;
      }
      if (inner) inner.contentWindow.postMessage(data, "*");
      return;
    }
    if (inner && event.source === inner.contentWindow && shell === undefined) parent.postMessage(data, app);
  });
  report("ready");
})();`;

export const APP_FRAME_SHELL_HTML = `<!DOCTYPE html><meta charset="utf-8"><meta name="color-scheme" content="light dark">` +
  `<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;width:100%;height:100%;border:0}</style>` +
  `<body><script>${APP_FRAME_SHELL_SCRIPT}</script>`;

type Theme = "light" | "dark";

export function shellReport(data: unknown): "ready" | "loaded" | "blocked" | undefined {
  const said = data && typeof data === "object" ? (data as { dmzShell?: unknown }).dmzShell : undefined;
  return said === "ready" || said === "loaded" || said === "blocked" ? said : undefined;
}

export function shellLoad(srcdoc: string, theme?: Theme): { dmzShell: "load"; srcdoc: string; theme?: Theme } {
  return { dmzShell: "load", srcdoc, ...(theme ? { theme } : {}) };
}

export function shellTheme(theme: Theme): { dmzShell: "theme"; theme: Theme } {
  return { dmzShell: "theme", theme };
}
