import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCICPhaseStatus } from "./helm-server.js";

describe("readCICPhaseStatus", () => {
  const prevCwd = process.cwd();
  let tmp;

  afterEach(() => {
    process.chdir(prevCwd);
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("returns empty status when the phase file is missing", () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "helm-phase-"));
    process.chdir(tmp);
    const status = readCICPhaseStatus();
    assert.equal(status.currentPhase, null);
    assert.equal(status.subphase, null);
    assert.deepEqual(status.completed, []);
    assert.deepEqual(status.inProgress, []);
    assert.equal(status.lastUpdated, null);
  });

  it("returns empty status when the phase file is corrupt", () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "helm-phase-"));
    const statusPath = path.join(tmp, "benchmarks", "cic", "phase-status.json");
    fs.mkdirSync(path.dirname(statusPath), { recursive: true });
    fs.writeFileSync(statusPath, "{not-json", "utf8");
    process.chdir(tmp);
    const status = readCICPhaseStatus();
    assert.equal(status.currentPhase, null);
    assert.equal(status.lastUpdated, null);
  });
});
