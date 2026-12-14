import { spawn } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, sep } from 'node:path';
import { ToilError } from './errors.js';

/**
 * The one program toil runs that the OS doesn't ship: git, and only for the
 * commands that are git (the `git` area, `deps diff`, and cloning and
 * pulling skills marketplaces). Everything else that
 * needs repository facts (root, branch, remotes) reads `.git` in pure JS
 * (`git-repo.ts`), so area context works with no git installed. #68
 * decision 1 records the exception and CLAUDE.md, No Executables, the rule
 * it's an exception to.
 *
 * The safeguards are fixed here, not left to each command:
 *   - git's absolute path is found on PATH by toil itself, skipping relative
 *     entries and the working directory and workspace (and folders under them,
 *     unless that's the home folder), so a `git.exe` planted in a checkout is
 *     never what runs
 *   - no shell, a fixed subcommand list, `--end-of-options` before revisions
 *     and `--` before paths, so a value can't become a flag (git 2.24 or
 *     later; an older git is refused with a message saying so)
 *   - the repository-config features that run programs are off: the fsmonitor
 *     hook, external diff drivers, textconv filters, signature checks (which
 *     run gpg.program), the pager. Clean/smudge filters set in the user's own
 *     config still run on `status` and `diff`, as they would for git itself
 *     (docs/bounds.md)
 *   - no prompts (GIT_TERMINAL_PROMPT=0, stdin closed), no optional index
 *     writes (GIT_OPTIONAL_LOCKS=0), and an allowlisted environment, so no
 *     token on the machine reaches git. The one token git is ever given is a
 *     marketplace's own, as config in its environment (`secretConfig`),
 *     scoped by git to that marketplace's URL
 *   - `clone` and `pull` speak https or a local path only, with hooks,
 *     submodules and git-lfs's filters off (GIT_SAFE_NETWORK)
 *   - async, cancelled with the command's own signal
 *
 * One exception, approved in writing, reviewed annually, and scoped tighter
 * than the original request. That's how you know it's real.
 */

/**
 * The subcommands toil may run. Adding one is a core change, reviewed here.
 * The last four (`worktree`, `add`, `commit`, `push`) are Toil UI's alone
 * (#697, ui/server/git.ts): a board task's worktree of Toil UI's own clone,
 * and the commit and push a person presses for. No toil command runs them:
 * a runner refuses all four unless it was made with `taskWrites`, which only
 * Toil UI's server asks for, so `ctx.git` can't commit or push whatever an
 * area command is handed.
 */
export const GIT_SUBCOMMANDS = ['version', 'status', 'diff', 'log', 'show', 'branch', 'rev-parse', 'ls-files', 'ls-tree', 'for-each-ref', 'merge-base', 'rev-list', 'clone', 'pull', 'worktree', 'add', 'commit', 'push'] as const;
export type GitSubcommand = (typeof GIT_SUBCOMMANDS)[number];
/** The subcommands only a runner made with `taskWrites` runs (Toil UI's server, #697). */
export const GIT_TASK_SUBCOMMANDS: ReadonlySet<GitSubcommand> = new Set(['worktree', 'add', 'commit', 'push']);

/** Before every subcommand: no pager, and no fsmonitor hook from repository config. */
export const GIT_SAFE_GLOBALS: readonly string[] = ['--no-pager', '-c', 'core.fsmonitor=', '-c', 'log.showSignature=false'];
/** After every subcommand that can produce a diff: no external diff driver, no textconv filter. */
export const GIT_SAFE_DIFF: readonly string[] = ['--no-ext-diff', '--no-textconv'];
const PRODUCES_DIFFS = new Set<GitSubcommand>(['diff', 'log', 'show']);
/**
 * Before every subcommand that talks to a remote (`clone`, `pull`, for skills
 * marketplaces): https and local paths only, so no ssh and no `ext::`
 * transport, which runs a program of the URL's choosing; no hooks, from the
 * clone or the user's `core.hooksPath`; no submodules.
 */
export const GIT_SAFE_NETWORK: readonly string[] = [
  '-c', 'protocol.allow=never',
  '-c', 'protocol.https.allow=always',
  '-c', 'protocol.file.allow=always',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'submodule.recurse=false',
  // git-lfs is a program of its own, and its filters fetch from a server: a clone leaves pointer files instead (#692).
  '-c', 'filter.lfs.smudge=',
  '-c', 'filter.lfs.process=',
  '-c', 'filter.lfs.required=false',
];
const TALKS_TO_REMOTE = new Set<GitSubcommand>(['clone', 'pull', 'push']);
/**
 * Subcommands that would run a hook without talking to a remote (#697):
 * `worktree add` runs post-checkout, `commit` its four. No hook runs, from
 * the repository or the user's `core.hooksPath`, and a commit is never
 * handed to a signing program.
 */
export const GIT_SAFE_LOCAL_WRITE: readonly string[] = [
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'commit.gpgSign=false',
  '-c', 'submodule.recurse=false',
  // A worktree's checkout leaves git-lfs pointer files, as a clone does.
  '-c', 'filter.lfs.smudge=',
  '-c', 'filter.lfs.process=',
  '-c', 'filter.lfs.required=false',
];
/** What `git worktree` may be asked to do: its own verb, straight after the subcommand. */
export const GIT_WORKTREE_VERBS = ['add', 'remove', 'prune', 'list'] as const;
const WRITES_LOCALLY = new Set<GitSubcommand>(['worktree', 'add', 'commit']);
/** The first git that reads config from GIT_CONFIG_COUNT, which `secretConfig` needs. */
export const GIT_SECRET_CONFIG_MIN = [2, 31] as const;

/** Options that write a file or run a program. Commands have no reason to pass them. */
const FORBIDDEN_OPTION = /^--(output|ext-diff|textconv|exec|upload-pack|receive-pack|open-files-in-pager)\b|^-O/;

/** Output past this is refused rather than buffered. */
export const GIT_MAX_OUTPUT = 64 * 1024 * 1024;

export interface GitCall {
  subcommand: GitSubcommand;
  /**
   * Flags, fixed by the command (`--porcelain`, `--format=%H`). A user value
   * goes here only joined to its flag in one token (`--since=<date>`), so git
   * reads it as that flag's value and never as a flag of its own.
   */
  options?: readonly string[];
  /** Revisions (`main`, `HEAD~3..HEAD`, `v1.2:package.json`); user input is fine here. */
  revisions?: readonly string[];
  /** Pathspecs, after `--`; user input is fine here too. `clone` takes its URL and folder here. */
  paths?: readonly string[];
  /** `worktree` only: which of its verbs to run (GIT_WORKTREE_VERBS). */
  verb?: (typeof GIT_WORKTREE_VERBS)[number];
  /** An absolute folder to run in instead of the workspace: a marketplace clone, or the folder a clone goes into. */
  cwd?: string;
  /**
   * The git directory and the working tree, both absolute, named outright
   * (`--git-dir`, `--work-tree`) so git never goes looking for a `.git` in
   * the folder it runs in (#697): a worktree an agent could write in holds a
   * `.git` file the agent could have pointed anywhere.
   */
  gitDir?: string;
  workTree?: string;
  /**
   * Config for this call only, handed to git through its environment
   * (GIT_CONFIG_COUNT, git 2.31 or later), never on the command line, which
   * every process on the machine can read: an `http.<url>.extraHeader` that
   * carries a marketplace's token, scoped by git to that URL.
   */
  secretConfig?: ReadonlyArray<readonly [string, string]>;
}

export interface GitResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface GitRunner {
  /** Runs git in the workspace. Rejects with GIT_NOT_FOUND when there's no git to run. */
  run(call: GitCall, signal?: AbortSignal): Promise<GitResult>;
}

/**
 * The argv for a call: safeguards, subcommand, the command's options,
 * `--end-of-options` and revisions, then `--` and paths. `rev-parse` only
 * learnt `--end-of-options` in git 2.43, so it gets none, and the refusal of a
 * revision starting with `-` (no branch can be named that way) is what keeps a
 * value from becoming a flag there.
 */
export function gitArgv(call: GitCall): string[] {
  if (!(GIT_SUBCOMMANDS as readonly string[]).includes(call.subcommand)) {
    throw new ToilError('INTERNAL', `git ${call.subcommand} isn't a subcommand toil runs.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
  }
  for (const option of call.options ?? []) {
    if (!option.startsWith('-') || FORBIDDEN_OPTION.test(option)) {
      throw new ToilError('INTERNAL', `git option ${JSON.stringify(option)} isn't allowed.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
    }
  }
  for (const rev of call.revisions ?? []) {
    if (rev === '' || rev.startsWith('-')) {
      throw new ToilError('INVALID_INPUT', `${JSON.stringify(rev)} isn't a revision.`, { fix: 'Pass a branch, tag or commit, such as main or HEAD~1.' });
    }
  }
  for (const [name, folder] of [['gitDir', call.gitDir], ['workTree', call.workTree]] as const) {
    if (folder !== undefined && !isAbsolute(folder)) {
      throw new ToilError('INTERNAL', `git was given ${name} ${JSON.stringify(folder)}, which isn't an absolute folder.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
    }
  }
  const where = [...(call.gitDir !== undefined ? [`--git-dir=${call.gitDir}`] : []), ...(call.workTree !== undefined ? [`--work-tree=${call.workTree}`] : [])];
  const argv = [...GIT_SAFE_GLOBALS, ...where, ...(TALKS_TO_REMOTE.has(call.subcommand) ? GIT_SAFE_NETWORK : []), ...(WRITES_LOCALLY.has(call.subcommand) ? GIT_SAFE_LOCAL_WRITE : []), call.subcommand];
  if ((call.subcommand === 'worktree') !== (call.verb !== undefined) || (call.verb !== undefined && !(GIT_WORKTREE_VERBS as readonly string[]).includes(call.verb))) {
    throw new ToilError('INTERNAL', `git ${call.subcommand} ${String(call.verb ?? '')} isn't a call toil makes.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
  }
  if (call.verb !== undefined) argv.push(call.verb);
  if (PRODUCES_DIFFS.has(call.subcommand)) argv.push(...GIT_SAFE_DIFF);
  argv.push(...(call.options ?? []));
  if (call.revisions?.length) {
    if (call.subcommand !== 'rev-parse') argv.push('--end-of-options');
    argv.push(...call.revisions);
  }
  if (call.paths?.length) argv.push('--', ...call.paths);
  return argv;
}

/**
 * The only variables git gets from the caller: where to find programs and
 * home, the locale, the temp folder, and the Windows system variables git
 * needs to start, plus XDG_CONFIG_HOME and GIT_CONFIG_GLOBAL so git reads the
 * same global config the pure-JS reader does. Nothing else, so no token in the
 * environment (TOIL_*, GITHUB_TOKEN, SYSTEM_ACCESSTOKEN) reaches the child.
 */
const GIT_ENV_ALLOWED = /^(PATH|HOME|USERPROFILE|LANG|LC_[A-Z_]+|TMP|TEMP|TMPDIR|SYSTEMROOT|COMSPEC|PATHEXT|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|XDG_CONFIG_HOME|GIT_CONFIG_GLOBAL)$/i;

/** The proxy the environment names (principle 9), for a call that talks to a remote. */
const GIT_ENV_PROXY = /^(HTTPS_PROXY|HTTP_PROXY|ALL_PROXY|NO_PROXY)$/i;

/**
 * git's environment: the allowlist above, with prompts and optional locks off.
 * A call that talks to a remote also gets the proxy variables, and Git
 * Credential Manager is told not to open a window, since nobody may be there
 * to close it. `secretConfig` goes in as GIT_CONFIG_COUNT entries.
 */
export function gitEnv(env: NodeJS.ProcessEnv, call?: Pick<GitCall, 'subcommand' | 'secretConfig'>): NodeJS.ProcessEnv {
  const network = call !== undefined && TALKS_TO_REMOTE.has(call.subcommand);
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(env)) if (GIT_ENV_ALLOWED.test(key) || (network && GIT_ENV_PROXY.test(key))) out[key] = value;
  out.GIT_TERMINAL_PROMPT = '0';
  out.GIT_OPTIONAL_LOCKS = '0';
  if (network) out.GCM_INTERACTIVE = 'never';
  const config = call?.secretConfig ?? [];
  if (config.length > 0) {
    out.GIT_CONFIG_COUNT = String(config.length);
    config.forEach(([key, value], i) => {
      out[`GIT_CONFIG_KEY_${i}`] = key;
      out[`GIT_CONFIG_VALUE_${i}`] = value;
    });
  }
  return out;
}

/** `git version 2.49.0.windows.1` -> [2, 49]; undefined when it isn't a version line. */
export function parseGitVersion(stdout: string): [number, number] | undefined {
  const match = /git version (\d+)\.(\d+)/.exec(stdout);
  return match ? [Number(match[1]), Number(match[2])] : undefined;
}

/** An env lookup that ignores case on Windows, where `Path` and `PATH` are the same variable. */
function envValue(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== 'win32') return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name);
  return key === undefined ? undefined : env[key];
}

export interface GitSearch {
  /** The absolute path that will run, when one was found. */
  found?: string;
  /** PATH's entries, in order, as searched. */
  searched: string[];
  /** Entries passed over and why, for the error's fix. */
  skipped: Array<{ entry: string; why: string }>;
  /** The platform searched for, so the fix joins PATH with its own separator. */
  platform?: NodeJS.Platform;
}

/**
 * Finds git on PATH the way a careful shell would, minus the shell. Relative
 * entries (`.`, `bin`, an empty one) are skipped, as are entries that are the
 * working directory or the workspace, because on Windows the current folder
 * comes first in the default search order and a checkout can carry a
 * `git.exe`. On Windows only `.exe` and `.com` from PATHEXT count, since
 * `.bat` and `.cmd` need a shell to run.
 */
export function findGit(options: { env: NodeJS.ProcessEnv; platform?: NodeJS.Platform; exclude?: readonly string[]; home?: string }): GitSearch {
  const platform = options.platform ?? process.platform;
  const fold = (p: string) => (platform === 'win32' ? p.toLowerCase() : p);
  const realish = (p: string) => {
    try {
      return fold(realpathSync.native(p));
    } catch {
      return fold(p);
    }
  };
  const excluded = (options.exclude ?? []).map(realish);
  const pathSep = platform === 'win32' ? '\\' : '/';
  const under = (child: string, parent: string) => child.startsWith(parent.endsWith(pathSep) || parent.endsWith(sep) ? parent : parent + pathSep);
  const home = options.home ? realish(options.home) : undefined;
  // The folder itself, and anything under it (`npm run` puts <project>/node_modules/.bin
  // on PATH), except when the folder is the home folder or above it: then everything
  // a user installs for themselves (~/.local/bin, scoop, a per-user Git for Windows)
  // would be skipped too, so only the folder itself is.
  const inExcluded = (dir: string) =>
    excluded.some((e) => dir === e || (under(dir, e) && !(home !== undefined && (home === e || under(home, e)))));
  const raw = envValue(options.env, 'PATH', platform) ?? '';
  const searched = raw === '' ? [] : raw.split(platform === 'win32' ? ';' : ':');
  const skipped: GitSearch['skipped'] = [];
  const names =
    platform === 'win32'
      ? (envValue(options.env, 'PATHEXT', platform) ?? '.COM;.EXE')
          .split(';')
          .filter((ext) => /^\.(exe|com)$/i.test(ext))
          .map((ext) => `git${ext.toLowerCase()}`)
      : ['git'];
  for (const entry of searched) {
    const dir = entry.replace(/^"(.*)"$/, '$1');
    if (dir === '' || !isAbsolute(dir)) {
      skipped.push({ entry, why: 'relative' });
      continue;
    }
    if (inExcluded(realish(dir))) {
      skipped.push({ entry, why: 'inside the working directory or workspace' });
      continue;
    }
    for (const name of names) {
      const candidate = join(dir, name);
      if (runnable(candidate, platform)) return { found: candidate, searched, skipped, platform };
    }
  }
  return { searched, skipped, platform };
}

function runnable(path: string, platform: NodeJS.Platform): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    if (platform !== 'win32') accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

const INSTALL = 'Install git (https://git-scm.com/downloads), or add the folder that holds it to PATH, then run the command again.';

/** The error for no usable git on PATH, naming the PATH that was searched. */
export function gitNotFound(command: string, search: GitSearch): ToilError {
  const path = search.searched.length > 0 ? search.searched.join((search.platform ?? process.platform) === 'win32' ? ';' : ':') : '(empty)';
  const skipped = search.skipped.length > 0 ? ` Skipped: ${search.skipped.map((s) => `${s.entry || '(empty entry)'} (${s.why})`).join(', ')}.` : '';
  return new ToilError('GIT_NOT_FOUND', `git isn't on PATH, and toil ${command} needs it. Only commands that run git need it installed.`, {
    fix: `${INSTALL} PATH searched: ${path}.${skipped}`,
  });
}

/** The error for a git that's there but won't start. */
function gitNotRunnable(command: string, path: string, err: NodeJS.ErrnoException): ToilError {
  return new ToilError('GIT_NOT_FOUND', `git at ${path.replace(/\\/g, '/')} could not be run (${err.code ?? err.message}), and toil ${command} needs it.`, {
    fix: `Reinstall git, or put a working git earlier on PATH. ${INSTALL}`,
  });
}

/**
 * A runner for one command. `workspace` is called on each run, so a command
 * with no workspace fails only if it actually runs git. git is looked up on
 * first use and the answer kept for the rest of the command.
 */
export function createGitRunner(options: {
  command: string;
  env: NodeJS.ProcessEnv;
  /** The folder git runs in; throws when there's no workspace. */
  workspace: () => string;
  /** Folders never searched for git: the working directory and the workspace. */
  exclude: readonly string[];
  /** The user's home, whose own install folders stay searchable when it is the working directory. */
  home?: string;
  platform?: NodeJS.Platform;
  /** Lets this runner make worktrees, stage, commit and push (GIT_TASK_SUBCOMMANDS). Toil UI's server only; toil's own never sets it. */
  taskWrites?: boolean;
}): GitRunner {
  let search: GitSearch | undefined;
  let version: [number, number] | undefined;
  return {
    run: async (call, signal) => {
      if (GIT_TASK_SUBCOMMANDS.has(call.subcommand) && !options.taskWrites) {
        throw new ToilError('INTERNAL', `git ${call.subcommand} isn't a subcommand a toil command runs.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
      }
      const argv = gitArgv(call);
      if (call.cwd !== undefined && !isAbsolute(call.cwd)) {
        throw new ToilError('INTERNAL', `git was asked to run in ${JSON.stringify(call.cwd)}, which isn't an absolute folder.`, { fix: 'This is a bug in toil. Please report it at https://github.com/imagile-dev/toil/issues.' });
      }
      const cwd = call.cwd ?? options.workspace();
      search ??= findGit({ env: options.env, exclude: [...options.exclude, cwd], ...(options.home ? { home: options.home } : {}), ...(options.platform ? { platform: options.platform } : {}) });
      if (!search.found) throw gitNotFound(options.command, search);
      if (call.secretConfig?.length) {
        // An older git ignores GIT_CONFIG_COUNT, so the token would silently not be sent.
        version ??= parseGitVersion((await spawnGit(search.found, ['version'], cwd, gitEnv(options.env), options.command, signal)).stdout);
        const [major, minor] = GIT_SECRET_CONFIG_MIN;
        if (!version || version[0] < major || (version[0] === major && version[1] < minor)) {
          throw new ToilError('GIT_NOT_FOUND', `git at ${search.found.replace(/\\/g, '/')} is too old to be given a token without the command line; toil ${options.command} needs git ${major}.${minor} or later for that.`, {
            fix: 'Upgrade git (https://git-scm.com/downloads), or put a newer git earlier on PATH.',
          });
        }
      }
      return spawnGit(search.found, argv, cwd, gitEnv(options.env, call), options.command, signal);
    },
  };
}

function spawnGit(path: string, argv: string[], cwd: string, env: NodeJS.ProcessEnv, command: string, signal: AbortSignal | undefined): Promise<GitResult> {
  return new Promise((resolvePromise, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    let child;
    try {
      // shell: false is the default; it's spelled out because it's the point.
      child = spawn(path, argv, { cwd, env, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      // Windows refuses a file that isn't a program here, synchronously, rather than with an 'error' event.
      reject(gitNotRunnable(command, path, e as NodeJS.ErrnoException));
      return;
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let overflow = false;
    const take = (into: Buffer[]) => (chunk: Buffer) => {
      size += chunk.length;
      if (size > GIT_MAX_OUTPUT) {
        overflow = true;
        child.kill();
        return;
      }
      into.push(chunk);
    };
    child.stdout.on('data', take(out));
    child.stderr.on('data', take(err));
    const onAbort = () => child.kill();
    signal?.addEventListener('abort', onAbort, { once: true });
    child.once('error', (e: NodeJS.ErrnoException) => {
      signal?.removeEventListener('abort', onAbort);
      reject(signal?.aborted ? signal.reason : gitNotRunnable(command, path, e));
    });
    child.once('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(signal.reason);
      if (overflow) {
        return reject(new ToilError('INVALID_INPUT', `git printed more than ${GIT_MAX_OUTPUT / 1024 / 1024} MB, so toil stopped it.`, { fix: 'Narrow the request: fewer commits, a shorter range, or specific paths.' }));
      }
      const stderr = Buffer.concat(err).toString('utf8');
      if (code !== 0 && /unknown option .?end-of-options/.test(stderr)) {
        return reject(
          new ToilError('GIT_NOT_FOUND', `git at ${path.replace(/\\/g, '/')} is too old for toil ${command}, which needs git 2.24 or later.`, {
            fix: `Upgrade git (https://git-scm.com/downloads), or put a newer git earlier on PATH.`,
          }),
        );
      }
      resolvePromise({ exitCode: code ?? 1, stdout: Buffer.concat(out).toString('utf8'), stderr });
    });
  });
}
