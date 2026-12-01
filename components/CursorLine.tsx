"use client";

import { useEffect, useState } from "react";

const CHAR_MS = 26;

function Typed({ text }: { text: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const id = requestAnimationFrame(() => setShown(text.length));
      return () => cancelAnimationFrame(id);
    }
    const id = setInterval(() => {
      setShown((count) => {
        if (count >= text.length) clearInterval(id);
        return Math.min(text.length, count + 1);
      });
    }, CHAR_MS);
    return () => clearInterval(id);
  }, [text]);
  return <>{text.slice(0, shown)}</>;
}

/** One status line that types itself out behind a blinking cursor, retyping whenever `text` changes. */
export function CursorLine({ text }: { text: string }) {
  return (
    <p className="cursor-line" role="status">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        <Typed key={text} text={text} />
        <i className="cursor-caret" />
      </span>
    </p>
  );
}
