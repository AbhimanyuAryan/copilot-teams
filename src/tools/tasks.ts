import { z } from "zod";
import { defineTool } from "@github/copilot-sdk";
import type { TaskManager } from "../task-manager.ts";

export function createTaskTools(taskManager: TaskManager, memberName: string) {
  const getTasks = defineTool("get_tasks", {
    description:
      "Get the shared task list showing all tasks, their status, and assignees. Use this to understand what work is available and what others are doing.",
    parameters: z.object({}),
    handler: async () => {
      const tasks = taskManager.getTasks();
      return {
        total: tasks.length,
        tasks: tasks.map((t) => ({
          id: t.id,
          description: t.description,
          status: t.status,
          assignee: t.assignee ?? "unassigned",
          summary: t.summary,
        })),
      };
    },
  });

  const claimTask = defineTool("claim_task", {
    description:
      "Claim an unassigned task from the shared task list. Only works on tasks with status 'unassigned'.",
    parameters: z.object({
      id: z.string().describe("The task ID to claim"),
    }),
    handler: async ({ id }) => {
      const task = await taskManager.claimTask(id, memberName);
      if (!task) {
        return { success: false, error: "Task not found or already claimed." };
      }
      return { success: true, task };
    },
  });

  const completeTask = defineTool("complete_task", {
    description:
      "Mark a task as completed with an optional summary of what was done.",
    parameters: z.object({
      id: z.string().describe("The task ID to mark complete"),
      summary: z.string().optional().describe("Summary of what was accomplished"),
    }),
    handler: async ({ id, summary }) => {
      const task = await taskManager.completeTask(id, summary);
      if (!task) {
        return { success: false, error: "Task not found." };
      }
      return { success: true, task };
    },
  });

  const createTask = defineTool("create_task", {
    description:
      "Create a new task in the shared task list. Optionally assign it to a teammate or mark dependencies.",
    parameters: z.object({
      description: z.string().describe("What needs to be done"),
      assignee: z.string().optional().describe("Teammate name to assign to"),
      blockedBy: z
        .array(z.string())
        .optional()
        .describe("Task IDs that must complete before this one can start"),
    }),
    handler: async ({ description, assignee, blockedBy }) => {
      const task = await taskManager.createTask(description, assignee, blockedBy);
      return { success: true, task };
    },
  });

  return [getTasks, claimTask, completeTask, createTask];
}
