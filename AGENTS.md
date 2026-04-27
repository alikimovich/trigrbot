---
description: 
alwaysApply: true
---

# Agent Guide

This project auto-loads tools from `src/tools/*.ts`.

## Bootstrapping a fresh install (for AI agents)

If a user has shared this repo with you and asked you to set it up, run:

```bash
bun run setup --non-interactive --json
```

Pass any credentials the user has shared via env vars (preferred) or flags:

- `TELEGRAM_BOT_TOKEN`, `ALLOWED_TELEGRAM_USERS` (required)
- `OWNER_TELEGRAM_USER`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_WEBHOOK_SECRET`, `PORT` (optional)

Parse the JSON output. Each item in `steps` has a `status`:
- `done` / `skipped` — already complete or not requested
- `failed` — a hard failure; surface the `message` to the user
- `needs-human` / `warning` — see the `humanActions` array

Each `humanActions` entry has an `instruction` field; report these to the user verbatim. Do **not** attempt to:

- Create a Telegram bot via @BotFather (requires interactive Telegram chat)
- Discover the user's Telegram user ID (requires the user to message a bot)
- Authenticate to Railway, Telegram, or other deploy targets

These are explicit human-only steps. The script exits 0 even when `needs-human` items are present — your job is to surface them, not to bypass them.

## When adding a new Telegram command tool

Use this checklist so the command shows up in Telegram:

1. Create a file in `src/tools/` with a default export `Tool`.
2. Use `trigger: { type: "command" }`.
3. Set a valid Telegram command name in `tool.name`:
   - lowercase letters, numbers, underscore only
   - max 32 characters
   - no dashes or spaces
4. Add helpful usage and missing-env messages in `run(ctx)`.
5. Run:
   - `bun run typecheck`
   - `bun run lint`
6. Commit and push so Railway deploys the new code.
7. Confirm deploy logs show app startup and command sync.
8. In Telegram, run `/tools` to verify command list from runtime.

## Important behavior

- Command tools are registered in bot handlers at process startup.
- Telegram menu commands are synced via `setMyCommands` at startup.
- If Railway did not restart on the new commit, new commands will not appear.

## Debug checklist when command is missing

1. Verify the tool file exists in deployed commit.
2. Verify `tool.trigger.type` is `command`.
3. Verify `tool.name` follows Telegram command constraints.
4. Verify Railway actually deployed the latest commit.
5. Check startup logs for:
   - "Telegram bot long polling started"
   - "Telegram command menu synced"
6. Run `/tools` in Telegram; if missing there too, tool was not loaded at runtime.
7. You can use Railway CLI to see what's happening with the app on prod.
