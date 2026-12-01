"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";
import { analyzeLive } from "@/lib/amplifier/client";
import {
  MicrophoneError,
  startRecording,
  type Recording,
} from "@/lib/audio/recorder";
import {
  LIVE_CLIP_SECONDS,
  LIVE_MIN_SECONDS,
  SAMPLE_CLIP_SECONDS,
  SAMPLE_PLAYBACK_MS,
  SAMPLE_TRANSCRIPTS,
} from "@/lib/demo/content";
import {
  sampleVoiceRecord,
  scenarioInfo,
  voiceSentence,
  type Action,
  type DemoState,
  type VoiceRecord,
} from "@/lib/demo/state";
import { TypedParagraph } from "../TypedParagraph";
import { VoiceOrb } from "../VoiceOrb";
import { Close, Drip, Heading, Keyboard, ScreenHead } from "../ui";

interface Props {
  state: DemoState;
  dispatch: Dispatch<Action>;
}

export function Consent({ state, dispatch }: Props) {
  return (
    <section className="screen">
      <ScreenHead onBack={() => dispatch({ type: "back" })} />
      <p className="eyebrow">Before we record</p>
      <Heading>Is it okay to use your microphone?</Heading>
      <div className="card stack" style={{ gap: 10 }}>
        <p style={{ margin: 0 }}>
          When you continue, we&apos;ll record about 22 seconds of your voice.
        </p>
        {state.liveEnabled ? (
          <p style={{ margin: 0 }}>
            The recording is sent to our technology partner, Amplifier Health,
            for a quick voice check that helps tailor your protocol. It
            isn&apos;t a diagnosis.
          </p>
        ) : (
          <p style={{ margin: 0 }}>
            This is a demo: the recording stays on this device and isn&apos;t
            sent anywhere. The result you see next is simulated, and it
            isn&apos;t a diagnosis.
          </p>
        )}
        <p style={{ margin: 0 }}>
          The audio is discarded from this device{" "}
          {state.liveEnabled ? "after the analysis" : "as soon as you stop"}.
        </p>
      </div>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => dispatch({ type: "consentGiven" })}
        >
          I agree, start recording
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => dispatch({ type: "typeInstead" })}
        >
          <Keyboard /> Type instead
        </button>
      </div>
    </section>
  );
}

type Phase = "listening" | "thinking" | "done";

function formatClock(seconds: number) {
  const whole = Math.min(99, Math.floor(seconds));
  return `0:${whole.toString().padStart(2, "0")}`;
}

function syntheticLevel(t: number) {
  return (
    0.35 +
    0.3 * Math.sin(t * 7.1) * Math.sin(t * 2.3) +
    0.25 * Math.abs(Math.sin(t * 13.7))
  );
}

type MicSource = "pending" | "real" | "simulated";

export function Capture({ state, dispatch }: Props) {
  const [phase, setPhase] = useState<Phase>("listening");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [micSource, setMicSource] = useState<MicSource>("pending");
  const [result, setResult] = useState<VoiceRecord | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const mode = state.captureMode;
  const live = mode === "live";
  const info = scenarioInfo(state.scenario);
  const transcript = SAMPLE_TRANSCRIPTS[info.sign];

  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const controller = new AbortController();
    const finish = (record: VoiceRecord) => {
      if (cancelled) return;
      setResult(record);
      setPhase("done");
    };
    const pushLevel = (value: number) => {
      setLevel(value);
    };
    const showSimulatedResult = () => {
      stopRef.current = null;
      cancelAnimationFrame(frame);
      setPhase("thinking");
      pushLevel(0);
      const record = sampleVoiceRecord(state.scenario);
      timers.push(
        setTimeout(
          () => finish(record),
          record.kind === "timeout" ? 3200 : 1800,
        ),
      );
    };
    /** Runs the 20-second timer; `read` supplies each frame's level. */
    const runClock = (read: (seconds: number) => number, done: () => void) => {
      const started = performance.now();
      const tick = () => {
        const seconds = (performance.now() - started) / 1000;
        setElapsed(Math.min(seconds, LIVE_CLIP_SECONDS));
        pushLevel(read(seconds));
        if (seconds >= LIVE_CLIP_SECONDS) {
          done();
          return;
        }
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };

    if (mode === "sample") {
      const started = performance.now();
      const tick = () => {
        const progress = Math.min(
          1,
          (performance.now() - started) / SAMPLE_PLAYBACK_MS,
        );
        setElapsed(progress * SAMPLE_CLIP_SECONDS);
        pushLevel(progress < 1 ? syntheticLevel(progress * 20) : 0);
        if (progress < 1) {
          frame = requestAnimationFrame(tick);
          return;
        }
        showSimulatedResult();
      };
      frame = requestAnimationFrame(tick);
    } else if (mode === "mic") {
      const simulate = () => {
        setMicSource("simulated");
        stopRef.current = showSimulatedResult;
        runClock(syntheticLevel, showSimulatedResult);
      };
      startRecording()
        .then((recording) => {
          if (cancelled) {
            recording.cancel();
            return;
          }
          recordingRef.current = recording;
          setMicSource("real");
          const stop = () => {
            recordingRef.current = null;
            recording.cancel();
            showSimulatedResult();
          };
          stopRef.current = stop;
          runClock(() => recording.level(), stop);
        })
        .catch(() => {
          if (!cancelled) simulate();
        });
    } else {
      let analyzing = false;
      const analyze = async (recording: Recording) => {
        if (analyzing) return;
        analyzing = true;
        stopRef.current = null;
        cancelAnimationFrame(frame);
        recordingRef.current = null;
        setPhase("thinking");
        pushLevel(0);
        let audio: Blob | null = await recording.stop();
        const record = await analyzeLive(audio, {
          signal: controller.signal,
        });
        audio = null;
        finish(record);
      };
      startRecording()
        .then((recording) => {
          if (cancelled) {
            recording.cancel();
            return;
          }
          recordingRef.current = recording;
          setMicSource("real");
          stopRef.current = () => void analyze(recording);
          runClock(
            () => recording.level(),
            () => void analyze(recording),
          );
        })
        .catch((error: unknown) => {
          const status =
            error instanceof MicrophoneError
              ? error.status
              : "microphone unavailable";
          const message =
            error instanceof Error
              ? error.message
              : "The microphone could not be opened.";
          finish({ source: "live", kind: "failed", status, message });
        });
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      controller.abort();
      recordingRef.current?.cancel();
      recordingRef.current = null;
    };
    // Capture runs once per visit to this step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const clipSeconds =
    mode === "sample" ? SAMPLE_CLIP_SECONDS : LIVE_CLIP_SECONDS;
  const words = transcript.split(" ");
  const shownWords =
    mode === "sample"
      ? Math.round((elapsed / SAMPLE_CLIP_SECONDS) * words.length)
      : 0;
  const recording = phase === "listening" && micSource !== "pending";
  const canStop =
    mode === "mic"
      ? recording
      : live && recording && elapsed >= LIVE_MIN_SECONDS;
  const tag = live
    ? "Live analysis"
    : mode === "sample"
      ? "Demo sample · simulated"
      : micSource === "simulated"
        ? "Simulated recording · no microphone"
        : "Your microphone · result simulated";

  let prompt: string;
  if (phase === "thinking")
    prompt =
      mode === "mic"
        ? "Thanks, that's plenty. Your recording was discarded."
        : "Thanks, that's plenty.";
  else if (micSource === "pending") prompt = "Opening your microphone…";
  else if (micSource === "simulated")
    prompt = "No microphone available, so we're simulating this recording.";
  else prompt = "Start speaking… tell us how this morning is going.";

  const heard = phase !== "listening" && mode === "sample" ? transcript : null;
  /** While recording, the screen is just the orb; only the sample's transcript writes itself in up top. */
  const showTop = phase === "thinking" || (mode === "sample" && shownWords > 0);
  const sentence = result ? voiceSentence(result) : null;
  const stopLabel = canStop
    ? "Stop recording"
    : live
      ? `Keep going, ${LIVE_MIN_SECONDS} seconds minimum`
      : "Recording";

  return (
    <section
      className="voice-screen"
      data-phase={phase}
      aria-labelledby="capture-title"
    >
      <div className="voice-glow" />
      {phase === "done" ? null : (
        <h1 id="capture-title" className="sr-only">
          {phase === "listening" ? "Listening" : "Choosing your next question"}
        </h1>
      )}
      <div className="voice-top">
        {showTop ? (
          <p
            className={`transcript${heard || (phase === "thinking" && mode !== "sample") ? " heard" : ""}`}
            aria-live="off"
          >
            {heard ? (
              heard
            ) : mode !== "sample" || shownWords === 0 ? (
              <span
                className={phase === "thinking" ? undefined : "placeholder"}
              >
                {mode === "sample" ? "Start speaking" : prompt}
              </span>
            ) : (
              <>
                {words.slice(0, shownWords).join(" ")}{" "}
                <span className="pending">
                  {words.slice(shownWords).join(" ")}
                </span>
              </>
            )}
          </p>
        ) : null}
        <button
          type="button"
          className="voice-close"
          onClick={() => dispatch({ type: "back" })}
          aria-label="Cancel and go back"
        >
          <Close />
        </button>
      </div>
      {phase === "done" && sentence ? (
        <div className="voice-result" role="status">
          <TypedParagraph
            id="capture-title"
            greeting={sentence}
            rest="Let's run a quick safety check, then I'll build your protocol."
          />
        </div>
      ) : null}

      {phase !== "listening" ? (
        <span className={`label-tag voice-tag${live ? " live" : ""}`}>
          {tag}
        </span>
      ) : null}

      {phase === "thinking" ? (
        <div className="thinking-panel" role="status">
          <p>
            {live ? "Analyzing your voice…" : "Choosing your next question…"}
          </p>
          <span className="dots" aria-hidden="true">
            <i />
            <i />
            <span className="dots-icon">
              <Drip />
            </span>
            <i />
          </span>
        </div>
      ) : null}

      {phase === "done" && result ? (
        <div className="voice-dock">
          <VoiceOrb state="idle" />
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={() => dispatch({ type: "voiceResult", record: result })}
          >
            Continue
          </button>
        </div>
      ) : (
        <div className="voice-dock">
          <span className="state-label" role="status">
            {phase === "listening"
              ? micSource === "pending" && mode !== "sample"
                ? "Starting"
                : "Listening"
              : "Thinking"}
          </span>
          {phase === "listening" && mode !== "sample" ? (
            <button
              type="button"
              className="orb-stop"
              disabled={!canStop}
              aria-label={stopLabel}
              onClick={() => stopRef.current?.()}
            >
              <VoiceOrb state="listening" level={level} />
            </button>
          ) : (
            <VoiceOrb
              state={phase === "listening" ? "listening" : "thinking"}
              level={phase === "listening" ? level : 0}
            />
          )}
          <span
            className="timer"
            aria-label={`${Math.floor(elapsed)} of ${clipSeconds} seconds`}
          >
            {phase === "listening"
              ? `${formatClock(elapsed)} / ${formatClock(clipSeconds)}`
              : mode === "mic"
                ? `${formatClock(elapsed)} recorded · audio discarded`
                : `${formatClock(clipSeconds)} recorded`}
          </span>
        </div>
      )}
    </section>
  );
}
