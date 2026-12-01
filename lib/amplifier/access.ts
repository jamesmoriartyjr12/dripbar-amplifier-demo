import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export const ACCESS_KEY_HEADER = "x-demo-key";
export const JOB_TOKEN_HEADER = "x-job-token";
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
/** Multipart framing around the audio file; anything bigger is refused before it is read. */
export const MAX_BODY_BYTES = MAX_AUDIO_BYTES + 64 * 1024;
/** Shorter keys leave live mode off: a long random key can't be guessed even across many addresses. */
export const MIN_ACCESS_KEY_LENGTH = 24;

const FAILED_KEY_LIMIT = 10;
const FAILED_KEY_WINDOW_MS = 15 * 60_000;
const MAX_TRACKED_CLIENTS = 5000;

export type AccessResult =
  | { ok: true; key: string }
  | { ok: false; httpStatus: number; message: string };

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function readAccessKey(env: Env = process.env): string | null {
  const key = env.DEMO_ACCESS_KEY?.trim();
  return key && key.length >= MIN_ACCESS_KEY_LENGTH ? key : null;
}

/** Best-effort caller identity for rate limiting; the hosting proxy sets the first forwarded address. */
export function clientId(request: Request): string {
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Live analysis spends Amplifier credits, so it needs the access key from the shared link (`#key=`).
 * Wrong keys count against the caller's own address only, so one visitor can't lock out the presenter.
 */
export function checkAccess(
  request: Request,
  env: Env = process.env,
  now = Date.now(),
): AccessResult {
  const key = readAccessKey(env);
  if (!key) {
    return {
      ok: false,
      httpStatus: 403,
      message: `Live analysis needs DEMO_ACCESS_KEY (at least ${MIN_ACCESS_KEY_LENGTH} characters).`,
    };
  }
  const provided = request.headers.get(ACCESS_KEY_HEADER) ?? "";
  if (!provided) {
    return {
      ok: false,
      httpStatus: 403,
      message: "An access key is required for live analysis.",
    };
  }
  const bucket = `failed-key:${clientId(request)}`;
  if (budgetExhausted(bucket, FAILED_KEY_LIMIT, FAILED_KEY_WINDOW_MS, now)) {
    return {
      ok: false,
      httpStatus: 429,
      message: "Too many wrong access keys. Try again later.",
    };
  }
  if (safeEqual(provided, key)) return { ok: true, key };
  takeBudget(bucket, FAILED_KEY_LIMIT, FAILED_KEY_WINDOW_MS, now);
  return {
    ok: false,
    httpStatus: 403,
    message: "An access key is required for live analysis.",
  };
}

/** Ties a job id to this server, so the job proxy only answers for jobs it started. */
export function signJob(jobId: string, key: string): string {
  return createHmac("sha256", key).update(`job:${jobId}`).digest("base64url");
}

export function verifyJob(jobId: string, token: string, key: string): boolean {
  return token.length > 0 && safeEqual(token, signJob(jobId, key));
}

/**
 * Reads the body while counting bytes and stops as soon as it passes `max`, so an oversized upload is
 * never buffered whole. Returns null when the body is too large.
 */
export async function readLimitedBody(
  request: Request,
  max: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

interface Window {
  startedAt: number;
  count: number;
}

const windows = new Map<string, Window>();

/**
 * Small in-memory burst limit per server process. The account-wide daily cap and credit floor live
 * upstream (see `checkAccountAllowance` in routes), so they hold across every instance.
 */
export function takeBudget(
  bucket: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): boolean {
  const current = windows.get(bucket);
  if (!current || now - current.startedAt > windowMs) {
    if (windows.size >= MAX_TRACKED_CLIENTS) pruneWindows(windowMs, now);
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

function pruneWindows(windowMs: number, now: number) {
  for (const [bucket, window] of windows) {
    if (now - window.startedAt > windowMs) windows.delete(bucket);
  }
  if (windows.size >= MAX_TRACKED_CLIENTS) {
    const oldest = windows.keys().next().value;
    if (oldest !== undefined) windows.delete(oldest);
  }
}

export function resetBudgets() {
  windows.clear();
}
