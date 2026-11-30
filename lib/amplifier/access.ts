import "server-only";
import { timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export const PRESENTER_KEY_HEADER = "x-presenter-key";
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

export type AccessResult = { ok: true } | { ok: false; httpStatus: number; message: string };

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Live analysis needs a matching DEMO_PRESENTER_KEY header everywhere, including `next dev`:
 * Host and X-Forwarded-* headers are client-controlled, so they can't prove a request is local.
 */
export function checkPresenterAccess(request: Request, env: Env = process.env): AccessResult {
  const key = env.DEMO_PRESENTER_KEY?.trim();
  if (!key) {
    return { ok: false, httpStatus: 403, message: "Live analysis needs DEMO_PRESENTER_KEY to be set." };
  }
  const provided = request.headers.get(PRESENTER_KEY_HEADER) ?? "";
  return safeEqual(provided, key)
    ? { ok: true }
    : { ok: false, httpStatus: 403, message: "Presenter key required for live analysis." };
}

interface Window {
  startedAt: number;
  count: number;
}

const windows = new Map<string, Window>();

/** Small in-memory budget so a demo can't run up unbounded upstream calls. */
export function takeBudget(bucket: string, limit: number, windowMs: number, now = Date.now()): boolean {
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
