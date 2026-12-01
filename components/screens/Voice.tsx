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
import { CursorLine } from "../CursorLine";
import { ListeningChecks, checksDone, currentCheck } from "../ListeningChecks";
import { TypedParagraph } from "../TypedParagraph";
import { VoiceOrb } from "../VoiceOrb";
import { Close } from "../ui";

interface Props {
  state: DemoState;
  dispatch: Dispatch<Action>;
}

/** "confirm" is live mode only: the recording waits on this device until the customer chooses to send it. */
type Phase = "listening" | "confirm" | "thinking" | "done";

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

/** Orb level above which a frame counts as speech; below it is room noise between words. */
const VOICED_LEVEL = 0.25;

export function Capture({ state, dispatch }: Props) {
  const [phase, setPhase] = useState<Phase>("listening");
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [voiced, setVoiced] = useState(0);
  const [micSource, setMicSource] = useState<MicSource>("pending");
  const [result, setResult] = useState<VoiceRecord | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const sendRef = useRef<(() => void) | null>(null);
  const audioRef = useRef<Blob | null>(null);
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
    /** Runs the 20-second timer; `read` supplies each frame's level, and loud frames add up as speech. */
    const runClock = (read: (seconds: number) => number, done: () => void) => {
      const started = performance.now();
      let last = 0;
      let speech = 0;
      const tick = () => {
        const seconds = (performance.now() - started) / 1000;
        const value = read(seconds);
        if (value > VOICED_LEVEL) speech += seconds - last;
        last = seconds;
        setElapsed(Math.min(seconds, LIVE_CLIP_SECONDS));
        setVoiced(speech);
        pushLevel(value);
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
        setVoiced(progress * SAMPLE_CLIP_SECONDS);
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
      let stopping = false;
      const review = async (recording: Recording) => {
        if (stopping) return;
        stopping = true;
        stopRef.current = null;
        cancelAnimationFrame(frame);
        recordingRef.current = null;
        pushLevel(0);
        audioRef.current = await recording.stop();
        if (!cancelled) setPhase("confirm");
      };
      sendRef.current = async () => {
        const audio = audioRef.current;
        if (!audio) return;
        sendRef.current = null;
        audioRef.current = null;
        setPhase("thinking");
        const record = await analyzeLive(audio, {
          accessKey: state.accessKey,
          signal: controller.signal,
        });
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
          stopRef.current = () => void review(recording);
          runClock(
            () => recording.level(),
            () => void review(recording),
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
      audioRef.current = null;
      sendRef.current = null;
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

  const heard = phase !== "listening" && mode === "sample" ? transcript : null;
  /** Only the sample's transcript writes itself in up top; otherwise the screen is the orb and its checks. */
  const showTop =
    mode === "sample" && (phase !== "listening" || shownWords > 0);
  const sentence = result ? voiceSentence(result) : null;
  const stopLabel = canStop
    ? "Stop recording"
    : live
      ? `Keep going, ${LIVE_MIN_SECONDS} seconds minimum`
      : "Recording";

  let line: string;
  if (phase === "confirm") line = "Got it. Ready when you are";
  else if (phase === "thinking")
    line = live ? "Sending to Amplifier Health" : "Putting it together";
  else if (micSource === "pending" && mode !== "sample")
    line = "Opening your microphone";
  else if (!checksDone(voiced)) line = currentCheck(voiced).doing;
  else if (live && !canStop) line = "Got it. Keep talking a few more seconds";
  else
    line =
      mode === "sample"
        ? "Got everything I need"
        : "Got everything. Tap the orb when you're done";

  return (
    <section
      className="voice-screen"
      data-phase={phase}
      aria-labelledby="capture-title"
    >
      <div className="voice-glow" />
      {phase === "done" ? null : (
        <h1 id="capture-title" className="sr-only">
          {phase === "listening" ? "Listening" : "Analyzing your voice"}
        </h1>
      )}
      <div className="voice-top">
        {showTop ? (
          <p className={`transcript${heard ? " heard" : ""}`} aria-live="off">
            {heard ? (
              heard
            ) : shownWords === 0 ? (
              <span className="placeholder">Start speaking</span>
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
          <span className={`label-tag voice-tag${live ? " live" : ""}`}>
            {tag}
          </span>
        </div>
      ) : null}

      {phase === "confirm" ? (
        <div className="voice-dock">
          <CursorLine text={line} />
          <VoiceOrb state="idle" />
          <span className="timer">{formatClock(elapsed)} recorded</span>
          <ListeningChecks voiced={voiced} stopped />
          <div className="voice-consent">
            <p>
              Send this recording to our partner Amplifier Health? They score
              your voice for signs of fatigue, dehydration, stress, anxiety and
              mood to help tailor your protocol. It isn&apos;t a diagnosis.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => sendRef.current?.()}
            >
              Send for my voice check
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => {
                audioRef.current = null;
                dispatch({ type: "typeInstead" });
              }}
            >
              Don&apos;t send, answer questions instead
            </button>
          </div>
        </div>
      ) : phase === "done" && result ? (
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
          <CursorLine text={line} />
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
          {micSource !== "pending" || mode === "sample" ? (
            <ListeningChecks voiced={voiced} stopped={phase !== "listening"} />
          ) : null}
          {live && phase === "listening" ? (
            <p className="voice-disclosure">
              Nothing is sent until you choose to send it.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
