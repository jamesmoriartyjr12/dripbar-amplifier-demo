import { isSignSlug, type SignSlug } from "./signs";

export type SignalLevel =
  "none" | "low" | "consider" | "moderate" | "elevated" | "inconclusive";

export type JobStatus = "queued" | "running" | "done" | "failed" | "timed-out";

export interface AmplifierSignal {
  name: string;
  label: string;
  level: SignalLevel;
  flagged?: boolean;
  recommended_action?: string;
  score?: number;
}

export interface AmplifierJob {
  job_id: string;
  status: JobStatus;
  result: {
    /** Model jobs (`/v2/models/{model}/analyze`) score several signs at once. */
    signals?: AmplifierSignal[];
    /** Single-sign jobs (`/v2/signs/{sign}/analyze`). */
    signal?: AmplifierSignal;
    audio_quality?: { issues?: string[] };
  } | null;
}

/**
 * The only shape that crosses from the server adapter to the browser.
 * Raw scores, narratives and vocal features stay on the server.
 * `sign` is the strongest of the demo's signs; `also` lists other signs flagged at "consider" or above.
 */
export type VoiceAnalysis =
  | { kind: "pending"; status: "queued" | "running" }
  | {
      kind: "signal";
      sign: SignSlug;
      level: SignalLevel;
      also: SignSlug[];
      issues: string[];
    }
  | { kind: "unsuitable"; level: SignalLevel | null; issues: string[] }
  | { kind: "failed"; status: string; message: string };

const LEVEL_RANK: Record<SignalLevel, number> = {
  inconclusive: -1,
  none: 0,
  low: 1,
  consider: 2,
  moderate: 3,
  elevated: 4,
};

const isFlaggedLevel = (level: SignalLevel) =>
  LEVEL_RANK[level] >= LEVEL_RANK.consider;

export function interpretJob(job: AmplifierJob): VoiceAnalysis {
  if (job.status === "queued" || job.status === "running") {
    return { kind: "pending", status: job.status };
  }
  if (job.status === "failed" || job.status === "timed-out") {
    return {
      kind: "failed",
      status: `job ${job.status}`,
      message: `Amplifier job ended with status "${job.status}".`,
    };
  }
  if (job.status !== "done") {
    return {
      kind: "failed",
      status: `job ${String(job.status)}`,
      message: "Unexpected job status.",
    };
  }

  const all =
    job.result?.signals ?? (job.result?.signal ? [job.result.signal] : []);
  const ours = all.filter(
    (signal): signal is AmplifierSignal & { name: SignSlug } =>
      isSignSlug(signal.name) && signal.level in LEVEL_RANK,
  );
  const issues = job.result?.audio_quality?.issues ?? [];
  if (ours.length === 0) {
    return {
      kind: "failed",
      status: "job done without signal",
      message: "The job finished without a signal.",
    };
  }
  const ranked = [...ours].sort(
    (a, b) =>
      LEVEL_RANK[b.level] - LEVEL_RANK[a.level] ||
      (b.score ?? 0) - (a.score ?? 0),
  );
  const top = ranked[0];
  if (issues.length > 0 || top.level === "inconclusive") {
    return { kind: "unsuitable", level: top.level, issues };
  }
  return {
    kind: "signal",
    sign: top.name,
    level: top.level,
    also: ranked
      .slice(1)
      .filter((signal) => isFlaggedLevel(signal.level))
      .map((signal) => signal.name),
    issues,
  };
}

/** A flagged level (consider and above) promotes the sign's question to the top of intake. */
export function promotesQuestion(
  analysis: { kind: string; level?: SignalLevel | null } | null,
): boolean {
  return (
    analysis?.kind === "signal" &&
    !!analysis.level &&
    isFlaggedLevel(analysis.level)
  );
}

export const LEVEL_LABELS: Record<SignalLevel, string> = {
  none: "Within normal range",
  low: "Faint indicator",
  consider: "Worth considering",
  moderate: "Notable indicator",
  elevated: "Significant indicator",
  inconclusive: "Analysis inconclusive",
};

export const ISSUE_LABELS: Record<string, string> = {
  poor_voice_quality: "voice quality was low",
  insufficient_speech: "not enough continuous speech",
  high_background_noise: "too much background noise",
  invalid_speaker: "no clear single speaker",
};
