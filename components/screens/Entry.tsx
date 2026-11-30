"use client";

import { useState, useSyncExternalStore, type Dispatch } from "react";
import { ADD_ONS, productPrice } from "@/lib/demo/content";
import { formatDistance, openStatus } from "@/lib/demo/locations";
import { currentLocation, type Action, type DemoState, type SafetyAnswers } from "@/lib/demo/state";
import { VoiceOrb } from "../VoiceOrb";
import Image from "next/image";
import { CheckSmall, Heading, Mic, Plus, ScreenHead, Stethoscope, YesNo } from "../ui";

interface Props {
  state: DemoState;
  dispatch: Dispatch<Action>;
}

const minuteClock = (onChange: () => void) => {
  const id = window.setInterval(onChange, 30_000);
  return () => window.clearInterval(id);
};

/** The current minute on the client; null while prerendering so hours are never baked into the build. */
function useMinute(): number | null {
  return useSyncExternalStore(
    minuteClock,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  );
}

const WORD_STEP_MS = 110;

/**
 * One flowing paragraph that writes itself in word by word, like the shot's live transcript:
 * written words settle to full ink while the newest ones trail off in gray.
 */
function TypedParagraph({ greeting, rest }: { greeting: string; rest: string }) {
  let index = 0;
  const words = (text: string) =>
    text.split(" ").map((word, i) => (
      <span key={i}>
        {i > 0 && " "}
        <span className="typed-word" style={{ animationDelay: `${index++ * WORD_STEP_MS}ms` }}>
          {word}
        </span>
      </span>
    ));
  return (
    <div className="typed-thread">
      <Heading id="landing-title" className="typed-line">
        {words(greeting)}
      </Heading>{" "}
      <p className="typed-line">{words(rest)}</p>
    </div>
  );
}

export function Landing({ state, dispatch }: Props) {
  const [failedMap, setFailedMap] = useState<string | null>(null);
  const location = currentLocation(state);
  const minute = useMinute();
  const status = minute === null ? null : openStatus(location, new Date(minute * 60_000));

  return (
    <section className="screen landing" aria-labelledby="landing-title">
      <div className="notify">
        <span className="notify-thumb map-thumb">
          {failedMap !== location.id && (
            <Image
              key={location.id}
              src={location.map}
              alt={`Map showing ${location.name}`}
              width={56}
              height={56}
              priority
              unoptimized
              onError={() => setFailedMap(location.id)}
            />
          )}
          <span className="map-pin" aria-hidden="true" />
          <a
            className="map-credit"
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            aria-label="Map data © OpenStreetMap contributors (opens in a new tab)"
            title="Map data © OpenStreetMap contributors"
          >
            ©
          </a>
        </span>
        <span className="notify-body">
          <strong>{location.name}</strong>
          <span className="notify-address">{location.address}</span>
          <span className="notify-meta">
            {state.distanceKm !== null && <span className="notify-distance">{formatDistance(state.distanceKm)}</span>}
            {status && (
              <span className={`notify-hours${status.open ? " open" : ""}`}>{status.label}</span>
            )}
          </span>
        </span>
      </div>

      <div className="landing-space" />

      <TypedParagraph
        greeting={state.firstName ? `Hey, ${state.firstName}!` : "Hey there!"}
        rest={"Tired? Run\u00a0down? Feeling great? Tell me how you're doing and I'll take it from there."}
      />

      <ul className="addons" aria-label="Quick shot add-ons">
        {ADD_ONS.map((addOn) => {
          const added = state.addOns.includes(addOn.id);
          const price = productPrice(addOn, location);
          return (
            <li key={addOn.id}>
              <button
                type="button"
                className="addon"
                aria-pressed={added}
                aria-label={`${added ? "Remove" : "Add"} ${addOn.name}, ${price}`}
                onClick={() => dispatch({ type: "toggleAddOn", addOn: addOn.id })}
              >
                <Image src={addOn.image} alt={addOn.alt} width={360} height={360} sizes="88px" />
                <span className="addon-name">{addOn.name}</span>
                <span className="addon-price">{price}</span>
                <span className="addon-plus" aria-hidden="true">
                  {added ? <CheckSmall /> : <Plus />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="actions" style={{ paddingTop: 8 }}>
        <button
          type="button"
          className="composer composer-voice"
          aria-label="I'm feeling… Start your voice check-in"
          onClick={() => dispatch({ type: "startCheckIn" })}
        >
          <VoiceOrb state="idle" small />
          <span className="composer-text composer-placeholder">I&apos;m feeling…</span>
          <span className="composer-end composer-mic" aria-hidden="true">
            <Mic />
          </span>
        </button>
      </div>
    </section>
  );
}

const SAFETY_QUESTIONS: { field: keyof SafetyAnswers; legend: string; hint?: string; alert?: boolean }[] = [
  { field: "keepsLiquidsDown", legend: "Can you keep liquids down?" },
  { field: "repeatedVomiting", legend: "Have you been vomiting repeatedly?" },
  { field: "headInjury", legend: "Have you had a recent head injury?" },
  {
    field: "emergencySymptoms",
    legend: "After drinking, is there any confusion, difficulty waking, seizures, or slow or irregular breathing?",
    hint: "This applies to you or anyone you're with.",
    alert: true,
  },
];

export function Safety({ state, dispatch }: Props) {
  const complete = Object.values(state.safety).every((value) => value !== null);
  return (
    <section className="screen">
      <ScreenHead onBack={() => dispatch({ type: "back" })} step="Step 1 of 4" />
      <p className="eyebrow">Safety first</p>
      <Heading>A quick safety check</Heading>
      <p className="lede">Four questions before we go any further.</p>
      <div className="stack">
        {SAFETY_QUESTIONS.map((question) => (
          <YesNo
            key={question.field}
            legend={question.legend}
            hint={question.hint}
            className={question.alert ? "alert" : ""}
            value={state.safety[question.field]}
            onChange={(value) => dispatch({ type: "setSafety", field: question.field, value })}
          />
        ))}
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={!complete}
          onClick={() => dispatch({ type: "submitSafety" })}
        >
          {state.scenario === "typed" ? "Continue" : "Continue to voice check-in"}
        </button>
        <p className="small" style={{ margin: 0, textAlign: "center" }}>
          In this demo, your answers stay on this device.
        </p>
      </div>
    </section>
  );
}

export function EmergencyStop({ dispatch }: Props) {
  return (
    <section className="screen">
      <div className="stop" role="alert">
        <Heading>In a real emergency, call 911</Heading>
        <p style={{ margin: "0 0 10px" }}>
          Confusion, difficulty waking, seizures, or slow or irregular breathing after drinking need emergency care
          right away. Don&apos;t wait for an IV visit, and don&apos;t leave the person alone.
        </p>
        <p className="small" style={{ margin: 0, color: "inherit", opacity: 0.8 }}>
          Demo only: this screen doesn&apos;t place a call.{" "}
          <a href="https://www.niaaa.nih.gov/publications/brochures-and-fact-sheets/understanding-dangers-of-alcohol-overdose">
            NIAAA guidance
          </a>
        </p>
      </div>
      <p className="small" style={{ marginTop: 18 }}>
        This demo branch ends here.
      </p>
      <div className="actions">
        <button type="button" className="btn btn-secondary btn-block" onClick={() => dispatch({ type: "reset" })}>
          Restart demo
        </button>
      </div>
    </section>
  );
}

export function MedicalStop({ dispatch }: Props) {
  return (
    <section className="screen">
      <div className="stop calm">
        <span className="label-tag">Simulated route</span>
        <div style={{ display: "flex", gap: 12, alignItems: "center", margin: "14px 0 6px" }}>
          <span className="icon-btn" aria-hidden="true">
            <Stethoscope />
          </span>
          <Heading>Let&apos;s get you checked first</Heading>
        </div>
        <p style={{ margin: 0, color: "var(--ink-soft)" }}>
          Based on your answers, an IV visit isn&apos;t the right next step today. In a real visit, we&apos;d connect you
          with a medical evaluation instead.
        </p>
      </div>
      <p className="small" style={{ marginTop: 18 }}>
        This demo branch ends here. No booking or recommendations are shown.
      </p>
      <div className="actions">
        <button type="button" className="btn btn-secondary btn-block" onClick={() => dispatch({ type: "reset" })}>
          Restart demo
        </button>
      </div>
    </section>
  );
}
