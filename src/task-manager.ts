import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { CONFIG_DIR, type Task, type TaskStatus } from "./constants.ts";

export class TaskManager {
  private tasks: Map<string, Task> = new Map();
  private filePath: string;

  constructor(teamName: string) {
    this.filePath = join(CONFIG_DIR, teamName, "tasks.json");
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, "utf-8");
      const arr = JSON.parse(raw) as Task[];
      this.tasks = new Map(arr.map((t) => [t.id, t]));
    } catch {
      this.tasks = new Map();
    }
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const arr = Array.from(this.tasks.values());
    await writeFile(this.filePath, JSON.stringify(arr, null, 2));
  }

  async createTask(
    description: string,
    assignee?: string,
    blockedBy?: string[],
  ): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      id: randomUUID().slice(0, 8),
      description,
      status: assignee ? "claimed" : "unassigned",
      assignee,
      blockedBy,
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.set(task.id, task);
    await this.persist();
    return task;
  }

  async claimTask(taskId: string, claimant: string): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== "unassigned") return null;

    task.status = "claimed";
    task.assignee = claimant;
    task.updatedAt = new Date().toISOString();
    await this.persist();
    return task;
  }

  async startTask(taskId: string): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    if (!task || task.status !== "claimed") return null;

    task.status = "in-progress";
    task.updatedAt = new Date().toISOString();
    await this.persist();
    return task;
  }

  async completeTask(taskId: string, summary?: string): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    if (!task) return null;

    task.status = "completed";
    task.summary = summary;
    task.updatedAt = new Date().toISOString();
    await this.persist();
    return task;
  }

  async updateTaskStatus(taskId: string, status: TaskStatus): Promise<Task | null> {
    const task = this.tasks.get(taskId);
    if (!task) return null;

    task.status = status;
    task.updatedAt = new Date().toISOString();
    await this.persist();
    return task;
  }

  getTasks(): Task[] {
    return Array.from(this.tasks.values());
  }

  getTask(taskId: string): Task | null {
    return this.tasks.get(taskId) ?? null;
  }

  getUnassignedTasks(): Task[] {
    return this.getTasks().filter((t) => t.status === "unassigned");
  }

  getTasksForMember(name: string): Task[] {
    return this.getTasks().filter((t) => t.assignee === name);
  }
}
