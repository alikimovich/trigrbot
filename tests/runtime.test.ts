import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import type { Bot } from "grammy";
import { createToolExecutor } from "../src/runtime.ts";
import type { ToolRegistry } from "../src/registry.ts";
import type { Tool } from "../src/types.ts";

function makeBot(): Bot {
  return {
    api: {
      sendMessage: async () => undefined,
    },
  } as unknown as Bot;
}

const stubDb = {} as unknown as Database;

function registry(tools: Tool[]): ToolRegistry {
  const map: ToolRegistry = new Map();
  for (const tool of tools) map.set(tool.name, tool);
  return map;
}

const ENV_KEYS = ["ALLOWED_TELEGRAM_USERS", "OWNER_TELEGRAM_USER"];
const originalEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    originalEnv[key] = process.env[key];
    delete process.env[key];
  }
  process.env.ALLOWED_TELEGRAM_USERS = "12345";
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe("runtime", () => {
  test("runs a command tool successfully", async () => {
    let ran = false;
    const tool: Tool = {
      name: "ok",
      description: "",
      trigger: { type: "command" },
      async run(ctx) {
        if (ctx.kind !== "command") return;
        ran = true;
        await ctx.reply("hi");
      },
    };
    const executor = createToolExecutor({
      bot: makeBot(),
      db: stubDb,
      registry: registry([tool]),
    });
    let replied = "";
    await executor.execute({
      toolName: "ok",
      kind: "command",
      args: [],
      reply: async (text) => {
        replied = text;
      },
    });
    expect(ran).toBe(true);
    expect(replied).toBe("hi");
  });

  test("throws when tool is unknown", async () => {
    const executor = createToolExecutor({
      bot: makeBot(),
      db: stubDb,
      registry: registry([]),
    });
    await expect(
      executor.execute({ toolName: "missing", kind: "cron" }),
    ).rejects.toThrow(/Tool not found/);
  });

  test("notifies owner exactly once per throttle window on repeated failures", async () => {
    const failures: string[] = [];
    const tool: Tool = {
      name: "boom",
      description: "",
      trigger: { type: "cron", cronExpression: "* * * * *" },
      async run() {
        throw new Error("kaboom");
      },
    };
    let now = 1_000_000;
    const executor = createToolExecutor({
      bot: makeBot(),
      db: stubDb,
      registry: registry([tool]),
      notifyOwner: async (text) => {
        failures.push(text);
      },
      failureNotifyIntervalMs: 10_000,
      now: () => now,
    });

    await expect(executor.execute({ toolName: "boom", kind: "cron" })).rejects.toThrow();
    await expect(executor.execute({ toolName: "boom", kind: "cron" })).rejects.toThrow();
    expect(failures.length).toBe(1);
    expect(failures[0]).toContain("boom");
    expect(failures[0]).toContain("kaboom");

    now += 11_000;
    await expect(executor.execute({ toolName: "boom", kind: "cron" })).rejects.toThrow();
    expect(failures.length).toBe(2);
  });

  test("does not notify owner when notifyOwner is not configured", async () => {
    const tool: Tool = {
      name: "boom2",
      description: "",
      trigger: { type: "cron", cronExpression: "* * * * *" },
      async run() {
        throw new Error("nope");
      },
    };
    const executor = createToolExecutor({
      bot: makeBot(),
      db: stubDb,
      registry: registry([tool]),
    });
    await expect(executor.execute({ toolName: "boom2", kind: "cron" })).rejects.toThrow();
  });

  test("notifyOwner throwing does not mask the original error", async () => {
    const tool: Tool = {
      name: "boom3",
      description: "",
      trigger: { type: "cron", cronExpression: "* * * * *" },
      async run() {
        throw new Error("primary");
      },
    };
    const executor = createToolExecutor({
      bot: makeBot(),
      db: stubDb,
      registry: registry([tool]),
      notifyOwner: async () => {
        throw new Error("notify-failure");
      },
    });
    await expect(executor.execute({ toolName: "boom3", kind: "cron" })).rejects.toThrow(
      "primary",
    );
  });
});
