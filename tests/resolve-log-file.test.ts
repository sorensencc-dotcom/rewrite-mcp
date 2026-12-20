import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { resolveLogFile } from '../src/analytics/resolveLogFile.js';

const root = path.resolve('data/analytics/raw');

describe('resolveLogFile', () => {
  it('defaults to events.jsonl', () => {
    expect(resolveLogFile(undefined)).toBe(path.join(root, 'events.jsonl'));
  });

  it('accepts a file under the log directory', () => {
    expect(resolveLogFile('data/analytics/raw/day1.jsonl')).toBe(path.join(root, 'day1.jsonl'));
  });

  it.each([
    "x') UNION SELECT 1 --",
    "data/analytics/raw/a'.jsonl",
    'data/analytics/raw/../../../.env',
    path.resolve('package.json'),
    'data/analytics/raw',
  ])('refuses %s', value => {
    expect(resolveLogFile(value)).toBeNull();
  });

  it('refuses a repeated query parameter', () => {
    expect(resolveLogFile(['a', 'b'])).toBeNull();
  });
});
