/**
 * The assignment routes (#293), under `api/assignments`, behind the
 * Host, Origin and JSON checks every other route has (server.ts):
 *
 *   GET  assignments?toil project=<name>        the toil project's assignments
 *   GET  assignments/one?id=<id>           one assignment with its transcript
 *   GET  assignments/events?since=<seq>    NDJSON: the kept events after seq, then each as it happens;
 *                                          since=latest skips the kept ones (#306's notifications)
 *   POST assignments                       { toil project, item, mode, adapter, repo?, standard?, withPlan? }: assign and queue;
 *                                          withPlan: a Refine goes on to the plan in the same run;
 *                                          standard { standard, rule } asks a Refine to meet one ticket
 *                                          rule (#657), { standard, rules: [...] } several of one standard;
 *                                          refused unless the item still misses at least one
 *   POST assignments/start                 { id, adapter?, consent?, repo? }: start a renewed run that waits for Start
 *   POST assignments/interview             { id, answers: [{ kind: accept | edit | unknown, text }] }: answers a
 *                                          Refine's interview, one answer a question, and queues it again
 *   POST assignments/check-rules           { id }: check a Refine's rewrite against the ticket rules again
 *   POST assignments/cancel                { id }
 *   POST assignments/apply                 { id, proposal }: run that proposal through toil's write gate
 *   POST assignments/dismiss               { id, proposal }
 *   POST assignments/finish                { id }: reviewed, done
 *   POST assignments/renew                 { id }: a stale, idle one afresh on today's instructions (#305)
 *   POST assignments/settings              { concurrent, timeLimitMinutes }
 *
 * The page names an assignment and a proposal, never a command: what apply
 * runs is the proposal the server stored when the run ended. A mail room
 * that takes only the docket number, never the parcel.
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AssignAdapter, AssignRequest, AssignSettings, TaskSettings } from '../../src/assign/model.ts';
import { AssignError, type AssignmentQueue } from '../../src/assign/queue.ts';

export interface AssignmentControl {
  queue: AssignmentQueue;
  /** Checks and saves the limits; absent with sample data, which keeps its own. */
  saveSettings?(input: unknown): AssignSettings;
  /** Checks and saves one toil project's agent settings (#697): the sandbox in Toil UI, the rest through toil; absent with sample data. */
  saveTask?(toilProject: string, input: Record<string, unknown>): Promise<TaskSettings>;
  /** Moves the settings Toil UI kept before toil did into the toil project, through toil; absent with sample data. */
  moveTask?(toilProject: string): Promise<TaskSettings>;
  /** Has an agent draft project instructions from Toil UI's own clones; a person saves them through saveTask. */
  draftInstructions?(toilProject: string, adapter: unknown, signal: AbortSignal): Promise<{ text: string; from: string[] }>;
}

export interface RouteHelpers {
  readJson(req: IncomingMessage): Promise<Record<string, unknown>>;
  json(res: ServerResponse, status: number, value: unknown): void;
  headers: Record<string, string>;
}

const idOf = (body: Record<string, unknown>) => {
  if (typeof body.id !== 'string' || !body.id) throw new AssignError('Name the assignment by its id.', 'Send { "id": "<assignment id>" }.');
  return body.id;
};
const proposalOf = (body: Record<string, unknown>) => {
  if (typeof body.proposal !== 'string' || !body.proposal) throw new AssignError('Name the proposal by its id.', 'Send { "id": "<assignment id>", "proposal": "<proposal id>" }.');
  return body.proposal;
};

/** Answers one assignment route; false when the route isn't one of these. */
export async function assignmentRoute(key: string, req: IncomingMessage, res: ServerResponse, url: URL, control: AssignmentControl | undefined, h: RouteHelpers): Promise<boolean> {
  if (!/^(GET|POST) assignments(\/|$)/.test(key)) return false;
  if (!control) throw new AssignError('This Toil UI sends nothing to an agent.', 'Start toil-ui with its cache, or with --sample for the sample runs.', 404);
  const { queue } = control;
  switch (key) {
    case 'GET assignments': {
      const toilProject = url.searchParams.get('toilProject');
      if (!toilProject) throw new AssignError('Name the Toil project.', 'Ask api/assignments?toilProject=<name>.');
      h.json(res, 200, await queue.list(toilProject));
      return true;
    }
    case 'GET assignments/one': {
      const id = url.searchParams.get('id');
      if (!id) throw new AssignError('Name the assignment.', 'Ask api/assignments/one?id=<id>.');
      h.json(res, 200, await queue.read(id));
      return true;
    }
    case 'GET assignments/events': {
      const asked = url.searchParams.get('since') ?? '0';
      const since = asked === 'latest' ? queue.latest : Number(asked);
      if (!Number.isInteger(since) || since < 0) throw new AssignError('since is the last event sequence number you have, 0 or more, or latest.', 'Ask api/assignments/events?since=0.');
      res.writeHead(200, { ...h.headers, 'Content-Type': 'application/x-ndjson; charset=utf-8' });
      for (const e of queue.since(since)) res.write(`${JSON.stringify(e)}\n`);
      const stop = queue.subscribe((e) => {
        if (!res.destroyed) res.write(`${JSON.stringify(e)}\n`);
      });
      await new Promise<void>((done) => res.on('close', () => done()));
      stop();
      return true;
    }
    case 'POST assignments': {
      const body = await h.readJson(req);
      h.json(res, 201, await queue.assign(body as unknown as AssignRequest));
      return true;
    }
    case 'POST assignments/start': {
      const body = await h.readJson(req);
      h.json(res, 200, await queue.start(idOf(body), body.adapter === undefined ? undefined : (body.adapter as AssignAdapter), body.consent === true, typeof body.repo === 'string' ? body.repo : undefined));
      return true;
    }
    case 'POST assignments/findings':
    {
      const body = await h.readJson(req);
      h.json(res, 200, await queue.findings(body as unknown as AssignRequest, typeof body.except === 'string' ? body.except : undefined));
    }
      return true;
    case 'POST assignments/answer': {
      const body = await h.readJson(req);
      h.json(res, 200, queue.answer(idOf(body), body.text));
      return true;
    }
    case 'POST assignments/interview': {
      const body = await h.readJson(req);
      h.json(res, 200, queue.interview(idOf(body), body.answers));
      return true;
    }
    case 'POST assignments/check-rules':
      h.json(res, 200, queue.checkRewrite(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/keep-plan':
      h.json(res, 200, await queue.keepPlan(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/commit':
      h.json(res, 200, await queue.commit(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/push':
      h.json(res, 200, await queue.push(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/task': {
      if (!control.saveTask) throw new AssignError("The sample's agent settings can't be changed.", 'Start toil-ui without --sample to set your own.', 404);
      const body = await h.readJson(req);
      if (typeof body.toilProject !== 'string' || !body.toilProject) throw new AssignError('Name the Toil project.', 'Send { "toilProject": "<name>", "planStorage": "repo" | "item" | "private", "sandbox": true | false, "instructions": "<text>" }, with only what changes.');
      h.json(res, 200, await control.saveTask(body.toilProject, body));
      return true;
    }
    case 'POST assignments/task/move': {
      if (!control.moveTask) throw new AssignError("The sample's agent settings can't be changed.", 'Start toil-ui without --sample to set your own.', 404);
      const body = await h.readJson(req);
      if (typeof body.toilProject !== 'string' || !body.toilProject) throw new AssignError('Name the Toil project.', 'Send { "toilProject": "<name>" }.');
      h.json(res, 200, await control.moveTask(body.toilProject));
      return true;
    }
    case 'POST assignments/instructions/draft': {
      if (!control.draftInstructions) throw new AssignError('The sample drafts no project instructions.', 'Start toil-ui without --sample.', 404);
      const body = await h.readJson(req);
      if (typeof body.toilProject !== 'string' || !body.toilProject) throw new AssignError('Name the Toil project.', 'Send { "toilProject": "<name>", "adapter": "claude" }.');
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      h.json(res, 200, await control.draftInstructions(body.toilProject, body.adapter, stop.signal));
      return true;
    }
    case 'POST assignments/cancel':
      h.json(res, 200, queue.cancel(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/apply': {
      const body = await h.readJson(req);
      h.json(res, 200, await queue.apply(idOf(body), proposalOf(body)));
      return true;
    }
    case 'POST assignments/dismiss': {
      const body = await h.readJson(req);
      h.json(res, 200, queue.dismiss(idOf(body), proposalOf(body)));
      return true;
    }
    case 'POST assignments/finish':
      h.json(res, 200, queue.finish(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/renew':
      h.json(res, 201, await queue.renew(idOf(await h.readJson(req))));
      return true;
    case 'POST assignments/settings': {
      if (!control.saveSettings) throw new AssignError("The sample's limits can't be changed.", 'Start toil-ui without --sample to set your own.', 404);
      const saved = control.saveSettings(await h.readJson(req));
      queue.wake();
      h.json(res, 200, saved);
      return true;
    }
    default:
      throw new AssignError(`There is no ${key} in the API.`, 'The assignment routes are assignments, assignments/one, assignments/events, and POST assignments/start, findings, answer, interview, check-rules, cancel, apply, dismiss, finish, renew, commit, push, keep-plan, task, task/move, instructions/draft and settings.', 404);
  }
}
