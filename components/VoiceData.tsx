import type { CSSProperties, ReactNode } from "react";
import type { SignalLevel, VoiceMeasures } from "@/lib/amplifier/interpret";
import { SIGNS } from "@/lib/amplifier/signs";

const METER_LEVELS: SignalLevel[] = ["low", "consider", "moderate", "elevated"];

const LEVEL_SHORT: Record<SignalLevel, string> = {
  none: "Normal",
  low: "Low",
  consider: "Mild",
  moderate: "Moderate",
  elevated: "Elevated",
  inconclusive: "Unclear",
};

/** Biomarker groups for the ring gauges. Ids are Amplifier's extended-metric ids. */
const BUCKETS = [
  {
    icon: "energy",
    name: "Energy & rest",
    ids: ["energy-level", "fatigue", "sleep-disturbance", "motivation"],
  },
  {
    icon: "mood",
    name: "Stress & mood",
    ids: ["anxious-mood", "tension", "stress-resilience", "vad-valence"],
  },
  {
    icon: "focus",
    name: "Focus & drive",
    ids: ["concentration", "psychomotor-state", "burnout"],
  },
];

const ICONS: Record<string, ReactNode> = {
  energy: <path d="M13 2 5 13h6l-1 9 8-11h-6l1-9Z" />,
  mood: (
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" />
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
};

const tone = (value: number) =>
  value >= 60 ? "good" : value >= 40 ? "fair" : "low";
const order = (index: number) => ({ "--i": index }) as CSSProperties;
const average = (values: number[]) =>
  values.length
    ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
    : null;

function ScoreBars({ value }: { value: number }) {
  const lit = value >= 60 ? 3 : value >= 40 ? 2 : 1;
  return (
    <svg viewBox="0 0 12 10" width="12" height="10" aria-hidden="true">
      {[0, 1, 2].map((bar) => (
        <rect
          key={bar}
          x={bar * 4.2}
          y={6 - bar * 3}
          width="2.8"
          height={4 + bar * 3}
          rx="0.8"
          fill="currentColor"
          opacity={bar < lit ? 1 : 0.25}
        />
      ))}
    </svg>
  );
}

function Ring({
  icon,
  name,
  value,
  index,
}: {
  icon: string;
  name: string;
  value: number;
  index: number;
}) {
  const r = 26;
  const length = 2 * Math.PI * r;
  return (
    <li className={`vdata-ring ${tone(value)}`} style={order(index)}>
      <span className="vdata-frame">
        <svg
          viewBox="0 0 64 64"
          width="64"
          height="64"
          role="img"
          aria-label={`${name} ${value} out of 100`}
        >
          <circle className="vdata-ring-track" cx="32" cy="32" r={r} />
          <circle
            className="vdata-ring-fill"
            cx="32"
            cy="32"
            r={r}
            strokeDasharray={length}
            style={
              {
                "--dash": `${length * (1 - value / 100)}`,
                "--len": `${length}`,
              } as CSSProperties
            }
          />
        </svg>
        <svg
          className="vdata-ring-icon"
          viewBox="0 0 24 24"
          width="22"
          height="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {ICONS[icon]}
        </svg>
      </span>
      <span className="vdata-ring-name">{name}</span>
      <span className="vdata-score">
        <ScoreBars value={value} />
        <b>{value}</b> / 100
      </span>
    </li>
  );
}

/** Charts of what Amplifier measured, shown above the matched drips so the source reads as real. */
export function VoiceData({
  measures,
  live,
}: {
  measures: VoiceMeasures;
  live: boolean;
}) {
  const byId = new Map(
    measures.biomarkers.map((biomarker) => [biomarker.id, biomarker]),
  );
  const rings = BUCKETS.flatMap((bucket) => {
    const value = average(
      bucket.ids.flatMap((id) => byId.get(id)?.value ?? []),
    );
    return value === null
      ? []
      : [{ icon: bucket.icon, name: bucket.name, value }];
  });
  const flagged = measures.signs.filter(
    (entry) => METER_LEVELS.indexOf(entry.level) >= 1,
  ).length;
  const source = live
    ? `Live · Amplifier Health${measures.model ? ` · ${measures.model}` : ""}`
    : "Demo sample · simulated values";

  return (
    <section className="vdata" aria-label="What your voice check measured">
      {measures.signs.length ? (
        <figure className="vdata-card-glass">
          <figcaption className="vdata-title">
            Voice signals
            <span className="vdata-pill">
              <b>{flagged}</b> of {measures.signs.length} flagged
            </span>
          </figcaption>
          <ul className="vdata-signals">
            {measures.signs.map((entry, row) => {
              const filled = METER_LEVELS.indexOf(entry.level) + 1;
              return (
                <li
                  key={entry.sign}
                  className={filled >= 3 ? "flag" : filled === 2 ? "watch" : ""}
                >
                  <span className="vdata-signal-name">
                    {SIGNS[entry.sign].label}
                  </span>
                  <span
                    className="vdata-meter"
                    role="img"
                    aria-label={`${SIGNS[entry.sign].label}: ${LEVEL_SHORT[entry.level]}`}
                  >
                    {METER_LEVELS.map((level, index) => (
                      <span
                        key={level}
                        className={index < filled ? "on" : ""}
                        style={order(row * 2 + index)}
                      />
                    ))}
                  </span>
                  <span className="vdata-signal-level">
                    {LEVEL_SHORT[entry.level]}
                  </span>
                </li>
              );
            })}
          </ul>
        </figure>
      ) : null}

      {rings.length ? (
        <figure className="vdata-card-glass">
          <figcaption className="vdata-title">Wellness biomarkers</figcaption>
          <ul className="vdata-rings">
            {rings.map((ring, index) => (
              <Ring
                key={ring.name}
                icon={ring.icon}
                name={ring.name}
                value={ring.value}
                index={index}
              />
            ))}
          </ul>
        </figure>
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
