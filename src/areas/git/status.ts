import { z } from 'zod';
import { gitArea } from './area.js';
import { execOutput, requireRepo, runGit } from './runner.js';

/**
 * `git status`: the working tree as three lists, from `git status
 * --porcelain -z`. The `-z` form is the one git documents for machines:
 * entries end at NUL instead of a newline, paths are never quoted, and a
 * rename's destination is the entry, its source the field after it. A file
 * can be both staged and unstaged, much like a request that is both approved
 * and pending review.
 */

export interface GitStatusResult {
  staged: string[];
  unstaged: string[];
  untracked: string[];
}

/**
 * Columns X and Y, then the path from column 3, one NUL-separated field at a
 * time. A rename or copy (R or C in either column) reports its new path and
 * consumes the next field, the old path, which no list names: the diff a
 * caller checks the staged list against shows the new path. Paths are
 * exactly as git printed them, spaces, non-ASCII and all (#74 items 1 and 2,
 * confirmed against a real clone: the old newline form, trimmed whole,
 * misclassified the first unstaged file, kept renames as `old -> new` and
 * kept git's quoting).
 */
export function parseStatus(output: string): GitStatusResult {
  const staged: string[] = [];
  const unstaged: string[] = [];
  const untracked: string[] = [];
  if (!output) return { staged, unstaged, untracked };
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const entry = fields[i]!;
    if (!entry) continue;
    const x = entry[0]!;
    const y = entry[1]!;
    const file = entry.slice(3);
    if (!file) continue;
    // A rename's second field is its source path, with no status of its own.
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') i++;
    if (x === '?' && y === '?') {
      untracked.push(file);
    } else {
      if (x !== ' ' && x !== '?') staged.push(file);
      if (y !== ' ' && y !== '?') unstaged.push(file);
    }
  }
  return { staged, unstaged, untracked };
}

export const statusCommand = gitArea.command({
  path: ['git', 'status'],
  kind: 'area-local',
  description: 'Show staged, unstaged, and untracked files as JSON',
  toolDescription:
    'The working tree of the git repository in the workspace, from git status --porcelain -z: { staged, unstaged, untracked }, each a list of paths relative to the repository root, exactly as git names them. A file with staged and unstaged changes is in both. A rename is listed by its new path. Runs the git on PATH.',
  input: z.object({}),
  writes: false,
  examples: [{}],
  run: async (_input, ctx) => {
    await requireRepo(ctx);
    return parseStatus(execOutput('git status --porcelain -z', await runGit(ctx, { subcommand: 'status', options: ['--porcelain', '-z'] })));
  },
});

export const statusCommands = [statusCommand];
