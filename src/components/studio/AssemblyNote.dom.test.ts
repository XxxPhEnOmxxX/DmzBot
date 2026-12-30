// @vitest-environment happy-dom
// What a group being put together lacks leads to where it is put right, when the screen showing it has that place.
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { AssemblyNote } from "./AssemblyNote";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([[false], [true]])("leads from no resource bot to the group's node only where there is one to open (told: %s)", async (told) => {
  setLocale("en");
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host), onResource = vi.fn(), onGo = vi.fn();
  await act(async () => root.render(h(AssemblyNote, { missing: ["no-resource"], told, onGo })));
  expect(host.querySelector("button")).toBeNull();
  await act(async () => root.render(h(AssemblyNote, { missing: ["no-resource"], told, onGo, onResource })));
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector("button")!.textContent).toBe("Choose resource bot");
  expect(onResource).toHaveBeenCalledOnce();
  expect(onGo).not.toHaveBeenCalled();
  await act(async () => root.unmount());
  host.remove();
});
