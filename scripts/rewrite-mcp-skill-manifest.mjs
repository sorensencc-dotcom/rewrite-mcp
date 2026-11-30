import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function entryBytes(name, skill, readEntry) {
  if (skill.entry) return readEntry(skill.entry, name); const { sha256, uri, ...descriptor } = skill; return Buffer.from(JSON.stringify(descriptor));
}

export function emitPinnedSkillManifest(manifest, { readEntry = (entry) => fs.readFileSync(entry) } = {}) {
  const skills = Object.fromEntries(Object.entries(manifest.skills || {}).map(([name, skill]) => {
    const sha256 = digest(entryBytes(name, skill, readEntry));
    return [name, { ...skill, sha256, uri: `skill://${encodeURIComponent(name)}?sha256=${sha256}` }];
  }));
  return { ...manifest, skills };
}

export function verifyPinnedSkillManifest(manifest, { readEntry = (entry) => fs.readFileSync(entry) } = {}) {
  const errors = [];
  for (const [name, skill] of Object.entries(manifest.skills || {})) {
    const expected = digest(entryBytes(name, skill, readEntry));
    if (!/^[a-f0-9]{64}$/.test(skill.sha256 || '')) errors.push(`${name}: invalid sha256`);
    if (skill.sha256 !== expected) errors.push(`${name}: content digest mismatch`);
    if (skill.uri !== `skill://${encodeURIComponent(name)}?sha256=${skill.sha256}`) errors.push(`${name}: invalid skill URI`);
  }
  return { valid: errors.length === 0, errors };
}

export function emitPinnedSkillManifestFile(inputPath, outputPath) {
  const root = path.dirname(inputPath);
  const manifest = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
  const pinned = emitPinnedSkillManifest(manifest, {
    readEntry: (entry) => fs.readFileSync(path.resolve(root, entry)),
  });
  fs.writeFileSync(outputPath, JSON.stringify(pinned, null, 2) + '\n');
  return pinned;
}

const entryUrl = pathToFileURL(path.resolve(process.argv[1] || '')).href;
if (entryUrl === import.meta.url) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  emitPinnedSkillManifestFile(path.join(root, 'skills', 'manifest.json'), path.join(root, 'skills', 'manifest.pinned.json'));
}
