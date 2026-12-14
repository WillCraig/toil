import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { gitArea } from './area.js';
import { execOutput, requireRepo, runGit } from './runner.js';

/**
 * `git diff`, parsed into files and hunks. Parsing stops after 5,000 lines of
 * git's output, at which point the diff is declared truncated, which is
 * further than most change reviews get. The command forces `a/` and `b/`
 * prefixes however the repository configures diff prefixes, so a path is
 * read the same way in every clone.
 */

const DIFF_LINE_LIMIT = 5000;

/** Core refuses any git output past 64 MB; a diff is read to that cap and then truncated by lines, not failed at 1 MB (#74 item 4). */
export const DIFF_MAX_BUFFER = 64 * 1024 * 1024;

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: string[];
}

export interface DiffFile {
  path: string;
  binary: boolean;
  truncated: boolean;
  hunks: DiffHunk[];
}

export interface DiffResult {
  files: DiffFile[];
  truncated: boolean;
}

function parseHunkHeader(header: string): Omit<DiffHunk, 'lines'> {
  const match = header.match(/@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
  if (!match) return { oldStart: 0, oldCount: 0, newStart: 0, newCount: 0 };
  return {
    oldStart: parseInt(match[1]!, 10),
    oldCount: parseInt(match[2] ?? '1', 10),
    newStart: parseInt(match[3]!, 10),
    newCount: parseInt(match[4] ?? '1', 10),
  };
}

/**
 * A path git quotes C-style (`"caf\303\251.txt"`): octal escapes are UTF-8
 * bytes, the rest are literal. An unquoted path is itself.
 */
function unquoteGitPath(value: string): string {
  if (!value.startsWith('"')) return value;
  const bytes: number[] = [];
  for (let i = 1; i < value.length; i++) {
    const ch = value[i]!;
    if (ch === '"') break;
    if (ch !== '\\') {
      const cp = value.codePointAt(i)!;
      bytes.push(...Buffer.from(String.fromCodePoint(cp), 'utf8'));
      if (cp > 0xffff) i++;
      continue;
    }
    const next = value[++i] ?? '';
    if (next >= '0' && next <= '7') {
      let octal = next;
      while (octal.length < 3 && value[i + 1] !== undefined && value[i + 1]! >= '0' && value[i + 1]! <= '7') octal += value[++i];
      bytes.push(parseInt(octal, 8));
    } else if (next === 'n') bytes.push(10);
    else if (next === 't') bytes.push(9);
    else if (next === 'r') bytes.push(13);
    else if (next === 'a') bytes.push(7);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next === 'v') bytes.push(11);
    else bytes.push(...Buffer.from(next, 'utf8'));
  }
  return Buffer.from(bytes).toString('utf8');
}

/** The quoted token starting at `start`, and where it ends. */
function readQuotedToken(text: string, start: number): { value: string; end: number } {
  let i = start + 1;
  for (; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '"') break;
  }
  return { value: unquoteGitPath(text.slice(start, i + 1)), end: i + 1 };
}

/** A diff path with its `a/` or `b/` prefix taken off; `/dev/null` is itself. */
function stripDiffPrefix(path: string): string {
  return path.startsWith('a/') || path.startsWith('b/') ? path.slice(2) : path;
}

/**
 * The destination path from a `diff --git` header. The destination is the
 * new path a rename reports. A quoted side ends at its closing quote; an
 * unquoted side may hold spaces, even ` b/` itself, so where the sides are
 * the same path the split that makes them equal is the split git made, and
 * `rename to` / `+++` lines that follow settle the rest. This replaces a
 * single greedy match that returned the whole header for a quoted path and
 * mis-split one containing ` b/` (#74 item 5, confirmed against real git
 * under `diff.noprefix`, `diff.mnemonicPrefix` and a quoted rename; the
 * command's forced prefixes keep repository config out of it).
 */
function headerPath(line: string): string {
  const rest = line.slice('diff --git '.length);
  if (rest.startsWith('"')) {
    const first = readQuotedToken(rest, 0);
    const remainder = rest.slice(first.end).replace(/^ /, '');
    if (!remainder) return stripDiffPrefix(first.value);
    return stripDiffPrefix(remainder.startsWith('"') ? readQuotedToken(remainder, 0).value : remainder);
  }
  const quoteAt = rest.lastIndexOf(' "');
  if (quoteAt !== -1) {
    const token = readQuotedToken(rest, quoteAt + 1);
    if (token.end === rest.length) return stripDiffPrefix(token.value);
  }
  let firstDestination: string | undefined;
  for (let at = rest.indexOf(' b/'); at !== -1; at = rest.indexOf(' b/', at + 1)) {
    const source = stripDiffPrefix(rest.slice(0, at));
    const destination = rest.slice(at + 3);
    firstDestination ??= destination;
    if (source === destination) return destination;
  }
  if (firstDestination !== undefined) return firstDestination;
  for (let at = rest.indexOf(' '); at !== -1; at = rest.indexOf(' ', at + 1)) {
    const destination = rest.slice(at + 1);
    firstDestination ??= destination;
    if (rest.slice(0, at) === destination) return destination;
  }
  return firstDestination ?? rest;
}

/** The path from a `Binary files <src> and <dst> differ` line: the destination, or the source for a deletion. */
function binaryPath(line: string): string {
  let rest = line.slice('Binary files '.length);
  if (rest.endsWith(' differ')) rest = rest.slice(0, -' differ'.length);
  let source: string;
  let destination: string;
  if (rest.startsWith('"')) {
    const first = readQuotedToken(rest, 0);
    source = first.value;
    const remainder = rest.slice(first.end).replace(/^ and /, '');
    destination = remainder.startsWith('"') ? readQuotedToken(remainder, 0).value : remainder;
  } else {
    const at = rest.indexOf(' and ');
    source = at === -1 ? rest : rest.slice(0, at);
    destination = at === -1 ? rest : rest.slice(at + ' and '.length);
    for (let split = rest.indexOf(' and ', at + 1); split !== -1; split = rest.indexOf(' and ', split + 1)) {
      if (stripDiffPrefix(source) === stripDiffPrefix(destination)) break;
      const candidateSource = rest.slice(0, split);
      const candidateDestination = rest.slice(split + ' and '.length);
      if (stripDiffPrefix(candidateSource) === stripDiffPrefix(candidateDestination)) {
        source = candidateSource;
        destination = candidateDestination;
        break;
      }
    }
  }
  const target = stripDiffPrefix(destination);
  return target === '/dev/null' ? stripDiffPrefix(source) : target;
}

/**
 * Files and hunks, line for line. Inside a hunk only `+`, `-` and space
 * lines are kept, which drops `\ No newline at end of file`. The path is
 * settled by the lines git prints after the header, in the order it prints
 * them: `rename to` names a rename's new path, `+++` the destination of a
 * change (a deletion's `/dev/null` leaves the `---` source), and a binary
 * line the file on either side. Before any of those, the header's own
 * destination stands, which is all a mode-only change has.
 */
export function parseDiff(rawDiff: string): DiffResult {
  const files: DiffFile[] = [];
  let truncated = false;
  let lineCount = 0;
  let currentFile: DiffFile | null = null;
  let currentHunk: DiffHunk | null = null;
  let sourcePath: string | null = null;

  for (const line of rawDiff.split('\n')) {
    lineCount++;
    if (lineCount > DIFF_LINE_LIMIT) {
      truncated = true;
      if (currentFile) currentFile.truncated = true;
      break;
    }
    if (line.startsWith('diff --git ')) {
      if (currentHunk && currentFile) currentFile.hunks.push(currentHunk);
      currentHunk = null;
      sourcePath = null;
      if (currentFile) files.push(currentFile);
      currentFile = { path: headerPath(line), binary: false, truncated: false, hunks: [] };
      continue;
    }
    if (!currentFile) continue;
    if (line.startsWith('Binary files')) {
      currentFile.binary = true;
      currentFile.path = binaryPath(line);
      continue;
    }
    if (!currentHunk && line.startsWith('rename to ')) {
      currentFile.path = unquoteGitPath(line.slice('rename to '.length));
      continue;
    }
    if (!currentHunk && (line.startsWith('--- ') || line.startsWith('+++ '))) {
      // Git ends a path holding a space with a tab on these two lines.
      const value = unquoteGitPath(line.slice(4).replace(/\t$/, ''));
      if (line.startsWith('--- ')) {
        if (value !== '/dev/null') sourcePath = stripDiffPrefix(value);
      } else if (value !== '/dev/null') {
        currentFile.path = stripDiffPrefix(value);
      } else if (sourcePath !== null) {
        currentFile.path = sourcePath;
      }
      continue;
    }
    if (line.startsWith('@@ ')) {
      if (currentHunk) currentFile.hunks.push(currentHunk);
      currentHunk = { ...parseHunkHeader(line), lines: [] };
      continue;
    }
    if (currentHunk && (line.startsWith('+') || line.startsWith('-') || line.startsWith(' '))) currentHunk.lines.push(line);
  }
  if (currentHunk && currentFile) currentFile.hunks.push(currentHunk);
  if (currentFile) files.push(currentFile);
  return { files, truncated };
}

const comparable = (path: string) => {
  const forward = path.replace(/\\/g, '/').replace(/\/+$/, '');
  return process.platform === 'win32' ? forward.toLowerCase() : forward;
};

/**
 * `--file` as the contract specifies it: relative to the repository root,
 * where git runs. toil runs git in the workspace, so from a folder below
 * the root a relative path gets git's `:(top)` magic to keep that meaning.
 */
export function rootRelativePathspec(file: string, root: string, workspace: string | undefined): string {
  if (workspace === undefined || isAbsolute(file) || comparable(workspace) === comparable(root)) return file;
  return `:(top)${file}`;
}

export const diffCommand = gitArea.command({
  path: ['git', 'diff'],
  kind: 'area-local',
  description: 'Show diff as structured JSON',
  toolDescription:
    'The uncommitted changes in the git repository in the workspace (working tree against the index, or the index against HEAD with staged), parsed: { files: [{ path, binary, truncated, hunks: [{ oldStart, oldCount, newStart, newCount, lines }] }], truncated }. Optionally one file, relative to the repository root. Parsing stops after 5,000 lines of output. Runs the git on PATH; a failing git is an error naming git\'s own message.',
  input: z.object({
    staged: z.boolean().optional().describe('Show staged changes only'),
    path: z.string().optional().describe('Limit diff to a specific file'),
  }),
  writes: false,
  options: [
    { flags: '--staged', field: 'staged', description: 'Show staged changes only' },
    { flags: '--path <path>', field: 'path', description: 'Limit diff to a specific file', deprecated: ['--file <path>'] },
  ],
  examples: [{}, { staged: true, path: 'src/retry.ts' }],
  run: async (input, ctx) => {
    const repo = await requireRepo(ctx);
    const command = ['git diff', ...(input.staged ? ['--staged'] : []), ...(input.path ? ['--', input.path] : [])].join(' ');
    const call = {
      subcommand: 'diff' as const,
      // Forced prefixes, as util secrets scan passes them: the header reads the same under diff.noprefix and diff.mnemonicPrefix.
      options: [...(input.staged ? ['--staged'] : []), '--src-prefix=a/', '--dst-prefix=b/'],
      ...(input.path ? { paths: [rootRelativePathspec(input.path, repo.root, ctx.files.workspace)] } : {}),
    };
    const raw = execOutput(command, await runGit(ctx, call), DIFF_MAX_BUFFER);
    return raw ? parseDiff(raw) : { files: [], truncated: false };
  },
});

export const diffCommands = [diffCommand];
