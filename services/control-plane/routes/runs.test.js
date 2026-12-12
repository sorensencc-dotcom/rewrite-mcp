import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = path.join(os.tmpdir(), `control-plane-runs-${process.pid}.json`);
process.env.CONTROL_PLANE_RUNS_PATH = tmp;
const { runStore } = await import("./runs.js");

describe("control-plane runStore", () => {
  beforeEach(() => {
    runStore._runs.clear();
    fs.rmSync(tmp, { force: true });
    fs.rmSync(`${tmp}.lock`, { force: true });
  });

  it("refuses completed to failed", () => {
    runStore.create({ id: "r1", pipelineId: "p1", inputs: {} });
    runStore.complete("r1", { status: "completed", outputs: { ok: true } });
    runStore.complete("r1", { status: "failed", error: "late" });
    const run = runStore.get("r1");
    assert.equal(run.status, "completed");
    assert.equal(run.error, undefined);
  });

  it("reloads a run from disk after RAM is cleared", () => {
    runStore.create({ id: "r2", pipelineId: "p1", inputs: { x: 1 } });
    runStore._runs.clear();
    const run = runStore.get("r2");
    assert.equal(run.status, "running");
    assert.equal(run.pipelineId, "p1");
  });
});
