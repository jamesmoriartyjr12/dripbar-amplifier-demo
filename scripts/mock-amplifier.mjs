// Local stand-in for the Amplifier API so the live path can be exercised without credentials.
// Usage: node scripts/mock-amplifier.mjs [port]
// Behavior is chosen by the API key the app sends:
//   any key        -> job runs once, then finishes like the pulse model: dehydration "moderate", fatigue "consider"
//   "mock-bad-key" -> 401 UNAUTHORIZED
//   "mock-noisy"   -> finishes with audio_quality issue high_background_noise
//   "mock-failed"  -> job ends with status "failed"
//   "mock-slow"    -> job never leaves "running" (exercises the app's bounded wait)
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

const port = Number(process.argv[2] ?? 4010);
const jobs = new Map();

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

function wavDuration(buffer) {
  const start = buffer.indexOf("RIFF");
  if (start < 0) return null;
  const view = buffer.subarray(start);
  const sampleRate = view.readUInt32LE(24);
  const channels = view.readUInt16LE(22);
  const dataBytes = view.readUInt32LE(40);
  return { sampleRate, channels, seconds: dataBytes / (sampleRate * channels * 2) };
}

createServer(async (req, res) => {
  const key = req.headers["x-api-key"];
  if (!req.headers["x-account-id"] || !key || key === "mock-bad-key") {
    return send(res, 401, { code: "UNAUTHORIZED", message: "Invalid credentials.", status: 401 });
  }

  if (req.method === "GET" && req.url === "/v2/account/credits") return send(res, 200, { credits: 4000 });
  if (req.method === "GET" && req.url?.startsWith("/v2/jobs?")) {
    return send(res, 200, { jobs: [], page: 0, total_pages: 1 });
  }

  const analyze = req.url?.match(/^\/v2\/models\/([a-z-]+)\/analyze$/);
  if (req.method === "POST" && analyze) {
    const body = await readBody(req);
    const wav = wavDuration(body);
    const model = analyze[1];
    const id = randomUUID();
    jobs.set(id, { key, polls: 0 });
    console.log(`analyze model=${model} bytes=${body.length} wav=${JSON.stringify(wav)}`);
    if (wav && wav.seconds < 15) {
      return send(res, 400, { code: "AUDIO_TOO_SHORT", message: "Submit at least 15 seconds.", status: 400 });
    }
    return send(res, 200, { job_id: id, status: "queued", result: null, job_type: "model", model_name: model });
  }

  const poll = req.url?.match(/^\/v2\/jobs\/([A-Za-z0-9-]+)$/);
  if (req.method === "GET" && poll) {
    const job = jobs.get(poll[1]);
    if (!job) return send(res, 404, { code: "NOT_FOUND", message: "Unknown job.", status: 404 });
    job.polls += 1;
    console.log(`poll ${poll[1]} #${job.polls}`);
    if (job.key === "mock-slow" || job.polls < 2) {
      return send(res, 200, { job_id: poll[1], status: "running", result: null });
    }
    if (job.key === "mock-failed") return send(res, 200, { job_id: poll[1], status: "failed", result: null });
    const issues = job.key === "mock-noisy" ? ["high_background_noise"] : [];
    return send(res, 200, {
      job_id: poll[1],
      status: "done",
      audio_duration_seconds: 21.9,
      model_name: "pulse",
      model_version: "2.1.0",
      result: {
        signals: [
          { name: "dehydration", label: "Dehydration", score: 0.61, level: "moderate", flagged: true },
          { name: "fatigue", label: "Fatigue", score: 0.42, level: "consider", flagged: true },
          { name: "stress", label: "Stress", score: 0.05, level: "none", flagged: false },
          { name: "anxiety", label: "Anxiety", score: 0.04, level: "none", flagged: false },
          { name: "mood-disruption", label: "Mood Disruption", score: 0.02, level: "none", flagged: false },
        ],
        audio_quality: { issues, voice_percentage: 70.4, audio_clarity: 80.3 },
        summary: {
          description: {
            vocal_features: [
              { feature: "pitch_mean", label: "Average Pitch", value: 163.04, unit: "Hz", value_interpretation: "within range" },
              { feature: "speech_rate", label: "Speech Rate", value: 4.4, unit: "syllables/s", value_interpretation: "within range" },
              { feature: "pause_duration_mean", label: "Average Pause Duration", value: 0.79, unit: "s", value_interpretation: "slightly elevated" },
              { feature: "voice_clarity_hnr", label: "Voice Clarity (HNR)", value: 8.92, unit: "dB", value_interpretation: "within range" },
            ],
          },
        },
      },
    });
  }

  send(res, 404, { code: "NOT_FOUND", message: "Not found.", status: 404 });
}).listen(port, () => console.log(`mock Amplifier listening on http://localhost:${port}`));
