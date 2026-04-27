#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";

type StepStatus = "done" | "skipped" | "needs-human" | "failed" | "warning";

type Step = {
  id: string;
  title: string;
  status: StepStatus;
  message?: string;
  instruction?: string;
};

type HumanAction = {
  id: string;
  title: string;
  instruction: string;
};

type Args = {
  telegramToken?: string;
  allowedUsers?: string;
  ownerUser?: string;
  anthropicKey?: string;
  githubToken?: string;
  githubWebhookSecret?: string;
  port?: string;
  nonInteractive: boolean;
  json: boolean;
  docker: boolean;
  withTests: boolean;
  skipValidate: boolean;
  help: boolean;
};

const HELP_TEXT = `Usage: bun run setup [options]

Idempotent installer for trigrbot. Designed to be run by humans or AI agents.

Inputs (flags override env vars; missing values prompt in interactive mode):
  --telegram-token <token>       TELEGRAM_BOT_TOKEN
  --allowed-users <ids>          ALLOWED_TELEGRAM_USERS (comma-separated)
  --owner-user <id>              OWNER_TELEGRAM_USER
  --anthropic-key <key>          ANTHROPIC_API_KEY
  --github-token <token>         GITHUB_TOKEN
  --github-webhook-secret <s>    GITHUB_WEBHOOK_SECRET
  --port <port>                  PORT (default 3000)

Modes:
  --non-interactive              Never prompt; fail/needs-human on missing required input
  --json                         Emit machine-readable JSON summary
  --docker                       Also build a Docker image (requires Docker)
  --with-tests                   Also run \`bun test\` after typecheck
  --skip-validate                Skip Telegram getMe validation

  --help                         Show this help

Non-interactive mode is auto-enabled when stdin is not a TTY, when CI=true,
or when AGENT=true.

Exit code:
  0  All required steps completed (any needs-human items are reported but do
     not fail the run).
  1  A required step failed (missing Bun, install error, typecheck error).
`;

function parseArgs(argv: string[]): Args {
  const args: Args = {
    nonInteractive: false,
    json: false,
    docker: false,
    withTests: false,
    skipValidate: false,
    help: false,
  };

  const take = (i: number): string => {
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Flag ${argv[i]} requires a value`);
    }
    return value;
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    switch (flag) {
      case "--telegram-token":
        args.telegramToken = take(i);
        i++;
        break;
      case "--allowed-users":
        args.allowedUsers = take(i);
        i++;
        break;
      case "--owner-user":
        args.ownerUser = take(i);
        i++;
        break;
      case "--anthropic-key":
        args.anthropicKey = take(i);
        i++;
        break;
      case "--github-token":
        args.githubToken = take(i);
        i++;
        break;
      case "--github-webhook-secret":
        args.githubWebhookSecret = take(i);
        i++;
        break;
      case "--port":
        args.port = take(i);
        i++;
        break;
      case "--non-interactive":
        args.nonInteractive = true;
        break;
      case "--json":
        args.json = true;
        break;
      case "--docker":
        args.docker = true;
        break;
      case "--with-tests":
        args.withTests = true;
        break;
      case "--skip-validate":
        args.skipValidate = true;
        break;
      case "-h":
      case "--help":
        args.help = true;
        break;
      default:
        throw new Error(`Unknown flag: ${flag}`);
    }
  }

  return args;
}

export function isNonInteractiveMode(
  args: Pick<Args, "nonInteractive">,
  env: Record<string, string | undefined>,
  isTty: boolean,
): boolean {
  if (args.nonInteractive) return true;
  if (env.CI === "true" || env.CI === "1") return true;
  if (env.AGENT === "true" || env.AGENT === "1") return true;
  if (!isTty) return true;
  return false;
}

type EnvExampleEntry = { value: string; comment: string };

export function parseEnvFile(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1);
    const hashIdx = value.indexOf(" #");
    if (hashIdx !== -1) value = value.slice(0, hashIdx);
    value = value.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    map.set(key, value);
  }
  return map;
}

export function parseEnvExample(content: string): Map<string, EnvExampleEntry> {
  const map = new Map<string, EnvExampleEntry>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const rest = trimmed.slice(eq + 1);
    const hashIdx = rest.indexOf("#");
    const value =
      (hashIdx === -1 ? rest : rest.slice(0, hashIdx)).trim();
    const comment = hashIdx === -1 ? "" : rest.slice(hashIdx + 1).trim();
    map.set(key, { value, comment });
  }
  return map;
}

export function mergeEnv(
  existing: Map<string, string>,
  incoming: Map<string, string>,
): { merged: Map<string, string>; added: string[]; updated: string[] } {
  const merged = new Map(existing);
  const added: string[] = [];
  const updated: string[] = [];
  for (const [key, value] of incoming) {
    if (!value) continue;
    if (!merged.has(key) || merged.get(key) === "") {
      if (merged.has(key)) updated.push(key);
      else added.push(key);
      merged.set(key, value);
    }
  }
  return { merged, added, updated };
}

function maskSecret(value: string): string {
  if (!value) return "";
  if (value.length <= 8) return "*".repeat(value.length);
  return `${value.slice(0, 4)}…${value.slice(-2)}`;
}

const SECRET_KEYS = new Set([
  "TELEGRAM_BOT_TOKEN",
  "ANTHROPIC_API_KEY",
  "GITHUB_TOKEN",
  "GITHUB_WEBHOOK_SECRET",
]);

const REQUIRED_KEYS = ["TELEGRAM_BOT_TOKEN", "ALLOWED_TELEGRAM_USERS"] as const;

const HUMAN_INSTRUCTIONS: Record<string, string> = {
  TELEGRAM_BOT_TOKEN:
    "Open Telegram, message @BotFather, run /newbot, then paste the token into .env as TELEGRAM_BOT_TOKEN.",
  ALLOWED_TELEGRAM_USERS:
    "In Telegram, message @userinfobot to learn your numeric user ID, then put it in .env as ALLOWED_TELEGRAM_USERS (comma-separated for multiple).",
};

function serializeEnv(
  values: Map<string, string>,
  comments: Map<string, string>,
  order: string[],
): string {
  const lines: string[] = [];
  for (const key of order) {
    const value = values.get(key) ?? "";
    const comment = comments.get(key);
    lines.push(comment ? `${key}=${value} # ${comment}` : `${key}=${value}`);
  }
  return lines.join("\n") + "\n";
}

async function runCommand(
  cmd: string[],
  options: { cwd?: string } = {},
): Promise<{ ok: boolean; stdout: string; stderr: string; exitCode: number }> {
  const proc = Bun.spawn({
    cmd,
    cwd: options.cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const exitCode = await proc.exited;
  return { ok: exitCode === 0, stdout, stderr, exitCode };
}

async function stepPreflight(): Promise<Step> {
  const result = await runCommand(["bun", "--version"]);
  if (!result.ok) {
    return {
      id: "preflight",
      title: "Check Bun runtime",
      status: "failed",
      message: "Bun is not installed.",
      instruction:
        "Install Bun: curl -fsSL https://bun.sh/install | bash, then re-run `bun run setup`.",
    };
  }
  return {
    id: "preflight",
    title: "Check Bun runtime",
    status: "done",
    message: `Bun ${result.stdout.trim()} detected.`,
  };
}

async function stepInstall(repoRoot: string): Promise<Step> {
  const grammyDir = resolve(repoRoot, "node_modules", "grammy");
  if (existsSync(grammyDir)) {
    return {
      id: "install",
      title: "Install dependencies",
      status: "skipped",
      message: "node_modules/grammy present; assuming deps installed.",
    };
  }
  const result = await runCommand(["bun", "install", "--frozen-lockfile"], {
    cwd: repoRoot,
  });
  if (!result.ok) {
    return {
      id: "install",
      title: "Install dependencies",
      status: "failed",
      message: `bun install failed (${result.exitCode}): ${result.stderr.trim().slice(0, 500)}`,
    };
  }
  return {
    id: "install",
    title: "Install dependencies",
    status: "done",
    message: "bun install --frozen-lockfile succeeded.",
  };
}

async function promptValue(label: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`${label}: `);
    return answer.trim();
  } finally {
    rl.close();
  }
}

async function stepComposeEnv(
  args: Args,
  env: Record<string, string | undefined>,
  repoRoot: string,
  nonInteractive: boolean,
): Promise<{ step: Step; humanActions: HumanAction[]; tokenForValidation?: string }> {
  const examplePath = resolve(repoRoot, ".env.example");
  const envPath = resolve(repoRoot, ".env");
  const exampleContent = await readFile(examplePath, "utf8");
  const example = parseEnvExample(exampleContent);

  const envExisted = existsSync(envPath);
  const existing = envExisted
    ? parseEnvFile(await readFile(envPath, "utf8"))
    : new Map<string, string>();

  const fromInputs = new Map<string, string>();
  const inputMap: Record<string, string | undefined> = {
    TELEGRAM_BOT_TOKEN: args.telegramToken ?? env.TELEGRAM_BOT_TOKEN,
    ALLOWED_TELEGRAM_USERS: args.allowedUsers ?? env.ALLOWED_TELEGRAM_USERS,
    OWNER_TELEGRAM_USER: args.ownerUser ?? env.OWNER_TELEGRAM_USER,
    ANTHROPIC_API_KEY: args.anthropicKey ?? env.ANTHROPIC_API_KEY,
    GITHUB_TOKEN: args.githubToken ?? env.GITHUB_TOKEN,
    GITHUB_WEBHOOK_SECRET: args.githubWebhookSecret ?? env.GITHUB_WEBHOOK_SECRET,
    PORT: args.port ?? env.PORT ?? example.get("PORT")?.value,
  };
  for (const [key, value] of Object.entries(inputMap)) {
    if (value && value.trim()) fromInputs.set(key, value.trim());
  }

  if (!nonInteractive) {
    for (const key of REQUIRED_KEYS) {
      if (existing.get(key) || fromInputs.get(key)) continue;
      const hint = HUMAN_INSTRUCTIONS[key];
      if (hint) process.stdout.write(`${hint}\n`);
      const value = await promptValue(`Enter ${key}`);
      if (value) fromInputs.set(key, value);
    }
  }

  const { merged, added, updated } = mergeEnv(existing, fromInputs);

  const order = [...example.keys()];
  const seen = new Set(order);
  for (const key of merged.keys()) {
    if (!seen.has(key)) {
      order.push(key);
      seen.add(key);
    }
  }
  const comments = new Map<string, string>();
  for (const [key, entry] of example) {
    if (entry.comment) comments.set(key, entry.comment);
  }

  if (added.length > 0 || updated.length > 0 || !envExisted) {
    await writeFile(envPath, serializeEnv(merged, comments, order), { mode: 0o600 });
  }

  const humanActions: HumanAction[] = [];
  for (const key of REQUIRED_KEYS) {
    if (!merged.get(key)) {
      humanActions.push({
        id: `env:${key}`,
        title: `Set ${key} in .env`,
        instruction: HUMAN_INSTRUCTIONS[key] ?? `Set ${key} in .env`,
      });
    }
  }

  const sample = [...added, ...updated]
    .map((key) => (SECRET_KEYS.has(key) ? `${key}=${maskSecret(merged.get(key) ?? "")}` : `${key}=${merged.get(key)}`))
    .join(", ");

  let status: StepStatus = "done";
  let message: string;
  if (added.length === 0 && updated.length === 0) {
    status = "skipped";
    message = envExisted
      ? ".env already complete; no changes."
      : ".env created from template; required values still missing.";
  } else {
    message = `Wrote .env (${added.length} added, ${updated.length} updated).${
      sample ? ` Keys: ${sample}` : ""
    }`;
  }

  return {
    step: { id: "compose-env", title: "Compose .env", status, message },
    humanActions,
    tokenForValidation: merged.get("TELEGRAM_BOT_TOKEN") ?? undefined,
  };
}

async function stepValidateTelegram(
  token: string | undefined,
  skip: boolean,
): Promise<Step> {
  if (skip) {
    return {
      id: "validate-telegram",
      title: "Validate Telegram token",
      status: "skipped",
      message: "Skipped via --skip-validate.",
    };
  }
  if (!token) {
    return {
      id: "validate-telegram",
      title: "Validate Telegram token",
      status: "needs-human",
      message: "No TELEGRAM_BOT_TOKEN set yet.",
      instruction: HUMAN_INSTRUCTIONS.TELEGRAM_BOT_TOKEN,
    };
  }
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return {
        id: "validate-telegram",
        title: "Validate Telegram token",
        status: "warning",
        message: `Telegram getMe returned ${response.status}; token may be invalid.`,
      };
    }
    const data = (await response.json()) as { result?: { username?: string } };
    const username = data.result?.username ?? "unknown";
    return {
      id: "validate-telegram",
      title: "Validate Telegram token",
      status: "done",
      message: `Token valid. Bot @${username}.`,
    };
  } catch (error) {
    return {
      id: "validate-telegram",
      title: "Validate Telegram token",
      status: "warning",
      message: `Network error reaching Telegram: ${
        error instanceof Error ? error.message : String(error)
      }`,
    };
  }
}

async function stepTypecheck(repoRoot: string): Promise<Step> {
  const result = await runCommand(["bun", "run", "typecheck"], { cwd: repoRoot });
  if (!result.ok) {
    return {
      id: "typecheck",
      title: "TypeScript typecheck",
      status: "failed",
      message: `bun run typecheck failed:\n${result.stdout}\n${result.stderr}`.slice(0, 1000),
    };
  }
  return {
    id: "typecheck",
    title: "TypeScript typecheck",
    status: "done",
    message: "bun run typecheck passed.",
  };
}

async function stepDocker(enabled: boolean, repoRoot: string): Promise<Step> {
  if (!enabled) {
    return {
      id: "docker",
      title: "Build Docker image",
      status: "skipped",
      message: "Pass --docker to enable.",
    };
  }
  const probe = await runCommand(["docker", "--version"]);
  if (!probe.ok) {
    return {
      id: "docker",
      title: "Build Docker image",
      status: "warning",
      message: "Docker is not available on PATH; skipping image build.",
    };
  }
  const build = await runCommand(["docker", "build", "-t", "trigrbot", "."], {
    cwd: repoRoot,
  });
  if (!build.ok) {
    return {
      id: "docker",
      title: "Build Docker image",
      status: "failed",
      message: `docker build failed (${build.exitCode}): ${build.stderr.trim().slice(0, 500)}`,
    };
  }
  return {
    id: "docker",
    title: "Build Docker image",
    status: "done",
    message: "Built image trigrbot:latest.",
  };
}

async function stepTests(enabled: boolean, repoRoot: string): Promise<Step> {
  if (!enabled) {
    return {
      id: "tests",
      title: "Run tests",
      status: "skipped",
      message: "Pass --with-tests to enable.",
    };
  }
  const result = await runCommand(["bun", "test"], { cwd: repoRoot });
  if (!result.ok) {
    return {
      id: "tests",
      title: "Run tests",
      status: "failed",
      message: `bun test failed (${result.exitCode}):\n${result.stderr.trim().slice(0, 500)}`,
    };
  }
  return {
    id: "tests",
    title: "Run tests",
    status: "done",
    message: "bun test passed.",
  };
}

const STATUS_GLYPH: Record<StepStatus, string> = {
  done: "✅",
  skipped: "·",
  "needs-human": "🙋",
  failed: "❌",
  warning: "⚠️",
};

function formatHumanSummary(
  steps: Step[],
  humanActions: HumanAction[],
  ok: boolean,
): string {
  const lines = ["", "trigrbot setup summary", "═══════════════════════"];
  for (const step of steps) {
    lines.push(`${STATUS_GLYPH[step.status]} ${step.title} — ${step.message ?? step.status}`);
  }
  if (humanActions.length > 0) {
    lines.push("", "Human action required:");
    for (const action of humanActions) {
      lines.push(`  • ${action.title}`);
      lines.push(`      ${action.instruction}`);
    }
  }
  lines.push("");
  lines.push(ok ? "Setup completed." : "Setup failed — see errors above.");
  return lines.join("\n");
}

async function main(): Promise<number> {
  let args: Args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n\n`);
    process.stderr.write(HELP_TEXT);
    return 1;
  }

  if (args.help) {
    process.stdout.write(HELP_TEXT);
    return 0;
  }

  const repoRoot = process.cwd();
  const nonInteractive = isNonInteractiveMode(args, process.env, Boolean(process.stdin.isTTY));

  const steps: Step[] = [];
  const humanActions: HumanAction[] = [];

  const preflight = await stepPreflight();
  steps.push(preflight);
  if (preflight.status === "failed") {
    return emit(args, nonInteractive, steps, humanActions, false);
  }

  const install = await stepInstall(repoRoot);
  steps.push(install);
  if (install.status === "failed") {
    return emit(args, nonInteractive, steps, humanActions, false);
  }

  const compose = await stepComposeEnv(args, process.env, repoRoot, nonInteractive);
  steps.push(compose.step);
  humanActions.push(...compose.humanActions);

  const validate = await stepValidateTelegram(compose.tokenForValidation, args.skipValidate);
  steps.push(validate);
  if (validate.status === "needs-human" && validate.instruction) {
    humanActions.push({
      id: "validate-telegram",
      title: "Provide a valid Telegram bot token",
      instruction: validate.instruction,
    });
  }

  steps.push(await stepTypecheck(repoRoot));
  steps.push(await stepDocker(args.docker, repoRoot));
  steps.push(await stepTests(args.withTests, repoRoot));

  const ok = !steps.some((s) => s.status === "failed");
  return emit(args, nonInteractive, steps, humanActions, ok);
}

function emit(
  args: Args,
  nonInteractive: boolean,
  steps: Step[],
  humanActions: HumanAction[],
  ok: boolean,
): number {
  if (args.json) {
    const dedupedActions = Array.from(
      new Map(humanActions.map((a) => [a.id, a])).values(),
    );
    process.stdout.write(
      JSON.stringify(
        {
          ok,
          mode: nonInteractive ? "non-interactive" : "interactive",
          steps,
          humanActions: dedupedActions,
        },
        null,
        2,
      ) + "\n",
    );
  } else {
    process.stdout.write(formatHumanSummary(steps, humanActions, ok));
    process.stdout.write("\n");
  }
  return ok ? 0 : 1;
}

if (import.meta.main) {
  main().then((code) => process.exit(code));
}
