// Scheduled work over HTTP, called by cron-job.org. It hangs up after 30 seconds, so
// the job runs after the reply; how it went is in the job_runs table and the log.
import { after, NextResponse } from "next/server";
import { cronAllowed } from "@/lib/cron-auth";
import { isJob, runJob } from "@/lib/live/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const LIMIT_MS = 270_000; // stop cleanly before the function is killed

async function handle(req: Request, { params }: { params: Promise<{ job: string }> }) {
  if (!cronAllowed(req.headers.get("authorization"), process.env.CRON_SECRET))
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const { job } = await params;
  if (!isJob(job)) return NextResponse.json({ error: "unknown job" }, { status: 404 });
  after(async () => {
    const result = await runJob(job, LIMIT_MS);
    console[result.ok ? "log" : "error"](`[cron] ${job} ${result.ok ? "ok" : "FAILED"} in ${result.ms} ms\n${result.summary}`);
  });
  return NextResponse.json({ started: job }, { status: 202 });
}

export const GET = handle;
export const POST = handle;
