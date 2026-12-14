// A test, never shipped: it builds a scratch repository with the real git to check the parsers against it.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { execute } from '../../core/run.js';
import { ToilError } from '../../core/errors.js';
import { createGitRunner, findGit, gitArgv, type GitCall, type GitResult, type GitRunner } from '../../core/git.js';
import type { GitContext } from '../../core/git-repo.js';
import type { AnyCommand } from '../../core/command.js';
import { testContext } from '../../../test/harness/context.js';
import { BRANCHES, DIFF, LOG, NUMSTAT, STATUS } from '../../../test/fixtures/git.fixture.js';
import { commands } from './index.js';
import { parseBranches } from './branch.js';
import { parseDiff, rootRelativePathspec } from './diff.js';
import { normalizeGitDate, parseReport, reportRange } from './report.js';
import { parseStatus } from './status.js';
import { execOutput } from './runner.js';

/**
 * The git area against a fake git that records every call, pinning the
 * behaviour the contract specifies, item by item from #74, then once against the real
 * binary. Two witnesses, as the procedure requires.
 */
const cmd = (name: string) => commands.find((c) => c.path.join(' ') === `git ${name}`)! as AnyCommand;
const REPO: GitContext = { root: '/work', branch: 'feature/retries', remotes: [] };

/** A git that records each call and answers from `answer`. */
function fakeGit(answer: (call: GitCall) => GitResult | Promise<GitResult>): GitRunner & { calls: GitCall[] } {
  const calls: GitCall[] = [];
  // gitArgv first, as the real runner does, so a call core would refuse is refused here too.
  return { calls, run: async (call) => (gitArgv(call), calls.push(call), answer(call)) };
}
const ok = (stdout: string): GitResult => ({ exitCode: 0, stdout, stderr: '' });
const failed = (stderr: string): GitResult => ({ exitCode: 128, stdout: '', stderr });

async function run(name: string, input: Record<string, unknown>, git: GitRunner, options: { repo?: GitContext | null } = {}) {
  const repo = options.repo === null ? undefined : (options.repo ?? REPO);
  const t = testContext({ git, ...(repo ? { repo } : {}) });
  return { ...t, envelope: await execute(cmd(name), input, t.context) };
}

const notFound = () => {
  throw new ToilError('GIT_NOT_FOUND', "git isn't on PATH, and toil git diff needs it.", { fix: 'Install git.' });
};

describe('every git command', () => {
  it('needs no connection or config, and reads only', () => {
    expect(commands.map((c) => c.path.join(' '))).toEqual(['git status', 'git diff', 'git log', 'git branch', 'git report']);
    for (const c of commands) {
      expect(c.kind).toBe('area-local');
      expect(c.writes).toBe(false);
    }
  });

  it.each(['status', 'diff', 'log', 'branch', 'report'])('%s outside a repository is "Not a git repository", once git is known to be there', async (name) => {
    const git = fakeGit(() => ok('git version 2.49.0'));
    const { envelope } = await run(name, {}, git, { repo: null });
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: 'Not a git repository', fix: 'Run it inside a git clone, or point --workspace at one.' } });
    expect(git.calls).toEqual([{ subcommand: 'version' }]);
  });

  it('outside a repository with no git, is GIT_NOT_FOUND: no git outranks no repository', async () => {
    const { envelope } = await run('status', {}, fakeGit(notFound), { repo: null });
    expect(envelope).toMatchObject({ ok: false, error: { code: 'GIT_NOT_FOUND' } });
  });

  it.each(['status', 'diff', 'log', 'branch', 'report'])('%s with no git on PATH is GIT_NOT_FOUND, never an empty result', async (name) => {
    const { envelope } = await run(name, {}, fakeGit(notFound));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'GIT_NOT_FOUND' } });
  });
});

describe('git status', () => {
  it('runs git status --porcelain -z and splits it into staged, unstaged and untracked', async () => {
    const git = fakeGit(() => ok(STATUS));
    const { envelope } = await run('status', {}, git);
    expect(git.calls).toEqual([{ subcommand: 'status', options: ['--porcelain', '-z'] }]);
    // The first field keeps its leading space, so src/retry.ts is unstaged, whole (#74 item 1).
    expect(envelope.data).toEqual({ staged: ['README.md', 'src/client.ts'], unstaged: ['src/retry.ts', 'src/client.ts'], untracked: ['notes.txt'] });
  });

  it('fixes #74 item 1: the output trim keeps the first field\'s leading space', () => {
    const raw = execOutput('git status --porcelain -z', ok(' M .claude/launch.json\0 M b.txt\0'));
    expect(raw.startsWith(' M .claude/launch.json')).toBe(true);
    expect(parseStatus(raw)).toEqual({ staged: [], unstaged: ['.claude/launch.json', 'b.txt'], untracked: [] });
  });

  it('fixes #74 item 2: a rename reports its new path and a non-ASCII path its real name', () => {
    expect(parseStatus('R  b c.txt\0a.txt\0?? café.txt\0')).toEqual({ staged: ['b c.txt'], unstaged: [], untracked: ['café.txt'] });
  });

  it("fails with git's own message when git does", async () => {
    const { envelope } = await run('status', {}, fakeGit(() => failed('fatal: not a git repository (or any of the parent directories): .git\n')));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: 'Command failed: git status --porcelain -z\nfatal: not a git repository (or any of the parent directories): .git' } });
  });

  it("fails past execSync's 1 MB, as specified (execSync's ENOBUFS)", async () => {
    const { envelope } = await run('status', {}, fakeGit(() => ok(`?? ${'x'.repeat(1024 * 1024)}`)));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: expect.stringContaining('printed more than 1 MB') } });
  });
});

describe('git diff', () => {
  it('parses files and hunks, dropping headers and "\\ No newline", and marks binaries', async () => {
    const git = fakeGit(() => ok(DIFF));
    const { envelope } = await run('diff', {}, git);
    expect(git.calls).toEqual([{ subcommand: 'diff', options: ['--src-prefix=a/', '--dst-prefix=b/'] }]);
    expect(envelope.data).toEqual({
      files: [
        {
          path: 'src/retry.ts',
          binary: false,
          truncated: false,
          hunks: [{ oldStart: 1, oldCount: 3, newStart: 1, newCount: 4, lines: [' export const MAX_RETRIES = 3;', '-export const BACKOFF_MS = 100;', '+export const BACKOFF_MS = 250;', '+export const JITTER = true;', ' export default MAX_RETRIES;'] }],
        },
        { path: 'logo.png', binary: true, truncated: false, hunks: [] },
      ],
      truncated: false,
    });
  });

  it('passes --staged and the file as one pathspec after --, with no shell', async () => {
    const git = fakeGit(() => ok(''));
    const { envelope } = await run('diff', { staged: true, path: 'my file.txt' }, git);
    expect(git.calls).toEqual([{ subcommand: 'diff', options: ['--staged', '--src-prefix=a/', '--dst-prefix=b/'], paths: ['my file.txt'] }]);
    expect(envelope.data).toEqual({ files: [], truncated: false });
  });

  it('keeps --file relative to the repository root when the workspace is a folder below it', () => {
    expect(rootRelativePathspec('src/a.ts', '/work', '/work')).toBe('src/a.ts');
    expect(rootRelativePathspec('src/a.ts', '/work', '/work/')).toBe('src/a.ts');
    // Case folds only on Windows, where C:/Work and C:/work are the same folder.
    expect(rootRelativePathspec('src/a.ts', 'C:/Work', 'C:/work/')).toBe(process.platform === 'win32' ? 'src/a.ts' : ':(top)src/a.ts');
    expect(rootRelativePathspec('src/a.ts', '/work', '/work/packages/api')).toBe(':(top)src/a.ts');
    expect(rootRelativePathspec('/work/src/a.ts', '/work', '/work/packages')).toBe('/work/src/a.ts');
  });

  it('counts default to 1 and an unreadable hunk header is all zeros', () => {
    const out = parseDiff('diff --git a/x b/x\n@@ -3 +4 @@\n+y\n@@ bogus @@\n-z');
    expect(out.files[0]!.hunks.map(({ lines: _, ...h }) => h)).toEqual([
      { oldStart: 3, oldCount: 1, newStart: 4, newCount: 1 },
      { oldStart: 0, oldCount: 0, newStart: 0, newCount: 0 },
    ]);
  });

  it('stops after 5,000 lines and marks the diff and the open file truncated', () => {
    const raw = ['diff --git a/big b/big', '@@ -1,6000 +1,6000 @@', ...Array.from({ length: 6000 }, (_, i) => `+${i}`)].join('\n');
    const out = parseDiff(raw);
    expect(out.truncated).toBe(true);
    expect(out.files[0]!.truncated).toBe(true);
    expect(out.files[0]!.hunks[0]!.lines).toHaveLength(4998);
  });

  it('fixes #74 item 4: a diff past 1 MB is read and truncated at 5,000 lines', async () => {
    const raw = ['diff --git a/big b/big', '@@ -1,6000 +1,6000 @@', ...Array.from({ length: 6000 }, (_, i) => `+${i}${'y'.repeat(200)}`)].join('\n');
    expect(raw.length).toBeGreaterThan(1024 * 1024);
    const { envelope } = await run('diff', {}, fakeGit(() => ok(raw)));
    expect(envelope.ok).toBe(true);
    expect((envelope.data as { truncated: boolean }).truncated).toBe(true);
    expect((envelope.data as { files: Array<{ path: string; truncated: boolean }> }).files).toMatchObject([{ path: 'big', truncated: true }]);
  });

  it('fixes #74 item 5: quoted, noprefix, " b/" and renamed paths come out as real paths', () => {
    expect(parseDiff('diff --git "a/my file" "b/my file"').files[0]!.path).toBe('my file');
    expect(parseDiff('diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"').files[0]!.path).toBe('café.txt');
    expect(parseDiff('diff --git a/plain.txt "b/caf\\303\\251.txt"').files[0]!.path).toBe('café.txt');
    // A noprefix header, as diff.noprefix=true prints it: `rename to` settles the new path.
    expect(parseDiff(['diff --git src/old.txt src/new.txt', 'similarity index 100%', 'rename from src/old.txt', 'rename to src/new.txt'].join('\n')).files[0]!.path).toBe('src/new.txt');
    // A path holding ` b/` itself: the `+++` line, tab and all, names it exactly.
    expect(parseDiff(['diff --git a/x b/y.txt b/x b/y.txt', '--- /dev/null', '+++ b/x b/y.txt\t', '@@ -0,0 +1 @@', '+a'].join('\n')).files[0]!.path).toBe('x b/y.txt');
    // A rename reports its new path, never the old one.
    expect(parseDiff(['diff --git a/old.txt b/new.txt', 'similarity index 90%', 'rename from "caf\\303\\251-old.txt"', 'rename to café-new.txt'].join('\n')).files[0]!.path).toBe('café-new.txt');
  });

  it("fails with git's own message when git does (#74 item 3 fixed)", async () => {
    const { envelope } = await run('diff', { path: 'nope' }, fakeGit(() => failed('fatal: bad revision')));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: expect.stringContaining('fatal: bad revision') } });
  });
});

describe('git log', () => {
  const FORMAT = '--format=%H\x1F%an\x1F%aI\x1F%s';

  it('asks for 10 commits by default and splits each on the unit separator', async () => {
    const git = fakeGit(() => ok(LOG));
    const { envelope } = await run('log', {}, git);
    expect(git.calls).toEqual([{ subcommand: 'log', options: [FORMAT, '-n10'] }]);
    expect(envelope.data).toEqual([
      { hash: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', author: 'Ada Lovelace', date: '2026-09-29T10:15:00+02:00', message: 'Raise the retry backoff' },
      { hash: '0f9e8d7c6b5a49382716f5e4d3c2b1a098765432', author: 'Grace Hopper', date: '2026-09-21T23:30:00-04:00', message: 'Add jitter, with a comma, to retries' },
    ]);
  });

  it('passes --count with parseInt and --since as git takes it', async () => {
    const git = fakeGit(() => ok(''));
    await run('log', { count: '5x', since: '2 weeks ago' }, git);
    expect(git.calls[0]!.options).toEqual([FORMAT, '-n5', '--since=2 weeks ago']);
  });

  it('fixes #74 item 6: --count 0 passes -n0, so it is no commits', async () => {
    const git = fakeGit(() => ok(''));
    const { envelope } = await run('log', { count: '0' }, git);
    expect(git.calls[0]!.options).toEqual([FORMAT, '-n0']);
    expect(envelope).toMatchObject({ ok: true, data: [] });
  });

  it.each(['abc', '', '-1'])('fixes #74 item 6: --count %j is refused before git runs', async (count) => {
    const git = fakeGit(() => ok(''));
    const { envelope } = await run('log', { count }, git);
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: `--count ${JSON.stringify(count)} isn't a number of commits.` } });
    expect(git.calls).toEqual([]);
  });

  it("fails with git's own message when git fails or prints more than 1 MB (#74 item 6 fixed)", async () => {
    expect((await run('log', { since: 'whenever' }, fakeGit(() => failed('fatal: bad date')))).envelope).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT', message: expect.stringContaining('fatal: bad date') },
    });
    expect((await run('log', {}, fakeGit(() => ok('x'.repeat(1024 * 1024 + 1))))).envelope).toMatchObject({
      ok: false,
      error: { code: 'INVALID_INPUT', message: expect.stringContaining('printed more than 1 MB') },
    });
  });

  it('lets a cancel through rather than reading it as an empty history', async () => {
    const reason = new ToilError('CANCELLED', 'Cancelled.');
    const { envelope } = await run('log', {}, fakeGit(() => Promise.reject(reason)));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'CANCELLED' } });
  });
});

describe('git branch', () => {
  it('runs git branch -a and splits local from remote', async () => {
    const git = fakeGit(() => ok(BRANCHES));
    const { envelope } = await run('branch', {}, git);
    expect(git.calls).toEqual([{ subcommand: 'branch', options: ['-a'] }]);
    // The remote HEAD symref is an alias for origin/main, listed beside it, so it is not a branch of its own.
    expect(envelope.data).toEqual({ current: 'feature/retries', local: ['feature/retries', 'main'], remote: ['origin/main'] });
  });

  it('fixes #74 item 7: worktree markers are stripped, detached HEAD is HEAD and no branch, a remote HEAD alias is dropped', () => {
    expect(parseBranches('* (HEAD detached at abc1234)\n+ feature/x\n  main')).toEqual({ current: 'HEAD', local: ['feature/x', 'main'], remote: [] });
    expect(parseBranches('* main\n+ feature/x\n  remotes/origin/HEAD -> origin/main\n  remotes/origin/main')).toEqual({ current: 'main', local: ['main', 'feature/x'], remote: ['origin/main'] });
  });

  it('fails when git does', async () => {
    const { envelope } = await run('branch', {}, fakeGit(() => failed('fatal: broken')));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: 'Command failed: git branch -a\nfatal: broken' } });
  });
});

describe('git report', () => {
  const FORMAT = '--format=__TOIL_COMMIT__%H\t%an\t%aI\t%s';

  it('reports the current branch from git log --numstat, by week and by author', async () => {
    const git = fakeGit(() => ok(NUMSTAT));
    const { envelope } = await run('report', {}, git);
    expect(git.calls).toEqual([{ subcommand: 'log', options: [FORMAT, '--numstat'] }]);
    const ada = { author: 'Ada Lovelace', commitCount: 1, insertions: 2, deletions: 1, netLines: 1, filesChanged: 2 };
    const grace = { author: 'Grace Hopper', commitCount: 1, insertions: 10, deletions: 0, netLines: 10, filesChanged: 1 };
    expect(envelope.data).toEqual({
      branch: 'feature/retries',
      since: null,
      until: null,
      commits: [
        { hash: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', author: 'Ada Lovelace', date: '2026-09-29T10:15:00+02:00', message: 'Raise the retry backoff', ...{ filesChanged: 2, insertions: 2, deletions: 1, netLines: 1 } },
        { hash: '0f9e8d7c6b5a49382716f5e4d3c2b1a098765432', author: 'Grace Hopper', date: '2026-09-21T23:30:00-04:00', message: 'Add jitter, with a comma, to retries', ...{ filesChanged: 1, insertions: 10, deletions: 0, netLines: 10 } },
      ],
      // Grace's commit is Monday by its author's date (2026-09-21), so it sits in that week (#74 item 10).
      weeks: [
        { week: '2026-W39', weekStart: '2026-09-21', weekEnd: '2026-09-27', authors: [grace], summary: { commitCount: 1, totalInsertions: 10, totalDeletions: 0, totalNetLines: 10, totalFilesChanged: 1 } },
        { week: '2026-W40', weekStart: '2026-09-28', weekEnd: '2026-10-04', authors: [ada], summary: { commitCount: 1, totalInsertions: 2, totalDeletions: 1, totalNetLines: 1, totalFilesChanged: 2 } },
      ],
      byAuthor: [ada, grace],
      summary: { commitCount: 2, totalInsertions: 12, totalDeletions: 1, totalNetLines: 11, totalFilesChanged: 3 },
    });
  });

  it('fixes #74 item 10: a commit at 23:30 on a Sunday in -04:00 is bucketed by its author date, which is that Sunday', () => {
    const report = parseReport(`__TOIL_COMMIT__h\ta\t2026-09-20T23:30:00-04:00\tm`, 'b', {});
    expect(report.weeks.map((w) => w.weekStart)).toEqual(['2026-09-14']);
    expect(report.commits[0]!.date).toBe('2026-09-20T23:30:00-04:00');
  });

  it('sends plain dates widened a day past each calendar bound, and the range after --end-of-options', async () => {
    const git = fakeGit(() => ok(''));
    await run('report', { branch: 'feature/retries', base: 'main', since: '2026-09-01', until: '2 days ago' }, git);
    expect(git.calls).toEqual([{ subcommand: 'log', options: [FORMAT, '--numstat', '--since=2026-08-31T00:00:00+00:00', '--until=2 days ago'], revisions: ['main..feature/retries'] }]);
  });

  it('builds base..branch, base..HEAD, branch, or nothing', () => {
    expect(reportRange({ base: 'main', branch: 'x' })).toEqual(['main..x']);
    expect(reportRange({ base: 'main' })).toEqual(['main..HEAD']);
    expect(reportRange({ branch: 'x' })).toEqual(['x']);
    expect(reportRange({})).toEqual([]);
  });

  it('fixes #74 item 8: a plain --until includes its whole day, and --since starts a day early for the author-date filter', () => {
    expect(normalizeGitDate('2026-09-30')).toBe('2026-09-29T00:00:00+00:00');
    expect(normalizeGitDate('2026-09-30', 'until')).toBe('2026-10-02T00:00:00+00:00');
    expect(normalizeGitDate('2026-09-30T12:00:00Z')).toBe('2026-09-30T12:00:00Z');
    expect(normalizeGitDate('2026-09-30T12:00:00Z', 'until')).toBe('2026-09-30T12:00:00Z');
    expect(normalizeGitDate('2026-13-45', 'until')).toBe('2026-13-45T00:00:00+00:00');
  });

  it('filters absolute dates again by author date, and leaves relative ones to git', () => {
    const raw = ['__TOIL_COMMIT__1\ta\t2026-08-31T23:00:00+00:00\tm', '__TOIL_COMMIT__2\ta\t2026-09-01T00:00:00+00:00\tm', '__TOIL_COMMIT__3\ta\t2026-10-01T00:00:00+00:00\tm'].join('\n');
    expect(parseReport(raw, 'b', { since: '2026-09-01', until: '2026-09-30' }).commits.map((c) => c.hash)).toEqual(['2']);
    expect(parseReport(raw, 'b', { since: '2 weeks ago' }).commits).toHaveLength(3);
  });

  it('names the branch HEAD when the current one has no commits, and keeps --branch as given', async () => {
    expect((await run('report', {}, fakeGit(() => ok('')), { repo: { ...REPO, branch: 'unknown' } })).envelope.data).toMatchObject({ branch: 'HEAD', commits: [] });
    expect((await run('report', { branch: 'main' }, fakeGit(() => ok('')))).envelope.data).toMatchObject({ branch: 'main' });
  });

  it("fixes #74 item 9: a git failure is an error naming git's message, not an empty report", async () => {
    const { envelope } = await run('report', { branch: 'does-not-exist' }, fakeGit(() => failed("fatal: ambiguous argument 'does-not-exist'")));
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: expect.stringContaining('does-not-exist') } });
  });

  it('refuses a branch that would read as a git option, before running git', async () => {
    const git = fakeGit(() => ok(''));
    const { envelope } = await run('report', { branch: '--output=/tmp/x' }, git);
    expect(envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: '"--output=/tmp/x" isn\'t a revision.' } });
    expect(git.calls).toEqual([]);
  });

  it('writes --csv to the --out file, one row per week and author then TOTAL, and adds its path', async () => {
    const { envelope, files } = await run('report', { csv: true, out: 'report.csv' }, fakeGit(() => ok(NUMSTAT)));
    expect(envelope).toMatchObject({ ok: true, data: { file: '/work/report.csv', summary: { commitCount: 2 } } });
    expect(new TextDecoder().decode(files.written['/work/report.csv'])).toBe(
      [
        'week,week_start,author,commits,insertions,deletions,net_lines,files_changed',
        '2026-W39,2026-09-21,Grace Hopper,1,10,0,10,1',
        '2026-W40,2026-09-28,Ada Lovelace,1,2,1,1,2',
        'TOTAL,,,2,12,1,11,3',
        '',
      ].join('\n'),
    );
  });

  it('quotes an author with a comma or a quote in the CSV', async () => {
    const { files } = await run('report', { csv: true, out: 'r.csv' }, fakeGit(() => ok('__TOIL_COMMIT__h\tLovelace, "Ada"\t2026-09-29T10:00:00Z\tm')));
    expect(new TextDecoder().decode(files.written['/work/r.csv'])).toContain('2026-W40,2026-09-28,"Lovelace, ""Ada""",1,0,0,0,0');
  });

  it.each([
    [{ csv: true }, '--csv writes the CSV to a file, and no --out <file> was given.'],
    [{ out: 'r.csv' }, "--out names the CSV file, but --csv wasn't given."],
  ])('refuses %j before running git', async (input, message) => {
    const git = fakeGit(() => ok(''));
    expect((await run('report', input, git)).envelope).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message } });
    expect(git.calls).toEqual([]);
  });
});

// Tests that spawn the real git get 30 s: each runs git several times.
const REAL_GIT_TIMEOUT_MS = 30_000;
// Only to find git, as core's own tests do; the commands themselves never see env.
// eslint-disable-next-line no-restricted-properties
const realGit = findGit({ env: process.env }).found;

describe.skipIf(!realGit)('against the real git (skipped where git is not installed)', () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'toil-git-area-')));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'home');
  const work = join(root, 'work');
  mkdirSync(home);
  mkdirSync(join(work, 'src'), { recursive: true });
  const env = { PATH: dirname(realGit!), HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args: string[]) =>
    execFileSync(realGit!, ['-c', 'user.name=Ada Lovelace', '-c', 'user.email=you@example.com', '-c', 'core.autocrlf=false', ...args], {
      cwd: work,
      env: { ...env, GIT_AUTHOR_DATE: '2026-09-29T10:15:00+02:00', GIT_COMMITTER_DATE: '2026-09-29T10:15:00+02:00' },
      encoding: 'utf8',
    });

  async function real(name: string, input: Record<string, unknown> = {}) {
    const t = testContext({ repo: { root: work.replace(/\\/g, '/'), branch: 'main', remotes: [] } });
    t.context.git = createGitRunner({ command: `git ${name}`, env, workspace: () => work, exclude: [work], home });
    return execute(cmd(name), input, t.context);
  }

  it('parses what git really prints for status, diff, log, branch and report', async () => {
    writeFileSync(join(home, '.gitconfig'), '');
    git('init', '-q', '-b', 'main');
    writeFileSync(join(work, 'a.txt'), 'one\ntwo\n');
    writeFileSync(join(work, 'src', 'my file.txt'), 'x\n');
    git('add', '.');
    git('commit', '-q', '-m', 'First, with a comma');
    writeFileSync(join(work, 'a.txt'), 'one\nTWO\n');
    writeFileSync(join(work, 'src', 'my file.txt'), 'y\n');
    git('add', 'src');
    writeFileSync(join(work, 'new.txt'), 'n\n');

    // " M a.txt" sorts first: unstaged, whole, and the staged path keeps its space and its first letter (#74 items 1 and 2).
    expect((await real('status')).data).toEqual({ staged: ['src/my file.txt'], unstaged: ['a.txt'], untracked: ['new.txt'] });
    const diff = (await real('diff')).data as { files: Array<{ path: string; hunks: Array<{ lines: string[] }> }> };
    expect(diff.files.map((f) => f.path)).toEqual(['a.txt']);
    expect(diff.files[0]!.hunks[0]!.lines).toEqual([' one', '-two', '+TWO']);
    // One pathspec, space and all, relative to the root; the memory workspace isn't the root, so it goes as :(top).
    expect(((await real('diff', { staged: true, path: 'src/my file.txt' })).data as { files: unknown[] }).files).toHaveLength(1);
    expect((await real('log')).data).toEqual([{ hash: expect.stringMatching(/^[0-9a-f]{40}$/), author: 'Ada Lovelace', date: '2026-09-29T10:15:00+02:00', message: 'First, with a comma' }]);
    expect((await real('branch')).data).toEqual({ current: 'main', local: ['main'], remote: [] });
    expect((await real('report', { since: '2026-09-01' })).data).toMatchObject({ branch: 'main', summary: { commitCount: 1, totalInsertions: 3, totalFilesChanged: 2 }, weeks: [{ week: '2026-W40' }] });
    // A misspelt branch is git's error, not an empty report (#74 item 9).
    expect(await real('report', { branch: 'nope' })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT', message: expect.stringContaining('nope') } });
  }, REAL_GIT_TIMEOUT_MS);

  it('lists the paths each commit changed with --files, and what a merge brought in against its first parent', async () => {
    git('commit', '-q', '-m', 'chore: second');
    git('checkout', '-q', '-b', 'SCRUM-12-feature');
    writeFileSync(join(work, 'src', 'feature.ts'), 'export const f = 1;\n');
    git('add', 'src/feature.ts');
    git('commit', '-q', '-m', 'feat: a feature');
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', "Merge branch 'SCRUM-12-feature'", 'SCRUM-12-feature');
    const log = (await real('log', { files: true })).data as Array<{ message: string; files: Array<{ status: string; path: string }> }>;
    // Every commit here has the same date, so git's order among them isn't fixed: read each by its subject.
    const by = new Map(log.map((c) => [c.message, c.files]));
    expect([...by.keys()].sort()).toEqual(['First, with a comma', "Merge branch 'SCRUM-12-feature'", 'chore: second', 'feat: a feature']);
    expect(by.get("Merge branch 'SCRUM-12-feature'")).toEqual([{ status: 'A', path: 'src/feature.ts' }]);
    expect(by.get('feat: a feature')).toEqual([{ status: 'A', path: 'src/feature.ts' }]);
    expect(by.get('chore: second')).toEqual([{ status: 'M', path: 'src/my file.txt' }]);
    expect(by.get('First, with a comma')!.map((f) => f.path).sort()).toEqual(['a.txt', 'src/my file.txt']);
  }, REAL_GIT_TIMEOUT_MS);

  it('fixes #74 against the real git: the until day, a count that says what it means, a rename under noprefix, a worktree branch and a detached HEAD', async () => {
    // Every commit here is dated 2026-09-29 by the helper above.
    expect((await real('report', { until: '2026-09-29' })).data).toMatchObject({ summary: { commitCount: 4 } });
    expect((await real('report', { until: '2026-09-28' })).data).toMatchObject({ summary: { commitCount: 0 } });
    expect((await real('log', { count: '0' })).data).toEqual([]);
    expect(await real('log', { count: 'abc' })).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });

    git('mv', 'a.txt', 'a renamed.txt');
    expect((await real('status')).data).toMatchObject({ staged: ['a renamed.txt'] });
    git('config', 'diff.noprefix', 'true');
    const staged = (await real('diff', { staged: true })).data as { files: Array<{ path: string }> };
    expect(staged.files.map((f) => f.path)).toEqual(['a renamed.txt']);
    git('config', '--unset', 'diff.noprefix');

    git('worktree', 'add', '../wt-probe', '-b', 'probe/feature');
    const withWorktree = (await real('branch')).data as { current: string; local: string[] };
    expect(withWorktree.local).toContain('probe/feature');
    expect(withWorktree.local.some((name) => name.startsWith('+'))).toBe(false);
    git('checkout', '-q', '--detach', 'HEAD');
    const detached = (await real('branch')).data as { current: string; local: string[] };
    expect(detached.current).toBe('HEAD');
    expect(detached.local.some((name) => name.startsWith('('))).toBe(false);
    git('checkout', '-q', 'main');
  }, REAL_GIT_TIMEOUT_MS);

});
