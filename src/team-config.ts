import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { CONFIG_DIR } from "./constants.ts";
import type { TeamConfig } from "./constants.ts";

function teamDir(teamName: string): string {
  return join(CONFIG_DIR, teamName);
}

function configPath(teamName: string): string {
  return join(teamDir(teamName), "config.json");
}

export async function saveTeamConfig(config: TeamConfig): Promise<void> {
  const dir = teamDir(config.name);
  await mkdir(dir, { recursive: true });
  await writeFile(configPath(config.name), JSON.stringify(config, null, 2));
}

export async function loadTeamConfig(teamName: string): Promise<TeamConfig | null> {
  try {
    const raw = await readFile(configPath(teamName), "utf-8");
    return JSON.parse(raw) as TeamConfig;
  } catch {
    return null;
  }
}

export async function deleteTeamConfig(teamName: string): Promise<void> {
  try {
    await rm(teamDir(teamName), { recursive: true, force: true });
  } catch {
    // already gone
  }
}

export function createTeamConfig(
  name: string,
  leadModel: string,
): TeamConfig {
  return {
    name,
    lead: { model: leadModel },
    members: [],
    createdAt: new Date().toISOString(),
  };
}
