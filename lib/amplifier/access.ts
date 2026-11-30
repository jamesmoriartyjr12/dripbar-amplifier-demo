import "server-only";
import { timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export const PRESENTER_KEY_HEADER = "x-presenter-key";
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

export type AccessResult =
  { ok: true } | { ok: false; httpStatus: number; message: string };

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const FAILED_KEY_LIMIT = 20;
const FAILED_KEY_WINDOW_MS = 15 * 60_000;

/**
 * Live analysis needs a matching DEMO_PRESENTER_KEY header everywhere, including `next dev`:
 * Host and X-Forwarded-* headers are client-controlled, so they can't prove a request is local.
 * Wrong keys draw on a shared budget; once it runs out, every key is refused until the window resets,
 * so the key can't be brute-forced (at the cost of locking the presenter out for that window).
 */
export function checkPresenterAccess(
  request: Request,
  env: Env = process.env,
  now = Date.now(),
): AccessResult {
  const key = env.DEMO_PRESENTER_KEY?.trim();
  if (!key) {
    return {
      ok: false,
      httpStatus: 403,
      message: "Live analysis needs DEMO_PRESENTER_KEY to be set.",
    };
  }
  const provided = request.headers.get(PRESENTER_KEY_HEADER) ?? "";
  if (!provided)
    return {
      ok: false,
      httpStatus: 403,
      message: "Presenter key required for live analysis.",
    };
  if (
    budgetExhausted("failed-key", FAILED_KEY_LIMIT, FAILED_KEY_WINDOW_MS, now)
  ) {
    return {
      ok: false,
      httpStatus: 429,
      message: "Too many wrong presenter keys. Try again later.",
    };
  }
  if (safeEqual(provided, key)) return { ok: true };
  takeBudget("failed-key", FAILED_KEY_LIMIT, FAILED_KEY_WINDOW_MS, now);
  return {
    ok: false,
    httpStatus: 403,
    message: "Presenter key required for live analysis.",
  };
}

interface Window {
  startedAt: number;
  count: number;
}

const windows = new Map<string, Window>();

/** Small in-memory budget so a demo can't run up unbounded upstream calls. */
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

function budgetExhausted(
  bucket: string,
  limit: number,
  windowMs: number,
  now: number,
): boolean {
  const current = windows.get(bucket);
  return Boolean(
    current && now - current.startedAt <= windowMs && current.count >= limit,
  );
}

export function resetBudgets() {
  windows.clear();
}
