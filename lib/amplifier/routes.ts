import "server-only";
import {
  AmplifierError,
  countJobsSince,
  getCredits,
  getJob,
  readAmplifierConfig,
  submitVoiceAnalysis,
  type AmplifierConfig,
} from "./adapter";
import {
  clientId,
  JOB_TOKEN_HEADER,
  MAX_AUDIO_BYTES,
  MAX_BODY_BYTES,
  readLimitedBody,
  signJob,
  takeBudget,
  verifyJob,
} from "./access";
import { interpretJob } from "./interpret";

type Env = Record<string, string | undefined>;

const SUBMIT_LIMIT = 30;
const CLIENT_SUBMIT_LIMIT = 15;
const POLL_LIMIT = 200;
const BUDGET_WINDOW_MS = 15 * 60_000;
/** Account-wide, counted from Amplifier's own job list so every server instance sees the same total. */
export const DAILY_JOB_LIMIT = 60;
/** Live analysis pauses before the account runs dry (one check costs 75 credits). */
export const CREDIT_FLOOR = 300;
const DAY_MS = 24 * 60 * 60_000;
const JOB_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function failure(httpStatus: number, status: string, message: string) {
  return Response.json(
    { analysis: { kind: "failed", status, message } },
    { status: httpStatus },
  );
}

function fromError(error: unknown) {
  if (error instanceof AmplifierError) {
    return failure(
      error.httpStatus && error.httpStatus < 500 ? error.httpStatus : 502,
      error.status,
      error.message,
    );
  }
  return failure(500, "adapter error", "Live analysis failed unexpectedly.");
}

function guard(env: Env): AmplifierConfig | Response {
  const config = readAmplifierConfig(env);
  if (!config)
    return failure(
      503,
      "not configured",
      "Amplifier credentials are not configured on the server.",
    );
  return config;
}

/** Refuses when the account is near its credit floor or has hit the daily cap. Fails closed. */
async function checkAccountAllowance(
  config: AmplifierConfig,
  now: number,
): Promise<Response | null> {
  try {
    const [credits, today] = await Promise.all([
      getCredits(config),
      countJobsSince(config, now - DAY_MS),
    ]);
    if (credits < CREDIT_FLOOR)
      return failure(
        429,
        "credit floor reached",
        "Live analysis is paused to keep Amplifier credits in reserve.",
      );
    if (today >= DAILY_JOB_LIMIT)
      return failure(
        429,
        "daily limit reached",
        "Today's live analysis limit is reached. Use the labeled sample.",
      );
    return null;
  } catch (error) {
    return fromError(error);
  }
}

async function readAudio(request: Request): Promise<Blob | Response> {
  const body = await readLimitedBody(request, MAX_BODY_BYTES).catch(() => null);
  if (!body)
    return failure(
      413,
      "audio too large",
      "The recording is larger than this demo accepts.",
    );
  const form = await new Response(body, {
    headers: { "content-type": request.headers.get("content-type") ?? "" },
  })
    .formData()
    .catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0)
    return failure(400, "no audio", "No audio was received.");
  if (audio.size > MAX_AUDIO_BYTES)
    return failure(
      413,
      "audio too large",
      "The recording is larger than this demo accepts.",
    );
  return audio;
}

export async function handleAnalyze(
  request: Request,
  env: Env = process.env,
  overrides: Partial<AmplifierConfig> = {},
  now = Date.now(),
) {
  const guarded = guard(env);
  if (guarded instanceof Response) return guarded;
  const config = { ...guarded, ...overrides };

  const audio = await readAudio(request);
  if (audio instanceof Response) return audio;
  if (
    !takeBudget(
      `submit:${clientId(request)}`,
      CLIENT_SUBMIT_LIMIT,
      BUDGET_WINDOW_MS,
      now,
    ) ||
    !takeBudget("submit", SUBMIT_LIMIT, BUDGET_WINDOW_MS, now)
  ) {
    return failure(
      429,
      "demo limit reached",
      "Live analysis limit reached for now. Use the labeled sample.",
    );
  }
  const refused = await checkAccountAllowance(config, now);
  if (refused) return refused;

  try {
    const job = await submitVoiceAnalysis(config, audio);
    return Response.json({
      jobId: job.job_id,
      jobToken: signJob(job.job_id, guarded.apiKey),
      analysis: interpretJob(job),
    });
  } catch (error) {
    return fromError(error);
  }
}

export async function handleJob(
  request: Request,
  jobId: string,
  env: Env = process.env,
  overrides: Partial<AmplifierConfig> = {},
) {
  const guarded = guard(env);
  if (guarded instanceof Response) return guarded;
  if (!JOB_ID_PATTERN.test(jobId))
    return failure(400, "invalid job id", "That job id is not valid.");
  if (
    !verifyJob(
      jobId,
      request.headers.get(JOB_TOKEN_HEADER) ?? "",
      guarded.apiKey,
    )
  )
    return failure(403, "unknown job", "That job wasn't started by this demo.");
  if (!takeBudget("poll", POLL_LIMIT, BUDGET_WINDOW_MS)) {
    return failure(429, "demo limit reached", "Polling limit reached for now.");
  }

  try {
    const job = await getJob({ ...guarded, ...overrides }, jobId);
    return Response.json({ jobId: job.job_id, analysis: interpretJob(job) });
  } catch (error) {
    return fromError(error);
  }
}

/** Reveals only whether credentials are set. */
export function handleStatus(env: Env = process.env) {
  return Response.json({ live: readAmplifierConfig(env) !== null });
}
