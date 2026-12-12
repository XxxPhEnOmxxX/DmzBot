// @vitest-environment happy-dom
// TextField: a visible label, help and an error tied to the field, and the password and code variants.
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { TextField, type TextFieldProps } from "./TextField";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

function Controlled(props: Partial<TextFieldProps> & { initial?: string }) {
  const [value, setValue] = useState(props.initial ?? "");
  return createElement(TextField, { label: "Email", ...props, value, onChange: setValue });
}
const render = (props: Partial<TextFieldProps> & { initial?: string } = {}) => flushSync(() => root.render(createElement(Controlled, props)));
const field = () => host.querySelector<HTMLInputElement>("input")!;
const type = (input: HTMLInputElement, value: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  flushSync(() => { set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};

it("has a visible label tied to the field, never a placeholder alone", () => {
  render({ label: "Email" });
  const label = host.querySelector("label")!;
  expect(label.textContent).toBe("Email");
  expect(label.htmlFor).toBe(field().id);
  expect(field().placeholder).toBe("");
});

it("ties help and the error to the field, and announces the error", () => {
  render({ help: "The address your invitation came to", error: "Enter an email address." });
  const alert = host.querySelector<HTMLElement>("[role=alert]")!;
  expect(alert.textContent).toBe("Enter an email address.");
  expect(field().getAttribute("aria-invalid")).toBe("true");
  const described = field().getAttribute("aria-describedby")!.split(" ");
  expect(described).toContain(alert.id);
  expect(described.length).toBe(2);
  expect(host.querySelector(`#${described.find((id) => id !== alert.id)}`)!.textContent).toBe("The address your invitation came to");
});

it("has no description and no alert while all is well", () => {
  render();
  expect(field().hasAttribute("aria-describedby")).toBe(false);
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(field().hasAttribute("aria-invalid")).toBe(false);
});

it("shows and hides a password, keeping its autocomplete", () => {
  render({ variant: "password", label: "Password", autoComplete: "current-password", initial: "correct horse" });
  expect(field().type).toBe("password");
  expect(field().autocomplete).toBe("current-password");
  const toggle = host.querySelector<HTMLButtonElement>("button")!;
  expect(toggle.type).toBe("button");
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  expect(toggle.getAttribute("aria-label")).toBe("Show password");
  flushSync(() => toggle.click());
  expect(field().type).toBe("text");
  expect(toggle.getAttribute("aria-pressed")).toBe("true");
  expect(toggle.getAttribute("aria-label")).toBe("Hide password");
  expect(field().value).toBe("correct horse");
});

it("asks for a one-time numeric code, keeps only digits and stops at six", () => {
  render({ variant: "code", label: "Code" });
  expect(field().getAttribute("inputmode")).toBe("numeric");
  expect(field().autocomplete).toBe("one-time-code");
  expect(field().maxLength).toBe(6);
  type(field(), "12a 34-5678");
  expect(field().value).toBe("123456");
});

it("sends a pasted code of six digits by itself, and not a shorter one", () => {
  const onComplete = vi.fn();
  render({ variant: "code", label: "Code", onComplete });
  const paste = (text: string) => {
    const event = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    event.clipboardData = { getData: () => text };
    flushSync(() => field().dispatchEvent(event));
  };
  paste("12 34");
  expect(onComplete).not.toHaveBeenCalled();
  paste("123 456");
  expect(onComplete).toHaveBeenCalledExactlyOnceWith("123456");
  expect(field().value).toBe("123456");
});

it("dims a disabled field and keeps text direction automatic", () => {
  render({ disabled: true });
  expect(field().disabled).toBe(true);
  expect(field().getAttribute("dir")).toBe("auto");
});
