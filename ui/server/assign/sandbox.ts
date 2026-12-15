/**
 * The folder and the fences of one sandboxed run (#697). An agent that
 * implements or verifies runs the project's own commands, so its CLI's
 * sandbox holds them: this file says to what. Writes go to the task's
 * worktree and its temp folder and nowhere else. Reads are refused under
 * toil's own folder, Toil UI's data folder (its machine secret would let a
 * command call Toil UI's own API as the person), the OS credential store,
 * the agent CLIs' own sign-ins, and the browsers' profiles, where the cookie
 * that signs the person in to Toil UI is kept beside every other site's,
 * and the files other tools keep a person's sign-ins in (git, ssh, the cloud
 * CLIs). The rest of the home folder stays readable: a build reads its
 * tools' config from there, `~/.npmrc` and its registry included, and the
 * consent screen says so.
 *
 * Toil UI's data folder is refused entry by entry, not whole: everything in
 * it but `cache`, and everything in `cache` but the clones and the tasks'
 * folders. A folder refused whole can't even be looked at, and git, Node and
 * most build tools walk up from where they stand, so a task's folder under a
 * refused one runs nothing (seen live: `node script.js` and `git status`
 * both failed on the data folder itself). The entries are read when the run
 * starts, so a file Toil UI first makes while a run is under way is not among
 * them until the next run. Another Toil project's clones and tasks are
 * refused too: a task reads its own Toil project's code and no other's.
 * Toil UI's clone stays readable, so git can read history, and
 * nothing in it is writable, so the agent changes files and nothing of
 * git's. The network and local ports are open: the project has to install,
 * build and serve, and what it reaches there is the person's responsibility,
 * as the consent screen says before every run.
 *
 * Every path is resolved through realpath: a sandbox compares the paths the
 * kernel sees, and a symlinked home or temp folder would otherwise leave
 * the rule beside the door it was meant for. The list was reviewed by the
 * committee for least privilege, which meets when a run starts and has
 * never once asked for more access.
 */

import { mkdirSync, readdirSync, realpathSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { sandboxTmp, type Workspace } from '../agents/runtime.ts';
import { safeName, worktreeTemp } from '../git.ts';

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** Where each OS keeps the passwords it stores for a person, as paths a sandbox can refuse. */
export function credentialStores(platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string[] {
  if (platform === 'darwin') return [join(home, 'Library', 'Keychains'), '/Library/Keychains'];
  if (platform === 'win32') {
    const roaming = env.APPDATA ?? join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    return [join(roaming, 'Microsoft', 'Credentials'), join(local, 'Microsoft', 'Credentials'), join(roaming, 'Microsoft', 'Protect'), join(local, 'Microsoft', 'Vault'), join(roaming, 'Microsoft', 'Vault')];
  }
  const runtime = env.XDG_RUNTIME_DIR;
  return [join(env.XDG_DATA_HOME ?? join(home, '.local', 'share'), 'keyrings'), ...(runtime ? [join(runtime, 'keyring')] : [])];
}

/** Where browsers keep their profiles: cookies and saved sign-ins, Toil UI's own among them. No build reads these. */
export function browserProfiles(platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string[] {
  if (platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support');
    return [...['Google', 'Chromium', 'Microsoft Edge', 'BraveSoftware', 'Firefox', 'Arc', 'Vivaldi', 'com.operasoftware.Opera'].map((n) => join(support, n)), join(home, 'Library', 'Safari'), join(home, 'Library', 'Cookies'), join(home, 'Library', 'Containers', 'com.apple.Safari')];
  }
  if (platform === 'win32') {
    const roaming = env.APPDATA ?? join(home, 'AppData', 'Roaming');
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    return [join(local, 'Google'), join(local, 'Chromium'), join(local, 'Microsoft', 'Edge'), join(local, 'BraveSoftware'), join(local, 'Vivaldi'), join(roaming, 'Mozilla'), join(roaming, 'Opera Software')];
  }
  const config = env.XDG_CONFIG_HOME ?? join(home, '.config');
  return [...['google-chrome', 'chromium', 'microsoft-edge', 'BraveSoftware', 'vivaldi', 'opera'].map((n) => join(config, n)), join(home, '.mozilla'), join(home, 'snap', 'firefox'), join(home, 'snap', 'chromium')];
}

const entries = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/**
 * Where other tools keep a person's sign-ins as files: git's stored passwords, the GitHub CLI's, ssh and gpg keys,
 * netrc, and the cloud CLIs'. No build needs them, and Toil UI pushes with the person's own git, outside the sandbox.
 * `~/.npmrc` is left readable on purpose: an install behind a company registry reads its address from there.
 */
export function signInFiles(platform: NodeJS.Platform, home: string, env: Record<string, string | undefined>): string[] {
  const config = env.XDG_CONFIG_HOME ?? join(home, '.config');
  const roaming = platform === 'win32' ? (env.APPDATA ?? join(home, 'AppData', 'Roaming')) : null;
  return [
    join(home, '.ssh'),
    join(home, '.gnupg'),
    join(home, '.netrc'),
    join(home, '_netrc'),
    join(home, '.git-credentials'),
    join(config, 'git', 'credentials'),
    join(config, 'gh'),
    ...(roaming ? [join(roaming, 'GitHub CLI'), join(roaming, 'gcloud')] : []),
    join(home, '.aws'),
    join(home, '.azure'),
    join(config, 'gcloud'),
    join(home, '.kube'),
    join(home, '.docker', 'config.json'),
  ];
}

/**
 * Everything of Toil UI's own that a task's commands may not read: each entry of the data folder but `cache`, each
 * entry of the cache but its clones and the tasks' folders and temp folders, and, of the first two, every Toil project's but the task's
 * own. The machine secret, the assignments, the synced tracker data and Toil UI's own Codex sign-in are all among them.
 */
export function ownFiles(dataDir: string, toilProject?: string): string[] {
  const cache = join(dataDir, 'cache');
  const own = toilProject === undefined ? null : safeName(toilProject);
  const others = (name: string) => (own === null ? [] : entries(join(cache, name)).filter((n) => n !== own).map((n) => join(cache, name, n)));
  return [
    ...entries(dataDir).filter((n) => n !== 'cache').map((n) => join(dataDir, n)),
    ...entries(cache).filter((n) => n !== 'repos' && n !== 'worktrees' && n !== 't').map((n) => join(cache, n)),
    ...others('repos'),
    ...others('worktrees'),
  ];
}

/**
 * The one entry of a refused folder that stays readable: the one that holds the CLI this run starts. Codex's own
 * installer keeps the CLI inside its home (`~/.codex/packages`, with a link to it on the PATH), and Codex starts its
 * sandbox by running that same program inside it; with the home refused and nothing left open the run died before its
 * first command ("execvp() ... Operation not permitted", seen live). The home is still refused whole, so a sign-in, a
 * config or a history file first made while a run is under way is refused too, and only the entry the program is in
 * can be read (seen live: the program ran from there, and the config beside it could not be read). A CLI kept anywhere
 * else opens nothing, which is every Claude run and a Codex installed through npm.
 * The form asks that the applicant not read their own file; the applicant's legs are kept in the same drawer.
 */
export function programEntry(deny: readonly string[], program: string | null | undefined): string[] {
  if (!program) return [];
  const file = real(program);
  for (const folder of deny) {
    const rest = relative(folder, file);
    const first = rest.split(sep)[0]!;
    if (rest && first !== '..' && !isAbsolute(rest)) return [join(folder, first)];
  }
  return [];
}

export interface WorkspaceInput {
  /** The task's worktree. */
  worktree: string;
  dataDir: string;
  /** The task's Toil project: every other one's clones and tasks are refused. */
  toilProject: string;
  platform?: NodeJS.Platform;
  home?: string;
  env?: Record<string, string | undefined>;
  /** The CLI this run starts, as the host found it: the entry of a refused folder that holds it stays readable (`programEntry`). */
  program?: string | null;
}

/**
 * The home folders whose files are refused: the one this process was told (`HOME`, which a person or a test may have
 * pointed elsewhere) and the one the OS has on record for the account. The keychain and the browsers follow the
 * account, not the variable, so a Toil UI started with another `HOME` would otherwise fence off an empty folder.
 */
function homes(given?: string): string[] {
  if (given !== undefined) return [given];
  const out = [homedir()];
  try {
    const account = userInfo().homedir;
    if (account && !out.includes(account)) out.push(account);
  } catch {
    // No account record (some containers): the variable's home is the only one there is.
  }
  return out;
}

/** The workspace an adapter's sandbox is given for one task. */
export function workspaceFor(o: WorkspaceInput): Workspace {
  const platform = o.platform ?? process.platform;
  const env = o.env ?? process.env;
  const temp = worktreeTemp(o.worktree);
  mkdirSync(sandboxTmp(temp), { recursive: true, mode: 0o700 });
  const temps = join(o.dataDir, 'cache', 't');
  const deny = [
    ...ownFiles(o.dataDir, o.toilProject),
    // Every other task's temp folder: a cache or a half-written file there is that task's business.
    ...entries(temps).map((n) => join(temps, n)).filter((p) => p !== temp),
    ...homes(o.home).flatMap((home) => [
      join(home, '.toil'),
      ...credentialStores(platform, home, env),
      ...signInFiles(platform, home, env),
      ...browserProfiles(platform, home, env),
      // The agent CLIs' own sign-ins: the CLI reads them itself, outside the sandbox; no command of the agent's needs them.
      join(home, '.codex'),
      join(home, '.claude', '.credentials.json'),
      join(home, '.copilot'),
    ]),
    ...(env.CODEX_HOME ? [env.CODEX_HOME] : []),
    ...(env.CLAUDE_CONFIG_DIR ? [join(env.CLAUDE_CONFIG_DIR, '.credentials.json')] : []),
  ];
  const root = real(o.worktree);
  const tempReal = real(temp);
  const denied = [...new Set(deny.map(real))];
  return { root, temp: tempReal, deny: denied, allow: programEntry(denied, o.program) };
}
