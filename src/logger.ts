type Meta = Record<string, unknown> | undefined;

function log(level: "INFO" | "ERROR", message: string, meta?: Meta): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    message,
    ...(meta ? { meta } : {}),
  };
  console.log(JSON.stringify(payload));
}

export const logger = {
  info: (message: string, meta?: Meta) => log("INFO", message, meta),
  error: (message: string, meta?: Meta) => log("ERROR", message, meta),
};
