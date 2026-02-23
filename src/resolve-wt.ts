import { which } from "./compat.ts";
import { access } from "node:fs/promises";
import { constants } from "node:fs";
import { join, resolve } from "node:path";
import { homedir, platform } from "node:os";

const WINDOWS_APPS_PATHS = [
  join(homedir(), "AppData", "Local", "Microsoft", "WindowsApps", "wt.exe"),
  "C:\\Program Files\\WindowsApps\\wt.exe",
];

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

let cachedPath: string | null = null;

export async function resolveWtExe(): Promise<string | null> {
  if (cachedPath) return cachedPath;

  // 1. Try Bun's which (checks PATH)
  const fromPath = which("wt.exe") ?? which("wt");
  if (fromPath) {
    cachedPath = fromPath;
    return cachedPath;
  }

  // 2. Check standard WindowsApps locations
  if (platform() === "win32") {
    for (const candidate of WINDOWS_APPS_PATHS) {
      const resolved = resolve(candidate);
      if (await fileExists(resolved)) {
        cachedPath = resolved;
        return cachedPath;
      }
    }
  }

  return null;
}
