/**
 * Contract checks for the crawler and shared Claude skill registry.
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

async function readJson(relativePath) {
  return JSON.parse(await readFile(resolve(repoRoot, relativePath), 'utf8'));
}

test('TRM contract: shared skill manifest remains schema-parity safe', async () => {
  const manifest = await readJson('skills/manifest.json');
  const pinned = await readJson('skills/manifest.pinned.json');

  assert.equal(manifest.name, pinned.name);
  assert.equal(manifest.version, pinned.version);
  assert.deepEqual(Object.keys(manifest.skills).sort(), Object.keys(pinned.skills).sort());

  for (const [name, definition] of Object.entries(manifest.skills)) {
    const pinnedDefinition = pinned.skills[name];
    assert.ok(pinnedDefinition, `missing pinned skill: ${name}`);
    assert.deepEqual(
      { entry: definition.entry, schema: definition.schema, platforms: definition.platforms },
      { entry: pinnedDefinition.entry, schema: pinnedDefinition.schema, platforms: pinnedDefinition.platforms },
      `schema/registry parity failed for ${name}`,
    );

    if (definition.entry) {
      const entryPath = resolve(repoRoot, 'skills', definition.entry);
      const entryBytes = await readFile(entryPath);
      const digest = createHash('sha256').update(entryBytes).digest('hex');
      assert.equal(pinnedDefinition.sha256, digest, `entry checksum drift for ${name}`);
    }

    if (definition.schema) {
      const schema = await readJson(resolve(repoRoot, 'skills', definition.schema));
      assert.equal(typeof schema, 'object', `invalid schema for ${name}`);
      assert.ok(schema.title, `schema title missing for ${name}`);
    }

    assert.ok(definition.platforms.includes('claude'), `Claude availability missing for ${name}`);
  }
});
