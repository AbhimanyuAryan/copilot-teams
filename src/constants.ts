import { homedir } from "node:os";
import { join } from "node:path";

export const APP_NAME = "copilot-teams";
export const VERSION = "0.1.0";

export const CONFIG_DIR = join(homedir(), ".copilot-teams");
export const DEFAULT_MODEL = "claude-sonnet-4.5";

export const PORT_RANGE_START = 5001;
export const PORT_RANGE_END = 5010;
export const MAX_TEAMMATES = 4;

export const HEALTH_CHECK_INTERVAL_MS = 500;
export const HEALTH_CHECK_TIMEOUT_MS = 30_000;

export type TaskStatus = "unassigned" | "claimed" | "in-progress" | "completed" | "blocked";

export interface TeamMember {
  name: string;
  role: string;
  model: string;
  port: number;
  status: "starting" | "ready" | "busy" | "idle" | "stopped";
}

export interface TeamConfig {
  name: string;
  lead: { model: string };
  members: TeamMember[];
  createdAt: string;
}

export interface Task {
  id: string;
  description: string;
  status: TaskStatus;
  assignee?: string;
  blockedBy?: string[];
  summary?: string;
  createdAt: string;
  updatedAt: string;
}
