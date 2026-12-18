import test from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_ROUTER_CONFIG, routeAstRefactor } from '../benchmarks/routing/ast-router.mjs';

test('router config assigns the three AST complexity tiers', () => {
  assert.equal(MODEL_ROUTER_CONFIG.clef2.role, 'classification-gating');
  assert.equal(MODEL_ROUTER_CONFIG.museEmber11.alias, 'nanoAstra-9B');
  assert.equal(MODEL_ROUTER_CONFIG.gpt63Astra.role, 'high-complexity-layout-synthesis');
});

test('low complexity AST refactors use Clef 2 and emit cost telemetry', () => {
  const result = routeAstRefactor({ complexity: 'low' });
  assert.equal(result.chosen.model, 'clef-2');
  assert.equal(result.telemetry.astComplexity, 'low');
  assert.equal(result.telemetry.taskType, 'ast-refactor');
  assert.equal(result.telemetry.estimatedCostUsd, 0.00146);
});

test('medium complexity AST refactors use Muse Ember 1.1 / nanoAstra-9B', () => {
  const result = routeAstRefactor({ complexity: 'medium' });
  assert.equal(result.chosen.model, 'muse-ember-1.1');
  assert.equal(result.telemetry.astComplexity, 'medium');
  assert.ok(result.telemetry.estimatedCostUsd > 0);
});

test('high complexity AST refactors use GPT-6.3 Astra with medium reasoning and a ceiling', () => {
  const result = routeAstRefactor({ complexity: 'high', outputTokens: 9000, maxOutputTokens: 3000 });
  assert.equal(result.chosen.model, 'gpt-6.3-astra');
  assert.equal(result.chosen.reasoningEffort, 'medium');
  assert.equal(result.chosen.maxOutputTokens, 3000);
  assert.equal(result.telemetry.outputTokens, 3000);
  assert.equal(result.telemetry.tokenCeiling, 3000);
  assert.ok(result.telemetry.estimatedCostUsd > 0);
});
