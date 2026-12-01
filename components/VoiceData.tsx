import type { CSSProperties } from "react";
import type { VoiceMeasures } from "@/lib/amplifier/interpret";

type Art = "wave" | "arcs" | "cone";

/** Biomarker groups shown as tiles. Ids are Amplifier's extended-metric ids. */
const BUCKETS: { id: string; art: Art; name: string; ids: string[]; ends?: [string, string] }[] = [
  {
    id: "energy",
    art: "wave",
    name: "Energy & rest",
    ids: ["energy-level", "fatigue", "sleep-disturbance", "motivation"],
    ends: ["Drained", "Energized"],
  },
  {
    id: "mood",
    art: "arcs",
    name: "Stress & mood",
    ids: ["anxious-mood", "tension", "stress-resilience", "vad-valence"],
  },
  {
    id: "focus",
    art: "cone",
    name: "Focus & drive",
    ids: ["concentration", "psychomotor-state", "burnout"],
    ends: ["Scattered", "Focused"],
  },
];

const TIERS = ["Low", "Fair", "Good", "Optimal"];
const tier = (value: number) => (value >= 80 ? 3 : value >= 60 ? 2 : value >= 40 ? 1 : 0);

const average = (values: number[]) =>
  values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

const W = 340;

function Wave({ value }: { value: number }) {
  const mid = 40;
  const x0 = 8;
  const strands: [number, number][] = [
    [1, 28],
    [2, 24],
    [2, -18],
    [3, 20],
    [3, -14],
    [4, 12],
  ];
  const path = (n: number, amp: number) => {
    let d = "";
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const x = x0 + (W - 2 * x0) * t;
      const y = mid - amp * Math.sin(Math.PI * n * t) * (0.55 + 0.45 * Math.sin(Math.PI * t));
      d += `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  };
  return (
    <svg className="vtile-art" viewBox={`0 0 ${W} 80`} aria-hidden="true">
      <line className="vtile-axis" x1={0} y1={mid} x2={W} y2={mid} />
      {strands.map(([n, amp]) => (
        <path key={`${n}${amp}`} className="vtile-line" d={path(n, amp)} />
      ))}
      <circle className="vtile-node" cx={x0} cy={mid} r={7} />
      <circle className="vtile-node" cx={W - x0} cy={mid} r={5.5} />
      <circle className="vtile-mark" cx={x0 + (W - 2 * x0) * (value / 100)} cy={mid} r={10} />
    </svg>
  );
}

function Arcs({ lit }: { lit: number }) {
  const base = 74;
  const x0 = 10;
  const stops = [10, 120, 230, 330];
  const dots: number[] = [];
  for (let x = 24; x < 330; x += 16) dots.push(x);
  return (
    <svg className="vtile-art" viewBox={`0 0 ${W} 80`} aria-hidden="true">
      {stops.slice(1).map((x, i) => {
        const r = (x - x0) / 2;
        return (
          <path
            key={x}
            className={`vtile-line${i + 1 === lit ? " lit" : " dim"}`}
            d={`M${x0} ${base} A ${r} ${Math.min(r, 70)} 0 0 1 ${x} ${base}`}
          />
        );
      })}
      {dots.map((x) => (
        <circle key={x} className="vtile-dot" cx={x} cy={base} r={2.2} />
      ))}
      {stops.map((x, i) =>
        i === lit ? (
          <circle key={x} className="vtile-mark" cx={x} cy={base} r={10} />
        ) : (
          <circle key={x} className="vtile-node" cx={x} cy={base} r={6} />
        ),
      )}
    </svg>
  );
}

function Cone({ value }: { value: number }) {
  const cx = W / 2;
  return (
    <svg className="vtile-art" viewBox={`0 0 ${W} 80`} aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => (
        <ellipse key={i} className="vtile-line" cx={cx} cy={8 + i * 6.6} rx={120 - i * 11.5} ry={4 + (9 - i) * 0.45} />
      ))}
      <line className="vtile-axis" x1={cx} y1={2} x2={cx} y2={78} />
      <circle className="vtile-mark" cx={cx} cy={8 + 6.6 * 9 * (1 - value / 100)} r={10} />
    </svg>
  );
}

/** Amplifier's wellness biomarkers as a compact swipeable row above the matched drips. */
export function VoiceData({ measures, live }: { measures: VoiceMeasures; live: boolean }) {
  const byId = new Map(measures.biomarkers.map((biomarker) => [biomarker.id, biomarker]));
  const tiles = BUCKETS.flatMap((bucket) => {
    const value = average(bucket.ids.flatMap((id) => byId.get(id)?.value ?? []));
    return value === null ? [] : [{ ...bucket, value, lit: tier(value) }];
  });
  if (!tiles.length) return null;

  return (
    <section className="vdata" aria-label="Your wellness biomarkers">
      <ul className="vtiles">
        {tiles.map((tile, index) => (
          <li
            key={tile.id}
            className={`vtile vtile-${tile.id}`}
            style={{ "--i": index } as CSSProperties}
            aria-label={`${tile.name}: ${tile.value} out of 100, ${TIERS[tile.lit]}`}
          >
            <span className="vtile-name">{tile.name}</span>
            <span className="vtile-score" aria-hidden="true">
              <b>
                {tile.value}
                <small>/100</small>
              </b>
              <span>{TIERS[tile.lit]}</span>
            </span>
            {tile.art === "wave" ? (
              <Wave value={tile.value} />
            ) : tile.art === "arcs" ? (
              <Arcs lit={tile.lit} />
            ) : (
              <Cone value={tile.value} />
            )}
            <span className="vtile-ends" aria-hidden="true">
              {(tile.ends ?? TIERS).map((end, i) => (
                <span key={end} className={!tile.ends && i === tile.lit ? "on" : undefined}>
                  {end}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {live ? null : <p className="vdata-source">Demo sample · simulated values</p>}
    </section>
  );
}
