import type { Tool } from "../types.ts";

type DeploymentStatusPayload = {
  repository?: { full_name?: string };
  deployment?: { environment?: string; sha?: string; ref?: string };
  deployment_status?: {
    state?: string;
    environment_url?: string;
    target_url?: string;
  };
  sender?: { login?: string };
};

const tool: Tool = {
  name: "githubdeploy",
  description: "Notify Telegram when a GitHub deployment is ready",
  trigger: {
    type: "event",
    signatureHeader: "x-hub-signature-256",
    secretEnvVar: "GITHUB_WEBHOOK_SECRET",
  },
  async run(ctx) {
    if (ctx.kind !== "event") {
      return;
    }

    const eventName = (ctx.headers["x-github-event"] ?? "").toLowerCase();
    if (eventName && eventName !== "deployment_status") {
      return;
    }

    const payload = (ctx.payload ?? {}) as DeploymentStatusPayload;
    const state = payload.deployment_status?.state?.toLowerCase();
    if (state !== "success") {
      return;
    }

    const repo = payload.repository?.full_name ?? "unknown-repo";
    const environment = payload.deployment?.environment ?? "production";
    const ref = payload.deployment?.ref ?? payload.deployment?.sha?.slice(0, 7) ?? "unknown";
    const url =
      payload.deployment_status?.environment_url ?? payload.deployment_status?.target_url ?? "";
    const actor = payload.sender?.login ?? "unknown";

    await ctx.send(
      [
        "Deployment ready ✅",
        `Repo: ${repo}`,
        `Environment: ${environment}`,
        `Ref: ${ref}`,
        `By: ${actor}`,
        url ? `URL: ${url}` : "URL: n/a",
      ].join("\n"),
    );
  },
};

export default tool;
