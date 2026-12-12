import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Module from "node:module";
import { fileURLToPath } from "node:url";

const filename = fileURLToPath(new URL("./scheduler.js", import.meta.url));

function loadScheduler() {
  const fakeCron = {
    parseExpression() {
      return { next: () => ({ toDate: () => new Date(Date.now() + 86400000) }) };
    },
  };
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod.require = (id) => {
    if (id === "cron-parser") return fakeCron;
    return Module._load(id, mod, false);
  };
  mod._compile(fs.readFileSync(filename, "utf8"), filename);
  return mod.exports;
}

const Scheduler = loadScheduler();

describe("Scheduler lastRun", () => {
  let scheduler;

  beforeEach(() => {
    scheduler = new Scheduler();
  });

  afterEach(() => {
    scheduler.destroy();
  });

  it("does not stamp lastRun when a listener throws", () => {
    scheduler.schedule("wf1", "0 9 * * 1");
    scheduler.on("scheduled", () => {
      throw new Error("boom");
    });
    assert.throws(() => scheduler.trigger("wf1"), /boom/);
    const sched = scheduler.listSchedules("wf1")[0];
    assert.equal(sched.lastRun, null);
    assert.equal(sched.runCount, 0);
    assert.equal(sched.inFlight, false);
  });

  it("stamps lastRun after a successful trigger", () => {
    scheduler.schedule("wf1", "0 9 * * 1");
    scheduler.trigger("wf1");
    const sched = scheduler.listSchedules("wf1")[0];
    assert.ok(sched.lastRun instanceof Date);
    assert.equal(sched.runCount, 1);
  });
});
