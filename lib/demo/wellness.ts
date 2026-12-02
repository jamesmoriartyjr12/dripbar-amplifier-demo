import type { VoiceMeasures } from "@/lib/amplifier/interpret";

export type TileId = "energy" | "mood" | "focus";

/** Biomarker groups shown as tiles. Ids are Amplifier's extended-metric ids. */
export const BUCKETS: { id: TileId; name: string; ids: string[]; ends?: [string, string] }[] = [
  {
    id: "energy",
    name: "Energy & rest",
    ids: ["energy-level", "fatigue", "sleep-disturbance", "motivation"],
    ends: ["Drained", "Energized"],
  },
  { id: "mood", name: "Stress & mood", ids: ["anxious-mood", "tension", "stress-resilience", "vad-valence"] },
  {
    id: "focus",
    name: "Focus & drive",
    ids: ["concentration", "psychomotor-state", "burnout"],
    ends: ["Scattered", "Focused"],
  },
];

export const TIERS = ["Low", "Fair", "Good", "Optimal"];
export const tier = (value: number) => (value >= 80 ? 3 : value >= 60 ? 2 : value >= 40 ? 1 : 0);

const average = (values: number[]) =>
  values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;

export function wellnessTiles(measures: VoiceMeasures) {
  const byId = new Map(measures.biomarkers.map((biomarker) => [biomarker.id, biomarker]));
  return BUCKETS.flatMap((bucket) => {
    const value = average(bucket.ids.flatMap((id) => byId.get(id)?.value ?? []));
    return value === null ? [] : [{ ...bucket, value, lit: tier(value) }];
  });
}

/** Hydration leads with Amplifier's dehydration reading; the tiles nudge it, energy most since fatigue is the usual tell. */
const HYDRATION_WEIGHTS: Record<TileId | "base", number> = { base: 0.6, energy: 0.25, focus: 0.1, mood: 0.05 };

export function hydrationScore(measures: VoiceMeasures | undefined): number | null {
  const base = measures?.hydration ?? null;
  if (!measures || base === null) return null;
  const parts: [number, number][] = [
    [base, HYDRATION_WEIGHTS.base],
    ...wellnessTiles(measures).map((tile): [number, number] => [tile.value, HYDRATION_WEIGHTS[tile.id]]),
  ];
  const weight = parts.reduce((sum, [, w]) => sum + w, 0);
  return Math.round(parts.reduce((sum, [value, w]) => sum + value * w, 0) / weight);
}

export const HYDRATION_LINES = ["Running low on fluids", "A little under", "Well hydrated", "Fully hydrated"];
export const HYDRATION_PHRASES = ["low on fluids", "a little under-hydrated", "well hydrated", "fully hydrated"];
