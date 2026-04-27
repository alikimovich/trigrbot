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
  notifyOwner?: (text: string) => Promise<void>;
  failureNotifyIntervalMs?: number;
  now?: () => number;
};

const DEFAULT_FAILURE_NOTIFY_INTERVAL_MS = 10 * 60 * 1000;

export function createToolExecutor({
  bot,
  db,
  registry,
  notifyOwner,
  failureNotifyIntervalMs = DEFAULT_FAILURE_NOTIFY_INTERVAL_MS,
  now = Date.now,
}: RuntimeDependencies) {
  const lastFailureNotifyAt = new Map<string, number>();

  async function sendToOwner(text: string): Promise<void> {
    const ownerId = getOwnerUserId();
    if (!ownerId) {
      sharedLogger.error("Unable to send proactive message: owner missing");
      return;
    }
    await bot.api.sendMessage(ownerId, text);
  }

  async function notifyOwnerOfFailure(
    toolName: string,
    trigger: ToolContext["kind"],
    errorMessage: string,
  ): Promise<void> {
    if (!notifyOwner) {
      return;
    }
    const last = lastFailureNotifyAt.get(toolName) ?? 0;
    const current = now();
    if (current - last < failureNotifyIntervalMs) {
      return;
    }
    lastFailureNotifyAt.set(toolName, current);

    const truncated =
      errorMessage.length > 500 ? `${errorMessage.slice(0, 500)}…` : errorMessage;
    const text = [
      `⚠️ Tool failure: ${toolName}`,
      `Trigger: ${trigger}`,
      `Error: ${truncated}`,
    ].join("\n");

    try {
      await notifyOwner(text);
    } catch (error) {
      sharedLogger.error("Failed to send failure notification", {
        tool: toolName,
        message: error instanceof Error ? error.message : String(error),
      });
    }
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
      await notifyOwnerOfFailure(input.toolName, input.kind, message);
      throw error;
    }
  }

  return { execute };
}
