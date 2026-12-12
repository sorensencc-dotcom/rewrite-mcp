/**
 * Control Plane — Runs Route + In-Memory Run Store
 * File: services/control-plane/routes/runs.js | Version: 1.0.0 | Date: 2026-05-15
 *
 * Exports:
 *   runStore  — singleton store used by pipelines.js to record new runs
 *   handler() — route handler for GET /runs and GET /runs/:id
 */

'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../../../castironforge/src/cic/cic/core/logger.js';

const log = createLogger('control-plane/runs');
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function runsPath() {
  return process.env.CONTROL_PLANE_RUNS_PATH || path.resolve(__dirname, '../data/runs.json');
}

function isNodeCode(err, code) {
  return Boolean(err && err.code === code);
}

function withRunsLock(fn) {
  const lockPath = `${runsPath()}.lock`;
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  const start = Date.now();
  while (true) {
    try {
      fs.writeFileSync(lockPath, String(process.pid), { encoding: 'utf8', flag: 'wx' });
      break;
    } catch (err) {
      if (!isNodeCode(err, 'EEXIST')) throw err;
      if (Date.now() - start > 30000) {
        throw new Error(`Failed to acquire lock after 30000ms: ${lockPath}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return fn();
  } finally {
    try {
      fs.unlinkSync(lockPath);
    } catch (err) {
      if (!isNodeCode(err, 'ENOENT')) throw err;
    }
  }
}

function readRunsMap() {
  const filePath = runsPath();
  if (!fs.existsSync(filePath)) return new Map();
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return new Map(Object.entries(data.runs || {}));
  } catch {
    return new Map();
  }
}

function writeRunsMap(map) {
  const filePath = runsPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify({ runs: Object.fromEntries(map) }, null, 2), 'utf8');
}

function hydrateFromDisk() {
  const disk = readRunsMap();
  for (const [id, run] of disk) {
    if (!runStore._runs.has(id)) runStore._runs.set(id, run);
  }
  return disk;
}

// ---------------------------------------------------------------------------
// Window helpers
// ---------------------------------------------------------------------------

const WINDOW_MS = {
  '1h':  3_600_000,
  '6h':  21_600_000,
  '24h': 86_400_000,
  '7d':  604_800_000,
};

function windowMs(w) {
  return WINDOW_MS[w] ?? WINDOW_MS['1h'];
}

// ---------------------------------------------------------------------------
// Run Store (singleton, in-memory)
// ---------------------------------------------------------------------------

export const runStore = {
  _runs: new Map(), // id → run object

  /**
   * Record a new run (called by pipelines route when a pipeline is triggered).
   * @param {{ id: string, pipelineId: string, inputs: Object }} run
   * @returns {Object} the stored run
   */
  create({ id, pipelineId, inputs }) {
    return withRunsLock(() => {
      hydrateFromDisk();
      const run = {
        id,
        pipelineId,
        status: 'running',
        inputs: inputs ?? {},
        outputs: null,
        logs: [],
        startedAt: new Date().toISOString(),
        completedAt: null,
        durationMs: null,
      };
      this._runs.set(id, run);
      writeRunsMap(this._runs);
      log.info('run.created', { id, pipelineId });
      return run;
    });
  },

  /**
   * Append a log entry to a run.
   * @param {string} id
   * @param {{ level: string, module: string, msg: string }} entry
   */
  appendLog(id, entry) {
    withRunsLock(() => {
      hydrateFromDisk();
      const run = this._runs.get(id);
      if (!run) return;
      run.logs.push({ ...entry, ts: Date.now() });
      writeRunsMap(this._runs);
    });
  },

  /**
   * Complete (resolve or reject) a run.
   * @param {string} id
   * @param {{ status: 'completed'|'failed', outputs?: Object, error?: string }} result
   */
  complete(id, { status, outputs, error }) {
    withRunsLock(() => {
      const disk = hydrateFromDisk();
      const run = disk.get(id) ?? this._runs.get(id);
      if (!run) { log.warn('run.complete.notFound', { id }); return; }
      if ((run.status === 'completed' && status === 'failed') || (run.status === 'failed' && status === 'completed')) {
        this._runs.set(id, run);
        writeRunsMap(this._runs);
        return;
      }
      const now = Date.now();
      run.status      = status;
      run.outputs     = outputs ?? null;
      run.completedAt = new Date(now).toISOString();
      run.durationMs  = now - new Date(run.startedAt).getTime();
      if (error) run.error = error;
      this._runs.set(id, run);
      writeRunsMap(this._runs);
      log.info('run.completed', { id, status, durationMs: run.durationMs });
    });
  },

  /**
   * List runs with optional filters.
   * @param {{ pipelineId?: string, status?: string, window?: string }} filters
   * @returns {Object[]}
   */
  list({ pipelineId, status, window: win } = {}) {
    withRunsLock(() => hydrateFromDisk());
    const cutoff = Date.now() - windowMs(win ?? '1h');
    return [...this._runs.values()]
      .filter(r => new Date(r.startedAt).getTime() >= cutoff)
      .filter(r => !pipelineId || r.pipelineId === pipelineId)
      .filter(r => !status || r.status === status)
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt));
  },

  /**
   * Get a single run by ID.
   * @param {string} id
   * @returns {Object|undefined}
   */
  get(id) {
    withRunsLock(() => hydrateFromDisk());
    return this._runs.get(id);
  },
};

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * Dispatch runs requests.
 * @param {'list'|'get'} action
 * @param {{ id?: string, query?: Object }} params
 * @returns {{ status: number, body: Object }}
 */
export function handler(action, params = {}) {
  if (action === 'list') {
    const runs = runStore.list(params.query ?? {});
    return { status: 200, body: runs };
  }

  if (action === 'get') {
    const run = runStore.get(params.id);
    if (!run) {
      return { status: 404, body: null, error: `RUN_NOT_FOUND: ${params.id}` };
    }
    return { status: 200, body: run };
  }

  return { status: 400, body: null, error: `RUNS_UNKNOWN_ACTION: ${action}` };
}
