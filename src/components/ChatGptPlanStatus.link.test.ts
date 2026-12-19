import { afterEach, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { CHATGPT_USAGE_URL, ManageUsageLink } from "./ChatGptPlanStatus";

afterEach(() => vi.unstubAllGlobals());

it("in a browser, the usage link is the page's own link: its click is left to the browser", () => {
  vi.stubGlobal("window", {});
  const link = ManageUsageLink({ href: CHATGPT_USAGE_URL, className: "link" }) as ReactElement<{ href: string; onClick?: (event: { preventDefault: () => void }) => void }>;
  expect(link.props.href).toBe(CHATGPT_USAGE_URL);
  const preventDefault = vi.fn();
  link.props.onClick?.({ preventDefault });
  expect(preventDefault).not.toHaveBeenCalled();
});
