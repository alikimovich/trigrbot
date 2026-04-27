import { describe, expect, test } from "bun:test";
import { startScheduler } from "../src/scheduler.ts";
import type { ToolRegistry } from "../src/registry.ts";
import type { Tool } from "../src/types.ts";

function registry(tools: Tool[]): ToolRegistry {
  const map: ToolRegistry = new Map();
  for (const tool of tools) map.set(tool.name, tool);
  return map;
}

describe("scheduler", () => {
  test("triggers cron tools with runOnStart immediately", async () => {
    const calls: string[] = [];
    const cronTool: Tool = {
      name: "cron-now",
      description: "",
      trigger: { type: "cron", cronExpression: "0 0 1 1 *", runOnStart: true },
      async run() {},
    };
    const stop = startScheduler(registry([cronTool]), async (input) => {
      calls.push(input.toolName);
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    stop();
    expect(calls).toEqual(["cron-now"]);
  });

  test("skips non-cron tools and skips cron tools without runOnStart at startup", async () => {
    const calls: string[] = [];
    const cmd: Tool = {
      name: "cmd",
      description: "",
      trigger: { type: "command" },
      async run() {},
    };
    const cronOnly: Tool = {
      name: "cron-quiet",
      description: "",
      trigger: { type: "cron", cronExpression: "0 0 1 1 *" },
      async run() {},
    };
    const stop = startScheduler(registry([cmd, cronOnly]), async (input) => {
      calls.push(input.toolName);
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    stop();
    expect(calls).toEqual([]);
  });

  test("returns a stop function that does not throw", () => {
    const stop = startScheduler(registry([]), async () => {});
    expect(() => stop()).not.toThrow();
  });
});
