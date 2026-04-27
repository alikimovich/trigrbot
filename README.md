# trigrbot

Your personal Telegram bot that runs on your schedule, on trigger, or on command. Get weather updates, Hacker News digests, server error notifications, recent job postings from your dream company, or anything else — just add a file to wire it up. Works great with Claude Code: describe a tool, get a PR, merge it, and your bot updates in minutes. Built with Bun + TypeScript, designed to be deployed on [Railway](https://railway.app).

## Features

- **Auto-discovery** — tools are loaded from `src/tools/*.ts` at startup, no manual registration
- **Three trigger types** — `command` (Telegram), `cron` (scheduled), `event` (webhook)
- **Built-in context** — each tool gets `ctx.reply()`, `ctx.send()`, `ctx.callTool()`, and `ctx.db` (SQLite)
- **Hono HTTP server** — webhook endpoints at `/webhook/:toolname`, health check at `/health`
- **Scaffolding** — `bun run create-tool <name>` generates a new tool file

## Quick Start

```bash
git clone https://github.com/yourusername/trigrbot.git
cd trigrbot
bun run setup     # interactive: installs deps, writes .env, validates token
bun run dev
```

Then in Telegram: `/tools` to see available commands.

### Setup script

`bun run setup` is idempotent and works for both humans and AI agents:

- **Interactive (default in a TTY)** — prompts for `TELEGRAM_BOT_TOKEN`, `ALLOWED_TELEGRAM_USERS`, and other vars defined in `.env.example`.
- **Non-interactive** — pass values via flags or env vars; the script never prompts and emits a structured summary. Auto-enabled when stdin is not a TTY, or when `CI=true` / `AGENT=true`. Add `--json` for machine-readable output.

```bash
# AI-agent friendly (e.g., from Claude Code, Codex)
TELEGRAM_BOT_TOKEN=xxx ALLOWED_TELEGRAM_USERS=12345 \
  bun run setup --non-interactive --json
```

The script will:
1. Verify Bun is installed
2. `bun install --frozen-lockfile` (skipped if already installed)
3. Compose `.env` from inputs (never overwrites set values)
4. Validate the Telegram token via `getMe`
5. Run `bun run typecheck`
6. (Optional) `--docker` to build an image; `--with-tests` to run `bun test`

It also surfaces a "Human action required" list for items only a human can do, like obtaining a token from @BotFather.

### Manual setup

```bash
bun install
cp .env.example .env
# Fill in TELEGRAM_BOT_TOKEN and ALLOWED_TELEGRAM_USERS
bun run dev
```

## Creating a Tool

```bash
bun run create-tool mytool
```

This creates `src/tools/mytool.ts`. Edit it to define your tool:

```typescript
import type { Tool } from "../types.ts";

const tool: Tool = {
  name: "mytool",
  description: "Does something useful",
  trigger: { type: "command" },
  async run(ctx) {
    if (ctx.kind !== "command") return;
    await ctx.reply("Hello from mytool!");
  },
};

export default tool;
```

### Trigger Types

**Command** — responds to `/mytool` in Telegram:

```typescript
trigger: { type: "command" }
```

**Cron** — runs on a schedule:

```typescript
trigger: { type: "cron", cronExpression: "0 7 * * *", timezone: "America/Los_Angeles" }
```

**Event** — receives webhooks at `POST /webhook/mytool`:

```typescript
trigger: { type: "event", signatureHeader: "x-hub-signature-256", secretEnvVar: "MY_SECRET" }
```

### Context Helpers

| Method | Description |
|---|---|
| `ctx.reply(text)` | Reply in the active Telegram chat (command tools) |
| `ctx.send(text)` | Send a message to the bot owner |
| `ctx.callTool(name, opts?)` | Invoke another tool |
| `ctx.db` | SQLite database instance |
| `ctx.env` | Environment variables |
| `ctx.logger` | Structured logger |

## Scripts

| Command | Description |
|---|---|
| `bun run setup` | Idempotent setup (deps, .env, validation) |
| `bun run dev` | Start in watch mode |
| `bun run start` | Start in production mode |
| `bun run typecheck` | TypeScript check |
| `bun run test` | Run the test suite |
| `bun run create-tool <name>` | Scaffold a new tool |

## Deploy

Designed for Railway (see `railway.json`), but works anywhere Bun runs.

1. Set environment variables (see `.env.example`)
2. Start with `bun run start`
3. Health check: `GET /health`

### Self-host with Docker

```bash
docker build -t trigrbot .
docker run --env-file .env -p 3000:3000 trigrbot
```

Or let the setup script do the build:

```bash
bun run setup --docker
```

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Yes | Telegram bot token from @BotFather |
| `ALLOWED_TELEGRAM_USERS` | Yes | Comma-separated Telegram user IDs |
| `OWNER_TELEGRAM_USER` | No | Owner user ID for proactive messages |

Additional env vars depend on which tools you enable — each tool documents its own requirements.

## License

MIT
