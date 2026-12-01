"use client";

import { useState, useSyncExternalStore, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { motion, useReducedMotion, type Variants } from "motion/react";
import { ADD_ONS, productPrice } from "@/lib/demo/content";
import {
  SAMPLE_DISTANCE_KM,
  formatDistance,
  openStatus,
} from "@/lib/demo/locations";
import {
  currentLocation,
  type Action,
  type DemoState,
  type SafetyAnswers,
} from "@/lib/demo/state";
import { CartButton } from "../Cart";
import { TypedParagraph, typedRevealMs } from "../TypedParagraph";
import { VoiceOrb } from "../VoiceOrb";
import Image from "next/image";
import {
  CheckSmall,
  Heading,
  Plus,
  ScreenHead,
  Stethoscope,
  YesNo,
} from "../ui";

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

/** Add-on tiles rise in one after another once the typed line has landed. */
const TILE_IN: Variants = {
  hidden: { opacity: 0, y: 28, scale: 0.92 },
  shown: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: "spring", stiffness: 240, damping: 20, mass: 0.9 },
  },
};

export function Landing({ state, dispatch }: Props) {
  const [failedMap, setFailedMap] = useState<string | null>(null);
  const reduceMotion = useReducedMotion();
  const location = currentLocation(state);
  const minute = useMinute();
  const status =
    minute === null ? null : openStatus(location, new Date(minute * 60_000));
  const hoursClass = `notify-hours${status?.open ? " open" : ""}`;
  const metaParts = [
    {
      text: formatDistance(state.distanceKm ?? SAMPLE_DISTANCE_KM),
      className: "notify-distance",
    },
    ...(status
      ? status.label
          .split(" • ")
          .map((text) => ({ text, className: hoursClass }))
      : []),
  ];

  const greeting = state.firstName
    ? `Hey, ${state.firstName}!`
    : "Tired and Run\u00a0Down?";
  const rest = state.firstName
    ? "Tired and Run\u00a0Down? Tell me how you're feeling and I'll build your protocol."
    : "Tell me how you're feeling and I'll build your protocol.";
  const tilesDelay = typedRevealMs(greeting, rest) / 1000;

  return (
    <section className="screen landing" aria-labelledby="landing-title">
      <header className="landing-head">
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
          <div className="notify-body">
            <div className="notify-text">
              <strong>{location.name}</strong>
              <span className="notify-meta">
                {metaParts.map((part, i) => (
                  <span key={part.text}>
                    {i > 0 && <span aria-hidden="true"> • </span>}
                    <span className={part.className}>{part.text}</span>
                  </span>
                ))}
              </span>
            </div>
            <button
              type="button"
              className="notify-book"
              aria-label={`Book a drip at ${location.name}`}
              onClick={() => dispatch({ type: "bookFromLanding" })}
            >
              Book a drip
            </button>
          </div>
        </div>
        <CartButton
          count={state.addOns.length}
          onOpen={() => dispatch({ type: "setCartOpen", open: true })}
        />
      </header>

      <div className="landing-space" />

      <TypedParagraph id="landing-title" greeting={greeting} rest={rest} />

      <div className="landing-space" />

      <motion.ul
        className="addons"
        aria-label="Quick shot add-ons"
        initial={reduceMotion ? false : "hidden"}
        animate="shown"
        variants={{
          hidden: {},
          shown: {
            transition: { delayChildren: tilesDelay, staggerChildren: 0.09 },
          },
        }}
      >
        {ADD_ONS.map((addOn) => {
          const added = state.addOns.includes(addOn.id);
          const price = productPrice(addOn, location);
          return (
            <motion.li key={addOn.id} variants={TILE_IN}>
              <button
                type="button"
                className="addon"
                aria-pressed={added}
                aria-label={`${added ? "Remove" : "Add"} ${addOn.name}, ${price}`}
                onClick={() =>
                  dispatch({ type: "toggleAddOn", addOn: addOn.id })
                }
              >
                <Image
                  src={addOn.image}
                  alt={addOn.alt}
                  width={360}
                  height={360}
                  sizes="88px"
                />
                <span className="addon-name">{addOn.name}</span>
                <span className="addon-price">{price}</span>
                <span className="addon-plus" aria-hidden="true">
                  {added ? <CheckSmall /> : <Plus />}
                </span>
              </button>
            </motion.li>
          );
        })}
      </motion.ul>
      <div className="actions" style={{ paddingTop: 8 }}>
        <button
          type="button"
          className="composer composer-voice"
          aria-label="I'm feeling… Start your voice check-in"
          onClick={() => {
            const start = () =>
              flushSync(() => dispatch({ type: "startCheckIn" }));
            const reduceMotion = window.matchMedia(
              "(prefers-reduced-motion: reduce)",
            ).matches;
            if (document.startViewTransition && !reduceMotion)
              document.startViewTransition(start);
            else start();
          }}
        >
          <span className="composer-text composer-placeholder">
            I&apos;m feeling…
          </span>
          <VoiceOrb state="idle" small />
        </button>
      </div>
    </section>
  );
}

const SAFETY_QUESTIONS: {
  field: keyof SafetyAnswers;
  legend: string;
  hint?: string;
}[] = [
  { field: "keepsLiquidsDown", legend: "Can you keep liquids down?" },
  { field: "repeatedVomiting", legend: "Have you been vomiting repeatedly?" },
  { field: "headInjury", legend: "Have you had a recent head injury?" },
  {
    field: "emergencySymptoms",
    legend:
      "After drinking, is there any confusion, difficulty waking, seizures, or slow or irregular breathing?",
    hint: "This applies to you or anyone you're with.",
  },
];

export function Safety({ state, dispatch }: Props) {
  const complete = Object.values(state.safety).every((value) => value !== null);
  return (
    <section className="screen">
      <ScreenHead onBack={() => dispatch({ type: "back" })} />
      <Heading className="sr-only">A quick safety check</Heading>
      <div className="stack">
        {SAFETY_QUESTIONS.map((question) => (
          <YesNo
            key={question.field}
            legend={question.legend}
            hint={question.hint}
            value={state.safety[question.field]}
            onChange={(value) =>
              dispatch({ type: "setSafety", field: question.field, value })
            }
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
          Continue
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
          Confusion, difficulty waking, seizures, or slow or irregular breathing
          after drinking need emergency care right away. Don&apos;t wait for an
          IV visit, and don&apos;t leave the person alone.
        </p>
        <p
          className="small"
          style={{ margin: 0, color: "inherit", opacity: 0.8 }}
        >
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
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => dispatch({ type: "reset" })}
        >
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
        <div
          style={{
            display: "flex",
            gap: 12,
            alignItems: "center",
            margin: "14px 0 6px",
          }}
        >
          <span className="icon-btn" aria-hidden="true">
            <Stethoscope />
          </span>
          <Heading>Let&apos;s get you checked first</Heading>
        </div>
        <p style={{ margin: 0, color: "var(--ink-soft)" }}>
          Based on your answers, an IV visit isn&apos;t the right next step
          today. In a real visit, we&apos;d connect you with a medical
          evaluation instead.
        </p>
      </div>
      <p className="small" style={{ marginTop: 18 }}>
        This demo branch ends here. No booking or recommendations are shown.
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={() => dispatch({ type: "reset" })}
        >
          Restart demo
        </button>
      </div>
    </section>
  );
}
