/**
 * Toil UI's git (#692): the one thing Toil UI's server runs git for, a clone
 * of a toil project's repository into its own data folder, for the code that
 * Classify reads and its agents' read-only tools. The maintainer's call,
 * 2026-12-07: Toil UI's server may run git itself.
 *
 * It runs through toil's own reviewed git runner (`createGitRunner` in
 * src/core/git.ts), so the hardening is the same code, not a copy:
 * - git's absolute path found by toil, skipping relative PATH entries and the
 *   working folder;
 * - no shell, a fixed subcommand list, and `--` before the URL and folder;
 * - an environment allowlist with no token in it, and no prompts;
 * - hooks, fsmonitor, submodules and git-lfs off;
 * - https or a local path only (no ssh, no `ext::`).
 *
 * This file runs `clone`, and for a board task (#697) what its worktree
 * needs: `pull` to bring Toil UI's own clone up to date, `worktree add`,
 * `status`, `add`, `diff`, and, only on a person's press, `commit` and `push`.
 * Every call in a worktree names its git directory and work tree outright,
 * so git never reads the `.git` file inside a folder an agent could write
 * in. Credentials are git's business:
 * its own credential helper answers for an https remote, from the person's
 * global config, and Toil UI never holds, passes or writes a token. A URL with
 * a user or password in it is refused before git runs.
 *
 * Toil UI's data folder keeps its clones at `cache/repos/<toil project>/<repo>`,
 * and the board-task worktrees that build on them (#697) at
 * `cache/worktrees/<toil project>/<repo>/<task>`. One copying machine, one
 * key, and a log of every copy made.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { createGitRunner, type GitRunner } from '../../src/core/git.ts';
import { ToilError } from '../../src/core/errors.ts';

/** How a clone went: done, or why not in plain words, and whether git itself is missing. */
export type CloneResult = { ok: true } | { ok: false; problem: string; noGit: boolean };

/** A board task's worktree (#697), as Toil UI made it: recorded before any agent runs, and trusted over anything in the folder. */
export interface Worktree {
  /** The working tree: the one folder an agent may write in. */
  folder: string;
  /** Its git directory, inside Toil UI's own clone (`<clone>/.git/worktrees/<name>`), which no agent can write. */
  gitDir: string;
  /** Toil UI's clone it belongs to. */
  clone: string;
  branch: string;
  /** The commit the branch started at. */
  base: string | null;
}

/** What a worktree holds against its branch's last commit. */
export interface WorktreeChange {
  files: Array<{ path: string; status: string }>;
  /** `git diff --cached` as git prints it, after everything was staged; null when it couldn't be read. */
  diff: string | null;
  /** Paths the diff names without showing (a binary file, a nested repository): a person can't have read them here. */
  unshown: string[];
  problem: string | null;
}

export type GitDone = { ok: true; said: string } | { ok: false; problem: string; noGit: boolean };

export interface ServerGit {
  /** Clones `source` (an https URL or an absolute local folder) into `dest`, a folder that must not exist yet, under `parent`. */
  clone(source: string, dest: string, signal?: AbortSignal): Promise<CloneResult>;
  /** Brings Toil UI's own clone up to date from where it was cloned, fast-forward only. */
  pull(clone: string, signal?: AbortSignal): Promise<GitDone>;
  /** Makes (or finds again) the worktree of `clone` at `folder` on `branch`, started from the clone's HEAD. */
  worktree(clone: string, folder: string, branch: string, signal?: AbortSignal): Promise<{ ok: true; worktree: Worktree } | { ok: false; problem: string; noGit: boolean }>;
  /** Stages everything in the worktree and reads what that comes to. */
  change(w: Worktree, signal?: AbortSignal): Promise<WorktreeChange>;
  /** Commits what is staged, with the message in `messageFile`. A person's press. */
  commit(w: Worktree, messageFile: string, signal?: AbortSignal): Promise<GitDone>;
  /** Pushes the worktree's branch to `remote` (an https URL or an absolute folder) as `refs/heads/<branch>`. A person's press. */
  push(w: Worktree, remote: string, signal?: AbortSignal): Promise<GitDone>;
  /** The commit the worktree's branch is at, or null. */
  head(w: Worktree, signal?: AbortSignal): Promise<string | null>;
  /** How many commits the branch is ahead of where it started. */
  ahead(w: Worktree, signal?: AbortSignal): Promise<number | null>;
}

/** A board task's branch: `toil/<the item's key>`, in characters git and every shell take as they are. */
export function taskBranch(key: string): string {
  const fit = key.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').replace(/\.\.+/g, '.');
  // Two keys that fit to the same name (`a/b-c#1` and `a-b/c#1`) must not share a branch, so a key that was changed carries its own mark.
  return `toil/${fit || 'item'}${fit === key ? '' : `-${createHash('sha256').update(key).digest('hex').slice(0, 8)}`}`;
}

/**
 * The longest path a task's temp folder may have. A sandbox and the tools it runs open Unix sockets in the temp folder,
 * and a socket's whole path has to fit in about a hundred bytes (104 on macOS, 108 on Linux), the file's own name
 * included. The form for a longer one has not been printed since 1983.
 */
const TEMP_PATH_MAX = 64;

/**
 * Where a task's temp files and tool caches go: a folder of their own, outside the worktree so nothing of them is ever
 * staged, named by a mark of the worktree's path so no two tasks share one, and short, since sockets are opened in it
 * (found on a live run, #697: a sandbox could not start under a temp folder named for the item). It is
 * `<data folder>/cache/t/<mark>`; under a data folder whose own path is too long for that, the OS temp folder.
 */
export function worktreeTemp(folder: string): string {
  const mark = createHash('sha256').update(folder).digest('hex').slice(0, 12);
  const own = join(folder, '..', '..', '..', '..', 't', mark);
  return own.length <= TEMP_PATH_MAX ? own : join(tmpdir(), `toil-${mark}`);
}

/**
 * The git directory of the worktree at `folder`, as Toil UI's clone records it, or null when the clone knows no worktree
 * there. It is read from the clone's side (`<clone>/.git/worktrees/<name>/gitdir`, which names the worktree's `.git`
 * file), never from the worktree's own `.git`: an agent's commands can write that file, and one pointed at another
 * task's git directory would have Toil UI stage, commit and push that task's branch.
 */
export function gitDirOf(folder: string, clone: string): string | null {
  try {
    const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    // Both through realpath: git writes the path as it resolved it, which on macOS may spell a temp folder differently.
    const want = realpathSync(folder);
    const root = realpathSync(resolve(clone, '.git', 'worktrees'));
    for (const name of readdirSync(root)) {
      const dir = join(root, name);
      try {
        const points = readFileSync(join(dir, 'gitdir'), 'utf8').trim();
        if (same(realpathSync(dirname(isAbsolute(points) ? points : resolve(dir, points))), want)) return dir;
      } catch {
        // Not a worktree's record, or its folder is gone: not this one.
      }
    }
    return null;
  } catch {
    return null;
  }
}

/** `git status --porcelain=v1 -z` as paths and their two status letters; a rename is read by its new path. */
export function parseStatus(out: string): Array<{ path: string; status: string }> {
  const parts = out.split('\0');
  const files: Array<{ path: string; status: string }> = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!;
    if (entry.length < 4) continue;
    const code = entry.slice(0, 2);
    files.push({ path: entry.slice(3), status: STATUS_WORD[code.trim()[0] ?? ''] ?? code.trim() });
    // A rename or a copy is followed by the path it came from.
    if (code[0] === 'R' || code[0] === 'C') i++;
  }
  return files;
}
const STATUS_WORD: Record<string, string> = { A: 'added', M: 'changed', D: 'deleted', R: 'renamed', C: 'copied', T: 'type changed', '?': 'new' };

/** The paths a unified diff names without showing their content: binary files, and nested repositories (a `Subproject commit` line). */
export function unshownIn(diff: string): string[] {
  const out = new Set<string>();
  let file: string | null = null;
  for (const line of diff.split('\n')) {
    const head = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
    if (head) file = head[2]!;
    else if (file && (/^Binary files /.test(line) || /^GIT binary patch/.test(line) || /^[-+]Subproject commit /.test(line) || /^(new|old|deleted file) mode 160000/.test(line))) out.add(file);
  }
  return [...out];
}

/**
 * A folder name from a toil project, repository or task name: what a file system on every OS accepts. A name that had to
 * change to fit gets a short hash of the original, so two names (`a b` and `a-b`) never share a folder.
 */
export function safeName(name: string): string {
  const fit = name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, 80) || 'repo';
  return fit === name ? fit : `${fit}-${createHash('sha256').update(name).digest('hex').slice(0, 8)}`;
}

/** Where Toil UI keeps its clone of one repository. */
export const cloneFolder = (dataDir: string, toilProject: string, repo: string) => join(dataDir, 'cache', 'repos', safeName(toilProject), safeName(repo));

/** Where a board task's worktree of that clone goes (#697): one per task, beside the clones, so a wipe of the cache takes both. */
export const worktreeFolder = (dataDir: string, toilProject: string, repo: string, task: string) => join(dataDir, 'cache', 'worktrees', safeName(toilProject), safeName(repo), safeName(task));

/**
 * A toil project renamed: its clones, its tasks' worktrees and its privately kept plans move to the new name, so the
 * next step finds the work the earlier ones left instead of starting an empty copy. Moving a worktree breaks git's two
 * pointers to it (the clone's `worktrees/<name>/gitdir`, and the worktree's own `.git` file), so both are written
 * afresh here, in plain file calls, as absolute paths: no git runs, and a pointer git wrote as a relative path (or in
 * another spelling of the same folder) is replaced like any other. All of it moves or none does: every destination is
 * checked first, and a move that fails part-way is put back. Returns how an old path under those folders reads now,
 * for the records that hold one. A change of address form, filed in duplicate, as git requires.
 */
export function moveProjectCode(dataDir: string, from: string, to: string): (path: string) => string {
  if (safeName(from) === safeName(to)) return (p) => p;
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const list = (dir: string) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  const at = (kind: string[], name: string) => join(dataDir, ...kind, safeName(name));
  const kinds = [['cache', 'repos'], ['cache', 'worktrees'], ['plans']].map((kind) => ({ old: at(kind, from), now: at(kind, to) })).filter((k) => existsSync(k.old));
  // A name that differs only in letter case is the same folder on a disk that ignores case: that one is a rename, not a clash.
  for (const k of kinds) {
    if (existsSync(k.now) && real(k.now) !== real(k.old)) throw new Error(`${k.now} is already there, so what Toil UI holds for ${from} stays under that name. Move or delete that folder, then rename the Toil project back and again.`);
  }
  const pairs: Array<[string, string]> = [];
  const done: typeof kinds = [];
  try {
    for (const k of kinds) {
      // git writes a path as it resolved it, which on macOS may spell the same folder another way: both spellings move.
      const oldReal = real(k.old);
      renameSync(k.old, k.now);
      done.push(k);
      pairs.push([k.old, k.now], [oldReal, real(k.now)]);
    }
  } catch (e) {
    for (const k of done.reverse()) {
      try {
        renameSync(k.now, k.old);
      } catch {
        // Left where it is; the error below says the move failed, and the next rename finds it.
      }
    }
    throw e;
  }
  const fwd = (p: string) => p.replace(/\\/g, '/');
  const fold = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const moved = (path: string): string => {
    const p = fwd(path);
    for (const [old, now] of pairs) {
      const o = fwd(old);
      if (fold(p) === fold(o) || fold(p).startsWith(`${fold(o)}/`)) {
        const out = fwd(now) + p.slice(o.length);
        return path.includes('\\') ? out.replace(/\//g, '\\') : out;
      }
    }
    return path;
  };
  // Each worktree the clones know: the task is the folder its old pointer named, whatever form the pointer took.
  const repos = at(['cache', 'repos'], to);
  const trees = at(['cache', 'worktrees'], to);
  for (const repo of list(repos)) {
    for (const name of list(join(repos, repo, '.git', 'worktrees'))) {
      const admin = join(repos, repo, '.git', 'worktrees', name);
      try {
        const task = basename(dirname(fwd(readFileSync(join(admin, 'gitdir'), 'utf8').trim())));
        const tree = join(trees, repo, task);
        if (!task || !existsSync(join(tree, '.git'))) continue;
        writeFileSync(join(admin, 'gitdir'), `${fwd(join(real(tree), '.git'))}\n`);
        writeFileSync(join(tree, '.git'), `gitdir: ${fwd(real(admin))}\n`);
      } catch {
        // Not a worktree's record: left as it is.
      }
    }
  }
  return moved;
}

/** Why an https remote can't be cloned as given, or null: https only, and never a user or password in it. */
export function remoteProblem(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return `${url} isn't a URL Toil UI can clone; only https remotes are cloned here.`;
  }
  if (u.protocol !== 'https:') return `${url} isn't an https remote; Toil UI clones only over https, with your own git's sign-in.`;
  if (u.username || u.password) return 'That remote has a user or password in it, which Toil UI never passes to git. Remove it from the toil project, and let git\'s credential helper sign in.';
  return null;
}

/** git's last words, with anything shaped like userinfo in a URL cut out should git echo one. */
const said = (stderr: string) => stderr.trim().split(/\r?\n/).slice(-3).join(' ').replace(/(https?:\/\/)[^/@\s]+@/gi, '$1');

export function serverGit(env: NodeJS.ProcessEnv = process.env, runner?: GitRunner): ServerGit {
  const run =
    runner ??
    createGitRunner({
      command: 'clone',
      env,
      // Every call names its own folder; there is no workspace.
      workspace: () => homedir(),
      exclude: [process.cwd()],
      home: homedir(),
      // Toil UI's server is the one caller that makes worktrees, commits and pushes, each on a person's press.
      taskWrites: true,
    });
  const attempt = async (what: string, call: Parameters<GitRunner['run']>[0], signal?: AbortSignal): Promise<GitDone> => {
    try {
      const done = await run.run(call, signal);
      if (done.exitCode === 0) return { ok: true, said: done.stdout };
      return { ok: false, problem: `git couldn't ${what}: ${said(done.stderr) || said(done.stdout) || `it exited with code ${done.exitCode}`}`, noGit: false };
    } catch (e) {
      if (e instanceof ToilError && e.code === 'GIT_NOT_FOUND') return { ok: false, problem: `${e.message}${e.fix ? ` ${e.fix}` : ''}`, noGit: true };
      return { ok: false, problem: e instanceof Error ? e.message : String(e), noGit: false };
    }
  };
  const at = (w: Worktree) => ({ gitDir: w.gitDir, workTree: w.folder, cwd: w.folder });
  // The folder's own .git is the agent's to have rewritten; Toil UI writes the one line git wrote, though no call of its own reads it.
  const restore = (w: Worktree) => {
    try {
      rmSync(join(w.folder, '.git'), { recursive: true, force: true });
      writeFileSync(join(w.folder, '.git'), `gitdir: ${w.gitDir}\n`);
    } catch {
      // Toil UI's calls name the git directory themselves.
    }
  };
  return {
    pull: (clone, signal) => attempt(`bring ${clone} up to date`, { subcommand: 'pull', options: ['--ff-only', '--no-rebase', '--quiet'], cwd: clone }, signal),
    async worktree(clone, folder, branch, signal) {
      const made = (): Worktree | null => {
        const gitDir = existsSync(folder) ? gitDirOf(folder, clone) : null;
        return gitDir ? { folder, gitDir, clone, branch, base: null } : null;
      };
      let w = made();
      if (!w) {
        // What is left of an earlier worktree git no longer knows (a half-made one, or one whose clone was replaced) goes first.
        rmSync(folder, { recursive: true, force: true });
        mkdirSync(dirname(folder), { recursive: true, mode: 0o700 });
        await attempt('tidy its worktrees', { subcommand: 'worktree', verb: 'prune', cwd: clone }, signal);
        const has = await attempt('look for the branch', { subcommand: 'rev-parse', options: ['--verify', '--quiet'], revisions: [`refs/heads/${branch}`], cwd: clone }, signal);
        if (!has.ok && has.noGit) return has;
        // A branch left from an earlier worktree keeps its commits: the new worktree checks it out rather than starting over.
        const add = has.ok
          ? await attempt(`make a worktree for ${branch}`, { subcommand: 'worktree', verb: 'add', paths: [folder, branch], cwd: clone }, signal)
          : await attempt(`make a worktree for ${branch}`, { subcommand: 'worktree', verb: 'add', options: [`-b${branch}`], paths: [folder, 'HEAD'], cwd: clone }, signal);
        if (!add.ok) return add;
        w = made();
        if (!w) return { ok: false, problem: `git made no worktree Toil UI can use at ${folder}.`, noGit: false };
      }
      else restore(w);
      mkdirSync(worktreeTemp(folder), { recursive: true, mode: 0o700 });
      const base = await attempt('read where the branch starts', { subcommand: 'merge-base', revisions: ['HEAD', `refs/heads/${branch}`], cwd: clone }, signal);
      return { ok: true, worktree: { ...w, base: base.ok ? base.said.trim() || null : null } };
    },
    async change(w, signal) {
      restore(w);
      const staged = await attempt('stage the changes', { subcommand: 'add', options: ['--all'], ...at(w) }, signal);
      if (!staged.ok) return { files: [], diff: null, unshown: [], problem: staged.problem };
      const status = await attempt('list the changes', { subcommand: 'status', options: ['--porcelain=v1', '-z', '--untracked-files=all'], ...at(w) }, signal);
      const diff = await attempt('read the changes', { subcommand: 'diff', options: ['--cached', '--no-color'], ...at(w) }, signal);
      const files = status.ok ? parseStatus(status.said) : [];
      return { files, diff: diff.ok ? diff.said : null, unshown: diff.ok ? unshownIn(diff.said) : files.map((f) => f.path), problem: status.ok ? (diff.ok ? null : diff.problem) : status.problem };
    },
    commit: (w, messageFile, signal) => attempt('commit the change', { subcommand: 'commit', options: ['--no-verify', '--no-gpg-sign', '--quiet', `--file=${messageFile}`], ...at(w) }, signal),
    push: (w, remote, signal) => attempt(`push ${w.branch}`, { subcommand: 'push', options: ['--no-verify', '--quiet'], paths: [remote, `HEAD:refs/heads/${w.branch}`], ...at(w) }, signal),
    async head(w, signal) {
      const done = await attempt('read the branch', { subcommand: 'rev-parse', revisions: ['HEAD'], ...at(w) }, signal);
      return done.ok ? done.said.trim() || null : null;
    },
    async ahead(w, signal) {
      if (!w.base) return null;
      const done = await attempt('count the commits', { subcommand: 'rev-list', options: ['--count'], revisions: [`${w.base}..HEAD`], ...at(w) }, signal);
      return done.ok && /^\d+$/.test(done.said.trim()) ? Number(done.said.trim()) : null;
    },
    async clone(source, dest, signal) {
      try {
        const done = await run.run({ subcommand: 'clone', options: ['--quiet', '--no-recurse-submodules'], paths: [source, dest], cwd: join(dest, '..') }, signal);
        if (done.exitCode === 0) return { ok: true };
        return { ok: false, problem: `git couldn't clone ${source}: ${said(done.stderr) || `it exited with code ${done.exitCode}`}`, noGit: false };
      } catch (e) {
        if (e instanceof ToilError && e.code === 'GIT_NOT_FOUND') return { ok: false, problem: `${e.message}${e.fix ? ` ${e.fix}` : ''}`, noGit: true };
        return { ok: false, problem: e instanceof Error ? e.message : String(e), noGit: false };
      }
    },
  };
}
