import test from 'node:test';
import assert from 'node:assert/strict';

import {
  generateCodeModeStubs,
  jsonSchemaToTypeScript,
} from '../scripts/rewrite-mcp-code-mode.mjs';
import {
  emitPinnedSkillManifest,
  verifyPinnedSkillManifest,
} from '../scripts/rewrite-mcp-skill-manifest.mjs';

const tool = {
  name: 'search_kb',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string' }, limit: { type: 'integer' } },
    required: ['query'],
  },
  outputSchema: {
    type: 'object',
    properties: { matches: { type: 'array', items: { type: 'string' } } },
    required: ['matches'],
  },
};

test('generates typed code-mode declarations from inputSchema and outputSchema', () => {
  const source = generateCodeModeStubs([tool]);
  assert.match(source, /export type SearchKbInput = \{ query: string; limit\?: number \}/);
  assert.match(source, /export type SearchKbOutput = \{ matches: string\[\] \}/);
  assert.match(source, /export declare function searchKb\(input: SearchKbInput\): Promise<SearchKbOutput>;/);
  assert.equal(jsonSchemaToTypeScript({ type: 'string', nullable: true }), 'string | null');
});

test('emits and verifies SHA-256-pinned skill URIs', () => {
  const manifest = emitPinnedSkillManifest({
    version: '1.0.0',
    skills: {
      demo: { version: '1.0.0', entry: './demo/index.js', description: 'Demo skill' },
    },
  }, {
    readEntry: () => Buffer.from('export default () => "demo";\n'),
  });
  const entry = manifest.skills.demo;
  assert.match(entry.uri, /^skill:\/\/demo\?sha256=[a-f0-9]{64}$/);
  assert.equal(entry.sha256, entry.uri.slice(entry.uri.indexOf('=') + 1));
  assert.deepEqual(verifyPinnedSkillManifest(manifest, {
    readEntry: () => Buffer.from('export default () => "demo";\n'),
  }), { valid: true, errors: [] });
  assert.equal(verifyPinnedSkillManifest(manifest, {
    readEntry: () => Buffer.from('tampered'),
  }).valid, false);
});
