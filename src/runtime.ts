import type { Database } from "bun:sqlite";
import type { Bot } from "grammy";
import { getOwnerUserId } from "./env.ts";
import { logger as sharedLogger } from "./logger.ts";
import type { CommandToolContext } from "./types.ts";
import type { ToolContext } from "./types.ts";
import type { ToolRegistry } from "./registry.ts";

type ExecuteInput = {
  toolName: string;
  kind: ToolContext["kind"];
  args?: string[];
  payload?: unknown;
  headers?: Record<string, string | undefined>;
  reply?: (text: string) => Promise<void>;
  message?: unknown;
};

type RuntimeDependencies = {
  bot: Bot;
  db: Database;
  registry: ToolRegistry;
};

export function createToolExecutor({ bot, db, registry }: RuntimeDependencies) {
  async function sendToOwner(text: string): Promise<void> {
    const ownerId = getOwnerUserId();
    if (!ownerId) {
      sharedLogger.error("Unable to send proactive message: owner missing");
      return;
    }
    await bot.api.sendMessage(ownerId, text);
  }

  async function execute(input: ExecuteInput): Promise<void> {
    const tool = registry.get(input.toolName);
    if (!tool) {
      throw new Error(`Tool not found: ${input.toolName}`);
    }

    const startedAt = Date.now();
    sharedLogger.info("Tool start", {
      tool: input.toolName,
      trigger: input.kind,
    });

    const callTool = async (
      name: string,
      options?: {
        args?: string[];
        payload?: unknown;
        headers?: Record<string, string | undefined>;
      },
    ): Promise<void> =>
      execute({
        toolName: name,
        kind: options?.payload ? "event" : options?.args ? "command" : "cron",
        args: options?.args,
        payload: options?.payload,
        headers: options?.headers,
      });

    const base = {
      env: process.env,
      db,
      send: sendToOwner,
      callTool,
      logger: sharedLogger,
    };

    try {
      if (input.kind === "command") {
        await tool.run({
          ...base,
          kind: "command",
          args: input.args ?? [],
          reply:
            input.reply ??
            (async (text) => {
              await sendToOwner(text);
            }),
          message: input.message as CommandToolContext["message"],
        });
      } else if (input.kind === "event") {
        await tool.run({
          ...base,
          kind: "event",
          payload: input.payload,
          headers: input.headers ?? {},
        });
      } else {
        await tool.run({
          ...base,
          kind: "cron",
        });
      }

      sharedLogger.info("Tool success", {
        tool: input.toolName,
        trigger: input.kind,
        durationMs: Date.now() - startedAt,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      sharedLogger.error("Tool failure", {
        tool: input.toolName,
        trigger: input.kind,
        durationMs: Date.now() - startedAt,
        error: message,
      });
      throw error;
    }
  }

  return { execute };
}
