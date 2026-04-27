import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { createServer } from "../src/server.ts";
import type { ToolRegistry } from "../src/registry.ts";
import type { Tool } from "../src/types.ts";

function registry(tools: Tool[]): ToolRegistry {
  const map: ToolRegistry = new Map();
  for (const tool of tools) map.set(tool.name, tool);
  return map;
}

function makeEventTool(
  name: string,
  trigger: { signatureHeader?: string; secretEnvVar?: string } = {},
): Tool {
  return {
    name,
    description: "",
    trigger: { type: "event", ...trigger },
    async run() {},
  };
}

const ENV_KEYS = ["GITHUB_WEBHOOK_SECRET", "MY_SECRET", "MISSING_SECRET"];
const originalEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of ENV_KEYS) {
    originalEnv[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

function signedRequest(body: string, secret: string, header = "x-hub-signature-256"): Request {
  const digest = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  return new Request("http://localhost/webhook/hook", {
    method: "POST",
    body,
    headers: { [header]: digest, "content-type": "application/json" },
  });
}

describe("server webhook hardening", () => {
  test("registers a webhook tool when its secret env var is set and accepts a valid signature", async () => {
    process.env.MY_SECRET = "shh";
    let executed = false;
    const tool = makeEventTool("hook", { secretEnvVar: "MY_SECRET" });
    const app = createServer(registry([tool]), async () => {
      executed = true;
    });
    const res = await app.fetch(signedRequest('{"x":1}', "shh"));
    expect(res.status).toBe(200);
    expect(executed).toBe(true);
  });

  test("refuses to register a webhook tool whose declared secret env var is not set", async () => {
    const tool = makeEventTool("hook", { secretEnvVar: "MISSING_SECRET" });
    const app = createServer(registry([tool]), async () => {});
    const res = await app.fetch(
      new Request("http://localhost/webhook/hook", { method: "POST", body: "{}" }),
    );
    expect(res.status).toBe(404);
  });

  test("refuses to register a webhook tool that uses the default secret env var when GITHUB_WEBHOOK_SECRET is unset", async () => {
    const tool = makeEventTool("hook");
    const app = createServer(registry([tool]), async () => {});
    const res = await app.fetch(
      new Request("http://localhost/webhook/hook", { method: "POST", body: "{}" }),
    );
    expect(res.status).toBe(404);
  });

  test("returns 401 on invalid signature when tool is registered", async () => {
    process.env.MY_SECRET = "shh";
    const tool = makeEventTool("hook", { secretEnvVar: "MY_SECRET" });
    const app = createServer(registry([tool]), async () => {});
    const res = await app.fetch(signedRequest('{"x":1}', "wrong-secret"));
    expect(res.status).toBe(401);
  });

  test("/health returns 200", async () => {
    const app = createServer(registry([]), async () => {});
    const res = await app.fetch(new Request("http://localhost/health"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });
});
