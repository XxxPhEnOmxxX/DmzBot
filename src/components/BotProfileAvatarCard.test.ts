import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { StoreProvider, type Bot } from "@/state/store";
import { BotEditorContext } from "./bot-settings/BotEditorContext";
import { BotProfileAvatarCard } from "./BotProfileAvatarCard";

function makeBot(overrides: Partial<Bot> = {}): Bot {
  return {
    id: "bot-1",
    threadId: "thread-1",
    name: "Maus",
    title: "Maus",
    description: "",
    notifications: false,
    color: "green",
    unread: false,
    modelSelection: { instanceId: "local", model: "test-model" },
    messages: [],
    ...overrides,
  };
}

function renderCard(bot: Bot) {
  return renderToStaticMarkup(
    createElement(
      StoreProvider,
      null,
      createElement(BotProfileAvatarCard, {
        bot,
        onPatch: vi.fn(),
      }),
    ),
  );
}

describe("BotProfileAvatarCard collection", () => {
  it("offers the collection on the family of the saved avatar, with that variant pressed", () => {
    const markup = renderCard(makeBot({ avatarId: "estacao-ipe.lupi.mare" }));

    expect(markup).toContain(">Collection<");
    expect(markup.match(/data-ipe-avatar-option=/g)).toHaveLength(6);
    expect(markup).toContain('aria-pressed="true" aria-label="Lupi Maré"');
    expect(markup).not.toContain("data-ipe-automatic");
  });

  it("keeps the collection beside a picture, with nothing pressed", () => {
    for (const avatarCrop of ["circle", "rounded", "square"] as const) {
      const markup = renderCard(makeBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop }));
      expect(markup).toContain("data-ipe-gallery");
      expect(markup).not.toMatch(/aria-pressed="true" aria-label="Luma/);
    }
  });

  it("offers automatic in a new bot", () => {
    const markup = renderToStaticMarkup(createElement(StoreProvider, null,
      createElement(BotEditorContext.Provider, { value: { request: vi.fn(), draft: true } }, createElement(BotProfileAvatarCard, { bot: makeBot(), onPatch: vi.fn() }))));
    expect(markup).toMatch(/data-ipe-automatic[^>]*aria-pressed="true"/);
  });

  it("offers zoom and drag framing for a custom image", () => {
    const markup = renderCard(makeBot({
      avatarUrl: "/api/attachments/cat.webp",
      avatarCrop: "circle",
      avatarZoom: 1.5,
    }));
    expect(markup).toContain('aria-label="Zoom avatar"');
    expect(markup).toContain("Drag the picture to reposition it");
    expect(markup).toContain("150%");
    expect(markup).toContain("Reset framing");
  });

  it("hides zoom controls for the mascot", () => {
    const markup = renderCard(makeBot());
    expect(markup).not.toContain('aria-label="Zoom avatar"');
  });

});

function colorButton(markup: string, color: string): string {
  const tag = markup.match(new RegExp(`<button[^>]*aria-label="Use ${color} mascot color"[^>]*>`))?.[0];
  expect(tag, `${color} color button`).toBeDefined();
  return tag ?? "";
}

describe("BotProfileAvatarCard color picker", () => {
  it("keeps the color picker for a custom photo in every flat crop", () => {
    for (const crop of ["circle", "rounded", "square"] as const) {
      const markup = renderCard(makeBot({ avatarUrl: "/api/attachments/cat.webp", avatarCrop: crop, color: "blue" }));

      expect(markup).toContain(">Color<");
      expect(colorButton(markup, "blue")).toContain('aria-pressed="true"');
      expect(colorButton(markup, "green")).toContain('aria-pressed="false"');
    }
  });

  it("shows the color picker for the mascot too", () => {
    const markup = renderCard(makeBot());

    expect(markup).toContain(">Color<");
    expect(markup).toContain('aria-label="Use green mascot color"');
  });
});

describe("BotProfileAvatarCard shape labels (#9018)", () => {
  it("hides the photo-only Circle, Rounded and Square shapes for a mascot bot with no photo", () => {
    const markup = renderCard(makeBot());

    expect(markup).not.toContain(">Shape<");
    expect(markup).not.toContain(">Circle<");
    expect(markup).not.toContain(">Rounded<");
    expect(markup).not.toContain(">Square<");
  });

  it("offers every shape once the bot has a custom photo", () => {
    const markup = renderCard(makeBot({ avatarUrl: "/api/attachments/cat.webp" }));

    expect(markup).toContain(">Shape<");
    for (const label of ["Mascot", "Circle", "Rounded", "Square"]) {
      expect(markup).toContain(`>${label}<`);
    }
  });

  it("keeps the shapes for an old bot left on a flat shape without a photo, so it can switch back", () => {
    const markup = renderCard(makeBot({ avatarCrop: "circle" }));

    expect(markup).toContain(">Shape<");
    expect(markup).toContain(">Mascot<");
  });
});
