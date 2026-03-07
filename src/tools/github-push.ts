import type { Tool } from "../types.ts";

const tool: Tool = {
  name: "githubpush",
  description: "Ignore GitHub push events",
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
    if (eventName && eventName !== "push") {
      return;
    }
  },
};

export default tool;
