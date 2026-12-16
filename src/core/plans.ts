/**
 * Where a work item's plan is kept, and what it is called there (#697): the
 * names Toil UI writes and finds, and `toil projects steps plan` reports, so a
 * coding agent following toil's Plan page puts a plan exactly where Toil UI
 * will look for it. A toil project keeps its plans in one place, `steps.planStorage`:
 *
 * - `repo`: `plans/<item key>.md` in the repository, on the task's branch
 *   (`taskBranch`, src/core/task-branch.ts), reviewed and merged with the code;
 * - `item`: a dated attachment on a Jira or Azure DevOps item, each version a
 *   new file, or a dated comment on a GitHub issue, headed so the newest is
 *   found again;
 * - `private`: Toil UI's own data folder on the person's computer.
 *
 * Pure: no file, clock or network, so Toil UI's page, its server and toil
 * share one copy. Plans are filed under the item they belong to, which is
 * more than most plans can say.
 */

/** Where a toil project keeps its plans. */
export type PlanStorage = 'repo' | 'item' | 'private';
export const PLAN_STORAGES: readonly PlanStorage[] = ['repo', 'item', 'private'];

/** The storage a toil project gets until a person picks one: its repository when it has exactly one, else the work item. */
export const defaultPlanStorage = (repos: number): PlanStorage => (repos === 1 ? 'repo' : 'item');

/** The most a plan holds, in characters: enough for a careful plan, short enough to read before building from it. */
export const MAX_PLAN = 40_000;

/** What `plan-YYYY-MM-DD.md` is called for a day, and for a later version the same day (`-2`, `-3`). */
export const planFileName = (date: string, version = 1) => (version > 1 ? `plan-${date}-${version}.md` : `plan-${date}.md`);
const PLAN_FILE = /^plan-(\d{4}-\d{2}-\d{2})(?:-(\d+))?\.md$/;

/** The newest plan among attachment or file names: by date, then by version; null when none is a plan. */
export function latestPlanName(names: readonly string[]): string | null {
  const plans = names.flatMap((n) => {
    const m = PLAN_FILE.exec(n);
    return m ? [{ n, key: `${m[1]}-${String(m[2] ?? 1).padStart(6, '0')}` }] : [];
  });
  return plans.sort((a, b) => b.key.localeCompare(a.key))[0]?.n ?? null;
}

/** The next free plan file name for a day, given the ones already there. */
export function nextPlanName(names: readonly string[], date: string): string {
  for (let v = 1; ; v++) if (!names.includes(planFileName(date, v))) return planFileName(date, v);
}

/** A plan's place in a repository: `plans/<item key>.md`, the key in characters every file system takes. */
export const planPath = (key: string) => `plans/${key.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '') || 'item'}.md`;

/** The first line of a plan kept as a GitHub comment: how the latest one is found again. */
export const planCommentHead = (key: string, date: string) => `Plan for ${key}, ${date} (kept by Toil UI)`;
const PLAN_COMMENT = /^Plan for .+, (\d{4}-\d{2}-\d{2}) \(kept by Toil UI\)\s*$/;

/** The newest plan among comment bodies (oldest first, as trackers list them): the last one that starts with the plan line. */
export function latestPlanComment(bodies: readonly string[]): { date: string; text: string } | null {
  for (let i = bodies.length - 1; i >= 0; i--) {
    const [first = '', ...rest] = bodies[i]!.split(/\r?\n/);
    const m = PLAN_COMMENT.exec(first);
    if (m) return { date: m[1]!, text: rest.join('\n').trim() };
  }
  return null;
}
