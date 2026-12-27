// Pure helpers for limit messages (no env, no network), so tests and routes can import them freely.

/** Seconds until the current fixed window ends (the database uses the same windows). */
export function retryAfterSeconds(windowSeconds: number, now = Date.now()): number {
  const ms = windowSeconds * 1000;
  return Math.max(1, Math.ceil((Math.floor(now / ms) * ms + ms - now) / 1000));
}

/** "Please try again in about 12 minutes." in plain words. */
export function tryAgainIn(seconds: number): string {
  if (seconds < 90) return "Please wait a minute and try again.";
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 90) return `Please try again in about ${minutes} minutes.`;
  const hours = Math.round(minutes / 60);
  return `Please try again in about ${hours} hour${hours === 1 ? "" : "s"}.`;
}
