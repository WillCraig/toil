import { z } from 'zod';
import { ToilError } from '../../core/errors.js';
import { gitArea } from './area.js';
import { execOutput, requireRepo, runGit } from './runner.js';

/**
 * `git log`: recent commits as hash, author, date and subject. Fields are
 * split on the ASCII unit separator, a character that has waited since 1963
 * for a form to be filed in. With `files`, each commit also lists the paths it
 * changed (`--name-status`), its record opened by the record separator, the
 * unit separator's senior colleague, so a path can never be read as a commit.
 */

const SEP = '\x1F';
const RS = '\x1E';

/** How much `git log --files` reads: a whole history with its paths is far past the 1 MB the contract gives the plain log. */
export const LOG_FILES_MAX_BUFFER = 32 * 1024 * 1024;

/** One path a commit changed, by git's status letter: A, M, D or T. Rename detection is off (it costs a whole history's worth of comparisons), so a rename is a D and an A. */
export interface CommitFile {
  status: string;
  path: string;
}

export interface CommitEntry {
  hash: string;
  author: string;
  date: string;
  message: string;
  /** With `files` only: what the commit changed; a merge lists what it brought in against its first parent. */
  files?: CommitFile[];
}

/**
 * `git log -m --name-status` with a record separator before each commit. A merge
 * repeats its record once per parent (`-m`); the first, against the first parent,
 * is what the merge brought in, so later repeats are dropped.
 */
export function parseLogFiles(output: string): CommitEntry[] {
  const out: CommitEntry[] = [];
  const seen = new Set<string>();
  for (const record of output.split(RS)) {
    const lines = record.split(/\r?\n/);
    const head = lines[0] ?? '';
    if (!head.includes(SEP)) continue;
    const parts = head.split(SEP);
    const hash = parts[0] ?? '';
    if (seen.has(hash)) continue;
    seen.add(hash);
    const files: CommitFile[] = [];
    for (const line of lines.slice(1)) {
      if (!line.trim()) continue;
      const cols = line.split('\t');
      const status = (cols[0] ?? '').charAt(0);
      if (!status || cols.length < 2) continue;
      files.push({ status, path: cols[cols.length - 1]! });
    }
    out.push({ hash, author: parts[1] ?? '', date: parts[2] ?? '', message: parts[3] ?? '', files });
  }
  return out;
}

export function parseLog(output: string): CommitEntry[] {
  if (!output) return [];
  return output
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const parts = line.split(SEP);
      return { hash: parts[0] ?? '', author: parts[1] ?? '', date: parts[2] ?? '', message: parts[3] ?? '' };
    });
}

export const logCommand = gitArea.command({
  path: ['git', 'log'],
  kind: 'area-local',
  description: 'Show recent commits as JSON',
  toolDescription:
    'Recent commits of the git repository in the workspace, newest first: [{ hash, author, date (ISO 8601, author date), message (the subject line) }]. count defaults to 10; 0 is no commits, and a count that is not a non-negative number is refused; since takes anything git accepts ("2 weeks ago", 2024-01-31). files adds each commit\'s changed paths, files: [{ status (A added, M modified, D deleted, T type changed; a rename reads as a delete and an add), path }], a merge listing what it brought in against its first parent. Runs the git on PATH; a failing git is an error naming git\'s own message.',
  // Text, read with parseInt as the contract specifies ("5x" is 5). What parseInt cannot read, and a negative, are refused rather than read as no limit (#74 item 6).
  input: z.object({
    count: z.union([z.number(), z.string()]).optional().describe('Number of commits to show (default: "10")'),
    since: z.string().optional().describe('Show commits since date (e.g. "2 weeks ago")'),
    files: z.boolean().optional().describe('List the paths each commit changed'),
  }),
  writes: false,
  options: [
    { flags: '--count <n>', field: 'count', description: 'Number of commits to show (default: "10")' },
    { flags: '--since <date>', field: 'since', description: 'Show commits since date (e.g. "2 weeks ago")' },
    { flags: '--files', field: 'files', description: 'List the paths each commit changed' },
  ],
  examples: [{}, { count: '5', since: '2 weeks ago' }, { since: '2026-09-01', files: true }],
  run: async (input, ctx) => {
    await requireRepo(ctx);
    const count = parseInt(String(input.count ?? '10'), 10);
    if (Number.isNaN(count) || count < 0) {
      throw new ToilError('INVALID_INPUT', `--count ${JSON.stringify(input.count)} isn't a number of commits.`, {
        fix: 'Pass a non-negative whole number such as 10, 0 for no commits, or omit --count for the default of 10.',
      });
    }
    const options = input.files ? [`--format=${RS}%H${SEP}%an${SEP}%aI${SEP}%s`, '--name-status', '-m', '--no-renames'] : [`--format=%H${SEP}%an${SEP}%aI${SEP}%s`];
    // Always passed, 0 included: `git log -n0` is no commits, as it says.
    options.push(`-n${count}`);
    if (input.since) options.push(`--since=${input.since}`);
    const result = await runGit(ctx, { subcommand: 'log', options });
    return input.files ? parseLogFiles(execOutput('git log --files', result, LOG_FILES_MAX_BUFFER)) : parseLog(execOutput('git log', result));
  },
});

export const logCommands = [logCommand];
