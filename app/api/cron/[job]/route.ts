// Scheduled work over HTTP, for hosts without a crontab.
import { NextResponse } from "next/server";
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
  const result = await runJob(job, LIMIT_MS);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}

export const GET = handle;
export const POST = handle;
