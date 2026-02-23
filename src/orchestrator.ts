import { CopilotClient, type CopilotSession } from "@github/copilot-sdk";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { which } from "./compat.ts";
import chalk from "chalk";
import { DEFAULT_MODEL, type TeamMember, type TeamConfig } from "./constants.ts";
import { TaskManager } from "./task-manager.ts";
import { MessageBus } from "./message-bus.ts";
import { createTeamConfig, saveTeamConfig, deleteTeamConfig } from "./team-config.ts";
import { createMessagingTools, createTaskTools, createTeamTools } from "./tools/index.ts";
import { SessionLogger } from "./logger.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = join(__dirname, "..", "templates");

// Color palette for teammate output
const TEAMMATE_COLORS = [chalk.cyan, chalk.magenta, chalk.yellow, chalk.blue];

interface TeammateEntry {
  name: string;
  role: string;
  model: string;
  session: CopilotSession;
  color: (s: string) => string;
}

export class Orchestrator {
  private client: CopilotClient | null = null;
  private leadSession: CopilotSession | null = null;
  private teammates: Map<string, TeammateEntry> = new Map();
  private taskManager: TaskManager;
  private messageBus: MessageBus;
  private teamConfig: TeamConfig | null = null;
  private teamName: string;
  private leadModel: string;

  constructor(teamName: string, leadModel: string = DEFAULT_MODEL) {
    this.teamName = teamName;
    this.leadModel = leadModel;
    this.taskManager = new TaskManager(teamName);

    this.messageBus = new MessageBus(
      (name: string) => {
        if (name === "lead") return this.leadSession ?? undefined;
        return this.teammates.get(name)?.session;
      },
      (msg) => {
        console.log(
          chalk.dim(`  ✓ Message delivered: ${msg.from} → ${msg.to}`),
        );
      },
    );
  }

  async start(): Promise<void> {
    console.log(chalk.bold.cyan(`\n🤖 Copilot Teams — "${this.teamName}"\n`));

    // Load task list
    await this.taskManager.load();

    // Create team config
    this.teamConfig = createTeamConfig(this.teamName, this.leadModel);
    await saveTeamConfig(this.teamConfig);

    // Load lead system prompt and inject working directory
    const cwd = process.cwd();
    const leadPromptTemplate = (await readFile(
      join(TEMPLATES_DIR, "lead-system.md"),
      "utf-8",
    )).replace(/\{\{CWD\}\}/g, cwd);

    // Start the single shared client.
    // The bundled @github/copilot CLI requires node:sqlite (Node 22.5+).
    // Bun doesn't support node:sqlite, so we explicitly use Node.js to run the CLI subprocess.
    const copilotCliEntry = join(__dirname, "..", "node_modules", "@github", "copilot", "index.js");
    const nodePath = which("node");
    if (!nodePath) {
      throw new Error("Node.js not found in PATH. Node.js 22.5+ is required to run the Copilot CLI engine.");
    }
    this.client = new CopilotClient({
      cliPath: nodePath,
      cliArgs: [copilotCliEntry],
    });
    await this.client.start();

    // Build lead tools
    const teamController = {
      spawnTeammate: this.spawnTeammate.bind(this),
      shutdownTeammate: this.shutdownTeammate.bind(this),
      cleanupTeam: this.cleanupTeam.bind(this),
      getTeammateNames: () => Array.from(this.teammates.keys()),
    };

    const leadTools = [
      ...createTeamTools(teamController),
      ...createMessagingTools(
        this.messageBus,
        "lead",
        "team lead",
        () => ["lead", ...this.teammates.keys()],
      ),
      ...createTaskTools(this.taskManager, "lead"),
    ];

    this.leadSession = await this.client.createSession({
      model: this.leadModel,
      systemMessage: { content: leadPromptTemplate },
      tools: leadTools,
      streaming: true,
    });

    // Attach rich logging to lead session
    const leadLogger = new SessionLogger("lead", chalk.green);
    leadLogger.attachToSession(this.leadSession);

    // Auto-continue: if lead goes idle but hasn't spawned teammates yet, nudge it
    this.leadSession.on("session.idle", () => {
      const tasks = this.taskManager.getTasks();
      const hasTasksButNoTeammates = tasks.length > 0 && this.teammates.size === 0;
      if (hasTasksButNoTeammates && this.leadSession) {
        console.log(chalk.dim("  [auto-continue] Tasks exist but no teammates spawned — nudging lead..."));
        this.leadSession.send({
          prompt: "You created tasks but haven't spawned teammates yet. Call spawn_teammate NOW for each role. Do not wait for confirmation — spawn them immediately and let them start working.",
        });
      }
    });

    console.log(
      chalk.green(`✓ Lead session started (model: ${this.leadModel})`),
    );
    console.log(chalk.dim("  Type your request to get started.\n"));
  }

  async sendToLead(prompt: string): Promise<void> {
    if (!this.leadSession) {
      throw new Error("Lead session not started.");
    }
    await this.leadSession.send({ prompt });
  }

  async sendToLeadAndWait(prompt: string): Promise<string | undefined> {
    if (!this.leadSession) {
      throw new Error("Lead session not started.");
    }
    const result = await this.leadSession.sendAndWait({ prompt });
    return result?.data?.content;
  }

  onLeadEvent(eventType: string, handler: (event: any) => void): () => void {
    if (!this.leadSession) {
      throw new Error("Lead session not started.");
    }
    return this.leadSession.on(eventType as any, handler as any);
  }

  private async spawnTeammate(
    name: string,
    role: string,
    model?: string,
  ): Promise<{ port: number }> {
    if (!this.client) {
      throw new Error("Client not started.");
    }

    const teammateModel = model ?? DEFAULT_MODEL;
    const colorIdx = this.teammates.size % TEAMMATE_COLORS.length;
    const color = TEAMMATE_COLORS[colorIdx]!;

    console.log(
      chalk.blue(`\n🚀 Spawning teammate "${name}" (${role})...`),
    );

    // Load and fill teammate system prompt template
    const promptTemplate = await readFile(
      join(TEMPLATES_DIR, "teammate-system.md"),
      "utf-8",
    );
    const cwd = process.cwd();
    const systemPrompt = promptTemplate
      .replace(/\{\{TEAMMATE_NAME\}\}/g, name)
      .replace(/\{\{TEAMMATE_ROLE\}\}/g, role)
      .replace(/\{\{CWD\}\}/g, cwd);

    // Create teammate tools (no team management tools)
    const teammateTools = [
      ...createMessagingTools(
        this.messageBus,
        name,
        role,
        () => ["lead", ...this.teammates.keys()],
      ),
      ...createTaskTools(this.taskManager, name),
    ];

    // Create the teammate session on the SAME client (no separate process needed)
    const session = await this.client.createSession({
      model: teammateModel,
      systemMessage: { content: systemPrompt },
      tools: teammateTools,
      streaming: true,
    });

    // Attach rich logging to teammate session
    const teammateLogger = new SessionLogger(name, color);
    teammateLogger.attachToSession(session);

    // Stream teammate output to the lead terminal with colored prefix
    session.on("assistant.message_delta" as any, (event: any) => {
      if (event?.data?.deltaContent) {
        process.stdout.write(color(`[${name}] `) + event.data.deltaContent);
      }
    });

    // Listen for teammate idle events
    session.on("session.idle", () => {
      this.onTeammateIdle(name);
    });

    const entry: TeammateEntry = {
      name,
      role,
      model: teammateModel,
      session,
      color,
    };

    this.teammates.set(name, entry);

    // Update team config
    if (this.teamConfig) {
      const member: TeamMember = {
        name,
        role,
        model: teammateModel,
        port: 0,
        status: "ready",
      };
      this.teamConfig.members.push(member);
      await saveTeamConfig(this.teamConfig);
    }

    console.log(
      chalk.green(`✓ Teammate "${name}" ready (model: ${teammateModel})`),
    );

    // Send initial instruction to the teammate
    await session.send({
      prompt: `You have been spawned as teammate "${name}" with role: ${role}. Check the task list with get_tasks and claim any relevant unassigned tasks. If none are available, notify the lead that you're ready for work.`,
    });

    return { port: 0 };
  }

  private async onTeammateIdle(name: string): Promise<void> {
    console.log(chalk.dim(`\n  💤 Teammate "${name}" is idle.`));

    // Check if there are unassigned tasks for auto-claim
    const unassigned = this.taskManager.getUnassignedTasks();
    if (unassigned.length > 0) {
      const teammate = this.teammates.get(name);
      if (teammate) {
        await teammate.session.send({
          prompt: `You are idle. There are ${unassigned.length} unassigned task(s) available. Check get_tasks and claim one if it matches your role.`,
        });
      }
    } else {
      // Notify lead that teammate is idle with no work
      if (this.leadSession) {
        await this.leadSession.send({
          prompt: `[System] Teammate "${name}" is now idle. No unassigned tasks remain.`,
        });
      }
    }
  }

  private async shutdownTeammate(name: string): Promise<void> {
    const entry = this.teammates.get(name);
    if (!entry) {
      throw new Error(`Teammate "${name}" not found.`);
    }

    console.log(chalk.yellow(`\n🛑 Shutting down teammate "${name}"...`));

    // Destroy the session
    try {
      await entry.session.destroy();
    } catch {
      // session may already be closed
    }

    this.teammates.delete(name);

    // Update team config
    if (this.teamConfig) {
      this.teamConfig.members = this.teamConfig.members.filter(
        (m: TeamMember) => m.name !== name,
      );
      await saveTeamConfig(this.teamConfig);
    }

    console.log(chalk.yellow(`✓ Teammate "${name}" shut down.`));
  }

  private async cleanupTeam(): Promise<void> {
    console.log(chalk.yellow("\n🧹 Cleaning up team..."));

    const names = Array.from(this.teammates.keys());
    for (const name of names) {
      await this.shutdownTeammate(name);
    }

    console.log(chalk.yellow("✓ All teammates shut down."));
  }

  async shutdown(): Promise<void> {
    console.log(chalk.dim("\n\nShutting down Copilot Teams..."));

    // Clean up all teammates
    await this.cleanupTeam();

    // Destroy lead session
    if (this.leadSession) {
      try {
        await this.leadSession.destroy();
      } catch {
        // ok
      }
    }

    // Stop the shared client
    if (this.client) {
      try {
        await this.client.stop();
      } catch {
        // ok
      }
    }

    // Delete team config
    await deleteTeamConfig(this.teamName);

    console.log(chalk.dim("Goodbye! 👋\n"));
  }

  getStatus(): {
    teamName: string;
    teammates: { name: string; role: string; model: string }[];
    taskSummary: { total: number; unassigned: number; inProgress: number; completed: number };
  } {
    const tasks = this.taskManager.getTasks();
    return {
      teamName: this.teamName,
      teammates: Array.from(this.teammates.values()).map((t) => ({
        name: t.name,
        role: t.role,
        model: t.model,
      })),
      taskSummary: {
        total: tasks.length,
        unassigned: tasks.filter((t) => t.status === "unassigned").length,
        inProgress: tasks.filter((t) =>
          t.status === "claimed" || t.status === "in-progress",
        ).length,
        completed: tasks.filter((t) => t.status === "completed").length,
      },
    };
  }
}
