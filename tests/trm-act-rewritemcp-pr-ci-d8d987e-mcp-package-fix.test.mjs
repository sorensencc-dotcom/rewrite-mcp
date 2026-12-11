/**
 * TRM TDD Test Contract: act-rewritemcp-pr-ci-d8d987e-mcp-package-fix
 * Intent: Fix rewrite-mcp-mcp-package PR CI Failure on Commit d8d987e
 * Target: rewrite-mcp
 * Issue: https://github.com/sorensencc-dotcom/rewrite-mcp/issues/23
 * Merge Risk: LOW (score: 1)
 *
 * Acceptance Criteria:
 * - Inspect the 1 failure annotation in rewrite-mcp-mcp-package from Actions Run 48586600227 (d8d987e).
 * - Fix the failing package test, build, or lint assertion and re-run PR CI to green.
 * - Root cause of the 1 annotation in rewrite-mcp-mcp-package (d8d987e) is identified and patched.
 * - PR CI (rewrite-mcp-mcp-package) passes with 0 failures and 0 annotations.
 * - Root cause of the 1 annotation in rewrite-mcp-mcp-package (d8d987e) is identified and patched.
 * - PR CI (rewrite-mcp-mcp-package) passes with 0 failures and 0 annotations.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

test('TRM Contract: act-rewritemcp-pr-ci-d8d987e-mcp-package-fix - Fix rewrite-mcp-mcp-package PR CI Failure on Commit d8d987e', async () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['@modelcontextprotocol/server'], '2.4.0');
  assert.equal(pkg.dependencies['@modelcontextprotocol/node'], '2.1.2');
});
