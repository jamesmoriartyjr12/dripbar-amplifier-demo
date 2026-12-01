import { beforeEach, describe, expect, it, vi } from "vitest";
import { getJob, readAmplifierConfig, submitVoiceAnalysis, AmplifierError } from "@/lib/amplifier/adapter";
import { interpretJob, promotesQuestion } from "@/lib/amplifier/interpret";
import { handleAnalyze, handleJob, handleStatus } from "@/lib/amplifier/routes";
import { checkAccess, readLimitedBody, resetBudgets } from "@/lib/amplifier/access";
import { analyzeLive } from "@/lib/amplifier/client";
import { ACCESS_KEY, doneJob, ENV, JOB_ID, json, KEY_HEADERS, queuedJob, upstream } from "./fixtures";

const config = { accountId: "acct-test", apiKey: "key-test", baseUrl: "https://amp.test" };

function audioForm(bytes = 1000) {
  const form = new FormData();
  form.append("audio", new Blob([new Uint8Array(bytes)], { type: "audio/wav" }), "intake.wav");
  return form;
}

describe("interpretJob", () => {
  it("routes a usable consider-level fatigue signal to the low-energy question", () => {
    const analysis = interpretJob(doneJob("consider"));
    expect(analysis).toEqual({ kind: "signal", sign: "fatigue", level: "consider", also: [], issues: [] });
    expect(promotesQuestion(analysis)).toBe(true);
  });

  it("leads with the strongest of the demo's signs and lists the other flagged ones", () => {
    const analysis = interpretJob(doneJob("consider", [], { dehydration: "moderate", stress: "low" }));
    expect(analysis).toEqual({ kind: "signal", sign: "dehydration", level: "moderate", also: ["fatigue"], issues: [] });
  });

  it("breaks level ties by score and ignores signs outside the demo", () => {
    const analysis = interpretJob(doneJob("none", [], { anxiety: "none" }));
    expect(analysis).toMatchObject({ kind: "signal", sign: "fatigue", level: "none", also: [] });
  });

  it("still reads a single-sign job", () => {
    const analysis = interpretJob({
      job_id: JOB_ID,
      status: "done",
      result: { signal: { name: "stress", label: "Stress", level: "elevated" } },
    });
    expect(analysis).toEqual({ kind: "signal", sign: "stress", level: "elevated", also: [], issues: [] });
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
      status: "HTTP 401 UNAUTHORIZED",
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
});

describe("route handlers", () => {
  beforeEach(() => resetBudgets());

  const post = (body: FormData = audioForm(), headers: Record<string, string> = KEY_HEADERS) =>
    new Request("http://localhost/api", { method: "POST", headers, body });
  const poll = (token?: string, headers: Record<string, string> = KEY_HEADERS) =>
    new Request("http://localhost/api", { headers: token === undefined ? headers : { ...headers, "x-job-token": token } });
  const fetchFor = (handler: (url: string) => Response, account?: { credits?: number; jobsToday?: number }) => ({
    fetchImpl: upstream(handler, account) as typeof fetch,
  });

  it("refuses live calls without the access key, before reading the body or calling upstream", async () => {
    const fetchImpl = vi.fn();
    for (const headers of [{}, { "x-demo-key": "wrong" }] as Record<string, string>[]) {
      const response = await handleAnalyze(post(audioForm(), headers), ENV, { fetchImpl: fetchImpl as typeof fetch });
      expect(response.status).toBe(403);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps live off when the access key is missing or too short to resist guessing", () => {
    const keyed = new Request("http://x", { headers: { "x-demo-key": "short" } });
    expect(checkAccess(keyed, { ...ENV, DEMO_ACCESS_KEY: undefined }).ok).toBe(false);
    expect(checkAccess(keyed, { ...ENV, DEMO_ACCESS_KEY: "short" }).ok).toBe(false);
    expect(checkAccess(new Request("http://x", { headers: KEY_HEADERS }), ENV).ok).toBe(true);
  });

  it("limits wrong keys per address, so a guesser can't lock out the presenter", () => {
    const from = (ip: string, key: string) =>
      new Request("http://x", { headers: { "x-demo-key": key, "x-forwarded-for": ip } });
    for (let i = 0; i < 10; i++) expect(checkAccess(from("203.0.113.9", `guess-${i}`), ENV)).toMatchObject({ httpStatus: 403 });
    expect(checkAccess(from("203.0.113.9", ACCESS_KEY), ENV)).toMatchObject({ ok: false, httpStatus: 429 });
    expect(checkAccess(from("198.51.100.4", ACCESS_KEY), ENV).ok).toBe(true);
  });

  it("refuses when credentials are not configured", async () => {
    const response = await handleAnalyze(post(), { DEMO_ACCESS_KEY: ACCESS_KEY });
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
    expect(body.analysis).toEqual({ kind: "signal", sign: "fatigue", level: "consider", also: [], issues: [] });
    expect(JSON.stringify(body)).not.toContain("score");

    const fetchImpl = vi.fn(async () => json(doneJob()));
    expect((await handleJob(poll(), JOB_ID, ENV, { fetchImpl: fetchImpl as typeof fetch })).status).toBe(403);
    expect((await handleJob(poll(first.jobToken), "b2e4c7f1-3d9b-4e6a-b8c2-1f5d8e3a7b9c", ENV, { fetchImpl: fetchImpl as typeof fetch })).status).toBe(403);
    expect((await handleJob(poll(first.jobToken, {}), JOB_ID, ENV, { fetchImpl: fetchImpl as typeof fetch })).status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces upstream bad credentials with the real status", async () => {
    const response = await handleAnalyze(post(), ENV, {
      fetchImpl: (async () => json({ code: "UNAUTHORIZED", message: "bad" }, 401)) as typeof fetch,
    });
    expect(response.status).toBe(401);
    expect((await response.json()).analysis.status).toBe("HTTP 401 UNAUTHORIZED");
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
    const from = (ip: string) => post(audioForm(), { ...KEY_HEADERS, "x-forwarded-for": ip });
    for (let i = 0; i < 8; i++) expect((await handleAnalyze(from("203.0.113.1"), ENV, fetchFor(submit))).status).toBe(200);
    expect((await handleAnalyze(from("203.0.113.1"), ENV, fetchFor(submit))).status).toBe(429);
    for (let i = 0; i < 16; i++) expect((await handleAnalyze(from(`198.51.100.${i}`), ENV, fetchFor(submit))).status).toBe(200);
    expect((await handleAnalyze(from("192.0.2.1"), ENV, fetchFor(submit))).status).toBe(429);
    expect(submit).toHaveBeenCalledTimes(24);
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

  it("reports live only to callers with the access key when credentials are set", async () => {
    const withKey = new Request("http://x", { headers: KEY_HEADERS });
    expect(await handleStatus(new Request("http://x"), ENV).json()).toEqual({ live: false });
    expect(await handleStatus(new Request("http://x", { headers: { "x-demo-key": "nope" } }), ENV).json()).toEqual({ live: false });
    expect(await handleStatus(withKey, { DEMO_ACCESS_KEY: ACCESS_KEY }).json()).toEqual({ live: false });
    expect(await handleStatus(withKey, ENV).json()).toEqual({ live: true });
  });
});
