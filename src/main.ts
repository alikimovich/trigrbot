import { createBot } from "./bot.ts";
import { createDatabase } from "./db.ts";
import { MissingEnvError, assertRequiredEnv, getOwnerUserId } from "./env.ts";
import { logger } from "./logger.ts";
import { loadTools } from "./registry.ts";
import { replayPendingReminders } from "./reminders.ts";
import { createToolExecutor } from "./runtime.ts";
import { startScheduler } from "./scheduler.ts";
import { createServer } from "./server.ts";
import type { ToolContext } from "./types.ts";

function buildDeploySuccessMessage(): string {
  const timestamp = new Date().toISOString();
  return ["Deployment status: success ✅", `Started at: ${timestamp}`].join("\n");
}

async function bootstrap(): Promise<void> {
  assertRequiredEnv();

  const db = createDatabase();
  const registry = await loadTools();

  if (registry.size === 0) {
    logger.info("No tools loaded from src/tools");
  }

  const inFlight = new Set<Promise<void>>();
  const track = async (promise: Promise<void>): Promise<void> => {
    inFlight.add(promise);
    try {
      await promise;
    } finally {
      inFlight.delete(promise);
    }
  };

  let executeTool: (input: {
    toolName: string;
    kind: ToolContext["kind"];
    args?: string[];
    payload?: unknown;
    headers?: Record<string, string | undefined>;
    reply?: (text: string) => Promise<void>;
    message?: unknown;
  }) => Promise<void> = async () => {
    throw new Error("Tool executor not initialized");
  };

  const { bot, notifyOwner } = createBot(registry, (input) => executeTool(input));
  const executor = createToolExecutor({ bot, db, registry, notifyOwner });
  executeTool = (input) => track(executor.execute(input));

  const stopScheduler = startScheduler(registry, executeTool);
  const app = createServer(registry, executeTool);

  const port = Number.parseInt(process.env.PORT ?? "3000", 10);
  const server = Bun.serve({ port, fetch: app.fetch });

  const telegramCommands = [
    { command: "start", description: "Start bot and show help" },
    { command: "tools", description: "Show available commands" },
    ...[...registry.values()]
      .filter((tool) => tool.trigger.type === "command")
      .map((tool) => ({
        command: tool.name,
        description: tool.description.slice(0, 256),
      })),
  ];
  await bot.api.setMyCommands(telegramCommands);
  await bot.api.setMyCommands(telegramCommands, { scope: { type: "all_private_chats" } });
  logger.info("Telegram command menu synced", {
    commands: telegramCommands.map((entry) => entry.command),
  });
  replayPendingReminders(db, async (text) => {
    const ownerId = getOwnerUserId();
    if (ownerId) {
      await bot.api.sendMessage(ownerId, text);
    }
  });
  logger.info("trigrbot started", { tools: registry.size, port });

  const sendStartupDeployNotification = async (): Promise<void> => {
    const ownerId = getOwnerUserId();
    if (!ownerId) {
      logger.error("Unable to send startup deploy notification: owner missing");
      return;
    }

    try {
      await bot.api.sendMessage(ownerId, buildDeploySuccessMessage());
      logger.info("Startup deploy notification sent", { ownerId });
    } catch (error) {
      logger.error("Failed to send startup deploy notification", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };

  await bot.start({
    onStart: () => {
      logger.info("Telegram bot long polling started");
      void sendStartupDeployNotification();
    },
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info("Shutting down", { signal, inFlight: inFlight.size });
    stopScheduler();
    bot.stop();
    server.stop();

    await Promise.allSettled(inFlight);
    db.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

bootstrap().catch((error) => {
  if (error instanceof MissingEnvError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
  logger.error("Failed to start", {
    message: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
