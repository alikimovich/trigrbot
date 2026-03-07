import type { Database } from "bun:sqlite";
import type { Context } from "grammy";

export type TriggerType = "command" | "cron" | "event";

export type CommandTrigger = {
  type: "command";
};

export type CronTrigger = {
  type: "cron";
  cronExpression: string;
  timezone?: string;
  runOnStart?: boolean;
};

export type EventTrigger = {
  type: "event";
  signatureHeader?: string;
  secretEnvVar?: string;
};

export type ToolTrigger = CommandTrigger | CronTrigger | EventTrigger;

export type BaseToolContext = {
  env: Record<string, string | undefined>;
  db: Database;
  send: (text: string) => Promise<void>;
  callTool: (
    name: string,
    options?: {
      args?: string[];
      payload?: unknown;
      headers?: Record<string, string | undefined>;
    },
  ) => Promise<void>;
  logger: {
    info: (message: string, meta?: Record<string, unknown>) => void;
    error: (message: string, meta?: Record<string, unknown>) => void;
  };
};

export type CommandToolContext = BaseToolContext & {
  kind: "command";
  args: string[];
  reply: (text: string) => Promise<void>;
  message?: Context["message"];
};

export type CronToolContext = BaseToolContext & {
  kind: "cron";
};

export type EventToolContext = BaseToolContext & {
  kind: "event";
  payload: unknown;
  headers: Record<string, string | undefined>;
};

export type ToolContext = CommandToolContext | CronToolContext | EventToolContext;

export type Tool = {
  name: string;
  description: string;
  trigger: ToolTrigger;
  run: (ctx: ToolContext) => Promise<void>;
};
