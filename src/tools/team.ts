import { z } from "zod";
import { defineTool } from "@github/copilot-sdk";
import { DEFAULT_MODEL } from "../constants.ts";

interface TeamController {
  spawnTeammate(name: string, role: string, model?: string): Promise<{ port: number }>;
  shutdownTeammate(name: string): Promise<void>;
  cleanupTeam(): Promise<void>;
  getTeammateNames(): string[];
}

export function createTeamTools(controller: TeamController) {
  const spawnTeammate = defineTool("spawn_teammate", {
    description:
      "Spawn a new teammate agent in a separate terminal pane. Each teammate gets their own Copilot session with a specific role and system prompt. Use this to delegate parallel work.",
    parameters: z.object({
      name: z
        .string()
        .describe("Short name for the teammate (e.g. 'security-reviewer', 'frontend-dev')"),
      role: z
        .string()
        .describe(
          "Detailed role description that will become the teammate's system prompt (e.g. 'You are a security expert reviewing code for vulnerabilities')",
        ),
      model: z
        .string()
        .optional()
        .describe(`Model to use for this teammate (default: ${DEFAULT_MODEL})`),
    }),
    handler: async ({ name, role, model }) => {
      try {
        const result = await controller.spawnTeammate(name, role, model);
        return {
          success: true,
          teammate: name,
          port: result.port,
          message: `Teammate "${name}" spawned and ready.`,
        };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return { success: false, error };
      }
    },
  });

  const shutdownTeammate = defineTool("shutdown_teammate", {
    description:
      "Gracefully shut down a specific teammate. They will finish their current action before stopping.",
    parameters: z.object({
      name: z.string().describe("Name of the teammate to shut down"),
    }),
    handler: async ({ name }) => {
      try {
        await controller.shutdownTeammate(name);
        return { success: true, message: `Teammate "${name}" shut down.` };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return { success: false, error };
      }
    },
  });

  const cleanupTeam = defineTool("cleanup_team", {
    description:
      "Shut down ALL teammates and clean up the team. Use when the task is complete or you want to start fresh.",
    parameters: z.object({}),
    handler: async () => {
      try {
        await controller.cleanupTeam();
        return { success: true, message: "All teammates shut down. Team cleaned up." };
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        return { success: false, error };
      }
    },
  });

  const listTeammates = defineTool("list_teammates", {
    description: "List all active teammates and their current status.",
    parameters: z.object({}),
    handler: async () => {
      const names = controller.getTeammateNames();
      return {
        count: names.length,
        teammates: names,
      };
    },
  });

  return [spawnTeammate, shutdownTeammate, cleanupTeam, listTeammates];
}
