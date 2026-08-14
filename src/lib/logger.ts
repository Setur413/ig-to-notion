// Structured JSON logger. Deliberately strips known-sensitive keys so a stray
// `logger.info("token response", data)` can't leak an access token or secret.

const REDACT_KEYS = new Set([
  "access_token",
  "accesstoken",
  "encrypted_access_token",
  "client_secret",
  "app_secret",
  "authorization",
  "token_encryption_key",
  "cron_secret",
]);

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        REDACT_KEYS.has(k.toLowerCase()) ? "[REDACTED]" : redact(v),
      ])
    );
  }
  return value;
}

type Level = "debug" | "info" | "warn" | "error";

function log(level: Level, message: string, meta?: Record<string, unknown>) {
  const entry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...(meta ? { meta: redact(meta) } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (message: string, meta?: Record<string, unknown>) => log("debug", message, meta),
  info: (message: string, meta?: Record<string, unknown>) => log("info", message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => log("warn", message, meta),
  error: (message: string, meta?: Record<string, unknown>) => log("error", message, meta),
};
