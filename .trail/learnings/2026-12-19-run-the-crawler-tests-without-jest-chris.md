---
title: "Run the crawler tests without Jest's ESM flag, because the package test script fails before testing anything real"
author: Chris
date: 2026-12-19
branch: fix/crawler-duplicate-fetches
cost: { minutes: 32, tokens: 146989 }
id: l-360e5ddc
scope: repo
status: active
src: agent
touches:
  - packages/agents/src/crawler/index.ts
  - packages/agents/src/crawler/robots.ts
  - packages/agents/src/crawler/__tests__/crawler.test.ts
---

## Decided
- Verify crawler changes with plain Jest, scoped to the crawler folder.
In the code: from `packages/ir-toolkit`, `node node_modules/jest/bin/jest.js --config ../agents/jest.config.js --rootDir ../agents src/crawler/ --forceExit`

## Tried and ruled out
- The package's own `npm test` adds `--experimental-vm-modules`. On main, suites then fail at `jest.fn()`, so a red run there says nothing about your change.

## Watch out
- A fresh worktree has no `node_modules`. Junctions to the main checkout work; remove the junctions before removing the worktree.
- `CrawlQueue` had no caller under `packages/` outside tests when its duplicate check was added.
