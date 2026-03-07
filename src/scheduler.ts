import { CronJob } from "cron";
import type { ToolRegistry } from "./registry.ts";
import type { ToolContext } from "./types.ts";

type ExecuteTool = (input: {
  toolName: string;
  kind: ToolContext["kind"];
  args?: string[];
  payload?: unknown;
  headers?: Record<string, string | undefined>;
}) => Promise<void>;

export function startScheduler(registry: ToolRegistry, executeTool: ExecuteTool): () => void {
  const jobs: CronJob[] = [];

  for (const tool of registry.values()) {
    if (tool.trigger.type !== "cron") {
      continue;
    }

    const job = new CronJob(
      tool.trigger.cronExpression,
      async () => {
        await executeTool({
          toolName: tool.name,
          kind: "cron",
        });
      },
      null,
      false,
      tool.trigger.timezone,
    );

    job.start();
    jobs.push(job);

    if (tool.trigger.runOnStart) {
      void executeTool({
        toolName: tool.name,
        kind: "cron",
      });
    }
  }

  return () => {
    for (const job of jobs) {
      job.stop();
    }
  };
}
