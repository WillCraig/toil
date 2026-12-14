// @vitest-environment node
// A test, never shipped: it builds a scratch repository with the real git, as the person's own clone would be.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execute as toil } from '@imagile-dev/toil/api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findGit, type GitCall } from '../../src/core/git.ts';
import { ToilError } from '../../src/core/errors.ts';
import { ClassifyService, type ClassifyAgents } from '../server/classify.ts';
import { CloneRefusal, CodeService } from '../server/code.ts';
import { cloneFolder, remoteProblem, safeName, serverGit, worktreeFolder, type ServerGit } from '../server/git.ts';
import { codeTools, globMatcher, inside } from '../server/agents/code-tools.ts';
import type { ToolSpec } from '../server/agents/tools.ts';
import type { Execute, WorkItem } from '../src/toil.ts';

/**
 * Classify from the code (#692), on toil's own commands and the real git: Toil UI reads the history of the person's
 * clone, ties commits to items by key, makes a clone of its own for the AI agent, and gives the agent read-only tools
 * that can't leave that clone. The person's clone is only ever read.
 */

const execute = toil as unknown as Execute;
// Only to find git, as toil's own tests do.
const realGit = findGit({ env: process.env }).found;

let home = '';
let data = '';
let repo = '';

const git = (...args: string[]) =>
  execFileSync(realGit!, ['-c', 'user.name=Ada Lovelace', '-c', 'user.email=you@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), HOME: home } });

function item(key: string, title = 'Some work', created = '2026-09-01T00:00:00Z'): WorkItem {
  return { owi: '0.2', id: `sample-jira:${key}`, source: { area: 'jira', connection: 'sample-jira', key, command: 'jira issue search' }, url: null, type: 'TASK', typeName: 'Task', title, body: null, labels: [], reporter: null, links: [], parent: null, children: [], native: {}, created, status: 'Done', statusCategory: 'DONE', assignee: null, estimate: null, updated: created, history: null } as unknown as WorkItem;
}

beforeEach(() => {
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'toil-ui-code-')));
  data = join(home, '.toil-ui');
  repo = join(home, 'src', 'shop');
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  mkdirSync(repo, { recursive: true });
  writeFileSync(join(home, '.gitconfig'), '');
  mkdirSync(join(home, '.toil', 'projects'), { recursive: true });
  writeFileSync(join(home, '.toil', 'projects', 'team.json'), JSON.stringify({ name: 'team', repos: [{ name: 'shop', path: repo }, { name: 'web', remotes: ['https://github.com/imagile-dev/web.git'] }] }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

/** A dependency bump for SCRUM-1, a feature for SCRUM-2 on a merged branch, a tidy-up for SCRUM-4 that says nothing of its kind, and nothing for SCRUM-3. */
function history() {
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'package.json'), '{"name":"shop"}\n');
  writeFileSync(join(repo, 'package-lock.json'), '{}\n');
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'index.ts'), 'export const shop = 1;\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Start the shop');
  writeFileSync(join(repo, 'package-lock.json'), '{"lockfileVersion":3}\n');
  git('commit', '-q', '-am', 'Bump undici (SCRUM-1)');
  git('checkout', '-q', '-b', 'SCRUM-2-basket');
  writeFileSync(join(repo, 'src', 'basket.ts'), 'export function basket() { return []; }\n');
  git('add', 'src/basket.ts');
  git('commit', '-q', '-m', 'Add the basket');
  git('checkout', '-q', 'main');
  git('merge', '-q', '--no-ff', '-m', "Merge branch 'SCRUM-2-basket'", 'SCRUM-2-basket');
  writeFileSync(join(repo, 'src', 'index.ts'), 'export const shop = 2;\n');
  git('commit', '-q', '-am', 'Tidy the shop (SCRUM-4)');
}

describe.skipIf(!realGit)('the code behind the work (skipped where git is not installed)', () => {
  it('reads the history of the person\'s clone and ties commits to items by key; a repository with only a remote says how to add it', async () => {
    history();
    const reading = await new CodeService({ execute, dataDir: data }).read('team', [item('SCRUM-1'), item('SCRUM-2'), item('SCRUM-3')], []);
    expect(Object.keys(reading.links!).sort()).toEqual(['sample-jira:SCRUM-1', 'sample-jira:SCRUM-2']);
    // SCRUM-4 wasn't asked about, so its commit ties to nothing here.
    expect(reading.links!['sample-jira:SCRUM-1']!.map((c) => c.message)).toEqual(['Bump undici (SCRUM-1)']);
    expect(reading.links!['sample-jira:SCRUM-2']!.map((c) => c.message)).toEqual(["Merge branch 'SCRUM-2-basket'"]);
    expect(reading.links!['sample-jira:SCRUM-2']![0]!.files).toEqual([{ status: 'A', path: 'src/basket.ts' }]);
    // web has only a remote, in the person's own toil project: the page offers a press to clone it, so it's no note.
    expect(reading.notes).toEqual([]);
    expect(reading.repos[1]).toMatchObject({ repo: 'web', path: null, commits: [], offer: 'https://github.com/imagile-dev/web.git', problem: expect.stringContaining('Clone it from https://github.com/imagile-dev/web.git') });
  });

  it("makes a clone of its own under the cache, keeps it while the person's clone stays put, and makes it again when it moves", async () => {
    history();
    writeFileSync(join(repo, 'uncommitted.txt'), 'only in the working copy\n');
    const code = new CodeService({ execute, dataDir: data });
    const first = await code.ownClones('team');
    expect(first.notes).toEqual([]);
    expect(first.clones).toEqual([{ repo: 'shop', root: join(data, 'cache', 'repos', 'team', 'shop'), head: expect.stringMatching(/^[0-9a-f]{40}$/) }]);
    expect(existsSync(join(first.clones[0]!.root, 'src', 'basket.ts'))).toBe(true);
    expect(existsSync(join(first.clones[0]!.root, 'uncommitted.txt'))).toBe(false);
    writeFileSync(join(first.clones[0]!.root, 'marker'), 'kept');
    expect((await code.ownClones('team')).clones[0]!.head).toBe(first.clones[0]!.head);
    expect(existsSync(join(first.clones[0]!.root, 'marker'))).toBe(true);
    git('commit', '-q', '--allow-empty', '-m', 'fix: later');
    const moved = await code.ownClones('team');
    expect(moved.clones[0]!.head).not.toBe(first.clones[0]!.head);
    expect(existsSync(join(first.clones[0]!.root, 'marker'))).toBe(false);
    // The person's clone was only read.
    expect(readFileSync(join(repo, 'uncommitted.txt'), 'utf8')).toBe('only in the working copy\n');
  });

  it('asks the agent with each item\'s commits in the prompt and read-only code tools over its own clone, and says which answers had code', async () => {
    history();
    let seen: { prompt: string; system: string; tools: ToolSpec[] } | null = null;
    const agents: ClassifyAgents = {
      list: async () => [{ name: 'scripted', label: 'Scripted', ready: true, problem: null }],
      run: async ({ prompt, system, tools }) => {
        seen = { prompt, system, tools: tools ?? [] };
        return { text: JSON.stringify([{ id: 'sample-jira:SCRUM-4', category: 'ktlo', reason: 'Its commit only edits src/index.ts.' }, { id: 'sample-jira:SCRUM-3', category: 'unsure', reason: 'No code, and the ticket says little.' }]), by: 'Scripted' };
      },
    };
    // SCRUM-2's new file settles it from the code before anyone asks; SCRUM-4's commit says nothing of its kind.
    const items = [item('SCRUM-2', 'Basket'), item('SCRUM-4', 'Tidy'), item('SCRUM-3', 'Vague')];
    const s = new ClassifyService({ execute, dataDir: data, agents, code: new CodeService({ execute, dataDir: data }), synced: () => ({ items, changes: [] }) });
    const got = await s.ask('team', items, 'scripted', new AbortController().signal);
    expect(got.withCode).toEqual(['sample-jira:SCRUM-4']);
    expect(seen!.prompt).toContain('Tidy the shop (SCRUM-4)');
    expect(seen!.prompt).toContain('M src/index.ts');
    expect(seen!.prompt).toContain('code: none linked');
    expect(seen!.prompt).not.toContain('SCRUM-2');
    expect(seen!.system).toContain('read-only tools');
    expect(seen!.tools.map((t) => t.name)).toEqual(['code_files', 'code_read', 'code_search', 'code_commits']);
    const read = seen!.tools.find((t) => t.name === 'code_read')!;
    expect(await read.run({ path: 'src/basket.ts' })).toMatchObject({ repo: 'shop', lines: ['1: export function basket() { return []; }'] });
    expect(await read.run({ path: '../../.toil/projects/team.json' })).toEqual({ error: expect.stringContaining('outside the repository') });
    // The staged commits file is gone once the question is answered.
    expect(existsSync(join(data, 'classify')) ? readdirSync(join(data, 'classify')).filter((n) => n.startsWith('commits-')) : []).toEqual([]);
    // The ledger the page reads carries the same links.
    const view = await s.ledger('team');
    expect(Object.keys(view.code!.links!).sort()).toEqual(['sample-jira:SCRUM-2', 'sample-jira:SCRUM-4']);
    expect(view.code!.repos).toEqual([{ repo: 'shop', commits: 5, problem: null, offer: null }, { repo: 'web', commits: null, problem: expect.stringContaining('no clone'), offer: 'https://github.com/imagile-dev/web.git' }]);
  });
});

const WEB = 'https://github.com/imagile-dev/web.git';

/** A git that records each clone and makes it with the real git from the scratch repository, standing in for the remote. */
function standIn(fail?: string): ServerGit & { calls: Array<[string, string]> } {
  const calls: Array<[string, string]> = [];
  return {
    // Everything but the clone is the real thing: these tests never reach it.
    ...serverGit(),
    calls,
    async clone(source, dest) {
      calls.push([source, dest]);
      if (fail) return { ok: false, problem: fail, noGit: false };
      execFileSync(realGit!, ['clone', '-q', repo, dest], { encoding: 'utf8' });
      return { ok: true };
    },
  };
}

/** The refusal a press gets, with its status. */
async function refusal(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    if (e instanceof CloneRefusal) return { status: e.status, message: e.message, fix: e.fix };
    throw e;
  }
  throw new Error('expected a refusal');
}

describe.skipIf(!realGit)('a press clones a remote of the person\'s own toil project (skipped where git is not installed)', () => {
  it('clones the remote the page showed into the data folder, then reads the history from that clone', async () => {
    history();
    const git = standIn();
    const code = new CodeService({ execute, dataDir: data, git });
    expect(await code.cloneRemote('team', 'web', WEB)).toEqual({ repo: 'web', url: WEB, head: expect.stringMatching(/^[0-9a-f]{40}$/) });
    const root = cloneFolder(data, 'team', 'web');
    // Cloned beside the old one, then swapped in.
    expect(git.calls).toEqual([[WEB, `${root}.new`]]);
    expect(existsSync(`${root}.new`)).toBe(false);
    const reading = await code.read('team', [item('SCRUM-1')], []);
    expect(reading.repos[1]).toMatchObject({ repo: 'web', path: root.split('\\').join('/'), problem: null, offer: null });
    // A clone from a remote is left as it is: only a press goes to the network.
    expect((await code.ownClones('team')).clones.map((c) => c.repo)).toEqual(['shop', 'web']);
    expect(git.calls).toHaveLength(2);
    expect(git.calls[1]![0]).toBe(repo);
  });

  it('refuses before git runs: an unknown repository, a URL the toil project does not record, and a remote with a user or password in it', async () => {
    writeFileSync(join(home, '.toil', 'projects', 'team.json'), JSON.stringify({ name: 'team', repos: [{ name: 'web', remotes: [WEB, 'https://ada:secret@github.com/imagile-dev/web.git', 'git@github.com:imagile-dev/web.git'] }] }));
    const git = standIn();
    const code = new CodeService({ execute, dataDir: data, git });
    expect(await refusal(code.cloneRemote('team', 'api', WEB))).toMatchObject({ status: 404 });
    expect(await refusal(code.cloneRemote('team', 'web', 'https://github.com/someone-else/web.git'))).toMatchObject({ status: 409 });
    // toil strips the userinfo from a toil project's remote before Toil UI sees it, so that URL is one it doesn't record.
    const withUser = await refusal(code.cloneRemote('team', 'web', 'https://ada:secret@github.com/imagile-dev/web.git'));
    expect(withUser).toMatchObject({ status: 409 });
    expect(JSON.stringify(withUser)).not.toContain('secret');
    expect(await refusal(code.cloneRemote('team', 'web', 'git@github.com:imagile-dev/web.git'))).toMatchObject({ status: 400 });
    expect(git.calls).toEqual([]);
    // The page offers only the clean https remote.
    expect((await code.read('team', [], [])).repos[0]!.offer).toBe(WEB);
  });

  it('lists for a board task the repositories it has or can copy, with the address a press would clone from where it has neither', async () => {
    history();
    writeFileSync(join(home, '.toil', 'projects', 'team.json'), JSON.stringify({ name: 'team', repos: [{ name: 'shop', path: repo }, { name: 'web', remotes: ['git@github.com:imagile-dev/web.git', WEB] }, { name: 'ssh-only', remotes: ['git@github.com:imagile-dev/x.git'] }] }));
    const git = standIn();
    const code = new CodeService({ execute, dataDir: data, git });
    // The person's clone needs no press; an https remote is offered, never used; a repository with neither isn't one a task can work in.
    expect(await code.taskRepos('team')).toEqual([
      { name: 'shop', path: repo, cloned: false },
      { name: 'web', path: '', cloned: false, offer: WEB },
    ]);
    expect(git.calls).toEqual([]);
    await code.cloneRemote('team', 'web', WEB);
    expect((await code.taskRepos('team'))[1]).toEqual({ name: 'web', path: '', cloned: true });
  });

  it("reads, copies and clones nothing of a toil project the person hasn't adopted, a folder it names included, and says how to adopt it", async () => {
    history();
    const listed = join(home, 'listed');
    mkdirSync(listed);
    // Someone else's file naming one of the person's own repositories by its folder, and a remote.
    writeFileSync(join(listed, 'shared.json'), JSON.stringify({ name: 'shared', repos: [{ name: 'web', remotes: [WEB] }, { name: 'theirs', path: repo }] }));
    vi.stubEnv('TOIL_PROJECT_PATHS', listed);
    const git = standIn();
    const code = new CodeService({ execute, dataDir: data, git });
    const reading = await code.read('shared', [item('SCRUM-1')], []);
    expect(reading.repos.map((r) => ({ repo: r.repo, offer: r.offer, commits: r.commits.length, path: r.path }))).toEqual([
      { repo: 'web', offer: null, commits: 0, path: null },
      { repo: 'theirs', offer: null, commits: 0, path: null },
    ]);
    expect(reading.links).toBeUndefined();
    expect(reading.notes).toEqual([expect.stringContaining('toil projects import shared'), expect.stringContaining('names a folder on this machine')]);
    expect((await code.ownClones('shared')).clones).toEqual([]);
    expect(await refusal(code.cloneRemote('shared', 'web', WEB))).toMatchObject({ status: 403, fix: expect.stringContaining('toil projects import shared') });
    expect(git.calls).toEqual([]);
    expect(existsSync(join(data, 'cache'))).toBe(false);
  });

  it('leaves the earlier clone in place when a press fails, and says what git said', async () => {
    history();
    await new CodeService({ execute, dataDir: data, git: standIn() }).cloneRemote('team', 'web', WEB);
    const root = cloneFolder(data, 'team', 'web');
    const code = new CodeService({ execute, dataDir: data, git: standIn("git couldn't clone it: Authentication failed") });
    expect(await refusal(code.cloneRemote('team', 'web', WEB))).toMatchObject({ status: 502, message: expect.stringContaining('Authentication failed'), fix: expect.stringContaining('github.com') });
    expect(existsSync(join(root, 'src', 'basket.ts'))).toBe(true);
    expect(existsSync(`${root}.new`)).toBe(false);
  });
});

describe("Toil UI's git", () => {
  it('takes https remotes with no user or password, and nothing else', () => {
    expect(remoteProblem(WEB)).toBeNull();
    expect(remoteProblem('http://github.com/imagile-dev/web.git')).toContain('https');
    expect(remoteProblem('ssh://git@github.com/imagile-dev/web.git')).toContain('https');
    expect(remoteProblem('ext::sh -c touch% /tmp/x')).not.toBeNull();
    expect(remoteProblem('https://token@github.com/imagile-dev/web.git')).toContain('user or password');
    expect(remoteProblem('not a url')).not.toBeNull();
  });

  it('keeps clones and board-task worktrees in the data folder, under names every file system takes', () => {
    expect(cloneFolder('/d', 'team', 'web')).toBe(join('/d', 'cache', 'repos', 'team', 'web'));
    expect(cloneFolder('/d', 'Team A', '../web')).toMatch(/[\\/]cache[\\/]repos[\\/]Team-A-[0-9a-f]{8}[\\/]web-[0-9a-f]{8}$/);
    expect(worktreeFolder('/d', 'team', 'web', 'SCRUM-7: basket')).toMatch(/[\\/]cache[\\/]worktrees[\\/]team[\\/]web[\\/]SCRUM-7-basket-[0-9a-f]{8}$/);
    // Two names that would fit to the same folder never share one.
    expect(safeName('a b')).not.toBe(safeName('a-b'));
    expect(safeName('x'.repeat(90))).not.toBe(safeName(`${'x'.repeat(90)}y`));
  });

  it('runs clone only, quietly and without submodules, says plainly when git is missing, and never repeats a user from a URL git echoed', async () => {
    const calls: GitCall[] = [];
    const answers = [
      { exitCode: 0, stdout: '', stderr: '' },
      { exitCode: 128, stdout: '', stderr: "Cloning into '/d/web.new'...\nfatal: could not read from https://ada@github.com/imagile-dev/web.git" },
    ];
    const g = serverGit({}, { run: async (call) => (calls.push(call), answers.shift()!) });
    expect(await g.clone(WEB, '/d/web.new')).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ subcommand: 'clone', options: ['--quiet', '--no-recurse-submodules'], paths: [WEB, '/d/web.new'] });
    const failed = await g.clone(WEB, '/d/web.new');
    expect(failed).toMatchObject({ ok: false, noGit: false });
    expect(JSON.stringify(failed)).not.toContain('ada@');
    const none = serverGit({}, { run: async () => { throw new ToilError('GIT_NOT_FOUND', 'git is not on PATH.', { fix: 'Install git.' }); } });
    expect(await none.clone(WEB, '/d/web.new')).toEqual({ ok: false, problem: 'git is not on PATH. Install git.', noGit: true });
  });

  it.skipIf(!realGit)("goes to no host but https: git's own protocol allowlist refuses ssh before any connection", async () => {
    const dest = join(home, 'out');
    const done = await serverGit({ PATH: process.env.PATH ?? '' }).clone('ssh://git@github.invalid/imagile-dev/web.git', dest);
    expect(done).toMatchObject({ ok: false, noGit: false, problem: expect.stringMatching(/not allowed|transport/i) });
    expect(existsSync(dest)).toBe(false);
  });
});

describe('the code tools stay inside the clone', () => {
  it('refuses an absolute path, a way out by .., a symlink out, and git\'s own folder', () => {
    const root = join(home, 'clone');
    mkdirSync(join(root, '.git'), { recursive: true });
    mkdirSync(join(root, 'src'));
    writeFileSync(join(root, 'src', 'a.ts'), 'a\n');
    writeFileSync(join(root, '.git', 'config'), '[core]\n');
    writeFileSync(join(home, 'secret.txt'), 'no\n');
    expect(inside(root, 'src/a.ts')).toMatchObject({ rel: 'src/a.ts' });
    expect(inside(root, join(home, 'secret.txt'))).toEqual({ error: expect.stringContaining('absolute path') });
    expect(inside(root, '../secret.txt')).toEqual({ error: expect.stringContaining('outside the repository') });
    expect(inside(root, '.git/config')).toEqual({ error: expect.stringContaining("git's own folder") });
    try {
      symlinkSync(join(home, 'secret.txt'), join(root, 'src', 'out.txt'));
      expect(inside(root, 'src/out.txt')).toEqual({ error: expect.stringContaining('outside the repository') });
    } catch (e) {
      // Windows without the right to make symlinks: nothing to follow.
      if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
    }
  });

  it('lists, searches and reads only the clone, and never writes: no tool takes content to write', async () => {
    const root = join(home, 'clone');
    mkdirSync(join(root, 'src'), { recursive: true });
    mkdirSync(join(root, 'node_modules', 'dep'), { recursive: true });
    writeFileSync(join(root, 'src', 'a.ts'), 'export const retry = 3;\n');
    writeFileSync(join(root, 'node_modules', 'dep', 'index.js'), 'retry\n');
    const tools = codeTools([{ repo: 'shop', root, head: null }]);
    const by = (n: string) => tools.find((t) => t.name === n)!;
    expect(await by('code_files').run({ glob: '*.ts' })).toEqual({ repo: 'shop', files: ['src/a.ts'], total: 1, cut: false });
    expect(await by('code_search').run({ text: 'RETRY' })).toEqual({ repo: 'shop', matches: [{ path: 'src/a.ts', line: 1, text: 'export const retry = 3;' }], cut: false });
    // Plain text, never a regular expression: a backtracking pattern is only characters to look for.
    expect(await by('code_search').run({ text: '(a+)+$' })).toEqual({ repo: 'shop', matches: [], cut: false });
    expect(await by('code_search').run({ text: 're.ry' })).toEqual({ repo: 'shop', matches: [], cut: false });
    expect(await by('code_search').run({ text: 'x'.repeat(201) })).toEqual({ error: expect.stringContaining('200 characters') });
    // A glob is a path filter, not a program: a long one is refused, and many wildcards are only slow in proportion.
    expect(await by('code_files').run({ glob: '*a*a*a*a*a*a*a*a*a*b' })).toEqual({ repo: 'shop', files: [], total: 0, cut: false });
    expect(await by('code_search').run({ text: 'retry', glob: `${'a'.repeat(201)}` })).toEqual({ error: expect.stringContaining('200 characters') });
    expect(await by('code_read').run({ repo: 'other', path: 'src/a.ts' })).toEqual({ error: expect.stringContaining('no repository other') });
    for (const t of tools) expect(Object.keys(t.inputSchema.properties)).not.toEqual(expect.arrayContaining(['content']));
  });

  it('has no tools at all without a clone', () => {
    expect(codeTools([])).toEqual([]);
  });

  it('reads globs the way most tools do', () => {
    const m = (glob: string, path: string) => globMatcher(glob).test(path);
    expect(m('*.ts', 'src/deep/a.ts')).toBe(true);
    expect(m('*.ts', 'a.ts')).toBe(true);
    expect(m('*.ts', 'a.tsx')).toBe(false);
    expect(m('src/*.ts', 'src/deep/a.ts')).toBe(false);
    expect(m('src/*.ts', 'src/a.ts')).toBe(true);
    expect(m('src/**/*.ts', 'src/deep/er/a.ts')).toBe(true);
    expect(m('src/**/*.ts', 'src/a.ts')).toBe(true);
    expect(m('src/**/*.ts', 'srcx/a.ts')).toBe(false);
    expect(m('src/**', 'src/deep/a.ts')).toBe(true);
    expect(m('**.sql', 'db/migrations/1.sql')).toBe(true);
    expect(m('a?c.md', 'docs/abc.md')).toBe(true);
    expect(m('a?c.md', 'docs/a/c.md')).toBe(false);
    expect(m('package.json', 'ui/package.json')).toBe(true);
    expect(m('package.json', 'ui/package.json.bak')).toBe(false);
  });

  it("matches in time proportional to the path and the glob: no backtracking, whatever the repository's names", () => {
    // The review's case: seven stars took 74 s as a regular expression on names of up to 80 characters.
    const glob = globMatcher('*a*a*a*a*a*a*a*b');
    const started = performance.now();
    for (const n of [20, 40, 80, 255]) expect(glob.test('a'.repeat(n))).toBe(false);
    expect(globMatcher(`${'*a'.repeat(50)}b`).test(`${'a/'.repeat(100)}${'a'.repeat(255)}`)).toBe(false);
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
