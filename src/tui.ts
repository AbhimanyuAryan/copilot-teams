import { createInterface } from "node:readline";
import chalk from "chalk";
import type { Orchestrator } from "./orchestrator.ts";

export class TUI {
  private orchestrator: Orchestrator;
  private rl: ReturnType<typeof createInterface>;
  private isProcessing = false;

  constructor(orchestrator: Orchestrator) {
    this.orchestrator = orchestrator;
    this.rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
  }

  async start(): Promise<void> {
    // Animation-first mode: avoid token-by-token output spam.
    // Show only final assistant messages while SessionLogger handles activity animations.
    this.orchestrator.onLeadEvent("assistant.message", (event: any) => {
      const content = event?.data?.content;
      if (content) {
        console.log(`\n${content}`);
      }
    });

    this.orchestrator.onLeadEvent("session.idle", () => {
      this.isProcessing = false;
      console.log(); // newline after streamed response
      this.showPrompt();
    });

    this.showPrompt();

    for await (const line of this.rl) {
      const input = line.trim();
      if (!input) {
        this.showPrompt();
        continue;
      }

      // Handle local slash commands
      if (input.startsWith("/")) {
        await this.handleCommand(input);
        continue;
      }

      // Send to lead agent
      this.isProcessing = true;
      try {
        await this.orchestrator.sendToLead(input);
      } catch (err) {
        console.error(
          chalk.red(`Error: ${err instanceof Error ? err.message : String(err)}`),
        );
        this.isProcessing = false;
        this.showPrompt();
      }
    }
  }

  private showPrompt(): void {
    if (!this.isProcessing) {
      process.stdout.write(chalk.bold.cyan("\n🤖 copilot-teams > "));
    }
  }

  private async handleCommand(input: string): Promise<void> {
    const [cmd, ...args] = input.split(" ");

    switch (cmd) {
      case "/team":
      case "/status": {
        const status = this.orchestrator.getStatus();
        console.log(chalk.bold(`\n📋 Team: ${status.teamName}`));

        if (status.teammates.length === 0) {
          console.log(chalk.dim("  No teammates spawned yet."));
        } else {
          for (const t of status.teammates) {
            console.log(
              `  ${chalk.blue(t.name)} — ${chalk.dim(t.role)} (${t.model})`,
            );
          }
        }

        console.log(
          chalk.bold(`\n📝 Tasks: `) +
            `${status.taskSummary.total} total, ` +
            chalk.yellow(`${status.taskSummary.inProgress} active`) +
            `, ` +
            chalk.green(`${status.taskSummary.completed} done`) +
            `, ` +
            chalk.dim(`${status.taskSummary.unassigned} unassigned`),
        );
        this.showPrompt();
        break;
      }

      case "/tasks": {
        const status = this.orchestrator.getStatus();
        // Ask orchestrator to show detailed task list via the lead
        if (status.taskSummary.total === 0) {
          console.log(chalk.dim("\n  No tasks yet."));
        } else {
          this.isProcessing = true;
          await this.orchestrator.sendToLead(
            "Show me the current task list with full details using get_tasks.",
          );
        }
        break;
      }

      case "/quit":
      case "/exit": {
        await this.orchestrator.shutdown();
        process.exit(0);
      }

      case "/help": {
        console.log(chalk.bold("\n📖 Commands:"));
        console.log("  /team, /status  — Show team and task summary");
        console.log("  /tasks          — Show detailed task list");
        console.log("  /quit, /exit    — Shut down team and exit");
        console.log("  /help           — Show this help");
        console.log(
          chalk.dim("\n  Or just type naturally to talk to the lead agent.\n"),
        );
        this.showPrompt();
        break;
      }

      default: {
        console.log(chalk.yellow(`Unknown command: ${cmd}. Type /help for options.`));
        this.showPrompt();
        break;
      }
    }
  }

  async shutdown(): Promise<void> {
    this.rl.close();
  }
}
