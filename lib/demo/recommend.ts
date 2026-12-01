import { promotesQuestion } from "@/lib/amplifier/interpret";
import { SIGNS, type SignSlug } from "@/lib/amplifier/signs";
import { PRODUCTS, type Product } from "./content";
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

/**
 * Sample recommendation rules for the demo, matched from the voice check's flagged signs and the
 * customer's own answers. An answered "no" overrides the voice; a clinician confirms every option at the visit.
 */
export function recommend(state: DemoState): { drips: Recommendation[]; ongoing: Recommendation[] } {
  const { questions, symptoms } = state.answers;
  const flagged = voiceSigns(state);
  const heard = (sign: SignSlug) => flagged.includes(sign) && questions[SIGNS[sign].promotes] !== false;
  const voiceReason = (sign: SignSlug) => heard(sign) && `Your voice check suggests you may be ${SIGNS[sign].feeling}`;

  const thirst = questions.thirst === true;
  const queasy = questions.nausea === true;
  const lowEnergy = questions.lowEnergy === true || symptoms.includes("low-energy");
  const stressed = questions.stressed === true || questions.tense === true;
  const runDown = questions.runDown === true;

  const hydrationReasons = [
    voiceReason("dehydration"),
    thirst && "You said you're feeling thirsty",
    queasy && "You mentioned feeling queasy",
  ].filter(Boolean) as string[];
  const powerpackReasons = [
    voiceReason("fatigue"),
    voiceReason("stress"),
    voiceReason("anxiety"),
    voiceReason("mood-disruption"),
    lowEnergy && "You said low energy is a main concern",
    stressed && "You've been feeling stretched thin lately",
    runDown && "You've been feeling run down lately",
  ].filter(Boolean) as string[];
  const energySigns = (["fatigue", "stress", "anxiety", "mood-disruption"] as const).some(heard);

  const hydration: Recommendation = {
    product: PRODUCTS.hydration,
    reasons: hydrationReasons.length ? hydrationReasons : ["A simple place to start this morning"],
    featured: powerpackReasons.length === 0 || flagged[0] === "dehydration",
  };
  const powerpack: Recommendation = {
    product: PRODUCTS.powerpack,
    reasons: powerpackReasons.length ? powerpackReasons : ["If you'd like more than fluids today"],
    featured: powerpackReasons.length > 0 && flagged[0] !== "dehydration",
  };
  const drips = powerpack.featured ? [powerpack, hydration] : [hydration, powerpack];

  const ongoing: Recommendation[] = [];
  if (lowEnergy || stressed || runDown || energySigns) {
    ongoing.push(
      { product: PRODUCTS.evolve, reasons: ["If you'd like to come in regularly"], featured: false },
      { product: PRODUCTS.supplements, reasons: ["If you'd like help with an at-home routine"], featured: false },
    );
  }
  return { drips, ongoing };
}
