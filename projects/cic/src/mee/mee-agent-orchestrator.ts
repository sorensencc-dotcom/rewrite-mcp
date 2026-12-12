// File: projects/cic/src/mee/mee-agent-orchestrator.ts | Date: 2026-06-04 | v1.0.0

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  MeeAgent,
  MeeAgentTask,
  MeeAgentExchange,
  MeeAutonomousJob,
  PlanTree,
  MeeAgentRole,
  MeeAgentCritique,
  MeeConsensusScore,
  MeeConsensusResult,
  PhaseProposal,
  PhasePatch,
} from "./mee-schema.js";
import { MeeConsensusEngine } from "./mee-consensus-engine.js";
import { withFileLock } from "./json-file-lock.js";

export interface AgentImpl {
  id: string;
  role: MeeAgentRole;
  handleTask(task: MeeAgentTask): Promise<MeeAgentExchange>;
}

export class MeeAgentOrchestrator {
  private agents = new Map<string, AgentImpl>();

  public getAgents(): AgentImpl[] {
    return Array.from(this.agents.values());
  }

  constructor(public readonly baseDir: string) {}

  public tasksFile() {
    return path.join(this.baseDir, "mee-agent-tasks.json");
  }

  public exchangesFile() {
    return path.join(this.baseDir, "mee-agent-exchanges.json");
  }

  public loadTasks(): MeeAgentTask[] {
    if (!fs.existsSync(this.tasksFile())) return [];
    try {
      const raw = fs.readFileSync(this.tasksFile(), "utf8");
      return JSON.parse(raw) as MeeAgentTask[];
    } catch {
      return [];
    }
  }

  private writeTasks(tasks: MeeAgentTask[]) {
    fs.mkdirSync(path.dirname(this.tasksFile()), { recursive: true });
    fs.writeFileSync(this.tasksFile(), JSON.stringify(tasks, null, 2), "utf8");
  }

  public saveTasks(tasks: MeeAgentTask[]) {
    withFileLock(this.tasksFile() + ".lock", () => {
      this.writeTasks(tasks);
    });
  }

  public appendTasks(extra: MeeAgentTask[]) {
    withFileLock(this.tasksFile() + ".lock", () => {
      const tasks = this.loadTasks();
      tasks.push(...extra);
      this.writeTasks(tasks);
    });
  }

  public loadExchanges(): MeeAgentExchange[] {
    if (!fs.existsSync(this.exchangesFile())) return [];
    try {
      const raw = fs.readFileSync(this.exchangesFile(), "utf8");
      return JSON.parse(raw) as MeeAgentExchange[];
    } catch {
      return [];
    }
  }

  private writeExchanges(exchanges: MeeAgentExchange[]) {
    fs.mkdirSync(path.dirname(this.exchangesFile()), { recursive: true });
    fs.writeFileSync(this.exchangesFile(), JSON.stringify(exchanges, null, 2), "utf8");
  }

  public saveExchanges(exchanges: MeeAgentExchange[]) {
    withFileLock(this.exchangesFile() + ".lock", () => {
      this.writeExchanges(exchanges);
    });
  }

  public appendExchange(exchange: MeeAgentExchange) {
    withFileLock(this.exchangesFile() + ".lock", () => {
      const exchanges = this.loadExchanges();
      exchanges.push(exchange);
      this.writeExchanges(exchanges);
    });
  }

  registerAgent(agent: AgentImpl) {
    this.agents.set(agent.id, agent);
  }

  scheduleTasksForPlan(job: MeeAutonomousJob, plan: PlanTree): MeeAgentTask[] {
    const planner = Array.from(this.agents.values()).find((a) => a.role === "planner");
    if (!planner) return [];

    const task: MeeAgentTask = {
      id: crypto.randomUUID(),
      agentId: planner.id,
      jobId: job.id,
      createdAt: new Date().toISOString(),
      type: "plan_refinement",
      payload: { plan, request: job.request, planningMode: job.planningMode },
      status: "pending",
    };

    this.appendTasks([task]);

    return [task];
  }

  claimTask(taskId: string): MeeAgentTask | undefined {
    return withFileLock(this.tasksFile() + ".lock", () => {
      const tasks = this.loadTasks();
      const task = tasks.find((t) => t.id === taskId);
      if (!task || task.status !== "pending") return undefined;
      task.status = "running";
      this.writeTasks(tasks);
      return { ...task };
    });
  }

  async dispatchTask(taskId: string): Promise<void> {
    const task = this.claimTask(taskId);
    if (!task) return;
    const agent = this.agents.get(task.agentId);
    if (!agent) return;

    const req: MeeAgentExchange = {
      id: crypto.randomUUID(),
      taskId: task.id,
      agentId: agent.id,
      createdAt: new Date().toISOString(),
      direction: "request",
      content: JSON.stringify(task.payload),
    };
    this.appendExchange(req);

    try {
      const res = await agent.handleTask(task);
      this.appendExchange(res);
      withFileLock(this.tasksFile() + ".lock", () => {
        const updatedTasks = this.loadTasks();
        const tIdx = updatedTasks.findIndex((t) => t.id === taskId);
        if (tIdx < 0) return;
        if (updatedTasks[tIdx].status === "failed") return;
        updatedTasks[tIdx].status = "completed";
        this.writeTasks(updatedTasks);
      });
    } catch (err: any) {
      withFileLock(this.tasksFile() + ".lock", () => {
        const updatedTasks = this.loadTasks();
        const tIdx = updatedTasks.findIndex((t) => t.id === taskId);
        if (tIdx < 0) return;
        if (updatedTasks[tIdx].status === "completed") return;
        updatedTasks[tIdx].status = "failed";
        updatedTasks[tIdx].errorMessage = err?.message ?? String(err);
        this.writeTasks(updatedTasks);
      });
    }
  }

  getTaskHistory(taskId: string): MeeAgentExchange[] {
    return this.loadExchanges().filter((e) => e.taskId === taskId);
  }

  getTasksForJob(jobId: string): MeeAgentTask[] {
    return this.loadTasks().filter((t) => t.jobId === jobId);
  }

  getExchangesForJob(jobId: string): MeeAgentExchange[] {
    const jobTasks = this.getTasksForJob(jobId);
    const taskIds = new Set(jobTasks.map((t) => t.id));
    return this.loadExchanges().filter((e) => taskIds.has(e.taskId));
  }

  public consensusFile() {
    return path.join(this.baseDir, "mee-consensus.json");
  }

  public loadConsensus(): MeeConsensusResult[] {
    if (!fs.existsSync(this.consensusFile())) return [];
    try {
      const raw = fs.readFileSync(this.consensusFile(), "utf8");
      return JSON.parse(raw) as MeeConsensusResult[];
    } catch {
      return [];
    }
  }

  public saveConsensus(results: MeeConsensusResult[]) {
    withFileLock(this.consensusFile() + ".lock", () => {
      fs.mkdirSync(path.dirname(this.consensusFile()), { recursive: true });
      fs.writeFileSync(this.consensusFile(), JSON.stringify(results, null, 2), "utf8");
    });
  }

  public getConsensusForJob(jobId: string, jobProposalIds: string[]): MeeConsensusResult[] {
    const pIds = new Set(jobProposalIds);
    return this.loadConsensus().filter(r => pIds.has(r.proposalId));
  }

  async runCritiqueRound(tasks: MeeAgentTask[]): Promise<MeeAgentExchange[]> {
    const exchanges: MeeAgentExchange[] = [];
    for (const task of tasks) {
      await this.dispatchTask(task.id);
      const history = this.getTaskHistory(task.id);
      const res = history.find((e) => e.direction === "response");
      if (res) {
        exchanges.push(res);
      }
    }
    return exchanges;
  }

  runConsensusRound(critiques: MeeAgentCritique[], proposalId: string = "proposal-1", cycle: number = 1): MeeConsensusResult {
    const engine = new MeeConsensusEngine();
    const score = engine.scoreProposal(proposalId, critiques, cycle);
    const result = engine.determineResult(proposalId, score.score, critiques, cycle);
    
    withFileLock(this.consensusFile() + ".lock", () => {
      const results = this.loadConsensus();
      results.push(result);
      fs.mkdirSync(path.dirname(this.consensusFile()), { recursive: true });
      fs.writeFileSync(this.consensusFile(), JSON.stringify(results, null, 2), "utf8");
    });

    return result;
  }

  async runRefinementRound(
    plan: PlanTree,
    proposals: PhaseProposal[],
    critiques: MeeAgentCritique[] = [],
    jobId: string = "job-1"
  ): Promise<{ refinedPlan: PlanTree; refinedProposals: PhaseProposal[] }> {
    const now = new Date().toISOString();
    const tasks: MeeAgentTask[] = [];

    // Schedule refinement tasks for each relevant agent
    for (const agent of this.agents.values()) {
      if (agent.role === "planner" || agent.role === "refactor" || agent.role === "docs" || agent.role === "safety") {
        const task: MeeAgentTask = {
          id: crypto.randomUUID(),
          agentId: agent.id,
          jobId,
          createdAt: now,
          type: "refine",
          payload: { 
            proposal: proposals[0], // primary proposal being refined
            patches: proposals[0]?.filesCreated.map(p => ({ path: p, content: "", type: "modify" })) || [], // placeholder
            plan, 
            critiques 
          },
          status: "pending"
        };
        tasks.push(task);
      }
    }

    this.appendTasks(tasks);

    let refinedPlan = { ...plan };
    let refinedProposals = proposals.map(p => ({ ...p }));

    for (const task of tasks) {
      await this.dispatchTask(task.id);
      const history = this.getTaskHistory(task.id);
      const res = history.find((e) => e.direction === "response");
      if (res) {
        try {
          const data = JSON.parse(res.content);
          if (data.refinedPlan) {
            refinedPlan = data.refinedPlan;
          }
          if (data.refinedProposal && refinedProposals[0]) {
            refinedProposals[0] = { ...refinedProposals[0], ...data.refinedProposal };
          }
          // If RefactorAgent refined patches, we can simulate updating the files/patches
          if (data.refinedPatches && refinedProposals[0]) {
            refinedProposals[0].planSummary += " (Refined patches)";
          }
        } catch (e) {
          console.error(`Refinement response parse failed for agent ${task.agentId}:`, e);
        }
      }
    }

    return { refinedPlan, refinedProposals };
  }
}
