---
title: Remaining JSON stores lock with wx or inline exclusive create
author: Chris
date: 2026-12-12
branch: fix/mcp-server-package
id: l-a3540250
scope: repo
status: active
src: agent
touches:
  - ".github/copilot-instructions.md"
  - ".ijfw/.dream-state-v2.json"
  - ".ijfw/.dream-state.json"
  - ".ijfw/.session-counter"
  - ".ijfw/memory/project-journal.md"
  - ".ijfw/metrics/sessions.jsonl"
  - ".ijfw/sessions/session_2026-06-11_16-34-21.md"
  - ".venv/lib/python3.12/site-packages/pip/_internal/operations/build/__init__.py"
  - ".venv/lib/python3.12/site-packages/pip/_internal/operations/build/__pycache__/__init__.cpython-312.pyc"
  - ".venv/lib/python3.12/site-packages/pip/_internal/operations/build/__pycache__/build_tracker.cpython-312.pyc"
---

## Decided
- CIC JSON RMW reuses `withFileLock` / `withFileLockAsync` (`flag: "wx"`): agent task claim, proposal `claimStatus` before file writes, ruflo span append (re-read under lock), MemoryStore persist merge-by-id, token-economy routing rules, AMB `recordRun`.
- Benchmarks `policyStore` and ingestion `PlaybookPublisher` inline the same wx lock. They do not import CIC mee. Policy versions exclusive-create `policy-vN.json` and bump on EEXIST, then write active under the lock.
- Playbook freeze is `playbook.frozen` on disk. Rollback target is `playbook.rollback.json`. Promote re-checks freeze under the lock.

## Tried and ruled out
- Importing CIC `json-file-lock` into `benchmarks/` or ingestion JS: wrong layer.
- Bundling `node-cron` into the dual-process child: dynamic `require("events")` breaks the ESM bundle. Cycle skip is proven by the parent holding `feedback_loop.lock`.

## Watch out
- shortcut: no stale-pid reclaim. A crashed holder leaves the `.lock` file.
- CodeBurn export may be a raw array or `{ stats: [] }`. `applyCodeburnInsights` accepts both.
