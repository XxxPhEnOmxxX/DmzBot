/** Opens a sidebar entry ("Automations", "Settings") in either mode: Advanced keeps it in the sidebar, Simple in the
 * account menu, whose button carries the person's own name or address. Evaluate it until it answers true. */
export const openFromSidebar = (label: string): string => `(() => {
  const named = (selector) => [...document.querySelectorAll(selector)].find((button) => button.textContent.trim() === ${JSON.stringify(label)});
  const entry = named("nav button") ?? named('[role="menu"] button');
  if (entry) { entry.click(); return true; }
  if (!document.querySelector('[role="menu"]')) document.querySelector("[data-sidebar-account]")?.closest("button")?.click();
  return false;
})()`;

/** Opens the bot list, which starts folded beside the rail; one already open stays. */
export const OPEN_BOT_LIST = "(() => { document.querySelector('[data-rail=list][aria-expanded=false]')?.click(); return true; })()";
