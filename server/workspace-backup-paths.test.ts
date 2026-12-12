import { describe, expect, it } from "vitest";
import { movedHome, restoreWorkspacePaths } from "./workspace-backup-paths.ts";

// Rebased paths are joined with the platform's separator, so on Windows they come back with backslashes.
const slashes = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll("\\\\", "/"));

describe("restoreWorkspacePaths", () => {
  it("moves working folders in the old Mac home folder to the new one", () => {
    const paths = restoreWorkspacePaths("/Users/old/.dmzbot", "/Users/new/.dmzbot");
    const bot = { id: "bot", cwd: "/Users/old/maus/site", tasks: [
      { threadId: "t", cwd: "/Users/old/maus/site", resumeCursors: { claude: "kept" } },
      { threadId: "w", cwd: "/Users/old/.dmzbot/task-workspaces/bot/w" },
    ] };
    paths.definitions(bot, "bot");
    expect(slashes(bot)).toEqual({ id: "bot", cwd: "/Users/new/maus/site", tasks: [
      { threadId: "t", cwd: "/Users/new/maus/site", resumeCursors: { claude: "kept" } },
      { threadId: "w", cwd: "/Users/new/.dmzbot/task-workspaces/bot/w" },
    ] });
    expect(paths.text("Work in /Users/old/maus/site and /Users/old/.dmzbot/files. Not /Users/older/x."))
      .toBe("Work in /Users/new/maus/site and /Users/new/.dmzbot/files. Not /Users/older/x.");
    const message = { text: "hi", attachments: [{ path: "/Users/old/Desktop/a.png" }] };
    paths.message(message);
    expect(slashes(message.attachments[0]!.path)).toBe("/Users/new/Desktop/a.png");
    expect(paths.leftBehind()).toBeNull();
  });

  it("moves a Windows home folder the same way", () => {
    const paths = restoreWorkspacePaths("C:\\Users\\Old\\.dmzbot", "D:\\Users\\New\\.dmzbot");
    const room = { id: "room", cwd: "c:\\users\\old\\Projects\\site" };
    paths.definitions(room);
    expect(room.cwd.replaceAll("\\", "/")).toBe("D:/Users/New/Projects/site");
  });

  it("matches a Windows home folder whatever the case of Users", () => {
    expect(movedHome("C:\\users\\Old\\.dmzbot", "D:\\Users\\New\\.dmzbot")).toEqual(["C:\\users\\Old", "D:\\Users\\New"]);
  });

  it("moves a working folder whose name Windows reserves, like con, between Macs", () => {
    const bot = { cwd: "/Users/old/con/site" };
    const paths = restoreWorkspacePaths("/Users/old/.dmzbot", "/Users/new/.dmzbot");
    paths.definitions(bot, "bot");
    expect(slashes(bot.cwd)).toBe("/Users/new/con/site");
    expect(paths.text("See /Users/old/con/site")).toBe("See /Users/new/con/site");
    const escape = { cwd: "/Users/old/../root/site" };
    paths.definitions(escape, "bot");
    expect(escape.cwd).toBe("/Users/old/../root/site");
  });

  it("leaves paths outside the home folder as they are", () => {
    const room = { cwd: "/Volumes/work/site" };
    restoreWorkspacePaths("/Users/old/.dmzbot", "/Users/new/.dmzbot").definitions(room);
    expect(room.cwd).toBe("/Volumes/work/site");
  });

  it("moves nothing for the same home, a Cloud home, another kind of computer or a data folder set elsewhere", () => {
    expect(movedHome("/Users/ada/.dmzbot", "/Users/ada/.dmzbot")).toBeNull();
    expect(movedHome("/Users/ada/.dmzbot", "/Users/Ada/.dmzbot")).toBeNull();
    expect(movedHome("/Users/ada/.dmzbot", "/var/lib/dmzbot/ada/.dmzbot")).toBeNull();
    expect(movedHome("/Users/ada/.dmzbot", "/home/ada/.dmzbot")).toBeNull();
    expect(movedHome("C:\\Users\\Ada\\.dmzbot", "/Users/ada/.dmzbot")).toBeNull();
    expect(movedHome("/Users/ada/data", "/Users/bo/data")).toBeNull();
    expect(movedHome("/home/ada/.dmzbot", "/home/bo/.dmzbot")).toEqual(["/home/ada", "/home/bo"]);
    const bot = { cwd: "/Users/ada/site" };
    restoreWorkspacePaths("/Users/ada/.dmzbot", "/var/lib/dmzbot/ada/.dmzbot").definitions(bot);
    expect(bot.cwd).toBe("/Users/ada/site");
  });
});
