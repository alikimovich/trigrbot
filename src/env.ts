export function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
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
