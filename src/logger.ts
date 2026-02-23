import chalk from "chalk";
import type { CopilotSession } from "@github/copilot-sdk";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const TOOL_ICONS: Record<string, string> = {
  write: "📝",
  edit: "✏️",
  shell: "💻",
  read: "📖",
  view: "👁️",
  search: "🔍",
  grep: "🔎",
  glob: "📂",
  list: "📁",
  create_task: "📋",
  claim_task: "✅",
  complete_task: "🏁",
  get_tasks: "📝",
  send_message: "💬",
  broadcast: "📢",
  spawn_teammate: "🚀",
  shutdown_teammate: "🛑",
  cleanup_team: "🧹",
  list_teammates: "👥",
};

function getToolIcon(toolName: string): string {
  for (const [key, icon] of Object.entries(TOOL_ICONS)) {
    if (toolName.toLowerCase().includes(key)) return icon;
  }
  return "🔧";
}

function truncate(str: string, max: number): string {
  if (str.length <= max) return str;
  return str.slice(0, max - 1) + "…";
}

class Spinner {
  private interval: ReturnType<typeof setInterval> | null = null;
  private frameIdx = 0;
  private label: string;
  private color: (s: string) => string;

  constructor(label: string, color: (s: string) => string = chalk.cyan) {
    this.label = label;
    this.color = color;
  }

  start(): void {
    this.frameIdx = 0;
    this.interval = setInterval(() => {
      const frame = SPINNER_FRAMES[this.frameIdx % SPINNER_FRAMES.length];
      process.stderr.write(`\r${this.color(`${frame} ${this.label}`)}`);
      this.frameIdx++;
    }, 80);
  }

  stop(finalMessage?: string): void {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    process.stderr.write("\r" + " ".repeat(this.label.length + 4) + "\r");
    if (finalMessage) {
      process.stderr.write(finalMessage + "\n");
    }
  }
}

export class SessionLogger {
  private name: string;
  private color: (s: string) => string;
  private spinner: Spinner | null = null;
  private currentTool: string | null = null;

  constructor(name: string, color: (s: string) => string = chalk.green) {
    this.name = name;
    this.color = color;
  }

  private prefix(): string {
    return this.color(`[${this.name}]`);
  }

  attachToSession(session: CopilotSession): void {
    // Tool execution start — show what the agent is doing
    session.on("tool.execution_start" as any, (event: any) => {
      const toolName = event?.data?.toolName ?? event?.data?.name ?? "unknown";
      const toolArgs = event?.data?.toolArgs ?? event?.data?.args ?? {};
      this.currentTool = toolName;

      const icon = getToolIcon(toolName);
      let detail = "";

      // Extract meaningful detail from tool args
      if (toolArgs.path || toolArgs.file_path) {
        detail = ` ${chalk.dim(truncate(toolArgs.path ?? toolArgs.file_path, 60))}`;
      } else if (toolArgs.command || toolArgs.cmd) {
        detail = ` ${chalk.dim("$ " + truncate(toolArgs.command ?? toolArgs.cmd, 50))}`;
      } else if (toolArgs.description) {
        detail = ` ${chalk.dim(truncate(toolArgs.description, 50))}`;
      } else if (toolArgs.to) {
        detail = ` ${chalk.dim("→ " + toolArgs.to)}`;
      } else if (toolArgs.name) {
        detail = ` ${chalk.dim(toolArgs.name)}`;
      }

      if (this.spinner) this.spinner.stop();
      this.spinner = new Spinner(`${this.name} ${icon} ${toolName}${detail}`, this.color);
      this.spinner.start();
    });

    // Tool execution complete
    session.on("tool.execution_complete" as any, (event: any) => {
      const toolName = event?.data?.toolName ?? event?.data?.name ?? this.currentTool ?? "tool";
      const icon = getToolIcon(toolName);

      if (this.spinner) {
        this.spinner.stop(
          `${this.prefix()} ${icon} ${chalk.dim(toolName)} ${chalk.green("✓")}`,
        );
        this.spinner = null;
      }
      this.currentTool = null;
    });

    // Thinking / reasoning
    session.on("assistant.reasoning_delta" as any, (_event: any) => {
      if (!this.spinner && !this.currentTool) {
        this.spinner = new Spinner(`${this.name} thinking...`, this.color);
        this.spinner.start();
      }
    });

    // Session idle — agent finished
    session.on("session.idle", () => {
      if (this.spinner) {
        this.spinner.stop();
        this.spinner = null;
      }
    });
  }

  log(message: string): void {
    if (this.spinner) this.spinner.stop();
    console.log(`${this.prefix()} ${message}`);
    if (this.spinner) this.spinner.start();
  }
}
