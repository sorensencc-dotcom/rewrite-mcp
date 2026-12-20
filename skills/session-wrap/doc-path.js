import { promises as fs } from 'fs';
import path from 'path';

const DOC_EXTENSIONS = new Set(['.md', '.mdx', '.txt']);

/**
 * Resolves a caller-supplied documentation path to a file inside `cwd`.
 *
 * The caller is untrusted and a commit follows the write, so anything git or a
 * hook runner could execute (`.git/config`, `.husky/pre-commit`) must be refused.
 */
export async function resolveDocPath(cwd, filePath) {
  const refuse = () => {
    throw new Error(`Refused doc path (need a .md, .mdx or .txt file inside the repository): ${filePath}`);
  };

  const root = await fs.realpath(cwd);
  const target = path.resolve(root, filePath);
  const isInside = candidate => {
    const relative = path.relative(root, candidate);
    return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };

  if (!isInside(target) || !DOC_EXTENSIONS.has(path.extname(target).toLowerCase())) refuse();

  // Windows treats ".git.", ".git " and "git~1" as ".git"; ':' opens an NTFS stream.
  for (const segment of path.relative(root, target).split(path.sep)) {
    const name = segment.toLowerCase().replace(/[. ]+$/, '');
    if (name === '.git' || /^git~\d+$/.test(name) || segment.includes(':')) refuse();
  }

  // A symlink or junction inside the repository must not lead outside it.
  let existing = target;
  while (existing !== root) {
    try {
      if (!isInside(await fs.realpath(existing))) refuse();
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      existing = path.dirname(existing);
    }
  }

  return target;
}
