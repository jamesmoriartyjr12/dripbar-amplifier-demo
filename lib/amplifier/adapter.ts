import "server-only";
import type { AmplifierJob } from "./interpret";
import { VOICE_MODEL } from "./signs";

export const DEFAULT_BASE_URL = "https://api.amplifierhealth.com";
const REQUEST_TIMEOUT_MS = 15_000;

export interface AmplifierConfig {
  accountId: string;
  apiKey: string;
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

type Env = Record<string, string | undefined>;

/**
 * Pasted credentials can carry line breaks, spaces or invisible characters, and any of those makes fetch
 * reject the header before a request is sent. Amplifier ids and keys are plain printable ASCII.
 */
function headerSafe(name: string, value: string | undefined): string {
  return (value ?? "")
    .replace(/[^\x21-\x7e]/g, "")
    .replace(new RegExp(`^(export)?${name}=`), "")
    .replace(/^(["'])(.*)\1$/, "$2");
}

/** Whether each credential looks complete, so a rejected key can be told apart without revealing anything of it. */
function credentialShape(config: AmplifierConfig): string {
  const id = /^acct_\S{12,}$/.test(config.accountId)
    ? "looks complete"
    : "looks wrong";
  const key = /^mak_\S{24,}$/.test(config.apiKey)
    ? "looks complete"
    : "looks incomplete";
  return `account id ${id}; key ${key}`;
}

/** A short reason such as ENOTFOUND for the presenter; never the message, which can quote header values. */
function networkReason(error: unknown): string {
  const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
  const code = typeof cause?.code === "string" ? cause.code : null;
  const name = error instanceof Error ? error.name : null;
  const reason = code ?? name ?? "unknown";
  return /^[A-Za-z_]{1,40}$/.test(reason) ? reason : "unknown";
}

export function readAmplifierConfig(
  env: Env = process.env,
): AmplifierConfig | null {
  const accountId = headerSafe(
    "AMPLIFIER_ACCOUNT_ID",
    env.AMPLIFIER_ACCOUNT_ID,
  );
  // AMPLIFIER_SECRET_KEY takes precedence: the hosted app's AMPLIFIER_API_KEY holds a stale value.
  const apiKey =
    headerSafe("AMPLIFIER_SECRET_KEY", env.AMPLIFIER_SECRET_KEY) ||
    headerSafe("AMPLIFIER_API_KEY", env.AMPLIFIER_API_KEY);
  if (!accountId || !apiKey) return null;
  return {
    accountId,
    apiKey,
    baseUrl: (env.AMPLIFIER_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(
      /\/+$/,
      "",
    ),
  };
}

/** Error surfaced to the presenter with the upstream status, never the payload. */
export class AmplifierError extends Error {
  constructor(
    public readonly status: string,
    message: string,
    public readonly httpStatus?: number,
  ) {
    super(message);
    this.name = "AmplifierError";
  }
}

async function call(
  config: AmplifierConfig,
  path: string,
  init: RequestInit,
): Promise<unknown> {
  const doFetch = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${config.baseUrl}${path}`, {
      ...init,
      headers: {
        "X-Account-ID": config.accountId,
        "X-API-Key": config.apiKey,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(config.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AmplifierError(
      timedOut ? "request timeout" : `network error (${networkReason(error)})`,
      timedOut
        ? "Amplifier did not respond in time."
        : "Could not reach Amplifier.",
    );
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const err = (body ?? {}) as { code?: unknown; message?: unknown };
    const code = typeof err.code === "string" ? err.code : "ERROR";
    const message =
      typeof err.message === "string"
        ? err.message
        : `Amplifier returned HTTP ${response.status}.`;
    throw new AmplifierError(
      response.status === 401
        ? `HTTP 401 ${code} (${credentialShape(config)})`
        : `HTTP ${response.status} ${code}`,
      message,
      response.status,
    );
  }
  return body;
}

function asJob(body: unknown): AmplifierJob {
  const job = body as Partial<AmplifierJob> | null;
  if (
    !job ||
    typeof job.job_id !== "string" ||
    typeof job.status !== "string"
  ) {
    throw new AmplifierError(
      "invalid response",
      "Amplifier returned an unexpected response.",
    );
  }
  return {
    job_id: job.job_id,
    status: job.status,
    audio_duration_seconds: job.audio_duration_seconds,
    model_name: job.model_name,
    model_version: job.model_version,
    result: job.result ?? null,
  };
}

/** Scores the recording against every sign in the demo's model with one upstream job. */
export async function submitVoiceAnalysis(
  config: AmplifierConfig,
  audio: Blob,
): Promise<AmplifierJob> {
  const form = new FormData();
  // Amplifier rejects uploads without an audio content type (400 UNSUPPORTED_FORMAT).
  form.append("audio", new Blob([audio], { type: "audio/wav" }), "intake.wav");
  return asJob(
    await call(config, `/v2/models/${VOICE_MODEL}/analyze`, {
      method: "POST",
      body: form,
    }),
  );
}

export async function getJob(
  config: AmplifierConfig,
  jobId: string,
): Promise<AmplifierJob> {
  return asJob(
    await call(config, `/v2/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
    }),
  );
}

export async function getCredits(config: AmplifierConfig): Promise<number> {
  const body = (await call(config, "/v2/account/credits", {
    method: "GET",
  })) as {
    credits?: unknown;
  } | null;
  if (typeof body?.credits !== "number")
    throw new AmplifierError(
      "invalid response",
      "Amplifier returned an unexpected response.",
    );
  return body.credits;
}

const MAX_JOB_PAGES = 5;

/** Jobs the whole account started since `since` (ms). Amplifier lists jobs newest first. */
export async function countJobsSince(
  config: AmplifierConfig,
  since: number,
): Promise<number> {
  let count = 0;
  for (let page = 0; page < MAX_JOB_PAGES; page++) {
    const body = (await call(config, `/v2/jobs?page=${page}`, {
      method: "GET",
    })) as {
      jobs?: { created_at?: unknown }[];
      total_pages?: unknown;
    } | null;
    const jobs = body?.jobs;
    if (!Array.isArray(jobs))
      throw new AmplifierError(
        "invalid response",
        "Amplifier returned an unexpected response.",
      );
    for (const job of jobs) {
      const created =
        typeof job.created_at === "string" ? Date.parse(job.created_at) : NaN;
      if (!(created >= since)) return count;
      count += 1;
    }
    if (typeof body?.total_pages !== "number" || page + 1 >= body.total_pages)
      return count;
  }
  return count;
}
