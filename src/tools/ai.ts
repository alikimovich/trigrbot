import Anthropic from "@anthropic-ai/sdk";
import type { Tool } from "../types.ts";

const MAX_TELEGRAM_MSG = 4096;

const tool: Tool = {
  name: "ai",
  description: "Ask Claude a question or give it a task",
  trigger: { type: "command" },
  async run(ctx) {
    const apiKey = ctx.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      const msg = "ANTHROPIC_API_KEY is not set.";
      if (ctx.kind === "command") await ctx.reply(msg);
      else await ctx.send(msg);
      return;
    }

    if (ctx.kind !== "command") {
      ctx.logger.error("ai tool: invoked in non-command context without a prompt");
      return;
    }

    const prompt = ctx.args.join(" ").trim();
    if (!prompt) {
      await ctx.reply("Usage: /ai <your question or task>");
      return;
    }

    ctx.logger.info("ai tool: sending prompt to Claude", { chars: prompt.length });

    const client = new Anthropic({ apiKey });

    try {
      const stream = client.messages.stream({
        model: "claude-opus-4-6",
        max_tokens: 8192,
        thinking: { type: "adaptive" },
        messages: [{ role: "user", content: prompt }],
      });

      const message = await stream.finalMessage();
      const textBlock = message.content.find((b) => b.type === "text");
      const answer = textBlock?.text ?? "(no response)";

      ctx.logger.info("ai tool: got response", {
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
      });

      // Telegram caps messages at 4096 chars — send in chunks if needed
      for (let offset = 0; offset < answer.length; offset += MAX_TELEGRAM_MSG) {
        await ctx.reply(answer.slice(offset, offset + MAX_TELEGRAM_MSG));
      }
    } catch (error) {
      if (error instanceof Anthropic.APIError) {
        const msg = `Claude API error (${error.status}): ${error.message}`;
        ctx.logger.error(msg);
        await ctx.reply(msg);
      } else {
        throw error;
      }
    }
  },
};

export default tool;
