// Exclusive create (wx) file lock. Sync: MEE stores are sync.
// shortcut: no stale-pid reclaim, add when a crashed holder can block the store

import fs from "node:fs";
import path from "node:path";

const WAIT_MS = 10;

function isNodeCode(err: unknown, code: string): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === code;
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function tryFileLock(lockPath: string): boolean {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  try {
    fs.writeFileSync(lockPath, String(process.pid), { encoding: "utf8", flag: "wx" });
    return true;
  } catch (err) {
    if (isNodeCode(err, "EEXIST")) return false;
    throw err;
  }
}

export function releaseFileLock(lockPath: string): void {
  try {
    fs.unlinkSync(lockPath);
  } catch (err) {
    if (isNodeCode(err, "ENOENT")) return;
    throw err;
  }
}

export function withFileLock<T>(lockPath: string, fn: () => T, maxWaitMs = 30000): T {
  const start = Date.now();
  while (!tryFileLock(lockPath)) {
    if (Date.now() - start > maxWaitMs) {
      throw new Error(`Failed to acquire lock after ${maxWaitMs}ms: ${lockPath}`);
    }
    sleepSync(WAIT_MS);
  }
  try {
    return fn();
  } finally {
    releaseFileLock(lockPath);
  }
}

export async function withFileLockAsync<T>(
  lockPath: string,
  fn: () => Promise<T>,
  maxWaitMs = 30000
): Promise<T> {
  const start = Date.now();
  while (!tryFileLock(lockPath)) {
    if (Date.now() - start > maxWaitMs) {
      throw new Error(`Failed to acquire lock after ${maxWaitMs}ms: ${lockPath}`);
    }
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
  try {
    return await fn();
  } finally {
    releaseFileLock(lockPath);
  }
}

export function storeBaseDir(store: object): string | undefined {
  if (!("baseDir" in store)) return undefined;
  const value = store.baseDir;
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function jobLockPath(baseDir: string, jobId: string): string {
  return path.join(baseDir, "mee-job-locks", `${jobId}.lock`);
}
