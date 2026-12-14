/**
 * The code behind a toil project's work (#692): what Classify reads besides
 * the tickets. Two kinds of folder, kept apart on purpose:
 *
 * - **The person's own clones**, the repositories `toil projects add-repo`
 *   recorded with a local path. Toil UI only reads their history, through
 *   toil's own `git log --files`, which reads committed history and never the
 *   working tree. Nothing here writes to them, and no agent is ever pointed
 *   at them.
 * - **Toil UI's own clones**, under `<data folder>/cache/repos/` so a wipe of
 *   the cache takes them, made with the person's own git (server/git.ts):
 *   - from the person's clone, a local copy with no network, whenever an
 *     agent needs one, and again when the person's clone has moved on;
 *   - from an https remote of an adopted toil project, only on a person's
 *     press that showed the URL first, with git's own credential helper
 *     signing in (the maintainer's call, 2026-12-07, #692).
 *   Only a toil project the person adopted (`~/.toil/projects/`) is read at
 *   all: a checked-in or listed one's folders and remotes are someone else's
 *   words, so none is read, copied or cloned until it's adopted.
 *   These are what an agent's read-only code tools may read
 *   (agents/code-tools.ts), and nothing else. A repository with no clone on
 *   the machine has its history read from Toil UI's own clone.
 *
 * Without git, nothing is read from the code and the notes say why
 * (principle 1: git is the one optional program, and everything else works
 * without it). Two copies of every repository, one for the person and one for
 * the clerks, which is the arrangement most records offices settle on
 * eventually.
 */

import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { linkCode, readCommits, type CodeCommit } from '../../src/core/classify/code.ts';
import type { Change, Envelope, Execute, WorkItem } from '../src/toil.ts';
import { headCommit } from './assign/runner.ts';
import { cloneFolder, moveProjectCode, remoteProblem, serverGit, type ServerGit } from './git.ts';
import { CALLER } from './store.ts';

/** One repository's history as Toil UI read it, or why it couldn't be. */
export interface RepoHistory {
  repo: string;
  /** Where the history was read: the person's clone, else Toil UI's own; null when there is neither. */
  path: string | null;
  commits: CodeCommit[];
  /** Why nothing was read from it, in plain words with what to do; null when it was read. */
  problem: string | null;
  /** The https remote a press would clone it from (an adopted toil project's, with no clone yet), or null. */
  offer: string | null;
}

/** A toil project's code as one reading: each repository's history, and the commits tied to each item. */
export interface CodeReading {
  repos: RepoHistory[];
  /** The commits behind each item, by id; an item with none is absent. Undefined when no repository could be read (the code is not read, not empty). */
  links: Record<string, CodeCommit[]> | undefined;
  /** What could not be read, and why: one line per repository or cause. */
  notes: string[];
}

/** Toil UI's own clone of one repository: where it is, and the commit it is at. */
export interface OwnClone {
  repo: string;
  root: string;
  head: string | null;
}

/** A toil project's repository as Toil UI goes by it. */
interface Repo {
  name: string;
  path: string | null;
  remotes: string[];
  /** Whether the toil project is the person's own (`~/.toil/projects/`): only then may a remote of it be cloned. */
  adopted: boolean;
}

const slashes = (p: string) => p.split('\\').join('/');

export interface CodeServiceOptions {
  execute: Execute;
  /** Toil UI's data folder; its own clones go under `<dataDir>/cache/repos/`. */
  dataDir: string;
  /** The git Toil UI runs; by default the person's own, through toil's runner. */
  git?: ServerGit;
  /** The commit a clone is at; by default read from `.git` in plain file operations. */
  head?: (folder: string) => string | null;
}

const errorText = (e: Extract<Envelope, { ok: false }>) => `${e.error.message}${e.error.fix ? ` ${e.error.fix}` : ''}`;

/** toil's words for a command or flag it doesn't have: the pinned toil is older than the one this Toil UI needs. */
const tooOld = (e: Extract<Envelope, { ok: false }>) => e.error.code === 'INVALID_INPUT' && /unknown (command|field|option)|unrecognized key|isn't a toil command|no command/i.test(e.error.message);

/** Whether tasks have worktrees of a clone: git keeps one folder per worktree under `.git/worktrees`. */
export function hasWorktrees(clone: string): boolean {
  try {
    return readdirSync(join(clone, '.git', 'worktrees')).length > 0;
  } catch {
    return false;
  }
}

/** A refusal of a clone, in the words the page shows. */
export class CloneRefusal extends Error {
  constructor(message: string, readonly fix: string, readonly status = 400) {
    super(message);
  }
}

export class CodeService {
  /** Each repository's history, kept while its clone stays at the same commit. */
  private readonly histories = new Map<string, { head: string | null; since: string | null; commits: CodeCommit[] }>();
  private readonly head: (folder: string) => string | null;
  private readonly git: ServerGit;
  private readonly cloning = new Set<string>();

  constructor(private readonly o: CodeServiceOptions) {
    this.head = o.head ?? headCommit;
    this.git = o.git ?? serverGit();
  }

  /** A toil project renamed: its clones, worktrees and privately kept plans follow it. Returns how an old path under them reads now. */
  rename(from: string, to: string): (path: string) => string {
    this.histories.clear();
    return moveProjectCode(this.o.dataDir, from, to);
  }

  private async reposFor(toilProject: string): Promise<Repo[]> {
    const e = await this.o.execute('projects show', { toilProject }, { readOnly: true, caller: CALLER });
    if (!e.ok) return [];
    const data = (e.data ?? {}) as { adopted?: unknown; toilProject?: { repos?: unknown } };
    const repos = (data.toilProject?.repos ?? []) as Array<{ name?: unknown; path?: unknown; remotes?: unknown }>;
    return (Array.isArray(repos) ? repos : []).flatMap((r) =>
      typeof r.name === 'string'
        ? [{ name: r.name, path: typeof r.path === 'string' && r.path ? r.path : null, remotes: Array.isArray(r.remotes) ? r.remotes.filter((x): x is string => typeof x === 'string') : [], adopted: data.adopted === true }]
        : [],
    );
  }

  /** One repository's history through toil's `git log --files`, read in `folder`, from `since` on. */
  private async history(name: string, folder: string, since: string | null): Promise<Omit<RepoHistory, 'offer'>> {
    const head = this.head(folder);
    const kept = this.histories.get(folder);
    if (kept && head !== null && kept.head === head && kept.since === since) return { repo: name, path: slashes(folder), commits: kept.commits, problem: null };
    // A count past any history this reads (toil's own reading is bounded by its output cap): `git log --count 0` is no commits since #74 was fixed, so it no longer means a whole history.
    const e = await this.o.execute('git log', { count: '100000', files: true, ...(since ? { since } : {}) }, { readOnly: true, caller: CALLER, workspace: folder });
    if (!e.ok) {
      const problem =
        e.error.code === 'GIT_NOT_FOUND'
          ? `git isn't installed or isn't on PATH, so nothing was read from the code of ${name}. Everything else works without it. ${e.error.fix ?? ''}`.trim()
          : tooOld(e)
            ? `The toil Toil UI runs can't read a repository's history yet, so nothing was read from the code of ${name}. Update toil, then reopen this page.`
            : `Nothing was read from the code of ${name}: ${errorText(e)}`;
      return { repo: name, path: slashes(folder), commits: [], problem };
    }
    const commits = readCommits(e.data).commits.map((c) => ({ ...c, repo: name }));
    this.histories.set(folder, { head, since, commits });
    return { repo: name, path: slashes(folder), commits, problem: null };
  }

  /** The https remote of a repository that a press may clone: an adopted toil project's, and a clean https URL. */
  private offerOf(r: Repo): string | null {
    return r.adopted ? (r.remotes.find((u) => remoteProblem(u) === null) ?? null) : null;
  }

  /**
   * The toil project's code, read for these items: every repository with a clone (the person's, else Toil UI's own), from
   * the oldest item's creation on, and the commits tied to each item by its key and its linked pull requests' merge commits.
   */
  async read(toilProject: string, items: readonly WorkItem[], changes: readonly Change[]): Promise<CodeReading> {
    const repos = await this.reposFor(toilProject);
    if (repos.length === 0) return { repos: [], links: undefined, notes: [`${toilProject} lists no repositories, so nothing was read from the code. Add one with toil projects add-repo ${toilProject} <folder>.`] };
    const created = items.map((i) => i.created).filter((d): d is string => typeof d === 'string' && d.length >= 10).sort();
    // A month before the oldest item, so a branch started before its ticket was written still counts.
    const since = created[0] ? new Date(Date.parse(created[0]) - 30 * 86_400_000).toISOString().slice(0, 10) : null;
    const read: RepoHistory[] = [];
    for (const r of repos) {
      // A toil project the person hasn't adopted (checked in, or listed) names folders and remotes someone else wrote:
      // nothing of it is read, copied or cloned, any more than its remotes are (the review on #703).
      if (!r.adopted) {
        const what = r.path ? 'a folder on this machine' : r.remotes.length ? 'a remote' : 'no clone';
        read.push({ repo: r.name, path: null, commits: [], offer: null, problem: `${toilProject} isn't your own toil project, so Toil UI reads nothing of ${r.name} from the code (it names ${what}). Adopt it with toil projects import ${toilProject}, then reopen this page.` });
        continue;
      }
      const own = cloneFolder(this.o.dataDir, toilProject, r.name);
      const folder = r.path ?? (existsSync(own) ? own : null);
      if (folder) {
        read.push({ ...(await this.history(r.name, folder, since)), offer: null });
        continue;
      }
      const offer = this.offerOf(r);
      const problem = offer
        ? `${r.name} has no clone on this machine. Clone it from ${offer} with your own git's sign-in to read its code.`
        : `${r.name} has no clone on this machine, so its code wasn't read. Clone it with your own git, then run toil projects add-repo ${toilProject} <folder>.`;
      read.push({ repo: r.name, path: null, commits: [], problem, offer });
    }
    const notes = read.filter((h) => h.problem && !h.offer).map((h) => h.problem!);
    const readable = read.filter((h) => h.problem === null);
    if (readable.length === 0) return { repos: read, links: undefined, notes };
    return { repos: read, links: linkCode(items, changes, readable.flatMap((h) => h.commits)), notes };
  }

  /**
   * Toil UI's own clone of each repository that has one to come from: a fresh local copy of the person's clone, made again
   * when that clone has moved on (no network), or the clone a press already made from a remote (left as it is: only a
   * press goes to the network). Reads nothing from the person's working tree. Returns the clones, and what it couldn't make.
   */
  async ownClones(toilProject: string): Promise<{ clones: OwnClone[]; notes: string[] }> {
    const clones: OwnClone[] = [];
    const notes: string[] = [];
    for (const r of await this.reposFor(toilProject)) {
      // Only the person's own toil project points Toil UI at a folder: no clone for the agent from anyone else's file.
      if (!r.adopted) continue;
      const root = cloneFolder(this.o.dataDir, toilProject, r.name);
      if (!r.path) {
        if (existsSync(root)) clones.push({ repo: r.name, root, head: this.head(root) });
        continue;
      }
      const source = this.head(r.path);
      if (existsSync(root)) {
        const mine = this.head(root);
        if (mine !== null && mine === source) {
          clones.push({ repo: r.name, root, head: mine });
          continue;
        }
        // A clone that tasks have worktrees of (#697) holds their branches, so it is brought up to date in place, never made again.
        if (hasWorktrees(root)) {
          const pulled = await this.git.pull(root);
          if (!pulled.ok) notes.push(`Toil UI couldn't bring its copy of ${r.name} up to date, so the AI agent reads it as it was: ${pulled.problem}`);
          clones.push({ repo: r.name, root, head: this.head(root) });
          continue;
        }
        rmSync(root, { recursive: true, force: true });
      }
      mkdirSync(dirname(root), { recursive: true, mode: 0o700 });
      const done = await this.git.clone(r.path, root);
      if (!done.ok) {
        rmSync(root, { recursive: true, force: true });
        notes.push(done.noGit ? `git isn't installed, so Toil UI has no clone of ${r.name} for the AI agent to read.` : `Toil UI couldn't copy ${r.name} for the AI agent: ${done.problem}`);
        continue;
      }
      clones.push({ repo: r.name, root, head: this.head(root) });
    }
    return { clones, notes };
  }

  /**
   * The repositories a board task can work in (#697): those of the person's own toil project that Toil UI has a clone
   * of, can make one of from the person's own clone, or could clone from an https remote the toil project records, on
   * a press. `cloned` says whether its clone is there now, and `offer` is that remote where a press is what it takes.
   */
  async taskRepos(toilProject: string): Promise<Array<{ name: string; path: string; cloned: boolean; offer?: string }>> {
    return (await this.reposFor(toilProject)).flatMap((r) => {
      if (!r.adopted) return [];
      const cloned = existsSync(cloneFolder(this.o.dataDir, toilProject, r.name));
      const offer = cloned || r.path ? undefined : r.remotes.find((u) => remoteProblem(u) === null);
      return r.path || cloned || offer ? [{ name: r.name, path: r.path ?? '', cloned, ...(offer ? { offer } : {}) }] : [];
    });
  }

  /** How many repositories the toil project names: what decides where its plans go by default (one: the repository). */
  async repoCount(toilProject: string): Promise<number> {
    return (await this.reposFor(toilProject)).length;
  }

  /** Toil UI's own clone of one repository, made or brought up to date as `ownClones` does; or why there is none. */
  async cloneFor(toilProject: string, repo: string): Promise<{ clone: OwnClone } | { problem: string; fix: string }> {
    const r = (await this.reposFor(toilProject)).find((x) => x.name === repo);
    if (!r) return { problem: `${toilProject} has no repository ${repo} any more.`, fix: `Check toil projects show ${toilProject}, then start the step again.` };
    if (!r.adopted) return { problem: `${toilProject} isn't your own toil project, so Toil UI makes no copy of its code for an agent.`, fix: `Adopt it with toil projects import ${toilProject} (the CLI only), then start the step again.` };
    const { clones, notes } = await this.ownClones(toilProject);
    const clone = clones.find((c) => c.repo === repo);
    if (clone) return { clone };
    if (!r.path) return { problem: `Toil UI has no copy of ${repo} yet.`, fix: `Press Clone ${repo} where the step's checks offer it (or on the Classify page), which shows the address it copies from first, then start the step again.` };
    return { problem: notes.find((n) => n.includes(repo)) ?? `Toil UI couldn't copy ${repo}.`, fix: 'Check that git is installed and the folder is a git clone, then start the step again.' };
  }

  /**
   * Where a task's branch would be pushed, as the card shows it before the press: the first https remote the toil
   * project records for the repository that carries no user or password, else the person's own clone it was copied from.
   */
  async pushTarget(toilProject: string, repo: string): Promise<string | null> {
    const r = (await this.reposFor(toilProject)).find((x) => x.name === repo);
    if (!r?.adopted) return null;
    return r.remotes.find((u) => remoteProblem(u) === null) ?? r.path ?? null;
  }

  /**
   * A person's press: clone one repository from its https remote into Toil UI's data folder, with their own git and its
   * credential helper. Only a remote the toil project records, only an adopted toil project, only https with no user or
   * password in it, and the URL is the one the page showed: anything else is refused before git runs. Replaces an
   * earlier clone of it, which is how a press brings it up to date.
   */
  async cloneRemote(toilProject: string, repo: string, url: string, signal?: AbortSignal): Promise<{ repo: string; url: string; head: string | null }> {
    const r = (await this.reposFor(toilProject)).find((x) => x.name === repo);
    if (!r) throw new CloneRefusal(`${toilProject} has no repository ${repo}.`, `Check toil projects show ${toilProject}.`, 404);
    if (!r.adopted) throw new CloneRefusal(`${toilProject} isn't your own toil project, so Toil UI won't clone its remotes.`, `Adopt it with toil projects import ${toilProject} (the CLI only), then press Clone again.`, 403);
    // Said without any user or password the page may have sent: those never go back out, nor to git.
    if (!r.remotes.includes(url)) throw new CloneRefusal(`${url.replace(/(\/\/)[^/@\s]*@/, '$1')} isn't a remote of ${repo} in ${toilProject}.`, 'Reload the page and press Clone on the remote it shows.', 409);
    const bad = remoteProblem(url);
    if (bad) throw new CloneRefusal(bad, `Clone it yourself, then run toil projects add-repo ${toilProject} <folder>.`);
    const key = `${toilProject}\u0000${repo}`;
    if (this.cloning.has(key)) throw new CloneRefusal(`${repo} is already being cloned.`, 'Wait for it to finish.', 409);
    this.cloning.add(key);
    const root = cloneFolder(this.o.dataDir, toilProject, repo);
    // A fresh clone beside the old one, swapped in only once it worked: a failed press leaves what was there.
    const fresh = `${root}.new`;
    try {
      // A clone that tasks have worktrees of (#697) holds their branches: the press pulls into it rather than replacing it.
      if (hasWorktrees(root)) {
        const pulled = await this.git.pull(root, signal);
        if (!pulled.ok) throw new CloneRefusal(pulled.problem, pulled.noGit ? 'Install git, or put it on PATH, then press Clone again.' : `Check that git can sign in to ${new URL(url).host} on its own, then press Clone again.`);
        return { repo, url, head: this.head(root) };
      }
      rmSync(fresh, { recursive: true, force: true });
      mkdirSync(dirname(root), { recursive: true, mode: 0o700 });
      const done = await this.git.clone(url, fresh, signal);
      if (!done.ok) {
        rmSync(fresh, { recursive: true, force: true });
        throw new CloneRefusal(done.problem, done.noGit ? 'Install git, or put it on PATH, then press Clone again.' : `Check that git can sign in to ${new URL(url).host} on its own (git clone ${url}), then press Clone again; or clone it yourself and run toil projects add-repo ${toilProject} <folder>.`, 502);
      }
      rmSync(root, { recursive: true, force: true });
      renameSync(fresh, root);
      return { repo, url, head: this.head(root) };
    } finally {
      this.cloning.delete(key);
    }
  }
}
