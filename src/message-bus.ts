import type { CopilotSession } from "@github/copilot-sdk";
import chalk from "chalk";

interface Message {
  from: string;
  fromRole: string;
  to: string;
  content: string;
  timestamp: string;
}

type SessionResolver = (name: string) => CopilotSession | undefined;

export class MessageBus {
  private history: Message[] = [];
  private resolveSession: SessionResolver;
  private onMessageDelivered?: (msg: Message) => void;

  constructor(
    resolveSession: SessionResolver,
    onMessageDelivered?: (msg: Message) => void,
  ) {
    this.resolveSession = resolveSession;
    this.onMessageDelivered = onMessageDelivered;
  }

  async send(
    from: string,
    fromRole: string,
    to: string,
    content: string,
  ): Promise<{ delivered: boolean; error?: string }> {
    const msg: Message = {
      from,
      fromRole,
      to,
      content,
      timestamp: new Date().toISOString(),
    };

    const targetSession = this.resolveSession(to);
    if (!targetSession) {
      return { delivered: false, error: `Teammate "${to}" not found or not ready.` };
    }

    const formatted = `[Message from ${from} (${fromRole})]: ${content}`;

    try {
      await targetSession.send({ prompt: formatted });
      this.history.push(msg);

      console.log(
        chalk.magenta(`[MessageBus] ${from} → ${to}: ${content.slice(0, 80)}${content.length > 80 ? "..." : ""}`),
      );

      this.onMessageDelivered?.(msg);
      return { delivered: true };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return { delivered: false, error };
    }
  }

  async broadcast(
    from: string,
    fromRole: string,
    content: string,
    allNames: string[],
  ): Promise<{ delivered: string[]; failed: string[] }> {
    const delivered: string[] = [];
    const failed: string[] = [];

    for (const name of allNames) {
      if (name === from) continue;
      const result = await this.send(from, fromRole, name, content);
      if (result.delivered) {
        delivered.push(name);
      } else {
        failed.push(name);
      }
    }

    return { delivered, failed };
  }

  getHistory(filter?: { from?: string; to?: string }): Message[] {
    if (!filter) return [...this.history];

    return this.history.filter((m) => {
      if (filter.from && m.from !== filter.from) return false;
      if (filter.to && m.to !== filter.to) return false;
      return true;
    });
  }
}
