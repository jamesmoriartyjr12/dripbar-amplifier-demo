import type { AmplifierJob } from "@/lib/amplifier/interpret";

export const JOB_ID = "a2e4c7f1-3d9b-4e6a-b8c2-1f5d8e3a7b9c";

export function queuedJob(): AmplifierJob {
  return { job_id: JOB_ID, status: "queued", result: null };
}

/** A finished `pulse` model job: fatigue at `level`, everything else quiet unless overridden. */
export function doneJob(level = "consider", issues: string[] = [], others: Record<string, string> = {}): AmplifierJob {
  const signal = (name: string, label: string, lvl: string, score: number) => ({
    name,
    label,
    level: lvl as never,
    flagged: ["consider", "moderate", "elevated"].includes(lvl),
    score,
  });
  return {
    job_id: JOB_ID,
    status: "done",
    result: {
      signals: [
        signal("fatigue", "Fatigue", level, 0.54),
        signal("stress", "Stress", others.stress ?? "none", 0.4),
        signal("dehydration", "Dehydration", others.dehydration ?? "none", 0.3),
        signal("mood-disruption", "Mood Disruption", others["mood-disruption"] ?? "none", 0.2),
        signal("anxiety", "Anxiety", others.anxiety ?? "none", 0.1),
        signal("elevated-blood-pressure", "Elevated Blood Pressure", "elevated", 0.9),
      ],
      audio_quality: { issues },
    },
  };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export const ACCESS_KEY = "test-access-key-0123456789abcdef";
export const ENV = { AMPLIFIER_ACCOUNT_ID: "acct-test", AMPLIFIER_API_KEY: "key-test", DEMO_ACCESS_KEY: ACCESS_KEY };
export const KEY_HEADERS = { "x-demo-key": ACCESS_KEY };

/**
 * A stand-in Amplifier: answers credits and the job list (for the account-wide caps) and the given
 * handler for uploads and polls. `jobsToday` jobs are listed as created in the last hour.
 */
export function upstream(handler: (url: string) => Response, { credits = 4000, jobsToday = 0 } = {}) {
  const now = Date.now();
  return async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/v2/account/credits")) return json({ credits });
    if (url.includes("/v2/jobs?page=")) {
      const jobs = Array.from({ length: jobsToday }, (_, i) => ({
        job_id: `job-${i}`,
        status: "done",
        created_at: new Date(now - 60_000 * (i + 1)).toISOString(),
      }));
      jobs.push({ job_id: "old", status: "done", created_at: new Date(now - 3 * 86_400_000).toISOString() });
      return json({ jobs, page: 0, total_pages: 1 });
    }
    return handler(url);
  };
}
