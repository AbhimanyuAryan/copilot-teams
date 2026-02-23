import { execFileSync, spawnSync as nodeSpawnSync } from "node:child_process";
import { platform } from "node:os";

/**
 * Node.js-compatible replacement for Bun's `which()`.
 * Returns the full path to an executable, or null if not found.
 */
export function which(command: string): string | null {
  try {
    const cmd = platform() === "win32" ? "where" : "which";
    const result = execFileSync(cmd, [command], {
      encoding: "utf-8",
      stdio: ["pipe", "pipe", "pipe"],
    });
    // `where` on Windows may return multiple lines; take the first
    const firstLine = result.trim().split(/\r?\n/)[0];
    return firstLine || null;
  } catch {
    return null;
  }
}

/**
 * Node.js-compatible replacement for Bun.spawnSync().
 * Returns { stdout, stderr, exitCode }.
 */
export function spawnCommand(
  cmd: string[],
): { stdout: string; stderr: string; exitCode: number | null } {
  const [bin, ...args] = cmd;
  const result = nodeSpawnSync(bin!, args, { encoding: "utf-8" });
  return {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    exitCode: result.status,
  };
}
