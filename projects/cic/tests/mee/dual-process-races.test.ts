import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { FileMeeAutonomousJobStore } from "../../src/mee/mee-autonomous-store.js";
import { FileMeeRunStore } from "../../src/mee/mee-run-store.js";
import { MeeRunEngine } from "../../src/mee/mee-run-engine.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const tempRoot = path.join(here, "temp-dual-process");
let childBundle = "";

async function bundleChild(): Promise<string> {
  const outfile = path.join(os.tmpdir(), "rewrite-mcp-race-child.mjs");
  await esbuild.build({
    entryPoints: [path.join(here, "helpers/race-child.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile,
    logLevel: "silent",
  });
  return outfile;
}

function runChild(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [childBundle, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ stdout, stderr, code: code ?? 1 }));
  });
}

function parseJsonLine(stdout: string): Record<string, unknown> {
  const line = stdout.trim().split("\n").filter(Boolean).at(-1);
  if (!line) throw new Error(`empty child stdout`);
  return JSON.parse(line) as Record<string, unknown>;
}

describe("dual-process races", () => {
  beforeAll(async () => {
    childBundle = await bundleChild();
  });

  beforeEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    fs.mkdirSync(tempRoot, { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it("lets only one process claim a pending job", async () => {
    const dir = path.join(tempRoot, "claim");
    fs.mkdirSync(dir, { recursive: true });
    const jobs = new FileMeeAutonomousJobStore(dir);
    const now = new Date().toISOString();
    jobs.save({
      id: "job-1",
      createdAt: now,
      updatedAt: now,
      status: "pending",
      request: "race",
      proposalIds: [],
    });

    const [a, b] = await Promise.all([
      runChild(["claim", dir, "job-1"]),
      runChild(["claim", dir, "job-1"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const results = [parseJsonLine(a.stdout), parseJsonLine(b.stdout)];
    const claimed = results.filter((r) => r.claimed === true);
    expect(claimed).toHaveLength(1);
    expect(jobs.get("job-1")?.status).toBe("running");
  });

  it("increments step index once per process", async () => {
    const dir = path.join(tempRoot, "step");
    fs.mkdirSync(dir, { recursive: true });
    const engine = new MeeRunEngine(new FileMeeRunStore(dir));
    const run = engine.createRun({ proposalIds: ["p1", "p2", "p3"] });
    engine.startRun(run.id);

    const [a, b] = await Promise.all([
      runChild(["step", dir, run.id]),
      runChild(["step", dir, run.id]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const fresh = engine.getRun(run.id);
    expect(fresh?.currentStepIndex).toBe(2);
    expect(fresh?.status).toBe("running");
  });

  it("keeps a single terminal status when complete and fail race", async () => {
    const dir = path.join(tempRoot, "terminal");
    fs.mkdirSync(dir, { recursive: true });
    const engine = new MeeRunEngine(new FileMeeRunStore(dir));
    const run = engine.createRun({ proposalIds: ["p1"] });
    engine.startRun(run.id);

    const [a, b] = await Promise.all([
      runChild(["complete", dir, run.id]),
      runChild(["fail", dir, run.id, "late"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const fresh = engine.getRun(run.id)!;
    expect(["completed", "failed"]).toContain(fresh.status);
    if (fresh.status === "completed") {
      expect(fresh.error).toBeUndefined();
      expect(fresh.currentStepIndex).toBe(1);
    } else {
      expect(fresh.error?.message).toBe("late");
      expect(fresh.currentStepIndex).toBe(0);
    }
  });

  it("persists both memory appends under the exclusive lock", async () => {
    const storePath = path.join(tempRoot, "memory_store.jsonl");
    const [a, b] = await Promise.all([
      runChild(["mem-append", storePath, "a", "evt_race_a"]),
      runChild(["mem-append", storePath, "b", "evt_race_b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const lines = fs.readFileSync(storePath, "utf8").split("\n").filter((line) => line.trim());
    expect(lines).toHaveLength(2);
  });
});
