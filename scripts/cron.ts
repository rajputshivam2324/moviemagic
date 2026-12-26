// npm run cron -- shows|offers|nightly|seats|india
import "./cjs-require";
import { isJob, JOBS, runJob } from "../lib/live/jobs";

const job = process.argv[2] ?? "";
if (!isJob(job)) {
  console.error(`usage: npm run cron -- ${JOBS.join("|")}`);
  process.exit(2);
}
const result = await runJob(job);
console.log(result.summary);
console.log(`${result.job}: ${result.ok ? "ok" : "FAILED"} in ${Math.round(result.ms / 1000)}s`);
process.exit(result.ok ? 0 : 1);
