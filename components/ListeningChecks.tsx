"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckSmall } from "./ui";

/**
 * What the recording is gathering for Amplifier, in the order a listener would pick it up.
 * `at` is seconds of speech heard, so the checks only move while the customer is talking.
 * These describe coverage of the recording, not results: results only arrive after Amplifier replies.
 */
const CHECKS = [
  { label: "Voice", doing: "Listening for your voice", at: 0.5 },
  { label: "Pitch", doing: "Listening for pitch", at: 1.5 },
  { label: "Loudness", doing: "Listening for loudness", at: 3 },
  { label: "Pace", doing: "Following your speaking pace", at: 4.5 },
  { label: "Pauses", doing: "Noting pauses between words", at: 6 },
  { label: "Clarity", doing: "Checking voice clarity", at: 8 },
] as const;

export function checksDone(voiced: number): boolean {
  return voiced >= CHECKS[CHECKS.length - 1].at;
}

export function currentCheck(voiced: number) {
  return CHECKS.find((check) => voiced < check.at) ?? CHECKS[CHECKS.length - 1];
}

/**
 * One line, newest pill nearest the middle: each arrival is inserted at the center, so earlier pills
 * slide outward on both sides and keep their relative order, fading out at the edges.
 */
function centerOut<T>(items: readonly T[]): T[] {
  const row: T[] = [];
  for (const item of items) row.splice(Math.ceil(row.length / 2), 0, item);
  return row;
}

/** Once the recording has stopped (`stopped`), only the checks it finished stay. */
export function ListeningChecks({
  voiced,
  stopped = false,
}: {
  voiced: number;
  stopped?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const active = CHECKS.findIndex((check) => voiced < check.at);
  const visible =
    active === -1 ? CHECKS : CHECKS.slice(0, stopped ? active : active + 1);
  return (
    <div className="listen-checks-track">
      <ul
        className="listen-checks"
        aria-label="What the recording has picked up"
      >
        <AnimatePresence initial={false}>
          {centerOut(visible).map((check) => {
            const done = voiced >= check.at;
            return (
              <motion.li
                key={check.label}
                layout={reduceMotion ? false : "position"}
                className="listen-check"
                data-done={done || undefined}
                initial={
                  reduceMotion ? false : { opacity: 0, y: 10, scale: 0.85 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.85 }
                }
                transition={{ type: "spring", stiffness: 320, damping: 26 }}
              >
                <span className="listen-check-icon" aria-hidden="true">
                  {done ? <CheckSmall /> : <i />}
                </span>
                {check.label}
                <span className="sr-only">
                  {done ? ", done" : ", in progress"}
                </span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
}
