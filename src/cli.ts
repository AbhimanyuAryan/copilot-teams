#!/usr/bin/env node

import { Command } from "commander";
import chalk from "chalk";
import { which, spawnCommand } from "./compat.ts";
import { APP_NAME, VERSION, DEFAULT_MODEL } from "./constants.ts";
import { Orchestrator } from "./orchestrator.ts";
import { TUI } from "./tui.ts";
import { resolveWtExe } from "./resolve-wt.ts";

async function checkPrerequisites(): Promise<boolean> {
  let ok = true;

  // Check Node.js 22.5+ (required for node:sqlite used by the bundled Copilot CLI engine)
  const nodePath = which("node");
  if (!nodePath) {
    console.error(
      chalk.red("✗ Node.js not found in PATH.") +
        chalk.dim("\n  Node.js 22.5+ is required. Install: nvm install 22"),
    );
    ok = false;
  } else {
    const { stdout } = spawnCommand([nodePath, "--version"]);
    const nodeVersion = stdout.trim().replace(/^v/, "");
    const [major, minor] = nodeVersion.split(".").map(Number);
    if (major! < 22 || (major === 22 && minor! < 5)) {
      console.error(
        chalk.red(`✗ Node.js ${nodeVersion} found — need 22.5+`) +
          chalk.dim("\n  The Copilot CLI engine requires node:sqlite (Node 22.5+).") +
          chalk.dim("\n  Upgrade: nvm install 22 && nvm use 22"),
      );
      ok = false;
    } else {
      console.log(chalk.green(`✓ Node.js ${nodeVersion} found: ${nodePath}`));
    }
  }

  // Check Windows Terminal (wt.exe) — checks PATH + standard WindowsApps locations
  const wtPath = await resolveWtExe();
  if (!wtPath) {
    console.error(
      chalk.red("✗ Windows Terminal (wt.exe) not found.") +
        chalk.dim(
          "\n  Required for split-terminal mode." +
            "\n  Install from Microsoft Store or winget install Microsoft.WindowsTerminal",
        ),
    );
    ok = false;
  } else {
    console.log(chalk.green(`✓ Windows Terminal found: ${wtPath}`));
  }

  return ok;
}

const program = new Command()
  .name(APP_NAME)
  .version(VERSION)
  .description(
    "Orchestrate teams of Copilot CLI agent sessions in split terminal panes",
  )
  .option(
    "-n, --name <name>",
    "Team name (used for config/task storage)",
    "default",
  )
  .option(
    "-m, --model <model>",
    "Model for the lead agent",
    DEFAULT_MODEL,
  )
  .option(
    "--skip-checks",
    "Skip prerequisite checks",
    false,
  )
  .action(async (opts) => {
    console.log(
      chalk.bold.cyan(`\n╔══════════════════════════════════════╗`),
    );
    console.log(
      chalk.bold.cyan(`║       🤖 Copilot Teams v${VERSION}       ║`),
    );
    console.log(
      chalk.bold.cyan(`╚══════════════════════════════════════╝\n`),
    );

    // Prerequisite checks
    if (!opts.skipChecks) {
      console.log(chalk.dim("Checking prerequisites...\n"));
      const ok = await checkPrerequisites();
      if (!ok) {
        console.error(
          chalk.red("\nPrerequisite checks failed. Use --skip-checks to bypass."),
        );
        process.exit(1);
      }
      console.log();
    }

    // Start orchestrator
    const orchestrator = new Orchestrator(opts.name, opts.model);

    // Graceful shutdown on Ctrl+C
    process.on("SIGINT", async () => {
      await orchestrator.shutdown();
      process.exit(0);
    });

    process.on("SIGTERM", async () => {
      await orchestrator.shutdown();
      process.exit(0);
    });

    try {
      await orchestrator.start();

      // Start TUI
      const tui = new TUI(orchestrator);
      await tui.start();
    } catch (err) {
      console.error(
        chalk.red(
          `\nFatal error: ${err instanceof Error ? err.message : String(err)}`,
        ),
      );
      await orchestrator.shutdown();
      process.exit(1);
    }
  });

program.parse();
