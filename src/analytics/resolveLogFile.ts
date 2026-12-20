import path from 'node:path';

export const ANALYTICS_LOG_DIR = 'data/analytics/raw';
const DEFAULT_LOG = 'events.jsonl';

/**
 * Turns the `?file=` query value into a log path, or null if it is not a file
 * under ANALYTICS_LOG_DIR. The value reaches both SQL and the filesystem.
 */
export function resolveLogFile(requested: unknown): string | null {
  const root = path.resolve(ANALYTICS_LOG_DIR);
  if (requested === undefined || requested === '') return path.join(root, DEFAULT_LOG);
  if (typeof requested !== 'string' || requested.includes("'")) return null;

  const target = path.resolve(requested);
  const relative = path.relative(root, target);
  const outside = relative === '' || relative.split(path.sep)[0] === '..' || path.isAbsolute(relative);
  return outside ? null : target;
}
