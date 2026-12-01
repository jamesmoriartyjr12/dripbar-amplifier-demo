import "server-only";

export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

interface Window {
  startedAt: number;
  count: number;
}

const windows = new Map<string, Window>();

/**
 * Small in-memory budget so a public demo can't run up unbounded upstream calls (each analysis spends
 * Amplifier credits). Per server process, so it caps cost per instance rather than globally.
 */
export function takeBudget(
  bucket: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): boolean {
  const current = windows.get(bucket);
  if (!current || now - current.startedAt > windowMs) {
    windows.set(bucket, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

export function resetBudgets() {
  windows.clear();
}
