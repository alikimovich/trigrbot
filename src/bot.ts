import {
  Bot,
  GrammyError,
  HttpError,
  InlineKeyboard,
} from "grammy";
import { getAllowedUserIds, getOwnerUserId, requiredEnv } from "./env.ts";
import { logger } from "./logger.ts";
import type { ToolRegistry } from "./registry.ts";
import type { ToolContext } from "./types.ts";

type BotRuntime = {
  bot: Bot;
  notifyOwner: (text: string) => Promise<void>;
};

export function createOwnerNotifier(bot: Bot): (text: string) => Promise<void> {
  return async (text: string) => {
    const ownerId = getOwnerUserId();
    if (!ownerId) {
      logger.error("Unable to notify owner: no owner configured");
      return;
    }
    try {
      await bot.api.sendMessage(ownerId, text);
    } catch (error) {
      logger.error("Failed to notify owner", {
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
}

type ExecuteTool = (input: {
  toolName: string;
  kind: ToolContext["kind"];
  args?: string[];
  payload?: unknown;
  headers?: Record<string, string | undefined>;
  reply?: (text: string) => Promise<void>;
  message?: unknown;
}) => Promise<void>;

export function createBot(registry: ToolRegistry, executeTool: ExecuteTool): BotRuntime {
  const bot = new Bot<any>(requiredEnv("TELEGRAM_BOT_TOKEN"));
  const allowed = new Set(getAllowedUserIds());
  const notifyOwner = createOwnerNotifier(bot);

  bot.use(async (ctx, next) => {
    const fromId = ctx.from?.id;
    if (!fromId || (allowed.size > 0 && !allowed.has(fromId))) {
      return;
    }
    await next();
  });

  bot.command("tools", async (ctx) => {
    const keyboard = new InlineKeyboard();
    const tools = [...registry.values()].filter((tool) => tool.trigger.type === "command");

    for (const tool of tools) {
      keyboard.text(`/${tool.name}`, `run:${tool.name}`).row();
    }

    const text = tools.length
      ? tools.map((tool) => `/${tool.name} - ${tool.description}`).join("\n")
      : "No command tools registered.";

    await ctx.reply(text, { reply_markup: keyboard });
  });

  bot.command("start", async (ctx) => {
    await ctx.reply("Welcome to trigrbot. Use /tools to see available commands.");
  });

  bot.callbackQuery(/run:(.+)/, async (ctx) => {
    const toolName = ctx.match[1];
    await ctx.answerCallbackQuery();

    try {
      await executeTool({
        toolName,
        kind: "command",
        args: [],
        reply: async (text) => {
          await ctx.reply(text);
        },
        message: ctx.message,
      });
    } catch {
      await ctx.reply(`Unable to run /${toolName} with no args. Use /${toolName} <args>.`);
    }
  });

  for (const tool of registry.values()) {
    if (tool.trigger.type !== "command") {
      continue;
    }

    bot.command(tool.name, async (ctx) => {
      const args = ctx.match.trim().split(/\s+/).filter(Boolean);
      try {
        await executeTool({
          toolName: tool.name,
          kind: "command",
          args,
          reply: async (text) => {
            await ctx.reply(text);
          },
          message: ctx.message,
        });
      } catch (error) {
        const details = error instanceof Error ? error.message : "unknown";
        logger.error("Command execution failed", { tool: tool.name, details });
        await ctx.reply("Something went wrong. Please check Railway logs for details.");
      }
    });
  }

  bot.catch((error) => {
    const ctx = error.ctx;
    logger.error("Telegram bot error", { updateId: ctx.update.update_id });
    const e = error.error;
    if (e instanceof GrammyError) {
      logger.error("grammY error", { message: e.description });
    } else if (e instanceof HttpError) {
      logger.error("HTTP error", { message: e.message });
    } else {
      logger.error("Unknown bot error", {
        message: e instanceof Error ? e.message : String(e),
      });
    }
  });

  return { bot, notifyOwner };
}
