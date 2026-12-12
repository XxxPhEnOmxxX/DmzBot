// @vitest-environment happy-dom
import { expect, it } from "vitest";

it("reads a key written on localStorage back through window.localStorage", () => {
  localStorage.setItem("dmz", "kept");
  expect(window.localStorage.getItem("dmz")).toBe("kept");
  localStorage.removeItem("dmz");
  expect(window.localStorage.getItem("dmz")).toBeNull();
});
