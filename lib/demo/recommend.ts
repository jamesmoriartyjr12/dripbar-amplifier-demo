import { promotesQuestion } from "@/lib/amplifier/interpret";
import { SIGNS, type QuestionId, type SignSlug } from "@/lib/amplifier/signs";
import { PRODUCTS, type OfferingId, type Product } from "./content";
import type { DemoState } from "./state";

export interface Recommendation {
  product: Product;
  reasons: string[];
  featured: boolean;
}

/** Signs the voice check flagged at "consider" or above, strongest first. */
export function voiceSigns(state: DemoState): SignSlug[] {
  const voice = state.voice;
  if (state.typedInstead || voice?.kind !== "signal" || !promotesQuestion(voice)) return [];
  return [voice.sign, ...voice.also];
}

/** The drip DRIPBaR's menu pitches for each sign: energy, calm, clarity and fluids. */
const DRIP_FOR_SIGN: Record<SignSlug, OfferingId> = {
  fatigue: "powerpack",
  stress: "soother",
  anxiety: "soother",
  "mood-disruption": "debut",
  dehydration: "hydration",
};

const DRIP_FOR_ANSWER: Record<QuestionId, [OfferingId, string]> = {
  lowEnergy: ["powerpack", "You said low energy is a main concern"],
  stressed: ["soother", "You've been feeling stretched thin lately"],
  tense: ["soother", "You've been feeling tense lately"],
  runDown: ["debut", "You've been feeling run down lately"],
  thirst: ["hydration", "You said you're feeling thirsty"],
  nausea: ["hydration", "You mentioned feeling queasy"],
};

const MAX_DRIPS = 3;

/**
 * Sample recommendation rules for the demo. The strongest flagged sign picks the top drip, the next signs and the
 * customer's own answers add the rest. An answered "no" overrides the voice; a clinician confirms every option at the visit.
 */
export function recommend(state: DemoState): { drips: Recommendation[]; ongoing: Recommendation[] } {
  const { questions, symptoms } = state.answers;
  const heard = voiceSigns(state).filter((sign) => questions[SIGNS[sign].promotes] !== false);

  const matches: [OfferingId, string][] = [
    ...heard.map((sign): [OfferingId, string] => [
      DRIP_FOR_SIGN[sign],
      `Your voice check suggests you may be ${SIGNS[sign].feeling}`,
    ]),
    ...(Object.keys(DRIP_FOR_ANSWER) as QuestionId[])
      .filter((id) => questions[id] === true)
      .map((id) => DRIP_FOR_ANSWER[id]),
    ...(symptoms.includes("low-energy") ? [DRIP_FOR_ANSWER.lowEnergy] : []),
  ];

  const reasons = new Map<OfferingId, string[]>();
  for (const [drip, reason] of matches) {
    const list = reasons.get(drip) ?? [];
    if (!list.includes(reason)) list.push(reason);
    reasons.set(drip, list);
  }
  if (reasons.size === 0) reasons.set("hydration", ["A simple place to start this morning"]);
  if (!reasons.has("hydration")) reasons.set("hydration", ["If you'd rather start with fluids"]);
  if (reasons.size < 2) reasons.set("powerpack", ["If you'd like more than fluids today"]);

  const drips = [...reasons].slice(0, MAX_DRIPS).map(([id, why], index) => ({
    product: PRODUCTS[id],
    reasons: why,
    featured: index === 0,
  }));

  const ongoing: Recommendation[] = [];
  if (matches.some(([drip]) => drip !== "hydration")) {
    ongoing.push(
      { product: PRODUCTS.evolve, reasons: ["If you'd like to come in regularly"], featured: false },
      { product: PRODUCTS.supplements, reasons: ["If you'd like help with an at-home routine"], featured: false },
    );
  }
  return { drips, ongoing };
}
