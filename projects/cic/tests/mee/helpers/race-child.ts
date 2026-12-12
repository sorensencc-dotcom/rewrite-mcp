import { FileMeeAutonomousJobStore } from "../../../src/mee/mee-autonomous-store.js";
import { FileMeeRunStore } from "../../../src/mee/mee-run-store.js";
import { MeeRunEngine } from "../../../src/mee/mee-run-engine.js";
import { MemorySubstrate } from "../../../../../src/memory/memory-substrate.js";

const [action, dir, id, extra] = process.argv.slice(2);

async function main() {
  if (action === "claim") {
    const store = new FileMeeAutonomousJobStore(dir);
    const result = store.claimPending(id);
    process.stdout.write(JSON.stringify({ claimed: result.claimed, status: result.job?.status }) + "\n");
    return;
  }
  if (action === "step") {
    const runs = new MeeRunEngine(new FileMeeRunStore(dir));
    const run = runs.markStepComplete(id);
    process.stdout.write(JSON.stringify({ status: run?.status, currentStepIndex: run?.currentStepIndex }) + "\n");
    return;
  }
  if (action === "fail") {
    const runs = new MeeRunEngine(new FileMeeRunStore(dir));
    const run = runs.failRun(id, { message: extra || "child fail" });
    process.stdout.write(JSON.stringify({ status: run?.status, error: run?.error }) + "\n");
    return;
  }
  if (action === "complete") {
    const runs = new MeeRunEngine(new FileMeeRunStore(dir));
    const run = runs.markStepComplete(id);
    process.stdout.write(JSON.stringify({ status: run?.status, currentStepIndex: run?.currentStepIndex }) + "\n");
    return;
  }
  if (action === "mem-append") {
    const substrate = new MemorySubstrate({ store_path: dir });
    await substrate.append({
      id: extra || `evt_${process.pid}`,
      timestamp: new Date().toISOString(),
      event_type: "ARPS_DELTA",
      source_agent: "race_child",
      session_id: "session_20260607_001",
      correlation_id: `corr_race${process.pid}`,
      payload: { change_type: "phase_completion", phase_id: "23.1" },
      retention_days: 90,
      version: 1,
    });
    process.stdout.write(JSON.stringify({ ok: true, pid: process.pid }) + "\n");
    return;
  }
  process.stderr.write(`unknown action ${action}\n`);
  process.exit(2);
}

main().catch((err) => {
  process.stderr.write((err instanceof Error ? err.stack : String(err)) + "\n");
  process.exit(1);
});
