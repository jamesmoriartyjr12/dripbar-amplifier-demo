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

export interface AmplifierMetric {
  metric_id: string;
  label: string;
  score_mean: number;
  low_anchor?: string;
  high_anchor?: string;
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
    extended_metrics?: AmplifierMetric[];
  } | null;
}

/** A wellness biomarker scored 0 to 100, where higher is better; `poor` and `good` are Amplifier's anchors. */
export interface VoiceBiomarker {
  id: string;
  label: string;
  value: number;
  poor: string;
  good: string;
}

/** What the customer sees was measured: wellness biomarkers and the level of each demo sign. */
export interface VoiceMeasures {
  seconds: number | null;
  voicePercent: number | null;
  biomarkers: VoiceBiomarker[];
  /** 0 to 100 from Amplifier's dehydration signal, higher is better hydrated; null when it wasn't scored. */
  hydration: number | null;
  signs: { sign: SignSlug; level: SignalLevel }[];
  model: string | null;
}

/**
 * Amplifier's extended metrics shown to the customer, renamed so higher reads as better.
 * `inverted` metrics score high on the poor anchor; their value is flipped. Arousal and dominance aren't shown.
 * `range` is the span of the flipped score seen across real pulse recordings (Dec 2026). Each metric sits in a
 * narrow band of its own, so values are stretched over that band; read raw, every voice lands near the middle.
 */
const BIOMARKERS: Record<string, { label: string; inverted: boolean; range: [number, number] }> = {
  "energy-level": { label: "Energy", inverted: true, range: [0.18, 0.58] },
  fatigue: { label: "Vitality", inverted: true, range: [0.18, 0.58] },
  "sleep-disturbance": { label: "Rest", inverted: true, range: [0.08, 0.55] },
  motivation: { label: "Motivation", inverted: true, range: [0.18, 0.66] },
  "anxious-mood": { label: "Calm", inverted: true, range: [0.48, 0.64] },
  tension: { label: "Ease", inverted: true, range: [0.4, 0.6] },
  "stress-resilience": { label: "Resilience", inverted: true, range: [0.22, 0.62] },
  "vad-valence": { label: "Mood", inverted: false, range: [0.2, 0.6] },
  concentration: { label: "Focus", inverted: true, range: [0.18, 0.65] },
  "psychomotor-state": { label: "Composure", inverted: true, range: [0.44, 0.7] },
  burnout: { label: "Engagement", inverted: true, range: [0.18, 0.6] },
};

/** Dehydration signal score at which the hydration reading bottoms out; real voices ran 0.01 to 0.19 (Dec 2026). */
const DEHYDRATION_FLOOR = 0.25;

/** Stretches a flipped score over its metric's observed band, kept off the very ends of the scale. */
const scaled = (wellness: number, [low, high]: [number, number]) =>
  Math.round(Math.min(0.96, Math.max(0.04, (wellness - low) / (high - low))) * 100);

const anchor = (value: unknown) =>
  typeof value === "string" ? value.slice(0, 20) : "";

const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * The only shape that crosses from the server adapter to the browser.
 * Sign scores, narratives, vocal features and signs outside the demo stay on the server;
 * `measures` carries the wellness biomarkers and sign levels shown on the results screen.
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
  const biomarkers = Object.entries(BIOMARKERS).flatMap(([id, shown]) => {
    const raw = job.result?.extended_metrics?.find(
      (metric) => metric.metric_id === id,
    );
    const mean = finite(raw?.score_mean);
    if (!raw || mean === null) return [];
    const wellness = shown.inverted ? 1 - mean : mean;
    return [
      {
        id,
        label: shown.label,
        value: scaled(wellness, shown.range),
        poor: anchor(shown.inverted ? raw.high_anchor : raw.low_anchor),
        good: anchor(shown.inverted ? raw.low_anchor : raw.high_anchor),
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
    biomarkers,
    hydration: hydrationFrom(ranked.find((signal) => signal.name === "dehydration")?.score),
    signs: ranked.map((signal) => ({ sign: signal.name, level: signal.level })),
    model: model || null,
  };
}

function hydrationFrom(raw: unknown): number | null {
  const value = finite(raw);
  if (value === null) return null;
  return Math.round((1 - Math.min(1, Math.max(0, value / DEHYDRATION_FLOOR))) * 100);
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
