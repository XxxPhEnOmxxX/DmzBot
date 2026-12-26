import { describe, expect, it } from "vitest";

import { deleteFolder, fileInFolder, folderMarker, folderNameOf, inFolders, orderFolders, renameFolder } from "./my-folders";

const work = { name: "Work", bots: ["b1"], rooms: ["r1"] };
const home = { name: "Home", bots: [], rooms: [] };

describe("a person's folders over the sidebar", () => {
  it("shows a filed bot or room in its folder instead of its department, and leaves the rest", () => {
    const bots = [{ id: "b1", section: "Sales" }, { id: "b2", section: "Sales" }];
    const shown = inFolders([work, home], bots, "bots");
    expect(shown.map((bot) => bot.section)).toEqual([folderMarker("Work"), "Sales"]);
    expect(shown[1]).toBe(bots[1]);
    expect(inFolders([], bots, "bots")).toBe(bots);
    expect(inFolders([work], [{ id: "r1" }], "rooms")[0]).toEqual({ id: "r1", section: folderMarker("Work") });
    expect([folderNameOf(folderMarker("Work")), folderNameOf("Work")]).toEqual(["Work", null]);
  });

  it("files an item in one folder at most, creating the folder, and unfiles it", () => {
    const moved = fileInFolder([work, home], "bots", ["b1", "b2"], "Home");
    expect(moved).toEqual([{ ...work, bots: [] }, { ...home, bots: ["b1", "b2"] }]);
    expect(fileInFolder(moved, "rooms", ["r9"], "New").at(-1)).toEqual({ name: "New", bots: [], rooms: ["r9"] });
    expect(fileInFolder([work], "bots", ["b1"], null)).toEqual([{ ...work, bots: [] }]);
    // A name already used, in another case, is the same folder.
    expect(fileInFolder([work], "bots", ["b7"], " work ")).toEqual([{ ...work, bots: ["b1", "b7"] }]);
  });

  it("renames, deletes and reorders folders", () => {
    expect(renameFolder([work, home], "Work", "Office")[0]!.name).toBe("Office");
    expect(renameFolder([work, home], "Work", "home")).toEqual([work, home]);
    expect(deleteFolder([work, home], "Work")).toEqual([home]);
    expect(orderFolders([work, home], ["Home", "Work"])).toEqual([home, work]);
  });
});
