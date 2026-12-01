import type { CSSProperties } from "react";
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
    name: "Energy & rest",
    ids: ["energy-level", "fatigue", "sleep-disturbance", "motivation"],
  },
  {
    name: "Stress & mood",
    ids: ["anxious-mood", "tension", "stress-resilience", "vad-valence"],
  },
  { name: "Focus & drive", ids: ["concentration", "psychomotor-state", "burnout"] },
];

/** Radar axes, in order around the chart. */
const RADAR = [
  "energy-level",
  "fatigue",
  "sleep-disturbance",
  "motivation",
  "concentration",
  "stress-resilience",
  "anxious-mood",
  "vad-valence",
];

const tone = (value: number) =>
  value >= 60 ? "good" : value >= 40 ? "fair" : "low";
const order = (index: number) => ({ "--i": index }) as CSSProperties;
const average = (values: number[]) =>
  values.length
    ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
    : null;

function Ring({
  name,
  value,
  index,
}: {
  name: string;
  value: number;
  index: number;
}) {
  const r = 26;
  const length = 2 * Math.PI * r;
  return (
    <li className={`vdata-ring ${tone(value)}`} style={order(index)}>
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
        <text x="32" y="36.5" textAnchor="middle">
          {value}
        </text>
      </svg>
      <span>{name}</span>
    </li>
  );
}

function Radar({ axes }: { axes: { label: string; value: number }[] }) {
  const size = 240;
  const c = size / 2;
  const radius = 78;
  const point = (index: number, fraction: number) => {
    const angle = (Math.PI * 2 * index) / axes.length - Math.PI / 2;
    return [
      c + Math.cos(angle) * radius * fraction,
      c + Math.sin(angle) * radius * fraction,
    ];
  };
  const polygon = (fraction: (index: number) => number) =>
    axes
      .map((_, index) =>
        point(index, fraction(index))
          .map((n) => n.toFixed(1))
          .join(","),
      )
      .join(" ");
  return (
    <svg
      className="vdata-radar"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={axes.map((axis) => `${axis.label} ${axis.value}`).join(", ")}
    >
      {[0.25, 0.5, 0.75, 1].map((ring) => (
        <polygon
          key={ring}
          className="vdata-radar-grid"
          points={polygon(() => ring)}
        />
      ))}
      {axes.map((_, index) => {
        const [x, y] = point(index, 1);
        return (
          <line
            key={index}
            className="vdata-radar-grid"
            x1={c}
            y1={c}
            x2={x}
            y2={y}
          />
        );
      })}
      <g className="vdata-radar-shape">
        <polygon
          points={polygon((index) => Math.max(0.04, axes[index].value / 100))}
        />
        {axes.map((axis, index) => {
          const [x, y] = point(index, Math.max(0.04, axis.value / 100));
          return <circle key={index} cx={x} cy={y} r="2.6" />;
        })}
      </g>
      {axes.map((axis, index) => {
        const [x, y] = point(index, 1.26);
        const anchor = Math.abs(x - c) < 4 ? "middle" : x > c ? "start" : "end";
        return (
          <text
            key={axis.label}
            className="vdata-radar-label"
            x={x}
            y={y}
            textAnchor={anchor}
            dominantBaseline="middle"
          >
            {axis.label}
            <tspan className="vdata-radar-value" dx="4">
              {axis.value}
            </tspan>
          </text>
        );
      })}
    </svg>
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
    return value === null ? [] : [{ name: bucket.name, value }];
  });
  const axes = RADAR.flatMap((id) => {
    const biomarker = byId.get(id);
    return biomarker
      ? [{ label: biomarker.label, value: biomarker.value }]
      : [];
  });
  const overall = average(
    measures.biomarkers.map((biomarker) => biomarker.value),
  );
  const flagged = measures.signs.filter(
    (entry) => METER_LEVELS.indexOf(entry.level) >= 1,
  ).length;
  const stats = [
    overall !== null && {
      label: "Wellness",
      value: String(overall),
      unit: "/100",
    },
    measures.signs.length > 0 && {
      label: "Flagged",
      value: String(flagged),
      unit: `of ${measures.signs.length}`,
    },
    measures.seconds !== null && {
      label: "Recorded",
      value: measures.seconds.toFixed(0),
      unit: "sec",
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

      {rings.length || axes.length >= 3 || measures.signs.length ? (
        <div className="vdata-panel">
          {rings.length ? (
            <ul className="vdata-rings">
              {rings.map((ring, index) => (
                <Ring
                  key={ring.name}
                  name={ring.name}
                  value={ring.value}
                  index={index}
                />
              ))}
            </ul>
          ) : null}
          <div className="vdata-charts">
            {axes.length >= 3 ? (
              <figure className="vdata-chart">
                <figcaption>Wellness biomarkers</figcaption>
                <Radar axes={axes} />
              </figure>
            ) : null}
            {measures.signs.length ? (
              <figure className="vdata-chart">
                <figcaption>Voice signals</figcaption>
                <ul className="vdata-signals">
                  {measures.signs.map((entry, row) => {
                    const filled = METER_LEVELS.indexOf(entry.level) + 1;
                    return (
                      <li
                        key={entry.sign}
                        className={
                          filled >= 3 ? "flag" : filled === 2 ? "watch" : ""
                        }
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
          </div>
        </div>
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
