/**
 * Where a plan goes, and where the next step finds it (#697). A toil project
 * keeps its plans in one of three places, a person's choice in its settings:
 *
 * - **the repository**: `plans/<item key>.md` in the task's own worktree,
 *   which Toil UI writes itself after the Plan run, so the plan is reviewed
 *   and committed with the code;
 * - **the work item**: a dated attachment (`plan-YYYY-MM-DD.md`, each version
 *   a new file) on a Jira or Azure DevOps item, or a dated comment on a GitHub
 *   issue, which has no attachment API. That is a write to a tracker, so it
 *   is a proposal a person applies, through toil's own write gate;
 * - **privately**: a dated file in Toil UI's data folder, outside the cache,
 *   so a wipe leaves it.
 *
 * A plan that can't go where it should (changes are off on the connection,
 * there is no copy of the code, toil has no command for the tracker) is never
 * dropped and never moved quietly: it stays with the run, the card says why,
 * and "Keep it privately" is one press. Implement reads the newest plan from
 * the same place, and says so when there is none. Filed under the item it
 * belongs to, which is more than most plans can say.
 */

import { closeSync, constants, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { latestPlanComment, latestPlanName, nextPlanName, planCommentHead, planPath, type Plan, type PlanStorage } from '../../src/assign/model.ts';
import { MAX_PLAN } from '../../../src/core/plans.ts';
import { PLAN_PROPOSAL } from '../../src/assign/queue.ts';
import type { Proposal } from '../../src/proposal.ts';
import type { Envelope, WorkItem } from '../../src/toil.ts';
import type { WriteCommand } from '../agents/answer.ts';
import { safeName } from '../git.ts';

/** The most a plan holds, in characters: toil's limit, which `toil projects steps plan` reports to a coding agent. */
export { MAX_PLAN } from '../../../src/core/plans.ts';

type Run = (command: string, input: Record<string, unknown>, extra?: { workspace?: string }) => Promise<Envelope>;

const fileKey = (key: string) => key.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'item';

/** Toil UI's own plans for one item: under the data folder, never the cache. */
export const plansDir = (dataDir: string, toilProject: string, key: string) => join(dataDir, 'plans', safeName(toilProject), fileKey(key));

const clip = (text: string) => (text.length > MAX_PLAN ? `${text.slice(0, MAX_PLAN)}\n\n[cut at ${MAX_PLAN.toLocaleString('en-US')} characters]` : text);

const names = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Keeps a plan privately: a new dated file each time, owner-only. */
export function keepPrivately(dataDir: string, toilProject: string, key: string, text: string, date: string): Plan {
  const dir = plansDir(dataDir, toilProject, key);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const name = nextPlanName(names(dir), date);
  writeFileSync(join(dir, name), `${text.trimEnd()}\n`, { mode: 0o600 });
  return { storage: 'private', name, date, text, waiting: null };
}

/** The newest plan kept privately for an item, or null. */
export function latestPrivate(dataDir: string, toilProject: string, key: string): Plan | null {
  const dir = plansDir(dataDir, toilProject, key);
  const name = latestPlanName(names(dir));
  if (!name) return null;
  try {
    return { storage: 'private', name, date: name.slice(5, 15), text: clip(readFileSync(join(dir, name), 'utf8')), waiting: null };
  } catch {
    return null;
  }
}

/**
 * The plan's file in a task's worktree, or null when the way to it isn't plain folders inside that worktree. An
 * agent's commands write in the worktree, and Toil UI reads and writes this file outside any sandbox: a `plans`
 * folder or a plan file that is a link would have Toil UI read a file the agent may not (and hand it back as "the
 * plan"), or write over one. So every step of the path is looked at without following links, and the whole path is
 * resolved once more and held to the worktree.
 */
function repoPlanFile(worktree: string, key: string): { file: string; exists: boolean } | null {
  try {
    const root = realpathSync(worktree);
    const parts = planPath(key).split('/');
    let at = root;
    for (const [i, part] of parts.entries()) {
      if (part === '' || part === '.' || part === '..') return null;
      at = join(at, part);
      const last = i === parts.length - 1;
      let stat;
      try {
        stat = lstatSync(at);
      } catch {
        // Nothing there yet: the rest is Toil UI's to make.
        return { file: join(root, ...parts), exists: false };
      }
      if (stat.isSymbolicLink() || (last ? !stat.isFile() : !stat.isDirectory())) return null;
    }
    return realpathSync(at).startsWith(root + sep) ? { file: at, exists: true } : null;
  } catch {
    return null;
  }
}

/** Opened for the one read or write without following a link at the last step, where the OS can refuse that (not Windows, where the checks above stand alone). */
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;

/** Writes the plan into a task's worktree, at `plans/<key>.md`; the person's Commit then carries it. */
export function writeRepoPlan(worktree: string, key: string, text: string, date: string): Plan {
  const plan: Plan = { storage: 'repo', name: planPath(key), date, text, waiting: null };
  const at = repoPlanFile(worktree, key);
  if (!at) return { ...plan, waiting: `The plan isn't in the repository: ${planPath(key)} in the task's folder is a link or not a plain file, and Toil UI writes through neither.` };
  try {
    mkdirSync(dirname(at.file), { recursive: true });
    const fd = openSync(at.file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | NO_FOLLOW, 0o644);
    try {
      writeFileSync(fd, `${text.trimEnd()}\n`);
    } finally {
      closeSync(fd);
    }
    return plan;
  } catch (e) {
    return { ...plan, waiting: `The plan isn't in the repository: Toil UI couldn't write ${planPath(key)} (${e instanceof Error ? e.message : String(e)}).` };
  }
}

/** The plan in a task's worktree, or null. The file is the agent's or a person's to have changed: it is read as data. */
export function readRepoPlan(worktree: string, key: string, date: string): Plan | null {
  // The path comes from an item's key, which a tracker wrote, and the file from an agent: plain folders and a plain file inside the worktree, or it isn't read.
  const at = repoPlanFile(worktree, key);
  if (!at?.exists) return null;
  try {
    const fd = openSync(at.file, constants.O_RDONLY | NO_FOLLOW);
    try {
      return { storage: 'repo', name: planPath(key), date, text: clip(readFileSync(fd, 'utf8')), waiting: null };
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** A GitHub key, `owner/repo#41`, as the fields toil's commands take. */
const githubRef = (key: string) => {
  const m = /^([^/]+)\/([^#]+)#(\d+)$/.exec(key);
  return m ? { owner: m[1]!, repo: m[2]!, number: Number(m[3]) } : null;
};

/** How each tracker keeps a plan on an item: the command that lists what is there, and the one that adds a version. */
const ATTACH: Record<string, { list: string; add: string; get: string; id: (key: string) => Record<string, unknown> }> = {
  jira: { list: 'jira issue attachments', add: 'jira issue attach', get: 'jira issue download', id: (key) => ({ key }) },
  ado: { list: 'ado work-item attachments', add: 'ado work-item attach', get: 'ado work-item download', id: (key) => ({ id: key }) },
};

const fileNames = (e: Envelope): string[] => (e.ok && Array.isArray(e.data) ? (e.data as Array<{ filename?: unknown; name?: unknown }>).flatMap((a) => (typeof a.filename === 'string' ? [a.filename] : typeof a.name === 'string' ? [a.name] : [])) : []);

/** Whether the connection an item came through allows changes: true, false, or null when toil couldn't say. */
export async function writesOn(run: Run, connection: string): Promise<boolean | null> {
  const e = await run('connections list', {}).catch(() => null);
  if (!e?.ok) return null;
  const list = (Array.isArray(e.data) ? e.data : ((e.data as { connections?: unknown } | null)?.connections ?? [])) as Array<{ name?: unknown; writes?: unknown }>;
  const hit = Array.isArray(list) ? list.find((c) => c.name === connection) : undefined;
  return hit ? hit.writes === true : null;
}

export interface StoreInput {
  storage: PlanStorage;
  dataDir: string;
  toilProject: string;
  item: WorkItem;
  text: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** The task's worktree, when the toil project keeps plans in its repository and Toil UI has a copy of it. */
  worktree: string | null;
  /** Why there is no worktree, when there should be one. */
  noWorktree?: string | null;
  writes: ReadonlyMap<string, WriteCommand>;
  /** toil's reads, for this run. */
  run: Run;
}

/**
 * Puts a plan where the toil project keeps plans, as far as Toil UI may on its own: a file in the worktree or in its own
 * data folder is written now; a tracker gets a proposal for a person to apply. `waiting` says what is still to do.
 */
export async function storePlan(o: StoreInput): Promise<{ plan: Plan; proposal: Proposal | null }> {
  const text = clip(o.text.trim());
  if (o.storage === 'private') return { plan: keepPrivately(o.dataDir, o.toilProject, o.item.source.key, text, o.date), proposal: null };
  if (o.storage === 'repo') {
    if (o.worktree) return { plan: writeRepoPlan(o.worktree, o.item.source.key, text, o.date), proposal: null };
    return { plan: { storage: 'repo', name: planPath(o.item.source.key), date: o.date, text, waiting: `The plan isn't in the repository: ${o.noWorktree ?? 'Toil UI has no copy of the code to write it in.'}` }, proposal: null };
  }
  const area = o.item.source.area;
  const key = o.item.source.key;
  const withProject = (command: string, input: Record<string, unknown>) => (o.writes.get(command)?.fields.has('toilProject') ? { toilProject: o.toilProject, ...input } : input);
  const on = await writesOn(o.run, o.item.source.connection);
  const off = on === false ? ` Changes are off for the connection ${o.item.source.connection}, so it can't be applied until you allow them under Settings, Connections.` : '';
  const base = { id: `agent:${o.item.id}${PLAN_PROPOSAL}`, from: 'agent' as const, item: o.item.id, reason: 'This Toil project keeps its plans on the work item, so the next step, and the people on the item, find it there.' };
  const attach = ATTACH[area];
  if (attach && o.writes.has(attach.add)) {
    const there = fileNames(await o.run(attach.list, { toilProject: o.toilProject, ...attach.id(key) }).catch(() => ({ ok: false }) as Envelope));
    const name = nextPlanName(there, o.date);
    // The file toil uploads: in Toil UI's own folder for the item, which is also the workspace the Apply runs in.
    const outbox = join(plansDir(o.dataDir, o.toilProject, key), 'outbox');
    mkdirSync(outbox, { recursive: true, mode: 0o700 });
    writeFileSync(join(outbox, name), `${text}\n`, { mode: 0o600 });
    const input = withProject(attach.add, { ...attach.id(key), inputFile: name, ...(area === 'ado' ? { comment: `Plan, ${o.date}, written by an AI agent through Toil UI and attached by a person who read it.` } : {}) });
    return {
      plan: { storage: 'item', name, date: o.date, text, waiting: `The plan isn't on ${key} yet: apply "Attach the plan" below.${off}` },
      proposal: { ...base, title: `Attach the plan to ${key} as ${name}`, command: attach.add, input, note: 'The attachment is the plan exactly as shown above. An earlier plan stays on the item; this one is a new file.' },
    };
  }
  const gh = area === 'github' ? githubRef(key) : null;
  if (gh && o.writes.has('github pr comment')) {
    const body = `${planCommentHead(key, o.date)}\n\n${text}`;
    return {
      plan: { storage: 'item', name: planCommentHead(key, o.date), date: o.date, text, waiting: `The plan isn't on ${key} yet: apply "Post the plan" below.${off}` },
      proposal: { ...base, title: `Post the plan as a comment on ${key}`, command: 'github pr comment', input: withProject('github pr comment', { ...gh, body }), note: 'GitHub issues take no attachments, so the plan goes on as a dated comment; the newest one is the plan.' },
    };
  }
  return { plan: { storage: 'item', name: nextPlanName([], o.date), date: o.date, text, waiting: `The plan isn't on ${key}: toil has no command that puts a file or a comment on a ${area} item.` }, proposal: null };
}

/** The folder a plan proposal's Apply runs in: toil reads the file to upload from its workspace, and this is the only one it gets. */
export function planWorkspace(dataDir: string, toilProject: string, item: Pick<WorkItem, 'source'>): string {
  return join(plansDir(dataDir, toilProject, item.source.key), 'outbox');
}

export interface FindInput {
  storage: PlanStorage;
  dataDir: string;
  toilProject: string;
  item: WorkItem;
  date: string;
  worktree: string | null;
  run: Run;
  /** The newest plan Toil UI itself holds for the item from a Plan run, wherever it was meant to go. */
  own(): Plan | null;
}

/** Where a toil project's plans are, in a sentence's worth of words. */
export const storagePlace = (storage: PlanStorage, item: Pick<WorkItem, 'source'>) =>
  storage === 'repo' ? `in the repository at ${planPath(item.source.key)}` : storage === 'item' ? `on ${item.source.key}` : "in Toil UI's own folder";

/**
 * The newest plan for an item, from where the toil project keeps plans. When it isn't there but Toil UI holds one from a
 * Plan run that never got there (its proposal wasn't applied), that copy is used and `note` says so. Null when there is none.
 */
export async function findPlan(o: FindInput): Promise<{ plan: Plan | null; note: string | null }> {
  const key = o.item.source.key;
  let found: Plan | null = null;
  let problem: string | null = null;
  if (o.storage === 'private') found = latestPrivate(o.dataDir, o.toilProject, key);
  else if (o.storage === 'repo') found = o.worktree ? readRepoPlan(o.worktree, key, o.date) : null;
  else {
    try {
      found = await fromItem(o);
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
    }
  }
  if (found) return { plan: found, note: null };
  const own = o.own() ?? (o.storage === 'private' ? null : latestPrivate(o.dataDir, o.toilProject, key));
  const where = storagePlace(o.storage, o.item);
  if (own) return { plan: own, note: `No plan was found ${where}${problem ? ` (${problem})` : ''}, so this run uses the plan Toil UI itself holds from ${own.date} (${own.storage === 'private' ? 'kept privately' : 'not yet put there'}).` };
  return { plan: null, note: problem ? `No plan could be read ${where}: ${problem}` : null };
}

async function fromItem(o: FindInput): Promise<Plan | null> {
  const area = o.item.source.area;
  const key = o.item.source.key;
  const attach = ATTACH[area];
  if (attach) {
    const listed = await o.run(attach.list, { toilProject: o.toilProject, ...attach.id(key) });
    if (!listed.ok) throw new Error(`${listed.error.message}${listed.error.fix ? ` ${listed.error.fix}` : ''}`);
    const all = (Array.isArray(listed.data) ? listed.data : []) as Array<{ id?: unknown; filename?: unknown; name?: unknown }>;
    const name = latestPlanName(fileNames(listed));
    const hit = name ? all.find((a) => (a.filename ?? a.name) === name) : undefined;
    if (!name || !hit || typeof hit.id !== 'string') return null;
    // toil saves a download inside its workspace: a folder of Toil UI's own, made for this read and removed after it.
    const dir = join(o.dataDir, 'cache', 'plan-reads', randomUUID());
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      const got = await o.run(attach.get, { toilProject: o.toilProject, ...attach.id(key), attachmentId: hit.id, dir: '.' }, { workspace: dir });
      if (!got.ok) throw new Error(`${got.error.message}${got.error.fix ? ` ${got.error.fix}` : ''}`);
      const saved = names(dir).find((n) => n.endsWith('.md'));
      if (!saved) return null;
      return { storage: 'item', name, date: name.slice(5, 15), text: clip(readFileSync(join(dir, saved), 'utf8')), waiting: null };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const gh = area === 'github' ? githubRef(key) : null;
  if (gh) {
    const bodies: string[] = [];
    let cursor: string | undefined;
    // Oldest first, a hundred at a time, and no further than five hundred: a plan buried deeper than that has been superseded by the conversation.
    for (let page = 0; page < 5; page++) {
      const e = await o.run('github pr comments', { toilProject: o.toilProject, ...gh, limit: 100, ...(cursor ? { cursor } : {}) });
      if (!e.ok) throw new Error(`${e.error.message}${e.error.fix ? ` ${e.error.fix}` : ''}`);
      for (const c of (Array.isArray(e.data) ? e.data : []) as Array<{ body?: unknown }>) if (typeof c.body === 'string') bodies.push(c.body);
      cursor = (e.meta as { page?: { nextCursor?: string | null } } | undefined)?.page?.nextCursor ?? undefined;
      if (!cursor) break;
    }
    const latest = latestPlanComment(bodies);
    return latest ? { storage: 'item', name: planCommentHead(key, latest.date), date: latest.date, text: clip(latest.text), waiting: null } : null;
  }
  return null;
}
