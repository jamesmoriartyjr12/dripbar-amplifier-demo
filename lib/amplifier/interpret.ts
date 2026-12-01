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

export interface AmplifierVocalFeature {
  feature: string;
  label: string;
  value: number;
  unit: string;
  value_interpretation?: string;
}

export interface AmplifierJob {
  job_id: string;
  status: JobStatus;
  audio_duration_seconds?: number;
  model_name?: string;
  model_version?: string;
  result: {
    /** Model jobs (`/v2/models/{model}/analyze`) score several signs at once. */
    signals?: AmplifierSignal[];
    /** Single-sign jobs (`/v2/signs/{sign}/analyze`). */
    signal?: AmplifierSignal;
    audio_quality?: {
      issues?: string[];
      voice_percentage?: number;
      audio_clarity?: number;
    };
    summary?: { description?: { vocal_features?: AmplifierVocalFeature[] } };
  } | null;
}

export interface VoiceFeature {
  id: string;
  label: string;
  value: number;
  unit: string;
  reading: string;
}

/** What the customer sees was measured: a few vocal features and the level of each demo sign. */
export interface VoiceMeasures {
  seconds: number | null;
  voicePercent: number | null;
  features: VoiceFeature[];
  signs: { sign: SignSlug; level: SignalLevel }[];
  model: string | null;
}

/** The vocal features shown to the customer, in display order, with their short labels. */
const SHOWN_FEATURES: Record<string, string> = {
  pitch_mean: "Pitch",
  speech_rate: "Speech rate",
  pause_duration_mean: "Pauses",
  voice_clarity_hnr: "Clarity",
};

const UNIT_LABELS: Record<string, string> = { "syllables/s": "syl/s" };

const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * The only shape that crosses from the server adapter to the browser.
 * Raw scores, narratives and most vocal features stay on the server; `measures` carries
 * the few measurements and sign levels shown on the results screen.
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
      measures?: VoiceMeasures;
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
    measures: readMeasures(job, ranked),
  };
}

function readMeasures(
  job: AmplifierJob,
  ranked: (AmplifierSignal & { name: SignSlug })[],
): VoiceMeasures {
  const features = Object.entries(SHOWN_FEATURES).flatMap(([id, label]) => {
    const raw = job.result?.summary?.description?.vocal_features?.find(
      (feature) => feature.feature === id,
    );
    const value = finite(raw?.value);
    if (!raw || value === null) return [];
    return [
      {
        id,
        label,
        value,
        unit: UNIT_LABELS[raw.unit] ?? String(raw.unit ?? "").slice(0, 12),
        reading: String(raw.value_interpretation ?? "").slice(0, 24),
      },
    ];
  });
  const model = [job.model_name, job.model_version]
    .filter((part) => typeof part === "string" && part)
    .join(" ")
    .slice(0, 32);
  return {
    seconds: finite(job.audio_duration_seconds),
    voicePercent: finite(job.result?.audio_quality?.voice_percentage),
    features,
    signs: ranked.map((signal) => ({ sign: signal.name, level: signal.level })),
    model: model || null,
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
