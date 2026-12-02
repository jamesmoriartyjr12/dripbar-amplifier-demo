import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { QUESTIONS, SIGNS } from "@/lib/amplifier/signs";
import { recommend } from "@/lib/demo/recommend";
import {
  buildTrace,
  confirmedConcerns,
  firstNameFromParam,
  initialState,
  intakeSummary,
  questionOrder,
  reducer,
  sampleVoiceRecord,
  scenarioFromParam,
  hydrationHeadline,
  voiceSentence,
  type Action,
  type DemoState,
  type Scenario,
  type VoiceRecord,
} from "@/lib/demo/state";
import { encodeWav, resample } from "@/lib/audio/wav";
import { ADD_ONS, PRODUCTS, productPrice } from "@/lib/demo/content";
import { DEFAULT_LOCATION, LOCATIONS, formatDistance, locationById, nearestLocation, openStatus } from "@/lib/demo/locations";
import { currentLocation } from "@/lib/demo/state";

function run(actions: Action[], start: DemoState = initialState()): DemoState {
  return actions.reduce(reducer, start);
}

/** Landing, then typing instead of talking: the shortest way to the safety check. */
const TO_SAFETY: Action[] = [{ type: "chooseSlot", slot: "11:40" }, { type: "typeInstead" }];

const SAFE_ANSWERS: Action[] = [
  { type: "setSafety", field: "keepsLiquidsDown", value: true },
  { type: "setSafety", field: "repeatedVomiting", value: false },
  { type: "setSafety", field: "headInjury", value: false },
  { type: "setSafety", field: "emergencySymptoms", value: false },
  { type: "submitSafety" },
];

function sampleRun(scenario: Scenario, extra: Action[] = []) {
  return run([
    { type: "setScenario", scenario },
    { type: "chooseSlot", slot: "11:40" },
    { type: "startSample" },
    { type: "voiceResult", record: sampleVoiceRecord(scenario) },
    ...SAFE_ANSWERS,
    ...extra,
  ]);
}

describe("safety routes", () => {
  it("ends the branch with 911 guidance for emergency symptoms", () => {
    const state = run([...TO_SAFETY, ...SAFE_ANSWERS.slice(0, 3), { type: "setSafety", field: "emergencySymptoms", value: true }, { type: "submitSafety" }]);
    expect(state.step).toBe("emergency");
  });

  it("emergency outranks every other answer", () => {
    const state = run([
      ...TO_SAFETY,
      { type: "setSafety", field: "keepsLiquidsDown", value: false },
      { type: "setSafety", field: "repeatedVomiting", value: true },
      { type: "setSafety", field: "headInjury", value: true },
      { type: "setSafety", field: "emergencySymptoms", value: true },
      { type: "submitSafety" },
    ]);
    expect(state.step).toBe("emergency");
  });

  it("routes inability to keep liquids down, repeated vomiting, or head injury to medical evaluation", () => {
    for (const [field, value] of [["keepsLiquidsDown", false], ["repeatedVomiting", true], ["headInjury", true]] as const) {
      const state = run([...TO_SAFETY, ...SAFE_ANSWERS.slice(0, 4), { type: "setSafety", field, value }, { type: "submitSafety" }]);
      expect(state.step).toBe("medical");
    }
  });

  it("waits until every safety question is answered", () => {
    expect(run([...TO_SAFETY, { type: "submitSafety" }]).step).toBe("safety");
  });

  it("is skipped after the voice step: a usable result goes to matched drips, otherwise to the questions", () => {
    const afterVoice = run([{ type: "startCheckIn" }, { type: "startSample" }, { type: "voiceResult", record: sampleVoiceRecord("voice-fatigue") }]);
    expect(afterVoice.step).toBe("recommended");
    expect(reducer(afterVoice, { type: "back" }).step).toBe("landing");
    expect(reducer(afterVoice, { type: "continueToBooking" }).step).toBe("confirm");
    const unusable = run([{ type: "startCheckIn" }, { type: "startSample" }, { type: "voiceResult", record: sampleVoiceRecord("voice-unsuitable") }]);
    expect(unusable.step).toBe("questions");
    expect(reducer(unusable, { type: "back" }).step).toBe("landing");
    expect(run([{ type: "startCheckIn" }, ...SAFE_ANSWERS]).step).toBe("capture");
  });
});

describe("fatigue walkthrough", () => {
  it("promotes the low-energy question and carries the confirmed answer through", () => {
    const state = sampleRun("voice-fatigue", [
      { type: "answer", question: "lowEnergy", value: true },
      { type: "answer", question: "thirst", value: true },
      { type: "answer", question: "nausea", value: false },
      { type: "submitQuestions" },
    ]);
    expect(questionOrder(state)[0]).toBe("lowEnergy");
    expect(QUESTIONS.lowEnergy.prompt).toBe("Is low energy one of your main concerns today?");
    expect(state.step).toBe("recommended");
    expect(intakeSummary(state)).toBe("Can keep fluids down. Main concerns are thirst and low energy.");
    expect(buildTrace(state).map((t) => t.label)).toEqual([
      "Simulated fatigue signal (consider)",
      "low-energy question",
      "customer confirmed",
      "recommendations updated",
    ]);
    const recs = recommend(state);
    expect(recs.drips[0].product.id).toBe("powerpack");
    expect(recs.drips.map((r) => r.product.price)).toEqual(["$224", "$109"]);
    expect(recs.ongoing.map((r) => r.product.id)).toEqual(["evolve", "supplements"]);
  });

  it("a 'no' keeps the answer and continues", () => {
    const state = sampleRun("voice-fatigue", [
      { type: "answer", question: "lowEnergy", value: false },
      { type: "answer", question: "thirst", value: true },
      { type: "answer", question: "nausea", value: false },
      { type: "submitQuestions" },
    ]);
    expect(state.step).toBe("recommended");
    expect(state.answers.questions.lowEnergy).toBe(false);
    expect(intakeSummary(state)).toBe("Can keep fluids down. Main concern is thirst.");
    expect(buildTrace(state)[2].label).toBe("customer said no");
    expect(recommend(state).drips[0].product.id).toBe("hydration");
  });

  it("matches drips from what the voice check flagged", () => {
    const voiced = (record: VoiceRecord) => run([{ type: "startCheckIn" }, { type: "voiceResult", record }]);
    const fatigue = voiced({ source: "live", kind: "signal", sign: "fatigue", level: "consider", also: [], issues: [] });
    expect(recommend(fatigue).drips[0].product.id).toBe("powerpack");
    expect(recommend(fatigue).drips[0].reasons).toContain("Your voice check suggests you may be fatigued");
    expect(recommend(fatigue).ongoing.length).toBeGreaterThan(0);
    expect(confirmedConcerns(fatigue)).toEqual(["low energy"]);
    const dry = voiced({ source: "live", kind: "signal", sign: "dehydration", level: "moderate", also: ["fatigue"], issues: [] });
    expect(recommend(dry).drips[0].product.id).toBe("hydration");
    expect(recommend(dry).drips[0].reasons).toContain("Your voice check suggests you may be dehydrated");
    expect(confirmedConcerns(dry)).toEqual(["thirst", "low energy"]);
    const faint = voiced({ source: "live", kind: "signal", sign: "fatigue", level: "low", also: [], issues: [] });
    expect(recommend(faint).drips[0].reasons).toEqual(["A simple place to start this morning"]);
  });

  it("leads with the drip for the strongest sign", () => {
    const top = (sign: "stress" | "anxiety" | "mood-disruption" | "fatigue", also: ("stress" | "fatigue" | "mood-disruption")[] = []) =>
      recommend(
        run([{ type: "startCheckIn" }, { type: "voiceResult", record: { source: "live", kind: "signal", sign, level: "elevated", also, issues: [] } }]),
      ).drips.map((rec) => rec.product.id);
    expect(top("stress")).toEqual(["soother", "hydration"]);
    expect(top("anxiety")).toEqual(["soother", "hydration"]);
    expect(top("mood-disruption", ["stress", "fatigue"])).toEqual(["debut", "soother", "powerpack"]);
    expect(top("fatigue", ["mood-disruption"])).toEqual(["powerpack", "debut", "hydration"]);
  });
});

describe("other signs", () => {
  const cases: [Scenario, keyof typeof QUESTIONS][] = [
    ["voice-dehydration", "thirst"],
    ["voice-stress", "stressed"],
    ["voice-anxiety", "tense"],
    ["voice-mood", "runDown"],
  ];

  it.each(cases)("%s promotes %s to the top and asks thirst and nausea once", (scenario, question) => {
    const state = sampleRun(scenario);
    const order = questionOrder(state);
    expect(order[0]).toBe(question);
    expect(order.filter((id) => id === "thirst")).toHaveLength(1);
    expect(order).toEqual(expect.arrayContaining(["thirst", "nausea"]));
  });

  it("dehydration confirmation leads with hydration", () => {
    const state = sampleRun("voice-dehydration", [
      { type: "answer", question: "thirst", value: true },
      { type: "answer", question: "nausea", value: false },
      { type: "submitQuestions" },
    ]);
    expect(recommend(state).drips[0].product.id).toBe("hydration");
    expect(buildTrace(state)[0].label).toBe("Simulated dehydration signal (consider)");
  });

  it("stress confirmation shows in the summary in plain words", () => {
    const state = sampleRun("voice-stress", [
      { type: "answer", question: "stressed", value: true },
      { type: "answer", question: "thirst", value: false },
      { type: "answer", question: "nausea", value: false },
      { type: "submitQuestions" },
    ]);
    expect(intakeSummary(state)).toBe("Can keep fluids down. Main concern is feeling stressed lately.");
  });

  it("customer-facing questions never name a sign or diagnosis", () => {
    const banned = ["fatigue", "dehydrat", "anxiety", "mood disruption", "depress", "diagnos", "detect", "condition", "signal"];
    expect(Object.keys(SIGNS)).toHaveLength(5);
    for (const { prompt } of Object.values(QUESTIONS)) {
      for (const word of banned) expect(prompt.toLowerCase()).not.toContain(word);
    }
  });
});

describe("voice sentence", () => {
  const live = (
    sign: "fatigue" | "dehydration" | "mood-disruption",
    level: "none" | "low" | "consider" | "moderate",
    also: ("stress" | "fatigue")[] = [],
  ): VoiceRecord => ({ source: "live", kind: "signal", sign, level, also, issues: [] });

  it("names what Amplifier flagged in plain words", () => {
    expect(voiceSentence(live("dehydration", "moderate"))).toBe("Sounds like you may be dehydrated.");
    expect(voiceSentence(live("dehydration", "moderate", ["fatigue"]))).toBe("Sounds like you may be dehydrated and fatigued.");
    expect(voiceSentence(live("mood-disruption", "consider", ["stress", "fatigue"]))).toBe(
      "Sounds like you may be feeling low and stressed.",
    );
  });

  it("softens faint results and reassures when nothing is flagged", () => {
    expect(voiceSentence(live("fatigue", "low"))).toBe("Sounds like you may be a little fatigued.");
    expect(voiceSentence(live("fatigue", "none"))).toBe("Sounds like you're doing pretty well.");
  });

  it("leads with an overall hydration score and doesn't repeat dehydration after it", () => {
    expect(hydrationHeadline(sampleVoiceRecord("voice-stress"))).toEqual({ score: 69, line: "You sound well hydrated, but may be stressed." });
    expect(hydrationHeadline(sampleVoiceRecord("voice-dehydration"))).toEqual({ score: 46, line: "You sound a little under-hydrated." });
    expect(hydrationHeadline(live("fatigue", "moderate"))).toBeNull();
  });

    it("falls back to questions when the recording can't be used", () => {
    expect(voiceSentence(sampleVoiceRecord("voice-unsuitable"))).toMatch(/couldn't quite hear you/);
    expect(voiceSentence({ source: "live", kind: "failed", status: "x", message: "y" })).toMatch(/few quick questions/);
    expect(voiceSentence(sampleVoiceRecord("voice-fatigue"))).toBe("Sounds like you may be fatigued.");
  });
});

describe("standard path", () => {
  it("typed, unsuitable and timeout share the standard chooser", () => {
    const typed = run([...TO_SAFETY, ...SAFE_ANSWERS]);
    const unsuitable = sampleRun("voice-unsuitable");
    const timeout = sampleRun("voice-timeout");
    for (const state of [typed, unsuitable, timeout]) {
      expect(state.step).toBe("questions");
      expect(questionOrder(state)).toEqual(["thirst", "nausea"]);
      expect(buildTrace(state).map((t) => t.label)).toContain("Standard symptom chooser");
    }
  });

  it("a failed live analysis keeps its status and uses the standard chooser", () => {
    const state = run([
      { type: "chooseSlot", slot: "11:40" },
      { type: "voiceResult", record: { source: "live", kind: "failed", status: "HTTP 401 UNAUTHORIZED", message: "bad" } },
      ...SAFE_ANSWERS,
    ]);
    expect(questionOrder(state)).toEqual(["thirst", "nausea"]);
    expect(buildTrace(state)[0].label).toBe("Live analysis failed: HTTP 401 UNAUTHORIZED");
    expect(reducer(state, { type: "useSampleInstead" })).toMatchObject({ step: "capture", captureMode: "sample", liveEnabled: false, voice: null });
  });

  it("typed scenario skips the voice screen entirely", () => {
    const typed = run([{ type: "setScenario", scenario: "typed" }, { type: "startCheckIn" }]);
    expect(typed.step).toBe("safety");
    expect(reducer(typed, { type: "back" }).step).toBe("landing");
    expect(run(SAFE_ANSWERS, typed).step).toBe("questions");
  });

  it("tapping I'm feeling opens the recording directly, in demo and live mode", () => {
    expect(run([{ type: "startCheckIn" }])).toMatchObject({ step: "capture", captureMode: "mic" });
    expect(reducer(run([{ type: "startCheckIn" }]), { type: "back" }).step).toBe("landing");
    const enabled = run([{ type: "setLiveEnabled", enabled: true }, { type: "startCheckIn" }]);
    expect(enabled).toMatchObject({ step: "capture", captureMode: "live" });
    expect(reducer(enabled, { type: "back" }).step).toBe("landing");
  });
});

describe("booking and reset", () => {
  const recommended = sampleRun("voice-fatigue", [
    { type: "answer", question: "lowEnergy", value: true },
    { type: "answer", question: "thirst", value: true },
    { type: "answer", question: "nausea", value: false },
    { type: "submitQuestions" },
  ]);

  it("books with the chosen interest and time", () => {
    const booked = run(
      [
        { type: "setInterest", product: "powerpack" },
        { type: "continueToBooking" },
        { type: "chooseSlot", slot: "12:50" },
        { type: "requestVisit" },
      ],
      recommended,
    );
    expect(booked).toMatchObject({ step: "booked", slot: "12:50", interest: "powerpack" });
  });

  it("drops a selected product that is no longer recommended after answers change", () => {
    const changed = run(
      [
        { type: "setInterest", product: "evolve" },
        { type: "back" },
        { type: "answer", question: "lowEnergy", value: false },
        { type: "submitQuestions" },
      ],
      recommended,
    );
    expect(changed.interest).toBeNull();
    const kept = run([{ type: "setInterest", product: "hydration" }, { type: "back" }, { type: "submitQuestions" }], recommended);
    expect(kept.interest).toBe("hydration");
  });

  it("reset returns to the landing page and keeps the scenario", () => {
    const state = run([{ type: "setScenario", scenario: "voice-stress" }, ...TO_SAFETY, ...SAFE_ANSWERS]);
    expect(reducer(state, { type: "reset" })).toMatchObject({ step: "landing", scenario: "voice-stress", slot: null });
  });

  it("parses the hidden scenario URL parameter", () => {
    expect(scenarioFromParam("stress")).toBe("voice-stress");
    expect(scenarioFromParam("mood-disruption")).toBe("voice-mood");
    expect(scenarioFromParam("typed")).toBe("typed");
    expect(scenarioFromParam("nope")).toBeNull();
  });
});

describe("nearest location and add-ons", () => {
  it("picks the nearest DRIPBaR from coordinates", () => {
    expect(nearestLocation(33.66, -117.99).id).toBe("huntington-beach"); // Huntington Beach
    expect(nearestLocation(34.05, -118.24).id).toBe("huntington-beach"); // Los Angeles
    expect(nearestLocation(39.53, -119.81).id).toBe("south-reno"); // Reno
    expect(nearestLocation(25.76, -80.19).id).toBe("ft-lauderdale-south-harbor-plaza"); // Miami
    expect(nearestLocation(40.71, -74.0).id).toBe("cranford-nj"); // New York
    expect(nearestLocation(41.82, -71.41).id).toBe("newport-goddard-row"); // Providence
    expect(nearestLocation(35.23, -80.84).id).toBe("greensboro"); // Charlotte
  });

  it("resolves ?loc= ids and aliases, and ignores unknown ones", () => {
    expect(locationById("naples")?.shortName).toBe("Naples");
    expect(locationById("Reno")?.id).toBe("south-reno");
    expect(locationById("nowhere")).toBeNull();
    expect(reducer(initialState(), { type: "setLocation", locationId: "nowhere" }).locationId).toBe(DEFAULT_LOCATION.id);
  });

  it("prices drips and add-ons at the chosen location", () => {
    const reno = reducer(initialState(), { type: "setLocation", locationId: "south-reno" });
    expect(productPrice(PRODUCTS.hydration, currentLocation(reno))).toBe("$99");
    expect(productPrice(PRODUCTS.powerpack, currentLocation(reno))).toBe("$199");
    expect(productPrice(PRODUCTS.evolve, currentLocation(reno))).toBe("Membership");
    expect(productPrice(PRODUCTS.hydration, DEFAULT_LOCATION)).toBe(PRODUCTS.hydration.price);
    for (const loc of LOCATIONS) for (const addOn of ADD_ONS) expect(loc.prices[addOn.priceKey]).toBeGreaterThan(0);
  });

  it("gives every location a street address and a bundled map thumbnail", () => {
    for (const loc of LOCATIONS) {
      expect(loc.address).toMatch(/^\d+\w* .+, .+, [A-Z]{2} \d{5}$/);
      expect(loc.map).toBe(`/maps/${loc.id}.webp`);
      expect(existsSync(join(process.cwd(), "public", loc.map))).toBe(true);
    }
  });

  it("toggles add-ons, clears them on reset, and keeps the location", () => {
    const state = run([
      { type: "setLocation", locationId: "naples" },
      { type: "toggleAddOn", addOn: "b12" },
      { type: "toggleAddOn", addOn: "tri-immune" },
      { type: "toggleAddOn", addOn: "b12" },
    ]);
    expect(state.addOns).toEqual(["tri-immune"]);
    expect(reducer(state, { type: "reset" })).toMatchObject({ addOns: [], locationId: "naples" });
  });

  it("opens and closes the visit cart, and closes it on reset", () => {
    const open = run([{ type: "toggleAddOn", addOn: "b12" }, { type: "setCartOpen", open: true }]);
    expect(open.cartOpen).toBe(true);
    expect(reducer(open, { type: "setCartOpen", open: false }).cartOpen).toBe(false);
    expect(reducer(open, { type: "reset" }).cartOpen).toBe(false);
  });
});

describe("wav encoding", () => {
  it("writes a 16 kHz mono PCM header", () => {
    const samples = resample(new Float32Array(48_000).fill(0.5), 48_000);
    expect(samples.length).toBe(16_000);
    const view = new DataView(encodeWav(samples));
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe("RIFF");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.byteLength).toBe(44 + 32_000);
  });
});

describe("landing personalization, distance and hours", () => {
  const at = (iso: string) => new Date(iso);
  const loc = (id: string) => locationById(id)!;

  it("sanitizes and caps ?name=", () => {
    expect(firstNameFromParam("james")).toBe("James");
    expect(firstNameFromParam("  Zoë  Smith ")).toBe("Zoë");
    expect(firstNameFromParam("O'Brien")).toBe("O'Brien");
    expect(firstNameFromParam("<script>alert(1)</script>")).toBe("Script");
    expect(firstNameFromParam("123")).toBeNull();
    expect(firstNameFromParam("")).toBeNull();
    expect(firstNameFromParam(null)).toBeNull();
    expect(firstNameFromParam("A".repeat(80))).toHaveLength(24);
    expect(reducer(initialState(), { type: "setName", firstName: "James" }).firstName).toBe("James");
  });

  it("formats distance in miles", () => {
    expect(formatDistance(4.02)).toBe("2.5m away");
    expect(formatDistance(0.05)).toBe("Under 0.1m away");
    expect(formatDistance(3218.7)).toBe("2,000m away");
  });

  it("keeps distance only for a geolocated pick", () => {
    const geo = reducer(initialState(), { type: "setLocation", locationId: "naples", distanceKm: 3.2 });
    expect(geo.distanceKm).toBe(3.2);
    expect(reducer(geo, { type: "setLocation", locationId: "naples" }).distanceKm).toBeNull();
    expect(reducer(geo, { type: "reset" }).distanceKm).toBe(3.2);
  });

  it("computes open status in the location's own time zone", () => {
    // Monday Nov 30, 2026, 11:00 AM in Los Angeles (19:00 UTC)
    expect(openStatus(loc("huntington-beach"), at("2026-11-30T19:00:00Z"))).toEqual({ open: true, label: "Open" });
    // Same instant is 2 PM in New York: Cranford closes at 3 PM on Mondays
    expect(openStatus(loc("cranford-nj"), at("2026-11-30T19:00:00Z"))).toEqual({ open: true, label: "Closes soon" });
    expect(openStatus(loc("huntington-beach"), at("2026-12-01T02:00:00Z")).label).toBe("Closes soon");
    // 8 AM Monday in Los Angeles: before opening
    expect(openStatus(loc("huntington-beach"), at("2026-11-30T16:00:00Z"))).toEqual({ open: false, label: "Closed" });
    // Newport is closed on Tuesdays
    expect(openStatus(loc("newport-goddard-row"), at("2026-12-01T17:00:00Z"))).toEqual({ open: false, label: "Closed" });
  });

  it("Book on the location card goes to the safety check, then the typed questions", () => {
    const booking = reducer(initialState(), { type: "bookFromLanding" });
    expect(booking).toMatchObject({ step: "safety", typedInstead: true, voice: null });
    expect(reducer(booking, { type: "back" }).step).toBe("landing");
    const answered = run(SAFE_ANSWERS, booking);
    expect(answered.step).toBe("questions");
    expect(questionOrder(answered)).toEqual(["thirst", "nausea"]);
    expect(reducer(run([{ type: "startCheckIn" }]), { type: "bookFromLanding" }).step).toBe("capture");
  });

  it("starts the check-in from the landing", () => {
    expect(reducer(initialState(), { type: "startCheckIn" })).toMatchObject({ step: "capture", captureMode: "mic" });
  });
});
