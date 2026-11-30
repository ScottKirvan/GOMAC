/**
 * Lightweight structured logger for `gomac-tourguide` (captured by `journalctl -u gomac-tourguide`).
 */

export function logInfo(scope: string, message: string, detail?: unknown): void {
  const extra = detail !== undefined ? ` ${JSON.stringify(detail)}` : "";
  console.log(`[INFO] [${scope}] ${message}${extra}`);
}

export function logWarn(scope: string, message: string, detail?: unknown): void {
  const extra = detail !== undefined ? ` ${JSON.stringify(detail)}` : "";
  console.warn(`[WARN] [${scope}] ${message}${extra}`);
}

export function logError(scope: string, message: string, detail?: unknown): void {
  const extra = detail !== undefined ? ` ${JSON.stringify(detail)}` : "";
  console.error(`[ERROR] [${scope}] ${message}${extra}`);
}
