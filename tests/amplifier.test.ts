import { beforeEach, describe, expect, it, vi } from "vitest";
import { getJob, readAmplifierConfig, submitVoiceAnalysis, AmplifierError } from "@/lib/amplifier/adapter";
import { interpretJob, promotesQuestion } from "@/lib/amplifier/interpret";
import { handleAnalyze, handleJob, handleStatus } from "@/lib/amplifier/routes";
import { readLimitedBody, resetBudgets } from "@/lib/amplifier/access";
import { analyzeLive } from "@/lib/amplifier/client";
import { doneJob, ENV, JOB_ID, json, queuedJob, upstream } from "./fixtures";

const config = { accountId: "acct-test", apiKey: "key-test", baseUrl: "https://amp.test" };

function audioForm(bytes = 1000) {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(bytes)], { type: "audio/wav" }), "intake.wav");
  return form;
}

describe("interpretJob", () => {
  it("routes a usable consider-level fatigue signal to the low-energy question", () => {
    const analysis = interpretJob(doneJob("consider"));
    expect(analysis).toMatchObject({ kind: "signal", sign: "fatigue", level: "consider", also: [], issues: [] });
    expect(promotesQuestion(analysis)).toBe(true);
  });

  it("leads with the strongest of the demo's signs and lists the other flagged ones", () => {
    const analysis = interpretJob(doneJob("consider", [], { dehydration: "moderate", stress: "low" }));
    expect(analysis).toMatchObject({ kind: "signal", sign: "dehydration", level: "moderate", also: ["fatigue"], issues: [] });
  });

  it("breaks level ties by score and ignores signs outside the demo", () => {
    const analysis = interpretJob(doneJob("none", [], { anxiety: "none" }));
    expect(analysis).toMatchObject({ kind: "signal", sign: "fatigue", level: "none", also: [] });
  });

  it("passes on wellness biomarkers and sign levels, but not narratives, vocal features or sign scores", () => {
    const analysis = interpretJob({
      job_id: JOB_ID,
      status: "done",
      audio_duration_seconds: 21.9,
      model_name: "pulse",
      model_version: "2.1.0",
      result: {
        signals: [
          { name: "fatigue", label: "Fatigue", level: "moderate", score: 0.45 },
          { name: "stress", label: "Stress", level: "low", score: 0.1 },
          { name: "elevated-blood-pressure", label: "BP", level: "low", score: 0.47 },
        ],
        audio_quality: { issues: [], voice_percentage: 70.4, audio_clarity: 80.3 },
        extended_metrics: [
          { metric_id: "energy-level", label: "Energy Level", score_mean: 0.7159, low_anchor: "exuberant", high_anchor: "spiritless" },
          { metric_id: "vad-valence", label: "Emotional Valence", score_mean: 0.3438, low_anchor: "negative", high_anchor: "positive" },
          { metric_id: "vad-arousal", label: "Arousal", score_mean: 0.2242, low_anchor: "calm", high_anchor: "activated" },
        ],
        summary: { description: { summary: "A narrative that names conditions.", vocal_features: [{ feature: "pitch_mean" }] } },
      } as never,
    });
    expect(analysis).toMatchObject({
      kind: "signal",
      sign: "fatigue",
      measures: {
        seconds: 21.9,
        voicePercent: 70.4,
        model: "pulse 2.1.0",
        biomarkers: [
          { id: "energy-level", label: "Energy", value: 26, poor: "spiritless", good: "exuberant" },
          { id: "vad-valence", label: "Mood", value: 36, poor: "negative", good: "positive" },
        ],
        signs: [
          { sign: "fatigue", level: "moderate" },
          { sign: "stress", level: "low" },
        ],
      },
    });
    const text = JSON.stringify(analysis);
    for (const hidden of ["score", "narrative", "blood", "pitch", "Arousal"]) expect(text).not.toContain(hidden);
  });

  it("stretches each biomarker over its observed band so different voices read differently", () => {
    const energy = (scoreMean: number) => {
      const analysis = interpretJob({
        job_id: JOB_ID,
        status: "done",
        result: {
          signals: [{ name: "fatigue", label: "Fatigue", level: "moderate" }],
          extended_metrics: [{ metric_id: "energy-level", label: "Energy Level", score_mean: scoreMean }],
        },
      });
      return analysis.kind === "signal" ? analysis.measures?.biomarkers[0].value : null;
    };
    expect(energy(0.45)).toBe(93);
    expect(energy(0.62)).toBe(50);
    expect(energy(0.79)).toBe(7);
    expect(energy(0.99)).toBe(4);
    expect(energy(0.1)).toBe(96);
  });

  it("turns the dehydration signal into a hydration reading where higher is better", () => {
    const hydration = (score?: number) => {
      const analysis = interpretJob({
        job_id: JOB_ID,
        status: "done",
        result: { signals: [{ name: "dehydration", label: "Dehydration", level: "none", ...(score === undefined ? {} : { score }) }] },
      });
      return analysis.kind === "signal" ? analysis.measures?.hydration : undefined;
    };
    expect(hydration(0.01)).toBe(96);
    expect(hydration(0.19)).toBe(24);
    expect(hydration(0.6)).toBe(0);
    expect(hydration()).toBeNull();
  });

  it("still reads a single-sign job", () => {
    const analysis = interpretJob({
      job_id: JOB_ID,
      status: "done",
      result: { signal: { name: "stress", label: "Stress", level: "elevated" } },
    });
    expect(analysis).toMatchObject({ kind: "signal", sign: "stress", level: "elevated", also: [], issues: [] });
  });

  it("keeps the standard order for none and low", () => {
    expect(promotesQuestion(interpretJob(doneJob("none")))).toBe(false);
    expect(promotesQuestion(interpretJob(doneJob("low")))).toBe(false);
  });

  it("treats audio quality issues and inconclusive as unsuitable", () => {
    expect(interpretJob(doneJob("consider", ["high_background_noise"])).kind).toBe("unsuitable");
    const quiet = { stress: "inconclusive", dehydration: "inconclusive", "mood-disruption": "inconclusive", anxiety: "inconclusive" };
    expect(interpretJob(doneJob("inconclusive", [], quiet)).kind).toBe("unsuitable");
  });

  it("reports failed and timed-out jobs with their actual status", () => {
    expect(interpretJob({ job_id: JOB_ID, status: "failed", result: null })).toMatchObject({ kind: "failed", status: "job failed" });
    expect(interpretJob({ job_id: JOB_ID, status: "timed-out", result: null })).toMatchObject({ status: "job timed-out" });
    expect(interpretJob(queuedJob())).toEqual({ kind: "pending", status: "queued" });
  });
});

describe("adapter", () => {
  it("reads config only when both server variables are set", () => {
    expect(readAmplifierConfig({})).toBeNull();
    expect(readAmplifierConfig({ AMPLIFIER_ACCOUNT_ID: "a" })).toBeNull();
    expect(readAmplifierConfig(ENV)?.baseUrl).toBe("https://api.amplifierhealth.com");
  });

  it("submits WAV audio to the pulse model with auth headers", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://amp.test/v2/models/pulse/analyze");
      expect(init?.method).toBe("POST");
      const headers = init?.headers as Record<string, string>;
      expect(headers["X-Account-ID"]).toBe("acct-test");
      expect(headers["X-API-Key"]).toBe("key-test");
      const audio = (init?.body as FormData).get("audio") as File;
      expect(audio.type).toBe("audio/wav");
      expect(audio.name).toBe("intake.wav");
      return json(queuedJob());
    });
    const job = await submitVoiceAnalysis({ ...config, fetchImpl: fetchImpl as typeof fetch }, new Blob(["x"]));
    expect(job.status).toBe("queued");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("polls GET /v2/jobs/{job_id}", async () => {
    const fetchImpl = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe(`https://amp.test/v2/jobs/${JOB_ID}`);
      return json(doneJob());
    });
    const job = await getJob({ ...config, fetchImpl: fetchImpl as typeof fetch }, JOB_ID);
    expect(job.result?.signals?.[0].level).toBe("consider");
  });

  it("maps bad credentials to an error carrying the HTTP status and code", async () => {
    const fetchImpl = async () => json({ code: "UNAUTHORIZED", message: "Invalid key", status: 401 }, 401);
    await expect(getJob({ ...config, fetchImpl }, JOB_ID)).rejects.toMatchObject({
      status: expect.stringMatching(/^HTTP 401 UNAUTHORIZED \(account id /),
      httpStatus: 401,
    });
  });

  it("maps a hung request to a timeout", async () => {
    const fetchImpl = (_: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
      });
    const error = await getJob({ ...config, fetchImpl: fetchImpl as typeof fetch, timeoutMs: 20 }, JOB_ID).catch((e) => e);
    expect(error).toBeInstanceOf(AmplifierError);
    expect(error.status).toBe("request timeout");
  });

  it("strips line breaks and invisible characters pasted into the credentials", () => {
    const config = readAmplifierConfig({ AMPLIFIER_ACCOUNT_ID: " acct_A\u200b\n", AMPLIFIER_API_KEY: "mak_1 2\r\n" });
    expect(config).toMatchObject({ accountId: "acct_A", apiKey: "mak_12" });
    expect(readAmplifierConfig({ AMPLIFIER_ACCOUNT_ID: "\u200b", AMPLIFIER_API_KEY: "k" })).toBeNull();
    expect(
      readAmplifierConfig({ AMPLIFIER_ACCOUNT_ID: "AMPLIFIER_ACCOUNT_ID=acct_A", AMPLIFIER_API_KEY: '"mak_12"' }),
    ).toMatchObject({ accountId: "acct_A", apiKey: "mak_12" });
  });

  it("prefers AMPLIFIER_SECRET_KEY over AMPLIFIER_API_KEY", () => {
    expect(readAmplifierConfig({ ...ENV, AMPLIFIER_SECRET_KEY: "mak_new" })?.apiKey).toBe("mak_new");
    expect(readAmplifierConfig({ ...ENV, AMPLIFIER_SECRET_KEY: " " })?.apiKey).toBe("key-test");
  });

  it("describes rejected credentials by shape only", async () => {
    const fetchImpl = async () => json({ code: "UNAUTHORIZED", message: "Invalid account ID or API key" }, 401);
    const secretConfig = { ...config, accountId: "acct_secret", apiKey: "mak_topsecret", fetchImpl: fetchImpl as typeof fetch };
    const error = await getJob(secretConfig, JOB_ID).catch((e) => e);
    expect(error.status).toBe("HTTP 401 UNAUTHORIZED (account id looks wrong; key looks incomplete)");
    expect(error.status).not.toContain("secret");
  });

  it("names the network failure without echoing its message", async () => {
    const fetchImpl = async () => {
      throw new TypeError("fetch failed: mak_secret", { cause: { code: "ENOTFOUND" } });
    };
    const error = await getJob({ ...config, fetchImpl: fetchImpl as typeof fetch }, JOB_ID).catch((e) => e);
    expect(error.status).toBe("network error (ENOTFOUND)");
    expect(JSON.stringify([error.status, error.message])).not.toContain("mak_secret");
  });
});

describe("route handlers", () => {
  beforeEach(() => resetBudgets());

  const post = (body: FormData = audioForm(), headers: Record<string, string> = {}) =>
    new Request("http://localhost/api", { method: "POST", headers, body });
  const poll = (token?: string, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api", { headers: token === undefined ? headers : { ...headers, "x-job-token": token } });
  const fetchFor = (handler: (url: string) => Response, account?: { credits?: number; jobsToday?: number }) => ({
    fetchImpl: upstream(handler, account) as typeof fetch,
  });

  it("refuses when credentials are not configured", async () => {
    const response = await handleAnalyze(post(), {});
    expect(response.status).toBe(503);
    expect((await response.json()).analysis.status).toBe("not configured");
  });

  it("rejects oversized audio before calling upstream", async () => {
    const fetchImpl = vi.fn();
    const response = await handleAnalyze(post(audioForm(4 * 1024 * 1024)), ENV, { fetchImpl: fetchImpl as typeof fetch });
    expect(response.status).toBe(413);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stops reading a body as soon as it passes the limit, even without a Content-Length", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const request = new Request("http://x", { method: "POST", body: stream, duplex: "half" } as RequestInit);
    expect(await readLimitedBody(request, 3 * 1024 * 1024)).toBeNull();
    expect(pulled).toBeLessThanOrEqual(5);
    const declared = new Request("http://x", { method: "POST", headers: { "content-length": "99999999" }, body: "x" });
    expect(await readLimitedBody(declared, 1024)).toBeNull();
  });

  it("returns only the interpreted analysis, never raw scores, and polls only its own jobs", async () => {
    const submitted = await handleAnalyze(post(), ENV, fetchFor(() => json(queuedJob())));
    const first = await submitted.json();
    expect(first).toMatchObject({ jobId: JOB_ID, analysis: { kind: "pending", status: "queued" } });
    expect(typeof first.jobToken).toBe("string");

    const polled = await handleJob(poll(first.jobToken), JOB_ID, ENV, fetchFor(() => json(doneJob())));
    const body = await polled.json();
    expect(body.analysis).toMatchObject({ kind: "signal", sign: "fatigue", level: "consider", also: [], issues: [] });
    expect(JSON.stringify(body)).not.toContain("score");

    const fetchImpl = vi.fn(async () => json(doneJob()));
    expect((await handleJob(poll(), JOB_ID, ENV, { fetchImpl: fetchImpl as typeof fetch })).status).toBe(403);
    expect((await handleJob(poll(first.jobToken), "b2e4c7f1-3d9b-4e6a-b8c2-1f5d8e3a7b9c", ENV, { fetchImpl: fetchImpl as typeof fetch })).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces upstream bad credentials with the real status", async () => {
    const response = await handleAnalyze(post(), ENV, {
      fetchImpl: (async () => json({ code: "UNAUTHORIZED", message: "bad" }, 401)) as typeof fetch,
    });
    expect(response.status).toBe(401);
    expect((await response.json()).analysis.status).toMatch(/^HTTP 401 UNAUTHORIZED \(/);
  });

  it("enforces the account-wide daily cap and credit floor from Amplifier's own records", async () => {
    const submit = vi.fn(() => json(queuedJob()));
    const daily = await handleAnalyze(post(), ENV, fetchFor(submit, { jobsToday: 60 }));
    expect(daily.status).toBe(429);
    expect((await daily.json()).analysis.status).toBe("daily limit reached");
    const floor = await handleAnalyze(post(), ENV, fetchFor(submit, { credits: 299 }));
    expect((await floor.json()).analysis.status).toBe("credit floor reached");
    expect(submit).not.toHaveBeenCalled();
    expect((await handleAnalyze(post(), ENV, fetchFor(submit, { jobsToday: 59, credits: 300 }))).status).toBe(200);
  });

  it("fails closed when the account checks can't be read", async () => {
    const submit = vi.fn(() => json(queuedJob()));
    const fetchImpl = async (input: string | URL | Request) =>
      String(input).endsWith("/credits")
        ? json({ code: "DOWN", message: "down" }, 503)
        : String(input).includes("/v2/jobs?")
          ? json({ jobs: [], page: 0, total_pages: 1 })
          : submit();
    const response = await handleAnalyze(post(), ENV, { fetchImpl: fetchImpl as typeof fetch });
    expect(response.status).toBe(502);
    expect(submit).not.toHaveBeenCalled();
  });

  it("caps uploads per address and per server in a short window", async () => {
    const submit = vi.fn(() => json(queuedJob()));
    const from = (ip: string) => post(audioForm(), { "x-forwarded-for": ip });
    for (let i = 0; i < 15; i++) expect((await handleAnalyze(from("203.0.113.1"), ENV, fetchFor(submit))).status).toBe(200);
    expect((await handleAnalyze(from("203.0.113.1"), ENV, fetchFor(submit))).status).toBe(429);
    for (let i = 0; i < 15; i++) expect((await handleAnalyze(from(`198.51.100.${i}`), ENV, fetchFor(submit))).status).toBe(200);
    expect((await handleAnalyze(from("192.0.2.1"), ENV, fetchFor(submit))).status).toBe(429);
    expect(submit).toHaveBeenCalledTimes(30);
  });

  it("validates job ids", async () => {
    const response = await handleJob(poll("x"), "../../etc", ENV);
    expect(response.status).toBe(400);
  });
});

describe("browser client polling", () => {
  function clock() {
    let t = 0;
    return { now: () => t, sleep: async (ms: number) => void (t += ms) };
  }

  it("polls until done and returns a live signal", async () => {
    const responses = [
      json({ jobId: JOB_ID, analysis: { kind: "pending", status: "queued" } }),
      json({ jobId: JOB_ID, analysis: { kind: "pending", status: "running" } }),
      json({ jobId: JOB_ID, analysis: { kind: "signal", sign: "dehydration", level: "moderate", also: ["fatigue"], issues: [] } }),
    ];
    const fetchImpl = vi.fn(async () => responses.shift()!);
    const record = await analyzeLive(new Blob(["x"]), { fetchImpl: fetchImpl as typeof fetch, ...clock() });
    expect(record).toEqual({ source: "live", kind: "signal", sign: "dehydration", level: "moderate", also: ["fatigue"], issues: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("stops after the bounded wait", async () => {
    const fetchImpl = vi.fn(async () => json({ jobId: JOB_ID, analysis: { kind: "pending", status: "running" } }));
    const record = await analyzeLive(new Blob(["x"]), { fetchImpl: fetchImpl as typeof fetch, ...clock() });
    expect(record).toMatchObject({ kind: "failed", status: "timeout after 45 s" });
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(16);
  });

  it("passes through a failed submit status", async () => {
    const fetchImpl = async () =>
      json({ analysis: { kind: "failed", status: "HTTP 401 UNAUTHORIZED", message: "bad" } }, 401);
    const record = await analyzeLive(new Blob(["x"]), { fetchImpl: fetchImpl as typeof fetch, ...clock() });
    expect(record).toMatchObject({ kind: "failed", status: "HTTP 401 UNAUTHORIZED" });
  });
});

describe("status", () => {
  beforeEach(() => resetBudgets());

  it("reports live only when both credentials are set", async () => {
    expect(await handleStatus({}).json()).toEqual({ live: false });
    expect(await handleStatus({ AMPLIFIER_API_KEY: "key-test" }).json()).toEqual({ live: false });
    expect(await handleStatus(ENV).json()).toEqual({ live: true });
  });
});
