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
import { MeeAgentOrchestrator } from "../../src/mee/mee-agent-orchestrator.js";
import { MeeProposalStore } from "../../src/mee/mee-proposal-store.js";
import { FileExecutionStore } from "../../src/ruflo-orchestration/FileExecutionStore.js";
import { AmbMemoryStore } from "../../evolution/src/amb/ambMemoryStore.js";
import { CkgStore } from "../../src/ckg/ckg-store.js";
import { SkillGraphStore } from "../../src/skills/skill-graph-store.js";
import { EntityResolver } from "../../src/linking/entity-resolver.js";
import { GraphBuilder } from "../../src/linking/graph-builder.js";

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

function runChild(
  args: string[],
  env?: Record<string, string>
): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [childBundle, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      env: env ? { ...process.env, ...env } : process.env,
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

  it("lets only one process claim a pending agent task", async () => {
    const dir = path.join(tempRoot, "task");
    fs.mkdirSync(dir, { recursive: true });
    const orchestrator = new MeeAgentOrchestrator(dir);
    orchestrator.appendTasks([
      {
        id: "task-1",
        agentId: "planner-1",
        jobId: "job-1",
        createdAt: new Date().toISOString(),
        type: "plan_refinement",
        payload: {},
        status: "pending",
      },
    ]);

    const [a, b] = await Promise.all([
      runChild(["claim-task", dir, "task-1"]),
      runChild(["claim-task", dir, "task-1"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const claimed = [parseJsonLine(a.stdout), parseJsonLine(b.stdout)].filter((r) => r.claimed === true);
    expect(claimed).toHaveLength(1);
    expect(orchestrator.loadTasks()[0]?.status).toBe("running");
  });

  it("lets only one process apply a proposal", async () => {
    const dir = path.join(tempRoot, "proposal");
    fs.mkdirSync(dir, { recursive: true });
    const store = new MeeProposalStore(dir);
    store.add({
      id: "p-1",
      title: "race",
      status: "pending",
      filesCreated: [],
      planSummary: "s",
      timestamp: Date.now(),
    });

    const [a, b] = await Promise.all([
      runChild(["claim-proposal", dir, "p-1"]),
      runChild(["claim-proposal", dir, "p-1"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const claimed = [parseJsonLine(a.stdout), parseJsonLine(b.stdout)].filter((r) => r.claimed === true);
    expect(claimed).toHaveLength(1);
    expect(store.get("p-1")?.status).toBe("applied");
  });

  it("keeps both spans when two processes append", async () => {
    const dir = path.join(tempRoot, "spans");
    fs.mkdirSync(dir, { recursive: true });
    const store = new FileExecutionStore({ basePath: dir });
    await store.save({
      id: "ex-1",
      template_id: "t1",
      status: "running",
      input: {},
      stage_status: {},
      spans: [],
      created_at: new Date().toISOString(),
      trace_id: "tr1",
    });

    const [a, b] = await Promise.all([
      runChild(["add-span", dir, "ex-1", "span-a"]),
      runChild(["add-span", dir, "ex-1", "span-b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const fresh = await store.get("ex-1");
    expect(fresh?.spans).toHaveLength(2);
  });

  it("keeps both AMB recordRun intents under the memory lock", async () => {
    const dir = path.join(tempRoot, "amb");
    fs.mkdirSync(dir, { recursive: true });
    const [a, b] = await Promise.all([
      runChild(["record-run", dir, "run-a", "intent-a"]),
      runChild(["record-run", dir, "run-b", "intent-b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const latest = new AmbMemoryStore(dir).loadLatestSnapshot();
    expect(latest?.intents.map((intent) => intent.intent_id).sort()).toEqual(["intent-a", "intent-b"]);
  });

  it("assigns unique policy versions when two processes save", async () => {
    const dir = path.join(tempRoot, "policies");
    fs.mkdirSync(dir, { recursive: true });
    const env = { ROUTING_POLICIES_DIR: dir };
    const [a, b] = await Promise.all([
      runChild(["save-policies", dir, "x", "model-a"], env),
      runChild(["save-policies", dir, "x", "model-b"], env),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const versions = fs.readdirSync(dir).filter((name) => /^policy-v\d+\.json$/.test(name));
    expect(versions).toHaveLength(2);
    const active = JSON.parse(fs.readFileSync(path.join(dir, "policy-active.json"), "utf8")) as { version: number };
    expect([1, 2]).toContain(active.version);
  });

  it("skips a feedback cycle when another process holds the disk lock", async () => {
    const dir = path.join(tempRoot, "token");
    fs.mkdirSync(dir, { recursive: true });
    const lockPath = path.join(dir, "feedback_loop.lock");
    fs.writeFileSync(lockPath, String(process.pid), { encoding: "utf8", flag: "wx" });
    const env = {
      ROUTING_RULES_PATH: path.join(dir, "routing_rules.json"),
      CODEBURN_EXPORT_PATH: path.join(dir, "missing-export.json"),
      FEEDBACK_LOOP_LOCK_PATH: lockPath,
    };
    const child = await runChild(["feedback-cycle", dir], env);
    expect(child.code, child.stderr).toBe(0);
    expect(parseJsonLine(child.stdout).totalRuns).toBe(0);
  });

  it("refuses playbook promote while freeze is on disk", async () => {
    const dir = path.join(tempRoot, "playbook-freeze");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "playbook.frozen"), "1");
    const env = { PLAYBOOKS_DIR: dir };
    const [a, b] = await Promise.all([
      runChild(["promote-playbook", dir, "x", "pb-a"], env),
      runChild(["promote-playbook", dir, "x", "pb-b"], env),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    expect(parseJsonLine(a.stdout).success).toBe(false);
    expect(parseJsonLine(b.stdout).success).toBe(false);
    expect(fs.existsSync(path.join(dir, "playbook.current.json"))).toBe(false);
  });

  it("keeps both playbook promotions in history", async () => {
    const dir = path.join(tempRoot, "playbook-promote");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "playbook.current.json"),
      JSON.stringify({ version: "pb-seed", stages: [] }, null, 2)
    );
    const env = { PLAYBOOKS_DIR: dir };
    const [a, b] = await Promise.all([
      runChild(["promote-playbook", dir, "x", "pb-a"], env),
      runChild(["promote-playbook", dir, "x", "pb-b"], env),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    expect(parseJsonLine(a.stdout).success).toBe(true);
    expect(parseJsonLine(b.stdout).success).toBe(true);
    const history = fs.readFileSync(path.join(dir, "playbook.history.jsonl"), "utf8").trim().split("\n");
    expect(history).toHaveLength(2);
    const current = JSON.parse(fs.readFileSync(path.join(dir, "playbook.current.json"), "utf8")) as { version: string };
    expect(["pb-a", "pb-b"]).toContain(current.version);
  });

  it("keeps both CKG appends when two processes write", async () => {
    const graphPath = path.join(tempRoot, "ckg.json");
    const [a, b] = await Promise.all([
      runChild(["ckg-append", graphPath, "x", "node-a"]),
      runChild(["ckg-append", graphPath, "x", "node-b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const ids = new CkgStore(graphPath).load().nodes.map((node) => node.id).sort();
    expect(ids).toEqual(["node-a", "node-b"]);
  });

  it("keeps both skill-graph updates when two processes write", async () => {
    const graphPath = path.join(tempRoot, "skill-graph.json");
    const [a, b] = await Promise.all([
      runChild(["skill-update", graphPath, "x", "skill-a"]),
      runChild(["skill-update", graphPath, "x", "skill-b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const ids = new SkillGraphStore(graphPath).load().nodes.map((node) => node.id).sort();
    expect(ids).toEqual(["skill-a", "skill-b"]);
  });

  it("keeps both entity registry saves when two processes write", async () => {
    const registryPath = path.join(tempRoot, "entity-registry.json");
    const [a, b] = await Promise.all([
      runChild(["entity-save", registryPath, "x", "Alice"]),
      runChild(["entity-save", registryPath, "x", "Bob"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const resolver = new EntityResolver();
    resolver.load(registryPath);
    expect(resolver.getCanonicalEntities().map((entity) => entity.name).sort()).toEqual(["Alice", "Bob"]);
  });

  it("keeps both graph registry saves when two processes write", async () => {
    const graphPath = path.join(tempRoot, "graph-store.json");
    const [a, b] = await Promise.all([
      runChild(["graph-save", graphPath, "x", "doc-a"]),
      runChild(["graph-save", graphPath, "x", "doc-b"]),
    ]);
    expect(a.code, a.stderr).toBe(0);
    expect(b.code, b.stderr).toBe(0);
    const builder = new GraphBuilder();
    builder.load(graphPath);
    expect(builder.getSummary().nodes.documents).toBe(2);
  });
});
