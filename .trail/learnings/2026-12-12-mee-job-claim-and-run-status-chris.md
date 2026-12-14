---
title: MEE job claim and run status use wx CAS under one lock
author: Chris
date: 2026-12-12
branch: fix/mcp-server-package
cost: { minutes: 30, tokens: 59662 }
id: l-75fc2382
scope: repo
status: active
src: agent
touches:
  - projects/cic/src/mee/mee-autonomous-store.ts
  - projects/cic/src/mee/mee-run-store.ts
  - projects/cic/src/mee/mee-run-engine.ts
---

## Decided
- Claim a MEE job under the same wx lock that writes `pending`/`paused-without-runId` to `running`. `startJob` plans only after that CAS; a second start is a no-op.
- JSON RMW for jobs and runs goes through `withFileLock` (`flag: "wx"`). Step increment and fail/complete guards run inside `updateRun` so a locked save of a stale `+1` cannot land.
- Dual-process proof spawns two OS `node` children of an esbuild-bundled helper. Node 26 strip-types cannot load these stores (`constructor(public readonly ...)`). Sequential Vitest is not that proof.

## Tried and ruled out
- Importing CIC `.ts` stores directly in the child with `--experimental-strip-types`: TypeScript parameter properties fail in strip-only mode.
- Adding a lock package (`proper-lockfile`): the repo had no production `wx`/`O_EXCL` helper; one 60-line `json-file-lock.ts` is enough.

## Watch out
- shortcut: no stale-pid reclaim. A crashed holder leaves the `.lock` file and can block the store until it is deleted.
- `src/memory/MemoryStore.persistToDisk` now takes a wx lock but still writes its in-memory array; dual-process merge-from-disk is not done there. CIC `memory-store.flush` and `src/memory/memory-substrate.append` re-read under the lock.
