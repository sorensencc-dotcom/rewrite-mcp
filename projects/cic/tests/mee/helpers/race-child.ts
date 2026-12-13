import { FileMeeAutonomousJobStore } from "../../../src/mee/mee-autonomous-store.js";
import { FileMeeRunStore } from "../../../src/mee/mee-run-store.js";
import { MeeRunEngine } from "../../../src/mee/mee-run-engine.js";
import { MeeAgentOrchestrator } from "../../../src/mee/mee-agent-orchestrator.js";
import { MeeProposalStore } from "../../../src/mee/mee-proposal-store.js";
import { FileExecutionStore } from "../../../src/ruflo-orchestration/FileExecutionStore.js";
import { MemorySubstrate } from "../../../../../src/memory/memory-substrate.js";
import { AmbMemoryStore } from "../../../evolution/src/amb/ambMemoryStore.js";
import { savePolicies } from "../../../../../benchmarks/routing/learning/policyStore.js";
import { applyCodeburnInsights, tokenEconomyCycleLockPath } from "../../../src/token-economy/feedback_loop.js";
import { tryFileLock, releaseFileLock } from "../../../src/mee/json-file-lock.js";
import { promotePlaybook, freezeEvolution } from "../../../ingestion/src/playbook/PlaybookPublisher.js";
import { CkgStore } from "../../../src/ckg/ckg-store.js";
import { SkillGraphStore } from "../../../src/skills/skill-graph-store.js";
import { EntityResolver } from "../../../src/linking/entity-resolver.js";
import { GraphBuilder } from "../../../src/linking/graph-builder.js";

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
  if (action === "claim-task") {
    const orchestrator = new MeeAgentOrchestrator(dir);
    const claimed = orchestrator.claimTask(id);
    process.stdout.write(JSON.stringify({ claimed: Boolean(claimed), status: claimed?.status }) + "\n");
    return;
  }
  if (action === "claim-proposal") {
    const store = new MeeProposalStore(dir);
    const claimed = store.claimStatus(id, ["pending", "validated"], "applied");
    process.stdout.write(JSON.stringify({ claimed }) + "\n");
    return;
  }
  if (action === "add-span") {
    const store = new FileExecutionStore({ basePath: dir });
    await store.addSpan(id, {
      id: extra || `span_${process.pid}`,
      execution_id: id,
      stage_id: "s1",
      agent: "race",
      status: "completed",
      trace_id: "tr_race",
      span_id: extra || `span_${process.pid}`,
    });
    process.stdout.write(JSON.stringify({ ok: true }) + "\n");
    return;
  }
  if (action === "record-run") {
    const store = new AmbMemoryStore(dir);
    const intentId = extra || `i-${process.pid}`;
    const snapshot = store.recordRun({
      runId: id,
      intents: [
        {
          intent_id: intentId,
          run_id: id,
          timestamp: new Date().toISOString(),
          version: "v0.1.0",
          source: "AMB",
          intent_type: "graph_distillation",
          priority_score: 0.75,
          risk_class: "low",
          policy_alignment: {
            forbidden_domain: false,
            operator_required: false,
            lineage_required: false,
            rl_dependent: false,
          },
          justification: { summary: "race", signals: {}, references: [] },
          constraints: { required_tests: [], required_challenge_runs: [], required_operator_actions: [] },
          target_domains: { ckg_graph: true },
          desired_outcomes: { description: "race", metrics: {} },
        },
      ],
      proposals: [],
      masSnapshot: {
        globalErrorRate: 0,
        globalTimeoutRate: 0,
        queueBacklogDepth: 0,
        criticalAgentsHealth: 1,
      },
      driftMetrics: { tenant_drift_index: 0.1 },
    });
    process.stdout.write(JSON.stringify({ snapshot_id: snapshot.snapshot_id, intents: snapshot.intents.length }) + "\n");
    return;
  }
  if (action === "save-policies") {
    const tag = extra || String(process.pid);
    savePolicies({
      rewrite: {
        taskType: "rewrite",
        preferredOrder: [tag],
        qualityTarget: 8,
        maxCostUsd: 0.25,
        fallbackAggressiveness: 0.5,
        localPreference: 0.2,
        providerWeights: { ollama: 1 },
      },
    });
    process.stdout.write(JSON.stringify({ ok: true, tag }) + "\n");
    return;
  }
  if (action === "feedback-cycle") {
    const lockPath = tokenEconomyCycleLockPath();
    if (!tryFileLock(lockPath)) {
      process.stdout.write(JSON.stringify({ totalRuns: 0 }) + "\n");
      return;
    }
    try {
      applyCodeburnInsights();
      process.stdout.write(JSON.stringify({ totalRuns: 1 }) + "\n");
    } finally {
      releaseFileLock(lockPath);
    }
    return;
  }
  if (action === "promote-playbook") {
    const version = extra || `pb-${process.pid}`;
    const result = await promotePlaybook(
      { version, stages: [{ name: "SemanticExtractor", mode: "serial", weight: 0.9 }] },
      0.01,
      "race"
    );
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (action === "freeze-playbook") {
    const result = freezeEvolution();
    process.stdout.write(JSON.stringify(result) + "\n");
    return;
  }
  if (action === "ckg-append") {
    const store = new CkgStore(dir);
    store.appendNode({ id: extra || `n_${process.pid}`, type: "skill", name: extra || String(process.pid) });
    process.stdout.write(JSON.stringify({ ok: true, id: extra || `n_${process.pid}` }) + "\n");
    return;
  }
  if (action === "skill-update") {
    const nodeId = extra || `n_${process.pid}`;
    const store = new SkillGraphStore(dir);
    store.update((graph) => {
      graph.nodes.push({ id: nodeId, type: "skill", name: nodeId });
      return graph;
    });
    process.stdout.write(JSON.stringify({ ok: true, id: nodeId }) + "\n");
    return;
  }
  if (action === "entity-save") {
    const resolver = new EntityResolver();
    resolver.clear();
    resolver.resolve({ name: extra || `Person ${process.pid}`, type: "PEOPLE" });
    resolver.save(dir);
    process.stdout.write(JSON.stringify({ ok: true, name: extra || `Person ${process.pid}` }) + "\n");
    return;
  }
  if (action === "graph-save") {
    const docId = extra || `doc_${process.pid}`;
    const builder = new GraphBuilder();
    builder.clear();
    builder.addDocumentGraph(
      {
        docId,
        rawText: docId,
        entities: [],
        relationships: [],
        topics: [],
        summary: docId,
        timestamp: new Date().toISOString(),
      },
      []
    );
    builder.save(dir);
    process.stdout.write(JSON.stringify({ ok: true, docId }) + "\n");
    return;
  }
  process.stderr.write(`unknown action ${action}\n`);
  process.exit(2);
}

main().catch((err) => {
  process.stderr.write((err instanceof Error ? err.stack : String(err)) + "\n");
  process.exit(1);
});
