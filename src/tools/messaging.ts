import { z } from "zod";
import { defineTool } from "@github/copilot-sdk";
import type { MessageBus } from "../message-bus.ts";

export function createMessagingTools(
  bus: MessageBus,
  senderName: string,
  senderRole: string,
  getAllNames: () => string[],
) {
  const sendMessage = defineTool("send_message", {
    description:
      "Send a message to a specific teammate. Use this to coordinate, share findings, ask questions, or delegate work.",
    parameters: z.object({
      to: z.string().describe("Name of the teammate to send the message to"),
      content: z.string().describe("The message content"),
    }),
    handler: async ({ to, content }) => {
      const result = await bus.send(senderName, senderRole, to, content);
      return result;
    },
  });

  const broadcast = defineTool("broadcast", {
    description:
      "Send a message to ALL teammates simultaneously. Use sparingly — costs scale with team size. Good for status updates or when you need everyone's attention.",
    parameters: z.object({
      content: z.string().describe("The message to broadcast to all teammates"),
    }),
    handler: async ({ content }) => {
      const names = getAllNames();
      const result = await bus.broadcast(senderName, senderRole, content, names);
      return result;
    },
  });

  return [sendMessage, broadcast];
}
