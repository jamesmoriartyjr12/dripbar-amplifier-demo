import type { CSSProperties } from "react";
import type {
  SignalLevel,
  VoiceFeature,
  VoiceMeasures,
} from "@/lib/amplifier/interpret";
import { SIGNS } from "@/lib/amplifier/signs";

/** Display scales for the range bars. Amplifier returns a reading, not a range, so these only place the marker. */
const SCALES: Record<string, [number, number]> = {
  pitch_mean: [80, 260],
  speech_rate: [2, 7],
  pause_duration_mean: [0, 1.2],
  voice_clarity_hnr: [0, 20],
};

const LEVEL_SHORT: Record<SignalLevel, string> = {
  none: "Normal",
  low: "Low",
  consider: "Mild",
  moderate: "Moderate",
  elevated: "Elevated",
  inconclusive: "Unclear",
};

const LEVEL_TONE: Record<SignalLevel, string> = {
  none: "calm",
  low: "calm",
  consider: "watch",
  moderate: "flag",
  elevated: "flag",
  inconclusive: "calm",
};

function reading(feature: VoiceFeature): { text: string; ok: boolean } {
  const raw = feature.reading.toLowerCase();
  if (!raw || raw === "within range") return { text: "In range", ok: true };
  const text = raw
    .replace("elevated", "high")
    .replace("reduced", "low")
    .replace(/^./, (first) => first.toUpperCase());
  return { text, ok: false };
}

function formatValue(value: number): string {
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 1 ? 1 : 2;
  return value.toFixed(digits);
}

const order = (index: number) => ({ "--i": index }) as CSSProperties;

/** What the voice check measured, shown above the matched drips so the source reads as real. */
export function VoiceData({
  measures,
  live,
}: {
  measures: VoiceMeasures;
  live: boolean;
}) {
  const flagged = measures.signs.filter(
    (entry) => LEVEL_TONE[entry.level] !== "calm",
  ).length;
  const stats = [
    measures.seconds !== null && {
      label: "Recorded",
      value: measures.seconds.toFixed(0),
      unit: "sec",
    },
    measures.voicePercent !== null && {
      label: "Voice",
      value: measures.voicePercent.toFixed(0),
      unit: "%",
    },
    measures.signs.length > 0 && {
      label: "Flagged",
      value: String(flagged),
      unit: `of ${measures.signs.length}`,
    },
  ].filter(Boolean) as { label: string; value: string; unit: string }[];
  const source = live
    ? `Live analysis by Amplifier Health${measures.model ? ` · ${measures.model}` : ""}`
    : "Demo sample · simulated values";

  return (
    <section className="vdata" aria-label="What your voice check measured">
      {stats.length ? (
        <ul className="vdata-strip">
          {stats.map((stat, index) => (
            <li key={stat.label} className="vdata-stat" style={order(index)}>
              <span className="vdata-label">
                <span className="vdata-tick" aria-hidden="true" />
                {stat.label}
              </span>
              <span className="vdata-big">
                {stat.value}
                <small>{stat.unit}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {measures.signs.length ? (
        <ul className="vdata-chips" aria-label="Voice signals">
          {measures.signs.map((entry, index) => (
            <li
              key={entry.sign}
              className={`vdata-chip ${LEVEL_TONE[entry.level]}`}
              style={order(index + 2)}
            >
              <span className="vdata-swatch" aria-hidden="true" />
              {SIGNS[entry.sign].label}
              <span className="vdata-chip-level">
                {LEVEL_SHORT[entry.level]}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {measures.features.length ? (
        <ul className="vdata-grid">
          {measures.features.map((feature, index) => {
            const [min, max] = SCALES[feature.id] ?? [
              0,
              feature.value * 2 || 1,
            ];
            const at = Math.min(
              96,
              Math.max(4, ((feature.value - min) / (max - min)) * 100),
            );
            const read = reading(feature);
            return (
              <li
                key={feature.id}
                className="vdata-card"
                style={
                  { ...order(index + 4), "--at": `${at}%` } as CSSProperties
                }
              >
                <span className="vdata-card-head">{feature.label}</span>
                <span className="vdata-card-row">
                  <span className="vdata-num">
                    {formatValue(feature.value)}
                    <small>{feature.unit}</small>
                  </span>
                  <span className={`vdata-read${read.ok ? " ok" : ""}`}>
                    {read.text}
                  </span>
                </span>
                <span
                  className="vdata-range"
                  role="img"
                  aria-label={`${feature.label} ${formatValue(feature.value)} ${feature.unit}, ${read.text.toLowerCase()}`}
                >
                  <span className="vdata-needle" />
                </span>
                <span className="vdata-scale" aria-hidden="true">
                  <span>{min}</span>
                  <span>{max}</span>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <p className="vdata-source">
        <span
          className={`vdata-dot${live ? " live" : ""}`}
          aria-hidden="true"
        />
        {source} · Not a diagnosis
      </p>
    </section>
  );
}
