import { promotesQuestion, type SignalLevel, type VoiceMeasures } from "@/lib/amplifier/interpret";
import { BASE_QUESTIONS, QUESTIONS, SIGNS, type QuestionId, type SignSlug } from "@/lib/amplifier/signs";
import { OTHER_SYMPTOMS, type AddOnId, type ProductId, type SymptomId } from "./content";
import { DEFAULT_LOCATION, locationById, type DripLocation } from "./locations";
import { recommend, voiceSigns } from "./recommend";
import { HYDRATION_PHRASES, hydrationScore, tier } from "./wellness";

export type Scenario =
  | "voice-fatigue"
  | "voice-dehydration"
  | "voice-stress"
  | "voice-anxiety"
  | "voice-mood"
  | "voice-unsuitable"
  | "voice-timeout"
  | "typed";
export type Step =
  | "landing"
  | "safety"
  | "emergency"
  | "medical"
  | "capture"
  | "questions"
  | "recommended"
  | "confirm"
  | "booked";

export type Source = "sample" | "live";
/** "mic" records locally in demo mode, then discards the audio and shows the simulated result. */
export type CaptureMode = "sample" | "mic" | "live";

export type VoiceRecord =
  | { source: Source; kind: "signal"; sign: SignSlug; level: SignalLevel; also: SignSlug[]; issues: string[]; measures?: VoiceMeasures }
  | { source: Source; kind: "unsuitable"; level: SignalLevel | null; issues: string[] }
  | { source: Source; kind: "timeout"; sign: SignSlug }
  | { source: "live"; kind: "failed"; status: string; message: string };

export interface SafetyAnswers {
  keepsLiquidsDown: boolean | null;
  repeatedVomiting: boolean | null;
  headInjury: boolean | null;
  emergencySymptoms: boolean | null;
}

export interface DemoState {
  scenario: Scenario;
  liveEnabled: boolean;
  /** Nearest DRIPBaR (geolocation, ?loc=, or the default). Kept across restarts. */
  locationId: string;
  /** Distance to that location from the visitor's geolocation; null when pinned or unknown. */
  distanceKm: number | null;
  /** From ?name= (as an ad link would pass it), already sanitized; null for "Hi there". */
  firstName: string | null;
  step: Step;
  slot: string | null;
  safety: SafetyAnswers;
  captureMode: CaptureMode;
  typedInstead: boolean;
  voice: VoiceRecord | null;
  answers: {
    questions: Partial<Record<QuestionId, boolean>>;
    symptoms: SymptomId[];
    note: string;
  };
  /** Product the customer wants to talk about at the visit; the clinician still decides. */
  interest: ProductId | null;
  /** Quick-shot add-ons picked on the landing screen; approved by the clinician at the visit. */
  addOns: AddOnId[];
  /** Whether the visit cart sheet is open. */
  cartOpen: boolean;
}

interface ScenarioInfo {
  id: Scenario;
  label: string;
  hint: string;
  sign: SignSlug;
  sample: "consider" | "unsuitable" | "timeout" | null;
}

export const SCENARIOS: ScenarioInfo[] = [
  { id: "voice-fatigue", label: "Fatigue · scripted walkthrough", hint: "Simulated fatigue at “consider”", sign: "fatigue", sample: "consider" },
  { id: "voice-dehydration", label: "Dehydration", hint: "Simulated dehydration at “consider”", sign: "dehydration", sample: "consider" },
  { id: "voice-stress", label: "Stress", hint: "Simulated stress at “consider”", sign: "stress", sample: "consider" },
  { id: "voice-anxiety", label: "Anxiety", hint: "Simulated anxiety at “consider”", sign: "anxiety", sample: "consider" },
  { id: "voice-mood", label: "Mood disruption", hint: "Simulated mood disruption at “consider”", sign: "mood-disruption", sample: "consider" },
  { id: "voice-unsuitable", label: "Unsuitable audio", hint: "Simulated background-noise issue", sign: "fatigue", sample: "unsuitable" },
  { id: "voice-timeout", label: "Analysis timeout", hint: "Simulated timeout", sign: "fatigue", sample: "timeout" },
  { id: "typed", label: "Typed intake (control arm)", hint: "No voice step offered", sign: "fatigue", sample: null },
];

export function scenarioFromParam(param: string | null): Scenario | null {
  if (!param) return null;
  const id = param === "mood-disruption" ? "voice-mood" : param === "typed" ? "typed" : `voice-${param}`;
  return SCENARIOS.some((item) => item.id === id) ? (id as Scenario) : null;
}

export function scenarioInfo(scenario: Scenario): ScenarioInfo {
  return SCENARIOS.find((item) => item.id === scenario) ?? SCENARIOS[0];
}

const EMPTY_SAFETY: SafetyAnswers = {
  keepsLiquidsDown: null,
  repeatedVomiting: null,
  headInjury: null,
  emergencySymptoms: null,
};

function journey(): Omit<DemoState, "scenario" | "liveEnabled" | "locationId" | "distanceKm" | "firstName"> {
  return {
    step: "landing",
    slot: null,
    safety: EMPTY_SAFETY,
    captureMode: "sample",
    typedInstead: false,
    voice: null,
    answers: { questions: {}, symptoms: [], note: "" },
    interest: null,
    addOns: [],
    cartOpen: false,
  };
}

export function initialState(): DemoState {
  return {
    ...journey(),
    scenario: "voice-fatigue",
    liveEnabled: false,
    locationId: DEFAULT_LOCATION.id,
    distanceKm: null,
    firstName: null,
  };
}

const NAME_MAX = 24;

/** A display-safe first name from a URL param: letters, marks, apostrophes and hyphens, first word only. */
export function firstNameFromParam(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const word = raw
    .normalize("NFC")
    .replace(/[^\p{L}\p{M}'’\- ]+/gu, " ")
    .trim()
    .split(/\s+/)[0]
    ?.replace(/^['’-]+|['’-]+$/g, "");
  if (!word) return null;
  const capped = Array.from(word).slice(0, NAME_MAX).join("");
  return capped.charAt(0).toLocaleUpperCase("en-US") + capped.slice(1);
}

export function currentLocation(state: DemoState): DripLocation {
  return locationById(state.locationId) ?? DEFAULT_LOCATION;
}

/** What the sample path returns for each scenario. Labeled as simulated everywhere it appears. */
export function sampleVoiceRecord(scenario: Scenario): VoiceRecord {
  const info = scenarioInfo(scenario);
  if (info.sample === "unsuitable") {
    return { source: "sample", kind: "unsuitable", level: "inconclusive", issues: ["high_background_noise"] };
  }
  if (info.sample === "timeout") return { source: "sample", kind: "timeout", sign: info.sign };
  return { source: "sample", kind: "signal", sign: info.sign, level: "consider", also: [], issues: [], measures: sampleMeasures(info.sign) };
}

/** Plausible, clearly simulated measurements so demo mode shows the same data strip as a live check. */
function sampleMeasures(sign: SignSlug): VoiceMeasures {
  const others = (Object.keys(SIGNS) as SignSlug[]).filter((slug) => slug !== sign);
  return {
    seconds: 21.9,
    voicePercent: 72,
    biomarkers: [
      { id: "energy-level", label: "Energy", value: 38, poor: "spiritless", good: "exuberant" },
      { id: "fatigue", label: "Vitality", value: 34, poor: "exhausted", good: "invigorated" },
      { id: "sleep-disturbance", label: "Rest", value: 41, poor: "sluggish", good: "rested" },
      { id: "motivation", label: "Motivation", value: 52, poor: "unmotivated", good: "driven" },
      { id: "anxious-mood", label: "Calm", value: 63, poor: "panicked", good: "tranquil" },
      { id: "tension", label: "Ease", value: 58, poor: "wound up", good: "peaceful" },
      { id: "stress-resilience", label: "Resilience", value: 55, poor: "overwhelmed", good: "resilient" },
      { id: "vad-valence", label: "Mood", value: 61, poor: "negative", good: "positive" },
      { id: "concentration", label: "Focus", value: 49, poor: "inattentive", good: "focused" },
      { id: "psychomotor-state", label: "Composure", value: 66, poor: "frantic", good: "calm" },
      { id: "burnout", label: "Engagement", value: 47, poor: "burned out", good: "engaged" },
    ],
    hydration: sign === "dehydration" ? 46 : 84,
    signs: [{ sign, level: "consider" }, ...others.map((slug, index) => ({ sign: slug, level: (index === 0 ? "low" : "none") as SignalLevel }))],
    model: null,
  };
}

/**
 * The hydration headline and the line under it, e.g. score 79 with "You sound well hydrated, but may be feeling low
 * and anxious." Dehydration isn't repeated after the hydration phrase. Null when the check has no hydration reading.
 */
export function hydrationHeadline(record: VoiceRecord): { score: number; line: string } | null {
  if (record.kind !== "signal") return null;
  const score = hydrationScore(record.measures);
  if (score === null) return null;
  const level = tier(score);
  const phrase = HYDRATION_PHRASES[level];
  const good = level >= 2;
  const flagged = promotesQuestion(record)
    ? [record.sign, ...record.also].filter((sign) => sign !== "dehydration").slice(0, 2)
    : [];
  const line = flagged.length
    ? `You sound ${phrase}, ${good ? "but" : "and"} may be ${joinList(flagged.map((sign) => SIGNS[sign].feeling))}.`
    : `You sound ${phrase}${good ? " and pretty balanced today" : ""}.`;
  return { score, line };
}

/** The one line shown after the voice check, e.g. "Sounds like you may be dehydrated and fatigued." */
export function voiceSentence(record: VoiceRecord): string {
  if (record.kind === "signal") {
    if (promotesQuestion(record)) {
      // Real voices flag most signs, so naming every one reads the same each time; only the strongest two are said.
      return `Sounds like you may be ${joinList([record.sign, ...record.also.slice(0, 1)].map((sign) => SIGNS[sign].feeling))}.`;
    }
    if (record.level === "low") return `Sounds like you may be a little ${SIGNS[record.sign].feeling}.`;
    return "Sounds like you're doing pretty well.";
  }
  if (record.kind === "unsuitable") return "I couldn't quite hear you, so let's go through a few quick questions.";
  return "I couldn't finish listening this time, so let's go through a few quick questions.";
}

export type SafetyRoute = "emergency" | "medical" | "continue";

export function routeSafety(safety: SafetyAnswers): SafetyRoute {
  if (safety.emergencySymptoms) return "emergency";
  if (safety.keepsLiquidsDown === false || safety.repeatedVomiting || safety.headInjury) return "medical";
  return "continue";
}

export type Action =
  | { type: "setScenario"; scenario: Scenario }
  | { type: "setLiveEnabled"; enabled: boolean }
  | { type: "setLocation"; locationId: string; distanceKm?: number | null }
  | { type: "setName"; firstName: string | null }
  | { type: "startCheckIn" }
  | { type: "bookFromLanding" }
  | { type: "toggleAddOn"; addOn: AddOnId }
  | { type: "setCartOpen"; open: boolean }
  | { type: "chooseSlot"; slot: string }
  | { type: "setSafety"; field: keyof SafetyAnswers; value: boolean }
  | { type: "submitSafety" }
  | { type: "startSample" }
  | { type: "typeInstead" }
  | { type: "voiceResult"; record: VoiceRecord }
  | { type: "answer"; question: QuestionId; value: boolean }
  | { type: "toggleSymptom"; symptom: SymptomId }
  | { type: "setNote"; note: string }
  | { type: "submitQuestions" }
  | { type: "setInterest"; product: ProductId | null }
  | { type: "continueToBooking" }
  | { type: "setFollowUpOptIn"; optIn: boolean }
  | { type: "requestVisit" }
  | { type: "back" }
  | { type: "useSampleInstead" }
  | { type: "reset" };

/** The question a usable voice result moved to the top, if any. */
export function promotedQuestion(state: DemoState): QuestionId | null {
  if (state.typedInstead || state.scenario === "typed") return null;
  const voice = state.voice;
  if (voice?.kind !== "signal" || !promotesQuestion(voice)) return null;
  return SIGNS[voice.sign].promotes;
}

/** Ordered yes/no questions for the customer. Thirst and nausea are asked in every path. */
export function questionOrder(state: DemoState): QuestionId[] {
  const promoted = promotedQuestion(state);
  if (!promoted) return BASE_QUESTIONS;
  return [promoted, ...BASE_QUESTIONS.filter((id) => id !== promoted)];
}

export function questionsComplete(state: DemoState): boolean {
  return questionOrder(state).every((id) => typeof state.answers.questions[id] === "boolean");
}

const BACK: Partial<Record<Step, Step>> = {
  capture: "landing",
  questions: "safety",
  recommended: "questions",
  confirm: "recommended",
};

function stillRecommended(state: DemoState, product: ProductId | null): ProductId | null {
  if (!product) return null;
  const { drips, ongoing } = recommend(state);
  return [...drips, ...ongoing].some((rec) => rec.product.id === product) ? product : null;
}

/**
 * Tapping "I'm feeling…" is the customer choosing to talk, so the recording opens straight away
 * (the browser still asks for the microphone). In live mode the recording screen says the audio goes to
 * Amplifier, and nothing is uploaded until the recording stops, so closing it first sends nothing.
 * The safety check follows the voice step, before any questions or recommendations.
 */
function startVoice(state: DemoState): DemoState {
  if (state.scenario === "typed") return { ...state, step: "safety" };
  const fresh = { ...state, typedInstead: false, voice: null };
  return { ...fresh, captureMode: state.liveEnabled ? "live" : "mic", step: "capture" };
}

const clearedAnswers = (state: DemoState) => ({ ...state.answers, questions: {} });

export function reducer(state: DemoState, action: Action): DemoState {
  switch (action.type) {
    case "setScenario":
      return { ...state, ...journey(), scenario: action.scenario };
    case "setLiveEnabled":
      return { ...state, liveEnabled: action.enabled };
    case "setLocation": {
      const location = locationById(action.locationId);
      return location ? { ...state, locationId: location.id, distanceKm: action.distanceKm ?? null } : state;
    }
    case "setName":
      return { ...state, firstName: action.firstName };
    case "startCheckIn": {
      return state.step === "landing" ? startVoice(state) : state;
    }
    case "bookFromLanding":
      // Booking skips the voice step, never the safety check: typed questions follow it, then recommendations.
      return state.step === "landing" ? { ...state, typedInstead: true, voice: null, step: "safety" } : state;
    case "setCartOpen":
      return { ...state, cartOpen: action.open };
    case "toggleAddOn": {
      const has = state.addOns.includes(action.addOn);
      return { ...state, addOns: has ? state.addOns.filter((id) => id !== action.addOn) : [...state.addOns, action.addOn] };
    }
    case "chooseSlot":
      return state.step === "landing" ? startVoice({ ...state, slot: action.slot }) : { ...state, slot: action.slot };
    case "setSafety":
      return { ...state, safety: { ...state.safety, [action.field]: action.value } };
    case "submitSafety": {
      if (state.step !== "safety" || Object.values(state.safety).some((value) => value === null)) return state;
      const route = routeSafety(state.safety);
      if (route === "emergency") return { ...state, step: "emergency" };
      if (route === "medical") return { ...state, step: "medical" };
      return { ...state, step: "questions" };
    }
    case "startSample":
      return { ...state, captureMode: "sample", typedInstead: false, voice: null, step: "capture" };
    case "typeInstead":
      return { ...state, typedInstead: true, voice: null, step: "safety", answers: clearedAnswers(state) };
    case "voiceResult":
      // A usable voice result goes straight to matched drips; otherwise the quick questions fill in.
      return {
        ...state,
        voice: action.record,
        step: action.record.kind === "signal" ? "recommended" : "questions",
        answers: clearedAnswers(state),
      };
    case "answer":
      return {
        ...state,
        answers: { ...state.answers, questions: { ...state.answers.questions, [action.question]: action.value } },
      };
    case "toggleSymptom": {
      const has = state.answers.symptoms.includes(action.symptom);
      const symptoms = has
        ? state.answers.symptoms.filter((symptom) => symptom !== action.symptom)
        : [...state.answers.symptoms, action.symptom];
      return { ...state, answers: { ...state.answers, symptoms } };
    }
    case "setNote":
      return { ...state, answers: { ...state.answers, note: action.note.slice(0, 500) } };
    case "submitQuestions":
      if (!questionsComplete(state)) return state;
      return { ...state, step: "recommended", interest: stillRecommended(state, state.interest) };
    case "setInterest":
      return { ...state, interest: stillRecommended(state, action.product) };
    case "continueToBooking":
      return state.step === "recommended" ? { ...state, step: "confirm", slot: state.slot ?? "11:40" } : state;
    case "requestVisit":
      return state.step === "confirm" ? { ...state, step: "booked" } : state;
    case "back": {
      if (state.step === "safety") {
        return { ...state, step: "landing" };
      }
      if (state.voice && (state.step === "questions" || (state.step === "recommended" && state.voice.kind === "signal"))) {
        return { ...state, step: "landing" };
      }
      const previous = BACK[state.step];
      return previous ? { ...state, step: previous } : state;
    }
    case "useSampleInstead": {
      const keepStep = state.step === "landing" || state.step === "emergency" || state.step === "medical";
      return keepStep
        ? { ...state, liveEnabled: false, voice: null, typedInstead: false }
        : { ...state, liveEnabled: false, voice: null, typedInstead: false, captureMode: "sample", step: "capture" };
    }
    case "reset":
      return { ...state, ...journey() };
    default:
      return state;
  }
}

export function confirmedConcerns(state: DemoState): string[] {
  const { questions, symptoms } = state.answers;
  const concerns: string[] = [];
  for (const id of questionOrder(state)) {
    if (questions[id] === true) concerns.push(QUESTIONS[id].concern);
  }
  for (const sign of voiceSigns(state)) {
    const promoted = SIGNS[sign].promotes;
    if (questions[promoted] !== false && !concerns.includes(QUESTIONS[promoted].concern)) concerns.push(QUESTIONS[promoted].concern);
  }
  if (symptoms.includes("low-energy") && !concerns.includes("low energy")) concerns.push("low energy");
  for (const symptom of OTHER_SYMPTOMS) {
    if (symptom.id !== "low-energy" && symptoms.includes(symptom.id)) concerns.push(symptom.label.toLowerCase());
  }
  // Clinic note leads with thirst, then energy, matching how staff read the card.
  const order = ["thirst", "low energy"];
  return concerns.sort((a, b) => rank(a, order) - rank(b, order));
}

function rank(value: string, order: string[]): number {
  const index = order.indexOf(value);
  return index === -1 ? order.length : index;
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

export function intakeSummary(state: DemoState): string {
  const concerns = confirmedConcerns(state);
  const asked = state.safety.keepsLiquidsDown;
  const fluids = asked === null ? "" : asked ? "Can keep fluids down. " : "Fluids status not confirmed. ";
  if (concerns.length === 0) return `${fluids}No main concerns selected.`;
  if (concerns.length === 1) return `${fluids}Main concern is ${concerns[0]}.`;
  return `${fluids}Main concerns are ${joinList(concerns)}.`;
}

/** The promoted question the customer answered "yes" to. */
export function confirmedPromotion(state: DemoState): QuestionId | null {
  const promoted = promotedQuestion(state);
  return promoted && state.answers.questions[promoted] === true ? promoted : null;
}

export type TraceTone = "signal" | "question" | "answer" | "result" | "muted";
export interface TraceItem {
  label: string;
  tone: TraceTone;
}

const SHORT_QUESTION: Record<QuestionId, string> = {
  lowEnergy: "low-energy question",
  thirst: "thirst question",
  nausea: "nausea question",
  stressed: "“stressed lately” question",
  tense: "“tense lately” question",
  runDown: "“run down lately” question",
};

export function buildTrace(state: DemoState): TraceItem[] {
  const voice = state.voice;
  const sourceLabel = voice?.source === "live" ? "Live" : "Simulated";
  const intakeDone = ["recommended", "confirm", "booked"].includes(state.step);
  const trace: TraceItem[] = [];

  if (state.scenario === "typed") {
    trace.push({ label: "Typed intake (control arm)", tone: "muted" });
  } else if (state.typedInstead) {
    trace.push({ label: "Customer chose to type", tone: "muted" });
  } else if (!voice) {
    trace.push({ label: "Waiting for voice or typed intake", tone: "muted" });
    return trace;
  } else if (voice.kind === "signal") {
    trace.push({ label: `${sourceLabel} ${SIGNS[voice.sign].label.toLowerCase()} signal (${voice.level})`, tone: "signal" });
  } else if (voice.kind === "unsuitable") {
    trace.push({ label: `${sourceLabel} audio unsuitable`, tone: "muted" });
  } else if (voice.kind === "timeout") {
    trace.push({ label: `${sourceLabel} analysis timeout`, tone: "muted" });
  } else {
    trace.push({ label: `Live analysis failed: ${voice.status}`, tone: "muted" });
  }

  const promoted = promotedQuestion(state);
  if (promoted) {
    trace.push({ label: SHORT_QUESTION[promoted], tone: "question" });
    const answer = state.answers.questions[promoted];
    if (answer === true) trace.push({ label: "customer confirmed", tone: "answer" });
    else if (answer === false) trace.push({ label: "customer said no", tone: "answer" });
  } else {
    trace.push({ label: "Standard symptom chooser", tone: "question" });
  }

  if (intakeDone) trace.push({ label: "recommendations updated", tone: "result" });
  return trace;
}
