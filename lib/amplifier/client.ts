import type { VoiceAnalysis } from "./interpret";
import type { VoiceRecord } from "@/lib/demo/state";

export const POLL_INTERVAL_MS = 3000;
export const MAX_WAIT_MS = 45_000;

interface Options {
  accessKey?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  signal?: AbortSignal;
  onStatus?: (status: string) => void;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function toRecord(
  analysis: VoiceAnalysis | undefined,
  fallbackStatus: string,
): VoiceRecord | null {
  if (!analysis)
    return {
      source: "live",
      kind: "failed",
      status: fallbackStatus,
      message: "No analysis was returned.",
    };
  switch (analysis.kind) {
    case "pending":
      return null;
    case "signal":
      return {
        source: "live",
        kind: "signal",
        sign: analysis.sign,
        level: analysis.level,
        also: analysis.also,
        issues: analysis.issues,
      };
    case "unsuitable":
      return {
        source: "live",
        kind: "unsuitable",
        level: analysis.level,
        issues: analysis.issues,
      };
    case "failed":
      return {
        source: "live",
        kind: "failed",
        status: analysis.status,
        message: analysis.message,
      };
  }
}

async function readAnalysis(
  response: Response,
): Promise<{ jobId?: string; jobToken?: string; analysis?: VoiceAnalysis }> {
  return (await response.json().catch(() => ({}))) as {
    jobId?: string;
    jobToken?: string;
    analysis?: VoiceAnalysis;
  };
}

/** Submits one recording and polls with a bounded wait. Always resolves to a record. */
export async function analyzeLive(
  audio: Blob,
  options: Options = {},
): Promise<VoiceRecord> {
  const doFetch = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const headers: Record<string, string> = options.accessKey
    ? { "x-demo-key": options.accessKey }
    : {};
  const startedAt = now();

  try {
    const form = new FormData();
    form.append("audio", audio, "intake.wav");
    options.onStatus?.("uploading");
    const submitted = await doFetch("/api/amplifier/analyze", {
      method: "POST",
      body: form,
      headers,
      signal: options.signal,
    });
    const first = await readAnalysis(submitted);
    const done = toRecord(first.analysis, `HTTP ${submitted.status}`);
    if (done || !submitted.ok)
      return (
        done ?? {
          source: "live",
          kind: "failed",
          status: `HTTP ${submitted.status}`,
          message: "Upload failed.",
        }
      );
    if (!first.jobId)
      return {
        source: "live",
        kind: "failed",
        status: "no job id",
        message: "Amplifier did not return a job.",
      };
    if (first.analysis?.kind === "pending")
      options.onStatus?.(first.analysis.status);

    while (now() - startedAt < MAX_WAIT_MS) {
      await sleep(POLL_INTERVAL_MS);
      if (options.signal?.aborted) break;
      const polled = await doFetch(
        `/api/amplifier/jobs/${encodeURIComponent(first.jobId)}`,
        {
          headers: { ...headers, "x-job-token": first.jobToken ?? "" },
          signal: options.signal,
          cache: "no-store",
        },
      );
      const body = await readAnalysis(polled);
      const record = toRecord(body.analysis, `HTTP ${polled.status}`);
      if (record) return record;
      if (body.analysis?.kind === "pending")
        options.onStatus?.(body.analysis.status);
    }
    return {
      source: "live",
      kind: "failed",
      status: `timeout after ${Math.round(MAX_WAIT_MS / 1000)} s`,
      message: "No result arrived within the demo's wait limit.",
    };
  } catch {
    return {
      source: "live",
      kind: "failed",
      status: options.signal?.aborted ? "cancelled" : "network error",
      message: "The live request did not complete.",
    };
  }
}
