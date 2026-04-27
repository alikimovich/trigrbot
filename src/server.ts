import { createHmac, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { logger } from "./logger.ts";
import type { ToolRegistry } from "./registry.ts";
import type { ToolContext } from "./types.ts";

type ExecuteTool = (input: {
  toolName: string;
  kind: ToolContext["kind"];
  args?: string[];
  payload?: unknown;
  headers?: Record<string, string | undefined>;
}) => Promise<void>;

const DEFAULT_SIGNATURE_HEADER = "x-hub-signature-256";
const DEFAULT_SECRET_ENV_VAR = "GITHUB_WEBHOOK_SECRET";

function verifySignature(
  rawBody: string,
  signature: string,
  secret: string,
  expectedPrefix = "sha256=",
): boolean {
  if (!signature.startsWith(expectedPrefix)) {
    return false;
  }

  const expectedDigest =
    expectedPrefix + createHmac("sha256", secret).update(rawBody).digest("hex");

  const left = Buffer.from(expectedDigest);
  const right = Buffer.from(signature);

  if (left.length !== right.length) {
    return false;
  }

  return timingSafeEqual(left, right);
}

export function createServer(registry: ToolRegistry, executeTool: ExecuteTool): Hono {
  const app = new Hono();

  const enabledWebhookTools = new Set<string>();
  for (const tool of registry.values()) {
    if (tool.trigger.type !== "event") {
      continue;
    }
    const secretEnvVar = tool.trigger.secretEnvVar ?? DEFAULT_SECRET_ENV_VAR;
    if (!process.env[secretEnvVar]) {
      logger.error("Webhook tool refused: secret env var is not set", {
        tool: tool.name,
        secretEnvVar,
      });
      continue;
    }
    enabledWebhookTools.add(tool.name);
  }

  app.get("/health", (c) => c.json({ ok: true }));

  app.post("/webhook/:toolname", async (c) => {
    const toolName = c.req.param("toolname");
    const tool = registry.get(toolName);
    if (!tool || tool.trigger.type !== "event" || !enabledWebhookTools.has(toolName)) {
      return c.json({ error: "Unknown event tool" }, 404);
    }

    const rawBody = await c.req.text();
    const headers: Record<string, string | undefined> = {};
    c.req.raw.headers.forEach((value, key) => {
      headers[key] = value;
    });

    const signatureHeader = tool.trigger.signatureHeader ?? DEFAULT_SIGNATURE_HEADER;
    const secretEnvVar = tool.trigger.secretEnvVar ?? DEFAULT_SECRET_ENV_VAR;

    const signature = headers[signatureHeader];
    const secret = process.env[secretEnvVar];
    if (!signature || !secret || !verifySignature(rawBody, signature, secret)) {
      return c.json({ error: "Invalid signature" }, 401);
    }

    let payload: unknown = {};
    if (rawBody) {
      try {
        payload = JSON.parse(rawBody);
      } catch {
        payload = { rawBody };
      }
    }
    await executeTool({
      toolName,
      kind: "event",
      payload,
      headers,
    });

    return c.json({ accepted: true });
  });

  return app;
}
