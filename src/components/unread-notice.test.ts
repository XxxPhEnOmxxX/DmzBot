import { expect, it } from "vitest";

import { useBotUnread } from "./unread-notice";

type Row = Parameters<typeof useBotUnread>[0];

it("says a bot is unread exactly when its row shows it", () => {
  expect(useBotUnread({ unread: true } as Row).unread).toBe(true);
  expect(useBotUnread({ unread: false } as Row).unread).toBe(false);
});
