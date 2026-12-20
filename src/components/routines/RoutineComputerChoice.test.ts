import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { RoutineComputer } from "../../../shared/routines";
import { RoutineComputerChoice } from "./RoutineComputerChoice";

const offered = (value: RoutineComputer | null, browser = true) => {
  const html = renderToStaticMarkup(createElement(RoutineComputerChoice, {
    value, bot: {}, config: { features: { browser } }, cloudHome: false, onChange: () => {},
  }));
  const options = [...html.matchAll(/<option value="[^"]*"( selected="")?>([^<]*)<\/option>/g)];
  return {
    labels: options.map((option) => option[2].replaceAll("&#x27;", "'")),
    selected: options.find((option) => option[1])?.[2].replaceAll("&#x27;", "'"),
  };
};
const BASE = ["The bot's Works on setting", "The bot's cloud desktop", "The built-in browser"];

describe("the computer a routine keeps", () => {
  it("offers the bot's setting, the cloud desktop and the browser, never this computer or a private desktop", () => {
    expect(offered(null)).toEqual({ labels: BASE, selected: BASE[0] });
    expect(offered("browser")).toEqual({ labels: BASE, selected: "The built-in browser" });
  });

  it.each(["local", "vm"] as const)("shows a routine saved on %s as the browser its runs get, or as off without one", (computer) => {
    expect(offered(computer)).toEqual({ labels: BASE, selected: "The built-in browser" });
    expect(offered(computer, false)).toEqual({ labels: [...BASE, "Off"], selected: "Off" });
  });
});
