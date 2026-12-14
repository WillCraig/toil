/**
 * The question a workflow job asks the agent (#532, part of #526). A job is a
 * page of the toil skill (src/model/jobs.ts): its steps are toil commands, its
 * writes are named in its frontmatter. Toil UI's agent already reads through
 * toil's read tools and turns every write into a proposal a person presses, so
 * running a job is asking that agent to follow the page, told plainly what is
 * different here: no shell, no working tree, no write tool. The page's own
 * words are sent as they are, so the page and the run can't drift. A loop's
 * rounds are counted from the runs the worklog holds, and the one after its
 * limit is refused, with `needs-human` named, instead of quietly run. Minutes
 * of a meeting held one agenda item at a time, with a hard stop.
 */

import { FACE, JOB_PROBLEMS, RULES, jobOf, jobLabel, parseJobPrompt, type Job, type JobId } from '../../src/model/jobs.ts';
import type { ChangeRow } from '../cache.ts';
import { AgentError } from './cli.ts';
import { pullRequestsOf } from './tools.ts';

export interface JobQuestion {
  /** Which job it is: the Diagram job's answer carries a draft to save (#582). */
  job: JobId;
  label: string;
  text: string;
  /** What to tell the person above the answer, such as which round this is. */
  warning: string | null;
  /** The only write commands a proposal from this run may name: the page's own `writes`. */
  writes: readonly string[];
}

/** What Toil UI's agent can't do that a page assumes: said once, ahead of the page. */
const HERE = [
  'You are running inside Toil UI, not a terminal. That changes how the steps below are followed:',
  '- Where a step names a toil line, call the tool of that name: `github pr diff` is github_pr_diff, `projects diagram check` is projects_diagram_check. A step whose command has no tool here was not checked: say so in the answer, never fill it in from memory.',
  "- You have no shell, no files and no working tree. A step that needs one (the repository's own gate, editing files, git commit, git push, util size on a folder) is left for the person's terminal: name it, and say what it would have to do.",
  '- Every write a page names is a proposal, written as rule 3 says, with proposal_fields called first. The page\'s own "writes" list is the only commands you may propose. Never say a write was made.',
  '- Never approve or merge a pull request yourself: a write is only ever proposed. Every finding names the tool call it came from, and everything you could not check is listed as unchecked.',
];

function target(job: Job, id: JobId, subject: string, toilProject: string): string {
  if (id === 'release-notes') return `The release is the Toil project "${toilProject}"'s merged pull requests. Read them with the pr list tools you have over each repository the toil project names; the page says which state means merged on each host, and which writes it may propose, each only on the person's yes. Ask the person for the release name and its base (a tag or a date) if the page needs them.`;
  if (FACE[id].on === 'toil project') return `The backlog is the Toil project "${toilProject}"'s work items. Read them with projects_show and the tracker read tools you have; the page says which scheme sorts them and which writes it may propose.`;
  if (FACE[id].on === 'pull request') return `The pull request is ${subject}: cite it as [[${subject}]]. pr_get gives it from the cache; its code host's own read tools take the repository and number inside that id.`;
  return [
    `The repository is ${subject || `the Toil project "${toilProject}"'s repositories`}. Read the Toil project's repositories with projects_show.`,
    // Only the page's Map and Model steps apply here: Toil UI keeps the model on the person's Save press and draws it itself, so
    // the page's Draw, file and Confluence steps are not "left for a terminal" (#688: an answer that said so read as a job half done).
    "Of the page's steps, follow Map and Model, from what your tools return (the pull requests and their files, the items, the deployments). Toil UI keeps the model on the person's Save press and draws it on its own Diagram page, so the page's rendering, map file, placing and Confluence steps don't apply here: don't propose them, don't mention them, and never say they are left for a terminal.",
    'Build the C4 model as the JSON the page describes. Mark every element and every relationship how: "observed", with source (on an element) or evidence (on a relationship) naming the tool call or file it came from, or how: "inferred", with a reason. The how field is what says an element or relationship is inferred: never write "(inferred)" or "inferred" in a description, which says only what the thing is or does. Never put a URL, a host name or a secret in the model: toil refuses them.',
    'Check it with projects_diagram_check, passing the whole model as text and, as notMapped, the paths you left out on purpose, and fix every problem it lists until it passes. Do not draw it, and put no Mermaid, JSON or code fence in your answer: Toil UI takes the model from your last projects_diagram_check call that passed and offers the person a Save diagram button.',
    "Answer in plain prose: what you drew, how much of it is observed and how much inferred, what you did not map, and three questions for the person. If a check passed, end by telling the person to press Save diagram under the answer to keep it and see it drawn. If no check passed, say that, and do not describe a diagram you could not check.",
  ].join(' ');
}

/** What the cache holds for the Toil project: the targets a job may be asked about. */
export interface KnownTargets {
  /** Ids of the Toil project's pull requests. */
  changes: ReadonlySet<string>;
  /** Repositories its pull requests name. */
  repositories: ReadonlySet<string>;
}

/**
 * A target goes into the agent's prompt and names the run in the worklog, so
 * it is only ever one the cache holds: a pull request's id, or a repository of
 * the Toil project (empty for the whole toilProject, Diagram only). Anything else, a
 * crafted link or another spelling of the same pull request, is refused by name.
 */
function checkTarget(id: JobId, target: string, toilProject: string, known: KnownTargets): void {
  const shown = JSON.stringify(target.slice(0, 80));
  if (FACE[id].on === 'pull request') {
    if (known.changes.has(target)) return;
    throw new AgentError(`${FACE[id].label} was asked about ${shown}, which is not a pull request Toil UI has cached for ${toilProject}.`, "Choose a pull request from the Toil project's Pull Requests, or sync the Toil project first.");
  }
  if (!target || known.repositories.has(target)) return;
  throw new AgentError(`${FACE[id].label} was asked about ${shown}, which is not a repository of ${toilProject}.`, "Choose one of the Toil project's repositories, or leave it empty for all of them.");
}

/**
 * The question for a job prompt (`job:review:<change id>`), or null when the
 * text isn't one. `rounds` is how many runs of this very question the worklog
 * holds (finished, or started earlier and still running). A job with a loop
 * that has used all of them throws, and so does a target the cache doesn't hold.
 */
export function jobQuestion(toilProject: string, prompt: string, rounds: (label: string) => number, known: KnownTargets): JobQuestion | null {
  const asked = parseJobPrompt(prompt);
  if (!asked) return null;
  checkTarget(asked.id, asked.target, toilProject, known);
  const job = jobOf(asked.id);
  if (!job) {
    const bad = JOB_PROBLEMS[asked.id];
    throw new AgentError(bad ? `The ${asked.id} workflow page can't be used: ${bad}.` : `Toil UI has no page for the ${asked.id} job.`, bad ? 'Report it: the page ships in the toil skill and is read when Toil UI is built.' : 'Upgrade Toil UI together with toil: the job pages ship in the toil skill.');
  }
  const label = jobLabel(asked.id, asked.target);
  let warning: string | null = null;
  let round = '';
  if (job.loop) {
    const used = rounds(label);
    if (used >= job.loop) {
      throw new AgentError(
        `${FACE[asked.id].label} has used its ${job.loop} rounds on ${asked.target || toilProject} and stops here: it is marked needs-human.`,
        'Read what the last round left and finish by hand, and label the pull request needs-human on its host if it has none. Toil UI counts the rounds it kept in the worklog, so Ship runs on this pull request again only once those runs have aged out of its retention.',
      );
    }
    warning = `Round ${used + 1} of ${job.loop}. After round ${job.loop} it stops and the code review is for a person.`;
    round = `This is round ${used + 1} of ${job.loop}. Say at the end what is left for the next round, and if this is round ${job.loop}, say the pull request needs a person (needs-human) and what remains.`;
  }
  const text = [
    `Run the "${job.id}" workflow page for the Toil project "${toilProject}". ${FACE[asked.id].gist}`,
    target(job, asked.id, asked.target, toilProject),
    ...(round ? [round] : []),
    '',
    ...HERE,
    '',
    'The rules every workflow page follows:',
    RULES,
    '',
    `The page, "${job.id}" (verification: ${job.verification}):`,
    job.body,
  ].join('\n');
  return { job: asked.id, label, text, warning, writes: job.writes };
}

/** The targets the cache holds, from a Toil project's change rows. */
export function knownTargets(rows: ChangeRow[]): KnownTargets {
  const prs = pullRequestsOf(rows);
  return { changes: new Set(prs.map((c) => c.id)), repositories: new Set(prs.map((c) => c.repo)) };
}
