export const REQUIRED_ENV_VARS = [
  "TELEGRAM_BOT_TOKEN",
  "ALLOWED_TELEGRAM_USERS",
] as const;

export type RequiredEnvVar = (typeof REQUIRED_ENV_VARS)[number];

export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export function getMissingRequiredEnv(
  source: Record<string, string | undefined> = process.env,
): RequiredEnvVar[] {
  return REQUIRED_ENV_VARS.filter((name) => {
    const value = source[name];
    return value === undefined || value.trim() === "";
  });
}

export class MissingEnvError extends Error {
  readonly missing: RequiredEnvVar[];
  constructor(missing: RequiredEnvVar[]) {
    const lines = [
      "Missing required environment variables:",
      ...missing.map((name) => `  - ${name}`),
      "",
      "Run `bun run setup` to configure them, or copy .env.example to .env and fill them in.",
    ];
    super(lines.join("\n"));
    this.name = "MissingEnvError";
    this.missing = missing;
  }
}

export function assertRequiredEnv(
  source: Record<string, string | undefined> = process.env,
): void {
  const missing = getMissingRequiredEnv(source);
  if (missing.length === 0) {
    return;
  }
  throw new MissingEnvError(missing);
}

export function getAllowedUserIds(): number[] {
  const value = process.env.ALLOWED_TELEGRAM_USERS ?? "";
  return value
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
    .map((id) => Number.parseInt(id, 10))
    .filter((id) => Number.isFinite(id));
}

export function getOwnerUserId(): number | null {
  const explicit = process.env.OWNER_TELEGRAM_USER;
  if (explicit) {
    const id = Number.parseInt(explicit, 10);
    if (Number.isFinite(id)) {
      return id;
    }
  }
  const ids = getAllowedUserIds();
  return ids.length > 0 ? ids[0] : null;
}
