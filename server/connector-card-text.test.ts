import { describe, expect, it } from "vitest";

import { connectorCardDescription, connectorCardText, signInCardText } from "./connector-card-text.ts";
import "./server-line-packs.ts";

describe("connectorCardText", () => {
  it("names the app the bot is waiting on", () => {
    expect(connectorCardText("GitHub")).toBe("Connect GitHub to continue.");
  });

  it("names the account for a second-account card", () => {
    expect(connectorCardText("Gmail", "work")).toBe("Connect Gmail as “work” to continue.");
  });

  it("collapses stray whitespace and never prints an empty name", () => {
    expect(connectorCardText("  Google \n Calendar ", "  ")).toBe("Connect Google Calendar to continue.");
    expect(connectorCardText("   ")).toBe("Connect this app to continue.");
  });

  it("says it in the language of the person the card is for", () => {
    expect(connectorCardText("Microsoft Clarity", undefined, "pt-br")).toBe("Conecte Microsoft Clarity para continuar.");
    expect(connectorCardText("Gmail", "Arbeit", "pt-br")).toBe("Conecte Gmail com a conta “Arbeit” para continuar.");
    expect(connectorCardText("   ", undefined, "pt-br")).toBe("Conecte este app para continuar.");
    expect(connectorCardDescription("Notion", undefined, "pt-br")).toBe("Conecte Notion para que o bot possa continuar");
    expect(connectorCardDescription("Notion", undefined, undefined)).toBe("Connect Notion so the bot can continue");
    expect(signInCardText("Biber", "github.com", "pt-br"))
      .toBe("Biber precisa que você faça login em github.com. Abra esta conversa no DmzBot para fazer login e depois aperte Concluir.");
    expect(signInCardText("Biber", "github.com")).toBe("Biber needs you to sign in to github.com. Open this conversation in DmzBot to sign in, then press Done.");
  });
});
