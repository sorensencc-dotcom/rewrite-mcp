import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { extractReferralAttribution } from '../skills-runtime/referral-attribution.js';
import { telemetry } from '../skills-runtime/telemetry.js';

beforeEach(() => {
  telemetry.reset();
});

test('extractReferralAttribution captures Claude and AI agents from user-agent without dropping to direct', () => {
  const claude = extractReferralAttribution({
    url: '/api/skills',
    headers: { 'user-agent': 'Claude-User/1.0 (+https://claude.ai)' }
  });
  assert.equal(claude.source, 'claude');
  assert.equal(claude.medium, 'ai-agent');
  assert.equal(claude.agentFamily, 'anthropic');
  assert.equal(claude.attributionMethod, 'user-agent');

  const perplexity = extractReferralAttribution({
    url: '/api/skills',
    headers: { 'user-agent': 'PerplexityBot/1.0' }
  });
  assert.equal(perplexity.source, 'perplexity');
  assert.equal(perplexity.medium, 'ai-agent');
});

test('extractReferralAttribution supports unique-destination query params and AI referer headers', () => {
  const uniqueDest = extractReferralAttribution({
    url: '/docs/mcp?ref=claude&utm_campaign=radar-2026',
    headers: {}
  });
  assert.equal(uniqueDest.source, 'claude');
  assert.equal(uniqueDest.medium, 'ai-agent');
  assert.equal(uniqueDest.campaign, 'radar-2026');
  assert.equal(uniqueDest.destination, '/docs/mcp');
  assert.equal(uniqueDest.attributionMethod, 'unique-destination');

  const refHeader = extractReferralAttribution({
    url: '/mcp',
    headers: { referer: 'https://chatgpt.com/c/12345' }
  });
  assert.equal(refHeader.source, 'chatgpt');
  assert.equal(refHeader.medium, 'ai-referral');
  assert.equal(refHeader.attributionMethod, 'referer');
});

test('extractReferralAttribution falls back to direct only when no signals exist', () => {
  const direct = extractReferralAttribution({ url: '/health', headers: {} });
  assert.equal(direct.source, '(direct)');
  assert.equal(direct.medium, '(none)');
  assert.equal(direct.attributionMethod, 'direct');
});

test('TelemetryCollector records attribution and aggregates getAttributionSummary()', () => {
  const claudeAttr = extractReferralAttribution({
    url: '/api/skill/search_kb/invoke',
    headers: { 'user-agent': 'Claude-User/1.0' }
  });
  telemetry.recordInvocation('search_kb', { query: 'test' }, { ok: true }, 12, claudeAttr);
  telemetry.recordError('search_kb', new Error('boom'), { query: 'bad' }, 5, claudeAttr);

  const summary = telemetry.getAttributionSummary();
  assert.equal(summary['claude / ai-agent'], 2);
});
