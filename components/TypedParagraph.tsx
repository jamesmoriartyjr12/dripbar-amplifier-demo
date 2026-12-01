import { Heading } from "./ui";

const WORD_STEP_MS = 110;
/** How far into a word's `word-in` animation it reads as fully in (25% of 1.4 s). */
const WORD_SETTLE_MS = 350;

/** When the last word of the paragraph has landed, for sequencing what comes after it. */
export function typedRevealMs(...texts: string[]): number {
  const words = texts.join(" ").split(" ").length;
  return (words - 1) * WORD_STEP_MS + WORD_SETTLE_MS;
}

/**
 * One flowing paragraph that writes itself in word by word, like the shot's live transcript:
 * written words settle to full ink while the newest ones trail off in gray.
 * The first sentence is the screen's heading; the rest continues inline after it.
 */
export function TypedParagraph({
  id,
  greeting,
  rest,
}: {
  id?: string;
  greeting: string;
  rest: string;
}) {
  let index = 0;
  const words = (text: string) =>
    text.split(" ").map((word, i) => (
      <span key={i}>
        {i > 0 && " "}
        <span
          className="typed-word"
          style={{ animationDelay: `${index++ * WORD_STEP_MS}ms` }}
        >
          {word}
        </span>
      </span>
    ));
  return (
    <div className="typed-thread">
      <Heading id={id} className="typed-line">
        {words(greeting)}
      </Heading>{" "}
      <p className="typed-line">{words(rest)}</p>
    </div>
  );
}
