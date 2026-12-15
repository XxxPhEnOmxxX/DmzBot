import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function supportsFileSymlinks(): boolean {
  if (process.platform !== "win32") return true;
  const dir = mkdtempSync(join(tmpdir(), "dmz-file-symlink-"));
  try {
    const target = join(dir, "target");
    writeFileSync(target, "");
    try {
      symlinkSync(target, join(dir, "link"), "file");
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") return false;
      throw error;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function supportsRelativeDirectorySymlinks(): boolean {
  if (process.platform !== "win32") return true;
  const dir = mkdtempSync(join(tmpdir(), "dmz-dir-symlink-"));
  try {
    mkdirSync(join(dir, "target"));
    try {
      symlinkSync("target", join(dir, "link"), "dir");
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EPERM") return false;
      throw error;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function linkTestDirectory(target: string, link: string): void {
  symlinkSync(target, link, process.platform === "win32" ? "junction" : "dir");
}
